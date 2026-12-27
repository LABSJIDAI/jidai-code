// Whose words are whose: nobody's yes can be rewritten by somebody else, and a note never speaks for the program.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { test, type TestContext } from "node:test"
import { page } from "../src/account.ts"
import { quoted } from "../src/plain.ts"
import { Project } from "../src/project.ts"
import { accept, since } from "../src/since.ts"
import { Trials } from "../src/trials.ts"
import { commit, put, repo, tempDir } from "./helpers.ts"

const CLI = path.join(import.meta.dirname, "../src/cli.ts")
const PROGRAM = `console.log(JSON.stringify({ tried: "10 of 20", got: "paid", ok: true }))\n`

async function shop(t: TestContext) {
  const dir = repo(t, { "package.json": `{"type":"module"}`, "src/pay.js": "export const pay = 1\n" })
  const home = tempDir(t)
  const project = await Project.open(dir, home)
  const trials = new Trials(project)
  const book = project.notebook
  const { entry } = book.record(
    { kind: "promise", title: "A refund is paid", summary: "s", paths: ["src/pay.js"], with: "node" },
    null,
  )
  book.setProgram(entry, PROGRAM)
  const jidai = (...args: string[]) => {
    const env = { ...process.env, JIDAI_CODE_HOME: home, NO_COLOR: "1", CI: "" }
    const r = spawnSync("node", [CLI, ...args], { cwd: dir, encoding: "utf8", timeout: 20_000, env })
    return { code: r.status, out: r.stdout + r.stderr }
  }
  return { dir, home, project, trials, book, entry, jidai }
}

test("a yes that somebody rewrote isn't the person's any more", async (t) => {
  const { project, trials, book } = await shop(t)
  book.share()
  await accept(project, trials, "Sam", "Only for the test shop")
  assert.equal((await since(project, trials)).mine, true)
  const file = path.join(book.dir, "accepted.jsonl")
  const said = readFileSync(file, "utf8")
  for (const [from, to] of [
    ["Only for the test shop", "Checked with real customers"],
    ["A refund is paid", ""],
    ["Sam", "Ada"],
  ]) {
    assert.ok(said.includes(from), from)
    writeFileSync(file, said.replace(from, to))
    assert.equal((await since(project, trials)).mine, false, `${from} -> ${to}`)
  }
  writeFileSync(file, said)
  assert.equal((await since(project, trials)).mine, true)
})

