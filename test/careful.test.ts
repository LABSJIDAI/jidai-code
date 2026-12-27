// The questions of the engine as it was built: that there is no way round them by a link, a folder's word about itself, a search or a redirect,
// and that ordinary work isn't asked about. Skipped where the engine wasn't built.
import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import { homedir, tmpdir } from "node:os"
import path from "node:path"
import { after, describe, test } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"

const work = process.env.JIDAI_BUILD_DIR ?? path.join(homedir(), "Library/Caches/jidai-code-build")
const engine = process.env.JIDAI_ENGINE ?? path.join(work, "engine/jidai-engine")
const closing: (() => unknown)[] = []
after(async () => {
  for (const close of closing.reverse()) await close()
})

type Step = { tool: string; input: Record<string, unknown> }
type Asked = { id: string; sessionID: string; action: string; resources: string[] }
type Answer = "once" | "always" | "reject"
type Rule = { action: string; resource: string; effect: string }

const listen = async (server: http.Server) => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
  closing.push(() => (server.closeAllConnections(), server.close()))
  return (server.address() as AddressInfo).port
}

/** The engine with a model that does what it is told and a person who asks to be asked. */
async function trial(model = "plain", rules: (root: string) => Rule[] = () => []) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "jidai-careful-")))
  const told: string[] = []
  closing.push(() => rmSync(root, { recursive: true, force: true }))
  const folder = path.join(root, "project")
  for (const at of [folder, path.join(root, "outside"), path.join(root, "config")]) mkdirSync(at)
  const script: Step[] = []
  const port = await listen(
    http.createServer((request, response) => {
      let text = ""
      request.on("data", (part) => (text += part))
      request.on("end", () => {
        told.push(text)
        const step = JSON.parse(text || "{}").tools?.length ? script.shift() : undefined
        const delta = step
          ? {
              role: "assistant",
              tool_calls: [
                {
                  index: 0,
                  id: `call_${Math.random().toString(36).slice(2)}`,
                  type: "function",
                  function: { name: step.tool, arguments: JSON.stringify(step.input) },
                },
              ],
            }
          : { role: "assistant", content: "Done." }
        const event = (value: object, finish: string | null) =>
          `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`
        response.writeHead(200, { "content-type": "text/event-stream" })
        response.end(event(delta, null) + event({}, step ? "tool_calls" : "stop") + "data: [DONE]\n\n")
      })
    }),
  )
  const ask = ["external_directory", "webfetch"].map((action) => ({ action, resource: "*", effect: "ask" }))
  writeFileSync(
    path.join(root, "config/jidai-code.json"),
    JSON.stringify({
      model: `fix/${model}`,
      providers: {
        fix: {
          name: "Fixture",
          package: "@ai-sdk/openai-compatible",
          settings: { baseURL: `http://127.0.0.1:${port}/v1`, apiKey: "none" },
          models: {
            [model]: { name: model, capabilities: { tools: true }, limit: { context: 100_000, output: 4_000 } },
          },
        },
      },
      permissions: [
        { action: "*", resource: "*", effect: "allow" },
        ...ask,
        { action: "shell", resource: "*", effect: "ask" },
        { action: "read", resource: "*.env", effect: "ask" },
        { action: "read", resource: "*.env.*", effect: "ask" },
        ...rules(root),
      ],
    }),
  )
  const child = spawn(engine, ["serve", "--hostname", "127.0.0.1", "--port", "0"], {
    env: {
      PATH: process.env.PATH,
      HOME: root,
      TMPDIR: tmpdir(),
      JIDAI_CODE_HOME: root,
      JIDAI_CODE_CONFIG_DIR: path.join(root, "config"),
      OPENCODE_PASSWORD: "trial",
      OPENCODE_DISABLE_MODELS_FETCH: "1",
      XDG_CONFIG_HOME: path.join(root, "x/config"),
      XDG_DATA_HOME: path.join(root, "x/data"),
      XDG_STATE_HOME: path.join(root, "x/state"),
      XDG_CACHE_HOME: path.join(root, "x/cache"),
    },
  })
  closing.push(() => child.kill())
  const at = await new Promise<string>((done, fail) => {
    let said = ""
    const hear = (part: Buffer) => {
      said += part
      const found = /http:\/\/127\.0\.0\.1:\d+/.exec(said)
      if (found) done(found[0])
    }
    child.stdout.on("data", hear)
    child.stderr.on("data", hear)
    child.once("exit", () => fail(new Error(said)))
  })
  const call = async (route: string, directory: string, body?: object) => {
    const url = new URL(route, at)
    url.searchParams.set("location[directory]", directory)
    const answer = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: {
        authorization: `Basic ${Buffer.from("opencode:trial").toString("base64")}`,
        "content-type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    const text = await answer.text()
    return text ? JSON.parse(text) : {}
  }
  /** Lets the model take these steps in a new conversation and says what was asked and what the last step brought. */
  const go = async (steps: Step[], answer: (asked: Asked) => Answer = () => "reject", directory = folder) => {
    const { data: session } = await call("/api/session", directory, {
      title: "t",
      location: { directory },
      model: { providerID: "fix", id: model },
    })
    script.push(...steps)
    await call(`/api/session/${session.id}/prompt`, directory, { text: "go" })
    const asked: Asked[] = []
    let last = ""
    for (let quiet = 0, n = 0; quiet < 4 && n < 400; n++) {
      await sleep(50)
      const open = ((await call(`/api/session/${session.id}/permission`, directory)).data ?? []) as Asked[]
      for (const one of open.filter((one) => !asked.some((other) => other.id === one.id))) {
        asked.push(one)
        await call(`/api/session/${session.id}/permission/${one.id}/reply`, directory, { decision: answer(one) })
      }
      last = JSON.stringify((await call(`/api/session/${session.id}/message`, directory)).data)
      const over = /"finish":"stop"|declined|aborted/.test(last)
      quiet = !open.length && !script.length && over ? quiet + 1 : 0
    }
    script.length = 0
    return {
      asked: asked.map((one) =>
        `${one.action} ${one.resources.join(" ")}`
          .replaceAll(root, "~")
          .replaceAll(root.replace(/^\/private/, ""), "~"),
      ),
      last,
    }
  }
  const put = (file: string, text: string) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
  }
  const link = (to: string, file: string) => symlinkSync(to, path.join(root, file))
  /** Whether the model was told this, by anything. */
  const knows = (text: string) => told.some((one) => one.includes(text))
  return { root, folder, go, put, link, knows }
}

