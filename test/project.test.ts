import assert from "node:assert/strict"
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { divide, links } from "../src/atlas/areas.ts"
import { flow } from "../src/atlas/flow.ts"
import { Graph } from "../src/atlas/graph.ts"
import { isProject, scan } from "../src/atlas/scan.ts"
import { Notebook, parse, write } from "../src/notebook.ts"
import { Project } from "../src/project.ts"
import { commit, put, repo, sh, tempDir } from "./helpers.ts"

const lines = (n: number, head = "") => head + "x\n".repeat(n)
/** ui -> api -> db -> util, and one import that runs the other way. */
const SHOP = {
  "ui/page.ts": lines(300, `import "../api/orders"\n`),
  "ui/form.ts": lines(100, `import "../api/orders"\n`),
  "api/orders.ts": lines(200, `import "../db/store"\n`),
  "db/store.ts": lines(150, `import "../util/log"\n`),
  "db/schema.ts": lines(50, `import "../ui/form"\n`),
  "util/log.ts": lines(20),
  "test/orders.test.ts": lines(30, `import "../api/orders"\n`),
  "README.md": "# Shop",
}

/** The same shape with enough files that folders, not files, are what a person would draw. */
const layered = () => {
  const f: Record<string, string> = {}
  for (const [from, to] of [
    ["ui", "api"],
    ["api", "db"],
    ["db", "util"],
    ["util", ""],
  ])
    for (let i = 0; i < 8; i++) f[`${from}/f${i}.ts`] = lines(100, to ? `import "../${to}/f${i % 3}"\n` : "")
  f["db/f7.ts"] = lines(100, `import "../ui/f0"\n`)
  return f
}

test("parts are layered from what starts things to what everything rests on, and loops stand out", async (t) => {
  const g = new Graph(await scan(repo(t, layered()), null)),
    a = divide(g),
    l = links(g, a),
    f = flow(a, l)
  assert.deepEqual(a.map((x) => x.name).sort(), ["api", "db", "ui", "util"])
  assert.deepEqual(f.floors, [["ui"], ["api"], ["db"], ["util"]])
  assert.deepEqual(f.main, ["ui", "api", "db", "util"])
  const back = l.filter((x) => x.against)
  assert.equal(back.length, 1)
  assert.deepEqual(back[0].examples[0], ["db/f7.ts", "ui/f0.ts"])
})

test("a large project still fits on a whiteboard, and a small part everything uses is not lost", async (t) => {
  const files: Record<string, string> = { "packages/schema/index.ts": lines(5) }
  for (let i = 0; i < 40; i++) files[`packages/p${i}/src/index.ts`] = lines(500 + i, `import "../../schema"\n`)
  const g = new Graph(await scan(repo(t, files), null)),
    a = divide(g)
  assert.ok(a.length <= 15 && a.length >= 8)
  assert.ok(
    a.some((x) => x.path.startsWith("packages/schema")),
    a.map((x) => x.name).join(),
  )
  assert.ok(a.some((x) => x.kind === "rest"))
  assert.equal(
    a.reduce((n, x) => n + x.files.length, 0),
    41,
    "every file is somewhere, once",
  )
})

test("impact names direct users, tests, and files that change together without importing each other", async (t) => {
  const dir = repo(t, SHOP)
  for (let i = 0; i < 5; i++)
    commit(dir, { "db/store.ts": lines(150 + i, `import "../util/log"\n`), "docs-gen/tables.ts": lines(10 + i) })
  const p = await Project.open(dir, tempDir(t)),
    r = await p.impact(["db/store.ts"])
  assert.equal(r.direct, 1)
  assert.deepEqual(r.tests, ["test/orders.test.ts"])
  assert.match(r.text, /Not linked by any import.*docs-gen\/tables\.ts/)
  assert.match(
    await p.route("ui", "util"),
    /ui\/\w+\.ts\n\s+-> api\/orders\.ts\n\s+-> db\/store\.ts\n\s+-> util\/log\.ts/,
  )
  assert.match(await p.part("nothing/here"), /Nothing in this project matches/)
})

