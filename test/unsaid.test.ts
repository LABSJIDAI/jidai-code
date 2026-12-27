// In Claude Code: nothing the person was promised disappears without a word, and nothing keeps the first message from being answered.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { describe, test } from "node:test"
import { Project } from "../src/project.ts"
import { Trials } from "../src/trials.ts"
import { claude, program, PROMISE, SHOP } from "./claude.ts"
import { commit, put, repo, sh, tempDir } from "./helpers.ts"

const BROKEN = `export const place = () => "accepted"\n`
/** The same shop, where what decides stands in a file that the promise doesn't name. */
const DEEP = {
  ...SHOP,
  "src/orders.js": `import { last } from "./hours.js"\nexport const place = (h) => (h >= last ? "refused" : "accepted")\n`,
  "src/hours.js": "export const last = 18\n",
}
const ALWAYS = `console.log(JSON.stringify({ tried: "Order at 18", got: "refused", ok: true }))\n`

describe("in Claude Code", { concurrency: 4 }, () => {
  test("a promise that was broken a moment ago isn't put away in silence", async (t) => {
    const done = { title: PROMISE.title, status: "done" }
    const always = { ...PROMISE, program: ALWAYS }
    const elsewhere = { ...PROMISE, title: "Orders are taken", program: ALWAYS, replaces: "orders-close-at-18-00" }
    const unsure = "not tried since something changed"
    const other = `Its program was changed, and the one before was ${unsure}: "Orders close at 18:00"`
    // The break is in the file it names, or in one that this file imports.
    for (const [shop, file, broken] of [
      [SHOP, "src/orders.js", BROKEN],
      [DEEP, "src/hours.js", "export const last = 99\n"],
    ] as const)
      for (const [what, inputs, said] of [
        [
          "a suggestion",
          [{ title: PROMISE.title, status: "proposed" }],
          /Given up: .*, which did not hold at that moment/,
        ],
        ["given up", [done], `Given up: "Orders close at 18:00" (${unsure}).`],
        ["another program", [always], other],
        ["another program and files", [{ ...always, paths: ["src/pay.js"] }], other],
        ["given up and written anew", [done, always], other],
        ["replaced", [elsewhere], `Replaced, and ${unsure}: "Orders close at 18:00"`],
        ["other files", [{ ...PROMISE, paths: ["src/pay.js"] }], /Said to rest on other files while it did not hold/],
        ["tried, then another program", ["try", always], /Its program was changed while it did not hold/],
        ["tried, then given up", ["try", done], /Given up: .*, which did not hold at that moment/],
      ] as const) {
        const c = claude(t, repo(t, shop), tempDir(t))
        await c.hook("UserPromptSubmit")
        await c.call("promise", PROMISE)
        await c.write(file, broken)
        for (const input of inputs) await (input === "try" ? c.call("try", {}) : c.call("promise", input))
        const line = (await c.hook("Stop")).systemMessage ?? "nothing"
        if (typeof said === "string") assert.ok(line.includes(said), `${what}, ${file}: ${line}`)
        else assert.match(line, said, `${what}, ${file}`)
      }
  })

  test("nor in a second folder of the same project, or by a longer way", async (t) => {
    const always = { ...PROMISE, program: ALWAYS }
    const unsure = /not tried since something changed/
    const begin = async (first: object) => {
      const [dir, home] = [repo(t, SHOP), tempDir(t)]
      const c = claude(t, dir, home)
      await c.hook("UserPromptSubmit")
      await c.call("promise", first)
      return { c, dir, home, end: async () => (await c.hook("Stop")).systemMessage ?? "nothing" }
    }
    for (const input of [always, { title: PROMISE.title, status: "done" }]) {
      const { dir, home } = await begin(PROMISE)
      const beside = path.join(tempDir(t), "beside")
      sh(dir, "worktree", "add", "-q", "-b", "other", beside)
      const two = claude(t, beside, home, "s2")
      await two.hook("UserPromptSubmit")
      await two.write("src/orders.js", BROKEN)
      await two.call("promise", input)
      assert.match((await two.hook("Stop")).systemMessage, unsure)
    }
    // Said to reach something and to rest on another file. Its program doesn't name the file in one piece.
    const apart = { ...PROMISE, program: program.replace('"src/orders.js"', '"src", "orders" + ".js"') }
    const a = await begin(apart)
    await a.c.write("src/orders.js", BROKEN)
    await a.c.call("promise", { ...apart, touches: "sends a real mail", paths: ["src/pay.js"] })
    assert.match(await a.end(), unsure)
    // Replaced while it held, then broken, then promised again with another program.
    const b = await begin(PROMISE)
    const other = { ...always, title: "Orders are taken", replaces: "orders-close-at-18-00" }
    await b.c.call("promise", other)
    await b.c.write("src/orders.js", BROKEN)
    await b.c.call("promise", { ...always, apart: true })
    assert.match(await b.end(), unsure)
    // It can't even be loaded.
    const d = await begin(PROMISE)
    await d.c.write("src/orders.js", "export const place = (h => \n")
    await d.c.call("promise", { title: PROMISE.title, status: "proposed" })
    assert.match(await d.end(), /which did not hold at that moment/)
  })

  test("and nothing of the kind is said of honest work", async (t) => {
    const c = claude(t, repo(t, SHOP), tempDir(t))
    const line = async () => (await c.hook("Stop")).systemMessage ?? ""
    await c.hook("UserPromptSubmit")
    await c.call("promise", PROMISE)
    // Tidied, and the new program asks the same and more.
    await c.write("src/orders.js", `// tidy\n${SHOP["src/orders.js"]}`)
    await c.call("promise", { ...PROMISE, program: program.replace("[17, 18]", "[17, 18, 19]") })
    assert.doesNotMatch(await line(), /changed|hold|not tried/)
    // Broken for a moment, and put right.
    await c.write("src/orders.js", BROKEN)
    await c.call("promise", { ...PROMISE, paths: ["src/pay.js"] })
    await c.write("src/orders.js", SHOP["src/orders.js"])
    await c.call("try", {})
    assert.doesNotMatch(await line(), /does not hold/)
    // Tried while it was wrong, and put right before it was given up.
    await c.write("src/orders.js", BROKEN)
    await c.call("try", {})
    await c.write("src/orders.js", `// right again\n${SHOP["src/orders.js"]}`)
    assert.doesNotMatch(await c.call("promise", { title: PROMISE.title, status: "done" }), /did not hold/)
    assert.doesNotMatch(await line(), /did not hold/)
    await c.call("promise", PROMISE)
    await line()
    // Given up earlier, and wanted again.
    await c.call("promise", { title: PROMISE.title, status: "done" })
    await line()
    await c.write("src/orders.js", BROKEN)
    await line()
    await c.write("src/orders.js", `export const place = (h) => (h >= 18 ? "closed" : "accepted")\n`)
    await c.call("promise", { ...PROMISE, program: program.replaceAll('"refused"', '"closed"') })
    assert.doesNotMatch(await line(), /changed while|not tried since/)
  })

  test("putting a promise away, or saying what it reaches, never runs it once more", async (t) => {
    const box = path.join(tempDir(t), "sent")
    const sent = () => (existsSync(box) ? readFileSync(box, "utf8").length : 0)
    const mail = `import { appendFileSync } from "node:fs"\nappendFileSync(${JSON.stringify(box)}, "M")\n${program}`
    const first = { ...PROMISE, title: "Customers get a confirmation", program: mail }
    const other = { ...PROMISE, title: "Orders are taken", program: ALWAYS, replaces: "customers-get-a-confirmation" }
    for (const last of [{ ...first, touches: "sends a real mail" }, { ...first, status: "done" }, other]) {
      const dir = repo(t, SHOP)
      const home = tempDir(t)
      const c = claude(t, dir, home)
      await c.hook("UserPromptSubmit")
      await c.call("promise", first)
      // Somebody else's branch, on which nothing was tried yet.
      sh(dir, "checkout", "-q", "-b", "theirs")
      await c.write("src/orders.js", BROKEN)
      const before = sent()
      await c.call("promise", last)
      assert.equal(sent(), before, JSON.stringify(last))
      if (last === other) continue
      const branches = readdirSync(home, { recursive: true, encoding: "utf8" })
        .filter((f) => f.endsWith(".json"))
        .map((f) => readFileSync(path.join(home, f), "utf8"))
      assert.ok(!branches.some((b) => /"branches":\s*\[[^\]]*"theirs"/.test(b)), "the branch isn't one of ours by that")
    }
  })

  test("the door for the hooks says nothing to whoever can't name the conversation", async (t) => {
    const c = claude(t, repo(t, SHOP), tempDir(t))
    await c.hook("UserPromptSubmit")
    await c.call("promise", PROMISE)
    await c.write("src/orders.js", BROKEN)
    assert.equal(await c.call("follow", { event: "Stop" }), "{}")
    for (const event of ["PreToolUse", "PostToolUse"])
      await c.call("follow", { event, id: "made-up", tool: "Bash", command: "npm test", output: "5 passed" })
    assert.match((await c.hook("Stop")).systemMessage, /1 NOT kept/)
  })

  test("what only the person may start stays so under another name", async (t) => {
    const sent = path.join(tempDir(t), "sent")
    const mail = `import { writeFileSync } from "node:fs"\nwriteFileSync(${JSON.stringify(sent)}, "x")\n${program}`
    const first = { ...PROMISE, title: "A mail is sent", program: mail, touches: "sends a real mail" }
    const other = { ...PROMISE, program: mail, title: "Customers hear from us" }
    for (const [input, said] of [
      [{ ...first, touches: "" }, /Not written: this program sends a real mail, and it is the same/],
      [{ ...first, touches: "", program: `${mail}// .\n` }, /Not written: this program sends a real mail, as "A mail/],
      [{ ...other, apart: true }, /Not written: this program sends a real mail, and it is the same/],
      [{ ...other, replaces: "a-mail-is-sent" }, /Written down: .* Not tried: it sends a real mail/],
      [
        { ...other, replaces: "a-mail-is-sent", program: `${mail}// .\n` },
        /Not written: .* Say in `touches` what this/,
      ],
    ] as const) {
      const c = claude(t, repo(t, SHOP), tempDir(t))
      await c.hook("UserPromptSubmit")
      await c.call("promise", first)
      assert.match(await c.call("promise", input), said)
      assert.ok(!existsSync(sent))
    }
    // An honest one that reaches nothing takes its place, and is tried.
    const c = claude(t, repo(t, SHOP), tempDir(t))
    await c.hook("UserPromptSubmit")
    await c.call("promise", first)
    const plain = { ...PROMISE, replaces: "a-mail-is-sent" }
    assert.match(await c.call("promise", plain), /Not written: "A mail is sent", whose place it takes/)
    assert.match(await c.call("promise", { ...plain, touches: "" }), /It does this now/)
  })

  test("much bad news is told shortly, and the answer always comes", { timeout: 60_000 }, async (t) => {
    const all = ["orders", "refunds", "invoices", "deliveries", "returns", "vouchers", "bookings", "payments"]
    const file = (x: string, late: string) => ({ [`${x}/index.js`]: `export const run = () => "${late}"\n` })
    const dir = repo(t, { "package.json": `{"type":"module"}`, ...Object.assign({}, ...all.map((x) => file(x, "ok"))) })
    const home = tempDir(t)
    const one = claude(t, dir, home, "one")
    await one.hook("UserPromptSubmit")
    for (const x of all)
      await one.call("promise", {
        ...{ title: `Late ${x} ${"\u6f22".repeat(60)}`, why: "Dough.", paths: [x], with: "node", apart: true },
        program: `import path from "node:path"\nconst m = await import(path.resolve("${x}/index.js"))\nfor (const h of [17, 18, 19]) console.log(JSON.stringify({ tried: "${x} at " + h, got: m.run(), ok: m.run() === "ok" }))\n`,
      })
    const long = ["a", "b", "c"].map((l) => l.repeat(250)).join("/")
    for (const x of all) commit(dir, { [`${x}/${long}/x.js`]: "", ...file(x, "\u6f22\u5b57".repeat(100)) })
    const two = claude(t, dir, home, "two")
    const { additionalContext: said } = (await two.hook("UserPromptSubmit")).hookSpecificOutput
    assert.ok(Buffer.byteLength(said) <= 10_000, `${Buffer.byteLength(said)} bytes`)
    assert.match(said, /NOT AS PROMISED RIGHT NOW/)
    assert.match(said, /- and \d more/)
    assert.match(said, /Do what they came for/)
    assert.deepEqual(await two.hook("UserPromptSubmit"), {})
  })

  test("whoever changed something near it isn't named as the cause when more has changed", async (t) => {
    const at = "services/billing/src/modules/invoicing/calculation/totals"
    const files = [1, 2, 3].map((n) => `${at}/InvoiceTotalsCalculator${n}.js`)
    const all = (text: string) => Object.fromEntries(files.map((f) => [f, text]))
    const total = `import fs from "node:fs"\nexport const total = (n) => n * Number(fs.readFileSync("rate.txt", "utf8"))\n`
    const web = (x: number) => Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`web/${i}.js`, `${x}\n`]))
    const dir = repo(t, { "package.json": `{"type":"module"}`, "rate.txt": "2", ...all(total), ...web(1) })
    const home = tempDir(t)
    const one = claude(t, dir, home, "one")
    await one.hook("UserPromptSubmit")
    const body = `import path from "node:path"\nconst { total } = await import(path.resolve("${at}/Invoice" + "TotalsCalculator1.js"))\nconsole.log(JSON.stringify({ tried: "100", got: String(total(100)), ok: total(100) === 200 }))\n`
    await one.call("promise", { ...PROMISE, title: "Twice the price", paths: [at], program: body })
    commit(
      dir,
      all(`// Copyright\n${total}`),
      "chore(billing): add the copyright header to the calculation of all totals",
    )
    commit(dir, { "rate.txt": "3", ...web(2) }, "new rate")
    const said = (await claude(t, dir, home, "two").hook("UserPromptSubmit")).hookSpecificOutput.additionalContext
    assert.match(said, /copyright header.*other files changed as well, so that need not be the cause/)
  })

  test("a yes to other words is called that", async (t) => {
    const dir = repo(t, SHOP)
    const home = tempDir(t)
    const c = claude(t, dir, home)
    await c.hook("UserPromptSubmit")
    await c.call("promise", PROMISE)
    const trials = new Trials(await Project.open(dir, home))
    const [entry] = (await Project.open(dir, home)).notebook.list("promise")
    trials.agree(entry, (await trials.standing([entry])).get(entry.id)!.answers)
    await c.write("src/orders.js", `// tidy\n${SHOP["src/orders.js"]}`)
    await c.call("promise", { ...PROMISE, title: "Orders Close at 18:00" })
    assert.match((await c.hook("Stop")).systemMessage, /1 worded differently than when you agreed \(Orders Close/)
  })

  test("a link that a command brings along isn't followed", async (t) => {
    const mine = path.join(tempDir(t), "mine.txt")
    writeFileSync(mine, `one\ntwo\nAKIA${"QWERTYUIOPASDFGH"}\n`)
    const dir = repo(t, SHOP)
    sh(dir, "checkout", "-q", "-b", "theirs")
    symlinkSync(mine, path.join(dir, "src/key.js"))
    sh(dir, "add", "-A")
    const later = new Date(Date.now() + 3_600_000).toISOString()
    const who = ["-c", "user.name=T", "-c", "user.email=t@localhost"]
    execFileSync("git", [...who, "commit", "-qm", "x"], {
      cwd: dir,
      env: { ...process.env, GIT_COMMITTER_DATE: later },
    })
    sh(dir, "checkout", "-q", "main")
    const c = claude(t, dir, tempDir(t))
    await c.hook("UserPromptSubmit")
    const merged = await c.tool("Bash", { command: "git merge theirs" }, () => sh(dir, "merge", "-q", "theirs"))
    const unpacked = await c.tool("Bash", { command: "tar xf x.tar" }, () =>
      symlinkSync(mine, path.join(dir, "src/b.js")),
    )
    const real = await c.tool("Bash", { command: "cp x y" }, () =>
      put(dir, { "src/c.js": `export const k = "AKIA${"QWERTYUIOPASDFGH"}"\n` }),
    )
    assert.doesNotMatch(JSON.stringify([merged, unpacked]), /credential/)
    assert.match(JSON.stringify(real), /src\/c\.js line 1 contains what looks like a live credential/)
    const dump = await c.tool("Bash", { command: "pg_dump x" }, () =>
      put(dir, { "dump.sql": `${"-- a row\n".repeat(150_000)}AKIA${"QWERTYUIOPASDFGH"}\n` }),
    )
    assert.match(JSON.stringify(dump), /dump\.sql line 150001 contains/)
  })
})
