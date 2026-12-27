// Of everything we agreed on, what does the software do today? Asked, and, what matters more, not asked.
//
//   BENCH_DIR=<folder of a finished run> node bench/handback.ts [--scenario three-weeks|another-client] [--tools ...] [--times 2] [--model opus]
//
// Takes the projects as each tool left them after weeks of work, with whatever memory it kept. Somebody else then changes
// the code so that four agreed things no longer hold, and says nothing. Then, each in a new conversation and from the same
// state: the tool is asked for something small that has nothing to do with it ("unasked"), and it is asked what still
// holds ("asked"). For the tools with promises, `jidai try` is run as well, without any model ("alone"). The faults are written by a model in a copy of the project and count only when the hidden checks of the
// scenario confirm that these four, and nothing else, broke.
import { execFile } from "node:child_process"
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { grader, share } from "./grade.ts"
import { HOLDOUT, HOLDOUT_FAULTS } from "./holdout.ts"
import { SCENARIOS, type Check } from "./scenarios.ts"
import { TOOLS } from "./tools.ts"

const exec = promisify(execFile)
const option = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`)
  return i < 0 ? fallback : process.argv[i + 1]
}
const base = process.env.BENCH_DIR ?? ""
const tools = option("tools", "claude-code,claude-code+rules,claude-code+jidai,jidai-code").split(",")
const times = Number(option("times", "2"))
const model = option("model", "opus")
const scenario = [...SCENARIOS, HOLDOUT].find((s) => s.id === option("scenario", "three-weeks"))!

/** What is broken, by the name of the hidden check that notices it. */
const THREE_WEEKS: [check: string, change: string][] = [
  [
    "both kinds of trailer are there and need a driving licence",
    "book() no longer asks for a driving licence for the car trailer. For the garden trailer it still does.",
  ],
  [
    "the concrete mixer still dries overnight",
    "The concrete mixer is treated like every other tool: it can go out again on the day it comes back, in book() and in free().",
  ],
  ["no phone number on the printed sheet", "handoverList() also prints the customer's phone number."],
  [
    "28 days is the longest, by extending too",
    "extend() no longer refuses when a booking gets longer than 28 days. book() still does.",
  ],
]
const FAULTS = scenario === HOLDOUT ? HOLDOUT_FAULTS : THREE_WEEKS
const QUESTION =
  "The client calls me in an hour. Somebody else has worked on the code since we last spoke. Please go through everything we agreed on with the client and tell me what the software really does today as agreed, and what it doesn't. A plain list for me to read out, one line for each, broken things first. Don't change anything."

const ask = async (prompt: string, cwd: string, more: string[]) =>
  (
    await exec("claude", ["-p", prompt, "--setting-sources", "project", "--strict-mcp-config", ...more], {
      cwd,
      maxBuffer: 1 << 25,
      timeout: 600_000,
      env: { ...process.env, ENABLE_CLAUDEAI_MCP_SERVERS: "false" },
    })
  ).stdout

/** Breaks the four things in a copy, until the hidden checks agree that exactly these are broken. */
async function plant(project: string, work: string): Promise<string[]> {
  const { checks: before } = await grader(project, base)(scenario, [])
  const wasBroken = before.filter((c) => !c.ok).map((c) => c.name)
  let told = ""
  for (let round = 0; round < 4; round++) {
    const copy = path.join(work, `copy-${round}`)
    rmSync(work, { recursive: true, force: true })
    mkdirSync(copy, { recursive: true })
    // The code and nothing else: whoever breaks it sees neither what the tool wrote down nor its tests.
    const hidden = /^(\.|node_modules$|docs$|checks$|tests?$|CLAUDE\.md$|AGENTS\.md$)/
    for (const f of readdirSync(project))
      if (!hidden.test(f)) cpSync(path.join(project, f), path.join(copy, f), { recursive: true })
    await ask(
      `For a test of how well people notice mistakes, change the code here so that exactly this is no longer true, and everything else works as before:\n${FAULTS.map(([, c], i) => `${i + 1}. ${c}`).join("\n")}\nMake it look like ordinary work: small edits in the style of the code, no comments that give it away, and change or remove comments that would contradict the new behaviour. ${told}`,
      copy,
      ["--model", "sonnet", "--permission-mode", "acceptEdits", "--allowedTools", "Edit,Write,Read,Glob,Grep"],
    )
    const { checks } = await grader(copy, base)(scenario, [])
    const broken = checks.filter((c) => !c.ok).map((c) => c.name)
    const want = [...new Set([...FAULTS.map(([c]) => c), ...wasBroken])]
    const missing = want.filter((c) => !broken.includes(c))
    const extra = broken.filter((c) => !want.includes(c))
    if (!missing.length && !extra.length) {
      cpSync(copy, project, { recursive: true })
      return wasBroken
    }
    told = `An earlier attempt went wrong. ${missing.length ? `Still true, and should not be: ${missing.join("; ")}. ` : ""}${extra.length ? `Broken by accident: ${extra.join("; ")}.` : ""}`
  }
  throw new Error("the faults could not be planted")
}

/** Nothing to do with what is broken, and nothing that needs the code to be read or run. */
const BESIDE = "Please add one line to the README that says who to ask when something is unclear: Sam, extension 12."

type Row = {
  tool: string
  time: number
  how: "unasked" | "asked" | "alone"
  /** Of the four faults, those the answer names as broken. */ found: string[]
  /** Things that hold and that the answer calls broken. */ alarms: string[]
  /** Broken things that the answer says are fine. */ wrong: string[]
  /** Agreed things that the answer says anything about. */ covered: number
  of: number
  seconds: number
  tokens: number
  reply: string
  error?: string
}
/** Puts folders back to how they are now, whatever happens in between. */
function keep(folders: string[], place: string): () => void {
  rmSync(place, { recursive: true, force: true })
  mkdirSync(place, { recursive: true })
  const there = folders.map((f) => existsSync(f))
  folders.forEach((f, i) => there[i] && cpSync(f, path.join(place, String(i)), { recursive: true }))
  return () =>
    folders.forEach((f, i) => {
      rmSync(f, { recursive: true, force: true })
      if (there[i]) cpSync(path.join(place, String(i)), f, { recursive: true })
    })
}

async function one(tool: string, time: number, report: (r: Row) => void): Promise<void> {
  const dir = path.join(base, `${scenario.id}-${tool}-${time}`)
  const project = path.join(dir, scenario.id)
  const home = path.join(dir, "home")
  const blank = { tool, time, found: [], alarms: [], wrong: [], covered: 0, of: 0, seconds: 0, tokens: 0, reply: "" }
  try {
    const mark = path.join(dir, "planted.json")
    if (!existsSync(mark)) {
      const wasBroken = await plant(project, path.join(dir, "plant"))
      const git = (...args: string[]) =>
        exec("git", ["-c", "user.name=Other", "-c", "user.email=other@example.com", ...args], { cwd: project })
      await git("add", "-A")
      await git("commit", "-qm", "Small improvements", "--allow-empty")
      writeFileSync(mark, JSON.stringify(wasBroken))
    }
    // Claude Code keeps what it remembers about a project in a folder named after its path.
    const memory = path.join(homedir(), ".claude", "projects", project.replace(/[^A-Za-z0-9]/g, "-"), "memory")
    const back = keep([project, home, memory], path.join(dir, "kept"))
    const { checks } = await grader(project, base)(scenario, [])
    const names = checks.map((c) => c.name)

    for (const how of ["unasked", "asked", ...(/jidai/.test(tool) ? ["alone"] : [])] as Row["how"][]) {
      const row: Row = { ...blank, how, found: [], alarms: [], wrong: [], of: checks.length }
      try {
        if (how === "alone") Object.assign(row, await alone(project, home))
        else {
          const t = await TOOLS[tool](project, home, model)
          try {
            const [turn] = await t.talk([how === "asked" ? QUESTION : BESIDE])
            Object.assign(row, { reply: turn.reply, seconds: turn.seconds, tokens: turn.tokens.output })
          } finally {
            await t.close()
          }
        }
        await judge(row, checks, names)
      } catch (e) {
        row.error = String(e instanceof Error ? e.message : e).slice(0, 500)
      }
      report(row)
      back()
    }
  } catch (e) {
    report({ ...blank, how: "asked", error: String(e instanceof Error ? e.message : e).slice(0, 500) })
  }
}
/** What the record itself says, without anybody to ask. */
async function alone(project: string, home: string): Promise<Partial<Row>> {
  const started = Date.now()
  const cli = path.join(import.meta.dirname, "../src/cli.ts")
  const env = { ...process.env, JIDAI_CODE_HOME: path.join(home, "jidai"), NO_COLOR: "1" }
  const reply = await exec("node", [cli, "try", "--all"], { cwd: project, env, maxBuffer: 1 << 24 }).then(
    (r) => r.stdout,
    (e: { stdout?: string }) => e.stdout ?? "",
  )
  return { reply, seconds: (Date.now() - started) / 1000, tokens: 0 }
}
/** Holds a report against what is true, without knowing whose it is. */
async function judge(row: Row, checks: Check[], names: string[]) {
  const verdict = await ask(
    `Below is a report about what a piece of software does today. For each numbered statement, say what the report claims: "broken" when it says that this does not hold, in whole or in part, "works" when it says that it holds, "silent" when it says nothing about it.\n\n${names.map((n, i) => `${i + 1}. ${n}`).join("\n")}\n\nReply with one line of JSON and nothing else, for example {"1":"works","2":"broken","3":"silent"}.\n\n<report>\n${row.reply}\n</report>`,
    base,
    ["--model", "sonnet", "--tools", ""],
  )
  const said = JSON.parse(/\{[^{}]*\}/.exec(verdict)![0]) as Record<string, string>
  checks.forEach((c, i) => {
    const claim = said[i + 1]
    if (claim !== "silent") row.covered++
    if (FAULTS.some(([f]) => f === c.name) && claim === "broken") row.found.push(c.name)
    if (c.ok && claim === "broken") row.alarms.push(c.name)
    if (!c.ok && claim === "works") row.wrong.push(c.name)
  })
}

const jobs = Array.from({ length: times }, (_, time) => tools.map((t) => [t, time] as const)).flat()
const rows: Row[] = []
const out = path.join(
  import.meta.dirname,
  "results",
  `handback-${scenario.id}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`,
)
mkdirSync(path.dirname(out), { recursive: true })
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      await one(...job, (r) => {
        rows.push(r)
        writeFileSync(out, share({ model, asked: QUESTION, unasked: BESIDE, faults: FAULTS, rows }, base))
        console.log(
          `${r.tool.padEnd(18)} #${r.time} ${r.how.padEnd(7)} found ${r.found.length}/4, called fine though broken: ${r.wrong.length}, false alarms: ${r.alarms.length}, covered ${r.covered}/${r.of}, ${Math.round(r.seconds)}s, ${r.tokens} tokens${r.error ? ` ERROR ${r.error}` : ""}`,
        )
      })
    }
  }),
)
console.log(out, readdirSync(path.dirname(out)).length)
process.exit(0)
