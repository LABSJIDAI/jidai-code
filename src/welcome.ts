// What a colleague tells you when you come back: which promises no longer hold, and since whose change. Somebody else
// may have worked on the code in the meantime, and nobody would know before its users do.
import type { Entry } from "./notebook.ts"
import type { Project } from "./project.ts"
import { git } from "./git.ts"
import { ASIDE, broken, type Causes, type Quiet, type Standing, type Trials } from "./trials.ts"
import { treeOf } from "./versions.ts"

/** A conversation should not wait longer than this for it to begin. */
const WAIT = 9000
/** Each is told with what came out, or the agent would make it up from the title. What is left is counted. */
const SHOWN = 8
/** And in at most this many bytes: beside it the notebook needs room as well. */
const NEWS = 4500

export type Welcome = {
  /** Not kept, or not possible to try any more, worst first. */
  bad: { entry: Entry; now: Standing; since: string }[]
  /** The code they rest on changed, and nobody has tried them with it. */
  waiting: Entry[]
  /** Something changed that can matter to them, though nothing shows it, and they could not be tried with it now. */
  beside: Entry[]
  /** The same, and they were tried: there was no answer, for a reason that needn't be the software. */
  quiet: Quiet[]
  /** How many were tried just now, and how many of those work. */
  tried: number
  works: number
  /** How many of those had code of their own that changed, or that is connected with them. */ due: number
}

/** Tries again what somebody's change can have broken, without a model and without being asked. */
export async function welcome(
  project: Project,
  trials: Trials,
  log: (what: string, error: unknown) => void,
  wait = WAIT,
): Promise<Welcome> {
  const promised = project.notebook.list("promise").filter((p) => p.status === "active")
  if (!promised.length) return { bad: [], waiting: [], beside: [], quiet: [], tried: 0, works: 0, due: 0 }
  const until = performance.now() + wait
  const left = () => until - performance.now()
  const before = await trials.standing(promised)
  await trials.settle(promised, before)
  // What could not be tried is tried again also when no file changed: a package that was missing may be there by now.
  const moved = (s: Standing) => s.state === "moved" || s.state === "stuck" || s.connected.length > 0
  const due = promised.filter((p) => moved(before.get(p.id)!))
  // Only what may run here by itself, and only on a branch that was worked on here before.
  const home = await trials.home()
  const free = home ? due.filter((p) => before.get(p.id)!.allowed && !p.touches) : []
  const done = new Set<string>()
  // One after the other: two that use the same port or the same file would get in each other's way.
  for (const e of free) {
    if (left() < 500) break
    try {
      await trials.run(e, null, Math.max(1000, left()), true)
      done.add(e.id)
    } catch (x) {
      log(`could not try "${e.title}"`, x)
    }
  }
  const known = done.size
  // An import map doesn't show everything that can matter.
  const rest = home ? promised.filter((p) => !due.includes(p) && before.get(p.id)!.hidden.length) : []
  const aside = await trials.aside(rest, before, Math.min(ASIDE, left()), (e) => trials.lastGood(e), log)
  for (const [id, told] of aside.told) if (told !== "unclear") done.add(id)
  const now = done.size ? await trials.standing(promised) : before
  const wrong = promised.filter((p) => broken(now.get(p.id)!))
  const bad = await Promise.all(
    wrong.map(async (entry) => ({ entry, now: now.get(entry.id)!, since: await causes(project.root, trials, entry) })),
  )
  bad.sort((a, b) => Number(a.now.state === "stuck") - Number(b.now.state === "stuck"))
  return {
    bad,
    waiting: due.filter((p) => !done.has(p.id) && !broken(now.get(p.id)!)),
    beside: aside.left.filter((p) => !broken(now.get(p.id)!)),
    quiet: aside.quiet.filter((q) => !broken(now.get(q.entry.id)!)),
    due: known,
    tried: done.size,
    works: promised.filter((p) => done.has(p.id) && now.get(p.id)!.state === "works").length,
  }
}

/** More files or commits than this are no answer to the question who it was. */
const FEW = { files: 6, commits: 4 }
const short = (file: string) => (file.length > 60 ? `…${file.slice(-59)}` : file)
const several = (list: string[], most: number) =>
  list.slice(0, most).join(", ") + (list.length > most ? ` and ${list.length - most} more` : "")

