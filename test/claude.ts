// The plugin's server, spoken to as Claude Code speaks to it, and a small shop to try things on.
import { spawn } from "node:child_process"
import path from "node:path"
import { createInterface } from "node:readline"
import type { TestContext } from "node:test"
import { put } from "./helpers.ts"

export const CLI = path.join(import.meta.dirname, "../src/cli.ts")
export const SHOP = {
  "package.json": `{"type":"module"}`,
  "src/orders.js": `export const place = (h) => (h >= 18 ? "refused" : "accepted")\n`,
  "src/pay.js": "export const refund = (cents) => cents\n",
}
export const program = `import path from "node:path"
const { place } = await import(path.resolve("src/orders.js"))
for (const h of [17, 18]) console.log(JSON.stringify({ tried: "Order at " + h, got: place(h), ok: place(h) === (h >= 18 ? "refused" : "accepted") }))
`
export const PROMISE = {
  title: "Orders close at 18:00",
  why: "Dough.",
  paths: ["src/orders.js"],
  with: "node",
  program,
}

/** Talks to the server the way Claude Code does, hooks included. */
export function claude(t: TestContext, dir: string, home: string, session = "s1", cli = CLI) {
  const child = spawn("node", [cli, "mcp"], {
    cwd: dir,
    env: { ...process.env, JIDAI_CODE_HOME: home },
    stdio: ["pipe", "pipe", "inherit"],
  })
  // A server that is caught in a loop would not hear anything gentler.
  t.after(() => child.kill("SIGKILL"))
  const waiting = new Map<number, (m: any) => void>()
  createInterface({ input: child.stdout }).on("line", (l) => {
    const m = JSON.parse(l)
    waiting.get(m.id)?.(m)
  })
  let n = 0
  const ask = (method: string, params: object = {}): Promise<any> =>
    new Promise((resolve) => {
      waiting.set(++n, resolve)
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: n, method, params })}\n`)
    })
  const call = async (name: string, input: object) => {
    const { result } = await ask("tools/call", { name, arguments: input })
    return result.content[0].text as string
  }
  // What a hook can't fill in arrives as it stands in claude/hooks.json.
  const empty = {
    agent: "${agent_id}",
    file: "${tool_input.file_path}",
    command: "${tool_input.command}",
    error: "${error}",
  }
  const hook = async (event: string, more: object = {}) =>
    JSON.parse(await call("follow", { ...empty, session, event, ...more }))
  let k = 0
  const tool = async (name: string, more: object, run: () => void = () => {}, ending = "PostToolUse") => {
    const id = `t${++k}`
    const before = await hook("PreToolUse", { id, tool: name, ...more })
    run()
    return {
      before,
      after: await hook(ending, { id, tool: name, ...more, ...(ending.endsWith("Failure") ? {} : { output: "" }) }),
    }
  }
  const write = (file: string, text: string) =>
    tool("Write", { file: path.join(dir, file) }, () => put(dir, { [file]: text }))
  return { ask, call, hook, tool, write }
}
