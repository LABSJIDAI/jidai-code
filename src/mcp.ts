// jidai-code inside Claude Code, or any other program that speaks MCP. One small server for each conversation: it
// offers the tools, and Claude Code's hooks call it as well, so that nothing has to be started for each event.
//
// It is the person's own Claude Code that talks to the model. Nothing here sees or needs a sign-in.
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { createInterface } from "node:readline"
import { brief } from "./brief.ts"
import { forAgent, forPerson, welcome } from "./welcome.ts"
import type { Ledger } from "./evidence.ts"
import { Person } from "./person.ts"
import { Project } from "./project.ts"
import { TOOLS, type Host } from "./tools/index.ts"
import { ForThePerson } from "./tools/tool.ts"
import { quoted } from "./shell.ts"
import { leaveOnSignal, Trials } from "./trials.ts"
import { remark, Watch, type Use } from "./watch.ts"

const KIND: Record<string, Use["kind"]> = {
  Edit: "write",
  Write: "write",
  MultiEdit: "write",
  NotebookEdit: "write",
  Bash: "shell",
  Read: "read",
}
/** What a hook sends along (claude/hooks.json). What isn't there arrives as it was written, or empty. */
type Event = Partial<
  Record<
    | "event"
    | "session"
    | "agent"
    | "kind"
    | "id"
    | "tool"
    | "file"
    | "command"
    | "background"
    | "moved"
    | "interrupted"
    | "error"
    | "output",
    string
  >
>
const HOOK = {
  name: "follow",
  description: "Called by this plugin's own hooks. It answers nothing useful to anybody else.",
  inputSchema: { type: "object", additionalProperties: true, properties: {} },
}

/** Claude Code puts a longer remark into a file and shows the agent only where it is. Its limit is 10,000. */
const MOST = 9200
const guide = () => readFileSync(path.join(import.meta.dirname, "prompts", "guest.md"), "utf8").trim()

