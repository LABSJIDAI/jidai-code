import { homedir } from "node:os"
import path from "node:path"

export type Environment = {
  /** Where Jidai keeps what it knows. */
  home: string
}

/**
 * Reads how the plugin was started, then gives the process back the environment the person had. The jidai-code app
 * starts its engine with folders of its own; the engine has read them by now. Commands, terminals and language
 * servers inherit from this process, and a program that keeps its data under `XDG_DATA_HOME` must find it.
 */
export function environment(env: NodeJS.ProcessEnv = process.env): Environment {
  // The plugin can be loaded again while the engine runs, when there is nothing left to read.
  const slot = globalThis as { [key: symbol]: Environment | undefined }
  const key = Symbol.for("jidai-code.environment")
  const own = env === process.env
  const known = own ? slot[key] : undefined
  if (known) return known

  const found = { home: env.JIDAI_CODE_HOME || path.join(homedir(), ".jidai-code") }
  const before: unknown = JSON.parse(env.JIDAI_CODE_RESTORE || "{}")
  for (const [name, value] of Object.entries(before && typeof before === "object" ? before : {}))
    if (typeof value === "string") env[name] = value
    else delete env[name]
  delete env.JIDAI_CODE_RESTORE
  if (own) slot[key] = found
  return found
}
