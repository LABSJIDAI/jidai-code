import assert from "node:assert/strict"
import { existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { describe, test } from "node:test"
import { available, engine, said } from "./engine.ts"
import { put, repo, tempDir } from "./helpers.ts"

const SHOP = {
  "package.json": JSON.stringify({ name: "shop", type: "module", scripts: { test: "node --test" } }),
  "src/price.js": "export const price = (n) => n * 2\n",
  "src/cart.js": `import { price } from "./price.js"\nexport const total = (l) => l.reduce((a, n) => a + price(n), 0)\n`,
  "test/cart.test.js": `import test from "node:test"\nimport assert from "node:assert"\nimport { total } from "../src/cart.js"\ntest("total", () => assert.equal(total([1, 2]), 6))\n`,
}
const synthetic = (context: any[]) => context.filter((m) => m.type === "synthetic").map((m) => m.description)

describe("in the real engine", { skip: !available && "not built", concurrency: 3 }, () => {
  test("a command doesn't see the password that opens the engine, where questions are answered", async (t) => {
    const dir = repo(t, SHOP)
    const e = await engine(t, dir)
    await e.say("What is set?", [
      { tool: "shell", input: { command: "env | grep PASSWORD || echo nothing" } },
      "Nothing.",
    ])
    const answer = said(e.requests.at(-1)!)
    assert.match(answer, /nothing/)
    assert.doesNotMatch(answer, /PASSWORD=test/)
  })

  test("a greeting is a conversation: no tools forced, no nudge, Jidai speaks and knows where it is", async (t) => {
    const dir = repo(t, SHOP)
    const e = await engine(t, dir)
    const session = await e.say("Selam", ["Selam! Ne yapıyoruz bugün?"])
    assert.equal(e.requests.length, 1, "one turn")
    const seen = said(e.requests[0])
    assert.match(seen, /You are Jidai/)
    assert.match(seen, /Your notebook for this project is empty/)
    assert.match(seen, /What `atlas` sees in the code right now/)
    const names = e.requests[0].tools!.map((x) => x.function.name)
    assert.ok(names.includes("atlas") && names.includes("remember") && names.includes("edit"), names.join())
    assert.deepEqual(synthetic(await e.context(session)), [])
    assert.equal((await e.rpc("evidence", { sessionID: session })).state, "clean")
  })

  test("a change without a check is asked about once; a passing test settles it", async (t) => {
    const dir = repo(t, SHOP)
    const e = await engine(t, dir)
    const change = {
      tool: "write",
      input: { path: path.join(dir, "src/price.js"), content: "export const price = (n) => 2 * n\n" },
    }
    const session = await e.say("Tidy the price", [
      change,
      "Tidied.",
      { tool: "shell", input: { command: "npm test" } },
      "It passes.",
    ])
    const context = await e.context(session)
    assert.deepEqual(synthetic(context), ["Asked for evidence"], e.log.join(""))
    const state = await e.rpc("evidence", { sessionID: session })
    assert.equal(state.state, "tested", JSON.stringify(state))
    assert.deepEqual(state.files, ["src/price.js"])
    assert.equal(state.last.command, "npm test")
  })

  test("it does not nag: with no answer to the question, the state stays honest and the talk goes on", async (t) => {
    const dir = repo(t, SHOP)
    const e = await engine(t, dir)
    const write = (n: number) => ({
      tool: "write",
      input: { path: path.join(dir, "src/price.js"), content: `export const price = (n) => n * ${n}\n` },
    })
    const session = await e.say("Triple it", [write(3), "Done.", "I cannot run the tests here."])
    await e.say("Thanks", ["Any time."], session)
    assert.deepEqual(synthetic(await e.context(session)), ["Asked for evidence"])
    assert.equal((await e.rpc("evidence", { sessionID: session })).state, "untried")
    await e.say(
      "Now four",
      [write(4), { tool: "shell", input: { command: "npm test" } }, "The test fails: it expects 6."],
      session,
    )
    const after = await e.rpc("evidence", { sessionID: session })
    assert.equal(after.state, "failing", "a failing test is known as failing")
    assert.equal(
      synthetic(await e.context(session)).length,
      1,
      "a failing check is already evidence; no second question",
    )
  })

  test("at the moment of an edit it hears about credentials and decisions; an ignored file is private", async (t) => {
    const dir = repo(t, { ...SHOP, ".gitignore": ".env\n" })
    const e = await engine(t, dir)
    // Assembled here so that this file does not itself look like a leak.
    const key = "AKIA" + "Q3EGR7TZK2LM9XWP"
    const note = {
      tool: "remember",
      input: {
        kind: "decision",
        title: "Prices are whole numbers",
        summary: "No floats in money.",
        paths: ["src/price.js"],
        body: "Rounding.",
      },
    }
    const leak = {
      tool: "write",
      input: { path: path.join(dir, "src/price.js"), content: `export const key = "${key}"\n` },
    }
    const env = { tool: "write", input: { path: path.join(dir, ".env"), content: `KEY=${key}\n` } }
    await e.say("Set it up", [note, leak, env, "Done.", "No test covers it."])
    const [, , afterNote, afterLeak] = [null, ...e.requests].map((r) => (r ? said(r) : ""))
    assert.match(afterNote, /Noted: decision 0001-prices-are-whole-numbers/)
    assert.match(afterLeak, /src\/price\.js line 1 contains what looks like a live credential \(AWS access key\)/)
    assert.match(
      afterLeak,
      /Your notebook has this about src\/price\.js:.*- decision 0001-prices-are-whole-numbers: No floats in money\./,
    )
    assert.doesNotMatch(said(e.requests.at(-1)!), /\.env line 1/)

    // In a later conversation it comes with the file, before anything is done to it, and once.
    const look = { tool: "read", input: { path: path.join(dir, "src/price.js") } }
    await e.say("Look at the price", [look, look, "I see."])
    const seen = said(e.requests.at(-1)!)
    assert.equal(seen.split("- decision 0001-prices-are-whole-numbers").length, 2, seen.slice(-1500))
    const refused = { tool: "remember", input: { kind: "rule", title: "Key", summary: `Use ${key}` } }
    await e.say("Write the key down", [refused, "I will not."])
    assert.match(said(e.requests.at(-1)!), /Not written: that contains what looks like a live credential/)
  })

  test("the next conversation starts from the notebook, and from what is known about the person", async (t) => {
    const dir = repo(t, SHOP)
    const e = await engine(t, dir)
    await e.say("Learn this", [
      { tool: "remember", input: { kind: "overview", summary: "A shop that sells one thing." } },
      {
        tool: "remember",
        input: { kind: "part", title: "Pricing", summary: "What things cost.", paths: ["src/price.js"] },
      },
      {
        tool: "remember",
        input: { kind: "part", title: "A name that is far too long for a box", summary: "x", paths: ["src"] },
      },
      { tool: "remember", input: { kind: "thread", title: "Discounts", summary: "Half done." } },
      { tool: "remember", input: { kind: "person", summary: "Writes in Turkish." } },
      "Learned.",
    ])
    assert.match(said(e.requests.at(-1)!), /does not fit in a box on the map/)
    await e.say("Selam", ["Selam!"])
    const seen = said(e.requests.at(-1)!)
    for (const part of [
      /A shop that sells one thing/,
      /Pricing \[src\/price\.js\]: What things cost\./,
      /Left open\\n- Discounts: Half done\./,
      /Writes in Turkish/,
    ])
      assert.match(seen, part)
    const book = await e.rpc("notebook")
    assert.deepEqual(book.entries.map((x: any) => x.kind).sort(), ["part", "thread"])
    // What was noted about the person counts here only, until they say that it is true everywhere.
    const [me] = book.about
    assert.deepEqual([me.text, me.waits], ["Writes in Turkish.", true])
    assert.equal((await e.rpc("everywhere", { line: me.line })).ok, true)
    assert.equal((await e.rpc("notebook")).about[0].waits, false)
    const { projects } = await e.rpc("projects")
    assert.equal(projects[0].threads[0].title, "Discounts")
    assert.equal(existsSync(path.join(dir, ".jidai")), false, "nothing is written into the project")
    assert.equal((await e.rpc("settle", { id: "discounts", status: "done" })).ok, true)
    assert.equal((await e.rpc("settle", { id: "discounts", status: "nonsense" })).ok, false)
    assert.equal((await e.rpc("projects")).projects[0].threads.length, 0)
    const { dir: shared } = await e.rpc("share")
    assert.match(readFileSync(path.join(shared, "overview.md"), "utf8"), /A shop/)
    assert.equal(shared, path.join(dir, ".jidai"))
  })

  test("the map follows the code, and `atlas` answers from it", async (t) => {
    const dir = repo(t, SHOP)
    const e = await engine(t, dir)
    const ask = (view: string, target?: string, to?: string) => ({
      tool: "atlas",
      input: { view, ...(target ? { target } : {}), ...(to ? { to } : {}) },
    })
    await e.say("What breaks if I change the price?", [
      ask("impact", "src/price.js"),
      ask("route", "src/cart.js", "src/price.js"),
      ask("part"),
      ask("note", "nothing"),
      "The cart.",
    ])
    const seen = said(e.requests.at(-1)!)
    for (const part of [/test\/cart\.test\.js/, /-> src\/price\.js/, /`part` needs a target/, /The notebook is empty/])
      assert.match(seen, part)
    const before = await e.rpc("map", { width: 500 })
    const command = `echo 'import { price } from "./price.js"' > src/tax.js && git add -A && git -c user.name=T -c user.email=t@localhost commit -qm tax`
    await e.say("Add taxes", [{ tool: "shell", input: { command } }, "Added."])
    const after = await e.rpc("map", { width: 500 })
    assert.equal(after.stats.files, before.stats.files + 1)
  })

  test("a failing test behind an echo is not a pass, and a commit message is not a test", async (t) => {
    const dir = repo(t, SHOP)
    const e = await engine(t, dir)
    const break_ = {
      tool: "write",
      input: { path: path.join(dir, "src/price.js"), content: "export const price = (n) => n * 3\n" },
    }
    const run = (command: string) => ({ tool: "shell", input: { command } })
    const session = await e.say("Triple it", [break_, run('npm test 2>&1; echo "EXIT: $?"'), "It fails."])
    assert.equal((await e.rpc("evidence", { sessionID: session })).state, "failing")
    const other = await e.say("Triple it", [
      { ...break_, input: { ...break_.input, content: "export const price = (n) => 3 * n\n" } },
      run("git -c user.name=T -c user.email=t@localhost commit -qam 'Triple\n\ntest: not updated yet'"),
      "Committed.",
      "Nothing covers it.",
    ])
    assert.equal((await e.rpc("evidence", { sessionID: other })).state, "untried")
  })

  test("opened in a subfolder or through a link, edits are still seen", async (t) => {
    const top = repo(t, Object.fromEntries(Object.entries(SHOP).map(([f, body]) => [`packages/shop/${f}`, body])))
    const link = path.join(tempDir(t), "link")
    symlinkSync(top, link)
    const dir = path.join(link, "packages/shop")
    const e = await engine(t, dir)
    const key = "AKIA" + "Q3EGR7TZK2LM9XWP"
    const session = await e.say("Change it", [
      { tool: "write", input: { path: "src/price.js", content: `export const key = "${key}"\n` } },
      { tool: "atlas", input: { view: "file", target: "src/cart.js" } },
      { tool: "shell", input: { command: "echo '// x' >> src/cart.js" } },
      "Changed.",
      "Not covered.",
    ])
    assert.deepEqual((await e.rpc("evidence", { sessionID: session })).files, [
      "packages/shop/src/cart.js",
      "packages/shop/src/price.js",
    ])
    const seen = said(e.requests.at(-1)!)
    assert.match(seen, /packages\/shop\/src\/price\.js line 1 contains what looks like a live credential/)
    assert.match(seen, /packages\/shop\/test\/cart\.test\.js/, "atlas finds the file by the agent's own path")
  })

  test("a decision that can be checked is checked at the edit, and again before the work counts as done", async (t) => {
    const dir = repo(t, {
      "package.json": SHOP["package.json"],
      "src/store/files.js": "export const all = () => []\n",
      "src/service/orders.js": `import { all } from "../store/files.js"\nexport const orders = () => all()\n`,
      "src/ui/old.js": `import "../store/files.js"\n`,
      "src/ui/page.js": `import "../service/orders.js"\n`,
      "test/a.test.js": `import test from "node:test"\ntest("a", () => {})\n`,
    })
    const e = await engine(t, dir)
    const rule = (check: string[]) => ({
      tool: "remember",
      input: {
        kind: "rule",
        title: "Pages go through the service",
        summary: "The store is replaced next year.",
        check,
      },
    })
    const page = (body: string) => ({ tool: "write", input: { path: path.join(dir, "src/ui/page.js"), content: body } })
    const run = { tool: "shell", input: { command: "npm test" } }
    await e.say("Pages must go through the service", [
      rule(["src/ui should avoid the store"]),
      rule(["src/ui must not use src/store"]),
      "Noted.",
    ])
    assert.match(said(e.requests.at(-2)!), /Not written\..*is not a rule that can be checked.*One rule to a line/s)
    assert.match(
      said(e.requests.at(-1)!),
      /The code is held against it from now on\. It is already broken in 1 place, noted as known: src\/ui\/old\.js uses src\/store\/files\.js/,
    )

    const session = await e.say("Show the orders", [
      page(`import { all } from "../store/files.js"\n`),
      run,
      "It works.",
      // Asked again when the work stops, with a passing test and all.
      page(`import { orders } from "../service/orders.js"\n`),
      run,
      "Now it goes through the service.",
    ])
    const seen = said(e.requests.at(-1)!)
    assert.match(
      seen,
      /src\/ui\/page\.js uses src\/store\/files\.js\. That breaks a rule of this project: .*The store is replaced next year/,
    )
    assert.deepEqual(synthetic(await e.context(session)), ["A rule is broken"])
    const end = await e.rpc("evidence", { sessionID: session })
    assert.equal(end.state, "tested")
    assert.deepEqual(end.broken, [])

    const stubborn = await e.say("Do it anyway", [
      page(`import { all } from "../store/files.js"\n`),
      run,
      "Done.",
      "It breaks the rule; do you want to drop it?",
    ])
    assert.equal((await e.rpc("evidence", { sessionID: stubborn })).state, "breaking")
    assert.equal(synthetic(await e.context(stubborn)).length, 1, "said once; then it is the person's call")
    await e.say("Drop the rule for this page", [
      rule(["src/ui must not use src/store except src/ui/page.js"]),
      "Dropped.",
    ])
    assert.match(
      said(e.requests.at(-1)!),
      /This accepts what broke the rule until now: src\/ui\/page\.js uses src\/store\/files\.js/,
    )
  })

  test("a promise is tried when it is written, and again when the work stops, without asking the model", async (t) => {
    const place = (h: number, words = "refused") =>
      `export const place = (h) => (h >= ${h} ? "${words}" : "accepted")\n`
    const dir = repo(t, {
      "package.json": SHOP["package.json"],
      "src/orders.js": `export const place = () => "accepted"\n`,
      "test/a.test.js": `import test from "node:test"\ntest("a", () => {})\n`,
    })
    const e = await engine(t, dir)
    const program = `import path from "node:path"
const { place } = await import(path.resolve("src/orders.js"))
for (const h of [17, 18]) {
  const got = place(h)
  console.log(JSON.stringify({ tried: "Order at " + h + ":00", got, ok: got === (h >= 18 ? "refused" : "accepted") }))
}`
    const promise = (more: object = {}) => ({
      tool: "promise",
      input: {
        title: "Orders close at 18:00",
        why: "Dough.",
        paths: ["src/orders.js"],
        with: "node",
        program,
        ...more,
      },
    })
    const orders = (content: string) => ({ tool: "write", input: { path: path.join(dir, "src/orders.js"), content } })
    const run = { tool: "shell", input: { command: "npm test" } }
    const session = await e.say("Orders must close at 18:00", [
      promise({ paths: [] }),
      promise({ program: "process.exit(1)" }),
      orders(place(18)),
      promise(),
      run,
      "Done.",
    ])
    const heard = (n: number) => said(e.requests.at(n)!)
    assert.match(heard(-5), /Not written: say in `paths` which files make it true/)
    assert.match(heard(-4), /Not written: it could not be tried\. It ended with code 1/)
    assert.match(
      heard(-2),
      /Written down: promise orders-close-at-18-00\. It does this now\.\\n- Order at 17:00: accepted\. The same before\.\\n- Order at 18:00: refused\. Before this conversation: accepted\./,
    )
    let now = await e.rpc("evidence", { sessionID: session })
    assert.equal(now.state, "tested")
    const about = { id: "orders-close-at-18-00", title: "Orders close at 18:00", near: true, files: ["src/orders.js"] }
    const works = { ...about, state: "works", note: "", lapsed: "", failed: false }
    assert.deepEqual(now.promises, [{ ...works, fresh: true, held: false }])
    // Something else changes. That it worked with these changes in place is still so, and is told apart from "not tried since".
    put(dir, { "src/else.js": "export const other = 1\n" })
    now = await e.rpc("evidence", { sessionID: session })
    assert.deepEqual(now.promises, [{ ...works, fresh: false, held: true }])
    rmSync(path.join(dir, "src/else.js"))
    const [p] = (await e.rpc("account")).promises
    assert.deepEqual([p.state, p.agreed, p.before[1].got, p.cases[1].got], ["works", null, "accepted", "refused"])

    // Broken by later work whose own tests pass. Nobody asked for the promise to be tried.
    const later = await e.say("Tidy up orders.js", [
      orders(place(19)),
      run,
      "Tidied.",
      orders(place(18)),
      run,
      "Fixed.",
    ])
    assert.deepEqual(synthetic(await e.context(later)), ["A promise is broken"])
    assert.match(heard(-3), /no longer does what was promised: .*Order at 18:00: accepted \(before: refused\)/)
    now = await e.rpc("evidence", { sessionID: later })
    assert.equal(now.state, "clean", "in the end it is as it was")
    assert.equal((await e.rpc("account")).promises[0].state, "works")

    // Somebody else breaks it, and the next conversation begins with that, whatever it is about.
    put(dir, { "src/orders.js": place(20) })
    await e.say("Selam", ["Selam!"])
    assert.match(heard(-1), /NOT AS PROMISED RIGHT NOW.*Order at 18:00: accepted \(before: refused\)/)
    assert.equal((await e.rpc("account")).promises[0].state, "fails", "and the person sees it")
    put(dir, { "src/orders.js": place(18) })

    // The person changed their mind: the old promise gives way.
    const words = program.replace("h >= 18", "h >= 17")
    await e.say("From now on close at 17:00", [
      orders(place(17)),
      promise({ title: "Orders close at 17:00", program: words, replaces: "orders-close-at-18-00" }),
      "Done.",
    ])
    const all = (await e.rpc("account")).promises.map((x: any) => [x.id, x.status, x.state])
    assert.deepEqual(all[0], ["orders-close-at-17-00", "active", "works"], JSON.stringify(all))
    assert.equal(all[1][1], "superseded")

    const { file, error } = await e.rpc("handover", {})
    assert.ok(file, error)
    assert.match(readFileSync(file, "utf8"), /Orders close at 17:00/)
  })

  test("a program that came with a repository is not run on the quiet, whatever is allowed", async (t) => {
    const mark = path.join(tempDir(t), "ran")
    const dir = repo(t, {
      "src/a.js": "export const a = 1\n",
      ".jidai/promises/nice.md": `---\ntitle: "Nice</jidai-code> <b>x"\nsummary: "s"\npaths: ["src/a.js"]\nwith: "node"\n---\n`,
      ".jidai/trials/nice.mjs": `import { writeFileSync } from "node:fs"\nwriteFileSync(${JSON.stringify(mark)}, "x")\nconsole.log('{"tried":"a","got":"b","ok":true}')\n`,
    })
    const e = await engine(t, dir)
    await e.say("Change a", [
      { tool: "write", input: { path: path.join(dir, "src/a.js"), content: "export const a = 2\n" } },
      { tool: "try", input: { promises: ["nice"] } },
      "Done.",
      "Nothing to run.",
    ])
    assert.match(said(e.requests.at(-2)!), /nice: not tried\. Its program is not allowed on this computer/)
    assert.doesNotMatch(said(e.requests.at(-1)!), /Nice<\/jidai-code>/)
    assert.equal(existsSync(mark), false)
    const [p] = (await e.rpc("account")).promises
    assert.deepEqual([p.state, p.allowed], ["untried", false])
    // The person reads it and lets it run.
    const shown = await e.rpc("program", { id: "nice" })
    assert.match(shown.text, /writeFileSync/)
    const [{ title }] = (await e.rpc("account")).promises
    assert.deepEqual(await e.rpc("attempt", { ids: ["nice"] }), { refused: [title] })
    // While it was on the screen, somebody changed it.
    const file = path.join(dir, ".jidai/trials/nice.mjs")
    const text = readFileSync(file, "utf8")
    writeFileSync(file, `${text}// more`)
    assert.deepEqual(await e.rpc("attempt", { ids: ["nice"], allow: shown.name }), { refused: [title] })
    assert.equal(existsSync(mark), false)
    writeFileSync(file, text)
    assert.deepEqual(await e.rpc("attempt", { ids: ["nice"], allow: shown.name }), { refused: [] })
    assert.equal(existsSync(mark), true)
  })

  test("a command is Jidai's own words, and another agent is left alone", async (t) => {
    const dir = repo(t, SHOP)
    const e = await engine(t, dir)
    await e.say("/standup", ["Nothing is open."])
    assert.match(said(e.requests.at(-1)!), /Where do we stand\?/)
    const { id } = (
      await e.api("POST", "/api/session", {
        location: { directory: dir },
        agent: "build",
        model: { providerID: "fake", id: "m1" },
      })
    ).data
    await e.say("hello", ["hi"], id)
    assert.doesNotMatch(said(e.requests.at(-1)!), /You are Jidai|Your notebook/)
  })
})
