// What git is told before it looks at a project that anybody may have made. The engine holds the same file (app/engine/own/core/src/git-rules.ts), and
// test/git.test.ts sees to it that the two stay one.
//
// A folder can bring git settings of its own, an unpacked one does and so does a clone with a whole repository among its files, and many of them name a
// program: one that is asked about changed files, one that every file goes through before it is compared, one that looks at signatures, one that fetches
// what is missing. Git runs those by itself while it only looks. So none that the project's own settings name is followed. Those of the person are.
import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from "node:fs"
import path from "node:path"

export type Setting = readonly [name: string, value: string]
/**
 * What git is started for: only to look, to make something in the project, which can need files that a partial clone left out, or for a copy of
 * another repository that is ours.
 */
export type Purpose = "look" | "make" | "fetch"

/** Options that keep a command from starting something for each file it compares, or from looking into another repository inside this one. */
export const LOOK_ONLY: Readonly<Record<string, readonly string[]>> = {
  status: ["--ignore-submodules=dirty"],
  diff: ["--no-ext-diff", "--no-textconv", "--ignore-submodules=dirty"],
  "diff-files": ["--ignore-submodules=dirty"],
  log: ["--no-ext-diff", "--no-textconv"],
  show: ["--no-ext-diff", "--no-textconv"],
}

/** What `git lfs install --local` writes down. It is the person's own program, and nothing of the project's is in it. */
const LFS = new Set([
  "git-lfs clean -- %f",
  "git-lfs smudge -- %f",
  "git-lfs smudge --skip -- %f",
  "git-lfs filter-process",
  "git-lfs filter-process --skip",
])
/** With one of these Git LFS starts another program. */
const LFS_STARTS = /^lfs\.(?:extension\.|customtransfer\.|(?:.+\.)?standalonetransferagent$)/s

/** The settings that take the place of those that name a program. `listed` is what `git config --list --show-scope -z` says. */
export function instead(listed: string, purpose: Purpose): Setting[] {
  const own = new Map<string, string>()
  const theirs = new Map<string, string>()
  const helpers: Setting[] = []
  const words = listed.split("\0")
  for (let i = 0; i + 1 < words.length; i += 2) {
    const said = words[i + 1] ?? ""
    const end = said.indexOf("\n")
    const name = end < 0 ? said : said.slice(0, end)
    const value = end < 0 ? "true" : said.slice(end + 1)
    const project = words[i] === "local" || words[i] === "worktree"
    ;(project ? theirs : own).set(name, value)
    if (!project && /^credential\.(?:.+\.)?helper$/s.test(name)) helpers.push([name, value])
  }
  const mine = (name: string, otherwise: string): Setting => [name, own.get(name) ?? otherwise]
  const found = new Map<string, Setting>()
  const put = (...settings: Setting[]) => settings.forEach((one) => found.set(one[0], one))
  const lfs = [...theirs.keys()].some((name) => LFS_STARTS.test(name))
  const off = (name: string) =>
    put(
      [`filter.${name}.clean`, ""],
      [`filter.${name}.smudge`, ""],
      [`filter.${name}.process`, ""],
      [`filter.${name}.required`, "false"],
    )
  if (lfs) off("lfs")
  for (const name of theirs.keys()) {
    const filter = /^filter\.(.+)\.(?:clean|smudge|process)$/s.exec(name)?.[1]
    if (filter !== undefined && !(filter === "lfs" && lfs)) {
      const kinds = ["clean", "smudge", "process"].map((kind) => `filter.${filter}.${kind}`)
      if (filter === "lfs" && kinds.every((kind) => LFS.has(theirs.get(kind) ?? "git-lfs filter-process"))) continue
      put(...kinds.map((kind) => mine(kind, "")), mine(`filter.${filter}.required`, "false"))
    }
    const hook = /^hook\.(.+)\.\w+$/s.exec(name)?.[1]
    if (hook !== undefined) put([`hook.${hook}.enabled`, "false"])
    if (/^gpg\.(?:.+\.)?program$/s.test(name)) put(mine(name, "false"))
    if (purpose === "look") continue
    if (name === "core.sshcommand") put(mine(name, "ssh"))
    if (name === "core.askpass") put(mine(name, ""))
    if (name === "core.alternaterefscommand" || name === "gc.recentobjectshook") put(mine(name, "true"))
    if (/^remote\..+\.uploadpack$/s.test(name)) put([name, "git-upload-pack"])
  }
  // Hooks of the person's for every repository. While git only looks there are none at all.
  const hooks = own.get("core.hookspath")
  if (purpose !== "look" && hooks) put(["core.hookspath", hooks])
  const settings = [...found.values()]
  // An empty one forgets all before it, so those of the person are said again.
  if (purpose !== "look" && [...theirs.keys()].some((name) => /^credential\.(?:.+\.)?helper$/s.test(name)))
    settings.push(["credential.helper", ""], ...helpers)
  return settings
}

