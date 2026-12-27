// The real engine with the plugin in it, and a scripted model that costs nothing.
import { spawn, spawnSync } from "node:child_process"
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs"
import http from "node:http"
import net, { type AddressInfo } from "node:net"
import { homedir } from "node:os"
import path from "node:path"
import type { TestContext } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import { tempDir } from "./helpers.ts"

const work = process.env.JIDAI_BUILD_DIR ?? path.join(homedir(), "Library/Caches/jidai-code-build")
export const program = process.env.JIDAI_ENGINE ?? path.join(work, "engine/jidai-engine")
export const available = spawnSync(program, ["--version"]).status === 0

type Call = { tool: string; input: Record<string, unknown> }
export type Reply = string | Call
export type Request = {
  messages: { role: string; content: unknown }[]
  tools?: { function: { name: string; description: string } }[]
}
/** What a request holds, as text. */
export const said = (r: Request) => JSON.stringify(r.messages)

/** An OpenAI-compatible endpoint that answers each turn from a script, in order. */
export async function model(t: TestContext) {
  const requests: Request[] = []
  const script: Reply[] = []
  const server = http.createServer(async (req, res) => {
    let raw = ""
    for await (const chunk of req) raw += chunk
    if (req.method === "GET")
      return void res.writeHead(200).end(JSON.stringify({ object: "list", data: [{ id: "m1" }] }))
    const body = JSON.parse(raw) as Request & { model: string }
    // Naming a conversation is a request of its own, without tools. It isn't part of the script.
    const talking = (body.tools?.length ?? 0) > 0
    if (talking) requests.push(body)
    const reply = talking ? (script.shift() ?? "Done.") : "A title"
    const delta =
      typeof reply === "string"
        ? { role: "assistant", content: reply }
        : {
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id: `call_${requests.length}_${Date.now()}`,
                type: "function",
                function: { name: reply.tool, arguments: JSON.stringify(reply.input) },
              },
            ],
          }
    const base = { id: "c", object: "chat.completion.chunk", created: 1, model: body.model }
    const send = (o: unknown) => res.write(`data: ${JSON.stringify({ ...base, ...(o as object) })}\n\n`)
    res.writeHead(200, { "content-type": "text/event-stream" })
    send({ choices: [{ index: 0, delta, finish_reason: null }] })
    send({ choices: [{ index: 0, delta: {}, finish_reason: typeof reply === "string" ? "stop" : "tool_calls" }] })
    send({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })
    res.end("data: [DONE]\n\n")
  })
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
  t.after(() => (server.closeAllConnections(), server.close()))
  return { requests, script, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` }
}

const freePort = () =>
  new Promise<number>((r) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as AddressInfo
      s.close(() => r(port))
    })
  })

/** `before` is a folder that an earlier one kept its things in: the same person starts it again. */
export async function engine(t: TestContext, directory: string, before?: string) {
  const fake = await model(t)
  const root = before ?? tempDir(t)
  const home = path.join(root, "jidai")
  const config = path.join(root, "config", "jidai-code")
  mkdirSync(path.join(config, "plugins"), { recursive: true })
  if (!before) symlinkSync(path.join(import.meta.dirname, ".."), path.join(config, "plugins", "jidai-code"))
  const provider = {
    name: "Fake",
    package: "@ai-sdk/openai-compatible",
    settings: { baseURL: fake.url, apiKey: "none" },
    models: { m1: { name: "M1", capabilities: { tools: true }, limit: { context: 100_000, output: 4_000 } } },
  }
  writeFileSync(
    path.join(config, "jidai-code.json"),
    JSON.stringify({
      model: "fake/m1",
      providers: { fake: provider },
      permissions: [{ action: "*", resource: "*", effect: "allow" }],
    }),
  )

  const port = await freePort()
  const password = "test"
  const log: string[] = []
  const { PATH, HOME, USER, TMPDIR, SHELL } = process.env
  const child = spawn(program, ["serve", "--port", String(port), "--print-logs", "--log-level", "warn"], {
    cwd: root,
    env: {
      PATH,
      HOME,
      USER,
      TMPDIR,
      SHELL,
      LANG: "en_US.UTF-8",
      JIDAI_CODE_HOME: home,
      JIDAI_CODE_PASSWORD: password,
      JIDAI_CODE_DISABLE_MODELS_FETCH: "1",
      JIDAI_CODE_CONFIG_DIR: config,
      JIDAI_CODE_DB: path.join(root, "jidai-code.db"),
      XDG_CONFIG_HOME: path.join(root, "config"),
      XDG_DATA_HOME: path.join(root, "data"),
      XDG_STATE_HOME: path.join(root, "state"),
      XDG_CACHE_HOME: path.join(root, "cache"),
    },
    stdio: ["ignore", "pipe", "pipe"],
  })
  child.stdout.on("data", (b) => log.push(String(b)))
  child.stderr.on("data", (b) => log.push(String(b)))
  const stop = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return
    const gone = new Promise((r) => child.once("exit", r))
    child.kill("SIGTERM")
    await Promise.race([gone, sleep(3000).then(() => child.kill("SIGKILL"))])
  }
  t.after(stop)

  const authorization = `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`
  const api = async (method: string, route: string, body?: unknown, at = directory): Promise<any> => {
    const url = new URL(`http://127.0.0.1:${port}${route}`)
    url.searchParams.set("location[directory]", at)
    const res = await fetch(url, {
      method,
      headers: { authorization, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    })
    const text = await res.text()
    if (!res.ok) throw new Error(`${method} ${route}: ${res.status} ${text.slice(0, 400)}`)
    return text ? JSON.parse(text) : null
  }
  for (let i = 0; ; i++) {
    if (
      await api("GET", "/api/info").then(
        () => true,
        () => false,
      )
    )
      break
    if (i > 150) throw new Error(`the server did not start:\n${log.join("").slice(-2000)}`)
    await sleep(100)
  }

  /** Says something in a conversation, a new one unless `session` names one, and waits until all is quiet. */
  const say = async (text: string, script: Reply[], session?: string) => {
    fake.script.push(...script)
    const id =
      session ??
      (await api("POST", "/api/session", { location: { directory }, model: { providerID: "fake", id: "m1" } })).data.id
    const [, command, rest] = /^\/(\S+)\s*(.*)$/s.exec(text) ?? []
    if (command) await api("POST", `/api/session/${id}/command`, { name: command, text: rest })
    else await api("POST", `/api/session/${id}/prompt`, { text })
    await api("POST", `/api/experimental/session/${id}/wait`)
    return id as string
  }
  const context = async (session: string) => (await api("GET", `/api/session/${session}/context`)).data as any[]
  const rpc = async (method: string, input: unknown = {}, at?: string): Promise<any> => {
    const r = await api("POST", `/api/rpc/jidai-code/${method}`, { input }, at)
    return r.output ?? r.data?.output ?? r.data ?? r
  }
  return { api, say, context, rpc, home, log, requests: fake.requests, root, stop }
}