/**
 * What can have been the cause, as far as it is known: everything that changed between the last time it did what was
 * promised and the first time it didn't, and who did that. When there is too much of it, nobody is named alone.
 */
async function causes(root: string, trials: Trials, e: Entry): Promise<string> {
  const since = await trials.causes(e)
  if (!since) return ""
  const { moved, connected, rest } = since
  const all = [...moved, ...connected, ...rest]
  if (!all.length) return ""
  const few = all.length <= FEW.files
  const near = moved.length ? moved : connected
  const files = few ? all : near
  const more = all.length - files.length
  const { commits, open, whole } = await history(root, trials, files, since)
  const by = !whole || !commits.length ? "" : commits.length === 1 ? commits[0] : ""
  const among = whole && commits.length > 1 && commits.length <= FEW.commits ? commits.join("; ") : ""
  const closed = files.filter((f) => !open.includes(f))
  const out: string[] = []
  if (moved.length === all.length)
    out.push(
      by || among
        ? `Its code was changed in ${by ? `commit ${by}` : `one of these commits: ${among}`}`
        : `Its code changed: ${several(moved.map(short), 3)}`,
    )
  else if (few) {
    if (!moved.length) out.push("Its own code is as it was when it last worked")
    out.push(`Changed since ${moved.length ? "it last worked" : "then"}: ${all.map(short).join(", ")}`)
    // Who did it is only tied to the files that this is known of.
    if (closed.length && (by || among)) {
      const which = open.length ? several(closed.map(short), 3) : closed.length === 1 ? "That" : "All of that"
      const was = open.length && closed.length > 1 ? "were" : "was"
      out.push(by ? `${which} ${was} changed in commit ${by}` : `One of these commits can have done it: ${among}`)
    }
  } else {
    const what = moved.length
      ? "Its own code changed"
      : connected.length
        ? "What is connected with its code changed"
        : ""
    if (what) out.push(`${what}: ${several(near.map(short), 3)}${by ? `, in commit ${by}` : ""}`)
    out.push(
      what
        ? `${more} other files changed as well, so that need not be the cause`
        : `${all.length} files changed since it last worked. Which of them did it is not known`,
    )
  }
  if (open.length) out.push(`Not committed yet: ${several(open.map(short), 3)}`)
  return out.join(". ")
}

/**
 * The commits that changed these files between two versions, newest first, and which of the files were not committed by
 * then. `whole`: these are all of them.
 */
