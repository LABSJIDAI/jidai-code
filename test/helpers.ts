import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import type { TestContext } from "node:test"

export function tempDir(t: TestContext) {
  const d = realpathSync(mkdtempSync(path.join(os.tmpdir(), "jidai-")))
  // An engine that is still writing there ends after this.
  t.after(() => rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }))
  return d
}
export const sh = (cwd: string, ...args: string[]) =>
  execFileSync(
    "git",
    ["-c", "user.name=Test", "-c", "user.email=test@localhost", "-c", "commit.gpgsign=false", ...args],
    { cwd },
  ).toString()
export function put(dir: string, files: Record<string, string>) {
  for (const [f, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, f)), { recursive: true })
    writeFileSync(path.join(dir, f), body)
  }
}
export function repo(t: TestContext, files: Record<string, string>) {
  const d = tempDir(t)
  put(d, files)
  sh(d, "init", "-q", "-b", "main")
  sh(d, "add", "-A")
  sh(d, "commit", "-qm", "start")
  return d
}
export const commit = (dir: string, files: Record<string, string>, message = "change") => {
  put(dir, files)
  sh(dir, "add", "-A")
  sh(dir, "commit", "-qm", message)
}
