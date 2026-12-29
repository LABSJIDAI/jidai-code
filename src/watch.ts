// Follows an agent's work as it happens, whichever program the agent runs in: brings what is known about a file
// together with the file, keeps apart what was changed and what was seen to work since, and when the work stops, tries
// again what the change can have broken. The programs differ in how they say what happened; that part is in plugin/
// and claude/.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { checked, classify, edited, emptyLedger, matters, outcome, standing, type Ledger } from "./evidence.ts"
import { languageOf, roleOf } from "./atlas/languages.ts"
import { contents } from "./files.ts"
import { credentials } from "./guard.ts"
import { oneLine, tame } from "./plain.ts"
import { steps, wordsOf } from "./shell.ts"
import type { Entry } from "./notebook.ts"
import type { Project } from "./project.ts"
import { outdated } from "./tools/promise.ts"
import type { Drop, Left } from "./tools/tool.ts"
import {
  ASIDE,
  broken as isBroken,
  counts,
  failed,
  owing,
  type Hung,
  type Standing,
  type Touched,
  type Trials,
} from "./trials.ts"
import { changesSince, notIgnored, snapshot, type Snapshot } from "./worktree.ts"

/** From this many users on, a change is worth a word about who depends on it. */
const MANY_USERS = 5
/** When the work stops, at most this many promises are tried again, and for at most this long. */
const TRY = { many: 8, ms: 45_000 }
/**
 * What nothing visible connects with the work is tried for a tenth of the time that the work took, and in these limits:
 * after a long one a few seconds are not noticed, and after a short one they are.
 */
const share = (worked: number) => Math.min(ASIDE, Math.max(1500, worked / 10))
/** Shorter than this, a trial that gives no answer may only have been slow. */
const HANGS = 3000
/** Keys slip in with recordings and dumps, so larger files are searched than are read as code. */
const MOST_SEARCHED = 16 * 1024 * 1024
/** Where a mistake would hurt: by the name of a file, and by words that such code can't do without. */
const DELICATE_NAME =
  /(?:^|[/._-])(?:auth\w*|login|signin|sign-in|sessions?|passwords?|permissions?|pay|payments?|billing|checkout|invoices?|refunds?|payouts?|gdpr|privacy)(?=[/._-]|$)/i
const DELICATE_CODE =
  /\b(?:refund\w*|charge\w*\(|stripe|iban|credit_?card|passwd|password_?hash|hash_?password|authenticate\w*|authori[sz]e\w*|session_?token|api_?key|delete_?account|delete\s+from|drop\s+table)\b/i
/** The folder of the programs, wherever the notebook is. */
const FOREIGN = /(?:^|\/)\.jidai\/(?:trials\/|\*)/i
/** Programs that read, copy or remove what they are given and never run it. */
const LOOKING =
  /^(?:cat|bat|less|more|head|tail|wc|ls|tree|stat|file|find|fd|grep|egrep|rg|ag|sed|awk|cut|sort|uniq|diff|cmp|git|gh|rm|rmdir|mkdir|touch|chmod|chown|cp|mv|du|jq|prettier|code|open|shasum|md5|basename|dirname|realpath|test|\[)$/
const SHELLS = /^(?:ba|z|da|k|fi)?sh$/
const CAME = "This can run a program that came with the repository and was never allowed on this computer."
/** How it looks and what it says, not what it does. */
const LOOKS = /\.(?:css|scss|sass|less|styl|svg|po|ftl|strings)$|(?:^|\/)(?:locales?|i18n|translations?)\//i

/** Words of our own, told apart from a tool's result and from the person. What notes say can't close the mark. */
export const remark = (lines: string[]) =>
  `<jidai-code>\n${lines.map((l) => tame(oneLine(l))).join("\n")}\n</jidai-code>`

type Hand = { root: string; at: number; pid: number }
const hand = (root: string): Hand => ({ root, at: Date.now(), pid: process.pid })
const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as { code?: string }).code === "EPERM"
  }
}

export type Around = {
  project: Project
  trials: Trials
  /** Something that is shown somewhere has changed. */
  changed: (what: "map" | "evidence" | "promises", conversation?: string) => Promise<void>
  activity: (conversation: string, files: string[], action: "read" | "edit", agent: string) => void
  /** Asks whether a promise's program may run. Throws when it may not. */
  permit: (e: Entry, conversation: string) => Promise<void>
  load: (conversation: string) => Promise<Ledger | null>
  save: (conversation: string, ledger: Ledger) => Promise<void>
  log: (what: string, error: unknown) => void
}
/** One use of a tool. `root` is the conversation the person sees: what a helper does counts for the one that sent it. */
export type Use = {
  id: string
  root: string
  /** The conversation the tool was used in, which may be a helper's own. */
  within: string
  agent: string
  /** `write` names the file it changes; `shell` and `patch` change what they change. */
  kind: "write" | "patch" | "shell" | "read" | "look"
  files: string[]
  command?: string
  /** Where the command starts, when that isn't where the project was opened. */
  workdir?: string
}
export type Done = { ok: boolean; exit: number | null; output: string }