async function history(root: string, trials: Trials, files: string[], { from, to, now }: Causes) {
  if (files.length > 200) return { commits: [], open: [], whole: false }
  const run = (...args: string[]) => git(root, [...args, "--", ...files]).catch(() => "")
  const [then, end] = [await trials.versions.blobs(from, files), await trials.versions.blobs(to, files)]
  const open = now
    ? (await run("status", "--porcelain", "-z", "--untracked-files=all"))
        .split("\0")
        .map((l) => l.slice(3))
        .filter((f) => files.includes(f))
    : []
  const all = (await run("log", "-30", "--format=%H%x09%h%x09%an%x09%s"))
    .split("\n")
    .filter(Boolean)
    .map((l) => l.split("\t"))
  const name = ([, hash, who, ...what]: string[]) => `${hash} by ${who.slice(0, 60)}, "${what.join(" ").slice(0, 80)}"`
  const trees = await Promise.all(all.map(async ([commit]) => treeOf(await run("ls-tree", "-r", commit))))
  const like = (as: Map<string, string>) => trees.findIndex((tree) => files.every((f) => tree.get(f) === as.get(f)))
  // From the commit at which they were as they are in `to`, back to the one at which they were as in `from`.
  const first = Math.max(0, like(end))
  const last = like(then)
  const born = all.length < 30 && files.every((f) => !then.has(f))
  const after = last >= first ? last : born ? all.length : -1
  return { commits: after < 0 ? [] : all.slice(first, after).map(name), open, whole: after >= 0 }
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
const wrong = (s: Standing, most: number) => {
  const bad = s.cases.filter((c) => !c.ok)
  const told = bad.slice(0, most).map((c) => {
    const was = s.before?.find((b) => b.tried === c.tried)
    const before = was && was.got !== c.got ? ` (before: ${clip(was.got, 90)})` : ""
    return `${clip(c.tried, 110)}: ${clip(c.got, 90)}${before}`
  })
  return [...told, ...(bad.length > told.length ? [`and ${bad.length - told.length} more`] : [])].join("; ")
}

/** For the agent, which is asked to pass it on. */
export function forAgent(w: Welcome): string {
  const out: string[] = []
  // Mostly it is one change that broke them all, and then it is said once.
  const [one] = new Set(w.bad.map((b) => b.since))
  const all = w.bad.length > 1 && one !== "" && w.bad.every((b) => b.since === one)
  const rows: string[] = []
  // What limits them stands at the end of these sentences, so they are only cut when they are beyond all reason.
  const cause = (s: string) => clip(s, 1000)
  let room = NEWS - (all ? Buffer.byteLength(cause(one)) : 0)
  for (const [i, { entry, now, since }] of w.bad.slice(0, SHOWN).entries()) {
    const what =
      now.state === "stuck"
        ? `can't be tried with the code as it is now. ${clip(now.note, 200)}`
        : wrong(now, i < 3 ? 3 : 2)
    const row = `- ${entry.title} (${entry.id}): ${what}${since && !all ? `. ${cause(since)}` : ""}`
    room -= Buffer.byteLength(row)
    if (rows.length && room < 0) break
    rows.push(row)
  }
  if (w.bad.length)
    out.push(
      "NOT AS PROMISED RIGHT NOW. This is what came out when the app tried it, and the person may not know:",
      ...rows,
      ...(all ? [`All of them: ${cause(one).replace(/^./, (c) => c.toLowerCase())}.`] : []),
      ...(w.bad.length > rows.length ? [`- and ${w.bad.length - rows.length} more`] : []),
      "Do what they came for. In the same answer tell them, in a sentence for each, what no longer holds and since when, saying only what came out and not what the title suggests, and ask whether to put it right. Do not change it unasked, unless it is in the way of what they want. Once they know, leave it at that.",
    )
  if (w.waiting.length)
    out.push(
      `Not tried since the code under ${w.waiting.length === 1 ? "it" : "them"} changed: ${w.waiting
        .slice(0, 12)
        .map((e) => e.id)
        .join(", ")}. Use \`try\` before you rely on ${w.waiting.length === 1 ? "it" : "them"}.`,
    )
  if (w.beside.length)
    out.push(
      `Files have changed that can matter to ${w.beside.length === 1 ? "this promise, and it was" : "these promises, and they were"} not tried with them yet: ${several(
        w.beside.map((e) => e.id),
        12,
      )}. Use \`try\` before you rely on ${w.beside.length === 1 ? "it" : "them"}.`,
    )
  if (w.quiet.length)
    out.push(
      `Files have changed that can matter to ${w.quiet.length === 1 ? "this promise. It was" : "these promises. They were"} tried, and there was no answer, which need not come from the software: ${w.quiet
        .slice(0, 4)
        .map(({ entry, note }) => `${entry.id} (${clip(note, 160)})`)
        .join("; ")}${w.quiet.length > 4 ? ` and ${w.quiet.length - 4} more` : ""}.`,
    )
  return out.join("\n")
}

/** For the person, in one line. Nothing when there is nothing new to know. */
export function forPerson(w: Welcome): string {
  const names = (list: Welcome["bad"]) =>
    list
      .slice(0, 2)
      .map((b) => `"${b.entry.title}"`)
      .join(" and ") + (list.length > 2 ? ` and ${list.length - 2} more` : "")
  const fails = w.bad.filter((b) => b.now.state !== "stuck")
  const stuck = w.bad.filter((b) => b.now.state === "stuck")
  const said = [
    fails.length ? `The software does not do what was promised: ${names(fails)}.` : "",
    stuck.length ? `Could not be tried with the code as it is now: ${names(stuck)}.` : "",
  ].filter(Boolean)
  if (said.length) return said.join(" ")
  // That something works which nobody had a reason to doubt is not worth a word every time.
  if (!w.due || w.works < w.tried) return ""
  return w.due === 1
    ? "The code under one promise had changed. It was tried again and works."
    : `The code under ${w.due} promises had changed. They were tried again and all work.`
}