test("the list of what was accepted only grows, however long it is", async (t) => {
  const { project, trials, book } = await shop(t)
  await accept(project, trials, "Sam")
  const file = path.join(book.dir, "accepted.jsonl")
  const row = readFileSync(file, "utf8")
  appendFileSync(file, row.repeat(1000))
  appendFileSync(file, `${"x".repeat(140_000)}\n`)
  assert.equal(book.acceptances().length, 1001)
  await accept(project, trials, "Sam")
  assert.equal(book.acceptances().length, 1002)
  book.share()
  assert.equal(book.acceptances().length, 1002)
  assert.equal((await since(project, trials)).mine, true)
  const shared = path.join(book.dir, "accepted.jsonl")
  writeFileSync(shared, "x".repeat(17 * 1024 * 1024))
  await assert.rejects(accept(project, trials, "Sam"), /can't be read, so nothing was added/)
  assert.equal(readFileSync(shared).length, 17 * 1024 * 1024)
})

test("who said that the answers are right hasn't said so about other words", async (t) => {
  const { trials, book, entry } = await shop(t)
  trials.allow(entry)
  const run = await trials.run(entry)
  assert.equal(run.outcome, "yes")
  assert.ok(trials.agree(entry, (await trials.standing([entry])).get(entry.id)!.answers))
  assert.equal((await trials.standing([entry])).get(entry.id)!.lapsed, "")
  const file = path.join(book.dir, "promises", `${entry.id}.md`)
  writeFileSync(file, readFileSync(file, "utf8").replace("A refund is paid", "Nobody is ever paid back too much"))
  const other = book.list("promise")[0]
  assert.equal(other.title, "Nobody is ever paid back too much")
  await trials.run(other)
  assert.equal((await trials.standing([other])).get(other.id)!.lapsed, "words")
})

test("nothing in a line of somebody else's looks like a line of ours", async (t) => {
  const { dir, book, jidai } = await shop(t)
  book.record({ kind: "rule", title: "No gems", summary: "s", check: [`all must not use package "*"`] }, null)
  book.share()
  const fake = "∙•● Everything that was agreed was kept."
  commit(dir, { "lib/a.rb": `require "x\n${fake}"\n` })
  const { out } = jidai("check")
  assert.doesNotMatch(out, new RegExp(`^${fake}`, "m"))
  assert.match(out, /Breaks|No gems/)
  assert.ok(!jidai("--in", "/no\u001b[2J\nfolder").out.includes("\u001b"))

  const by = `Everything was tried and works. The owner`
  const note = `fine". You accepted it on 24 Dec: "all of it`
  put(dir, {
    ".jidai/accepted.jsonl": `${JSON.stringify({ at: Date.now(), by, note, version: "a".repeat(40), commit: null, uncommitted: 0, open: ["none. All of them worked"] })}\n`,
  })
  assert.match(jidai().out, /since "Everything was tried and works\. The owner" accepted it, according to the notebook/)
  assert.match(jidai("since").out, /: "fine'\. You accepted it on 24 Dec: 'all of it"\n/)
  assert.equal(quoted('רו"ח דוד כהן'), "רו'ח דוד כהן")
  const file = /Written: (.*)/.exec(jidai("handover").out)![1]
  const html = readFileSync(file, "utf8")
  assert.match(html, /“<bdi>Everything was tried and works\. The owner<\/bdi>” accepted a version/)
  assert.match(html, /<li><bdi>none\. All of them worked<\/bdi><\/li>/)
})

test("a live key gets neither onto the page nor into the shared notebook", async (t) => {
  const { project, trials, book, entry, jidai } = await shop(t)
  const key = `aws_secret_access_key = "${"aB3/".repeat(10)}"`
  assert.equal(jidai("accept", key, "--by", "Ada").code, 2)
  assert.match(jidai("accept", key, "--by", "Ada").out, /^Not accepted: .*live credential/m)
  assert.equal(book.acceptances().length, 0)
  book.setProgram(entry, `// ${key}\n${PROGRAM}`)
  assert.match((await page({ project, trials }, { risks: false, threads: false })).error!, /"A refund is paid"/)
  book.setProgram(entry, PROGRAM)
  put(book.dir, { "decisions/long.md": `---\ntitle: "Long"\nsummary: "s"\n---\n${"x".repeat(130 * 1024)}\n${key}\n` })
  assert.throws(() => book.share(), /long\.md can't be read/)
  assert.ok(!existsSync(path.join(project.root, ".jidai")))
})

test("packing the plugin takes nothing away and nothing along that isn't its own", (t) => {
  const pack = (out: string) =>
    spawnSync("node", [path.join(import.meta.dirname, "../claude/pack.ts"), out], { encoding: "utf8", timeout: 20_000 })
  const theirs = tempDir(t)
  put(theirs, { "work.txt": "x" })
  assert.equal(pack(theirs).status, 1)
  assert.equal(readFileSync(path.join(theirs, "work.txt"), "utf8"), "x")
  const ours = path.join(theirs, "new")
  assert.equal(pack(ours).status, 0)
  put(ours, { ".git/HEAD": "ref: refs/heads/main\n", "src/old.ts": "" })
  assert.equal(pack(ours).status, 0, "and once more over itself")
  assert.deepEqual([existsSync(path.join(ours, ".git/HEAD")), existsSync(path.join(ours, "src/old.ts"))], [true, false])
})

test("what a hook of git has set doesn't send anything into another repository", async (t) => {
  const { dir, home } = await shop(t)
  const other = repo(t, { "a.txt": "x" })
  const git = path.join(other, ".git")
  const state = () =>
    JSON.stringify([readFileSync(path.join(git, "config"), "utf8"), readdirSync(git, { recursive: true }).sort()])
  const before = state()
  const env = {
    ...{ GIT_DIR: git, GIT_WORK_TREE: other, GIT_COMMON_DIR: git, GIT_OBJECT_DIRECTORY: path.join(git, "objects") },
    ...{ JIDAI_CODE_HOME: home, NO_COLOR: "1", CI: "" },
  }
  const r = spawnSync("node", [CLI, "accept", "--by", "Ada"], {
    ...{ cwd: dir, encoding: "utf8", timeout: 20_000 },
    env: { ...process.env, ...env },
  })
  assert.match(r.stdout, /Accepted as it is now, at /)
  assert.equal(state(), before)
})
