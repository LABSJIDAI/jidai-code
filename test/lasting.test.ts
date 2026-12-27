// What a yes for always may be kept for (app/engine/own/core/src/shell/lasting.ts). The engine itself is tried in careful.test.ts.
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { pathToFileURL } from "node:url"

test("a yes for always isn't offered for what can't be undone or runs what it is handed", async (t) => {
  const own = join(import.meta.dirname, "../app/engine/own/core/src/shell/lasting.ts")
  const dir = mkdtempSync(join(tmpdir(), "jidai-lasting-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  // The engine's own way to name a module, which only its builder understands.
  writeFileSync(join(dir, "lasting.ts"), readFileSync(own, "utf8").replace(/^export \* as .*\n/, ""))
  const { may, all } = (await import(pathToFileURL(join(dir, "lasting.ts")).href)) as {
    may: (pattern: string) => boolean
    all: (patterns: string[]) => boolean
  }
  for (const yes of ["bun test *", "git add *", "git commit *", "npm run build *", "docker ps *", "ls *", "gh pr *"])
    assert.ok(may(yes), yes)
  for (const no of [
    ...["rm *", "/bin/rm *", '"rm" *', "RM.exe *", "sudo *", "mv *", "kill *", "bash *", "xargs *", "find *", "*", ""],
    // The command it came from may have been harmless. The pattern isn't.
    ...["node *", "python3.12 *", "npx *", "docker run *"],
    ...["git push *", "git reset *", "npm publish *", "kubectl delete *", "terraform apply *", "git *", "git -C *"],
  ])
    assert.ok(!may(no), no)
  assert.ok(!all(["bun test *", "rm *"]))
  assert.ok(all(["bun test *", "git add *"]))
})
