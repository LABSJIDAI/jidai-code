// What a command changed in the project, however it did it.
import { stat } from "node:fs/promises"
import path from "node:path"
import { isProject, loose } from "./atlas/scan.ts"
import { git } from "./git.ts"

/** Uncommitted files and what they look like right now, or, without git, every file. */
export type Snapshot = { at: number; head: string | null; files: Map<string, string> }

/** Without git every file has to be looked at, so only for a folder this small. */
const MOST_LOOSE = 5000
const MOST_CHANGED = 4000

const look = async (root: string, file: string) => {
  const s = await stat(path.join(root, file)).catch(() => null)
  return s ? `${s.mtimeMs}:${s.size}` : "gone"
}
async function looks(root: string, names: string[]): Promise<Map<string, string>> {
  return new Map(await Promise.all(names.map(async (f) => [f, await look(root, f)] as const)))
}

export async function snapshot(root: string): Promise<Snapshot | null> {
  if (!isProject(root)) return null
  const at = Date.now()
  const status = await git(root, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]).catch(() => null)
  if (status === null) {
    const all = [...(await loose(root)).keys()]
    return all.length > MOST_LOOSE ? null : { at, head: null, files: await looks(root, all) }
  }
  // Names are given from the top of the repository, which is not always the project.
  const prefix = (await git(root, ["rev-parse", "--show-prefix"]).catch(() => "")).trim()
  const rows = status.split("\0")
  const names: string[] = []
  for (let i = 0; i < rows.length && names.length < MOST_CHANGED; i++) {
    const row = rows[i]
    if (row.length < 4) continue
    if (/^[RC]/.test(row)) i++ // Followed by the name it had before.
    if (row.startsWith(prefix, 3)) names.push(row.slice(3 + prefix.length))
  }
  const head = await git(root, ["rev-parse", "HEAD"]).then(
    (s) => s.trim(),
    () => null,
  )
  return { at, head, files: await looks(root, names) }
}

/** The files whose content is different from what it was. Committing or switching branches is not a change by itself. */
export async function changesSince(root: string, before: Snapshot): Promise<string[]> {
  const now = await snapshot(root)
  if (!now) return []
  const changed = [...now.files].filter(([f, k]) => before.files.get(f) !== k).map(([f]) => f)
  // Without git, a file that is no longer there was removed.
  if (before.head === null && now.head === null)
    return [...changed, ...[...before.files.keys()].filter((f) => !now.files.has(f))]
  // Put back with `git checkout` or `git stash`, a file is no longer listed as changed, and it is not what it was. One
  // that git was told to ignore isn't listed either, and it is.
  if (before.head === now.head) {
    const unlisted = [...before.files.keys()].filter((f) => !now.files.has(f))
    for (const [f, k] of await looks(root, unlisted)) if (before.files.get(f) !== k) changed.push(f)
  }
  if (now.head && before.head !== now.head) {
    // Changed and committed at once. Commits that a pull or another branch brings were made before this began.
    const range = before.head ? `${before.head}..${now.head}` : now.head
    const log = await git(root, [
      "log",
      "-n",
      "50",
      "-z",
      "--name-only",
      "--relative",
      "--format=%x01%ct",
      range,
    ]).catch(() => "")
    for (const commit of log.split("\x01").slice(1)) {
      const [when, ...names] = commit.split(/[\0\n]+/).filter(Boolean)
      if (Number(when) * 1000 < before.at - 1000) continue
      for (const [f, k] of await looks(root, names))
        if (before.files.get(f) !== k && !changed.includes(f)) changed.push(f)
    }
  }
  return changed
}

/** Leaves out what git ignores, such as `.env`: it is this computer's, not the project's. */
export async function notIgnored(root: string, files: string[]): Promise<string[]> {
  if (!files.length) return files
  const ignored = new Set<string>()
  for (let i = 0; i < files.length; i += 500) {
    // Fails when nothing is ignored, and outside a repository.
    const names = ["check-ignore", "--", ...files.slice(i, i + 500)]
    for (const f of (await git(root, names).catch(() => "")).split("\n")) ignored.add(f)
  }
  return files.filter((f) => !ignored.has(f))
}