export class Watch {
  readonly #around: Around
  readonly #ledgers = new Map<string, Promise<Ledger>>()
  /** What was there when a command began: the files, and the last edit its result can speak for. */
  readonly #before = new Map<string, { files: Snapshot | null; seq: number }>()
  /** When the person spoke last, by conversation. */
  readonly #began = new Map<string, number>()
  /** What was already said, by conversation. */
  readonly #said = new Map<string, Set<string>>()
  constructor(around: Around) {
    this.#around = around
  }

  /** The evidence of a conversation. It survives a restart. */
  ledger(root: string): Promise<Ledger> {
    const known = this.#ledgers.get(root)
    if (known) return known
    const read = this.#around
      .load(root)
      .catch(() => null)
      .then((saved) => saved ?? emptyLedger())
    this.#ledgers.set(root, read)
    return read
  }
  async save(root: string) {
    const ledger = await this.ledger(root)
    await this.#around.save(root, ledger).catch((e: unknown) => this.#around.log("could not save evidence", e))
  }

  /** The paths that belong to the project, as the map writes them. */
  ours(paths: unknown[]): string[] {
    return paths
      .filter((p): p is string => typeof p === "string" && p.trim() !== "")
      .map((p) => this.#around.project.relative(p.trim()))
      .filter((p) => p !== "" && !p.startsWith(".."))
  }

  /**
   * Who changed a file last with an editing tool, so that a command running meanwhile isn't blamed for it. In a file,
   * because another conversation can be another process.
   */
  #hands(): { files: Record<string, Hand>; busy: Record<string, Hand> } {
    try {
      const { files = {}, busy = {} } = JSON.parse(readFileSync(this.#handsFile, "utf8"))
      return { files, busy }
    } catch {
      return { files: {}, busy: {} }
    }
  }
  get #handsFile() {
    return path.join(this.#around.project.notebook.cacheDir, `hands-${this.#around.project.name}.json`)
  }
  #touch(root: string, files: string[]) {
    if (files.length) this.#note((h) => Object.assign(h.files, Object.fromEntries(files.map((f) => [f, hand(root)]))))
  }
  /** A command of this conversation begins, or, without a conversation, it has ended. */
  #busy(id: string, root?: string) {
    this.#note((h) => {
      if (root) h.busy[id] = hand(root)
      else delete h.busy[id]
    })
  }
  /** Nothing of this conversation runs any more. A command that the person refused never says that it ended. */
  #idle(root: string) {
    if (!Object.values(this.#hands().busy).some((b) => b.root === root)) return
    this.#note((h) => {
      for (const [id, b] of Object.entries(h.busy)) if (b.root === root) delete h.busy[id]
    })
  }
  #note(what: (hands: { files: Record<string, Hand>; busy: Record<string, Hand> }) => void) {
    const { files, busy } = this.#hands()
    const recent = (all: Record<string, Hand>) =>
      Object.fromEntries(Object.entries(all).filter(([, h]) => Date.now() - h.at < 3600_000))
    const hands = { files: recent(files), busy: recent(busy) }
    what(hands)
    const own = `${this.#handsFile}.${process.pid}`
    try {
      mkdirSync(path.dirname(own), { recursive: true })
      writeFileSync(own, JSON.stringify(hands))
      renameSync(own, this.#handsFile)
    } catch (e) {
      this.#around.log("could not note who changed a file", e)
    }
  }

  /** The person said something: from here on, things may be pointed out once more. */
  async spoke(root: string) {
    this.#idle(root)
    this.#began.set(root, performance.now())
    ;(await this.ledger(root)).spoken = false
  }
  /** A summary keeps the gist of a conversation, and what was said in passing is not in it. */
  summarized(conversation: string) {
    this.#said.delete(conversation)
  }

  async before(use: Use) {
    const { project, trials, activity } = this.#around
    if (use.kind === "write") activity(use.root, use.files, "edit", use.agent)
    else if (use.kind === "read") activity(use.root, use.files, "read", use.agent)
    else if (use.kind === "look") {
      const real = use.files.filter((t) => existsSync(path.join(project.root, t)))
      activity(use.root, real, "read", use.agent)
    }
    if (use.kind === "read" || use.kind === "look") return
    // Before the first change: what "before" means for the rest of this conversation.
    const ledger = await this.ledger(use.root)
    await this.#base(use.root, ledger)
    if (use.kind === "write") return
    const { seq } = ledger
    if (use.kind === "shell") this.#busy(use.id, use.root)
    this.#before.set(use.id, { files: await snapshot(project.root), seq })
  }

  /** Two tools can begin at once. Both wait for the same version, or the later one would already hold the first edit. */
  async #base(root: string, ledger: Ledger) {
    if (ledger.base) return
    const taking = this.#taking.get(root) ?? this.#around.trials.versions.take()
    this.#taking.set(root, taking)
    const version = await taking
    ledger.base ??= version
    // Without an answer it is asked again: another window may just have been in the way.
    if (!version) this.#taking.delete(root)
  }
  readonly #taking = new Map<string, Promise<string | null>>()

  /** What a colleague would add to the result, at the moment it is useful. */
  async after(use: Use, done: Done): Promise<string[]> {
    const { project, activity, changed } = this.#around
    const was = this.#before.get(use.id)
    this.#before.delete(use.id)
    // What the notebook says about a file comes with the file, before anything is done to it.
    if (use.kind === "read") return done.ok ? this.#governing(use.within, use.files) : []
    if (use.kind === "look") return []
    const ledger = await this.ledger(use.root)

    let files: string[] = []
    if (use.kind === "write") {
      if (done.ok) files = await notIgnored(project.root, use.files)
      this.#touch(use.root, files)
    } else if (was?.files) {
      const since = was.files.at
      const { files: hands, busy } = this.#hands()
      const others = (f: string) => hands[f] !== undefined && hands[f].root !== use.root && hands[f].at >= since
      files = (await changesSince(project.root, was.files)).filter((f) => !others(f))
      // While a command of another conversation runs as well, nobody can say whose change it was. Then it is nobody's.
      const doubt = Object.values(busy).some(
        (b) => b.root !== use.root && Math.abs(Date.now() - b.at) < 600_000 && alive(b.pid),
      )
      this.#touch(doubt ? "nobody" : use.root, files)
      if (doubt) files = []
    }
    if (use.kind === "shell") this.#busy(use.id)
    // Edits that arrived while a check was running were not in what it checked.
    const alone = was?.seq === ledger.seq
    let news = edited(ledger, files)
    const texts = await this.#around.trials.read(files.filter((f) => !matters(f)))
    if (texts.length) {
      ledger.seq++
      ledger.texts = { ...ledger.texts, ...Object.fromEntries(texts.map((f) => [f, ledger.seq])) }
      news = true
    }
    if (files.length) {
      // The files just touched are held against the project's rules as they are now.
      const broken = [...(ledger.broken ?? []).filter((b) => !files.includes(b.file)), ...(await project.broken(files))]
      news = news || JSON.stringify(broken) !== JSON.stringify(ledger.broken ?? [])
      ledger.broken = broken
    }
    // A command can also switch branches or pull, which no list of uncommitted files shows.
    project.touch()
    if (files.length) {
      activity(use.root, files, "edit", use.agent)
      void changed("map")
    } else if (use.kind === "shell" && /\bgit\b/.test(use.command ?? "")) void changed("map")
    if (use.kind === "shell") news = this.#judge(ledger, use, done, alone ? ledger.seq : (was?.seq ?? 0)) || news
    if (news) {
      await this.save(use.root)
      await changed("evidence", use.root)
    }
    if (!files.length) return []
    return [...breachLines(ledger, files), ...this.#governing(use.within, files), ...this.#remarks(use.within, files)]
  }

  /** Whether a folder a command moves to is part of this project. */
  #inside(from: string) {
    return (dir: string) => {
      const p = this.#around.project.relative(path.resolve(from, dir.replace(/^~(?=\/|$)/, homedir())))
      return !p.startsWith("..") && !path.isAbsolute(p)
    }
  }
  /** Reads a finished command as evidence. Whether it said anything about the code. */
  #judge(ledger: Ledger, use: Use, done: Done, seen: number): boolean {
    const from = path.resolve(this.#around.project.directory, use.workdir ?? ".")
    if (!this.#inside(from)(".")) return false
    const check = classify(use.command ?? "", this.#inside(from))
    if (!check) return false
    const passed = outcome(check, done.exit, done.output)
    // A script that stops with an error may well be what somebody wanted to see. It says nothing against the work.
    if (passed === null || (check.kind === "run" && !passed)) return false
    checked(ledger, check.command, check.kind, passed, seen)
    return true
  }

  /** Whether something is said for the first time in a conversation. */
  #first(id: string, what: string): boolean {
    const seen = this.#said.get(id) ?? new Set<string>()
    this.#said.set(id, seen)
    return !seen.has(what) && seen.add(what) !== undefined
  }
  /** What was promised, decided, asked for or feared about these files. Each note once: many files share a folder's. */
  #governing(id: string, files: string[]): string[] {
    const { notebook } = this.#around.project
    const promised = notebook
      .list("promise")
      .filter((p) => p.status === "active" && p.paths.some((x) => files.some((f) => f === x || f.startsWith(`${x}/`))))
      .filter((p) => this.#first(id, `promise:${p.id}:${p.updated}`))
    const notes: Entry[] = []
    for (const n of files.slice(0, 6).flatMap((f) => notebook.about(f)))
      if (notes.length < 6 && n.kind !== "part" && this.#first(id, `${n.kind}:${n.id}:${n.updated}`)) notes.push(n)
    const about = files.slice(0, 3).join(", ")
    const out: string[] = []
    if (promised.length) {
      const names = promised.slice(0, 4).map((p) => `"${p.title}" (${p.id})`)
      const more = promised.length > 4 ? ` and ${promised.length - 4} more` : ""
      out.push(
        `What the software was promised to do rests on ${about}: ${names.join("; ")}${more}. It is tried again when you stop.`,
      )
    }
    if (notes.length)
      out.push(`Your notebook has this about ${about}:`, ...notes.map((n) => `- ${n.kind} ${n.id}: ${n.summary}`))
    return out
  }
  /** What a colleague looking over your shoulder would say at the moment of the edit, once per file. */
  #remarks(id: string, files: string[]): string[] {
    const { project } = this.#around
    const out: string[] = []
    for (const file of files.slice(0, 6)) {
      for (const c of credentials(contents(project.root, file, MOST_SEARCHED)?.toString("utf8") ?? ""))
        if (this.#first(id, `secret:${file}:${c.what}`))
          out.push(
            `${file} line ${c.line} contains what looks like a live credential (${c.what}). Do not leave it in the code; read it from the environment or a secret store, and tell the person if it may already be exposed.`,
          )
      // On a project that is still being read, an edit does not wait for the answer.
      const { graph } = project
      if (!graph || !this.#first(id, `users:${file}`)) continue
      const users = graph.usedBy(file)
      const role = (wanted: string) => users.filter((u) => graph.files.get(u)?.role === wanted)
      const direct = role("source").length
      const tests = role("test")
      if (direct >= MANY_USERS)
        out.push(
          `${direct} files import ${file}${tests.length ? `; tests that do: ${tests.slice(0, 4).join(", ")}` : "; no test imports it"}.`,
        )
    }
    return out
  }

  /** Counts promises that were tried for the changed files they are about. `seen` is the last edit they can have seen. */
  async tried(root: string, entries: Entry[], seen?: number) {
    const ledger = await this.ledger(root)
    for (const t of await this.#around.trials.touched(Object.keys(ledger.edits)))
      if (t.vouched.length && t.now.state === "works" && entries.some((e) => e.id === t.entry.id))
        checked(ledger, t.entry.title, "trial", true, seen ?? ledger.seq, t.vouched)
    await this.save(root)
  }

  /** Tries again what the changes can have affected: by the program itself, without asking the model anything. */
  async #retry(
    root: string,
    ledger: Ledger,
  ): Promise<{ touched: Touched[]; doubt: Doubt[]; hung: Hung[]; tried: number }> {
    const { trials, permit, changed, log } = this.#around
    const edits = changesOf(ledger)
    const touched = await this.affected(root)
    await trials.settle(
      touched.map((t) => t.entry),
      new Map(touched.map((t) => [t.entry.id, t.now])),
    )
    // Put back as it was, the code is what an earlier answer was about, and nothing has to run for that to count.
    const { open } = standing(ledger)
    const vouching = touched.filter((t) => t.now.fresh && t.vouched.some((f) => open.includes(f)))
    if (vouching.length) {
      await this.tried(
        root,
        vouching.map((t) => t.entry),
      )
      await changed("evidence", root)
    }
    if (ledger.triedAt === ledger.seq) return { touched, doubt: [], hung: [], tried: 0 }
    const last = ledger.triedAt ?? 0
    ledger.triedAt = ledger.seq
    const known = (t: Touched) => Number(!ledger.beside?.includes(t.entry.id))
    const due = touched
      .filter(({ now, entry }) => now.allowed && !entry.touches && !now.fresh)
      .sort((a, b) => known(a) - known(b))
    const started = performance.now()
    const seen = ledger.seq
    const done: Entry[] = []
    for (const { entry } of due.slice(0, TRY.many)) {
      const left = TRY.ms - (performance.now() - started)
      if (left < 2000) break
      try {
        await permit(entry, root)
        await trials.run(entry, ledger.base ?? null, Math.min(left, 20_000), true)
        done.push(entry)
      } catch (x) {
        log(`could not try "${entry.title}"`, x)
      }
    }
    if (done.length) await this.tried(root, done, seen)
    // What was changed since the last time, and what the map can't follow.
    // Something that wasn't there before is mostly not in use yet.
    const fresh = edits.filter(([, at]) => at > last).map(([f]) => f)
    const there =
      ledger.base && fresh.length ? await trials.versions.blobs(ledger.base, fresh) : new Map<string, string>()
    const strange = await trials.hidden(fresh.filter((f) => there.has(f)))
    const { tried, doubt, hung } = strange.length
      ? await this.#aside(root, ledger, touched)
      : { tried: 0, doubt: [], hung: [] }
    if (done.length || tried) {
      await changed("promises")
      await changed("evidence", root)
    }
    return { touched: await this.affected(root), doubt, hung, tried }
  }
  /**
   * The rest of the promises, after a change that can matter to them without anything showing it. Only what broke is
   * worth a word, and it is only held against this work when it was right before it and nobody else changed anything
   * that can matter. Else it is `doubt`, which the person hears of and the agent isn't sent after.
   */
  async #aside(root: string, ledger: Ledger, touched: Touched[]) {
    const { project, trials, permit, log } = this.#around
    const others = project.notebook
      .list("promise")
      .filter((p) => p.status === "active" && !touched.some((t) => t.entry.id === p.id))
    const now = await trials.standing(others)
    const due = others.filter((p) => now.get(p.id)!.answered !== null && owing(now.get(p.id)!))
    const base = ledger.base ?? null
    const first = (e: Entry) => permit(e, root)
    const time = share(performance.now() - (this.#began.get(root) ?? performance.now()))
    const { told, left, hung } = await trials.aside(due, now, time, () => base, log, first)
    ledger.missed = left.map((e) => e.id)
    // What did not hold before is known, or is said when the next conversation begins. That it was put right is news.
    const was = (e: Entry) => isBroken(now.get(e.id)!)
    const repaired = due.filter((e) => told.get(e.id) === "works" && was(e))
    const broke = due.filter((e) => told.get(e.id) === "broke")
    const unclear = due.filter((e) => told.get(e.id) === "not so" && !was(e))
    const beside = (more: Entry[]) =>
      (ledger.beside = [...new Set([...(ledger.beside ?? []), ...more.map((e) => e.id)])])
    beside(repaired)
    if (!broke.length && !unclear.length && !hung.length) return { tried: told.size, doubt: [], hung: [] }
    // What others changed here since the work began, and whether it can matter to one of these.
    const mine = new Set(changesOf(ledger).map(([f]) => f))
    const all = base && (await trials.changed(base))
    const theirs = (all || []).filter((f) => !mine.has(f))
    const strange = !all || (await trials.hidden(theirs)).length > 0
    const led = new Set((await trials.touched(theirs)).map((t) => t.entry.id))
    const alone = (e: Entry) => !strange && !led.has(e.id)
    beside(broke.filter(alone))
    return {
      tried: told.size,
      doubt: [
        ...broke.filter((e) => !alone(e)).map((e) => ({ title: e.title, others: true })),
        ...unclear.map((e) => ({ title: e.title, others: all !== null && !alone(e) })),
      ],
      hung: hung.filter((h) => h.ms >= HANGS && alone(h.entry)),
    }
  }
  /** The promises that the changes of a conversation can affect, and those that they did affect without a visible way. */
  async affected(root: string): Promise<Touched[]> {
    const { project, trials } = this.#around
    const ledger = await this.ledger(root)
    const files = changesOf(ledger).map(([f]) => f)
    const touched = await trials.touched(files)
    const more = (ledger.beside ?? [])
      .filter((id) => !touched.some((t) => t.entry.id === id))
      .map((id) => project.notebook.get(id, "promise"))
      .filter((e): e is Entry => e?.status === "active")
    const now = await trials.standing(more)
    const none = { near: false, files: [], vouched: [], named: [] }
    /** An answer about other code than there is now says nothing, neither that it is broken nor that it is repaired. */
    const known = (s: Standing) => (s.exact ? s : { ...s, state: "untried" as const, cases: [] })
    return [...touched, ...more.map((entry) => ({ entry, now: known(now.get(entry.id)!), ...none }))]
  }

  /** These did not hold when the conversation began, so nothing that is done in it broke them. */
  async began(root: string, broken: Entry[]) {
    const ledger = await this.ledger(root)
    const ids = broken.map((e) => e.id)
    // Picked up again after the work had stopped: what was not broken then was broken by somebody else since. In the
    // middle of the work nobody can say who broke what.
    const rested = !Object.keys(ledger.edits).length || ledger.triedAt === ledger.seq
    if (!rested) return
    ledger.before = [
      ...new Set([
        ...(ledger.before ?? []),
        ...ids.filter((id) => !ledger.bad?.includes(id) && !ledger.missed?.includes(id)),
      ]),
    ]
    await this.save(root)
  }

  /** A promise that was given up, replaced or is tried by another program. The person gets to hear of it once. */
  async dropped(root: string, { id, title, status }: Entry, how: Drop, left: Left) {
    const ledger = await this.ledger(root)
    // Given up or replaced before this work: that it doesn't hold is no news.
    if (status !== "active" && how !== "given up" && !ledger.dropped?.some((d) => d.id === id)) return
    ledger.dropped = [...(ledger.dropped ?? []).filter((d) => d.id !== id || d.how !== how), { id, title, how, left }]
    await this.save(root)
  }

  /**
   * The work has stopped. `said` is for the agent: what is wrong or missing, worst first, once for each time the person
   * speaks; after that it is between the two of them. `line` is for the person: what came of the promises.
   */
  async stopped(root: string): Promise<{ said: { about: string; text: string } | null; line: string }> {
    this.#idle(root)
    const ledger = await this.ledger(root)
    const nothing = !changesOf(ledger).length
    const { notebook } = this.#around.project
    // Given up and taken back again is as if nothing had happened.
    const dropped = (ledger.dropped ?? []).filter(
      (d) => (d.how !== "given up" && d.how !== "replaced") || notebook.get(d.id, "promise")?.status !== "active",
    )
    if (nothing && !dropped.length) return { said: null, line: "" }
    if (ledger.broken?.length) {
      // Looked at again: it may have been put right by other means than an edit seen here.
      ledger.broken = await this.#around.project.broken([...new Set(ledger.broken.map((b) => b.file))])
      await this.#around.changed("evidence", root)
    }
    const { touched, doubt, hung, tried } = nothing
      ? { touched: [], doubt: [], hung: [], tried: 0 }
      : await this.#retry(root, ledger)
    ledger.bad = touched.filter((t) => isBroken(t.now)).map((t) => t.entry.id)
    // Once it holds again, breaking it is news.
    ledger.before = ledger.before?.filter((id) => !touched.some((t) => t.entry.id === id && t.now.state === "works"))
    const same = await this.unchanged(root)
    const { about, lines, asked } = this.#matters(ledger, touched, same, hung, tried > 0, doubt.length > 0)
    const speak = lines.length > 0 && !ledger.spoken && ledger.said !== ledger.seq
    if (speak) {
      ledger.spoken = true
      ledger.said = ledger.seq
      ledger.asked = [...(ledger.asked ?? []), ...asked]
    }
    // The same sentence after every later answer would only teach people not to read it.
    const stand = [tell(touched, ledger.before ?? []), unsure(doubt), silent(hung)].filter(Boolean).join(" ")
    const news = stand !== ledger.told
    ledger.told = stand
    const line = [news ? stand : "", gone(dropped)].filter(Boolean).join(" ")
    ledger.dropped = []
    await this.save(root)
    if (!speak) return { said: null, line }
    const text = remark([
      ...lines,
      "Put right what is wrong. What you can't, or what is theirs to decide, tell the person in a sentence or two, with what they can choose between. Do not repeat what you already told them.",
    ])
    return { said: { about, text }, line }
  }
  /** Edited here, and by now just as it was before the work: there is nothing left to try. */
  async unchanged(root: string): Promise<Set<string>> {
    const { versions } = this.#around.trials
    const { base, edits } = await this.ledger(root)
    const now = base ? await versions.take() : null
    const moved = base && now ? await versions.between(base, now) : null
    return new Set(moved ? Object.keys(edits).filter((f) => !moved.includes(f)) : [])
  }
  #matters(
    ledger: Ledger,
    touched: Touched[],
    same: Set<string>,
    hung: Hung[],
    aside: boolean,
    doubt: boolean,
  ): { about: string; lines: string[]; asked: string[] } {
    const { project } = this.#around
    const { open, failing: red } = standing(ledger)
    const broken = ledger.broken ?? []
    const news = (t: Touched) => !ledger.before?.includes(t.entry.id)
    const failing = touched.filter((t) => t.now.state === "fails" && news(t))
    const stuck = touched.filter((t) => t.now.state === "stuck" && news(t))
    const several = (files: string[]) =>
      files.slice(0, 8).join(", ") + (files.length > 8 ? ` and ${files.length - 8} more` : "")
    const lines = breachLines(
      ledger,
      broken.map((b) => b.file),
    )
    for (const { entry, now } of failing.slice(0, 4)) {
      const wrong = now.cases
        .filter((c) => !c.ok)
        .map((c) => {
          const was = now.before?.find((b) => b.tried === c.tried)
          return `${c.tried}: ${c.got}${was && was.got !== c.got ? ` (before: ${was.got})` : ""}`
        })
      lines.push(
        `The software no longer does what was promised: "${entry.title}" (${entry.id}). ${wrong.join("; ")}. If the person asked for this, write the new promise with \`promise\` and \`replaces\`. If they did not, the code is wrong.`,
      )
    }
    for (const { entry, now } of stuck.slice(0, 4))
      lines.push(
        `"${entry.title}" (${entry.id}) could not be tried with the code as it is now: ${now.note.replace(/[^.!?]$/, "$&.")} ${outdated(entry)}`,
      )
    for (const { entry, usual, ms } of hung.slice(0, 4))
      lines.push(
        `"${entry.title}" (${entry.id}) gave no answer within ${seconds(ms)}, and usually takes ${seconds(usual)}. If that can come from what you changed, look into it: \`try\` gives it more time.`,
      )
    // What a promise was just tried for is not untried, whatever came out.
    const answered = new Set(touched.filter((t) => isBroken(t.now)).flatMap((t) => t.files))
    // A check that failed is known already, and was not asked for in vain.
    // Tests that were touched up after they had run are not what a mistake would hide in.
    const settled = (f: string) => answered.has(f) || same.has(f) || LOOKS.test(f) || roleOf(f) === "test"
    // Nothing shows which of the changes broke it, so none of them is without a finding.
    const unseen = [...failing, ...stuck].some((t) => ledger.beside?.includes(t.entry.id))
    const bare = (red || unseen || doubt || hung.length ? [] : open).filter((f) => !settled(f))
    if (bare.length) {
      const near =
        aside || touched.some((t) => t.now.fresh)
          ? "nothing shows that the promises that were tried come by it"
          : "no promise was tried"
      lines.push(
        `You changed ${several(bare)}, and since then no test has run, ${near}, and nothing else was run that would show a mistake. Run what would, and fix what it finds.`,
      )
    }
    // Where a mistake hurts, something should try it from now on.
    const covered = new Set(touched.flatMap((t) => t.named))
    const asked = Object.keys(ledger.edits).filter((f) => {
      if (!counts(f) || same.has(f) || LOOKS.test(f) || covered.has(f) || ledger.asked?.includes(f) || !languageOf(f))
        return false
      return DELICATE_NAME.test(f) || DELICATE_CODE.test(project.text(f).slice(0, 60_000))
    })
    if (asked.length)
      lines.push(
        `${several(asked)} ${asked.length === 1 ? "looks" : "look"} like money, sign-in or personal data, and no promise is about ${asked.length === 1 ? "it" : "them"}. If you changed what the software does there, write down with \`promise\` what must hold, in the person's words. If only how it is written changed, leave it.`,
      )
    const about = broken.length
      ? "A rule is broken"
      : failing.length
        ? "A promise is broken"
        : stuck.length
          ? "A promise could not be tried"
          : hung.length
            ? "A promise gave no answer"
            : bare.length
              ? "Asked for evidence"
              : "Asked for a promise"
    return { about, lines, asked }
  }

  /**
   * Why a shell command is a question for the person even where commands are allowed: it would run a program that came
   * with the repository and was never allowed here, or say yes in the person's name. Null for every other command. It
   * looks at words, and somebody determined can write around it; the tools themselves can't be talked around.
   */
  question(commands: readonly string[], workdir = ""): string | null {
    const all = commands.join("\n")
    if (!/jidai|cli\.ts|trials|\.\w+/.test(all + workdir)) return null
    const { project, trials } = this.#around
    let strange: Set<string> | undefined
    /** The files of programs that came with the repository and may not run here. */
    const files = () =>
      (strange ??= new Set(
        project.notebook
          .list("promise")
          .filter((p) => !trials.allowed(p))
          .flatMap((p) => project.notebook.program(p)?.file ?? [])
          .map((f) => path.basename(f)),
      ))
    const where = FOREIGN.test(`${workdir}/`)
    return ask(all, 0)

    function ask(command: string, depth: number): string | null {
      if (depth > 4) return null
      // What stands in $(...) or between backticks is a command of its own.
      for (const m of command.matchAll(/\$\(([^()]*)\)|`([^`]*)`/g)) {
        const inner = ask(m[1] ?? m[2], depth + 1)
        if (inner) return inner
      }
      /** Something in this pipeline, or before it in the same command, has to do with the programs. */
      let near = where
      for (const { shown, then } of steps(command)) {
        const words = wordsOf(shown.replace(/^[\s({!]+|[\s)}]+$/g, ""))
        while (/^\w+=/.test(words[0] ?? "")) words.shift()
        const program = path.basename(words[0] ?? "")
        for (const w of SHELLS.test(program) || program === "eval" ? words.slice(1) : [])
          if (/\s/.test(w)) {
            const inner = ask(w, depth + 1)
            if (inner) return inner
          }
        const looks = LOOKING.test(program) && !words.some((w) => /^-(?:exec|execdir|ok|okdir)$/.test(w))
        if (!looks) {
          const yes = ours(words)
          if (yes) return yes
        }
        const names = words.some((w) => FOREIGN.test(`${w}/`) || files().has(path.basename(w)))
        if (names || near) {
          const enters = /^(?:cd|pushd)$/.test(program) && names
          const runs = !looks && !/^(?:cd|pushd|popd|echo|printf|export|set|true)$/.test(program)
          if ((enters || runs) && files().size) return CAME
        }
        near ||= names && (then === "|" || /^(?:cd|pushd|for|cp|mv|ln)$/.test(program))
      }
      return null
    }
    /** Our own command, whatever stands before it. */
    function ours(words: string[]): string | null {
      const at = words.findIndex((w) => path.basename(w) === "jidai" || mine(w))
      if (at < 0) return null
      const rest = words.slice(at + 1).filter((w, i, l) => !/^--?(?:in|by)$/.test(l[i - 1] ?? ""))
      const said = rest.filter((w) => !w.startsWith("-"))
      if (/^(?:accept|agree)$/.test(said[0] ?? "")) return "This says yes in your name."
      if (said[0] === "forget") return "This removes what is kept on this computer about the project."
      const lets = rest.includes("--allow") || (said[0] === "try" && said.length > 1)
      return lets && files().size ? CAME : null
    }
    function mine(word: string): boolean {
      if (path.basename(word) !== "cli.ts") return false
      return (
        path.resolve(project.root, word) === path.join(import.meta.dirname, "cli.ts") || /jidai|PLUGIN_ROOT/.test(word)
      )
    }
  }
}

/** One line for the person, when the work stops. It claims no more than that something was tried. */
function tell(touched: Touched[], before: string[]): string {
  const is = (what: (t: Touched) => boolean) => touched.filter(what)
  const old = is((t) => isBroken(t.now) && before.includes(t.entry.id))
  const bad = is((t) => failed(t.now) && !old.includes(t))
  const stuck = is((t) => t.now.state === "stuck" && !old.includes(t))
  const other = is((t) => t.now.state === "works" && t.now.lapsed === "answers")
  const program = is((t) => t.now.state === "works" && t.now.lapsed === "program")
  const words = is((t) => t.now.state === "works" && t.now.lapsed === "words")
  const works = is((t) => t.now.fresh && !t.now.lapsed)
  const rest =
    touched.length -
    old.length -
    bad.length -
    stuck.length -
    other.length -
    program.length -
    words.length -
    works.length
  const parts = [
    bad.length ? `${bad.length} NOT kept (${bad[0].entry.title})` : "",
    stuck.length ? `${stuck.length} could not be tried (${stuck[0].entry.title})` : "",
    other.length ? `${other.length} no longer as you agreed (${other[0].entry.title})` : "",
    program.length ? `${program.length} tried by another program than when you agreed (${program[0].entry.title})` : "",
    words.length ? `${words.length} worded differently than when you agreed (${words[0].entry.title})` : "",
    works.length ? `${works.length} tried with this code and working` : "",
    old.length ? `${old.length} not kept before either (${old[0].entry.title})` : "",
    rest ? `${rest} not tried since` : "",
  ].filter(Boolean)
  return parts.length
    ? `This change can affect ${touched.length} ${touched.length === 1 ? "promise" : "promises"}: ${parts.join(", ")}.`
    : ""
}
/** What is not kept any more, though nothing shows that this work did it. `others` were at work here as well. */
type Doubt = { title: string; others: boolean }
function unsure(doubt: Doubt[]): string {
  const say = (list: Doubt[], why: string) => {
    const names = list.slice(0, 3).map((d) => `"${d.title}"`)
    const more = list.length > 3 ? ` and ${list.length - 3} more` : ""
    return list.length ? `No longer kept: ${names.join(", ")}${more}. ${why}` : ""
  }
  const theirs = "Others changed files here as well, so whose change it was is not known."
  const lost = "The version from before could not be tried, so it is not known whether this work did it."
  const [a, b] = [doubt.filter((d) => d.others), doubt.filter((d) => !d.others)]
  return [say(a, theirs), say(b, lost)].filter(Boolean).join(" ")
}
const seconds = (ms: number) => `${ms < 950 ? (ms / 1000).toFixed(1) : Math.round(ms / 1000)} s`
const silent = (hung: Hung[]) =>
  hung
    .slice(0, 2)
    .map((h) => `"${h.entry.title}" gave no answer within ${seconds(h.ms)}, and usually takes ${seconds(h.usual)}.`)
    .join(" ")
/** Every file that was changed in a conversation, with the last edit. */
const changesOf = (l: Ledger): [string, number][] => Object.entries({ ...l.texts, ...l.edits })
/** What a promise that doesn't hold can disappear behind. */
function gone(dropped: NonNullable<Ledger["dropped"]>): string {
  const then = { kept: "", broken: ", which did not hold at that moment", untried: ` (${UNTRIED})` }
  const names = (how: Drop, left?: Left) =>
    dropped
      .filter((d) => d.how === how && (!left || d.left === left))
      .map((d) => `"${d.title}"${left ? "" : then[d.left]}`)
      .join("; ")
  const told: [string, string][] = [
    ["Given up", names("given up")],
    ["Replaced while it did not hold", names("replaced", "broken")],
    [`Replaced, and ${UNTRIED}`, names("replaced", "untried")],
    ["Its program was changed while it did not hold", names("program changed", "broken")],
    [`Its program was changed, and the one before was ${UNTRIED}`, names("program changed", "untried")],
    ["Said to rest on other files while it did not hold or could not be tried", names("files changed", "broken")],
    [`Said to rest on other files, and ${UNTRIED}`, names("files changed", "untried")],
  ]
  return told
    .filter(([, list]) => list)
    .map(([what, list]) => `${what}: ${list}.`)
    .join(" ")
}
const UNTRIED = "not tried since something changed"

const breachLines = (ledger: Ledger, files: string[]): string[] =>
  (ledger.broken ?? [])
    .filter((b) => files.includes(b.file))
    .slice(0, 5)
    .map(
      (b) =>
        `${b.file} ${b.what}. That breaks a rule of this project: "${b.rule}" (${b.id}: ${b.why}). Change the code so that the rule holds. If you think the rule itself is wrong here, do not work around it: ask the person.`,
    )
