export * as Where from "./where.js"

import { realpathSync } from "node:fs"
import { lstat, readFile, readlink, realpath } from "node:fs/promises"
import path from "node:path"
import { Global } from "@opencode/util/global"

// jidai-code: a rule says what may happen in a folder, and a link in it can lead anywhere. So a path is judged by where it really leads.

const MOST_LINKS = 40

/**
 * The place a path leads to, through every link on the way: also through one whose target isn't there yet, because writing to such a link
 * makes the file it names. What isn't there keeps its name, in the folder it would lie in.
 */
export async function really(absolute: string): Promise<string> {
  const found = await realpath(absolute).catch(() => undefined)
  if (found !== undefined) return found
  let at = path.parse(absolute).root
  let todo = absolute.slice(at.length).split(path.sep)
  for (let links = 0; todo.length > 0;) {
    const name = todo.shift()!
    if (name === "" || name === ".") continue
    if (name === "..") {
      at = path.dirname(at)
      continue
    }
    const next = path.join(at, name)
    const info = await lstat(next).catch(() => undefined)
    if (!info?.isSymbolicLink()) {
      at = next
      continue
    }
    if (++links > MOST_LINKS) throw new Error(`Too many links on the way to ${absolute}`)
    const leads = await readlink(next)
    if (path.isAbsolute(leads)) at = path.parse(leads).root
    todo = [...leads.split(path.sep), ...todo]
  }
  // The part that is there, by the name it has on the disk.
  const rest: string[] = []
  for (let folder = at; ;) {
    const there = await realpath(folder).catch(() => undefined)
    if (there !== undefined) return path.join(there, ...rest)
    const up = path.dirname(folder)
    if (up === folder) return at
    rest.unshift(path.basename(folder))
    folder = up
  }
}

/** Links nobody makes in passing: those of the system, a home folder that lies elsewhere, and this program's own folders. Rules name them as they are. */
let known: ReadonlyArray<readonly [name: string, real: string]> | undefined
const given = () =>
  (known ??= [
    ...(process.platform === "darwin" ? ["/tmp", "/var", "/etc"] : []),
    ...[Global.Path.home, Global.Path.data, Global.Path.config, Global.Path.state, Global.Path.cache, Global.Path.tmp],
  ].flatMap((name) => {
    try {
      const real = realpathSync(name)
      return real === name ? [] : [[name, real] as const]
    } catch {
      return []
    }
  }))

/** A real place by the name people and rules know it by: `/tmp/a` rather than `/private/tmp/a`. */
export function named(real: string): string {
  const best = given()
    .filter(([, place]) => real === place || real.startsWith(place + path.sep))
    .toSorted((a, b) => b[1].length - a[1].length)[0]
  return best ? best[0] + real.slice(best[1].length) : real
}

/** Every name of a place that rules may know it by: `/tmp/a` and `/private/tmp/a`. */
export function names(resource: string): string[] {
  const all = new Set([resource, named(resource)])
  for (const [name, real] of given())
    if (resource === name || resource.startsWith(name + path.sep)) all.add(real + resource.slice(name.length))
  return [...all]
}

/**
 * One spelling for what a disk that doesn't mind capitals takes as one name. It doesn't mind either how an accent is put together, and it takes
 * `ſ` for `s`, the sign for kelvin for `k`, `ß` for `ss` and `ﬁ` for `fi`.
 */
export const fold = (value: string) => value.normalize("NFC").toLowerCase().toUpperCase().normalize("NFC")

const spelled = (value: string) => (process.platform === "darwin" || process.platform === "win32" ? fold(value) : value)

/** Whether two paths name the same place without a link that somebody put there. */
export const same = (a: string, b: string) => spelled(named(a)) === spelled(named(b))

/** `real`, with the capitals of the end of `written` where it is the same name: whoever renames `readme.md` to `README.md` means it. */
export function asWritten(real: string, written: string): string {
  const end = written.slice(Math.max(0, written.length - real.length))
  return spelled(end) === spelled(real) ? end : real
}

/**
 * Whether a file of instructions, such as AGENTS.md, holds some. If it is a link, it leads to one of its kind, or to another text for agents that
 * lies beside or below it, such as `.cursorrules` or `docs/agents.md`. What it leads to goes to the model unasked, so nothing else will do.
 */
export async function instructs(file: string): Promise<boolean> {
  const leads = await really(file).catch(() => undefined)
  if (leads === undefined) return false
  const name = path.basename(leads)
  if (/^(?:AGENTS|CLAUDE)(?:\..+)?\.md$/i.test(name)) return true
  if (!/(?:\.(?:md|mdc|markdown)|rules)$/i.test(name) || /(?:^|\.)env(?:\.|$)/i.test(name)) return false
  const beside = path.relative(await really(path.dirname(file)), leads)
  return beside !== ".." && !beside.startsWith(`..${path.sep}`)
}

/** Whether a folder is a worktree of the repository whose data lies in `store`. The repository can claim it of any folder, so the folder is asked. */
export async function belongs(folder: string, store: string): Promise<boolean> {
  const note = await readFile(path.join(folder, ".git"), "utf8").catch(() => "")
  const lies = /^gitdir: (.+?)\r?\n?$/.exec(note)?.[1]
  if (!lies) return false
  return same(await really(path.dirname(path.dirname(path.resolve(folder, lies)))), await really(store))
}
