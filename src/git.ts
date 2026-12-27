// Asks git about a project that anybody may have made. What git is told, so that it runs nothing the project names, stands in git-rules.ts.
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { environment, holder, instead, LOOK_ONLY, settled, spread, type Setting } from "./git-rules.ts"

const run = promisify(execFile)

/** A question that takes longer than this has met something that never answers, such as a pipe where git expects a file. */
const PATIENCE = 60_000
/** What a hook of git, or a shell, may have set. It would speak of another repository than the one that is asked about. */
const ELSEWHERE = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_COMMON_DIR",
  "GIT_INDEX_FILE",
  "GIT_PREFIX",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
]
/** The environment without what speaks of another repository. */
export function ours(): NodeJS.ProcessEnv {
  const env = { ...process.env }
  for (const name of ELSEWHERE) delete env[name]
  return env
}
/** Where git and `holder` read `.git` differently, it is the folder itself. */
const looks = (root: string, settings: readonly Setting[]): NodeJS.ProcessEnv => ({
  ...ours(),
  GIT_OPTIONAL_LOCKS: "0",
  ...environment(root, "look", [["core.quotepath", "off"], ...settings]),
  GIT_WORK_TREE: holder(root) ?? root,
})

/** Read again when the repository's own were written, and after a moment in any case, since those of the person may have changed. */
const FRESH = 5000
const known = new Map<string, { at: number; is: string; settings: Promise<Setting[]> }>()
function named(root: string): Promise<Setting[]> {
  const before = known.get(root)
  const is = settled(root)
  if (before?.is === is && Date.now() - before.at < FRESH) return before.settings
  // Listing them runs nothing.
  const settings = run("git", ["config", "--list", "--show-scope", "-z"], {
    cwd: root,
    env: looks(root, []),
    maxBuffer: 16 * 1024 * 1024,
    timeout: PATIENCE,
    killSignal: "SIGKILL",
  }).then(
    ({ stdout }) => {
      if (spread(stdout)) known.delete(root)
      return instead(stdout, "look")
    },
    () => [],
  )
  known.set(root, { at: Date.now(), is, settings })
  return settings
}

/** `max` is how many megabytes the answer may have. */
export async function git(root: string, [command, ...rest]: string[], max = 256): Promise<string> {
  const env = looks(root, await named(root))
  const args = [command, ...(LOOK_ONLY[command] ?? []), ...rest]
  const limits = { maxBuffer: max * 1024 * 1024, timeout: PATIENCE, killSignal: "SIGKILL" as const }
  return (await run("git", args, { cwd: root, env, ...limits })).stdout
}
