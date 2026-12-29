// Tries what was promised, and remembers what came out.
//
// A promise says in the person's words what the software does. Its trial is a small program that uses the software and
// prints what it tried and what came out, one line of JSON each. This file runs it, on the project as it is and on an
// earlier version of it, and works out what the last answers still say about the code on disk. No model writes any of
// that down. What was seen is kept on this computer and never travels with the notebook: a repository can bring
// promises, but not the claim that they are kept.
import { spawn, spawnSync } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { homedir, tmpdir } from "node:os"
import path from "node:path"
import type { Graph } from "./atlas/graph.ts"
import { languageOf } from "./atlas/languages.ts"
import { SKIP } from "./atlas/scan.ts"
import { contents, inside } from "./files.ts"
import { git } from "./git.ts"
import { oneLine } from "./plain.ts"
import { RUNNERS, type Acceptance, type Entry, type Runner } from "./notebook.ts"
import type { Project } from "./project.ts"
import { Versions } from "./versions.ts"
import { notIgnored } from "./worktree.ts"

export type Case = { tried: string; got: string; ok: boolean }
/** `unknown`: it could not be tried, which says nothing about the promise. */
export type Look = {
  outcome: "yes" | "no" | "unknown"
  cases: Case[]
  note: string
  ms: number
  /** Everything it tried, by name, also what is not kept in `cases`. */ names: string[]
  /** It was stopped because it took too long. */ late?: true
}
export type Run = Look & {
  at: number
  /** The project as it was then. */
  version: string | null
  /** What was promised and what tried it, so that neither can be changed under an old answer. */
  claim: string
  program: string
  /** What came out before it came out like this. */
  before: Case[] | null
  /** Whether that was on the version from before the work, which `base` names, or simply the last time. */
  against: "version" | "last" | null
  base: string | null
  /** The promise's own files as they were, read from the disk and not from git: path to content. */
  own: Record<string, string>
  /** The folder it was tried in. A repository can have several. */
  root: string
  /** Files that changed while it was tried, such as a log of the software's own, and what was in them then. */
  wrote: Record<string, string>
  /** Those of them that weren't there before. */ made?: string[]
}
/**
 * What a trial that nobody asked for says. Of something that is not so now: it was right in the version it was held
 * against, it was no better then, or there is nothing to hold it against. `unclear`: there was no answer, and nothing
 * is recorded.
 */
export type Told = "works" | "broke" | "was so" | "not so" | "unclear"
/**
 * What changed between two versions: `from` was right, and `to` is where it was seen not to be. `now`: that is the code
 * as it is. `rest`: what nothing visible connects with it.
 */
export type Causes = { from: string; to: string; now: boolean; moved: string[]; connected: string[]; rest: string[] }
/** It gave no answer in `ms`, and `usual` is far less. */
export type Hung = { entry: Entry; usual: number; ms: number }
/** It was tried and gave no answer, for this reason. */
export type Quiet = { entry: Entry; note: string }
type Seen = {
  runs: Run[]
  agreed?: { at: number; answers: string; program: string; cases?: Case[]; claim?: string }
  /** It was stopped because somebody was waiting: when, with which code, and how long it was given. */
  late?: { at: number; ms: number; version: string | null }
}
type Book = {
  format: 2
  allowed: Record<string, number>
  promises: Record<string, Seen>
  /** Questions that the person said don't apply to this project. */ beside: string[]
  /** What was accepted on this computer by the person at it. */ accepted: Yes[]
  /** Programs that were written on this computer, whether or not they may run. */ written: string[]
  /** The branches on which something was tried here. */ branches: string[]
}
/** A yes, as far as it takes to tell it from a line that somebody else wrote into the notebook. */
type Yes = { at: number; version: string; commit: string | null; said?: string }
const saidIn = (a: Acceptance) => hash(a.by, a.note, JSON.stringify(a.open ?? []), String(a.script === true))

export type Standing = {
  /**
   * What the last look still says about the code on disk. `moved`: its own files have changed since. `stuck`: it could
   * not be tried with the code as it is now, so an earlier answer says nothing.
   */
  state: "works" | "fails" | "moved" | "stuck" | "untried"
  /** It worked, and nothing at all that can matter has changed since. */ fresh: boolean
  /** Whatever the state is, it is about exactly the code that there is now. */ exact: boolean
  at: number | null
  /** The last answers there were, and when they came: not now, when it is `moved` or `stuck`. */
  cases: Case[]
  answered: number | null
  before: Case[] | null
  /** Its own files that changed since it was last tried. */ moved: string[]
  /** Other changed files that lead to them, or that they lead to. */ connected: string[]
  /** Changed files with no connection that can be seen here. */ others: number
  /** Those of them that can matter without anything showing it (`Trials.hidden`). */ hidden: string[]
  /** All that changed since, of whatever kind. Null when that can't be told. */ changed?: string[] | null
  /** What keeps an old answer from counting, or why it could not be tried. */ note: string
  /** When the person said that exactly these answers are right. */ agreed: number | null
  /** The person agreed once, and since then the answers or the program changed. */ lapsed:
    "" | "answers" | "program" | "words"
  /** Its program was written or allowed on this computer. */ allowed: boolean
  /** Nothing of it was written or tried here: it came with the project. */ foreign: boolean
  /** It did at some time what was promised, on this computer. */ held: boolean
  /** Names the program and the answers that this is about, so that a yes can be tied to what was on the screen. */
  program: string
  answers: string
}
/**
 * Something that was tried and wasn't so, also when its files changed since: that makes no failure go away. What can't
 * be tried any more is something else, whatever came out before.
 */
export const failed = (s: Pick<Standing, "state" | "cases">) =>
  s.state === "fails" || (s.state !== "works" && s.state !== "stuck" && s.cases.some((c) => !c.ok))
/** What a person has to know about first: it doesn't do it, or can't even be tried with the code as it is. */
export const broken = (s: Pick<Standing, "state" | "cases">) => failed(s) || s.state === "stuck"

/**
 * A promise that a change can affect. `files` are the changed files that lead to it, `vouched` those among them that its
 * program really comes by: a promise about a folder says nothing about every file in it. `named` are those it names.
 */
export type Touched = {
  entry: Entry
  now: Standing
  near: boolean
  files: string[]
  vouched: string[]
  named: string[]
}

/** Something changed since it was last tried that can matter to it, whether or not anything visible leads there. */
export const owing = (s: Standing) => s.moved.length + s.connected.length + s.hidden.length > 0
/** What nothing visible connects with a change is tried as well, for at most this long. */
export const ASIDE = 5000

