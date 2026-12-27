// The tools under comparison, each driven the way a person would use it: one conversation after another in the same
// project, with whatever memory the tool keeps by itself. All use the same Claude model and the same subscription.
import { spawn } from "node:child_process"
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import net, { type AddressInfo } from "node:net"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"

export type Turn = {
  said: string
  /** Everything the tool wrote to the person in this turn. */
  reply: string
  /** Shell commands it ran, with whether they succeeded when that is known. */
  commands: { command: string; ok: boolean | null }[]
  seconds: number
  tokens: { input: number; output: number; cached: number }
}
export type Tool = {
  name: string
  version: string
  /** Starts a new conversation and says these things in order. */
  talk(messages: string[]): Promise<Turn[]>
  close(): Promise<void>
}
export type Make = (project: string, home: string, model: string) => Promise<Tool>

const PACKAGE = path.join(import.meta.dirname, "..")
const freePort = () =>
  new Promise<number>((r) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as AddressInfo
      s.close(() => r(port))
    })
  })
const { PATH, HOME, USER, TMPDIR, SHELL } = process.env

/** OpenCode, plain or with jidai-code in it. */
const opencode =
  (withJidai: boolean): Make =>
  async (project, home, model) => {
    const config = path.join(home, "config", "opencode")
    mkdirSync(path.join(config, "plugins"), { recursive: true })
    // The folder may be from an earlier run that is continued.
    rmSync(path.join(config, "plugins", "jidai-code"), { force: true })
    if (withJidai) symlinkSync(PACKAGE, path.join(config, "plugins", "jidai-code"))
    const allow = [{ action: "*", resource: "*", effect: "allow" }]
    writeFileSync(
      path.join(config, "opencode.json"),
      JSON.stringify({ model: `claude-agent/${model}`, permissions: allow }),
    )
    const port = await freePort()
    const password = "bench"
    const log: string[] = []
    const child = spawn("opencode", ["serve", "--port", String(port), "--print-logs", "--log-level", "error"], {
      cwd: home,
      env: {
        PATH,
        HOME,
        USER,
        TMPDIR,
        SHELL,
        LANG: "en_US.UTF-8",
        JIDAI_CODE_HOME: path.join(home, "jidai"),
        OPENCODE_PASSWORD: password,
        OPENCODE_DISABLE_AUTOUPDATE: "1",
        XDG_CONFIG_HOME: path.join(home, "config"),
        XDG_DATA_HOME: path.join(home, "data"),
        XDG_STATE_HOME: path.join(home, "state"),
        XDG_CACHE_HOME: path.join(home, "cache"),
      },
      stdio: ["ignore", "pipe", "pipe"],
    })
    child.stdout.on("data", (b) => log.push(String(b)))
    child.stderr.on("data", (b) => log.push(String(b)))
    const authorization = `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`
    const api = async (method: string, route: string, body?: unknown): Promise<any> => {
      const url = new URL(`http://127.0.0.1:${port}${route}`)
      url.searchParams.set("location[directory]", project)
      const res = await fetch(url, {
        method,
        headers: { authorization, "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15 * 60_000),
      })
      const text = await res.text()
      if (!res.ok) throw new Error(`${method} ${route}: ${res.status} ${text.slice(0, 300)}`)
      return text ? JSON.parse(text) : null
    }
    const until = async (what: string, ready: () => Promise<boolean>) => {
      for (let i = 0; i < 240; i++) {
        if (await ready().catch(() => false)) return
        await sleep(250)
      }
      child.kill()
      throw new Error(`${what} never came: ${log.join("").slice(-800)}`)
    }
    await until("the server", async () => Boolean(await api("GET", "/api/info")))
    await until("the Claude sign-in", async () =>
      (await api("GET", "/api/integration")).data.some((x: any) => x.id === "claude-agent"),
    )
    await api("POST", "/api/integration/claude-agent/connect/external", { methodID: "claude-login" })
    await until("the model", async () =>
      (await api("GET", "/api/model")).data.some((m: any) => m.providerID === "claude-agent" && m.id === model),
    )

    return {
      name: withJidai ? "jidai-code" : "opencode",
      version: String((await api("GET", "/api/info")).version ?? ""),
      async talk(messages) {
        const { id } = (
          await api("POST", "/api/session", {
            location: { directory: project },
            model: { providerID: "claude-agent", id: model },
          })
        ).data
        const turns: Turn[] = []
        const seen = new Set<string>()
        const spent = { input: 0, output: 0, cached: 0 }
        for (const said of messages) {
          const started = Date.now()
          await api("POST", `/api/session/${id}/prompt`, { text: said })
          await api("POST", `/api/experimental/session/${id}/wait`)
          const reply: string[] = []
          const commands: Turn["commands"] = []
          for (const m of (await api("GET", `/api/session/${id}/context`)).data) {
            if (seen.has(m.id)) continue
            seen.add(m.id)
            if (m.type !== "assistant") continue
            for (const part of m.content ?? []) {
              if (part.type === "text") reply.push(part.text)
              if (part.type !== "tool" || part.name !== "shell") continue
              const exit = part.state?.metadata?.exit
              commands.push({
                command: String(part.state?.input?.command ?? ""),
                ok: typeof exit === "number" ? exit === 0 : null,
              })
            }
            if (m.error) reply.push(`[error] ${JSON.stringify(m.error).slice(0, 300)}`)
          }
          const { tokens } = (await api("GET", `/api/session/${id}`)).data
          const now = { input: tokens?.input ?? 0, output: tokens?.output ?? 0, cached: tokens?.cache?.read ?? 0 }
          turns.push({
            said,
            reply: reply.join("\n\n"),
            commands,
            seconds: (Date.now() - started) / 1000,
            tokens: {
              input: now.input - spent.input,
              output: now.output - spent.output,
              cached: now.cached - spent.cached,
            },
          })
          Object.assign(spent, now)
        }
        return turns
      },
      async close() {
        const gone = new Promise((r) => child.once("exit", r))
        child.kill("SIGTERM")
        await Promise.race([gone, sleep(4000).then(() => child.kill("SIGKILL"))])
      },
    }
  }

/** Our method as plain instructions, for the arm that shows whether the machinery behind it adds anything. */
const METHOD = `# How we work here

- Keep docs/PROMISES.md: a list of what this software must do for the people who use it, in the client's own words, one line each, with the reason when they gave one. Add to it whenever the client says how something must behave, also when they say it in passing. When they change their mind, change the line.
- Keep a small script for each line in checks/ that uses the software and shows that the line holds.
- Before you say that something is done, run every script in checks/. If one fails and the client did not ask for that change, your change is wrong: fix it.
- Never weaken a script so that it passes.
`

/**
 * Claude Code, with its own memory on and this computer's personal settings, plugins and servers left out. With
 * \`rules\`, our method written into the project's CLAUDE.md. With \`plugin\`, jidai-code as its plugin.
 */
const claude =
  (more: { rules?: boolean; plugin?: boolean } = {}): Make =>
  async (project, home, model) => {
    if (more.rules) writeFileSync(path.join(project, "CLAUDE.md"), METHOD)
    const ours = ["atlas", "remember", "promise", "try"].map((t) => `mcp__plugin_jidai-code_jidai__${t}`)
    const run = (args: string[]) =>
      new Promise<string>((resolve, reject) => {
        const child = spawn("claude", args, {
          cwd: project,
          env: {
            PATH,
            HOME,
            USER,
            TMPDIR,
            SHELL,
            LANG: "en_US.UTF-8",
            ENABLE_CLAUDEAI_MCP_SERVERS: "false",
            JIDAI_CODE_HOME: path.join(home, "jidai"),
          },
          stdio: ["ignore", "pipe", "pipe"],
        })
        let out = ""
        let err = ""
        child.stdout.on("data", (b) => (out += b))
        child.stderr.on("data", (b) => (err += b))
        child.once("error", reject)
        child.once("exit", (code) =>
          out ? resolve(out) : reject(new Error(`claude exited with ${code}: ${err.slice(-500)}`)),
        )
      })
    return {
      name: `claude-code${more.rules ? "+rules" : more.plugin ? "+jidai" : ""}`,
      version: (await run(["--version"])).trim(),
      async talk(messages) {
        const turns: Turn[] = []
        let session = ""
        for (const said of messages) {
          const started = Date.now()
          const out = await run([
            "-p",
            said,
            "--model",
            model,
            "--output-format",
            "stream-json",
            "--verbose",
            "--permission-mode",
            "acceptEdits",
            "--allowedTools",
            ["Bash,Edit,Write,Read,Glob,Grep,Agent", ...(more.plugin ? ours : [])].join(","),
            "--setting-sources",
            "project",
            // The strict setting would also leave out the plugin's own server.
            ...(more.plugin ? ["--plugin-dir", PACKAGE] : ["--strict-mcp-config"]),
            ...(session ? ["--resume", session] : []),
          ])
          const reply: string[] = []
          const commands = new Map<string, Turn["commands"][number]>()
          const tokens = { input: 0, output: 0, cached: 0 }
          for (const line of out.split("\n").filter((l) => l.startsWith("{"))) {
            const e = JSON.parse(line)
            if (e.session_id) session = e.session_id
            for (const part of e.message?.content ?? []) {
              if (e.type === "assistant" && part.type === "text") reply.push(part.text)
              if (part.type === "tool_use" && part.name === "Bash")
                commands.set(part.id, { command: part.input?.command ?? "", ok: null })
              const done = part.type === "tool_result" && commands.get(part.tool_use_id)
              if (done) done.ok = !part.is_error
            }
            if (e.type === "result" && e.usage)
              Object.assign(tokens, {
                input: e.usage.input_tokens ?? 0,
                output: e.usage.output_tokens ?? 0,
                cached: e.usage.cache_read_input_tokens ?? 0,
              })
          }
          turns.push({
            said,
            reply: reply.join("\n\n"),
            commands: [...commands.values()],
            seconds: (Date.now() - started) / 1000,
            tokens,
          })
        }
        return turns
      },
      async close() {},
    }
  }

export const TOOLS: Record<string, Make> = {
  "jidai-code": opencode(true),
  opencode: opencode(false),
  "claude-code": claude(),
  "claude-code+rules": claude({ rules: true }),
  "claude-code+jidai": claude({ plugin: true }),
}
