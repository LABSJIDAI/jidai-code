// Reads files of a project that anybody may have made. A link can lead out of it, to somebody's private files or to a device that never ends, and
// opening a pipe waits for ever. Only an ordinary file that really lies in the project is one of its files.
import { closeSync, constants, fstatSync, openSync, readFileSync, realpathSync, statSync, type Stats } from "node:fs"
import path from "node:path"

/** Where a file of this folder really is, or null when that is outside of it, or not a file. */
export function inside(root: string, file: string): { at: string; stats: Stats } | null {
  try {
    const at = realpathSync(path.join(root, file))
    if (!at.startsWith(path.join(realpathSync(root), path.sep))) return null
    const stats = statSync(at)
    return stats.isFile() ? { at, stats } : null
  } catch {
    return null
  }
}
/** What is in it, or null when it isn't one, or is larger than `most` bytes. */
export function contents(root: string, file: string, most: number): Buffer | null {
  const found = inside(root, file)
  if (!found || found.stats.size > most) return null
  let handle: number | undefined
  try {
    // Opened as what was looked at: not through a link that has come in its place, and without waiting.
    handle = openSync(found.at, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const now = fstatSync(handle)
    return now.isFile() && now.size <= most ? readFileSync(handle) : null
  } catch {
    return null
  } finally {
    if (handle !== undefined) closeSync(handle)
  }
}
