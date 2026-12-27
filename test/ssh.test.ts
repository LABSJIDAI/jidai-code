// What the app does on a computer that it reaches over SSH (app/own/plugins/ssh/engine.js), with the real engine. That computer is an empty
// home folder here, and its shell is the strictest one there is at hand; the connection is left out. Skipped where no engine was built.
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import {
  constants,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"
import { text } from "node:stream/consumers"
import { describe, test, type TestContext } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import { available, model, program } from "./engine.ts"
import { tempDir } from "./helpers.ts"

const root = path.join(import.meta.dirname, "..")
const source = readFileSync(path.join(root, "app/own/plugins/ssh/engine.js"), "utf8")
const own = `${process.platform}-${process.arch}`
const quote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`

type Result = { ok: boolean; exitCode?: number | null; stdout: string; stderr: string; failure?: Failure }
type Failure = { code: string; detail: string }
type Registration = { url: string; password: string; pid: number; version: string }

/** The release's half of the plugin, as far as ours asks for it. */
const command = {
  quote,
  failure: (code: string, detail = "") => ({ code, detail }),
  sshArgs: () => ["-T"],
  remoteAddress: (url: string) => (/^http:\/\/127\.0\.0\.1:\d+$/.test(url) ? ["127.0.0.1", 1] : [null, null]),
  failureDetail: (code: number, out: string, err: string) => `${err}\n${out}`.trim() || `{"exitCode":${code}}`,
}
const decode = (text: string) => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
function load() {
  const module = { exports: {} as any }
  new Function("module", "require", source)(module, (name: string) => (name === "./command" ? command : decode))
  return module.exports
}

/** The app: its engine, the plugin beside it, and what it carries for others. */
function app(t: TestContext) {
  const resources = path.join(tempDir(t), "Resources with a space")
  mkdirSync(path.join(resources, "jidai-code"), { recursive: true })
  copyFileSync(program, path.join(resources, "jidai-engine"), constants.COPYFILE_FICLONE)
  copyFileSync(path.join(root, "package.json"), path.join(resources, "jidai-code/package.json"))
  cpSync(path.join(root, "src"), path.join(resources, "jidai-code/src"), { recursive: true })
  return resources
}

/** Another computer. */
function computer(t: TestContext) {
  const at = tempDir(t)
  const home = path.join(at, "it's home")
  const bin = path.join(at, "bin")
  mkdirSync(home)
  mkdirSync(bin)
  if (existsSync("/bin/dash")) symlinkSync("/bin/dash", path.join(bin, "sh"))
  const env = {
    HOME: home,
    PATH: `${bin}:${process.env.PATH}`,
    TMPDIR: at,
    JIDAI_CODE_DISABLE_MODELS_FETCH: "1",
    // Somebody there works with OpenCode, and has set it up.
    OPENCODE_CONFIG_DIR: path.join(at, "their opencode"),
    OPENCODE_CONFIG: path.join(at, "their opencode/opencode.json"),
  }
  const folder = path.join(home, ".jidai-code")
  const engine = () => {
    const file = path.join(folder, "engine/state/jidai-code/service.json")
    return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Registration) : undefined
  }
  const stop = () => {
    const pid = engine()?.pid
    if (pid) spawnSync("/bin/kill", [String(pid)])
  }
  t.after(async () => {
    stop()
    await sleep(500)
  })
  const sent = () =>
    existsSync(path.join(folder, "remote")) ? readdirSync(path.join(folder, "remote")).filter((n) => n !== ".") : []
  return { home, env, folder, engine, sent }
}

/** Connects once, and says what came of it. `on` can get in the way of a step: it is told what is about to run there. */
async function connect(
  resources: string,
  to: ReturnType<typeof computer>,
  on: (remote: string, stdin?: string) => string | undefined = () => undefined,
) {
  const seen = { sending: 0, steps: 0, tunnel: undefined as { url: string; password: string } | undefined }
  let failure: Failure | undefined
  const run = async ([name, ...args]: string[], input = "") => {
    const child = spawn(name!, args, { env: to.env, cwd: to.home })
    child.stdin.on("error", () => {})
    child.stdin.end(input)
    const [code, stdout, stderr] = await Promise.all([
      new Promise<number | null>((done) => child.on("close", done)),
      text(child.stdout),
      text(child.stderr),
    ])
    return { code, stdout, stderr }
  }
  const bootstrap = load()({
    App: { Platform: "macos", CliCommand: () => ({ program: path.join(resources, "jidai-engine"), args: [] }) },
    Process: {
      RunAsync: async (spec: { program: string; args: string[] }) => run([spec.program, ...spec.args]),
    },
    isActive: () => true,
    ssh: async (
      _: number,
      args: string[],
      stdin: string | undefined,
      _timeout: number,
      before?: string[],
    ): Promise<Result> => {
      seen.steps++
      const line = args.at(-1)!
      const remote = on(line, stdin) ?? line
      const done = await run([...(before ?? []), "/bin/sh", "-c", remote], stdin)
      const { code, stdout, stderr } = done
      return code === 0
        ? { ok: true, stdout, stderr }
        : {
            ok: false,
            exitCode: code,
            stdout,
            stderr,
            failure: command.failure("connection", command.failureDetail(code ?? 0, stdout, stderr)),
          }
    },
    tunnel: async (_: number, __: unknown, url: string, password: string) => void (seen.tunnel = { url, password }),
    fail: (_: number, why: Failure) => void (failure = why),
    sending: () => void seen.sending++,
  })
  await bootstrap(1, { host: "there" })
  return { ...seen, failure }
}

const ask = async (engine: Registration, method: string, route: string, body?: unknown) => {
  const res = await fetch(`${engine.url}${route}`, {
    method,
    headers: { authorization: `Basic ${btoa(`opencode:${engine.password}`)}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const said = await res.text()
  assert.ok(res.ok, `${method} ${route}: ${res.status} ${said.slice(0, 300)}`)
  return said ? JSON.parse(said) : undefined
}

