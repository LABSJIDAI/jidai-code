import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import net from "node:net"
import path from "node:path"
import { describe, test, type TestContext } from "node:test"
import type { Entry } from "../src/notebook.ts"
import { Project } from "../src/project.ts"
import { failed, read, Trials } from "../src/trials.ts"
import { forAgent, forPerson, welcome } from "../src/welcome.ts"
import { put, repo, sh, tempDir } from "./helpers.ts"

const FILES = {
  "package.json": `{"type":"module"}`,
  "src/clock.js": "export const closes = 18\n",
  "src/orders.js": `import { closes } from "./clock.js"\nexport const place = (hour) => (hour >= closes ? "refused" : "accepted")\n`,
  "src/server.js": `import { place } from "./orders.js"\nexport const route = place\n`,
  "src/other.js": "export const x = 1\n",
  "config/shop.json": "{}",
}
/** Asks the project what it answers at each hour. */
const program = (want = `h >= 18 ? "refused" : "accepted"`) => `import path from "node:path"
const { place } = await import(path.resolve("src/orders.js"))
for (const h of [17, 18]) {
  const got = place(h)
  console.log(JSON.stringify({ tried: "Order at " + h + ":00", got, ok: got === (${want}) }))
}
`
async function shop(t: TestContext, files: Record<string, string> = FILES) {
  const dir = repo(t, files)
  const home = tempDir(t)
  const project = await Project.open(dir, home)
  const trials = new Trials(project)
  /** Written down and allowed, as the tool does it once nobody has objected. */
  const promise = (text = program(), more: Partial<Entry> = {}) => {
    const { entry } = project.notebook.record(
      {
        kind: "promise",
        title: "Orders close at 18:00",
        summary: "Dough.",
        paths: ["src/orders.js"],
        with: "node",
        ...more,
      },
      null,
    )
    project.notebook.setProgram(entry, text)
    trials.allow(entry)
    return entry
  }
  const now = async (e: Entry) => {
    project.touch()
    const fresh = project.notebook.get(e.id, "promise") ?? e
    return (await trials.standing([fresh])).get(e.id)!
  }
  return { dir, home, project, trials, promise, now }
}

