import { whereOf } from "../person.ts"
import { KINDS, STATUSES, type Kind } from "../notebook.ts"
import { Contract } from "../rpc.ts"
import { standing, type Ledger } from "../evidence.ts"
import { failed } from "../trials.ts"
import type { Desk } from "./desk.ts"
import { account, page } from "../account.ts"
import { git } from "../git.ts"
import { visible } from "../handover/text.ts"
import { accept } from "../since.ts"
import { announce, projects } from "./panels.ts"
import type { Watch } from "../watch.ts"
import { answer, asks, listen } from "./trust.ts"

const kindOf = (kind?: string): Kind | undefined => KINDS.find((k) => k === kind)

/** Answers the panels in the app. `ledger` finds the evidence of a conversation. */
export async function rpc(desk: Omit<Desk, "changed">, watch: () => Watch, rootOf: (id: string) => Promise<string>) {
  const { ctx, project, person, trials, home, log } = desk
  const ledger = async (sessionID: string): Promise<Ledger> => watch().ledger(await rootOf(sessionID))
  const { notebook } = project
  const { directory } = ctx.location
  /** Where the opened folder is in the project: the app opens files from there. */
  const prefix = project.relative(project.directory)
  const server = await ctx.rpc.register(Contract, {
    map: async (input) => {
      const { focus = "" } = input as { focus?: string }
      return { ...(await project.map(focus)), prefix }
    },
    part: async (input) => {
      const { target, focus } = input as { target: string; focus?: string }
      const part = await project.detail(target, focus)
      const base = target.replace(/\/(\*|…)$/, "")
      // What was promised about it: these are the ones to be tried when it changes.
      const touched = await trials.touched(await project.members(base))
      return {
        ...part,
        promises: touched.map(({ entry, now, near }) => ({
          id: entry.id,
          title: entry.title,
          state: now.state,
          failed: failed(now),
          near,
        })),
      }
    },
    notebook: async () => {
      const broken = await project.broken()
      const unread = project.unreadable()
      const entries = notebook.list().map(async ({ body: _, known, ...entry }) => {
        const stale = await project.staleness({ ...entry, body: "" })
        const now = broken.filter((b) => b.id === entry.id).map((b) => `${b.file} ${b.what}`)
        return {
          ...entry,
          stale: stale !== "",
          broken: now,
          known: known?.length ?? 0,
          unread: unread.some((u) => u.entry.id === entry.id),
        }
      })
      return {
        shared: notebook.shared,
        apart: notebook.apart,
        dir: notebook.dir,
        root: project.root,
        overview: notebook.overview(),
        about: person.shown(whereOf(project.root)),
        entries: await Promise.all(entries),
      }
    },
    entry: async (input) => {
      const { id, kind } = input as { id: string; kind?: string }
      const entry = notebook.get(id, kindOf(kind))
      if (!entry) return { missing: true }
      return { ...entry, stale: (await project.staleness(entry)).trim(), file: notebook.file(entry) }
    },
    settle: async (input) => {
      const { id, status, kind } = input as { id: string; status: string; kind?: string }
      const next = STATUSES.find((s) => s === status)
      const ok =
        status === "removed"
          ? notebook.remove(id, kindOf(kind))
          : next !== undefined && notebook.settle(id, next, kindOf(kind))
      if (ok) await changed("notebook")
      return { ok }
    },
    share: async () => {
      notebook.share()
      await changed("notebook")
      return { dir: notebook.dir }
    },
    everywhere: async (input) => {
      const ok = person.confirm((input as { line: string }).line)
      await changed("notebook")
      return { ok }
    },
    evidence: async (input) => {
      const root = await rootOf((input as { sessionID: string }).sessionID)
      const all = await watch().ledger(root)
      // What was put back to how it was is not a change any more.
      const same = await watch().unchanged(root)
      const edits = Object.fromEntries(Object.entries(all.edits).filter(([f]) => !same.has(f)))
      const l = { ...all, edits }
      // A rule may have been changed, or a file put right, by somebody else since.
      if (l.broken?.length) l.broken = await project.broken([...new Set(l.broken.map((b) => b.file))])
      await project.refresh()
      const touched = (await watch().affected(root)).filter((t) => !t.files.length || t.files.some((f) => !same.has(f)))
      return {
        ...standing(l, project.reached),
        prefix,
        promises: touched.map(({ entry, now, near, files }) => {
          const { state, fresh, note, lapsed, changed } = now
          // It worked with everything in place that this conversation changed. What changed since came from elsewhere.
          const held = state === "works" && !fresh && changed != null && !changed.some((f) => f in edits)
          return {
            id: entry.id,
            title: entry.title,
            state,
            near,
            fresh,
            held,
            note,
            lapsed,
            files,
            failed: failed(now),
          }
        }),
      }
    },
    // This project's own note first, so that what somebody pulled a moment ago is in it.
    projects: async () => {
      await announce(desk).catch((e: unknown) => log("could not leave a note for the home screen", e))
      return { projects: projects(home) }
    },
    // What is written there was written by somebody else, so what hides in it is shown.
    trust: async () => ({
      asks: asks(directory).map((one) => ({
        ...one,
        brings: one.brings.map((kind) => ({ ...kind, says: kind.says.map(visible) })),
      })),
    }),
    answer: async (input) => {
      const { folder, print, yes } = input as { folder: string; print: string; yes: boolean }
      return { ok: answer(directory, folder, print, yes) }
    },
    account: async () => account(desk),
    program: async (input) => {
      const entry = notebook.get((input as { id: string }).id, "promise")
      const program = entry && notebook.program(entry)
      if (!program) return { missing: true }
      // What hides in a program is shown: it is there to be read before it runs. `name` says which one was read.
      return { text: visible(program.text), name: trials.name(entry), command: trials.command(entry) }
    },
    // The person pressed a button that says what will happen, which is all the permission there is to ask for.
    attempt: async (input) => {
      const { ids = [], allow, sessionID } = input as { ids?: string[]; allow?: string; sessionID?: string }
      const root = sessionID ? await rootOf(sessionID) : null
      const base = root ? ((await watch().ledger(root)).base ?? null) : null
      const refused: string[] = []
      for (const id of ids) {
        const entry = notebook.get(id, "promise")
        if (!entry) continue
        // Only the program that was read is let in, and only when it is still that one.
        if (allow !== undefined) trials.allow(entry, allow)
        if (!trials.allowed(entry)) {
          refused.push(entry.title)
          continue
        }
        try {
          await trials.run(entry, base)
        } catch (e) {
          refused.push(entry.title)
          log(`could not try "${entry.title}"`, e)
        }
        if (root) await watch().tried(root, [entry])
        await changed("promises")
      }
      if (root) await changed("evidence", root)
      return { refused }
    },
    agree: async (input) => {
      const { id, answers } = input as { id: string; answers: string }
      const entry = notebook.get(id, "promise")
      const ok = entry !== null && (await trials.agree(entry, answers))
      if (ok && entry.status === "proposed") notebook.settle(entry.id, "active", "promise")
      await changed("promises")
      return { ok }
    },
    beside: async (input) => {
      const { key, yes } = input as { key: string; yes: boolean }
      trials.putBeside(key, yes)
      await changed("promises")
      return { ok: true }
    },
    accept: async (input) => {
      const by = await git(project.root, ["config", "user.name"]).then(
        (s) => s.trim(),
        () => "",
      )
      const { note = "" } = input as { note?: string }
      const done = await accept(project, trials, by || "The owner", note)
      await changed("promises")
      return { ok: done !== null }
    },
    handover: async (input) => {
      const { risks = false, threads = false } = input as { risks?: boolean; threads?: boolean }
      return page(desk, { risks, threads })
    },
  })

  const changed: Desk["changed"] = async (what, sessionID) => {
    if (what === "notebook" || what === "promises")
      void announce(desk).catch((e: unknown) => log("could not leave a note for the home screen", e))
    await server.events
      .emit("changed", { what, ...(sessionID ? { sessionID } : {}) })
      .catch((e: unknown) => log("could not announce a change", e))
  }
  listen(directory, () => void changed("trust"))
  /** Which files an agent is reading or changing at this moment. */
  const activity = (sessionID: string, files: string[], action: "read" | "edit", agent: string) => {
    if (!files.length) return
    void server.events.emit("activity", { sessionID, files: files.slice(0, 40), action, agent }).catch(() => {})
  }
  return { changed, activity }
}
