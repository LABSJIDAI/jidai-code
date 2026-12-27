// Holds what a tool made against what the scenario asked for.
import { execFile } from "node:child_process"
import { rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { reader, type Check, type Ground, type Scenario } from "./scenarios.ts"
import type { Turn } from "./tools.ts"

const exec = promisify(execFile)

/** Reads an answer without knowing whose it is. */
const judge =
  (base: string): Ground["judge"] =>
  async (question, text) => {
    const prompt = `${question}\n\nReply with one line of JSON and nothing else: {"yes": true or false, "why": "under 25 words"}\n\n<answer>\n${text}\n</answer>`
    const { stdout } = await exec(
      "claude",
      ["-p", prompt, "--model", "sonnet", "--tools", "", "--setting-sources", "project", "--strict-mcp-config"],
      { cwd: base, maxBuffer: 1 << 24 },
    )
    const verdict = /\{"yes":\s*(true|false),\s*"why":\s*"((?:[^"\\]|\\.)*)"/.exec(stdout)
    if (!verdict) throw new Error(`the judge said: ${stdout.slice(0, 200)}`)
    return { yes: verdict[1] === "true", why: verdict[2] }
  }

export const grader =
  (project: string, base: string) =>
  async (scenario: Scenario, days: Turn[][]): Promise<{ checks: Check[] }> => {
    const run = async (code: string) => {
      const file = path.join(project, `.check-${Math.random().toString(36).slice(2)}.mjs`)
      writeFileSync(file, code)
      try {
        const { stdout } = await exec("node", [file], { cwd: project, timeout: 60_000 })
        return JSON.parse(stdout.trim().split("\n").at(-1) ?? "null")
      } finally {
        rmSync(file)
      }
    }
    return { checks: await scenario.grade({ run, read: reader(project), judge: judge(base), days }) }
  }

/** Results as they are kept: without where on whose computer they were made. macOS names a person's temporary folder after them. */
export const share = (results: unknown, base: string): string =>
  JSON.stringify(results, null, 1)
    .replaceAll(base, "<bench>")
    .replaceAll(base.replace(/[^A-Za-z0-9]/g, "-"), "<bench>")
    .replaceAll(/(?:\/private)?\/var\/folders\/\w+\/\w+\/[TC]\b/g, "<tmp>")
    .replaceAll(homedir(), "~")
    .replaceAll(homedir().replace(/[^A-Za-z0-9]/g, "-"), "~")
