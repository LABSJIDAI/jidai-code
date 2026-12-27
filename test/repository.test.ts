// What a stranger finds in this repository: one version, links that lead somewhere, and nothing of whoever wrote it.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"

const root = path.join(import.meta.dirname, "..")
const read = (file: string) => readFileSync(path.join(root, file), "utf8")
const inGit = existsSync(path.join(root, ".git"))
const files = inGit
  ? execFileSync("git", ["-C", root, "ls-files", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" })
      .split("\n")
      .filter((file) => file && existsSync(path.join(root, file)))
  : []

test("one version, everywhere", () => {
  const { version } = JSON.parse(read("package.json"))
  const lock = JSON.parse(read("package-lock.json"))
  assert.deepEqual([lock.version, lock.packages[""].version], [version, version])
  assert.equal(JSON.parse(read(".claude-plugin/plugin.json")).version, version)
  assert.equal(/^version = "(.+)"$/m.exec(read("gui/plugin.toml"))![1], version)
  assert.equal(/serverInfo: \{ name: "jidai-code", version: "(.+)" \}/.exec(read("src/mcp.ts"))![1], version)
  assert.ok(read("README.md").includes(`Version ${version}.`), "the README says another one")
})

test("what the documents point at is there", { skip: !inGit && "not in git" }, () => {
  const anchor = (title: string) =>
    title
      .toLowerCase()
      .replace(/[`*_]/g, "")
      .replace(/[^\p{L}\p{N} -]/gu, "")
      .replaceAll(" ", "-")
  const dead: string[] = []
  for (const file of files.filter((f) => f.endsWith(".md") && !f.startsWith("src/prompts/"))) {
    const text = read(file).replace(/```.*?```/gs, "")
    for (const [, to] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^[a-z]+:/.test(to)) continue
      const [target, part] = to.split("#")
      const at = target ? path.join(root, path.dirname(file), target) : path.join(root, file)
      if (!existsSync(at)) dead.push(`${file}: ${to}`)
      else if (part && at.endsWith(".md")) {
        const titles = [...readFileSync(at, "utf8").matchAll(/^#+ (.+)$/gm)].map(([, title]) => anchor(title))
        if (!titles.includes(part)) dead.push(`${file}: ${to}`)
      }
    }
  }
  assert.deepEqual(dead, [])
})

test("nothing in it tells on whose computer it was written", { skip: !inGit && "not in git" }, () => {
  const told: string[] = []
  for (const file of files) {
    if (/\.(png|icns|ttf|woff2|wav)$/.test(file) || file === "test/repository.test.ts") continue
    for (const [i, line] of read(file).split("\n").entries()) {
      // A home folder of a person who isn't made up, macOS's name for somebody's temporary folder, and an Apple developer team.
      const found =
        /\/Users\/(?!ada\b|sam\b|you\b|me\b|x\b|name\b|\w*\$)\w+|\/var\/folders\/\w+\/\w+|\bJIDAI_TEAM\b\W+[A-Z0-9]{10}\b(?<!ABCDE12345)/.exec(
          line,
        )
      if (found) told.push(`${file}:${i + 1}: ${found[0]}`)
    }
  }
  assert.deepEqual(told, [])
})
