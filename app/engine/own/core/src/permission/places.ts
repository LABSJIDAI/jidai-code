export * as PermissionPlaces from "./places.js"

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Global } from "@opencode/util/global"
import { FSUtil } from "@opencode/util/fs-util"
import { Where } from "../where.js"

// jidai-code: an "always" is given in a folder, and holds there. The release keeps it by the project's name, and which project a folder is
// the folder says itself: by the address it came from, or by a note in its .git. A stranger's folder could so take over what was allowed at home.
// The same goes for worktrees: which folders are a project's own is written down here when they are made, and not read from the project.

interface Location {
  readonly directory: string
  readonly project: { readonly directory: string }
}

const read = <A>(name: string): Record<string, A> => {
  try {
    return JSON.parse(readFileSync(path.join(Global.Path.data, name), "utf8"))
  } catch {
    return {}
  }
}

const write = (name: string, value: Record<string, unknown>) => {
  mkdirSync(Global.Path.data, { recursive: true })
  const next = path.join(Global.Path.data, `${name}.${process.pid}`)
  writeFileSync(next, JSON.stringify(value), { mode: 0o600 })
  renameSync(next, path.join(Global.Path.data, name))
}

const ANSWERS = "permission-places.json"
/** The worktrees made by this program: each one's folder, and the folder it was made from. */
const WORKTREES = "worktree-places.json"

/** Where a person is when they say always: in the project's folder. A worktree made for it here counts as the project itself. */
export async function here(location: Location): Promise<string> {
  if (process.env.JIDAI_FOLDER_ONLY === "1") return Where.really(location.directory)
  const folder = await Where.really(location.project.directory)
  return read<string>(WORKTREES)[folder] ?? folder
}

/** A place in a worktree that was made here, as the same place in the project it was made from. Both are real places. */
export function origin(place: string): string {
  const [folder, from] =
    Object.entries(read<string>(WORKTREES)).find(([folder]) => FSUtil.contains(folder, place)) ?? []
  return folder && from ? path.join(from, path.relative(folder, place)) : place
}

/** Notes that this program made a worktree from the project in `from`. */
export async function made(worktree: string, from: string): Promise<void> {
  const source = await Where.really(from)
  const all = read<string>(WORKTREES)
  write(WORKTREES, { ...all, [await Where.really(worktree)]: all[source] ?? source })
}

/** Whether `target` is in a worktree that was made here from the project somebody is in, or, for whoever is in such a worktree, in that project. */
export async function own(location: Location, target: string): Promise<boolean> {
  const home = await here(location)
  const place = await Where.really(target)
  const all = read<string>(WORKTREES)
  if (Object.entries(all).some(([folder, from]) => from === home && FSUtil.contains(folder, place))) return true
  const inWorktree = all[await Where.really(location.project.directory)] === home
  return inWorktree && FSUtil.contains(home, place) && !FSUtil.contains(home, await Where.really(Global.Path.home))
}

/** Which of the saved answers were given at `place`, by their ids. */
export const given = (place: string) => {
  const places = read<string[]>(ANSWERS)
  return (id: string) => places[id]?.includes(place) === true
}

/** Notes that these were given at `place`, and forgets those that aren't there any more. */
export const add = (ids: readonly string[], place: string, known: ReadonlySet<string>) => {
  const places = Object.fromEntries(Object.entries(read<string[]>(ANSWERS)).filter(([id]) => known.has(id)))
  for (const id of ids) places[id] = [...new Set([...(places[id] ?? []), place])]
  write(ANSWERS, places)
}
