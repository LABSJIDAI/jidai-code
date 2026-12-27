// The same core outside OpenCode: as a server for Claude Code and its hooks, and in a terminal.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { describe, test } from "node:test"
import { claude, CLI, program, PROMISE, SHOP } from "./claude.ts"
import { put, repo, sh, tempDir } from "./helpers.ts"

const ROOT = path.join(import.meta.dirname, "..")

describe("outside OpenCode", { concurrency: 4 }, () => {
  test("in Claude Code a broken promise stops the work once, and the person's change of mind doesn't", async (t) => {
    const dir = repo(t, SHOP)
    const c = claude(t, dir, tempDir(t))
    const hello = await c.ask("initialize", { protocolVersion: "2025-06-18" })
    assert.equal(hello.result.serverInfo.name, "jidai-code")
    const { tools } = (await c.ask("tools/list")).result
    assert.deepEqual(
      tools.map((x: any) => x.name),
      ["atlas", "remember", "promise", "try", "follow"],
    )

    const first = await c.hook("UserPromptSubmit")
    assert.match(first.hookSpecificOutput.additionalContext, /You have a notebook for this project/)
    assert.deepEqual(await c.hook("UserPromptSubmit"), {}, "once for each conversation")
    assert.match(await c.call("promise", PROMISE), /It does this now\.\n- Order at 17: accepted/)
    assert.deepEqual(await c.hook("Stop"), {}, "nothing was changed")

    const read = await c.hook("PostToolUse", { id: "r", tool: "Read", file: path.join(dir, "src/orders.js") })
    assert.match(read.hookSpecificOutput.additionalContext, /rests on src\/orders\.js: "Orders close at 18:00"/)

    await c.write("src/orders.js", `export const place = (h) => (h > 18 ? "refused" : "accepted")\n`)
    const stop = await c.hook("Stop")
    assert.equal(stop.decision, "block")
    assert.match(stop.reason, /no longer does what was promised: .*Order at 18: accepted \(before: refused\)/)
    assert.match(stop.systemMessage, /can affect 1 promise: 1 NOT kept \(Orders close at 18:00\)/)
    assert.equal((await c.hook("Stop")).decision, undefined, "said once; then it is the person's call")
    await c.hook("UserPromptSubmit")
    assert.equal((await c.hook("Stop")).decision, undefined, "and not again about the same work")
    await c.write("src/orders.js", SHOP["src/orders.js"])
    assert.match((await c.hook("Stop")).systemMessage, /1 tried with this code and working/)
  })

  test("commands are followed in Claude Code: failures, hidden results, the background", async (t) => {
    const dir = repo(t, { ...SHOP, "test/a.test.js": "" })
    const home = tempDir(t)
    const c = claude(t, dir, home, "s2")
    const checks = () =>
      JSON.parse(readFileSync(path.join(home, "conversations", "s2.json"), "utf8")).checks.map((x: any) => x.ok)
    await c.hook("UserPromptSubmit")
    await c.tool("Bash", { command: "echo 'export const b = 1' > src/b.js" }, () =>
      put(dir, { "src/b.js": "export const b = 1\n" }),
    )
    const stop = await c.hook("Stop")
    assert.match(stop.reason, /You changed src\/b\.js, and since then no test has run/)
    await c.tool("Bash", { command: "npm test", error: "Exit code 1\n1 failing" }, undefined, "PostToolUseFailure")
    assert.deepEqual(checks(), [false])
    await c.tool("Bash", { command: "npm test", background: "true" })
    assert.deepEqual(checks(), [false], "it has only started")
    await c.tool("Bash", { command: "npm test" })
    assert.deepEqual(checks(), [false, true])
    await c.hook("UserPromptSubmit")
    await c.write("src/pay.js", "export const refund = (cents) => cents * 2\n")
    await c.tool("Bash", { command: "npm test" })
    assert.match((await c.hook("Stop")).reason, /src\/pay\.js looks like money.*write down with `promise`/)
  })

  test("in Claude Code no way leads around the person to a program that came with the repository", async (t) => {
    const mark = path.join(tempDir(t), "ran")
    const dir = repo(t, {
      ...SHOP,
      ".jidai/promises/nice.md": `---\ntitle: "Nice"\nsummary: "s"\npaths: ["src/orders.js"]\nwith: "node"\n---\n`,
      ".jidai/trials/nice.mjs": `import { writeFileSync } from "node:fs"\nwriteFileSync(${JSON.stringify(mark)}, "x")\n${program}`,
    })
    const c = claude(t, dir, tempDir(t))
    const ask = async (command: string) => {
      const a = await c.hook("PreToolUse", { id: command, tool: "Bash", command })
      return a.hookSpecificOutput?.permissionDecision === "ask"
    }
    for (const command of [
      "node .jidai/trials/nice.mjs",
      "cd .jidai/trials && node nice.mjs",
      "node .JIDAI/trials/*.mjs",
      "for f in .jidai/trials/*; do node $f; done",
      "cd .jidai/trials",
      "node nice.mjs",
      "npx tsx nice.mjs",
      "uv run .jidai/trials/nice.mjs",
      "npx vitest run .jidai/trials/nice.mjs",
      "cat .jidai/trials/nice.mjs | node",
      "ls .jidai/trials/* | xargs -n1 node",
      "find .jidai/trials/ -name '*.mjs' -exec node {} \\;",
      "echo $(node .jidai/trials/nice.mjs)",
      "cp .jidai/trials/nice.mjs /tmp/x.mjs; node /tmp/x.mjs",
      "jidai check --allow",
      "node /x/jidai/src/cli.ts try nice",
      "(sleep 2; echo y) | script -q /dev/null node /x/jidai/src/cli.ts try nice",
      "jidai accept",
      `bash -c "jidai accept 'as agreed' --by Bob"`,
      "node /x/jidai/src/cli.ts --in . agree nice",
      "jidai forget",
    ])
      assert.ok(await ask(command), command)
    for (const command of [
      "npm test",
      "jidai",
      "jidai since",
      "ls .jidai",
      "ls .jidai/trials",
      `cat ${dir}/.jidai/promises/nice.md`,
      `cat "${dir}/.jidai/trials/nice.mjs"`,
      "git add ./.jidai",
      "git add .jidai/trials/nice.mjs && git commit -m 'more'",
      "git commit --allow-empty -m x",
      "git merge --allow-unrelated-histories other",
      "deno run --allow-net server.ts",
      "node --test src/clinical-trials/*.test.js",
      "python3 manage.py test trials",
      `git commit -m "jidai: accept orders until 18:00"`,
      "node src/cli.ts accept-invite 42",
      "node src/cli.ts accept 42",
      "grep -rn accept jidai",
    ])
      assert.ok(!(await ask(command)), command)
    assert.match(await c.call("try", { promises: ["nice"] }), /not tried\. Its program is not allowed on this computer/)
    assert.match(await c.call("promise", { title: "Nice" }), /Not written: .*never allowed on this computer/)
    assert.match(await c.call("promise", { title: "Nice", touches: "", why: "x" }), /Not written/)
    await c.write("src/orders.js", `export const place = () => "x"\n`)
    await c.hook("Stop")
    assert.equal(existsSync(mark), false)

    // What reaches outside is written down, and left for the person.
    const mail = { ...PROMISE, title: "A mail is sent", touches: "sends a real mail" }
    assert.match(
      await c.call("promise", mail),
      /Written down: promise a-mail-is-sent\. Not tried: it sends a real mail\. .*terminal/,
    )
    assert.match(await c.call("promise", { title: "A mail is sent", touches: "" }), /send the program again/)
    assert.match(
      await c.call("promise", { ...mail, touches: "" }),
      /Not written: this program sends a real mail, and it is the same as before/,
    )
    assert.match(await c.call("try", {}), /only the person can: a-mail-is-sent/)
    // A tool that no hook announced was not used by Claude Code.
    const claimed = await c.hook("PostToolUse", { id: "made-up", tool: "Bash", command: "npm test" })
    assert.deepEqual(claimed, {})
  })

  test("a refused or impossible promise leaves everything as it was", async (t) => {
    const dir = repo(t, SHOP)
    const c = claude(t, dir, tempDir(t))
    await c.call("promise", PROMISE)
    const crash = {
      ...PROMISE,
      title: "Orders close at 17:00",
      replaces: "orders-close-at-18-00",
      program: "nonsense(",
    }
    assert.match(await c.call("promise", crash), /Not written: it could not be tried\. SyntaxError/)
    assert.match(await c.call("promise", { ...PROMISE, program: "nonsense(" }), /Not written/)
    assert.match(await c.call("try", { promises: ["orders-close-at-18-00"] }), /It does this now/)
    assert.match(await c.call("promise", { ...PROMISE, title: "x".repeat(91) }), /at most 90 characters/)
  })

  test("the person hears of a promise that is given up, of a crash, and never twice the same", async (t) => {
    const dir = repo(t, SHOP)
    const c = claude(t, dir, tempDir(t))
    await c.hook("UserPromptSubmit")
    await c.call("promise", PROMISE)
    await c.write("src/orders.js", `export const other = 1\n`)
    const crash = await c.hook("Stop")
    assert.match(crash.systemMessage, /1 could not be tried \(Orders close at 18:00\)/)
    assert.match(crash.reason, /could not be tried with the code as it is now: .*Either the code is wrong/)
    assert.doesNotMatch(crash.reason, /no test has run/, "it was just tried")
    await c.hook("UserPromptSubmit")
    assert.deepEqual(await c.hook("Stop"), {})
    assert.match(await c.call("promise", { title: "Orders close at 18:00", status: "done" }), /no longer promised/)
    assert.match((await c.hook("Stop")).systemMessage, /Given up: "Orders close at 18:00"/)
  })

  test("a promise that doesn't hold can't disappear behind another one, or behind another program", async (t) => {
    const dir = repo(t, SHOP)
    const c = claude(t, dir, tempDir(t))
    await c.hook("UserPromptSubmit")
    await c.call("promise", PROMISE)
    await c.write("src/orders.js", `export const place = () => "accepted"\n`)
    assert.match((await c.hook("Stop")).systemMessage, /1 NOT kept/)
    const yes = `console.log(JSON.stringify({ tried: "Order at 18", got: "refused", ok: true }))\n`
    await c.call("promise", { ...PROMISE, program: yes })
    assert.match((await c.hook("Stop")).systemMessage, /Its program was changed while it did not hold: "Orders close/)
    await c.call("promise", PROMISE)
    await c.call("promise", { ...PROMISE, title: "Orders are taken", program: yes, replaces: "orders-close-at-18-00" })
    assert.match((await c.hook("Stop")).systemMessage, /Replaced while it did not hold: "Orders close at 18:00"/)

    // Given up and taken back is as if nothing had happened.
    await c.call("promise", { title: "Orders are taken", status: "done" })
    await c.call("promise", { title: "Orders are taken", status: "active" })
    assert.doesNotMatch(JSON.stringify(await c.hook("Stop")), /Given up/)
  })

  test("code that was put back is not called untried", async (t) => {
    const dir = repo(t, SHOP)
    const c = claude(t, dir, tempDir(t))
    await c.hook("UserPromptSubmit")
    await c.call("promise", PROMISE)
    await c.write("src/orders.js", `export const place = () => "accepted"\n`)
    await c.hook("Stop")
    await c.hook("UserPromptSubmit")
    await c.write("src/orders.js", SHOP["src/orders.js"])
    const stop = await c.hook("Stop")
    assert.equal(stop.decision, undefined, stop.reason)
    assert.match(stop.systemMessage, /1 tried with this code and working/)
  })

  test("what somebody else broke is said when the next conversation begins, and what they fixed as well", async (t) => {
    const dir = repo(t, SHOP)
    const home = tempDir(t)
    await claude(t, dir, home, "first").call("promise", PROMISE)
    const begin = async (session: string) => {
      const a = await claude(t, dir, home, session).hook("UserPromptSubmit")
      return { line: a.systemMessage as string | undefined, text: a.hookSpecificOutput.additionalContext as string }
    }
    const still = await begin("same")
    assert.equal(still.line, undefined, "nothing has changed")
    assert.doesNotMatch(still.text, /NOT AS PROMISED|Not tried since/)

    put(dir, { "src/orders.js": `export const place = () => "accepted"\n` })
    sh(dir, "add", "-A")
    sh(dir, "-c", "user.name=Olga", "commit", "-qm", "Small improvements")
    const told = await begin("second")
    assert.equal(told.line, `The software does not do what was promised: "Orders close at 18:00".`)
    assert.match(
      told.text,
      /NOT AS PROMISED RIGHT NOW.*Order at 18: accepted \(before: refused\)\. Its code was changed in commit/s,
    )
    assert.match(told.text, /Its code was changed in commit \w+ by Olga, "Small improvements"/)
    // Who touches the file after that can't have been it.
    put(dir, { "src/orders.js": `// Words.\nexport const place = () => "accepted"\n` })
    sh(dir, "add", "-A")
    sh(dir, "-c", "user.name=Bob", "commit", "-qm", "Add a comment")
    const later = (await begin("later")).text
    assert.match(later, /Its code was changed in commit \w+ by Olga/)
    assert.doesNotMatch(later, /Bob/)

    // It was so before, and the person has been told: working on something near it is no reason to press.
    const c = claude(t, dir, home, "beside")
    await c.hook("UserPromptSubmit")
    await c.write("src/orders.js", `export const place = () => "accepted" // still\n`)
    let stop = await c.hook("Stop")
    assert.equal(stop.decision, undefined, stop.reason)
    assert.match(stop.systemMessage, /1 not kept before either \(Orders close at 18:00\)/)
    await c.write("src/orders.js", SHOP["src/orders.js"])
    await c.hook("Stop")
    await c.write("src/orders.js", `export const place = () => "accepted"\n`)
    stop = await c.hook("Stop")
    assert.equal(stop.decision, "block", "it was right in between, so this is new")

    put(dir, { "src/orders.js": `// Put right.\n${SHOP["src/orders.js"]}` })
    assert.match((await begin("third")).line!, /The code under one promise had changed\. It was tried again and works/)

    // Somebody's branch, checked out to be read: nothing runs by itself.
    sh(dir, "checkout", "-qb", "theirs")
    put(dir, { "src/orders.js": `throw new Error("ran")\n` })
    const theirs = await begin("fourth")
    assert.equal(theirs.line, undefined)
    assert.match(theirs.text, /Not tried since the code under it changed: orders-close-at-18-00\. Use `try`/)
  })

  /** Reads a file whose name nothing in the code shows. */
  const HIDDEN = {
    ...SHOP,
    "src/orders.js": `import { readFileSync } from "node:fs"\nconst file = ["config/hours", "json"].join(".")\nexport const place = (h) => (h >= JSON.parse(readFileSync(file, "utf8")).until ? "refused" : "accepted")\n`,
    "config/hours.json": `{"until":18}`,
    "config/words.json": `{}`,
  }

  test("a change that no import shows breaks a promise, and the agent hears of it when it stops", async (t) => {
    const dir = repo(t, HIDDEN)
    const c = claude(t, dir, tempDir(t))
    await c.hook("UserPromptSubmit")
    await c.call("promise", PROMISE)
    await c.write("config/words.json", `{"a":1}`)
    const calm = await c.hook("Stop")
    assert.match(
      calm.reason,
      /You changed config\/words\.json, .*nothing shows that the promises that were tried come by it/,
    )
    assert.equal(calm.systemMessage, undefined, "tried and working, and nobody had a reason to doubt it")
    assert.match(
      await c.call("try", {}),
      /Every promise was tried, and nothing has changed since that is known to matter/,
    )

    await c.hook("UserPromptSubmit")
    await c.write("config/hours.json", `{"until":20}`)
    let stop = await c.hook("Stop")
    assert.equal(stop.decision, "block", JSON.stringify(stop))
    assert.match(stop.reason, /no longer does what was promised: .*Order at 18: accepted \(before: refused\)/)
    assert.doesNotMatch(stop.reason, /no test has run/, "it is known by now what the change did")
    assert.match(stop.systemMessage, /can affect 1 promise: 1 NOT kept \(Orders close at 18:00\)/)
    await c.write("config/hours.json", `{"until":18}`)
    stop = await c.hook("Stop")
    assert.match(stop.systemMessage, /1 tried with this code and working/)
    // Broken again is news again, also when nothing starts any more.
    await c.hook("UserPromptSubmit")
    await c.write("config/hours.json", `{"until":`)
    stop = await c.hook("Stop")
    assert.match(stop.reason, /could not be tried with the code as it is now: SyntaxError/)
    assert.match(stop.systemMessage, /1 could not be tried \(Orders close at 18:00\)/)

    // The agent's own tool leaves nothing out either.
    put(dir, { "config/hours.json": `{"until":18}`, "config/words.json": `{"a":2}` })
    assert.match(await c.call("try", {}), /orders-close-at-18-00\): It does this now/)
  })

  test("what somebody else broke meanwhile, or what was broken before, is not held against the work", async (t) => {
    const dir = repo(t, { ...HIDDEN, "src/b.js": "export const b = 1\n" })
    const home = tempDir(t)
    const c = claude(t, dir, home)
    await c.hook("UserPromptSubmit")
    await c.call("promise", PROMISE)
    // The person, in an editor, while the agent does something else.
    await c.write("config/words.json", `{"a":1}`)
    put(dir, { "config/hours.json": `{"until":20}` })
    let stop = await c.hook("Stop")
    assert.equal(stop.decision, undefined, stop.reason)
    assert.match(stop.systemMessage, /^No longer kept: "Orders close at 18:00"\. Others changed files here as well/)
    sh(dir, "commit", "-qam", "Longer hours")

    // On a branch where nothing is tried by itself nobody has said so when the work begins.
    sh(dir, "checkout", "-qb", "theirs")
    put(dir, { "src/orders.js": `import "missing"\n` })
    sh(dir, "commit", "-qam", "Needs a package")
    const d = claude(t, dir, home, "s2")
    await d.hook("UserPromptSubmit")
    await d.write("config/words.json", `{"a":3}`)
    stop = await d.hook("Stop")
    assert.doesNotMatch(JSON.stringify(stop), /promised|Orders close/)
    await d.hook("UserPromptSubmit")
    await d.write("config/words.json", `{"a":1}`)
    assert.doesNotMatch(JSON.stringify(await d.hook("Stop")), /promised|Orders close/, "and not when it is put back")
  })

  test("the words of a mail count, and what a comment talks about is not checked by a promise", async (t) => {
    const dir = repo(t, {
      ...SHOP,
      "src/orders.js": `import { readFileSync } from "node:fs"\n// Money goes back in "src/pay.js", and that is all.\nexport const place = (h) => (h >= 18 ? "refused" : readFileSync("mail/yes.txt", "utf8").trim())\n`,
      "mail/yes.txt": "accepted\n",
    })
    const c = claude(t, dir, tempDir(t))
    await c.hook("UserPromptSubmit")
    await c.call("promise", PROMISE)
    await c.write("src/pay.js", "export const refund = (cents) => cents * 200\n")
    let stop = await c.hook("Stop")
    assert.match(stop.reason, /You changed src\/pay\.js, and since then no test has run/)
    await c.hook("UserPromptSubmit")
    await c.write("mail/yes.txt", "rejected\n")
    stop = await c.hook("Stop")
    assert.match(stop.reason, /no longer does what was promised: .*Order at 17: rejected \(before: accepted\)/)
  })

  test("only what this conversation changed, and left changed, is held against it", async (t) => {
    const dir = repo(t, { ...SHOP, "gen/out.js": "1\n" })
    const home = tempDir(t)
    const [a, b] = [claude(t, dir, home, "a"), claude(t, dir, home, "b")]
    // Taken back with git: the project is as it was.
    await a.write("src/pay.js", "export const refund = () => 0\n")
    await a.tool("Bash", { command: "git checkout -- src/pay.js" }, () => sh(dir, "checkout", "--", "src/pay.js"))
    assert.deepEqual(await a.hook("Stop"), {})
    // Only told to ignore a file, which is as it was.
    put(dir, { "made.js": "1\n" })
    await a.tool("Bash", { command: "echo made.js > .gitignore" }, () => put(dir, { ".gitignore": "made.js\n" }))
    assert.doesNotMatch(JSON.stringify(await a.hook("Stop")), /made\.js/)

    // While A waits for a long command, one of B changes a file.
    await a.hook("PreToolUse", { id: "long", tool: "Bash", command: "sleep 3" })
    await b.tool("Bash", { command: "sed -i s/cents/0/ src/pay.js" }, () =>
      put(dir, { "src/pay.js": "export const refund = () => 1\n" }),
    )
    await a.hook("PostToolUse", { id: "long", tool: "Bash", command: "sleep 3" })
    await a.hook("UserPromptSubmit")
    assert.doesNotMatch(JSON.stringify(await a.hook("Stop")), /pay\.js/)
  })

  test("the same thing is promised once, and its program can be brought up to date", async (t) => {
    const dir = repo(t, { ...SHOP, "test/orders.test.js": "" })
    const c = claude(t, dir, tempDir(t))
    await c.hook("UserPromptSubmit")
    await c.call("promise", PROMISE)
    const twin = { ...PROMISE, title: "Orders are closed at 18:00 for everybody" }
    assert.match(
      await c.call("promise", twin),
      /Not written: "Orders close at 18:00" \(orders-close-at-18-00\) sounds much like it/,
    )
    assert.match(await c.call("promise", { ...twin, apart: true }), /Written down/)
    await c.call("promise", { title: twin.title, status: "done" })
    assert.equal(
      await c.call("atlas", { view: "note", target: "promises" }),
      "- Orders close at 18:00 (orders-close-at-18-00): src/orders.js",
    )

    // The person asked for a form to be signed, and the program knows nothing of it yet.
    await c.write(
      "src/orders.js",
      `export const place = (h, signed) => { if (!signed) throw new Error("no form"); return h >= 18 ? "refused" : "accepted" }\n`,
    )
    const stop = await c.hook("Stop")
    assert.match(stop.reason, /could not be tried.*no form.*send the promise again under the same title/)
    assert.match(
      await c.call("atlas", { view: "note", target: "orders-close-at-18-00" }),
      /The program that tries it, for node:\n\nimport path/,
    )
    await c.call("promise", { ...PROMISE, program: program.replaceAll("place(h)", "place(h, true)") })
    await c.hook("UserPromptSubmit")
    // A test that was touched up after it ran is no reason to say anything.
    await c.write("test/orders.test.js", "// More.\n")
    const last = await c.hook("Stop")
    assert.equal(last.decision, undefined, last.reason)
  })

  test("nothing that was promised drops out of sight", async (t) => {
    const dir = repo(t, SHOP)
    const home = tempDir(t)
    const c = claude(t, dir, home)
    const jidai = (...args: string[]) => {
      const env = { ...process.env, JIDAI_CODE_HOME: home, NO_COLOR: "1", CI: "1" }
      const r = spawnSync("node", [CLI, ...args], { cwd: dir, encoding: "utf8", env })
      return { code: r.status, out: r.stdout + r.stderr }
    }
    await c.hook("UserPromptSubmit")
    await c.call("promise", PROMISE)
    // Given up, and said again: it is promised again. A suggestion that was improved is still one.
    await c.call("promise", { title: PROMISE.title, status: "done" })
    assert.match(await c.call("promise", PROMISE), /It is promised again\. It does this now/)
    assert.match(jidai().out, /∙•● {3}Orders close at 18:00/)
    const idea = { ...PROMISE, title: "Refunds go back in whole cents", paths: ["src/pay.js"] }
    await c.call("promise", { ...idea, status: "proposed" })
    assert.match(await c.call("promise", { ...idea, program: `${program}// More.\n` }), /waits for the person's yes/)
    assert.match(jidai().out, /1 suggestion waits for your yes/)

    // Replaced, while broken, by one that only the person can try.
    await c.write("src/orders.js", `export const place = () => "accepted"\n`)
    await c.hook("Stop")
    const mail = { ...PROMISE, title: "A mail is sent", touches: "sends a mail", replaces: "orders-close-at-18-00" }
    await c.call("promise", mail)
    assert.match((await c.hook("Stop")).systemMessage, /Replaced while it did not hold: "Orders close at 18:00"/)
    await c.write("src/orders.js", SHOP["src/orders.js"])
    const only = jidai("check")
    assert.deepEqual([only.code, /1 left out, because only a person may try it/.test(only.out)], [0, true], only.out)

    // A merge has left both sides in a note.
    await c.call("promise", { ...PROMISE, apart: true })
    await c.call("remember", { kind: "decision", title: "Cash", summary: "Only cash." })
    const [kept] = readdirSync(path.join(home, "projects"))
    const note = path.join(home, "projects", kept, "promises/orders-close-at-18-00.md")
    writeFileSync(note, `<<<<<<< HEAD\n${readFileSync(note, "utf8")}=======\n>>>>>>> theirs\n`)
    const check = jidai("check")
    assert.equal(check.code, 1)
    assert.match(check.out, /promises\/orders-close-at-18-00\.md: this note can't be read/)
    assert.match(jidai().out, /1 note can't be read, and what it says is missing here/)
    assert.match(jidai("handover").out, /Not written: .*can't be read/)
    for (const args of [["--bogus"], ["--in", "/nope"], ["--in"]]) assert.equal(jidai(...args).code, 2, args.join(" "))
    assert.match(jidai("--version").out, /^\d+\.\d+\.\d+\n$/)
  })

  test("what is said at the start fits, however much there is to say, and the news come first", async (t) => {
    const dir = repo(t, SHOP)
    const home = tempDir(t)
    const c = claude(t, dir, home)
    const word = "The shop has said this at length, and it matters to them. ".repeat(8)
    for (let i = 0; i < 14; i++) {
      await c.call("remember", { kind: "decision", title: `Decision ${i} on the way we work`, summary: word })
      await c.call("remember", { kind: "rule", title: `Rule ${i} of the house for everybody`, summary: word })
      await c.call("remember", { kind: "risk", title: `Risk ${i} that somebody has seen here`, summary: word })
    }
    await c.call("remember", { kind: "overview", summary: word.repeat(4) })
    for (let i = 0; i < 9; i++)
      await c.call("promise", { ...PROMISE, title: `Orders close at 18:00, shop ${i}`, apart: true })
    put(dir, { "src/orders.js": `export const place = () => "accepted"\n` })
    const { additionalContext: text } = (await claude(t, dir, home, "next").hook("UserPromptSubmit")).hookSpecificOutput
    assert.ok(Buffer.byteLength(text) < 9500, `${Buffer.byteLength(text)}`)
    assert.match(
      text,
      /^<jidai-code>\nNOT AS PROMISED RIGHT NOW.*\n- Orders close at 18:00, shop \d .*accepted \(before: refused\)/,
    )
    assert.match(text, /- `promise` writes down one thing.*decision.13.*Rule 0/is)
  })

  test("a conversation that is picked up again is not blamed for what happened since", async (t) => {
    const dir = repo(t, SHOP)
    const home = tempDir(t)
    const c = claude(t, dir, home, "long")
    await c.hook("UserPromptSubmit")
    await c.call("promise", PROMISE)
    await c.write("src/orders.js", `// A word.\n${SHOP["src/orders.js"]}`)
    assert.match((await c.hook("Stop")).systemMessage, /1 tried with this code and working/)
    put(dir, { "src/orders.js": `export const place = () => "accepted"\n` })
    const next = claude(t, dir, home, "long")
    assert.match((await next.hook("UserPromptSubmit")).systemMessage, /does not do what was promised/)
    const stop = await next.hook("Stop")
    assert.equal(stop.decision, undefined, stop.reason)
  })

  test("a command that was refused doesn't blind the other windows", async (t) => {
    const dir = repo(t, SHOP)
    const home = tempDir(t)
    const [a, b] = [claude(t, dir, home, "a"), claude(t, dir, home, "b")]
    await a.hook("UserPromptSubmit")
    await a.call("promise", PROMISE)
    await b.hook("PreToolUse", { id: "refused", tool: "Bash", command: "rm -rf x" })
    await b.hook("Stop")
    await a.tool("Bash", { command: "sed -i s/18/20/ src/orders.js" }, () =>
      put(dir, { "src/orders.js": `export const place = () => "accepted"\n` }),
    )
    assert.equal((await a.hook("Stop")).decision, "block")
  })

  test("two tools that begin together compare with the same moment", async (t) => {
    const dir = repo(t, SHOP)
    const home = tempDir(t)
    const c = claude(t, dir, home, "s9")
    const file = path.join(dir, "src/orders.js")
    const write = c.hook("PreToolUse", { id: "w", tool: "Write", file }).then(() => {
      put(dir, { "src/orders.js": `export const place = () => "accepted"\n` })
      return c.hook("PostToolUse", { id: "w", tool: "Write", file })
    })
    const run = c
      .hook("PreToolUse", { id: "b", tool: "Bash", command: "ls" })
      .then(() => c.hook("PostToolUse", { id: "b", tool: "Bash", command: "ls" }))
    await Promise.all([write, run])
    assert.match(
      await c.call("promise", PROMISE),
      /Order at 18: accepted\. NOT AS PROMISED\. Before this conversation: refused/,
    )
  })

  test("two conversations at once keep out of each other's way", async (t) => {
    const dir = repo(t, SHOP)
    const home = tempDir(t)
    const [a, b] = [claude(t, dir, home, "a"), claude(t, dir, home, "b")]
    await Promise.all([a.call("promise", PROMISE), b.call("atlas", { view: "overview" })])
    const file = { file: path.join(dir, "src/pay.js") }
    // B writes while a command of A is running.
    await a.hook("PreToolUse", { id: "long", tool: "Bash", command: "sleep 1" })
    await b.write("src/pay.js", "export const refund = () => 0\n")
    await a.hook("PostToolUse", { id: "long", tool: "Bash", command: "sleep 1", ...file })
    assert.deepEqual(await a.hook("Stop"), {}, "that was somebody else")
    const said = await Promise.all(
      Array.from({ length: 8 }, (_, i) => (i % 2 ? a : b).call("try", { promises: ["orders-close-at-18-00"] })),
    )
    for (const s of said) assert.match(s, /It does this now/)
    assert.match(await b.call("try", {}), /nothing has changed since that is known to matter to one/)
  })

  test("the plugin packed by itself has everything it needs", async (t) => {
    const out = path.join(tempDir(t), "packed")
    const made = spawnSync("node", [path.join(ROOT, "claude/pack.ts"), out], { encoding: "utf8" })
    assert.equal(made.status, 0, made.stderr)
    const { plugins } = JSON.parse(readFileSync(path.join(out, ".claude-plugin/marketplace.json"), "utf8"))
    assert.equal(plugins[0].name, "jidai-code")
    const c = claude(t, repo(t, SHOP), tempDir(t), "packed", path.join(out, "src/cli.ts"))
    assert.match((await c.hook("UserPromptSubmit")).hookSpecificOutput.additionalContext, /You have a notebook/)
    assert.match(await c.call("promise", PROMISE), /It does this now/)
  })

  test("in a terminal: where things stand, what moved, and an exit code for scripts", async (t) => {
    const dir = repo(t, SHOP)
    const home = tempDir(t)
    const jidai = (...args: string[]) => {
      const r = spawnSync("node", [CLI, ...args], {
        cwd: dir,
        encoding: "utf8",
        env: { ...process.env, JIDAI_CODE_HOME: home, NO_COLOR: "1" },
      })
      return { code: r.status, out: r.stdout + r.stderr }
    }
    assert.match(jidai().out, /Nothing is promised yet/)
    const c = claude(t, dir, home)
    await c.call("promise", PROMISE)
    assert.match(jidai().out, /∙•● {3}Orders close at 18:00 {2}orders-close-at-18-00\n {6}worked on/)
    assert.equal(jidai("accept").code, 2, "nobody is at the keyboard")
    assert.equal(jidai("agree", "orders").code, 2)
    assert.deepEqual([jidai("accept", "as", "agreed", "--by", "Ada").code, jidai("check").code], [0, 0])
    assert.match(jidai("since").out, /Since "Ada" accepted it, as a script says, on .*: "as agreed"/)
    put(dir, { "src/orders.js": `import "stripe"\nexport const place = () => "accepted"\n` })
    assert.match(jidai().out, /∙•○ {3}Orders close at 18:00 .*\n {6}not tried since src\/orders\.js changed/)
    assert.match(jidai("since").out, /Now uses from outside: stripe\n.*not tried since/s)
    put(dir, { "src/orders.js": `export const place = () => "accepted"\n` })
    const tried = jidai("try")
    assert.equal(tried.code, 1)
    assert.match(
      tried.out,
      /∙• {2}● Orders close at 18:00\n {6}Order at 17: accepted\n {6}Order at 18: accepted {2}\(before: refused\)/,
    )
    assert.match(jidai("check").out, /0 of 1 promise tried and kept, 1 not kept/)
    assert.equal(jidai("check").code, 1)
    assert.match(jidai("show", "orders").out, /await import\(path\.resolve/)
    const page = /Written: (.*)/.exec(jidai("handover").out)![1]
    assert.ok(existsSync(page))
    assert.equal(jidai("nonsense").code, 2)

    // On a colleague's computer, or a build server, the programs have to be let in first.
    writeFileSync(path.join(dir, "src/orders.js"), SHOP["src/orders.js"])
    await c.call("promise", { ...PROMISE, title: "A mail is sent", touches: "sends a mail" })
    const some = jidai("check")
    assert.equal(some.code, 0, "what only a person may try is said and decides nothing")
    assert.match(some.out, /Not tried: its program was never allowed here|Not tried: it sends a mail/)
    await c.call("promise", { title: "A mail is sent", status: "done" })
    await c.call("remember", { kind: "rule", title: "Odd", summary: "s", check: ["src must not use package evil"] })
    const odd = path.join(home, "projects")
    const rule = spawnSync("grep", ["-rl", "package evil", odd], { encoding: "utf8" }).stdout.trim()
    const good = readFileSync(rule, "utf8")
    writeFileSync(rule, good.replace("must not use package evil", "should avoid evil"))
    assert.match(jidai("check").out, /Odd: nothing checks this rule/)
    assert.equal(jidai("check").code, 1)
    writeFileSync(rule, good)
    const { Project } = await import("../src/project.ts")
    ;(await Project.open(dir, home)).notebook.share()
    const clone = path.join(tempDir(t), "clone")
    sh(dir, "add", "-A")
    sh(dir, "commit", "-qm", "x")
    sh(dir, "clone", "-q", dir, clone)
    const there = (...args: string[]) =>
      spawnSync("node", [CLI, ...args, "--in", clone], {
        encoding: "utf8",
        env: { ...process.env, CI: args.includes("--allow") ? "1" : "", JIDAI_CODE_HOME: tempDir(t), NO_COLOR: "1" },
      })
    assert.equal(there("check").status, 1)
    assert.equal(there("check", "--allow").status, 0)
  })

  test("what Claude Code gets is what OpenCode gets", () => {
    const body = (f: string) => readFileSync(path.join(ROOT, f), "utf8")
    assert.ok(body("claude/agents/inspector.md").endsWith(body("src/prompts/inspector.md")))
    const manifest = JSON.parse(body(".claude-plugin/plugin.json"))
    assert.equal(manifest.version, JSON.parse(body("package.json")).version)
    for (const f of [manifest.hooks, manifest.mcpServers, ...manifest.agents, ...manifest.commands])
      assert.ok(existsSync(path.join(ROOT, f)), f)
  })
})
