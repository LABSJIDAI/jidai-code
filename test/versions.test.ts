import assert from "node:assert/strict"
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { Versions } from "../src/versions.ts"
import { put, repo, sh, tempDir } from "./helpers.ts"

test("a version holds uncommitted work and leaves the repository as it was", async (t) => {
  const dir = repo(t, { "a.js": "1", "b/c.js": "1", ".gitignore": "secret\nnode_modules\n" })
  put(dir, { "a.js": "2", "new.js": "1", secret: "x", ".env": "KEY=1" })
  sh(dir, "add", "new.js")
  const status = sh(dir, "status", "--porcelain")
  const v = new Versions(dir, tempDir(t))
  const first = (await v.take())!
  assert.match(first, /^[0-9a-f]{40}/)
  assert.equal(await v.take(), first, "nothing changed")
  put(dir, { "a.js": "3", "d.json": "{}", secret: "y", ".env": "KEY=2" })
  rmSync(path.join(dir, "b/c.js"))
  const second = (await v.take())!
  assert.deepEqual(
    (await v.between(first, second))!.sort(),
    ["a.js", "b/c.js", "d.json"],
    "secrets and ignored files are left out",
  )
  assert.equal(await v.between(first, "0".repeat(40)), null)
  assert.equal(
    sh(dir, "status", "--porcelain")
      .split("\n")
      .filter((l) => /new\.js/.test(l))
      .join(),
    status
      .split("\n")
      .filter((l) => /new\.js/.test(l))
      .join(),
  )
  assert.equal(sh(dir, "for-each-ref").trim().split("\n").length, 1, "only the branch")

  const copy = path.join(tempDir(t), "copy")
  assert.equal(await v.open(first, copy), true)
  assert.equal(readFileSync(path.join(copy, "a.js"), "utf8"), "2")
  assert.equal(readFileSync(path.join(copy, "b/c.js"), "utf8"), "1")
  assert.ok(
    !existsSync(path.join(copy, "d.json")) &&
      !existsSync(path.join(copy, ".env")) &&
      !existsSync(path.join(copy, ".git-index")),
  )
})

test("an old version runs with the packages installed now and with its own workspace packages", async (t) => {
  const dir = repo(t, {
    ".gitignore": "node_modules\n",
    "package.json": "{}",
    "packages/price/index.js": "module.exports = 1",
    "main.js": `console.log(require("price"), require("left"), require("@x/right"))`,
  })
  put(dir, {
    "node_modules/left/index.js": "module.exports = 'l'",
    "node_modules/@x/right/index.js": "module.exports = 'r'",
  })
  mkdirSync(path.join(dir, "node_modules"), { recursive: true })
  symlinkSync("../packages/price", path.join(dir, "node_modules/price"))
  const v = new Versions(dir, tempDir(t))
  const before = (await v.take())!
  put(dir, { "packages/price/index.js": "module.exports = 2" })
  const copy = path.join(tempDir(t), "copy")
  assert.equal(await v.open(before, copy), true)
  const { execFileSync } = await import("node:child_process")
  assert.equal(execFileSync("node", ["main.js"], { cwd: copy, encoding: "utf8" }), "1 l r\n")
  assert.equal(execFileSync("node", ["main.js"], { cwd: dir, encoding: "utf8" }), "2 l r\n")
})

test("a folder without git has versions too, and a huge file is left out", async (t) => {
  const dir = tempDir(t)
  put(dir, { "a.py": "1", "node_modules/x/index.js": "1", "build/out.js": "1" })
  writeFileSync(path.join(dir, "film.bin"), Buffer.alloc(5 * 1024 * 1024))
  const v = new Versions(dir, tempDir(t))
  const first = (await v.take())!
  put(dir, { "a.py": "2", "node_modules/x/index.js": "2" })
  const second = (await v.take())!
  assert.deepEqual(await v.between(first, second), ["a.py"])
  writeFileSync(path.join(dir, "film.bin"), Buffer.alloc(6 * 1024 * 1024))
  const third = (await v.take())!
  assert.deepEqual(await v.between(second, third), ["film.bin"], "its size is known, if not what it says")
  assert.deepEqual(
    (await v.difference(second, third))!.map((c) => c.file),
    ["film.bin"],
  )
  assert.ok(!existsSync(path.join(dir, ".git")))
})

test("what stands in the way of one file or of one moment doesn't take the versions away", async (t) => {
  const dir = repo(t, { "a.js": "1" })
  // Two that open a new project at the same moment.
  const home = tempDir(t)
  const code = `import { Versions } from ${JSON.stringify(path.join(import.meta.dirname, "../src/versions.ts"))}
const v = new Versions(${JSON.stringify(dir)}, ${JSON.stringify(home)})
const all = []
for (let i = 0; i < 3; i++) all.push(await v.take())
console.log(JSON.stringify(all))`
  const { execFile } = await import("node:child_process")
  const both = await Promise.all(
    [1, 2, 3].map(
      () =>
        new Promise<string>((resolve, reject) =>
          execFile("node", ["--input-type=module", "-e", code], (e, out) => (e ? reject(e) : resolve(out))),
        ),
    ),
  )
  for (const out of both) assert.match(out, /^\["[0-9a-f]{40}","[0-9a-f]{40}","[0-9a-f]{40}"\]/)

  const v = new Versions(dir, home)
  const first = (await v.take())!
  put(dir, { "locked.txt": "x" })
  chmodSync(path.join(dir, "locked.txt"), 0)
  const second = (await v.take())!
  assert.deepEqual(await v.between(first, second), ["locked.txt"])
  chmodSync(path.join(dir, "locked.txt"), 0o600)

  // Changed twice in one second, and the next one to look starts from what the first one knew.
  put(dir, { "a.js": "2" })
  const quick = tempDir(t)
  const one = (await new Versions(dir, quick).take())!
  put(dir, { "a.js": "3" })
  await new Promise((r) => setTimeout(r, 1200))
  const next = new Versions(dir, quick)
  assert.deepEqual(await next.between(one, (await next.take())!), ["a.js"])
})