test("only what changed is read again, and an edit is seen at once", async (t) => {
  const dir = repo(t, SHOP),
    cache = path.join(tempDir(t), "code.json"),
    first = await scan(dir, cache),
    again = await scan(dir, cache)
  assert.ok(first.readCount >= 7)
  assert.equal(again.readCount, 0)
  put(dir, { "util/log.ts": `import "../api/orders"\n`, "new.ts": `import "./util/log"` })
  const third = await scan(dir, cache)
  assert.equal(third.readCount, 2)
  assert.deepEqual(third.files.get("util/log.ts")!.uses, ["api/orders.ts"])
  assert.deepEqual(third.files.get("new.ts")!.uses, ["util/log.ts"])
})

test("a folder without git, an empty one, and hidden or generated code do no harm", async (t) => {
  const plain = tempDir(t)
  put(plain, {
    "a.py": "import b",
    "b.py": "",
    "node_modules/x/index.js": "",
    ".tools/copy/z.ts": lines(900),
    "dist/out.js": lines(900),
  })
  const p = await Project.open(plain, tempDir(t)),
    m = await p.map()
  assert.deepEqual(m.areas.map((a) => a.name).sort(), ["a.py", "b.py"])
  assert.equal(m.stats.commits, 0)
  const e = await Project.open(tempDir(t), tempDir(t))
  assert.equal((await e.map()).areas.length, 0)
  assert.match(await e.glance(), /no source code/)
})

test("the home folder is a place to start from, not a project to read", () => {
  const home = path.join(path.sep, "Users", "ada")
  for (const p of [home, path.dirname(home), path.parse(home).root]) assert.equal(isProject(p, home), false, p)
  for (const p of [path.join(home, "shop"), path.join(path.sep, "srv", "shop"), `${home}-work`])
    assert.equal(isProject(p, home), true, p)
})

test("the architect's own division replaces folders once it covers most of the project", async (t) => {
  const p = await Project.open(repo(t, SHOP), tempDir(t))
  const say = (title: string, paths: string[]) =>
    p.notebook.record({ kind: "part", title, summary: `${title}.`, paths }, null)
  say("Screens", ["ui"])
  assert.ok(!(await p.map()).areas.some((a) => a.claims))
  say("Orders", ["api/orders.ts", "db/store.ts"])
  say("Storage", ["db", "db/store.ts"])
  say("Logging", ["util"])
  const m = await p.map(),
    by = new Map(m.areas.map((a) => [a.name, a]))
  assert.deepEqual([...by.keys()].sort(), ["Logging", "Orders", "Screens", "Storage"])
  assert.equal(
    by.get("Orders")!.fileCount,
    2,
    "a file named exactly by one part and inside another's folder belongs to the one that names it first",
  )
  assert.equal(by.get("Storage")!.fileCount, 1)
  const inside = await p.map("api/orders.ts")
  assert.deepEqual(inside.areas.map((a) => a.name).sort(), ["orders.ts", "store.ts"])
  assert.equal(inside.crumbs.at(-1)!.name, "Orders")
  const d = await p.detail("api/orders.ts")
  assert.equal(d.title, "Orders")
  assert.ok(d.usedBy.some((x) => x.path === "ui"))
})

test("notes are found again, updated in place, and know when the code has moved on", async (t) => {
  const dir = repo(t, SHOP),
    data = tempDir(t),
    book = new Notebook(dir, data, path.join(dir, ".git")),
    head = sh(dir, "rev-parse", "HEAD").trim()
  const one = book.record(
    {
      kind: "decision",
      title: "Orders are stored as rows",
      summary: "One row per order.",
      paths: ["db/store.ts"],
      body: "Because.",
      revisit: "Volume grows tenfold.",
    },
    head,
  )
  assert.equal(one.entry.id, "0001-orders-are-stored-as-rows")
  assert.equal(
    book.record({ kind: "decision", title: "Orders are stored as rows", summary: "One row for each order." }, head)
      .created,
    false,
  )
  assert.equal(book.list("decision").length, 1)
  assert.deepEqual(book.get(one.entry.id)!.paths, ["db/store.ts"])
  assert.equal(book.get(one.entry.id)!.revisit, "Volume grows tenfold.")
  const two = book.record(
    { kind: "decision", title: "Orders are events", summary: "Append only.", supersedes: one.entry.id },
    head,
  )
  assert.equal(two.entry.id.slice(0, 4), "0002")
  assert.equal(book.get(one.entry.id)!.status, "superseded")
  assert.deepEqual(book.about("db/store.ts"), [])
  const part = book.record({ kind: "part", title: "Storage", summary: "Keeps orders.", paths: ["./db/"] }, head).entry
  assert.deepEqual(part.paths, ["db"])
  assert.equal(book.about("db/store.ts")[0].id, part.id)
  assert.deepEqual(await book.drift(part), { changed: 0, missing: [] })
  commit(dir, { "db/store.ts": "changed" })
  assert.equal((await book.drift(part))!.changed, 1)
  rmSync(path.join(dir, "db"), { recursive: true })
  assert.deepEqual((await book.drift(part))!.missing, ["db"])
  assert.equal(existsSync(path.join(dir, ".jidai")), false, "private until asked")
  book.share()
  assert.equal(book.shared, true)
  assert.equal(book.list().length, 3)
  assert.equal(new Notebook(dir, tempDir(t), path.join(dir, ".git")).list().length, 3)
})