export async function serve(directory: string, home: string) {
  const log = (what: string, error: unknown) =>
    console.error(`jidai-code: ${what}: ${error instanceof Error ? error.message : String(error)}`)
  const project = await Project.open(directory, home)
  const trials = new Trials(project)
  const person = new Person(home)
  const folder = path.join(home, "conversations")
  tidy(folder)
  leaveOnSignal()
  const file = (id: string) => path.join(folder, `${id.replace(/[^\w-]/g, "_").slice(0, 100)}.json`)
  const watch = new Watch({
    project,
    trials,
    log,
    changed: async () => {},
    activity: () => {},
    // Only what was allowed here before, and touches nothing outside, is tried without the person.
    permit: async () => {},
    load: async (id) => {
      try {
        return JSON.parse(readFileSync(file(id), "utf8")) as Ledger
      } catch {
        return null
      }
    },
    save: async (id, ledger) => {
      mkdirSync(folder, { recursive: true })
      writeFileSync(`${file(id)}.new`, JSON.stringify({ ...ledger, project: project.root }))
      renameSync(`${file(id)}.new`, file(id))
    },
  })
  /** The command for this project, whether or not `jidai` was put on the person's PATH. */
  const terminal = (what: string) =>
    `node ${quoted(path.join(import.meta.dirname, "cli.ts"))} ${what} --in ${quoted(project.root)}`
  /** Tools that a hook has announced. What comes after one that never began was not done by Claude Code. */
  const begun = new Set<string>()
  /** The conversation this server belongs to, learned from the hooks. */
  let session = "none"
  const briefed = new Set<string>()

  const host: Host = {
    project,
    person,
    trials,
    changed: async () => {},
    // Claude Code asks the person whether a tool may be used, and shows them the program that is in the call.
    permit: async (e) => {
      if (e.touches)
        throw new ForThePerson(
          `it ${e.touches}. The person can do that themselves, in a terminal: ${terminal(`try ${e.id}`)}`,
        )
    },
    allowing: (e) => `The person can read it and allow it in a terminal: ${terminal(`try ${e.id}`)}`,
    dropped: async (e, how, left) => watch.dropped(session, e, how, left),
    agreeing: (e) => `The person can say that these answers are right in a terminal: ${terminal(`agree ${e.id}`)}`,
    base: async () => (await watch.ledger(session)).base ?? null,
    tried: async (e) => watch.tried(session, [e]),
  }

  async function follow(raw: Event): Promise<object> {
    const given = (k: keyof Event) => (raw[k] && !raw[k].startsWith("${") ? raw[k] : "")
    const event = given("event")
    // The hooks always say which conversation it is. The tool is on the model's list as well, and it has no business here.
    if (!given("session")) return {}
    session = given("session")
    const within = given("agent") || session
    const context = (text: string) => ({ hookSpecificOutput: { hookEventName: event, additionalContext: text } })
    const begin = async () => {
      briefed.add(session)
      // Somebody may have changed the code since. What that broke is found out now, and not when a user complains.
      const first = await welcome(project, trials, log).catch((e: unknown) => (log("could not look again", e), null))
      if (first)
        await watch.began(
          session,
          first.bad.map((b) => b.entry),
        )
      // What can't wait comes first, and the notebook gets the room that is left.
      const lines = [...(first ? [...forAgent(first).split("\n"), ""] : []), ...guide().split("\n"), ""]
      const room = MOST - Buffer.byteLength(remark(lines))
      const text = remark([...lines, ...(await brief(project, person, "", room)).split("\n")])
      const line = first ? forPerson(first) : ""
      return { ...context(text), ...(line ? { systemMessage: line } : {}) }
    }

    if (event === "UserPromptSubmit") {
      await watch.spoke(session)
      return briefed.has(session) ? {} : begin()
    }
    // After a summary, or a fresh start in the same window.
    if (event === "SessionStart") {
      watch.summarized(session)
      return begin()
    }
    if (event === "Stop") {
      const { said, line } = await watch.stopped(session)
      return { ...(line ? { systemMessage: line } : {}), ...(said ? { decision: "block", reason: said.text } : {}) }
    }

    const kind = KIND[given("tool")]
    if (!kind) return {}
    const use: Use = {
      id: given("id"),
      root: session,
      within,
      agent: given("kind") || "claude",
      kind,
      files: watch.ours([given("file")]),
      command: given("command"),
    }
    if (event === "PreToolUse") {
      begun.add(use.id)
      await watch.before(use)
      const question = watch.question([use.command ?? ""])
      if (!question) return {}
      return {
        hookSpecificOutput: { hookEventName: event, permissionDecision: "ask", permissionDecisionReason: question },
      }
    }
    if (kind !== "read" && !begun.delete(use.id)) return {}
    const failed = event === "PostToolUseFailure"
    const code = /^Exit code (\d+)/.exec(given("error"))
    // A command left running in the background has not ended, whatever its start says.
    const open = given("background") === "true" || given("moved") !== "" || given("interrupted") === "true"
    const exit = open ? null : failed ? (code ? Number(code[1]) : null) : 0
    const lines = await watch.after(use, { ok: !failed, exit, output: given("output") + given("error") })
    return lines.length ? context(remark(lines)) : {}
  }

  const answer = async (method: string, params: any): Promise<unknown> => {
    if (method === "initialize")
      return {
        protocolVersion: params?.protocolVersion ?? "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "jidai-code", version: "0.6.0" },
      }
    if (method === "ping") return {}
    if (method === "tools/list")
      return {
        tools: [...TOOLS.map(({ name, description, input }) => ({ name, description, inputSchema: input })), HOOK],
      }
    if (method !== "tools/call") throw Object.assign(new Error(`Unknown method: ${method}`), { code: -32601 })
    const { name, arguments: input = {} } = params
    if (name === HOOK.name) {
      // Watching must never be the reason that work fails.
      const out = await follow(input as Event).catch((e: unknown) => (log("could not follow", e), {}))
      return { content: [{ type: "text", text: JSON.stringify(out) }] }
    }
    const tool = TOOLS.find((t) => t.name === name)
    if (!tool) throw Object.assign(new Error(`Unknown tool: ${name}`), { code: -32602 })
    try {
      return { content: [{ type: "text", text: await tool.run(host, input as never) }] }
    } catch (e) {
      return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] }
    }
  }

  // Everything at once: a helper's edit must not wait until a promise has been tried. What has to come in order does,
  // because Claude Code itself waits for a hook before it goes on.
  const open = new Set<Promise<void>>()
  for await (const line of createInterface({ input: process.stdin })) {
    if (!line.trim()) continue
    let message: { id?: number | string; method?: string; params?: unknown }
    try {
      message = JSON.parse(line)
    } catch {
      continue
    }
    const { id, method, params } = message
    if (!method || id === undefined) continue
    const say = (what: object) => void process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, ...what })}\n`)
    const work = answer(method, params)
      .then(
        (result) => say({ result }),
        (e: Error & { code?: number }) => say({ error: { code: e.code ?? -32603, message: e.message } }),
      )
      .finally(() => open.delete(work))
    open.add(work)
  }
  // The conversation is over. What is still being tried is nobody's business any more.
  await Promise.race([Promise.all(open), new Promise((r) => setTimeout(r, 1500))])
  process.exit()
}

/** Conversations that nobody will pick up again. */
function tidy(folder: string) {
  try {
    for (const name of readdirSync(folder)) {
      const file = path.join(folder, name)
      if (Date.now() - statSync(file).mtimeMs > 60 * 24 * 3600_000) rmSync(file, { force: true })
    }
  } catch {
    // There are none yet.
  }
}
