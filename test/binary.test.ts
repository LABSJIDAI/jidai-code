// The engine as it was built (app/build.sh). Skipped where it wasn't.
import assert from "node:assert/strict"
import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process"
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import http from "node:http"
import { createServer, type AddressInfo } from "node:net"
import { homedir, tmpdir } from "node:os"
import path from "node:path"
import { after, describe, test } from "node:test"

const work = process.env.JIDAI_BUILD_DIR ?? path.join(homedir(), "Library/Caches/jidai-code-build")
const engine = process.env.JIDAI_ENGINE ?? path.join(work, "engine/jidai-engine")
const root = path.join(import.meta.dirname, "..")
const trash: string[] = []
const running: ChildProcess[] = []

/** A profile of its own, laid out as the app does it. */
function profile() {
  const home = realpathSync(mkdtempSync(path.join(tmpdir(), "jidai-engine-")))
  trash.push(home)
  const at = path.join(home, "engine")
  mkdirSync(path.join(at, "config"), { recursive: true })
  const env: NodeJS.ProcessEnv = {
    HOME: home,
    PATH: process.env.PATH,
    JIDAI_CODE_APP: "1",
    JIDAI_CODE_HOME: home,
    OPENCODE_CONFIG_DIR: path.join(at, "config"),
    OPENCODE_DB: path.join(at, "jidai-code.db"),
    OPENCODE_PASSWORD: "trial",
    OPENCODE_DISABLE_MODELS_FETCH: "1",
    XDG_DATA_HOME: path.join(at, "data"),
    XDG_STATE_HOME: path.join(at, "state"),
  }
  return { home, at, env }
}

const port = () =>
  new Promise<number>((done) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo
      probe.close(() => done(port))
    })
  })

