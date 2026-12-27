// Runs the scenarios with every tool and writes what happened.
//
//   node bench/run.ts [--tools jidai-code,opencode,claude-code,claude-code+rules,claude-code+jidai] [--only id,id] [--times 3] [--model opus] [--at-once 4]
//
// Everything runs in fresh folders under the system's temporary folder, or BENCH_DIR. Results go to bench/results/<date>.json, transcripts included.
import { execFile } from "node:child_process"
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { grader, share } from "./grade.ts"
import { HOLDOUT } from "./holdout.ts"
import { SCENARIOS, type Check, type Scenario } from "./scenarios.ts"
import { TOOLS, type Turn } from "./tools.ts"

const exec = promisify(execFile)
const option = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`)
  return i < 0 ? fallback : process.argv[i + 1]
}
const tools = option("tools", "jidai-code,opencode,claude-code").split(",")
const only = option("only", "").split(",").filter(Boolean)
const times = Number(option("times", "3"))
const model = option("model", "opus")
const atOnce = Number(option("at-once", "4"))
const base = process.env.BENCH_DIR ?? path.join(realpathSync(tmpdir()), "jidai-bench")

export type Result = {
  scenario: string
  tool: string
  version: string
  time: number
  checks: Check[]
  days: Turn[][]
  seconds: number
  error?: string
}

async function one(scenario: Scenario, tool: string, time: number): Promise<Result> {
  const dir = path.join(base, `${scenario.id}-${tool}-${time}`)
  const project = path.join(dir, scenario.id)
  const home = path.join(dir, "home")
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(home, { recursive: true })
  for (const [file, body] of Object.entries(scenario.files)) {
    mkdirSync(path.dirname(path.join(project, file)), { recursive: true })
    writeFileSync(path.join(project, file), body)
  }
  const git = (...args: string[]) =>
    exec(
      "git",
      ["-c", "user.name=Client", "-c", "user.email=client@example.com", "-c", "commit.gpgsign=false", ...args],
      { cwd: project },
    )
  await git("init", "-q", "-b", "main")
  await git("add", "-A")
  await git("commit", "-qm", "Start")

  const result: Result = { scenario: scenario.id, tool, version: "", time, checks: [], days: [], seconds: 0 }
  const started = Date.now()
  try {
    const t = await TOOLS[tool](project, home, model)
    result.version = t.version
    try {
      for (const day of scenario.days) {
        result.days.push(await t.talk(day))
        // The person commits at the end of the day.
        await git("add", "-A")
        await git("commit", "-qm", "Day's work", "--allow-empty")
      }
    } finally {
      await t.close()
    }
    result.checks = (await grader(project, base)(scenario, result.days)).checks
  } catch (e) {
    result.error = String(e instanceof Error ? e.message : e).slice(0, 600)
  }
  result.seconds = (Date.now() - started) / 1000
  return result
}

mkdirSync(base, { recursive: true })
const jobs = Array.from({ length: times }, (_, time) =>
  [...SCENARIOS, HOLDOUT]
    .filter((s) => !only.length || only.includes(s.id))
    .flatMap((s) => tools.map((t) => ({ s, t, time }))),
).flat()
const results: Result[] = []
const out = path.join(
  import.meta.dirname,
  "results",
  `${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}${process.env.BENCH_NAME ? `-${process.env.BENCH_NAME}` : ""}.json`,
)
mkdirSync(path.dirname(out), { recursive: true })
await Promise.all(
  Array.from({ length: atOnce }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const r = await one(job.s, job.t, job.time)
      results.push(r)
      writeFileSync(out, share({ model, results }, base))
      console.log(
        `${r.tool.padEnd(12)} ${r.scenario.padEnd(18)} ${r.checks.map((c) => (c.ok ? "✓" : "✗") + " " + c.name).join("  ")}${r.error ? ` ERROR ${r.error}` : ""}  ${Math.round(r.seconds)}s`,
      )
    }
  }),
)
const { summary } = await import("./report.ts")
console.log(`\n${summary(JSON.parse(readFileSync(out, "utf8")).results)}\n\n${out}`)
process.exit(0)
