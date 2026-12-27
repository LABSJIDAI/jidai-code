// What moved since a person last said yes. Everything here is computed from the two versions, for whoever has ten
// minutes and has to decide where to look.
import { builtinModules } from "node:module"
import type { Acceptance } from "./notebook.ts"
import type { Project } from "./project.ts"
import { git } from "./git.ts"
import { credentials } from "./guard.ts"
import { broken, counts, type Standing, type Trials } from "./trials.ts"
import type { Change } from "./versions.ts"

export type Since = {
  /** The last yes said on this computer, or else the last one in the notebook, or null when nobody has said it yet. */
  yes: Acceptance | null
  /** It was said on this computer. Otherwise it is only what the notebook says. */
  mine: boolean
  /** Somebody else's later yes, according to the notebook. It doesn't take the place of the person's own. */
  later: Acceptance | null
  /** Null when the two versions can't be compared here. */
  changes: Change[] | null
  /** Parts with changes, most lines first. */
  parts: { name: string; files: number; lines: number }[]
  /** Parts that now use each other and didn't before. */
  links: { from: string; to: string; file: string; uses: string }[]
  /** What comes from outside and is used for the first time. */
  outside: { name: string; file: string }[]
  broken: { title: string; file: string; what: string }[]
  /** Promises these changes can affect, and what is known about them now. */
  promises: { id: string; title: string; state: Standing["state"]; bad: boolean; triedSince: boolean }[]
  /** Changed code that no promise is about and no test leads to. */
  unseen: string[]
}

const BUILT_IN = new Set(builtinModules)
/** `lodash/fp` is lodash, `@scope/name/x` is `@scope/name`, and what a language brings itself is nothing new. */
function packageOf(spec: string): string | null {
  if (spec.startsWith("node:") || BUILT_IN.has(spec.split("/")[0])) return null
  const parts = spec.split("/")
  return spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0].split(/[.:]/)[0] || null
}

export async function since(project: Project, trials: Trials, from?: string): Promise<Since> {
  const { notebook } = project
  const said = notebook.acceptances()
  const own = said.findLast((a) => trials.acceptedHere(a))
  const last = said.at(-1) ?? null
  const yes = own ?? last
  const mine = own !== undefined
  const later = own && last !== own ? last : null
  const none = { yes, mine, later, parts: [], links: [], outside: [], broken: [], promises: [], unseen: [] }
  const now = await trials.versions.take()
  let changes: Change[] | null = null
  let before: string | null = null
  if (now)
    for (const version of from
      ? [await trials.versions.of(from)]
      : [yes?.version, yes?.commit && (await trials.versions.of(yes.commit))]) {
      if (changes || !version) continue
      changes = await trials.versions.difference(version, now)
      before = version
    }
  if (!changes || !before) return { ...none, changes }

  const { scan } = await project.facts()
  const name = await project.naming()
  const code = changes.filter((c) => counts(c.file))
  const parts = new Map<string, { files: number; lines: number }>()
  for (const c of code) {
    const p = parts.get(name(c.file)) ?? { files: 0, lines: 0 }
    parts.set(name(c.file), { files: p.files + 1, lines: p.lines + c.added + c.removed })
  }

  // How things were connected before: what didn't change, as it is, and what did, as it was.
  const changed = new Set(code.map((c) => c.file))
  const pairs = new Set<string>()
  const packages = new Set<string>()
  const know = (file: string, uses: string[], outside: string[]) => {
    for (const u of uses) pairs.add(`${name(file)}\0${name(u.replace(/\/$/, ""))}`)
    for (const o of outside) packages.add(packageOf(o) ?? "")
  }
  for (const f of scan.files.values()) if (f.role === "source" && !changed.has(f.path)) know(f.path, f.uses, f.outside)
  for (const c of code.slice(0, 1500)) {
    if (c.how === "new" || !scan.files.get(c.file)?.language) continue
    const was = scan.look(c.file, await trials.versions.text(before, c.file))
    know(c.file, was.uses, was.outside)
  }
  const links = new Map<string, Since["links"][number]>()
  const outside = new Map<string, Since["outside"][number]>()
  for (const c of code) {
    const f = scan.files.get(c.file)
    if (!f || f.role !== "source") continue
    for (const u of f.uses) {
      const [a, b] = [name(f.path), name(u.replace(/\/$/, ""))]
      if (a !== b && !pairs.has(`${a}\0${b}`) && !links.has(`${a}\0${b}`))
        links.set(`${a}\0${b}`, { from: a, to: b, file: f.path, uses: u })
    }
    for (const o of f.outside) {
      const p = packageOf(o)
      if (p && !packages.has(p) && !outside.has(p)) outside.set(p, { name: p, file: f.path })
    }
  }

  const files = code.map((c) => c.file)
  const touched = await trials.touched(files)
  const about = new Set(touched.filter((t) => t.near).flatMap((t) => t.files))
  return {
    yes,
    mine,
    later,
    changes,
    parts: [...parts].map(([n, p]) => ({ name: n, ...p })).sort((a, b) => b.lines - a.lines),
    links: [...links.values()],
    outside: [...outside.values()],
    broken: (await project.broken()).map(({ title, file, what }) => ({ title, file, what })),
    promises: touched.map(({ entry, now: s }) => ({
      id: entry.id,
      title: entry.title,
      state: s.state,
      bad: broken(s),
      triedSince: s.state !== "moved" && s.state !== "untried" && s.connected.length === 0,
    })),
    unseen: code
      .filter(
        (c) =>
          c.how !== "gone" &&
          scan.files.get(c.file)?.role === "source" &&
          !about.has(c.file) &&
          !project.reached(c.file),
      )
      .map((c) => c.file),
  }
}

/** Yes to the software as it is now, by the person at this computer or by a script in somebody's name. */
export async function accept(
  project: Project,
  trials: Trials,
  by: string,
  note = "",
  script = false,
): Promise<Acceptance | null> {
  const [leak] = credentials(`${by}\n${note}`, true)
  if (leak) throw new Error(`Not accepted: these words contain what looks like a live credential (${leak.what}).`)
  const version = await trials.versions.take()
  if (!version) return null
  // Asked now, and not taken from a reading that may be older than a commit made in a terminal.
  const head = await git(project.root, ["rev-parse", "--verify", "--quiet", "HEAD"]).then(
    (s) => s.trim() || null,
    () => null,
  )
  const committed = head ? await trials.versions.of(head) : null
  const uncommitted = committed ? ((await trials.versions.between(committed, version))?.length ?? 0) : 0
  const promised = project.notebook.list("promise").filter((p) => p.status === "active")
  const standing = await trials.standing(promised)
  const open = promised
    .filter((p) => standing.get(p.id)!.state !== "works")
    .map((p) => p.title)
    .slice(0, 40)
  const signed = script ? { script } : {}
  const a: Acceptance = { at: Date.now(), by, note, version, commit: head, uncommitted, open, ...signed }
  project.notebook.accept(a)
  // As it is read back, with its limits.
  if (!script) trials.noteAccepted(project.notebook.acceptances().findLast((x) => x.at === a.at) ?? a)
  return a
}
