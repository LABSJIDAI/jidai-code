// A shared notebook arrives with somebody's repository, file names included. They end up in commands that a person is told to paste.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync, renameSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { Notebook } from "../src/notebook.ts"
import { quoted } from "../src/shell.ts"
import { put, repo, tempDir } from "./helpers.ts"

test("a note whose name would be a command isn't listed, and is named as one that can't be read", (t) => {
  const dir = repo(t, { "a.js": "" })
  const book = new Notebook(dir, tempDir(t), path.join(dir, ".git"))
  const draft = { kind: "decision" as const, title: "Cash only", summary: "They pay when they collect." }
  book.record(draft, null)
  book.record({ ...draft, title: "Open on Sundays" }, null)
  book.share()
  const folder = path.join(dir, ".jidai/decisions")
  const [cash] = readdirSync(folder)
  const text = readFileSync(path.join(folder, cash), "utf8")
  put(folder, { "sipariş.md": text, "$(touch x).md": text, "-rf.md": text, "a\u001b[2Jb.md": text })
  renameSync(path.join(folder, cash), path.join(folder, "orders;touch PWNED;echo .md"))

  assert.deepEqual(
    book
      .list("decision")
      .map((e) => e.id)
      .sort(),
    ["0002-open-on-sundays", "sipariş"],
  )
  const damaged = book.damaged()
  assert.equal(damaged.length, 4)
  for (const name of damaged) assert.match(name, /^decisions\/[\p{L}\p{N}?._-]+$/u)
})

test("whatever a folder is called, it is one word for the shell", (t) => {
  const dir = tempDir(t)
  for (const name of ["plain/path-1.0", "with space", "it's", '$(touch x) `touch y` "z" ; touch w', "ä\nb"]) {
    const said = spawnSync("sh", ["-c", `printf %s ${quoted(name)}`], { cwd: dir, encoding: "utf8" })
    assert.equal(said.stdout, name)
  }
  assert.deepEqual(
    ["x", "y", "w"].filter((f) => existsSync(path.join(dir, f))),
    [],
  )
})