const hash = (...parts: string[]) => createHash("sha256").update(parts.join("\0")).digest("hex").slice(0, 24)
const answersOf = (cases: Case[]) => hash(...cases.flatMap((c) => [c.tried, c.got]))
const LONGEST = 60_000
const MOST_CASES = 12
/** Runs that are kept of each promise, for each folder it is tried in, and the most folders. */
const KEEP = { yes: 5, no: 3, unknown: 1 }
const FOLDERS = 6
/** Beside the code, and never the code. */
const MADE = /^\.DS_Store$|\.pyc$|^\.(?:pytest|mypy|ruff)_cache$/
/** Of a folder that a promise names, at most this many files are looked at one by one. */
const MOST_OWN = 3000

const COMMAND: Record<Runner, string[]> = {
  node: ["node"],
  python3: ["python3"],
  bash: ["bash"],
  ruby: ["ruby"],
  php: ["php"],
  deno: ["deno", "run", "-A"],
  bun: ["bun"],
}
/** Python and Ruby read a program in the coding that its first lines name, and it is shown as UTF-8: a comment for the reader can be code for them. */
const RECODED = "It names another coding than UTF-8, so it would do something else than it says."
const recoded = (runner: Runner, text: string): boolean => {
  if (runner !== "python3" && runner !== "ruby") return false
  // Only a comment can name it. For Ruby a line ends nowhere else than at \n, however it looks.
  const top = text
    .split(runner === "ruby" ? "\n" : /\r\n?|\n/)
    .slice(0, 2)
    .filter((l) => /^\s*#/.test(l))
  return (
    (runner === "ruby" && /^\uFEFF?#!.*\s-\w*[KE]/s.test(top[0] ?? "")) ||
    [...top.join("\n").matchAll(/coding\s*[:=]\s*["']?([-\w.]+)/gi)].some(
      (m) => !/^(?:utf[-_]?8(?:[-_]\w+)?|(?:us-)?ascii)$/i.test(m[1]),
    )
  )
}
/** An app started from the Dock knows less of this computer's programs than a terminal does. */
const places = () =>
  [
    process.env.PATH,
    "/opt/homebrew/bin",
    "/usr/local/bin",
    ...["bin", ".local/bin", ".bun/bin", ".deno/bin"].map((d) => path.join(homedir(), d)),
  ].join(path.delimiter)
const line = (s: string, max: number) => {
  const t = oneLine(s.replaceAll(homedir(), "~"))
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

/**
 * Reads what a trial printed: a line of JSON for each thing it tried. JavaScript leaves out what is undefined, and that
 * is exactly what comes out of software that broke, so a line without an answer is an answer: nothing, and not right.
 */
export const read = (output: string): Case[] => shorten(everything(output))
function everything(output: string): Case[] {
  const found: Case[] = []
  for (const row of output.split("\n")) {
    if (!row.trim().startsWith("{")) continue
    try {
      const { tried, got, ok } = JSON.parse(row) as Record<string, unknown>
      if (typeof tried !== "string" || !tried.trim()) continue
      const said = got === undefined || got === null ? "" : typeof got === "string" ? got : JSON.stringify(got)
      found.push({ tried: line(tried, 160), got: line(said, 300) || "nothing", ok: ok === true })
    } catch {
      // Something else that starts with a brace.
    }
  }
  return found
}
function shorten(found: Case[]): Case[] {
  if (found.length <= MOST_CASES) return found
  // More than anybody reads. What went wrong is never among what is left out.
  const bad = found.filter((c) => !c.ok).slice(0, MOST_CASES)
  const kept = new Set([...bad, ...found.filter((c) => c.ok).slice(0, MOST_CASES - bad.length)])
  return found.filter((c) => kept.has(c))
}

/** Programs that are running, and folders in use: whatever ends this process ends them too. */
const running = new Set<number>()
const folders = new Set<string>()
const end = (pid: number, sign = -1) => {
  try {
    process.kill(sign * pid, "SIGKILL")
  } catch {
    // It has ended by itself.
  }
}
/** Removes a folder of ours. A program can have made parts of it read-only, and that is no reason to lose its answers. */
function discard(folder: string) {
  folders.delete(folder)
  try {
    rmSync(folder, { recursive: true, force: true })
  } catch {
    spawnSync("chmod", ["-R", "u+rwX", folder])
    try {
      rmSync(folder, { recursive: true, force: true })
    } catch {
      // The system clears its temporary folder.
    }
  }
}
/** Processes that were given this folder, whoever started them. */
async function holding(folder: string): Promise<number[]> {
  if (process.platform === "linux")
    return readdirSync("/proc")
      .filter((p) => /^\d+$/.test(p))
      .filter((p) => {
        try {
          return readFileSync(`/proc/${p}/environ`, "utf8").includes(folder)
        } catch {
          return false
        }
      })
      .map(Number)
  const { stdout } = spawnSync("ps", ["-axww", "-E", "-o", "pid=,command="], { encoding: "utf8", maxBuffer: 1 << 26 })
  return (stdout ?? "")
    .split("\n")
    .filter((l) => l.includes(folder))
    .map((l) => Number.parseInt(l, 10))
    .filter((p) => p > 1 && p !== process.pid)
}
function leave() {
  for (const group of running) end(group)
  for (const folder of folders) discard(folder)
}
let guarded = false
function guard() {
  if (guarded) return
  guarded = true
  process.once("exit", leave)
}
/** For a program of ours that somebody can stop. A server that we are only a part of has its own way to end. */
export function leaveOnSignal() {
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
    process.once(signal, () => {
      leave()
      process.exit(130)
    })
}

/**
 * Runs a program with the project as its current folder, and reads what it says. What runs is the text that was read
 * and allowed, in a folder of its own: not whatever the file says by now, and with nothing lying beside it that the
 * program would load without anybody having seen it.
 */
export async function execute(runner: Runner, text: string, cwd: string, limit = LONGEST): Promise<Look> {
  const started = performance.now()
  if (recoded(runner, text))
    return { outcome: "unknown", cases: [], note: `${RECODED} It was not run.`, ms: 0, names: [] }
  guard()
  const place = mkdtempSync(path.join(tmpdir(), "trial-"))
  folders.add(place)
  const tmp = path.join(place, "data")
  mkdirSync(tmp)
  const file = path.join(place, `trial.${RUNNERS[runner]}`)
  writeFileSync(file, text)
  // Packages are looked for from where a program lies.
  if (existsSync(path.join(cwd, "node_modules")))
    symlinkSync(path.join(cwd, "node_modules"), path.join(place, "node_modules"))
  const [program, ...args] = COMMAND[runner]
  const { code, out, err, late } = await new Promise<{ code: number | null; out: string; err: string; late: boolean }>(
    (resolve) => {
      let out = ""
      let err = ""
      let late = false
      // A group of its own, so that a server it started ends with it.
      const child = spawn(program, [...args, file], {
        cwd,
        detached: true,
        env: {
          ...process.env,
          PATH: places(),
          TRIAL_TMP: tmp,
          PYTHONPATH: cwd,
          // Otherwise trying it writes beside the code, and that reads as a change to it.
          PYTHONDONTWRITEBYTECODE: "1",
          NO_COLOR: "1",
          FORCE_COLOR: "0",
          CI: "1",
        },
        stdio: ["ignore", "pipe", "pipe"],
      })
      if (child.pid) running.add(child.pid)
      const stop = () => {
        if (!child.pid) return
        end(child.pid)
        running.delete(child.pid)
        // Something it started on its own may still hold these.
        child.stdout.destroy()
        child.stderr.destroy()
      }
      const timer = setTimeout(() => {
        late = true
        stop()
      }, limit)
      child.stdout.on("data", (b) => (out = (out + b).slice(-200_000)))
      child.stderr.on("data", (b) => (err = (err + b).slice(-20_000)))
      child.once("error", (e) => {
        clearTimeout(timer)
        resolve({
          code: null,
          out,
          err: /ENOENT/.test(String(e)) ? `${program} is not installed here` : String(e),
          late,
        })
      })
      child.once("exit", (code) => {
        clearTimeout(timer)
        // What it left running would keep the pipes open.
        setTimeout(() => {
          stop()
          resolve({ code, out, err, late })
        }, 40)
      })
    },
  )
  // One that made itself independent doesn't end with the group, but it still has the name of its folder.
  if (/detached|setsid|setpgrp|nohup|daemon/i.test(text)) for (const pid of await holding(place)) end(pid, 1)
  discard(place)
  const all = everything(out)
  const cases = shorten(all)
  const names = all.slice(0, 500).map((c) => hash(c.tried).slice(0, 8))
  const ms = Math.round(performance.now() - started)
  /** The line that says what went wrong, or else the last few. */
  const last = (s: string) => {
    const rows = s.split("\n").filter((l) => l.trim() && !/^\s*(?:at |Node\.js v)/.test(l))
    const why = rows.find((l) => /^\s*(?:\w+\.)*\w*(?:Error|Exception)\b.*:|^\s*(?:error|fatal|panic)\b/i.test(l))
    const where = [`file://${cwd}/`, `${cwd}/`, `${place}/`].flatMap((p) => [p, p.replaceAll(homedir(), "~")])
    return where.reduce((text, p) => text.replaceAll(p, ""), line(why ?? rows.slice(-3).join(" "), 400))
  }
  const unknown = (note: string): Look => ({ outcome: "unknown", cases, note, ms, names })
  if (late) return { ...unknown(`It was still running after ${Math.round(limit / 1000)} seconds.`), late }
  if (cases.some((c) => !c.ok)) return { outcome: "no", cases, note: "", ms, names }
  if (code !== 0) return unknown(last(err) || last(out) || `It ended with code ${code}.`)
  if (!cases.length) return unknown("It ran and reported nothing that it tried.")
  return { outcome: "yes", cases, note: "", ms, names }
}

const gone = (pid: number) => {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return false
  } catch (e) {
    return (e as { code?: string }).code === "ESRCH"
  }
}
/** Waits without giving anybody else a turn. Only ever for the blink that another process needs. */
const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

export class Trials {
  readonly versions: Versions
  readonly #project: Project
  readonly #file: string
  readonly #between = new Map<string, Promise<string[] | null>>()
  readonly #busy = new Map<string, { key: string; run: Promise<Run & { told?: Told }> }>()
  /** What was in a file, by the moment it was last written, so that it isn't read at every question. */
  readonly #contents = new Map<string, { seen: string; hash: string }>()
  constructor(project: Project) {
    this.#project = project
    this.versions = new Versions(project.root, project.notebook.cacheDir, () => this.#spoken())
    this.#file = path.join(project.notebook.cacheDir, "tried.json")
  }

  #book(): Book {
    // Ids are file names that a repository can choose, `constructor` among them.
    const own = <T>(o: unknown): Record<string, T> =>
      Object.assign(Object.create(null), o && typeof o === "object" && !Array.isArray(o) ? o : {})
    try {
      const b = JSON.parse(readFileSync(this.#file, "utf8")) as Partial<Book> | null
      if (b?.format === 2) {
        const promises = own<Seen>(b.promises)
        for (const id of Object.keys(promises)) if (!Array.isArray(promises[id]?.runs)) delete promises[id]
        const { beside = [], accepted = [], written = [], branches = [] } = b
        return { format: 2, allowed: own(b.allowed), promises, beside, accepted, written, branches }
      }
    } catch {
      // Nothing was tried here yet, or the file is damaged: then nothing is known, and that is what will be said.
    }
    return { format: 2, allowed: own({}), promises: own({}), beside: [], accepted: [], written: [], branches: [] }
  }
  /** The versions that an answer or a yes is about. The others may go. */
  #spoken(): string[] {
    const runs = Object.values(this.#book().promises).flatMap((p) => p.runs.flatMap((r) => [r.version, r.base]))
    return [...runs, ...this.#project.notebook.acceptances().map((a) => a.version)].filter((v) => v !== null)
  }
  /** Read and written in one go. Other windows, and other folders of the same repository, write here as well. */
  #change(what: (b: Book) => void) {
    mkdirSync(path.dirname(this.#file), { recursive: true })
    const lock = `${this.#file}.lock`
    let held = false
    for (let i = 0; i < 150 && !held; i++)
      try {
        writeFileSync(lock, String(process.pid), { flag: "wx" })
        held = true
      } catch {
        try {
          // Left behind by a process that was stopped at the wrong moment.
          if (gone(Number(readFileSync(lock, "utf8"))) || Math.abs(Date.now() - statSync(lock).mtimeMs) > 5000)
            rmSync(lock, { force: true })
          else pause(20)
        } catch {
          // Gone in the meantime.
        }
      }
    try {
      const b = this.#book()
      what(b)
      const next = `${this.#file}.${randomBytes(4).toString("hex")}`
      writeFileSync(next, JSON.stringify(b))
      renameSync(next, this.#file)
    } finally {
      if (held) rmSync(lock, { force: true })
    }
  }

  #program(e: Entry) {
    const p = this.#project.notebook.program(e)
    // What it reaches is part of what a person allows.
    return p && e.with ? { ...p, id: hash(e.with, p.text, e.touches ?? "") } : null
  }
  allowed(e: Entry): boolean {
    const p = this.#program(e)
    return p !== null && this.#book().allowed[p.id] !== undefined
  }
  /**
   * From now on this program, exactly as it is, may run on this computer. With `read`, the name of the program that the
   * person had in front of them, only if it is still that one.
   */
  allow(e: Entry, read?: string): boolean {
    const p = this.#program(e)
    if (!p || (read !== undefined && read !== p.id)) return false
    this.#change((b) => (b.allowed[p.id] = Date.now()))
    return true
  }
  /** Questions put away, and versions accepted here: a yes that came with the notebook is somebody else's. */
  get beside(): string[] {
    return this.#book().beside
  }
  putBeside(question: string, yes: boolean) {
    this.#change((b) => (b.beside = [...b.beside.filter((q) => q !== question), ...(yes ? [question] : [])]))
  }
  /** Compared in full: the moment alone stands in the notebook, for anybody to copy. */
  acceptedHere(a: Acceptance): boolean {
    return this.#book().accepted.some(
      (x) => x.at === a.at && x.version === a.version && x.commit === a.commit && (x.said ?? saidIn(a)) === saidIn(a),
    )
  }
  noteAccepted(a: Acceptance) {
    const { at, version, commit } = a
    this.#change((b) => b.accepted.push({ at, version, commit, said: saidIn(a) }))
  }
  /** Its program was written here, just now. That alone doesn't let it run. */
  noteWritten(e: Entry) {
    const p = this.#program(e)
    if (p) this.#change((b) => (b.written = [...b.written.filter((x) => x !== p.id), p.id].slice(-400)))
  }
  /** The branch at this moment: empty when none is checked out, null without git. */
  #branch(): Promise<string | null> {
    return git(this.#project.root, ["branch", "--show-current"]).then(
      (s) => s.trim(),
      () => null,
    )
  }
  /**
   * Whether promises may be tried here without anybody asking. Not on a branch where nothing was tried yet: it can be
   * somebody else's, checked out only to be read, and trying a promise runs its code.
   */
  async home(): Promise<boolean> {
    const branch = await this.#branch()
    return branch === null || (branch !== "" && this.#book().branches.includes(branch))
  }
  /** What is asked: with another program or other words it is something else. */
  #question = (e: Entry): string => `${e.id} ${this.name(e)} ${hash(e.title)}`
  /** The name that this text has as the program of a promise, whatever its file says by now. */
  nameOf = (e: Entry, text: string): string =>
    hash(e.with ?? "", text.endsWith("\n") ? text : `${text}\n`, e.touches ?? "")
  /** The name of the program as it is now. */
  name = (e: Entry): string => this.#program(e)?.id ?? ""
  /** Why its text can't be trusted to say what it does, if so. */
  hides(e: Entry): string {
    const p = this.#program(e)
    return p && recoded(e.with ?? "node", p.text) ? RECODED : ""
  }
  /** The command as a person would type it. */
  command(e: Entry): string {
    const p = this.#program(e)
    return p && e.with ? [...COMMAND[e.with], p.file.replace(homedir(), "~")].join(" ") : ""
  }

  /**
   * The person says that the answers they are looking at are right, or takes it back. `answers` names what was on their
   * screen (Standing.answers): when something else came out in the meantime, nothing is recorded.
   */
  async agree(e: Entry, answers: string | null): Promise<boolean> {
    const now = (await this.standing([e])).get(e.id)!
    if (answers !== null && (!now.cases.length || now.answers !== answers)) return false
    this.#change((b) => {
      const seen = (b.promises[e.id] ??= { runs: [] })
      if (answers !== null)
        seen.agreed = { at: Date.now(), answers, program: now.program, cases: now.cases, claim: hash(e.title) }
      else delete seen.agreed
    })
    return true
  }

  /**
   * Tries a promise on the project as it is. With `from`, an earlier version, it is tried there as well, which shows
   * whether the program can tell the two apart. With `hurry` somebody is waiting: when `limit` is over, nothing is
   * recorded, because that says nothing about the software. Whoever calls this has asked for permission.
   */
  run(
    e: Entry,
    from: string | null = null,
    limit = LONGEST,
    hurry = false,
    aside = false,
  ): Promise<Run & { told?: Told }> {
    // Asked twice at once, it runs once. With another program or other words it is another question, and held against
    // another version it is one as well, which waits: two of the same would be in each other's way.
    const id = this.#question(e)
    const key = `${from} ${aside}`
    const busy = this.#busy.get(id)
    if (busy?.key === key) return busy.run
    const first = busy ? busy.run.catch(() => null) : Promise.resolve(null)
    const run = first
      .then(() => this.#run(e, from, limit, hurry, aside))
      .finally(() => {
        if (this.#busy.get(id)?.run === run) this.#busy.delete(id)
      })
    this.#busy.set(id, { key, run })
    return run
  }
  async #run(
    e: Entry,
    from: string | null,
    limit: number,
    hurry: boolean,
    aside: boolean,
  ): Promise<Run & { told?: Told }> {
    const program = this.#program(e)
    if (!program || !e.with) throw new Error(`Nothing tries "${e.title}" yet.`)
    // The last door, whoever knocks.
    if (!this.allowed(e)) throw new Error(`The program that tries "${e.title}" was never allowed on this computer.`)
    const { root } = this.#project
    const [version, own] = [await this.versions.take(), await this.#print(e)]
    const until = performance.now() + limit
    let look = await execute(e.with, program.text, root, limit)
    // When something seems wrong, being sure of it is worth more than the time that was meant for it.
    const sure = (least = Math.min(look.ms * 1.5 + 500, ASIDE)) => Math.max(until - performance.now(), least)
    // Stopped because somebody was waiting, and not because it hangs: that says nothing about the software.
    if (look.late && hurry) {
      this.#change((b) => ((b.promises[e.id] ??= { runs: [] }).late = { at: Date.now(), ms: limit, version }))
      throw new Error(`There was not enough time to try "${e.title}".`)
    }
    /** The same twice, with the code that it began with. */
    let steady = true
    // A red mark that turns out to be a full disk or a busy port teaches people to ignore red marks.
    if (look.outcome === "no" && !e.touches) {
      const again = await execute(e.with, program.text, root, hurry ? sure(aside ? undefined : 1000) : limit)
      if (again.late && hurry) throw new Error(`There was not enough time to try "${e.title}" twice.`)
      // An order number or a time may differ. Whether each thing is so may not.
      const signs = (l: Look) => l.cases.map((c) => c.ok).join()
      steady = again.outcome === "no" && signs(again) === signs(look)
      look = steady
        ? again
        : { ...again, outcome: "unknown", note: "It gave different answers when it was tried twice." }
    }
    if (differ(own, await this.#print(e)).length) {
      steady = false
      look = { ...look, outcome: "unknown", note: "Its files changed while it was being tried." }
    }
    const earlier = (this.#book().promises[e.id]?.runs ?? []).filter((r) => r.program === program.id)
    const old = earlier.findLast((r) => r.outcome !== "unknown")
    // The same program that suddenly tries less may not have got to the end of what it does. When it does so twice,
    // there is less to try: a product that is no longer sold.
    if (look.outcome === "yes" && old && look.names.length < (old.names ?? old.cases).length) {
      const missing = old.cases.find((c) => !look.cases.some((x) => x.tried === c.tried))
      const about = missing ? ` It said nothing about "${missing.tried}".` : ""
      const last = earlier.at(-1)!
      const same = last.outcome === "unknown" && last.names?.join() === look.names.join()
      const note = `It tried fewer things than before.${about}`
      look = { ...look, outcome: same ? "yes" : "unknown", note }
    }

    // What came out before the work, if that can be known, and else the last time it was something different.
    let before: Case[] | null = null
    let against: Run["against"] = null
    let base: string | null = null
    let told: Told = look.outcome === "yes" ? "works" : look.outcome === "no" ? "not so" : "unclear"
    const other = from !== null && from !== version && !e.touches
    if (other && !(aside && look.outcome !== "no")) {
      const known =
        earlier.find((r) => r.base === from && r.before)?.before ??
        earlier.findLast((r) => r.version === from && r.outcome !== "unknown")?.cases
      const then = known ? null : await this.#earlier(e.with, program.text, from, aside ? sure() : limit)
      const cases = known ?? then?.cases ?? []
      if (cases.length) [before, against, base] = [cases, "version", from]
      if (look.outcome === "no") {
        const right = (c: Case) => cases.some((b) => b.tried === c.tried && b.ok)
        if (cases.length)
          told = cases.every((c) => c.ok) || look.cases.some((c) => !c.ok && right(c)) ? "broke" : "was so"
        // It gave no answer there either.
        else if (then && !then.late) told = "was so"
      }
    } else if (look.outcome === "no" && from !== null && from === version) told = "was so"
    // Nobody asked, and there is no answer. When the earlier version gives one, and this one doesn't once more, that is
    // because of the code. Else something was in the way, such as a port in use, and then nothing was tried.
    if (aside && look.outcome === "unknown") {
      const then = other && steady ? await this.#earlier(e.with, program.text, from, sure()) : null
      const answered = then !== null && then.outcome !== "unknown"
      const again = answered ? await execute(e.with, program.text, root, sure()) : null
      if (answered && again?.outcome === "unknown" && !again.late) {
        told = "broke"
        if (then.cases.length) [before, against, base] = [then.cases, "version", from]
      } else {
        const now = { at: Date.now(), version, claim: hash(e.title), program: program.id, own, root: hash(root) }
        return { ...look, ...now, wrote: {}, before: null, against: null, base: null, told }
      }
    }
    // Nothing to compare with, or nothing different: then the last time it was different says more.
    const same = (cases: Case[]) => answersOf(cases) === answersOf(look.cases)
    if (old && (!before || same(before))) {
      const [was, how, where] = same(old.cases)
        ? [old.before, old.against, old.base]
        : [old.cases, "last" as const, null]
      if (was && !same(was)) [before, against, base] = [was, how, where]
    }
    // What the software wrote by being tried is no change that somebody made. Code is, whoever wrote it.
    const after = await this.versions.take()
    const { scan } = await this.#project.facts()
    const made = version && after ? ((await this.versions.between(version, after)) ?? []) : []
    const wrote: Record<string, string> = {}
    for (const f of made.slice(0, 200)) if (!scan.files.get(f)?.language && !languageOf(f)) wrote[f] = this.#look(f)
    const names = Object.keys(wrote)
    const there = names.length ? await this.versions.blobs(version!, names) : new Map<string, string>()
    const branch = await this.#branch()
    const run: Run = {
      ...look,
      at: Date.now(),
      version,
      claim: hash(e.title),
      program: program.id,
      before,
      against,
      base,
      own,
      wrote,
      made: names.filter((f) => !there.has(f)),
      root: hash(root),
    }
    this.#change((b) => {
      const seen = (b.promises[e.id] ??= { runs: [] })
      // In the order they were made, whatever the clock says.
      const all = [...seen.runs, run]
      const roots = [...new Set(all.map((r) => r.root).reverse())].slice(0, FOLDERS)
      const kept = new Set(
        roots.flatMap((where) => {
          const here = all.filter((r) => r.root === where)
          const since = here.slice(here.findLastIndex((r) => r.outcome === "yes") + 1)
          // The first that wasn't so says since when, however often it was tried after that.
          return (["yes", "no", "unknown"] as const).flatMap((o) => [
            ...since.filter((r) => r.outcome === o).slice(0, 1),
            ...here.filter((r) => r.outcome === o).slice(-KEEP[o]),
          ])
        }),
      )
      seen.runs = all.filter((r) => kept.has(r))
      if (branch) b.branches = [...b.branches.filter((x) => x !== branch), branch].slice(-100)
    })
    return { ...run, told }
  }
  /** What came out in an earlier version. Null when there is no going back to it. */
  async #earlier(runner: Runner, text: string, version: string, limit: number): Promise<Look | null> {
    const dir = mkdtempSync(path.join(tmpdir(), "before-"))
    folders.add(dir)
    try {
      const copy = path.join(dir, path.basename(this.#project.root))
      if (!(await this.versions.open(version, copy))) return null
      return await execute(runner, text, copy, Math.min(limit, 20_000))
    } finally {
      discard(dir)
    }
  }

  /** The files a promise is about: those it names, and those its program names. */
  async #places(e: Entry): Promise<string[]> {
    const { scan } = await this.#project.facts()
    const text = this.#program(e)?.text ?? ""
    const named = [...text.matchAll(/["'`](?:\.{0,2}\/)*([\w@][\w@./-]*)["'`]/g)].map((m) => m[1])
    return [...new Set([...e.paths, ...named.filter((p) => scan.files.has(p))])]
  }
  async #own(e: Entry): Promise<(file: string) => boolean> {
    // Nobody said what it rests on, so it could be anything.
    if (!e.paths.length) return counts
    const places = await this.#places(e)
    return (f) => places.some((p) => f === p || f.startsWith(`${p}/`))
  }
  /**
   * Its own files as they are on the disk at this moment. Not asked of git, which doesn't look at what it is told to
   * ignore, at submodules, or behind a link, and a promise can be about any of these.
   */
  async #print(e: Entry): Promise<Record<string, string>> {
    const { root } = this.#project
    const found: Record<string, string> = Object.create(null)
    let left = MOST_OWN
    const top = realpathSync(root)
    const been = new Set<string>()
    const add = (name: string) => {
      try {
        const file = realpathSync(path.join(root, name))
        const within = file === top || file.startsWith(path.join(top, path.sep))
        if (within && statSync(file).isDirectory()) {
          // Links can lead round in a circle.
          if (been.has(file)) return
          been.add(file)
          for (const d of readdirSync(file).sort()) if (left > 0 && !SKIP.has(d) && !MADE.test(d)) add(`${name}/${d}`)
          return
        }
        left--
      } catch {
        // Gone, and that is noted like everything else.
      }
      found[name] = this.#look(name)
    }
    const places = e.paths.length ? await this.#places(e) : []
    for (const p of places) add(p)
    // In a folder it names, what git ignores is made and not written. Named itself, it counts.
    const { scan } = await this.#project.facts()
    const strange = Object.keys(found).filter((f) => !scan.files.has(f) && !places.includes(f))
    if (strange.length) {
      const kept = new Set(await notIgnored(root, strange))
      for (const f of strange) if (!kept.has(f)) delete found[f]
    }
    const names = Object.keys(found)
    if (names.length <= 200) return found
    // Too many to keep one by one. Which one it was can then be asked of the versions.
    return { "": hash(...names.sort().flatMap((n) => [n, found[n]])) }
  }

  /** What is in a file of the project now. */
  #look(name: string): string {
    const s = inside(this.#project.root, name)?.stats
    if (!s) return "gone"
    const seen = `${s.mtimeMs}:${s.size}:${s.ino}`
    const known = this.#contents.get(name)
    if (known?.seen === seen) return known.hash
    const text = s.size > 32 * 1024 * 1024 ? null : contents(this.#project.root, name, 32 * 1024 * 1024)
    const now = text ? hash(text.toString("base64")) : seen
    this.#contents.set(name, { seen, hash: now })
    return now
  }

  /** What was tried in this folder, or, when it never worked here, in any folder of the project on this computer. */
  #here(e: Entry): Run[] {
    const runs = this.#book().promises[e.id]?.runs ?? []
    const here = runs.filter((r) => r.root === hash(this.#project.root))
    return here.some((r) => r.outcome === "yes") ? here : runs
  }
  /** The project as it was when this last did what was promised, on this computer. */
  lastGood(e: Entry): string | null {
    return this.#here(e).findLast((r) => r.outcome === "yes")?.version ?? null
  }

  /** The promises that a change to these files can affect, those about the files themselves first. */
  async touched(files: string[]): Promise<Touched[]> {
    const promises = this.#project.notebook.list("promise").filter((e) => e.status === "active")
    if (!promises.length || !files.length) return []
    const { graph } = await this.#project.facts()
    const standing = await this.standing(promises)
    const found: Touched[] = []
    for (const entry of promises) {
      const own = await this.#own(entry)
      const near = files.filter(own)
      const far = near.length ? [] : files.filter(this.#connected(graph, own))
      if (!near.length && !far.length) continue
      // From the files it names one by one, its program can come by everything they use.
      const named = (await this.#places(entry)).filter((p) => graph.files.has(p) || files.includes(p))
      const used = this.#used(graph, named)
      // That some code names a file is reason enough to try a promise. That a promise came by it is only believed of
      // data, and only when the very files that it is about name it.
      const by = (f: string) => used.has(f) || (!languageOf(f) && graph.namedBy(f).some((x) => named.includes(x)))
      found.push({
        entry,
        now: standing.get(entry.id)!,
        near: near.length > 0,
        files: near.length ? near : far,
        vouched: files.filter(by),
        named: files.filter((f) => named.includes(f)),
      })
    }
    const first = (t: Touched) => (t.near ? 0 : 2) + (t.entry.covers ? 0 : 1)
    return found.sort((a, b) => first(a) - first(b))
  }

  /** What is known about each promise, given the code that is on disk now. */
  async standing(entries: Entry[]): Promise<Map<string, Standing>> {
    const out = new Map<string, Standing>()
    if (!entries.length) return out
    const book = this.#book()
    const [{ graph }, now] = await Promise.all([this.#project.facts(), this.versions.take()])
    if (this.#between.size > 400) this.#between.clear()
    const since = (version: string | null): Promise<string[] | null> => {
      if (!version || !now) return Promise.resolve(null)
      const key = `${version} ${now}`
      const known = this.#between.get(key)
      if (known) return known
      const found = this.versions.between(version, now)
      this.#between.set(key, found)
      return found
    }
    const wrote = this.#written(book)
    for (const e of entries) out.set(e.id, await this.#stand(e, book, graph, since, wrote))
    return out
  }
  async #stand(
    e: Entry,
    book: Book,
    graph: Graph,
    since: (v: string | null) => Promise<string[] | null>,
    wrote: (file: string) => boolean,
  ): Promise<Standing> {
    const program = this.#program(e)
    const seen = book.promises[e.id]
    const runs = seen?.runs ?? []
    const none: Standing = {
      state: "untried",
      fresh: false,
      exact: false,
      at: null,
      cases: [],
      answered: null,
      before: null,
      moved: [],
      connected: [],
      others: 0,
      hidden: [],
      changed: null,
      note: "",
      agreed: null,
      lapsed: "",
      allowed: program !== null && book.allowed[program.id] !== undefined,
      foreign: !runs.length && !(program && book.written.includes(program.id)),
      held: runs.some((r) => r.outcome === "yes"),
      program: program?.id ?? "",
      answers: "",
    }
    if (!program) return { ...none, note: "Nothing tries it yet." }
    const claim = hash(e.title)
    const valid = runs.filter((r) => r.claim === claim && r.program === program.id)
    const answered = valid.filter((r) => r.outcome !== "unknown")
    if (!valid.length) {
      const last = runs.findLast((r) => r.outcome !== "unknown")
      const why = !last
        ? ""
        : last.claim !== claim
          ? "It was worded differently when it was last tried."
          : "The program that tries it was changed since."
      return { ...none, note: why }
    }

    const own = await this.#own(e)
    const print = await this.#print(e)
    /** `rest`: what else changed, or null when that can't be told. */
    type Seen = { run: Run; moved: string[]; near: string[]; rest: string[] | null }
    let leads: ((f: string) => boolean) | null = null
    /** What changed since a run: its own files, by what is on the disk, and the rest by comparing versions. */
    const compare = async (run: Run): Promise<Seen> => {
      // What the software wrote by being tried is no change, for as long as nobody else has written there.
      const all = (await since(run.version))?.filter((f) => !wrote(f)) ?? null
      if (!e.paths.length) {
        const moved = all === null ? [""] : all.filter(counts)
        return { run, moved, near: [], rest: all && [] }
      }
      // By what is on the disk, and by what the versions say: neither sees everything.
      const other = differ(run.own ?? {}, print)
      const mine = [...other.filter((f) => f !== ""), ...(all ?? []).filter(own)]
      const moved = other.length && !mine.length ? e.paths : [...new Set(mine)]
      const strange = (all ?? []).filter((f) => !own(f))
      if (strange.length) leads ??= this.#connected(graph, own)
      const near = strange.filter((f) => leads!(f))
      return { run, moved, near, rest: all && strange.filter((f) => matters(f) && !near.includes(f)) }
    }
    const untouched = (s: Seen) => !s.moved.length && !s.near.length && s.rest?.length === 0

    const seenAs = new Map<Run, Seen>()
    const look = async (r: Run) => seenAs.get(r) ?? seenAs.set(r, await compare(r)).get(r)!
    // An answer about exactly this code is the answer, whenever and in whichever folder it was given.
    let best: Seen | null = null
    for (const r of answered.toReversed()) {
      const s = await look(r)
      if (untouched(s)) {
        best = s
        break
      }
    }
    // Failing that, only what was tried in this folder says anything about it.
    const here = hash(this.#project.root)
    const mine = answered.filter((r) => r.root === here)
    if (!best && mine.length) {
      best = await look(mine.at(-1)!)
      if (best.moved.length)
        // An earlier one counts when its own files are as they were and nothing newer says otherwise: a yes from
        // before must not cover up a later no.
        for (const r of mine.slice(0, -1).reverse()) {
          const s = await look(r)
          if (!s.moved.length && !mine.slice(mine.indexOf(r) + 1).some((x) => x.outcome === "no")) {
            best = s
            break
          }
        }
    }
    // The last look gave no answer. As long as nothing it can depend on has changed, an earlier answer about other code
    // says nothing any more.
    const last = valid.filter((r) => r.root === here).at(-1)
    const newest = last && (await look(last))
    const crashed = newest?.run.outcome === "unknown" && !newest.moved.length && !newest.near.length
    const stuck = crashed && (!best || !untouched(best)) ? newest.run.note : ""
    if (!best) {
      const elsewhere = answered.length ? "It was tried in another folder of this project, with other code." : ""
      const note = newest?.run.note || elsewhere
      return { ...none, state: stuck ? "stuck" : "untried", at: stuck ? newest!.run.at : null, note, exact: !!stuck }
    }

    const { run, moved, near: connected, rest } = best
    const answers = answersOf(run.cases)
    const agreed = seen?.agreed
    // A program that tries more than before gives other answers, and still the ones that were agreed to.
    const other = agreed?.cases?.some((c) => run.cases.some((x) => x.tried === c.tried && x.got !== c.got))
    const lapsed = !agreed
      ? ""
      : other || (agreed.answers !== answers && agreed.program === program.id)
        ? "answers"
        : agreed.program !== program.id
          ? "program"
          : agreed.claim && agreed.claim !== hash(e.title)
            ? "words"
            : ""
    const state = stuck ? "stuck" : moved.length ? "moved" : run.outcome === "yes" ? "works" : "fails"
    return {
      ...none,
      state,
      fresh: state === "works" && untouched(best),
      exact: untouched(stuck ? newest! : best),
      at: stuck ? newest!.run.at : run.at,
      cases: run.cases,
      answered: run.at,
      before: run.before,
      moved,
      connected,
      others: rest?.length ?? 0,
      hidden: rest?.filter((f) => hidden(graph, f)).slice(0, 200) ?? [],
      changed: rest === null ? null : [...moved, ...connected, ...rest],
      note: stuck || (rest === null ? "What else changed since cannot be told." : run.note),
      agreed: agreed && !lapsed && !stuck ? agreed.at : null,
      lapsed,
      answers,
    }
  }
  /** Everything these files use, themselves included. */
  #used(graph: Graph, files: string[]): Set<string> {
    const found = new Set(files)
    const queue = [...files]
    for (let f = queue.pop(); f !== undefined; f = queue.pop())
      for (const t of graph.uses(f).flatMap(graph.expand))
        if (!found.has(t)) {
          found.add(t)
          queue.push(t)
        }
    return found
  }
  /** Everything its own files use or read by name, and everything that uses them. */
  #connected(graph: Graph, own: (f: string) => boolean): (file: string) => boolean {
    const mine = [...graph.files.keys()].filter(own)
    const used = this.#used(graph, mine)
    const users = graph.dependents(mine)
    const read = (f: string) => matters(f) && !NOTICE.test(f) && graph.namedBy(f).some((x) => used.has(x))
    return (f) => !own(f) && (used.has(f) || users.has(f) || read(f))
  }
  /**
   * Files that are now as a trial left them, whichever promise it was for. Somebody can save a file in the same moment,
   * so that a trial writes one is only believed when it wasn't there before, or when it happened more than once.
   */
  #written(book: Book): (file: string) => boolean {
    const left = new Map<string, { as: Set<string>; times: number }>()
    for (const { runs } of Object.values(book.promises))
      for (const r of runs)
        for (const [f, what] of Object.entries(r.wrote ?? {})) {
          const known = left.get(f) ?? { as: new Set(), times: 0 }
          known.times += r.made?.includes(f) ? 2 : 1
          left.set(f, { ...known, as: known.as.add(what) })
        }
    return (f) => {
      const known = left.get(f)
      return known !== undefined && known.times > 1 && known.as.has(this.#look(f))
    }
  }
  /** What is different now from an earlier version, without what the software wrote by being tried. */
  async changed(from: string): Promise<string[] | null> {
    const now = await this.versions.take()
    const all = now ? await this.versions.between(from, now) : null
    const wrote = this.#written(this.#book())
    return all?.filter((f) => !wrote(f)) ?? null
  }
  /** Those of these files that can matter to a promise without anything showing it. */
  async hidden(files: string[]): Promise<string[]> {
    if (!files.length) return []
    const { graph } = await this.#project.facts()
    return files.filter((f) => matters(f) && hidden(graph, f))
  }
  /** Those of these files that the software lives by though they are only text, such as the words of a mail. */
  async read(files: string[]): Promise<string[]> {
    if (!files.length) return []
    const { graph } = await this.#project.facts()
    return files.filter((f) => matters(f) && !NOTICE.test(f) && (hidden(graph, f) || graph.namedBy(f).length > 0))
  }

  /**
   * What changed between the last time this did what was promised here and the first time it was seen not to, or now.
   * What came after that can't have been it. Null when it is not known any more.
   */
  async causes(e: Entry): Promise<Causes | null> {
    const book = this.#book()
    const runs = this.#here(e)
    const at = runs.findLastIndex((r) => r.outcome === "yes")
    const good = runs[at]
    // Without an answer it says nothing about when that was, unless there never was one again.
    const after = runs.slice(at + 1)
    const seen = after.find((r) => r.outcome === "no") ?? after[0]
    const from = good?.version
    const now = await this.versions.take()
    const to = seen ? seen.version : now
    const between = from && to ? await this.versions.between(from, to) : null
    if (!from || !to || !between) return null
    const { graph } = await this.#project.facts()
    const wrote = this.#written(book)
    // By being tried, software can write a log. That is no other code.
    const later = now && now !== to ? await this.versions.between(to, now) : []
    const current = later !== null && later.every(wrote)
    const own = await this.#own(e)
    const since = async (to: string, print: Record<string, string>) => {
      const all = ((await this.versions.between(from, to)) ?? []).filter((f) => !wrote(f))
      const moved = [...new Set([...differ(good.own ?? {}, print).filter((f) => f !== ""), ...all.filter(own)])]
      return { all, moved: e.paths.length ? moved : all.filter(counts) }
    }
    let { all, moved } = await since(to, seen?.own ?? (await this.#print(e)))
    let until = { to, now: current }
    // What was put back since can't be why it isn't so today.
    if (seen && now && !current) {
      const then = await this.versions.blobs(from, all)
      const today = await this.versions.blobs(now, all)
      if (all.every((f) => then.get(f) === today.get(f))) {
        ;({ all, moved } = await since(now, await this.#print(e)))
        until = { to: now, now: true }
      }
    }
    const leads = this.#connected(graph, own)
    const others = e.paths.length ? all.filter((f) => !moved.includes(f)) : []
    const connected = others.filter(leads)
    return { from, ...until, moved, connected, rest: others.filter((f) => matters(f) && !connected.includes(f)) }
  }
  /**
   * Code that was put back is what an earlier yes was about. That is noted as if it had been tried again, or a later
   * break would be put down to what was put back.
   */
  async settle(entries: Entry[], now: Map<string, Standing>) {
    const root = hash(this.#project.root)
    const { promises } = this.#book()
    const back = entries.filter((e) => {
      const last = promises[e.id]?.runs.findLast((r) => r.root === root)
      return now.get(e.id)?.fresh && last && last.outcome !== "yes"
    })
    if (!back.length) return
    const version = await this.versions.take()
    const prints = new Map<string, Record<string, string>>()
    for (const e of back) prints.set(e.id, await this.#print(e))
    this.#change((b) => {
      for (const e of back) {
        const { runs } = b.promises[e.id]
        const yes = runs.findLast((r) => r.outcome === "yes" && r.at === now.get(e.id)!.at)
        if (yes)
          b.promises[e.id].runs = [...runs.filter((r) => r !== yes), { ...yes, version, own: prints.get(e.id)!, root }]
      }
    })
  }

  /**
   * Tries promises that nobody asked about, because something changed that can matter to them without anything showing
   * it. As far as there is time: what has waited longest first, and nothing that took longer the last time than is
   * left. What could not be answered is not recorded unless an earlier version (`from`) could: a port in use or a
   * package that is missing says nothing about the software. Returns what was found, and what was not reached.
   */
  async aside(
    entries: Entry[],
    now: Map<string, Standing>,
    ms: number,
    from: (e: Entry) => string | null,
    log: (what: string, error: unknown) => void,
    first: (e: Entry) => Promise<void> = async () => {},
  ): Promise<{ told: Map<string, Told>; left: Entry[]; quiet: Quiet[]; hung: Hung[] }> {
    const until = performance.now() + ms
    const told = new Map<string, Told>()
    const hung: Hung[] = []
    const quiet: Quiet[] = []
    const { promises } = this.#book()
    /** It ran out of time and nobody has had an answer since. */
    const late = (e: Entry) => {
      const { runs = [], late } = promises[e.id] ?? {}
      return late && late.at > (runs.at(-1)?.at ?? 0) ? late : null
    }
    const version = await this.versions.take()
    /** What it is known to need. When it ran out of time with this very code, clearly more than it had. */
    const took = (e: Entry) => {
      const had = late(e)
      return had && had.version === version ? had.ms * 1.5 : (promises[e.id]?.runs.at(-1)?.ms ?? 0)
    }
    // What ran out of time comes last, or it would take the time of all others every time.
    const turn = (e: Entry) => late(e)?.at ?? (now.get(e.id)!.at ?? 0) - 1e15
    const may = entries.filter((e) => now.get(e.id)!.allowed && !e.touches)
    for (const e of may.toSorted((a, b) => turn(a) - turn(b))) {
      const left = until - performance.now()
      // One that another conversation is just trying needs no second one beside it.
      if (left < 500 || took(e) >= left || this.#busy.has(this.#question(e))) continue
      try {
        await first(e)
        const run = await this.run(e, from(e), left, true, true)
        told.set(e.id, run.told ?? "unclear")
        if (run.told === "unclear") quiet.push({ entry: e, note: run.note })
      } catch (x) {
        const { runs = [], late } = this.#book().promises[e.id] ?? {}
        const usual = runs.at(-1)?.ms ?? 0
        if (late && late.at > (promises[e.id]?.late?.at ?? 0)) {
          const slow = usual * 4 < late.ms
          if (slow) hung.push({ entry: e, usual, ...late })
          const seconds = (ms: number) => `${ms < 950 ? (ms / 1000).toFixed(1) : Math.round(ms / 1000)} s`
          quiet.push({
            entry: e,
            note: `No answer within ${seconds(late.ms)}${slow ? `, and it usually takes ${seconds(usual)}` : ""}.`,
          })
        }
        log(`could not try "${e.title}"`, x)
      }
    }
    const silent = new Set(quiet.map((q) => q.entry))
    return { told, left: may.filter((e) => !told.has(e.id) && !silent.has(e)), quiet, hung }
  }
}

/** The files that are not the same in both. */
const differ = (a: Record<string, string>, b: Record<string, string>): string[] =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => a[f] !== b[f])

/** Text that may be the words of a mail or a prompt, and not a document: it lies in a folder, and in none for documents. */
const words = (f: string) =>
  /\.(?:md|mdx|rst|adoc)$/i.test(f) &&
  f.includes("/") &&
  !NOTICE.test(f) &&
  !/(^|\/)(?:\.[^/]+|docs?|documentation|wiki|site|website|blog|content|notes|adr|rfcs?|examples?)\//i.test(f)
const matters = (f: string) => counts(f) || words(f)
/** For people who come by the project. Code that names one of these lists files, and doesn't live by it. */
const NOTICE =
  /(^|\/)(?:README|CHANGELOG|CONTRIBUTING|LICEN[SC]E|NOTICE|AUTHORS|SECURITY|CODE_OF_CONDUCT|AGENTS|CLAUDE)(?:[._-][\w.-]+)?$/i
/** What is only looked at, and what works on the project and not in it. */
const OUTSIDE =
  /\.(?:css|scss|sass|less|styl|svg|png|jpe?g|gif|webp|avif|ico|icns|woff2?|ttf|otf|eot|mp[34]|webm|mov|pdf)$|(^|\/)\.(?:github|gitlab|circleci|vscode|idea|husky|changeset|devcontainer)\//i
/**
 * The map says who uses a file of code. It can't say so of data, settings and templates, nor of code that only a test
 * imports or nothing at all: something may load it by a name that is put together, or because of where it lies.
 */
const hidden = (graph: Graph, f: string) =>
  !OUTSIDE.test(f) && (!languageOf(f) || !graph.usedBy(f).some((u) => graph.files.get(u)?.role !== "test"))
/** Whether a changed file can matter to what the software does. What a promise is about always does. */
export const counts = (f: string) =>
  !/(^|\/)\.jidai\/|\.(?:md|mdx|rst|adoc)$|(^|\/)(?:LICENSE|LICENCE|CHANGELOG|NOTICE|AUTHORS)(?:\.txt)?$|(^|\/)\.(?:gitignore|gitattributes|editorconfig)$|(^|\/)(?:__tests__|tests?|spec)\/|[._-](?:test|spec)\.\w+$/i.test(
    f,
  )
