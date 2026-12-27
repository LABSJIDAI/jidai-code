import assert from "node:assert/strict"
import { rmSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { Project } from "../src/project.ts"
import { accept, since } from "../src/since.ts"
import { Trials } from "../src/trials.ts"
import { put, repo, sh, tempDir } from "./helpers.ts"

test("since the last yes: what moved, what is connected in a new way, and what nobody looked at", async (t) => {
  const dir = repo(t, {
    "package.json": "{}",
    "src/ui/page.js": `import "../service/orders.js"\n`,
    "src/service/orders.js": `import "../store/files.js"\nimport "lodash/fp"\n`,
    "src/service/old.js": "export const x = 1\n",
    "src/store/files.js": "export const all = []\n",
    "src/mail/send.js": "export const send = 1\n",
    "test/orders.test.js": `import "../src/service/orders.js"\n`,
  })
  const home = tempDir(t)
  const project = await Project.open(dir, home)
  const trials = new Trials(project)
  assert.deepEqual([(await since(project, trials)).yes, (await since(project, trials)).changes], [null, null])
  const yes = (await accept(project, trials, "Ada", "as we said"))!
  assert.equal(yes.uncommitted, 0)

  put(dir, {
    "src/ui/page.js": `import "../service/orders.js"\nimport "../store/files.js"\nimport "stripe"\nimport "node:fs"\nimport "lodash"\n`,
    "src/service/orders.js": `import "../store/files.js"\nimport "lodash/fp"\n// one more line\n`,
    "src/mail/new.js": "export const n = 1\n",
    "README.md": "words",
  })
  rmSync(path.join(dir, "src/service/old.js"))
  project.touch()
  const s = await since(project, trials)
  assert.equal(s.yes!.by, "Ada")
  assert.deepEqual(s.changes!.map((c) => [c.file, c.how, c.added, c.removed]).sort(), [
    ["README.md", "new", 1, 0],
    ["src/mail/new.js", "new", 1, 0],
    ["src/service/old.js", "gone", 0, 1],
    ["src/service/orders.js", "changed", 1, 0],
    ["src/ui/page.js", "changed", 4, 0],
  ])
  assert.deepEqual(
    s.links.map((l) => [l.from, l.to, l.file]),
    [["page.js", "files.js", "src/ui/page.js"]],
    "the page used the service before",
  )
  assert.deepEqual(s.outside, [{ name: "stripe", file: "src/ui/page.js" }], "lodash was there, fs is part of Node")
  assert.deepEqual(s.unseen.sort(), ["src/mail/new.js", "src/ui/page.js"], "a test leads to orders.js")

  // On another computer the version isn't there, but the commit is.
  sh(dir, "add", "-A")
  sh(dir, "commit", "-qm", "x")
  project.notebook.share()
  const other = await Project.open(dir, tempDir(t))
  const there = await since(other, new Trials(other))
  assert.equal(there.changes!.filter((c) => c.file.startsWith("src/")).length, 4)
})
