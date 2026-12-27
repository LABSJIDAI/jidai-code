import assert from "node:assert/strict"
import { test } from "node:test"
import { scan } from "../src/atlas/scan.ts"
import { breaches, inspect, mark, readRule, type Rule } from "../src/rules.ts"
import { repo } from "./helpers.ts"

const rule = (text: string): Rule => {
  const r = readRule(text)
  if (typeof r === "string") throw new Error(r)
  return r
}

test("rules are read as a person would read them, or refused", () => {
  assert.deepEqual(rule("src/ui/ must not use ./src/store, src/db except src/ui/old.js."), {
    text: "src/ui/ must not use ./src/store, src/db except src/ui/old.js",
    kind: "use",
    scope: ["src/ui"],
    target: ["src/store", "src/db"],
    packages: false,
    except: ["src/ui/old.js"],
  })
  assert.equal(rule('all must not contain "parseFloat("').kind, "contain")
  assert.equal(rule("Only src/service may use package pg, mysql2").packages, true)
  for (const bad of [
    "be nice",
    "src/ui must use src/db",
    "only src/ui must not use src/db",
    "src/ui may use src/db",
    "x must not use ",
    "a must not contain package b",
  ])
    assert.equal(typeof readRule(bad), "string", bad)
})

test("a rule is held against the real imports, in any language", async (t) => {
  const dir = repo(t, {
    "src/ui/page.ts": `import { list } from "../service"\nimport { get } from "../store/files.js"\nimport pg from "pg"`,
    "src/ui/old.ts": `import "../store/files"`,
    "src/ui/page.test.ts": `import "../store/files"`,
    "src/service/index.ts": `import "../store/files"\nimport { DatabaseSync } from "node:sqlite"`,
    "src/store/files.ts": `import "./disk"`,
    "src/store/disk.ts": "export const cents = parseFloat('1.5')",
    "api/__init__.py": "",
    "api/views.py": "from sqlalchemy.orm import Session\nfrom api import models",
    "api/models.py": "",
  })
  const s = await scan(dir, null)
  const text = (f: string) => (f === "src/store/disk.ts" ? "export const cents = parseFloat('1.5')" : "")
  const found = (r: string) => breaches(rule(r), s, text).map(mark)
  assert.deepEqual(
    found("src/ui must not use src/store except src/ui/old.ts"),
    ["src/ui/page.ts uses src/store/files.ts"],
    "tests may look anywhere",
  )
  assert.deepEqual(found("only src/service may use src/store").sort(), [
    "src/ui/old.ts uses src/store/files.ts",
    "src/ui/page.ts uses src/store/files.ts",
  ])
  assert.deepEqual(found("all must not use package sqlite, better-sqlite3"), [
    "src/service/index.ts uses package node:sqlite",
  ])
  assert.deepEqual(found("all must not use package sqlalchemy"), ["api/views.py uses package sqlalchemy.orm"])
  assert.deepEqual(found("src/ui/** must not use package pg-*"), [])
  assert.deepEqual(found("api/views.py must not use api/models.py"), ["api/views.py uses api/models.py"])
  assert.deepEqual(found('src must not contain "parseFloat("'), ['src/store/disk.ts contains "parseFloat("'])
  assert.deepEqual(found("src/*/files.ts must not use src/**/disk.ts"), ["src/store/files.ts uses src/store/disk.ts"])

  // One edited file can be held against the rules at once, without reading the project again.
  const now = s.look("src/ui/new.ts", `import "../store/disk"`)
  assert.equal(
    inspect(rule("src/ui must not use src/store"), { path: "src/ui/new.ts", role: "source", ...now }, () => "").length,
    1,
  )
})

test("a hostile rule can only be true or false, quickly", () => {
  const started = performance.now()
  for (const bad of [
    `${"a,".repeat(150)}a must not use b`,
    `${"**/".repeat(60)}x must not use y`,
    "a must not use " + "*".repeat(300),
  ]) {
    const r = readRule(bad)
    if (typeof r !== "string")
      inspect(r, { path: "a/".repeat(60) + "z", role: "source", uses: ["b/".repeat(60)], outside: [] }, () => "")
  }
  assert.ok(performance.now() - started < 300, `${performance.now() - started} ms`)
})