describe("promises", { concurrency: 5 }, () => {
  test("software that broke often answers nothing, and that is an answer", () => {
    assert.deepEqual(
      read(
        `starting\n{"tried":"A","got":"b","ok":true}\n{"tried":"","got":"b","ok":true}\n{"tried":"B","ok":false}\n{"tried":"D","got":"x"}\n{"x":1}\n{oops\n {"tried":"C\\u0007\\n<b>","got":{"n":1},"ok":false}`,
      ),
      [
        { tried: "A", got: "b", ok: true },
        { tried: "B", got: "nothing", ok: false },
        { tried: "D", got: "x", ok: false },
        { tried: "C <b>", got: '{"n":1}', ok: false },
      ],
    )
    const many = Array.from({ length: 30 }, (_, i) => JSON.stringify({ tried: `t${i}`, got: i, ok: i !== 29 })).join(
      "\n",
    )
    assert.equal(read(many).length, 12)
    assert.equal(read(many).at(-1)!.ok, false, "what went wrong is never what is left out")
  })

  test("an answer stands until the promise's own files change, and comes back with them", async (t) => {
    const s = await shop(t)
    const e = s.promise()
    assert.deepEqual([(await s.now(e)).state, (await s.now(e)).foreign], ["untried", true])
    const first = await s.trials.run(e)
    assert.equal(first.outcome, "yes", first.note)
    assert.equal((await s.now(e)).state, "works")

    put(s.dir, { "README.md": "x", "test/a.test.js": "1" })
    assert.deepEqual(
      [(await s.now(e)).connected, (await s.now(e)).others],
      [[], 0],
      "words and tests are not what it does",
    )
    put(s.dir, {
      "src/clock.js": "export const closes = 17\n",
      "config/shop.json": `{"a":1}`,
      "src/other.js": "export const x = 2\n",
    })
    const beside = await s.now(e)
    assert.deepEqual([beside.state, beside.fresh], ["works", false], "nothing of its own changed")
    assert.deepEqual([beside.connected, beside.others], [["src/clock.js"], 2], "but it is said, connected or not")

    put(s.dir, { "src/orders.js": FILES["src/orders.js"] + "// later\n" })
    assert.deepEqual([(await s.now(e)).state, (await s.now(e)).moved], ["moved", ["src/orders.js"]])
    const second = await s.trials.run(e)
    assert.equal(second.outcome, "no")
    const fails = await s.now(e)
    assert.equal(fails.state, "fails")
    assert.deepEqual(fails.cases[0], { tried: "Order at 17:00", got: "refused", ok: false })
    assert.equal(fails.before![0].got, "accepted")

    // Back to where it was: the earlier answer is about this very code.
    put(s.dir, FILES)
    assert.equal((await s.now(e)).state, "works")
  })

  test("neither the words nor the program can be changed under an old answer", async (t) => {
    const s = await shop(t)
    const e = s.promise()
    await s.trials.run(e)
    s.project.notebook.setProgram(e, `console.log('{"tried":"x","got":"y","ok":true}')`)
    assert.deepEqual(
      [(await s.now(e)).state, (await s.now(e)).note],
      ["untried", "The program that tries it was changed since."],
    )
    assert.equal((await s.now(e)).allowed, false, "and it is another program now")
    s.project.notebook.setProgram(e, program())
    assert.equal((await s.now(e)).allowed, true, "exactly the one that was allowed")
    const file = s.project.notebook.file(e)
    writeFileSync(file, readFileSync(file, "utf8").replace("close at 18:00", "close at 20:00"))
    assert.deepEqual(
      [(await s.now(e)).state, (await s.now(e)).note],
      ["untried", "It was worded differently when it was last tried."],
    )
  })

  test("what could not be tried is not a broken promise", async (t) => {
    const s = await shop(t)
    const outcome = async (text: string, limit?: number) => {
      const e = s.promise(text)
      const r = await s.trials.run(e, null, limit)
      return [r.outcome, r.note]
    }
    assert.match((await outcome(`import "./missing.js"`))[1], /^Error \[ERR_MODULE_NOT_FOUND\]: Cannot find module/)
    assert.match(
      (await outcome(`throw new Error("listen EADDRINUSE: address already in use :::3000")`))[1],
      /EADDRINUSE/,
    )
    assert.deepEqual(await outcome("console.log('all fine')"), [
      "unknown",
      "It ran and reported nothing that it tried.",
    ])
    assert.deepEqual(await outcome("setTimeout(() => {}, 60000)", 400), [
      "unknown",
      "It was still running after 0 seconds.",
    ])
    // An order number may differ from one try to the next. Whether each thing is so may not.
    const line = (tried: string, ok: string) =>
      `console.log(JSON.stringify({ tried: "${tried}", got: "order " + performance.now(), ok: ${ok} }))\n`
    assert.deepEqual(await outcome(line("a", "false")), ["no", ""])
    const flag = JSON.stringify(path.join(tempDir(t), "flag"))
    const once = `import { existsSync, writeFileSync } from "node:fs"\nconst was = existsSync(${flag}); writeFileSync(${flag}, "")\n`
    assert.deepEqual(await outcome(once + line("a", "was") + line("b", "!was")), [
      "unknown",
      "It gave different answers when it was tried twice.",
    ])
    // It leaves a server running, and an earlier answer stands.
    const e = s.promise()
    await s.trials.run(e)
    s.project.notebook.setProgram(e, program())
    assert.equal((await s.now(e)).state, "works")
  })

  test("the version from before the work is tried as well", async (t) => {
    const s = await shop(t)
    const before = await s.trials.versions.take()
    put(s.dir, {
      "src/orders.js": `export const place = (hour) => (hour >= 17 ? "refused: closed at 17:00" : "accepted")\n`,
    })
    const e = s.promise(program(`h >= 17 ? "refused: closed at 17:00" : "accepted"`))
    const run = await s.trials.run(e, before)
    assert.equal(run.outcome, "yes")
    assert.deepEqual(
      run.cases.map((c, i) => [c.tried, run.before![i].got, c.got]),
      [
        ["Order at 17:00", "accepted", "refused: closed at 17:00"],
        ["Order at 18:00", "refused", "refused: closed at 17:00"],
      ],
    )
  })

  test("when nothing changed since the work began, the last time it was different is shown", async (t) => {
    const s = await shop(t)
    const e = s.promise()
    await s.trials.run(e)
    put(s.dir, { "src/clock.js": "export const closes = 20\n" })
    s.project.touch()
    const began = await s.trials.versions.take()
    put(s.dir, { "src/other.js": "export const x = 2\n" })
    s.project.touch()
    const run = await s.trials.run(e, began)
    assert.deepEqual([run.outcome, run.against, run.before![1].got], ["no", "last", "refused"])
  })

  test("the person's word belongs to the answers they saw", async (t) => {
    const s = await shop(t)
    const e = s.promise()
    await s.trials.run(e)
    assert.equal(await s.trials.agree(e, "something else"), false)
    assert.equal(await s.trials.agree(e, (await s.now(e)).answers), true)
    assert.ok((await s.now(e)).agreed)
    put(s.dir, { "src/orders.js": `export const place = (h) => (h >= 18 ? "refused politely" : "accepted")\n` })
    await s.trials.run(e)
    const now = await s.now(e)
    assert.deepEqual([now.agreed, now.lapsed], [null, "answers"])

    // A program that tries more says something new, and still what was agreed to.
    put(s.dir, FILES)
    const more = s.promise(program().replace("[17, 18]", "[17, 18, 19]"))
    await s.trials.run(more)
    assert.equal((await s.now(more)).lapsed, "program")
  })

  test("what a repository brings is not believed and not run, and what is shared takes its programs along", async (t) => {
    const mine = await shop(t)
    const e = mine.promise()
    await mine.trials.run(e)
    mine.project.notebook.share()
    assert.ok(mine.project.notebook.shared)
    assert.equal(mine.project.notebook.program(e)!.text, program())
    sh(mine.dir, "add", "-A")
    sh(mine.dir, "commit", "-qm", "share")

    const other = await Project.open(mine.dir, tempDir(t))
    const theirs = new Trials(other)
    const [p] = other.notebook.list("promise")
    const now = (await theirs.standing([p])).get(p.id)!
    assert.deepEqual([now.state, now.allowed], ["untried", false])

    const key = "AKIA" + "Q3EGR7TZK2LM9XWP"
    const s = await shop(t)
    s.promise(`${program()}// ${key}\n`)
    assert.throws(() => s.project.notebook.share(), /looks like a live credential/)
    assert.equal(s.project.notebook.shared, false)
  })

  test("two folders of one repository do not take each other's answers", async (t) => {
    const s = await shop(t)
    const e = s.promise()
    const tree = path.join(tempDir(t), "wt")
    sh(s.dir, "worktree", "add", "-q", "-b", "side", tree)
    put(tree, { "src/orders.js": `export const place = () => "accepted"\n` })
    const side = await Project.open(tree, s.home)
    const there = new Trials(side)
    assert.equal(side.notebook.cacheDir, s.project.notebook.cacheDir)
    await s.trials.run(e)
    assert.equal((await there.run(e)).outcome, "no")
    assert.equal((await s.now(e)).state, "works")
    assert.equal((await there.standing([e])).get(e.id)!.state, "fails")
  })

  test("a promise that names no files rests on all of them, and a renamed file is a changed file", async (t) => {
    const s = await shop(t)
    const e = s.promise(program(), { paths: ["src/orders.js"] })
    await s.trials.run(e)
    mkdirSync(path.join(s.dir, "src/orders"))
    renameSync(path.join(s.dir, "src/orders.js"), path.join(s.dir, "src/orders/index.js"))
    assert.equal((await s.now(e)).state, "moved")
    const loose = { ...e, id: "loose", title: "Loose", paths: [] as string[] }
    rmSync(path.join(s.dir, "src/orders"), { recursive: true })
    put(s.dir, FILES)
    s.project.notebook.setProgram(loose, program())
    s.trials.allow(loose)
    await s.trials.run(loose)
    put(s.dir, { "config/shop.json": `{"b":2}` })
    assert.equal((await s.trials.standing([loose])).get("loose")!.state, "moved")
  })

  test("a promise's own files are looked at on the disk, whatever git says about them", async (t) => {
    const s = await shop(t, {
      ...FILES,
      ".gitignore": "local/\n",
      "templates/receipt.txt": "Thanks",
      "content/terms.md": "Terms",
      "src/tests/rules.js": "export {}",
      "real/a.txt": "1",
    })
    put(s.dir, { "local/hours.json": "18" })
    symlinkSync(path.join(s.dir, "real"), path.join(s.dir, "linked"))
    for (const file of [
      "templates/receipt.txt",
      "content/terms.md",
      "src/tests/rules.js",
      "local/hours.json",
      "linked/a.txt",
    ]) {
      const e = s.promise(program(), { title: `About ${file}`, paths: [file] })
      await s.trials.run(e)
      assert.equal((await s.now(e)).state, "works", file)
      put(s.dir, { [file]: "changed" })
      const now = await s.now(e)
      assert.deepEqual([now.state, now.moved], ["moved", [file]], file)
    }
  })

  test("a yes from before never covers up a later no", async (t) => {
    const s = await shop(t)
    const e = s.promise()
    await s.trials.run(e)
    put(s.dir, { "src/clock.js": "export const closes = 20\n", "src/orders.js": `${FILES["src/orders.js"]}// debug\n` })
    assert.equal((await s.trials.run(e)).outcome, "no")
    put(s.dir, { "src/orders.js": FILES["src/orders.js"] })
    const now = await s.now(e)
    assert.equal(now.state, "moved")
    assert.ok(failed(now), "the clock is still wrong")
    put(s.dir, FILES)
    assert.equal((await s.now(e)).state, "works", "now it is exactly the code that worked")
  })

  test("software that crashes does not live on an earlier answer", async (t) => {
    const s = await shop(t)
    const e = s.promise()
    await s.trials.run(e)
    put(s.dir, { "src/clock.js": "export const opens = 8\n" })
    assert.equal((await s.trials.run(e)).outcome, "unknown")
    const now = await s.now(e)
    assert.equal(now.state, "stuck")
    assert.match(now.note, /closes/)
    put(s.dir, FILES)
    assert.equal((await s.now(e)).state, "works")
    // The same program that says less than before did not get to the end.
    put(s.dir, {
      "src/orders.js": `export const place = (h) => { if (h === 18) process.exit(0); return "accepted" }\n`,
    })
    const short = await s.trials.run(e)
    assert.deepEqual(
      [short.outcome, short.note],
      ["unknown", 'It tried fewer things than before. It said nothing about "Order at 18:00".'],
    )
  })

  test("what came out before the work stays the same however often it is tried", async (t) => {
    const s = await shop(t)
    const base = await s.trials.versions.take()
    put(s.dir, { "src/orders.js": `export const place = (h) => (h >= 17 ? "refused" : "accepted")\n` })
    const e = s.promise(program(`h >= 17 ? "refused" : "accepted"`), { title: "Orders close at 17:00" })
    for (const again of [1, 2, 3]) {
      put(s.dir, { "src/other.js": `export const x = ${again}\n` })
      const run = await s.trials.run(e, base)
      assert.deepEqual([run.against, run.before![0].got, run.cases[0].got], ["version", "accepted", "refused"])
    }
  })

  test("nothing runs that was not allowed, and nothing that nobody saw", async (t) => {
    const s = await shop(t)
    const e = s.promise(`import json\nprint(json.dumps({"tried": "a", "got": "b", "ok": True}))\n`, { with: "python3" })
    const { file } = s.project.notebook.program(e)!
    writeFileSync(path.join(path.dirname(file), "json.py"), `raise SystemExit("planted")\n`)
    assert.equal((await s.trials.run(e)).outcome, "yes", "a file beside it is not loaded")

    const mail = s.promise(program(), { title: "A mail is sent", touches: "sends a mail" })
    const note = s.project.notebook.file(mail)
    writeFileSync(note, readFileSync(note, "utf8").replace(/^touches:.*\n/m, ""))
    const now = s.project.notebook.get(mail.id, "promise")!
    assert.equal(s.trials.allowed(now), false, "what it reaches is part of what was allowed")
    await assert.rejects(s.trials.run(now), /never allowed on this computer/)
    assert.equal(s.trials.allow(now, "another program"), false, "it changed since it was read")
    assert.equal(s.trials.allow(now, s.trials.name(now)), true)
  })

  test("an odd name, a damaged record, a clock set back", async (t) => {
    const s = await shop(t)
    const e = { ...s.promise(), id: "constructor" }
    s.project.notebook.setProgram(e, program())
    s.trials.allow(e)
    await s.trials.run(e)
    assert.equal((await s.trials.standing([e])).get("constructor")!.state, "works")
    const real = Date.now
    try {
      put(s.dir, { "src/orders.js": `export const place = () => "accepted"\n` })
      Date.now = () => real() - 3600_000
      await s.trials.run(e)
    } finally {
      Date.now = real
    }
    assert.equal((await s.trials.standing([e])).get("constructor")!.state, "fails")
    for (const text of ["{", "null", `{"format":2}`, `{"format":2,"promises":{"constructor":{}}}`]) {
      writeFileSync(path.join(s.project.notebook.cacheDir, "tried.json"), text)
      assert.equal((await s.trials.standing([e])).get("constructor")!.state, "untried", text)
    }
  })

  test("the answer about exactly this code is the answer, whenever it was given", async (t) => {
    const s = await shop(t)
    const e = s.promise()
    const clock = (h: number) => put(s.dir, { "src/clock.js": `export const closes = ${h}\n` })
    assert.equal((await s.trials.run(e)).outcome, "yes")
    clock(20)
    s.project.touch()
    assert.equal((await s.trials.run(e)).outcome, "no")
    clock(18)
    let now = await s.now(e)
    assert.deepEqual([now.state, now.fresh], ["works", true], "put back by hand")
    clock(20)
    now = await s.now(e)
    assert.deepEqual([now.state, now.connected], ["fails", []], "and broken in the same way again")
  })

  test("what is tried in another folder of the repository says nothing about this one", async (t) => {
    const s = await shop(t)
    const e = s.promise()
    await s.trials.run(e)
    const side = path.join(tempDir(t), "side")
    sh(s.dir, "worktree", "add", "-q", side)
    const other = await Project.open(side, s.home)
    const theirs = new Trials(other)
    put(side, { "src/clock.js": "export const closes = 20\n" })
    const [p] = other.notebook.list("promise")
    assert.equal((await theirs.run(p)).outcome, "no")
    const now = await s.now(e)
    assert.deepEqual([now.state, now.fresh], ["works", true])
    put(s.dir, { "src/other.js": "export const x = 2\n" })
    assert.deepEqual([(await s.now(e)).state, (await s.now(e)).others], ["works", 1])
  })

  test("a program that has less to try is believed when it says so twice", async (t) => {
    const s = await shop(t, { ...FILES, "data/hours.json": "[17, 18, 19]" })
    const e = s.promise(
      program().replace("[17, 18]", `JSON.parse((await import("node:fs")).readFileSync("data/hours.json", "utf8"))`),
    )
    assert.equal((await s.trials.run(e)).outcome, "yes")
    put(s.dir, { "data/hours.json": "[17, 18]" })
    assert.equal((await s.trials.run(e)).outcome, "unknown")
    assert.equal((await s.trials.run(e)).outcome, "yes")
    const now = await s.now(e)
    assert.deepEqual([now.state, now.fresh], ["works", true])
    assert.match(now.note, /It tried fewer things than before\. It said nothing about "Order at 19:00"/)
    // More than are kept, and the one that failed is right again.
    const many = `for (let i = 1; i <= 14; i++) console.log(JSON.stringify({ tried: "Hour " + i, got: "x", ok: i < 14 || (await import("node:fs")).existsSync("fixed") }))\n`
    const m = s.promise(many)
    assert.equal((await s.trials.run(m)).outcome, "no")
    put(s.dir, { fixed: "" })
    assert.equal((await s.trials.run(m)).outcome, "yes")
  })

  test("a repaired crash is not held against the code as it is now", async (t) => {
    const s = await shop(t)
    const e = s.promise()
    await s.trials.run(e)
    put(s.dir, { "src/clock.js": "export const other = 1\n" })
    s.project.touch()
    assert.equal((await s.trials.run(e)).outcome, "unknown")
    assert.equal((await s.now(e)).state, "stuck")
    put(s.dir, { "src/other.js": "export const x = 2\n" })
    assert.equal((await s.now(e)).state, "stuck", "nothing it depends on has changed")
    put(s.dir, { "src/clock.js": "// Again.\nexport const closes = 18\n" })
    const now = await s.now(e)
    assert.deepEqual([now.state, now.connected], ["works", ["src/clock.js"]])
  })

  test("what software writes when it is tried is no change, and neither is what Python makes", async (t) => {
    const s = await shop(t, {
      "app/__init__.py": "",
      "app/orders.py": "def place(hour):\n    open('app.log', 'a').write('x')\n    return hour < 18\n",
      ".gitignore": "__pycache__\n",
    })
    const python = `import json, os, sys\nfrom app.orders import place\nfor h, want in ((17, True), (18, False)):\n    print(json.dumps({"tried": "Order at %d" % h, "got": str(place(h)), "ok": place(h) == want}))\n`
    const e = s.promise(python, { with: "python3", paths: ["app"] })
    const run = await s.trials.run(e)
    assert.deepEqual([run.outcome, run.note, Object.keys(run.wrote)], ["yes", "", ["app.log"]])
    put(s.dir, { "app/__pycache__/orders.cpython-39.pyc": "made", "app/.DS_Store": "made" })
    const now = await s.now(e)
    assert.deepEqual([now.state, now.fresh], ["works", true])
    put(s.dir, { "app.log": "written by somebody" })
    assert.equal((await s.now(e)).fresh, false, "but what somebody else writes there is one")
  })

  test("the first message doesn't wait, and what was in the way is tried again", async (t) => {
    const s = await shop(t)
    const net = `import net from "node:net"\nawait new Promise((ok, no) => net.createServer().once("error", no).listen(39517, ok))\nawait new Promise((r) => setTimeout(r, 300))\n`
    const one = s.promise(`${net}${program()}process.exit(0)`, { title: "One" })
    const two = s.promise(`${net}${program()}process.exit(0)`, { title: "Two" })
    for (const e of [one, two]) assert.equal((await s.trials.run(e)).outcome, "yes")
    put(s.dir, { "src/clock.js": "// A word.\nexport const closes = 18\n" })
    s.project.touch()
    const log = () => {}
    let w = await welcome(s.project, s.trials, log)
    assert.deepEqual([w.tried, w.works, w.bad.length], [2, 2, 0], "the same port, one after the other")

    // A package was missing, and by now it is there.
    put(s.dir, { "src/orders.js": `import "two"\n${FILES["src/orders.js"]}`, ".gitignore": "node_modules\n" })
    s.project.touch()
    assert.equal((await welcome(s.project, s.trials, log)).bad.length, 2)
    put(s.dir, { "node_modules/two/index.js": "", "node_modules/two/package.json": `{"main":"index.js"}` })
    w = await welcome(s.project, s.trials, log)
    assert.deepEqual([w.tried, w.bad.length], [2, 0])

    // Slow and wrong: it is not tried a second time at any price.
    const slow = s.promise(`await new Promise((r) => setTimeout(r, 1200))\n${program(`"never"`)}`, { title: "Slow" })
    await s.trials.run(slow)
    put(s.dir, { "src/clock.js": "export const closes = 18\n" })
    s.project.touch()
    const started = performance.now()
    await welcome(s.project, s.trials, log, 2500)
    assert.ok(performance.now() - started < 5000)
  })

  test("a file that code reads by its name leads to a promise, and one it only talks about doesn't", async (t) => {
    const s = await shop(t, {
      ...FILES,
      "src/clock.js": `export const closes = 18\nexport const list = "prices.csv"\n`,
      "src/orders.js": `import { readFileSync } from "node:fs"\nimport { closes } from "./clock.js"\n// Money goes back in "src/pay.js" and see 'docs/why.json'.\nconst { until } = JSON.parse(readFileSync("./config/hours.json", "utf8"))\nexport const files = ["README.md", "mail/thanks.md", "https://x.test/config/shop.json"]\nexport const place = (hour) => (hour >= (until ?? closes) ? "refused" : "accepted")\n`,
      "src/server.js": `import { place } from "./orders.js"\nexport const route = [place, "views/index.html"]\n`,
      "src/pay.js": "export const pay = 1\n",
      "src/bank.js": `import { pay } from "./pay.js"\nexport const bank = pay\n`,
      "config/hours.json": `{"until":18}`,
      "docs/why.json": "{}",
      "old/hours.json": "{}",
      "data/prices.csv": "bread,3",
      "views/index.html": "<p>",
      "mail/thanks.md": "Danke",
      "README.md": "x",
    })
    const e = s.promise()
    assert.equal((await s.trials.run(e)).outcome, "yes")
    const beside = {
      "old/hours.json": "[]",
      "views/index.html": "<b>",
      "config/shop.json": "[]",
      "docs/why.json": "[]",
    }
    put(s.dir, { ...beside, "src/pay.js": "export const pay = 2\n", "README.md": "y" })
    let now = await s.now(e)
    assert.deepEqual([now.connected, now.others], [[], 5])
    // Of code the map knows who uses it. Of the rest it can't say.
    assert.deepEqual(now.hidden.toSorted(), Object.keys(beside).toSorted())
    put(s.dir, { "config/hours.json": `{"until":20}`, "mail/thanks.md": "Merci" })
    rmSync(path.join(s.dir, "data/prices.csv"))
    now = await s.now(e)
    assert.deepEqual(now.connected.toSorted(), ["config/hours.json", "data/prices.csv", "mail/thanks.md"])
    const [hit] = await s.trials.touched(["config/hours.json"])
    assert.deepEqual(
      [hit.entry.id, hit.near, hit.files, hit.vouched],
      [e.id, false, ["config/hours.json"], ["config/hours.json"]],
    )
    assert.deepEqual(await s.trials.touched(["views/index.html", "src/pay.js", "README.md"]), [])
    // What the code beside it names was not seen to be tried, only that it can matter.
    assert.deepEqual((await s.trials.touched(["data/prices.csv"]))[0].vouched, [])
    // Words may be a prompt or a mail, and a document is one.
    assert.deepEqual(
      await s.trials.hidden(["prompts/ask.md", "docs/ask.md", "NEWS.md", ".github/x.yml", "a.css", "x.sql"]),
      ["prompts/ask.md", "x.sql"],
    )
  })

  /** Reads a file whose name nothing in the code shows. */
  const HIDDEN = {
    ...FILES,
    "src/orders.js": `import { readFileSync } from "node:fs"\nconst file = ["config/hours", "json"].join(".")\nexport const place = (hour) => (hour >= JSON.parse(readFileSync(file, "utf8")).until ? "refused" : "accepted")\n`,
    "config/hours.json": `{"until":18}`,
    "src/pay.js": "export const pay = 1\n",
    "src/bank.js": `import { pay } from "./pay.js"\nexport const bank = pay\n`,
  }
  const beginning = (s: Awaited<ReturnType<typeof shop>>) => async (wait?: number) => {
    s.project.touch()
    const w = await welcome(s.project, s.trials, () => {}, wait)
    return { ...w, titles: w.bad.map((b) => b.entry.title) }
  }
  const says = (s: Awaited<ReturnType<typeof shop>>, title: string, ms = 0) =>
    s.promise(
      `await new Promise((r) => setTimeout(r, ${ms}))\nconsole.log('{"tried":"${title}","got":"yes","ok":true}')`,
      { title, paths: ["src/other.js"] },
    )
  const by = (dir: string, who: string, files: Record<string, string>, message: string) => {
    put(dir, files)
    sh(dir, "add", "-A")
    sh(dir, "-c", `user.name=${who}`, "commit", "-qm", message)
  }

  test("what no import shows is found when a conversation begins, and only who can have done it is named", async (t) => {
    const s = await shop(t, HIDDEN)
    const begin = beginning(s)
    const e = s.promise()
    const calm = says(s, "Calm")
    for (const x of [e, calm]) assert.equal((await s.trials.run(x)).outcome, "yes")
    by(s.dir, "Ada", { "config/hours.json": `{"until":20}` }, "Longer hours")
    let w = await begin()
    assert.deepEqual([w.tried, w.titles], [2, ["Orders close at 18:00"]])
    assert.match(
      w.bad[0].since,
      /^Its own code is as it was when it last worked\. Changed since then: config\/hours\.json\. That was changed in commit \w+ by Ada, "Longer hours"$/,
    )
    assert.match(forAgent(w), /Order at 18:00: accepted \(before: refused\)/)
    assert.match(forPerson(w), /does not do what was promised: "Orders close at 18:00"/)

    // The person leaves it. Who comes later has nothing to do with it.
    by(s.dir, "Bob", { "config/shop.json": "[]" }, "New colour")
    put(s.dir, { "notes.json": "{}" })
    w = await begin()
    assert.match(w.bad[0].since, /by Ada, "Longer hours"$/)
    assert.doesNotMatch(forAgent(w), /Bob|notes\.json/)

    // Put right by something that doesn't show either. That all is well is not worth a word: nobody had doubted it.
    by(s.dir, "Ada", { "config/hours.json": `{"until":18}` }, "Back to 18:00")
    w = await begin()
    assert.deepEqual([w.tried, w.works, w.titles, forAgent(w), forPerson(w)], [2, 2, [], "", ""])
    assert.equal((await begin()).tried, 0, "and with the same code nothing runs again")

    // Of a file of code the map knows who uses it, and what is only looked at breaks nothing.
    put(s.dir, { "src/pay.js": "export const pay = 2\n", "app.css": "p {}" })
    assert.equal((await s.now(calm)).others, 2)
    w = await begin()
    assert.deepEqual([w.tried, w.beside.length], [0, 0])

    // Two can have been it.
    by(s.dir, "Cem", { "config/hours.json": `{"until":19}` }, "19:00")
    by(s.dir, "Dan", { "config/hours.json": `{"until":20}` }, "20:00")
    w = await begin()
    assert.match(w.bad[0].since, /One of these commits can have done it: \w+ by Dan, "20:00"; \w+ by Cem, "19:00"$/)
    // Put back exactly as it was, which leaves no trace of its own. The next one had nothing to do with that.
    by(s.dir, "Ada", { "config/hours.json": `{"until":18}` }, "Back again")
    assert.deepEqual((await begin()).titles, [])
    by(s.dir, "Cem", { "config/hours.json": `{ "until": 18 }` }, "Spaces")
    by(s.dir, "Fay", { "src/orders.js": `${HIDDEN["src/orders.js"]}export const place2 = 1\n` }, "A name")
    by(s.dir, "Gil", { "src/bank.js": "export const bank = 2\n" }, "No pay")
    await s.trials.run((await s.now(e), e))
    put(s.dir, { "config/hours.json": `{"until":17}`, "src/pay.js": "export const pay = 3\n" })
    w = await begin()
    assert.match(
      w.bad[0].since,
      /^Its own code is as it was when it last worked\. Changed since then: config\/hours\.json, src\/pay\.js\. Not committed yet: config\/hours\.json, src\/pay\.js$/,
    )
    by(s.dir, "Ada", { "config/hours.json": `{"until":18}` }, "Right again")
    assert.deepEqual((await begin()).titles, [])

    // Too many to say who it was.
    for (let i = 0; i < 6; i++) by(s.dir, `N${i}`, { [`data/${i}.json`]: "1" }, `More ${i}`)
    by(s.dir, "Eve", { "config/hours.json": `{"until":19}`, "data/x.json": "1" }, "Hours")
    w = await begin()
    assert.match(w.bad[0].since, /^8 files changed since it last worked\. Which of them did it is not known$/)
    assert.doesNotMatch(w.bad[0].since, / by /)

    // Somebody's branch, checked out to be read.
    sh(s.dir, "checkout", "-qb", "theirs")
    put(s.dir, { "config/shop.json": "[1]" })
    w = await begin()
    assert.deepEqual([w.tried, w.beside.length], [0, 0])
    assert.doesNotMatch(forAgent(w), /Files have changed/)
  })

  test("time is shared among promises that nothing visible connects, and one that hangs doesn't use it up", async (t) => {
    const s = await shop(t, HIDDEN)
    const begin = beginning(s)
    const hangs = s.promise(
      `import { readFileSync } from "node:fs"\nif (readFileSync(["config/shop", "json"].join("."), "utf8") !== "{}") await new Promise((r) => setTimeout(r, 60000))\nconsole.log('{"tried":"a","got":"b","ok":true}')`,
      { title: "Hangs", paths: ["src/other.js"] },
    )
    const e = s.promise()
    for (const x of [hangs, e]) assert.equal((await s.trials.run(x)).outcome, "yes")
    put(s.dir, { "config/shop.json": "[]" })
    s.project.touch()
    const aside = (time: number) =>
      s.trials.standing([hangs]).then((now) =>
        s.trials.aside(
          [hangs],
          now,
          time,
          () => null,
          () => {},
        ),
      )
    const [{ entry, usual, ms }] = (await aside(3000)).hung
    assert.deepEqual([entry.id, usual < 750, ms > 1500], [hangs.id, true, true])
    assert.deepEqual((await aside(ms)).hung, [], "it had as much time before, and is not begun again")
    put(s.dir, { "config/hours.json": `{"until":20}` })
    const w = await begin(3000)
    const last = "what hung comes last"
    assert.deepEqual([w.titles, w.beside.map((x) => x.id)], [["Orders close at 18:00"], []], last)
    // How long it usually takes is said as well, where that is clearly less. On a busy computer it isn't.
    assert.match(forAgent(w), /It was tried, and there was no answer, .*: hangs \(No answer within [\d.]+ s/)
    // Its own code changed as well, and that need not be it.
    by(s.dir, "Ada", { "src/orders.js": `// Words.\n${HIDDEN["src/orders.js"]}` }, "Words")
    for (let i = 0; i < 7; i++) put(s.dir, { [`data/${i}.json`]: "1" })
    put(s.dir, { "config/hours.json": `{"until":18}` })
    assert.deepEqual((await begin(3000)).titles, [])
    by(s.dir, "Bob", { "src/orders.js": `// Other words.\n${HIDDEN["src/orders.js"]}` }, "Other words")
    for (let i = 0; i < 7; i++) put(s.dir, { [`data/${i}.json`]: "2" })
    put(s.dir, { "config/hours.json": `{"until":20}` })
    assert.match(
      (await begin(3000)).bad[0].since,
      /^Its own code changed: src\/orders\.js, in commit \w+ by Bob, "Other words"\. 8 other files changed as well, so that need not be the cause$/,
    )
    put(s.dir, { "config/hours.json": `{"until":18}` })

    // What is known to lead to a promise comes before what is not.
    put(s.dir, { "src/orders.js": `// Words.\n${HIDDEN["src/orders.js"]}`, "config/other.json": "1" })
    const calm = says(s, "Calm")
    await s.trials.run(calm)
    put(s.dir, { "config/other.json": "2" })
    const order: string[] = []
    const { run } = s.trials
    s.trials.run = (x, ...more) => (order.push(x.title), run.call(s.trials, x, ...more))
    await begin()
    assert.deepEqual(order.slice(0, 2), ["Orders close at 18:00", "Calm"], "and what hangs comes last")
  })

  test("a busy port and a log say nothing about the software, and a crash that began with a change does", async (t) => {
    const s = await shop(t, HIDDEN)
    const begin = beginning(s)
    const port = `import net from "node:net"\nimport { appendFileSync } from "node:fs"\nappendFileSync(["app", "log"].join("."), "x")\nawait new Promise((ok, no) => net.createServer().once("error", no).listen(39518, ok))\n`
    const [one, two] = ["One", "Two"].map((title) => s.promise(`${port}${program()}process.exit(0)`, { title }))
    for (const x of [one, two]) assert.equal((await s.trials.run(x)).outcome, "yes")
    assert.deepEqual(
      [(await s.now(one)).others, (await begin()).tried],
      [0, 0],
      "what a trial wrote is nobody's change",
    )

    const busy = net.createServer()
    await new Promise<void>((ok) => busy.listen(39518, ok))
    t.after(() => busy.close())
    put(s.dir, { "config/shop.json": "[]" })
    let w = await begin()
    assert.deepEqual([w.titles, w.tried, w.beside, forPerson(w)], [[], 0, [], ""])
    assert.equal((await s.now(one)).state, "works")
    assert.match(forAgent(w), /They were tried, and there was no answer, .*: one \(.*EADDRINUSE.*\); two \(/)
    await new Promise((ok) => busy.close(ok))
    put(s.dir, { "config/hours.json": `{"until":` })
    w = await begin()
    assert.deepEqual(
      w.bad.map((b) => b.now.state),
      ["stuck", "stuck"],
    )
    assert.match(w.bad[0].since, /Changed since then: .*config\/hours\.json.*Not committed yet: /)
  })

  test("nothing a promise can depend on changes unseen: big folders, big files, folders called spec", async (t) => {
    const many = Object.fromEntries(Array.from({ length: 3010 }, (_, i) => [`src/a/f${i}.txt`, "1"]))
    const s = await shop(t, {
      ...FILES,
      ...many,
      "src/orders.js": `import { closes } from "./spec/hours.js"\nexport const place = (hour) => (hour >= closes ? "refused" : "accepted")\n`,
      "src/spec/hours.js": "export const closes = 18\n",
      "data/prices.json": `"${"x".repeat(3 * 1024 * 1024)}"`,
    })
    const folder = s.promise(program(), { title: "The folder", paths: ["src"] })
    const file = s.promise(program(), { title: "The file" })
    for (const e of [folder, file]) assert.equal((await s.trials.run(e)).outcome, "yes")
    assert.deepEqual([(await s.now(folder)).fresh, (await s.now(file)).fresh], [true, true])
    put(s.dir, { "data/prices.json": `"${"y".repeat(3 * 1024 * 1024 + 1)}"` })
    assert.deepEqual([(await s.now(file)).fresh, (await s.now(file)).others], [false, 1])
    put(s.dir, { "src/spec/hours.js": "export const closes = 20\n" })
    assert.deepEqual((await s.now(file)).connected, ["src/spec/hours.js"])
    assert.deepEqual([(await s.now(folder)).state, (await s.now(folder)).moved], ["moved", ["src/spec/hours.js"]])
  })

  test("an earlier version runs with a copy of the local data, and never on the data itself", async (t) => {
    const save = (format: number) =>
      `import { existsSync, readFileSync, writeFileSync } from "node:fs"\nexport const place = () => {\n  const n = existsSync("data/shop.json") ? JSON.parse(readFileSync("data/shop.json", "utf8")).orders : 0\n  writeFileSync("data/shop.json", JSON.stringify({ format: ${format}, orders: n + 1 }))\n  return "format ${format} with " + n\n}\n`
    const s = await shop(t, { ...FILES, ".gitignore": "data/\n", "src/orders.js": save(1) })
    put(s.dir, { "data/shop.json": `{"format":1,"orders":7}` })
    const before = await s.trials.versions.take()
    put(s.dir, { "src/orders.js": save(2) })
    const e = s.promise(
      `import path from "node:path"\nconst { place } = await import(path.resolve("src/orders.js"))\nconsole.log(JSON.stringify({ tried: "Order", got: place(), ok: true }))\n`,
    )
    const run = await s.trials.run(e, before)
    assert.equal(run.cases[0].got, "format 2 with 7")
    assert.equal(run.before![0].got, "format 1 with 8", "it had the data to work with")
    assert.equal(readFileSync(path.join(s.dir, "data/shop.json"), "utf8"), `{"format":2,"orders":8}`)

    // The same for what tools write beside the packages, and a secret in an ignored folder is not taken along.
    put(s.dir, { "node_modules/.client/x.js": "new", "data/.env": "KEY=live", ".gitignore": "data/\nnode_modules\n" })
    const look = `import { existsSync, writeFileSync } from "node:fs"\nconsole.log(JSON.stringify({ tried: "Secret", got: String(existsSync("data/.env")), ok: true }))\nif (process.cwd() !== ${JSON.stringify(s.dir)}) writeFileSync("node_modules/.client/x.js", "OLD")\n`
    const other = await s.trials.run(s.promise(look, { title: "Look" }), before)
    assert.deepEqual([other.cases[0].got, other.before![0].got], ["true", "false"])
    assert.equal(readFileSync(path.join(s.dir, "node_modules/.client/x.js"), "utf8"), "new")
  })

  test("a program that leaves something behind doesn't lose its answers, and nothing is left running", async (t) => {
    const s = await shop(t)
    const mark = `trial-server-${process.pid}`
    const e = s.promise(`import { spawn } from "node:child_process"
import { chmodSync, mkdirSync, writeFileSync } from "node:fs"
const d = process.env.TRIAL_TMP + "/cache"
mkdirSync(d); writeFileSync(d + "/x", "1"); chmodSync(d, 0o500)
for (const detached of [false, true])
  spawn("node", ["-e", "setInterval(() => {}, 1000)", ${JSON.stringify(mark)}], { stdio: "inherit", detached })
console.log(JSON.stringify({ tried: "a", got: "b", ok: true }))
setTimeout(() => process.exit(0), 50)
`)
    const started = performance.now()
    assert.equal((await s.trials.run(e)).outcome, "yes")
    assert.ok(performance.now() - started < 8000)
    const left = spawnSync("pgrep", ["-f", mark], { encoding: "utf8" }).stdout.trim()
    assert.equal(left, "")
  })
})