test("different notes stay different, whatever their names look like", (t) => {
  const book = new Notebook(tempDir(t), tempDir(t), null)
  const rule = (title: string, body?: string) =>
    book.record({ kind: "rule", title, summary: `${title}.`, ...(body ? { body } : {}) }, null)
  const titles = [
    "Use C++ in the core",
    "Use C# in the core",
    "規則一",
    "規則二",
    `${"long ".repeat(14)}one`,
    `${"long ".repeat(14)}two`,
  ]
  for (const x of titles) rule(x, x)
  assert.equal(new Set(book.list("rule").map((e) => e.id)).size, titles.length)
  for (const e of book.list("rule")) assert.equal(e.body, e.title.trim())
  assert.equal(rule("use  c++ in the CORE").created, false, "the same title, written differently")

  mkdirSync(path.join(book.root, "web/storage"), { recursive: true })
  mkdirSync(path.join(book.root, "api/storage"), { recursive: true })
  const part = (paths: string[]) =>
    book.record({ kind: "part", title: "Storage", summary: "Keeps things.", paths }, null)
  part(["web/storage"])
  assert.equal(part(["api/storage"]).created, true, "two parts of a large repository may share a name")
  assert.equal(part(["api/storage"]).created, false)

  // The same name in two kinds: what is done to one leaves the other alone.
  book.record({ kind: "risk", title: "Storage", summary: "It fills up." }, null)
  const risk = book.list("risk")[0]
  assert.ok(!book.list("part").some((e) => e.id === risk.id))
  assert.equal(book.settle(risk.id, "done", "risk"), true)
  assert.ok(book.list("part").every((e) => e.status === "active"))
})

test("settling a note changes where it stands and nothing a person wrote", (t) => {
  const book = new Notebook(tempDir(t), tempDir(t), null)
  const file = path.join(book.dir, "decisions", "0007-by-hand.md")
  mkdirSync(path.dirname(file), { recursive: true })
  const long = "word ".repeat(4000)
  writeFileSync(
    file,
    `\uFEFF---\ntitle: By hand\nsummary: Ours\nowner: Ada\npaths:\n  - src/a\n  - src/b/\nreviewers:\n  - Bob\n---\n\n${long}end\n`,
  )
  assert.deepEqual(book.list("decision")[0].paths, ["src/a", "src/b"])
  book.settle("0007-by-hand", "done", "decision")
  let text = readFileSync(file, "utf8")
  for (const kept of ["owner: Ada", "reviewers:\n  - Bob", `${long}end`, 'status: "done"'])
    assert.ok(text.includes(kept), kept.slice(0, 40))
  // Updating it by its title keeps the lines of the front matter that are not ours.
  book.record({ kind: "decision", title: "By hand", summary: "Still ours" }, null)
  text = readFileSync(file, "utf8")
  assert.ok(text.includes("owner: Ada") && text.includes("  - Bob") && text.includes(`${long}end`))
  // A file that isn't a note is never written over.
  writeFileSync(path.join(book.dir, "decisions", "0008-notes.md"), "just text")
  assert.equal(book.record({ kind: "decision", title: "Notes", summary: "n" }, null).entry.id, "0009-notes")
})