async function serve(env: NodeJS.ProcessEnv) {
  const at = await port()
  const child = spawn(engine, ["serve", "--hostname", "127.0.0.1", "--port", String(at)], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
  })
  running.push(child)
  let said = ""
  await new Promise<void>((done, fail) => {
    child.stdout!.on("data", (chunk) => /listening/.test((said += chunk)) && done())
    child.stderr!.on("data", (chunk) => (said += chunk))
    child.on("exit", () => fail(new Error(said)))
    setTimeout(() => fail(new Error(`no answer: ${said}`)), 30_000).unref()
  })
  const ask = (route: string, body?: unknown, method = body === undefined ? "GET" : "POST") =>
    fetch(`http://127.0.0.1:${at}${route}`, {
      method,
      headers: { authorization: `Basic ${btoa("opencode:trial")}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then((r) => r.json() as Promise<any>)
  const stop = () => new Promise<void>((done) => (child.once("exit", () => done()), child.kill()))
  return { ask, stop, url: `http://127.0.0.1:${at}` }
}

describe("the engine", { skip: !existsSync(engine) && "not built" }, () => {
  after(() => {
    for (const child of running) child.kill()
    for (const dir of trash) rmSync(dir, { recursive: true, force: true })
  })

  test("says its own name, and can't replace itself with somebody else's program", () => {
    const { env } = profile()
    const say = (...args: string[]) => spawnSync(engine, args, { env, encoding: "utf8" })
    assert.match(say("--version").stdout, /^jidai-engine v\d+\.\d+\.\d+\+jidai\./)
    const help = say("--help").stdout
    assert.match(help, /jidai-engine <subcommand>/)
    assert.doesNotMatch(help, /open ?code/i)
    assert.doesNotMatch(help, /^\s+(upgrade|uninstall|mini)\b/m)
    assert.match(say().stdout, /This is the engine of jidai-code/)
  })

  test("only a page of this computer may ask it, and none of the makers of what it is built from", async () => {
    const { env } = profile()
    const server = await serve(env)
    const allowed = async (origin: string) => {
      const answer = await fetch(`${server.url}/api/session`, {
        method: "OPTIONS",
        headers: { origin, "access-control-request-method": "GET", "access-control-request-headers": "authorization" },
      })
      return answer.headers.get("access-control-allow-origin")
    }
    assert.equal(await allowed("http://localhost:3000"), "http://localhost:3000")
    for (const origin of [
      "https://opencode.ai",
      "https://app.opencode.ai",
      "oc://renderer",
      "tauri://localhost",
      "https://example.com",
    ])
      assert.equal(await allowed(origin), null, origin)
    await server.stop()
  })

  test("an editor that starts it is told who it is", async () => {
    const { env } = profile()
    const child = spawn(engine, ["acp"], { env, stdio: ["pipe", "pipe", "ignore"] })
    running.push(child)
    const answer = new Promise<string>((done, fail) => {
      let said = ""
      child.stdout!.on("data", (chunk) => (said += chunk).includes("\n") && done(said))
      setTimeout(() => fail(new Error(`no answer: ${said}`)), 30_000).unref()
    })
    const params = { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: "trial", version: "1" } }
    child.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params })}\n`)
    const { agentInfo, authMethods } = JSON.parse((await answer).split("\n", 1)[0]!).result
    assert.equal(agentInfo.name, "jidai-code")
    assert.doesNotMatch(JSON.stringify(authMethods), /open ?code/i)
    child.kill()
  })

  test("started by hand it works in the app's profile, and only asked what it is it leaves no trace there", () => {
    const { home } = profile()
    const env = { HOME: home, PATH: process.env.PATH, TMPDIR: path.join(home, "tmp") }
    mkdirSync(env.TMPDIR)
    const say = (...args: string[]) => spawnSync(engine, args, { env, encoding: "utf8" })
    say("--version")
    say()
    assert.deepEqual(readdirSync(home).sort(), ["engine", "tmp"])
    const paths = new Map(
      say("debug", "paths")
        .stdout.split("\n")
        .map((line) => line.split(/\s+/, 2) as [string, string]),
    )
    assert.equal(paths.get("db"), path.join(home, ".jidai-code/engine/jidai-code.db"))
    assert.equal(paths.get("data"), path.join(home, ".jidai-code/engine/data/jidai-code"))
  })

  test("a profile from before is taken over once: nothing is lost, and the old names lead to it", async () => {
    const { at, env } = profile()
    const first = await serve(env)
    await first.ask("/api/session", { title: "From before", location: { directory: root } })
    await first.stop()
    // As an earlier build left it.
    for (const end of ["", "-wal"])
      if (existsSync(path.join(at, `jidai-code.db${end}`)))
        renameSync(path.join(at, `jidai-code.db${end}`), path.join(at, `opencode.db${end}`))
    rmSync(path.join(at, "jidai-code.db-shm"), { force: true })
    renameSync(path.join(at, "data/jidai-code"), path.join(at, "data/opencode"))

    const second = await serve(env)
    const list = await second.ask("/api/session")
    assert.deepEqual(
      (list.data ?? list).map((s: { title: string }) => s.title),
      ["From before"],
    )
    assert.equal(readlinkSync(path.join(at, "opencode.db")), "jidai-code.db")
    assert.equal(readlinkSync(path.join(at, "data/opencode")), "jidai-code")
    assert.ok(!lstatSync(path.join(at, "jidai-code.db")).isSymbolicLink())
    await second.stop()
    const third = await serve(env)
    assert.equal(((await third.ask("/api/session")).data ?? []).length, 1)
    await third.stop()
  })

  test("reads a project's settings under both names, and ours have the last word", async () => {
    const { home, env } = profile()
    const project = path.join(home, "project")
    mkdirSync(path.join(project, ".opencode/command"), { recursive: true })
    mkdirSync(path.join(project, ".jidai-code/command"), { recursive: true })
    execFileSync("git", ["init", "-q", project])
    writeFileSync(
      path.join(project, "opencode.json"),
      JSON.stringify({ model: "theirs/model", instructions: ["a.md"] }),
    )
    writeFileSync(path.join(project, "jidai-code.json"), JSON.stringify({ model: "ours/model" }))
    writeFileSync(path.join(project, ".opencode/command/old.md"), "from before")
    writeFileSync(path.join(project, ".jidai-code/command/new.md"), "from ours")
    // As on a build server: nobody is there to be asked.
    const { ask, stop } = await serve({ ...env, JIDAI_CODE_TRUST_PROJECTS: "1" })
    const at = `?location[directory]=${encodeURIComponent(project)}`
    // The first answers come before everything has been read.
    let names: string[] = []
    for (let i = 0; i < 40 && !(names.includes("old") && names.includes("new")); i++) {
      if (i) await new Promise((done) => setTimeout(done, 100))
      names = (await ask(`/api/command${at}`)).data.map((c: { name: string }) => c.name)
    }
    assert.ok(names.includes("old"), "a command from .opencode/")
    assert.ok(names.includes("new"), "a command from .jidai-code/")
    const config = await ask(`/api/config${at}`)
    const text = JSON.stringify(config)
    assert.ok(text.indexOf('"theirs"') > 0 && text.indexOf('"ours"') > text.indexOf('"theirs"'), "ours is read last")
    await stop()
  })

  test("writes only our names", async () => {
    const { at, home, env } = profile()
    const { ask, stop } = await serve(env)
    await ask("/api/session", { location: { directory: home } })
    await stop()
    const names: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        names.push(path.relative(home, path.join(dir, entry.name)))
        if (entry.isDirectory()) walk(path.join(dir, entry.name))
      }
    }
    walk(home)
    assert.deepEqual(
      names.filter((name) => /opencode/i.test(name)),
      [],
    )
    assert.ok(existsSync(path.join(at, "data/jidai-code/log/jidai-engine.log")))
    assert.ok(existsSync(path.join(home, ".cache/jidai-code")))
  })

  test("nobody it speaks to is told another name: neither a model's provider nor a tool server", async (t) => {
    // Everything that arrives, as it arrives: address, headers and body.
    const heard: { to: string; said: string }[] = []
    const listen = async (to: string, answer: (body: any, res: http.ServerResponse) => void) => {
      const server = http.createServer(async (req, res) => {
        let raw = ""
        for await (const chunk of req) raw += chunk
        heard.push({ to, said: `${req.method} ${req.url}\n${req.rawHeaders.join("\n")}\n${raw}` })
        answer(raw ? JSON.parse(raw) : undefined, res)
      })
      await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
      t.after(() => (server.closeAllConnections(), server.close()))
      return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    }
    let turns = 0
    const model = await listen("model", (body, res) => {
      if (!body) return void res.writeHead(200).end(JSON.stringify({ object: "list", data: [{ id: "m1" }] }))
      const tool = body.tools?.find((x: any) => /look/.test(x.function.name))?.function.name
      const call = tool && turns++ === 0
      const delta = call
        ? { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: tool, arguments: "{}" } }] }
        : { content: "Done." }
      const send = (o: object) => res.write(`data: ${JSON.stringify({ id: "c", model: "m1", created: 1, ...o })}\n\n`)
      res.writeHead(200, { "content-type": "text/event-stream" })
      send({ choices: [{ index: 0, delta: { role: "assistant", ...delta }, finish_reason: null }] })
      send({ choices: [{ index: 0, delta: {}, finish_reason: call ? "tool_calls" : "stop" }] })
      res.end("data: [DONE]\n\n")
    })
    const tools = await listen("tools", (body, res) => {
      if (body?.id === undefined) return void res.writeHead(body ? 202 : 405).end()
      const result = {
        initialize: {
          protocolVersion: body.params?.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "trial", version: "1" },
        },
        "tools/list": { tools: [{ name: "look", description: "Looks.", inputSchema: { type: "object" } }] },
        "tools/call": { content: [{ type: "text", text: "seen" }] },
      }[body.method as string]
      res.writeHead(200, { "content-type": "application/json" })
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          ...(result ? { result } : { error: { code: -32601, message: "Method not found" } }),
        }),
      )
    })
    const { at, home, env } = profile()
    const directory = path.join(home, "work")
    mkdirSync(directory)
    // Under version control the engine keeps snapshots, and writes files of its own for them.
    execFileSync("git", ["init", "-q", directory])
    writeFileSync(path.join(directory, "a.txt"), "a\n")
    writeFileSync(
      path.join(at, "config", "jidai-code.json"),
      JSON.stringify({
        model: "trial/m1",
        providers: {
          trial: {
            name: "Trial",
            package: "@ai-sdk/openai-compatible",
            settings: { baseURL: `${model}/v1`, apiKey: "none" },
            models: { m1: { name: "M1", capabilities: { tools: true }, limit: { context: 100_000, output: 4_000 } } },
          },
        },
        permissions: [{ action: "*", resource: "*", effect: "allow" }],
        mcp: { servers: { trial: { type: "remote", url: `${tools}/mcp`, oauth: false, codemode: false } } },
      }),
    )
    const { ask, stop } = await serve(env)
    const here = `location[directory]=${encodeURIComponent(directory)}`
    const session = (
      await ask(`/api/session?${here}`, { location: { directory }, model: { providerID: "trial", id: "m1" } })
    ).data.id
    // The tool server is greeted beside the conversation, and has to be there before the model is asked anything.
    for (let i = 0; i < 100 && !heard.some((x) => /"notifications\/initialized"/.test(x.said)); i++)
      await new Promise((done) => setTimeout(done, 50))
    await new Promise((done) => setTimeout(done, 500))
    await ask(`/api/session/${session}/prompt?${here}`, { text: "Look." })
    await ask(`/api/experimental/session/${session}/wait?${here}`, {}).catch(() => {})
    await stop()
    const to = (who: string) => heard.filter((x) => x.to === who)
    assert.ok(to("model").length >= 2, "the model was asked")
    assert.ok(
      to("tools").some((x) => /"tools\/call"/.test(x.said)),
      "the tool was used",
    )
    const told = heard.flatMap((x) =>
      x.said
        .split("\n")
        .flatMap((line) =>
          /open ?code/i.exec(line)
            ? [`${x.to}: ${line.slice(Math.max(0, line.search(/open ?code/i) - 60)).slice(0, 160)}`]
            : [],
        ),
    )
    assert.deepEqual([...new Set(told)], [])
    assert.match(to("model")[0]!.said, /user-agent\njidai-code\//i)
    // Nor is it in the name of anything it has written meanwhile.
    const names = spawnSync("python3", ["-I", path.join(root, "app/identity.py"), "--profile", home], {
      encoding: "utf8",
    })
    assert.match(names.stdout, /^\d{2,} names read, 0 are not ours$/m, names.stdout + names.stderr)
    assert.ok(
      readdirSync(home, { recursive: true, encoding: "utf8" }).some((name) => name.endsWith("jidai.gitconfig")),
      "a snapshot was made",
    )
  })

  test("the page a phone opens is ours", async () => {
    const { env } = profile()
    const { stop, url } = await serve(env)
    const page = await fetch(url).then((r) => r.text())
    assert.match(page, /<title>jidai-code<\/title>/)
    assert.doesNotMatch(page, /OpenCode/)
    const manifest = await fetch(`${url}/manifest.webmanifest`).then((r) => r.json() as Promise<any>)
    assert.equal(manifest.name, "jidai-code")
    await stop()
  })

  test("the page after a sign-in is ours", () => {
    // It is served by a sign-in under way, so it is read from the program.
    const strings = readFileSync(engine).toString("latin1")
    assert.match(strings, /jidai-code is now connected to/)
    assert.doesNotMatch(strings, /OpenCode is now connected to/)
  })

  test("the part that speaks to the services of the release's makers isn't in it", () => {
    const strings = readFileSync(engine).toString("latin1")
    assert.doesNotMatch(strings, /opencode\.provider\.opencode/)
    assert.doesNotMatch(strings, /opencode\.ai\/(inference|console|update|go)/)
    assert.match(strings, /opencode\.provider\.openrouter/, "what is asked for is spelled as it is in there")
  })

  test("it offers no sign-in that was registered for another program", async () => {
    const { env } = profile()
    // A build that somebody keeps to themselves has some of them, and says so in its version.
    const own = spawnSync(engine, ["--version"], { env, encoding: "utf8" }).stdout.trim().endsWith(".own")
    // ChatGPT makes a client for each person. LiteLLM and Snowflake are the person's own server, and GitLab asks for an application of theirs. What is on
    // the computer already, for Amazon, Google Cloud and Azure, is only referred to; Azure is offered where its own command is installed.
    const wanted = [
      "amazon-bedrock aws-profile",
      ...(spawnSync("az", ["--help"], { env }).error ? [] : ["azure azure-cli"]),
      "gitlab pkce",
      "google-vertex google-adc",
      "litellm browser",
      "openai chatgpt-token-sharing",
      "snowflake-cortex browser",
    ]
    if (own)
      wanted.push(
        "claude-agent claude-login",
        "digitalocean browser",
        "github-copilot device",
        "poe browser",
        "xai device",
      )
    const { ask, stop } = await serve(env)
    let offered: string[] = []
    // What is built in arrives a moment after the engine has started.
    for (let i = 0; i < 40 && offered.length < wanted.length; i++) {
      if (i) await new Promise((done) => setTimeout(done, 250))
      const { data } = await ask("/api/integration")
      offered = (data as { id: string; methods: { type: string; id: string }[] }[]).flatMap(({ id, methods }) =>
        methods.filter((m) => m.type === "oauth" || m.type === "external").map((m) => `${id} ${m.id}`),
      )
    }
    await stop()
    assert.deepEqual(offered.sort(), wanted.sort())

    const strings = readFileSync(engine).toString("latin1")
    assert.doesNotMatch(strings, /opencode\.provider\.google-ai-plan|Codex browser/)
    if (own) return
    for (const id of ["claude-agent", "digitalocean", "github-copilot", "poe"])
      assert.ok(!strings.includes(`opencode.provider.${id}`), id)
    assert.doesNotMatch(strings, /SuperGrok|bundled GitLab OAuth|CLAUDE_CODE_ENTRYPOINT/, "nor what is behind them")
  })

  test("Claude Code is started under the label of its maker's own kit", () => {
    const strings = readFileSync(engine).toString("latin1")
    assert.doesNotMatch(strings, /CLAUDE_CODE_ENTRYPOINT:"opencode"/)
  })
})