/** Whether a repository's own settings take in other files, so that nobody can see when they change. */
export const spread = (listed: string) => /(?:^|\0)(?:local|worktree)\0include(?:if\..+)?\.path\n/s.test(listed)

/** Whether a folder is the inside of a repository. */
const store = (at: string) =>
  lstatSync(path.join(at, "HEAD"), { throwIfNoEntry: false }) !== undefined &&
  ["objects", "commondir"].some((name) => existsSync(path.join(at, name)))

/** The folder whose `.git` git will find from here, and the inside of the repository. */
function find(from: string): { readonly at: string; readonly store: string } | undefined {
  for (let at = from; ; at = path.dirname(at)) {
    try {
      const link = lstatSync(path.join(at, ".git")).isFile()
        ? /^gitdir: (.+?)[\r\n]*$/s.exec(readFileSync(path.join(at, ".git"), "utf8"))?.[1]
        : ".git"
      // What isn't a repository git passes by, and looks further up.
      const inner = link && realpathSync(path.resolve(at, link))
      if (inner && store(inner)) return { at, store: inner }
    } catch {
      // Nothing here.
    }
    if (path.dirname(at) === at) return undefined
  }
}
/**
 * The folder that git speaks of from here. A project's settings can name any other folder as the one it is about, and git would then list and compare
 * what is in there.
 */
export const holder = (from: string) => find(from)?.at

/** Changes whenever somebody writes the settings of the repository. */
export function settled(cwd: string): string {
  const inner = store(cwd) ? cwd : find(cwd)?.store
  if (!inner) return "none"
  let common = inner
  try {
    common = path.resolve(inner, readFileSync(path.join(inner, "commondir"), "utf8").trim())
  } catch {
    // It has all of it itself.
  }
  return [path.join(common, "config"), path.join(common, "config.worktree"), path.join(inner, "config.worktree")]
    .map((file) => {
      const is = statSync(file, { throwIfNoEntry: false })
      return is ? [is.dev, is.ino, is.size, is.mtimeMs, is.ctimeMs].join(":") : ""
    })
    .join("|")
}

/** What the environment of git holds besides. `settings` are those from `instead`. What the person has set that way stays before ours. */
export function environment(
  cwd: string,
  purpose: Purpose,
  settings: readonly Setting[],
  given = Number(process.env.GIT_CONFIG_COUNT) || 0,
): Record<string, string> {
  const inside = store(cwd)
  const top = inside || purpose === "fetch" ? undefined : holder(cwd)
  const all: Setting[] = [
    ["core.fsmonitor", "false"],
    ["core.hooksPath", "/dev/null"],
    ["log.showSignature", "false"],
    // For these git starts itself once more in a repository that lies inside this one, and there none of this is said to it.
    ["submodule.recurse", "false"],
    ["fetch.recurseSubmodules", "false"],
    ["diff.submodule", "short"],
    ["status.submoduleSummary", "false"],
    // A folder inside a project that only looks like a repository isn't one.
    ...(inside ? [] : [["safe.bareRepository", "explicit"] as const]),
    ...(purpose === "look"
      ? []
      : ([
          ["gc.auto", "0"],
          ["maintenance.auto", "false"],
        ] as const)),
    ...settings,
  ]
  return {
    GIT_TERMINAL_PROMPT: "0",
    // While it looks nothing is fetched, whatever is missing: that would call on a computer that the project names.
    ...(purpose === "look" ? { GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "none" } : {}),
    ...(purpose === "make" ? { GIT_ALLOW_PROTOCOL: "https:http:ssh:file" } : {}),
    // Never left to the settings.
    ...(top === undefined ? {} : { GIT_WORK_TREE: top }),
    GIT_CONFIG_COUNT: String(given + all.length),
    ...Object.fromEntries(
      all.flatMap(([name, value], i) => [
        [`GIT_CONFIG_KEY_${given + i}`, name],
        [`GIT_CONFIG_VALUE_${given + i}`, value],
      ]),
    ),
  }
}