test("a notebook that comes with a repository can't reach outside it", async (t) => {
  const outside = tempDir(t)
  put(outside, { "secret.txt": "top secret", "precious.txt": "precious" })
  const dir = repo(t, { "src/a.ts": "x\n" })
  mkdirSync(path.join(dir, ".jidai/rules"), { recursive: true })
  symlinkSync(path.join(outside, "secret.txt"), path.join(dir, ".jidai/overview.md"))
  symlinkSync(outside, path.join(dir, ".jidai/risks"))
  put(dir, {
    ".jidai/rules/a.md": `---\ntitle: A\nsummary: a\npaths: src, ../../etc\ncommit: --output=${path.join(outside, "precious.txt")}\n---\n`,
  })
  put(dir, { "src/a.ts": "y\n" })
  const book = new Notebook(dir, tempDir(t), path.join(dir, ".git"))
  assert.equal(book.overview(), "")
  const [a] = book.list("rule")
  assert.equal(a.commit, null)
  assert.deepEqual(a.paths, ["src"])
  await book.drift(a)
  assert.equal(readFileSync(path.join(outside, "precious.txt"), "utf8"), "precious")
  assert.throws(() => book.record({ kind: "risk", title: "R", summary: "r" }, null), /outside the notebook/)
  assert.deepEqual(readdirSync(outside).sort(), ["precious.txt", "secret.txt"])
  // A link in the place of the notebook itself is not a notebook.
  const other = repo(t, { "b.ts": "x\n" })
  symlinkSync(outside, path.join(other, ".jidai"))
  assert.equal(new Notebook(other, tempDir(t), path.join(other, ".git")).shared, false)
})

test("a shared notebook stays whole, also across branches", async (t) => {
  const dir = repo(t, SHOP)
  const book = new Notebook(dir, tempDir(t), path.join(dir, ".git"))
  book.record({ kind: "rule", title: "First", summary: "1." }, null)
  sh(dir, "checkout", "-qb", "feature")
  book.share()
  assert.ok(!readdirSync(dir).some((n) => n.startsWith(".jidai-")), "nothing half-made is left behind")
  sh(dir, "add", "-A")
  sh(dir, "commit", "-qm", "share the notebook")
  book.record({ kind: "rule", title: "Second", summary: "2." }, null)
  sh(dir, "add", "-A")
  sh(dir, "commit", "-qm", "second")

  sh(dir, "checkout", "-q", "main")
  assert.equal(book.apart, true)
  assert.deepEqual(
    book.list().map((e) => e.title),
    ["First", "Second"],
    "what was written is still known",
  )
  book.record({ kind: "rule", title: "Third", summary: "3." }, null)
  sh(dir, "merge", "-q", "feature")
  assert.equal(book.apart, false)
  assert.deepEqual(
    book.list().map((e) => e.title),
    ["First", "Second", "Third"],
  )
  assert.ok(existsSync(path.join(dir, ".jidai/rules/third.md")), "and is brought into the shared one")
})

test("a hand-written or broken note never breaks the notebook", () => {
  const e = parse(
    "rule",
    "x",
    "---\ntitle: Money is in cents\nsummary: Never floats\npaths: api, db/\n---\nBecause of rounding.",
  )!
  assert.equal(e.title, "Money is in cents")
  assert.deepEqual(e.paths, ["api", "db"])
  assert.equal(e.status, "active")
  assert.equal(parse("rule", "x", "no front matter"), null)
  assert.deepEqual(parse("rule", "x", write(e)), e)
})

test("worktrees of one repository share a notebook, and nothing outside it can be pointed at", async (t) => {
  const dir = repo(t, SHOP),
    data = tempDir(t),
    other = path.join(tempDir(t), "wt")
  sh(dir, "worktree", "add", "-q", other)
  const a = await Project.open(dir, data),
    b = await Project.open(other, data)
  a.notebook.record(
    { kind: "rule", title: "Keep it small", summary: "Small.", paths: ["../../etc", "/etc/passwd", "ui"] },
    null,
  )
  assert.equal(b.notebook.list().length, 1)
  assert.deepEqual(b.notebook.list()[0].paths, ["ui"])
  writeFileSync(
    path.join(a.notebook.dir, "rules", "keep-it-small.md"),
    readFileSync(path.join(a.notebook.dir, "rules", "keep-it-small.md"), "utf8").replace("Small.", "Edited by hand."),
  )
  assert.equal(b.notebook.list()[0].summary, "Edited by hand.")
})

test("a clock that is put back doesn't stop anything", async (t) => {
  const dir = repo(t, { "src/a.js": `import "./b.js"\n`, "src/b.js": "" })
  const project = await Project.open(dir, tempDir(t))
  await project.facts()
  const now = Date.now
  t.mock.method(Date, "now", () => now() - 3600_000)
  put(dir, { "src/c.js": "" })
  project.touch()
  const started = performance.now()
  assert.ok((await project.facts()).scan.files.has("src/c.js"))
  assert.ok(performance.now() - started < 4000)
})