describe("a computer over SSH", { skip: available ? false : "no engine was built (app/build.sh)" }, () => {
  test("gets this app's engine and plugin once, and keeps it", async (t) => {
    const resources = app(t)
    const there = computer(t)
    const first = await connect(resources, there)
    assert.equal(first.failure, undefined)
    assert.equal(first.sending, 1)
    const engine = there.engine()!
    assert.deepEqual(first.tunnel, { url: engine.url, password: engine.password })
    assert.ok(engine.password.length > 20)
    const version = spawnSync(program, ["--version"], { encoding: "utf8" }).stdout.trim().split(" v")[1]
    assert.equal(engine.version, version)
    const [folder, ...more] = there.sent()
    assert.deepEqual(more, [])
    assert.ok(folder!.startsWith(`${version}.`))
    // It is set up as the app sets up its own: with our plugin, and away from an OpenCode.
    assert.equal(existsSync(there.env.OPENCODE_CONFIG_DIR), false)
    const known = await ask(engine, "POST", "/api/rpc/jidai-code/status", { input: {} }).catch((e) => String(e))
    assert.doesNotMatch(String(known), /404/)
    assert.notEqual(new URL(engine.url).port, String(0xc0de))
    assert.deepEqual(
      readdirSync(there.home).filter((name) => name !== ".jidai-code" && name !== ".cache"),
      [],
    )

    const again = await connect(resources, there)
    assert.equal(again.sending, 0)
    assert.equal(again.steps, 1, "one look is enough")
    assert.equal(there.engine()!.pid, engine.pid)
  })

  test("gets a newer one in its place, but not while the old one works on something", async (t) => {
    const resources = app(t)
    const there = computer(t)
    const fake = await model(t)
    mkdirSync(path.join(there.folder, "engine/config"), { recursive: true })
    writeFileSync(
      path.join(there.folder, "engine/config/jidai-code.json"),
      JSON.stringify({
        model: "fake/m1",
        providers: {
          fake: {
            name: "Fake",
            package: "@ai-sdk/openai-compatible",
            settings: { baseURL: fake.url, apiKey: "none" },
            models: { m1: { name: "M1", capabilities: { tools: true }, limit: { context: 100_000, output: 4_000 } } },
          },
        },
        permissions: [{ action: "*", resource: "*", effect: "allow" }],
      }),
    )
    assert.equal((await connect(resources, there)).failure, undefined)
    const old = there.engine()!
    const before = there.sent()

    // The next version of the app.
    writeFileSync(path.join(resources, "jidai-code/src/newer.ts"), "export {}\n")
    const noted = path.join(there.home, "noted")
    const line = `printf '%s' "$HOME|\${XDG_DATA_HOME-}|\${OPENCODE_CONFIG_DIR-}|\${JIDAI_CODE_APP-}" >${quote(noted)}; sleep 6`
    fake.script.push({ tool: "shell", input: { command: line, description: "Waits" } }, "Done.")
    const where = { directory: there.home }
    const session = await ask(old, "POST", "/api/session", {
      location: where,
      model: { providerID: "fake", id: "m1" },
    })
    await ask(old, "POST", `/api/session/${session.data.id}/prompt`, { text: "Wait a little." })
    for (let i = 0; !existsSync(noted) && i < 100; i++) await sleep(100)
    // What it runs sees the environment of whoever the computer belongs to.
    assert.equal(readFileSync(noted, "utf8"), `${there.home}||${there.env.OPENCODE_CONFIG_DIR}|`)

    const during = await connect(resources, there)
    assert.equal(during.failure, undefined)
    assert.equal(during.sending, 0)
    assert.equal(there.engine()!.pid, old.pid, "the work goes on")

    await ask(old, "POST", `/api/experimental/session/${session.data.id}/wait`)
    const after = await connect(resources, there)
    assert.equal(after.failure, undefined)
    assert.equal(after.sending, 1)
    const now = there.engine()!
    assert.notEqual(now.pid, old.pid)
    assert.deepEqual(after.tunnel, { url: now.url, password: now.password })
    assert.equal(there.sent().length, 1, "the old one is gone")
    assert.notDeepEqual(there.sent(), before)
    const kept = await ask(now, "GET", `/api/session/${session.data.id}`)
    assert.equal(kept.data.id, session.data.id)
  })

  test("keeps a later engine that another computer has sent", async (t) => {
    const { later } = load()
    const [one, two] = ["2.6.7+jidai.0.6.0.aaaaaaaa", "2.6.7+jidai.0.10.0.00000000.own.1234abcd"]
    assert.deepEqual([later(two, one), later(one, two), later(one, one)], [true, false, false])
    assert.equal(later("2.7.0+jidai.0.6.0.a", two), true)
    assert.equal(later("2.6.7+jidai.0.6.0.b", one), false, "which of these was first can't be told")
    assert.deepEqual([later("something", one), later(one, "something")], [false, true])

    // It isn't running, as after a restart. This one stands for it: only its name says that it is later.
    const resources = app(t)
    const there = computer(t)
    const newer = path.join(there.folder, "remote", "99.0.0+jidai.99.0.0.ffffffff.12345678")
    mkdirSync(newer, { recursive: true })
    copyFileSync(program, path.join(newer, "jidai-engine"), constants.COPYFILE_FICLONE)
    const done = await connect(resources, there)
    assert.equal(done.failure, undefined)
    assert.equal(done.sending, 0)
    assert.equal(done.tunnel!.url, there.engine()!.url)
    assert.deepEqual(there.sent(), [path.basename(newer)])
  })

  test("is left alone when its own jidai-code runs there", async (t) => {
    const resources = app(t)
    const there = computer(t)
    const its = path.join(there.home, "jidai-engine")
    copyFileSync(program, its, constants.COPYFILE_FICLONE)
    const started = spawnSync(its, ["service", "start"], { env: there.env, encoding: "utf8" })
    assert.equal(started.status, 0, started.stderr)
    const engine = there.engine()!
    const done = await connect(resources, there)
    assert.equal(done.sending, 0)
    assert.deepEqual(done.tunnel, { url: engine.url, password: engine.password })
    assert.deepEqual(there.sent(), [])
  })

  test("isn't mistaken for running when only the number of an old process is left", async (t) => {
    const resources = app(t)
    const there = computer(t)
    const state = path.join(there.folder, "engine/state/jidai-code")
    mkdirSync(state, { recursive: true })
    const old = { id: "x", version: "2.6.7", url: "http://127.0.0.1:9", pid: process.pid, password: "x" }
    writeFileSync(path.join(state, "service.json"), JSON.stringify(old))
    // `service start` asks the address itself, so it starts one, and leaves this process alone.
    const done = await connect(resources, there)
    assert.equal(done.failure, undefined)
    assert.notEqual(there.engine()!.pid, process.pid)
    assert.equal(done.tunnel!.url, there.engine()!.url)
  })

  test("keeps nothing of an engine that didn't arrive whole", async (t) => {
    const resources = app(t)
    const there = computer(t)
    const done = await connect(resources, there, (line) =>
      line.startsWith("tar ") ? `head -c 20000000 | ${line}` : undefined,
    )
    assert.equal(done.failure?.code, "install")
    assert.match(done.failure!.detail, /tar|gzip|truncated/i)
    assert.equal(done.tunnel, undefined)
    assert.deepEqual(there.sent(), [])
  })

  test("is told when there is no engine for its system", async (t) => {
    const resources = app(t)
    const there = computer(t)
    const said = (system: string) => (_: string, stdin?: string) =>
      stdin?.includes("uname -s") ? `printf 'Welcome!\\nJIDAI_SSH_SYSTEM=${system}\\n'` : undefined
    assert.deepEqual((await connect(resources, there, said("freebsd-x64"))).failure, {
      code: "platform",
      detail: "freebsd-x64",
    })
    assert.equal((await connect(resources, there, said("linux-x64"))).failure?.code, "unpublished")
    // The one for Alpine needs a library that isn't always there. That is said before anything is sent.
    writeFileSync(path.join(resources, "jidai-engines.txz"), "")
    const alpine = await connect(resources, there, said("linux-x64-musl\\nJIDAI_SSH_LACKS=libstdc++"))
    assert.equal(alpine.sending, 0)
    assert.match(alpine.failure!.detail, /lacks libstdc\+\+.*apk add libstdc\+\+/)
    assert.deepEqual(there.sent(), [])
  })

  test("is known by the name that the engines are packed under", async (t) => {
    const there = computer(t)
    const { scripts, said } = load()
    const looked = spawnSync("sh", ["-l", "-s"], { env: there.env, input: scripts.look, encoding: "utf8" })
    assert.equal(looked.status, 0, looked.stderr)
    assert.equal(said(looked.stdout, "SYSTEM"), own)
    const names = /for name in ([^;]+); do\n +case "\$TARGET \$name"/.exec(
      readFileSync(path.join(root, "app/engine.sh"), "utf8"),
    )![1]!
    const list = /const SYSTEMS = (\[[^\]]+\])/.exec(source)![1]!
    assert.deepEqual(names.split(" ").sort(), (JSON.parse(list) as string[]).sort())
  })
})