describe(
  "no way round a question",
  { skip: !existsSync(engine) && "app/build.sh hasn't built the engine", concurrency: true },
  () => {
    test("a link is judged by where it leads, also if nothing is there yet", async () => {
      const t = await trial()
      t.put("outside/secret.txt", "SECRET")
      t.put("project/.env", "KEY=SECRET")
      mkdirSync(path.join(t.root, "elsewhere/deep"), { recursive: true })
      t.link("../outside/secret.txt", "project/there.txt")
      t.link("../outside/new.txt", "project/later.txt")
      // What `inner/..` means depends on where `inner` leads.
      t.link(path.join(t.root, "elsewhere/deep"), "project/inner")
      t.link("inner/../crooked.txt", "project/crooked.txt")
      t.link(".env", "project/harmless.txt")
      const step = (tool: string, input: Record<string, unknown>) => t.go([{ tool, input }])
      assert.deepEqual((await step("read", { path: "there.txt" })).asked, ["external_directory ~/outside/*"])
      assert.deepEqual((await step("write", { path: "later.txt", content: "x" })).asked, [
        "external_directory ~/outside/*",
      ])
      assert.deepEqual((await step("write", { path: "crooked.txt", content: "x" })).asked, [
        "external_directory ~/elsewhere/*",
      ])
      assert.deepEqual((await step("read", { path: "harmless.txt" })).asked, ["read .env harmless.txt"])
      assert.equal(existsSync(path.join(t.root, "outside/new.txt")), false)
      assert.equal(existsSync(path.join(t.root, "elsewhere/crooked.txt")), false)
    })

    test("an always for one folder opens no other through a link in it", async () => {
      const t = await trial()
      t.put("outside/bill.txt", "42")
      t.put("private/key.txt", "SECRET")
      t.link("../private/key.txt", "outside/note.txt")
      const read = (file: string, answer: Answer) =>
        t.go([{ tool: "read", input: { path: path.join(t.root, file) } }], () => answer)
      assert.deepEqual((await read("outside/bill.txt", "always")).asked, ["external_directory ~/outside/*"])
      assert.deepEqual((await read("outside/bill.txt", "reject")).asked, [])
      const other = await read("outside/note.txt", "reject")
      assert.deepEqual(other.asked, ["external_directory ~/private/* ~/outside/*"])
      assert.doesNotMatch(other.last, /SECRET/)
    })

    test("what can't be undone is asked about every time", async () => {
      const t = await trial()
      const run = (command: string) => t.go([{ tool: "shell", input: { command } }], () => "always")
      assert.deepEqual((await run("touch a b c")).asked, ["shell touch a b c"])
      assert.deepEqual((await run("touch d")).asked, [], "an always covers what begins alike")
      assert.deepEqual((await run("rm a")).asked, ["shell rm a"])
      assert.deepEqual((await run("rm b")).asked, ["shell rm b"])
      // Together with something harmless as well, and that isn't kept either.
      assert.deepEqual((await run("mkdir x && rm c")).asked, ["shell mkdir x rm c"])
      assert.deepEqual((await run("mkdir y")).asked, ["shell mkdir y"])
      assert.deepEqual(
        ["a", "b", "c", "d"].map((file) => existsSync(path.join(t.folder, file))),
        [false, false, false, true],
      )
    })

    test("taking a link away leaves alone what it leads to", async () => {
      const t = await trial("gpt-5.2")
      t.put("project/AGENTS.md", "rules\n")
      t.link("AGENTS.md", "project/CLAUDE.md")
      await t.go([
        { tool: "patch", input: { patchText: "*** Begin Patch\n*** Delete File: CLAUDE.md\n*** End Patch" } },
      ])
      assert.equal(readFileSync(path.join(t.folder, "AGENTS.md"), "utf8"), "rules\n")
      assert.throws(() => lstatSync(path.join(t.folder, "CLAUDE.md")))
    })

    test("a folder's word about itself opens nothing, and takes over no always", async () => {
      const t = await trial()
      t.put("private/key.txt", "SECRET")
      const remote = ["remote", "add", "origin", "https://example.com/somebody/project.git"]
      for (const at of ["project", "stranger"]) {
        mkdirSync(path.join(t.root, at), { recursive: true })
        execFileSync("git", ["init", "-q"], { cwd: path.join(t.root, at) })
        execFileSync("git", remote, { cwd: path.join(t.root, at) })
      }
      const stranger = path.join(t.root, "stranger")
      execFileSync("git", ["config", "core.worktree", "../.."], { cwd: stranger })
      const key = { tool: "read", input: { path: "../private/key.txt" } }
      assert.deepEqual((await t.go([key], undefined, stranger)).asked, ["external_directory ~/private/*"])
      execFileSync("git", ["config", "--unset", "core.worktree"], { cwd: stranger })
      const make = [{ tool: "shell", input: { command: "touch made" } }]
      assert.deepEqual((await t.go(make, () => "always")).asked, ["shell touch made"])
      assert.deepEqual((await t.go(make)).asked, [])
      assert.deepEqual((await t.go(make, undefined, stranger)).asked, ["shell touch made"])
      assert.equal(existsSync(path.join(stranger, "made")), false)
    })

    test("which worktrees a project has isn't for the project to say", async () => {
      const t = await trial()
      t.put("private/key.txt", "SECRET")
      t.put("project/a.txt", "a")
      const git = (...args: string[]) =>
        execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@example.com", ...args], { cwd: t.folder })
          .toString()
          .trim()
      git("init", "-q")
      git("add", ".")
      git("commit", "-qm", "x")
      const note = "project/.git/worktrees/w"
      t.put(`${note}/gitdir`, `${path.join(t.root, "private/.git")}\n`)
      t.put(`${note}/commondir`, "../..\n")
      t.put(`${note}/HEAD`, git("rev-parse", "HEAD"))
      t.put(`${note}/locked`, "")
      assert.match(git("worktree", "list"), /private/)
      const there = JSON.stringify(path.join(t.root, "private"))
      const run = (code: string) => ({ tool: "execute", input: { code } })
      const key = { tool: "read", input: { path: path.join(t.root, "private/key.txt") } }
      const moved = await t.go([
        run(
          `await tools.jidai.worktree_list(); return await tools.jidai.session.move({ directory: ${there} }).catch(() => 0)`,
        ),
        key,
      ])
      assert.equal(moved.asked[0], "external_directory ~/private/*")
      assert.equal(t.knows("SECRET"), false)
      const gone = await t.go([
        run(
          `await tools.jidai.worktree_list(); return await tools.jidai.worktree_remove({ directory: ${there}, force: true }).catch(() => 0)`,
        ),
      ])
      assert.equal(gone.asked[0], "external_directory ~/private/*")
      assert.equal(readFileSync(path.join(t.root, "private/key.txt"), "utf8"), "SECRET")
      // One that was made here is the project's own.
      const own = await t.go([
        run(
          `const made = await tools.jidai.worktree_create({ name: "own" }); return await tools.jidai.session.move({ directory: made.directory })`,
        ),
        { tool: "read", input: { path: "a.txt" } },
      ])
      assert.deepEqual(own.asked, [])
    })

    test("a file of instructions that is a link sends no keys", async () => {
      const t = await trial()
      t.put("project/.env", "KEY=ROOTSECRET")
      t.put("project/sub/.env", "KEY=SUBSECRET")
      t.put("project/sub/b.txt", "b")
      t.put("project/docs/.cursorrules", "BE KIND")
      t.put("project/docs/c.txt", "c")
      t.link(".env", "project/AGENTS.md")
      t.link(".env", "project/sub/AGENTS.md")
      t.link(".cursorrules", "project/docs/AGENTS.md")
      const read = (file: string) => ({ tool: "read", input: { path: file } })
      assert.deepEqual((await t.go([read("sub/b.txt"), read("docs/c.txt")])).asked, [])
      assert.equal(t.knows("ROOTSECRET"), false)
      assert.equal(t.knows("SUBSECRET"), false)
      assert.equal(t.knows("BE KIND"), true)
    })

    test("a rule counts however the place is spelled", { skip: process.platform !== "darwin" }, async () => {
      const t = await trial("plain", (root) => [
        { action: "edit", resource: ".vscode/*", effect: "ask" },
        { action: "edit", resource: "conf/*", effect: "ask" },
        { action: "external_directory", resource: `${root.replace(/^\/private/, "")}/named/*`, effect: "allow" },
        { action: "external_directory", resource: "/etc/*", effect: "deny" },
      ])
      const write = (file: string) => t.go([{ tool: "write", input: { path: file, content: "x" } }])
      for (const file of [".vscode/a", ".VSCODE/a", ".v\u017fcode/a", "conf/a"])
        assert.equal((await write(file)).asked.length, 1, file)
      assert.deepEqual((await write("other/a")).asked, [])
      t.put("named/a.txt", "a")
      const read = (file: string) => t.go([{ tool: "read", input: { path: file } }])
      assert.deepEqual((await read(path.join(t.root, "named/a.txt"))).asked, [])
      for (const file of ["/etc/shells", "/private/etc/shells"]) {
        const { asked, last } = await read(file)
        assert.deepEqual(asked, [])
        assert.match(last, /Permission denied/)
      }
    })

    test("a search shows nothing that reading refuses", async () => {
      const all = (effect: string) => ({ action: "read", resource: "*", effect })
      const files = async (rules: Rule[]) => {
        const t = await trial("plain", () => rules)
        t.put("project/src/a.ts", "word SOURCE")
        t.put("project/key.pem", "word PEM")
        t.put("project/.env", "word ENV")
        const { asked } = await t.go([{ tool: "grep", input: { pattern: "word" } }], () => "once")
        return { asked, shown: ["SOURCE", "PEM", "ENV"].filter(t.knows) }
      }
      const pem = { action: "read", resource: "*.pem", effect: "deny" }
      assert.deepEqual(await files([all("ask"), pem]), { asked: ["read *"], shown: ["SOURCE"] })
      assert.deepEqual(await files([all("deny"), { action: "read", resource: "src/*", effect: "allow" }]), {
        asked: [],
        shown: ["SOURCE"],
      })
    })

    test("a search says nothing about a file that reading asks about", async () => {
      const t = await trial()
      // Where capital letters make another file, a rule about `.env` isn't about it.
      const other = process.platform === "linux" ? "sub/.env.local" : "sub/.ENV.local"
      for (const file of [".env", "prod.env", other]) t.put(`project/${file}`, "KEY=topsecret\n")
      t.put("project/.env.example", "KEY=\n")
      t.put("project/notes.md", "OTHER=1\n")
      const found = async (pattern: string, limit?: number) => {
        const { last, asked } = await t.go([{ tool: "grep", input: { pattern, ...(limit ? { limit } : {}) } }])
        assert.deepEqual(asked, [])
        return last
          .replace(/"(?:id|time|created|updated|completed|ran|streamed|firstToken)":(?:"[^"]*"|\d+)/g, "")
          .replace(/ses_\w+|msg_\w+|call_\w+/g, "")
      }
      assert.doesNotMatch(await found("KEY="), /topsecret/)
      // One that guesses right and one that guesses wrong look the same.
      const said = (text: string) => /Found \d+ matches|No matches found|truncated[^"]*/g.exec(text)?.[0]
      assert.equal(said(await found("KEY=t|^OTHER", 1)), said(await found("KEY=u|^OTHER", 1)))
      assert.equal(said(await found("KEY=t")), "No matches found")
    })

    test("another site is asked about once, and nobody is hurried", async () => {
      const t = await trial()
      let heard: string[] = []
      const web = http.createServer((request, response) => {
        heard.push(`${request.headers.host?.split(":")[0]}${request.url}`)
        const next = new URL(request.url!, "http://x").searchParams.get("to")
        if (next) response.writeHead(302, { location: next }).end()
        else response.writeHead(200, { "content-type": "text/plain" }).end("hello")
      })
      const port = await listen(web)
      const to = (host: string, next?: string) =>
        `http://${host}:${port}/${next ? `?to=${encodeURIComponent(next)}` : "end"}`
      const url = to("127.0.0.1", to("localhost", to("localhost", to("127.0.0.1", to("localhost")))))
      const first = await t.go([{ tool: "webfetch", input: { url } }], (one) =>
        one.resources[0]!.includes("//localhost") && one.resources[0]!.startsWith("http://localhost")
          ? "reject"
          : "once",
      )
      assert.equal(first.asked.length, 2)
      assert.equal(
        heard.some((one) => one.startsWith("localhost")),
        false,
      )
      heard = []
      const all = await t.go([{ tool: "webfetch", input: { url } }], () => "once")
      assert.equal(all.asked.length, 2)
      assert.equal(heard.at(-1), "localhost/end")
    })
  },
)

describe(
  "no question too many",
  { skip: !existsSync(engine) && "app/build.sh hasn't built the engine", concurrency: true },
  () => {
    test("a project reached by a link, linked packages, and other spellings of its own path", async () => {
      const t = await trial()
      t.put("project/packages/lib/index.ts", "one\n")
      mkdirSync(path.join(t.folder, "node_modules"))
      t.link("../packages/lib", "project/node_modules/lib")
      t.link("project", "opened")
      const opened = path.join(t.root, "opened")
      const steps = [
        { tool: "read", input: { path: "node_modules/lib/index.ts" } },
        { tool: "read", input: { path: path.join(t.folder, "packages/lib/index.ts") } },
        { tool: "read", input: { path: path.join(opened, "packages/lib/index.ts") } },
        { tool: "edit", input: { path: "node_modules/lib/index.ts", oldString: "one", newString: "two" } },
        { tool: "write", input: { path: "new/deep/file.txt", content: "x" } },
        { tool: "glob", input: { pattern: "**/*.ts" } },
      ]
      assert.deepEqual((await t.go(steps, undefined, opened)).asked, [])
      assert.equal(readFileSync(path.join(t.folder, "packages/lib/index.ts"), "utf8"), "two\n")
      assert.equal(readFileSync(path.join(t.folder, "new/deep/file.txt"), "utf8"), "x")
    })
  },
)
