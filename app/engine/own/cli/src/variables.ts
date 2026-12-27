// jidai-code: a setting from outside is `JIDAI_CODE_…`. The code underneath knows it as `OPENCODE_…`, so it is handed on under that
// name, and ours has the last word. Three of them are the app's own and mean something else.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const own = new Set(["JIDAI_CODE_APP", "JIDAI_CODE_HOME", "JIDAI_CODE_RESTORE"])
// Folders that somebody chose for this engine. One that is named for OpenCode is about their OpenCode.
const chosen = process.env.JIDAI_CODE_CONFIG_DIR !== undefined

for (const [key, value] of Object.entries(process.env))
  if (key.startsWith("JIDAI_CODE_") && !own.has(key) && value !== undefined) {
    process.env[`OPENCODE_${key.slice("JIDAI_CODE_".length)}`] = value
    // Where the code underneath keeps the password from what the engine starts, it does so under the name it knows.
    if (key.endsWith("PASSWORD")) delete process.env[key]
  }

/** A port nobody has, kept from the first start on. Our app's own if it is free, and never the one an OpenCode goes to. */
function port() {
  for (const wanted of [29_146, 0])
    try {
      const listener = Bun.listen({ hostname: "127.0.0.1", port: wanted, socket: { data() {} } })
      const found = listener.port
      listener.stop(true)
      return found
    } catch {}
  return 29_146
}

function write(file: string, text: string) {
  try {
    fs.writeFileSync(file, text, { flag: "wx", mode: 0o600 })
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "EEXIST") throw cause
  }
}

// Started without the app, by hand or on a computer that the app reaches over SSH, it works as the app would have it: in the app's
// profile, so that what the app tells somebody to type (`jidai-engine pair`) is about their app, and with our plugin when that stands
// beside it. What the app does is in app/own/apps/desktop/src/jidai.rs, and this is the same.
// Somebody who only asks what it is or what it can do leaves no trace there.
if (process.env.JIDAI_CODE_APP !== "1" && !chosen) {
  const args = process.argv.slice(2)
  const asks =
    args.length === 0 || args.some((arg) => ["--version", "-v", "--help", "-h", "--completions"].includes(arg))
  const home = asks
    ? path.join(os.tmpdir(), "jidai-engine")
    : process.env.JIDAI_CODE_HOME || path.join(os.homedir(), ".jidai-code")
  const engine = path.join(home, "engine")
  const config = path.join(engine, "config")
  const before: Record<string, string | null> = {}
  const set = (key: string, value: string | undefined) => {
    before[key] = process.env[key] ?? null
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  set("JIDAI_CODE_APP", "1")
  set("JIDAI_CODE_HOME", home)
  set("OPENCODE_CONFIG", undefined)
  set("OPENCODE_CONFIG_DIR", config)
  set("OPENCODE_DB", process.env.JIDAI_CODE_DB ?? path.join(engine, "jidai-code.db"))
  set("XDG_DATA_HOME", path.join(engine, "data"))
  set("XDG_STATE_HOME", path.join(engine, "state"))
  // Otherwise the runtime keeps what it has read of the plugin in a folder of its own in the home folder.
  set("BUN_RUNTIME_TRANSPILER_CACHE_PATH", path.join(engine, "cache"))
  if (asks) process.env.XDG_CACHE_HOME = path.join(home, "cache")

  const plugin = path.join(path.dirname(process.execPath), "jidai-code")
  if (!asks && fs.existsSync(path.join(plugin, "package.json"))) {
    const deny = (action: string, resource: string) => ({ effect: "deny", action, resource })
    set("OPENCODE_DISABLE_AUTOUPDATE", "1")
    set(
      "OPENCODE_CONFIG_CONTENT",
      JSON.stringify({
        plugins: [plugin],
        policies: ["opencode", "opencode-go"].flatMap((id) => [
          deny("provider.use", id),
          deny("integration.use", id),
          deny("integration.use", `${id}#*`),
        ]),
      }),
    )
    // The plugin gives the process back what was there before, for the commands it runs.
    process.env.JIDAI_CODE_RESTORE = JSON.stringify(before)
  }
  if (!asks) {
    fs.mkdirSync(config, { recursive: true })
    if (!fs.existsSync(path.join(config, "service.json")))
      write(path.join(config, "service.json"), `{ "port": ${port()} }\n`)
  }
}
