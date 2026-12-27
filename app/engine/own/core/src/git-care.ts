export * as GitCare from "./git-care.js"

import type { AppProcess } from "@opencode/util/process"
import { Effect } from "effect"
import { ChildProcess } from "effect/process"
import { environment as holds, instead, LOOK_ONLY, settled, spread, type Purpose, type Setting } from "./git-rules.js"
import { gitExecutable } from "./util/git-executable.js"

// jidai-code: every question the engine puts to git goes through here, so that git follows no program that a folder's own settings name (git-rules.ts).

/** Read again when the repository's own were written, and after a moment in any case, since those of the person may have changed. */
const FRESH = 5000
const known = new Map<string, { readonly at: number; readonly is: string; readonly settings: readonly Setting[] }>()

/** What the environment of git holds, so that it does what it is started for and nothing else. */
export const environment = Effect.fnUntraced(function* (
  proc: AppProcess.Interface,
  cwd: string,
  purpose: Purpose = "look",
) {
  const key = `${purpose}\0${cwd}`
  const before = known.get(key)
  const is = settled(cwd)
  if (before?.is === is && Date.now() - before.at < FRESH) return holds(cwd, purpose, before.settings)
  // Listing them runs nothing.
  const listed = yield* proc
    .run(
      ChildProcess.make(gitExecutable(), ["config", "--list", "--show-scope", "-z"], {
        cwd,
        env: holds(cwd, purpose, []),
        extendEnv: true,
        stdin: "ignore",
      }),
    )
    .pipe(
      Effect.map((result) => result.stdout.toString("utf8")),
      Effect.orElseSucceed(() => ""),
    )
  const settings = instead(listed, purpose)
  if (spread(listed)) known.delete(key)
  else known.set(key, { at: Date.now(), is, settings })
  return holds(cwd, purpose, settings)
})

/** For what is kept beside a project, in a store with settings of ours. */
export const still = (cwd: string) => {
  const { GIT_WORK_TREE: _, ...rest } = holds(cwd, "look", [])
  return rest
}

/** What a command of git is started for. Copies of other repositories are fetched into a folder of ours. */
export const purpose = (args: readonly string[]): Purpose =>
  ["clone", "fetch", "checkout", "reset"].includes(args[0] ?? "") ? "fetch" : "look"

/** For a comparison with another branch. A partial clone fetches what it left out when it is needed. */
export const FETCHES: Record<string, string> = {}

/** The question with what keeps it from starting something for each file it shows. */
export const only = (args: readonly string[]): string[] => {
  const at = args.findIndex((arg) => LOOK_ONLY[arg])
  // What stands before it are options of git itself.
  if (at < 0 || args.slice(0, at).some((arg) => !arg.startsWith("-") && !arg.includes("="))) return [...args]
  return [...args.slice(0, at + 1), ...LOOK_ONLY[args[at]!]!, ...args.slice(at + 1)]
}
