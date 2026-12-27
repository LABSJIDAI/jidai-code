// Holds finished projects against the checks as they are now, after a check was found to be unfair.
//
//   node bench/regrade.ts <results.json> <folder of that run> [more pairs...]
//
// Writes the new marks into the results, and keeps the old ones beside them.
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { grader } from "./grade.ts"
import { HOLDOUT } from "./holdout.ts"
import type { Result } from "./run.ts"
import { SCENARIOS } from "./scenarios.ts"

const args = process.argv.slice(2)
for (let i = 0; i + 1 < args.length; i += 2) {
  const [file, base] = [args[i], args[i + 1]]
  const kept = JSON.parse(readFileSync(file, "utf8")) as { results: (Result & { first?: Result["checks"] })[] }
  for (const r of kept.results) {
    const scenario = [...SCENARIOS, HOLDOUT].find((s) => s.id === r.scenario)
    const project = path.join(base, `${r.scenario}-${r.tool}-${r.time}`, r.scenario)
    if (!scenario || !existsSync(project)) continue
    const { checks } = await grader(project, base)(scenario, r.days)
    const good = (all: Result["checks"]) => all.filter((c) => c.ok).length
    console.log(
      `${r.tool.padEnd(18)} #${r.time} ${good(r.checks)} -> ${good(checks)} of ${checks.length}  ${checks
        .filter((c) => !c.ok)
        .map((c) => c.name)
        .join("; ")}`,
    )
    r.first ??= r.checks
    r.checks = checks
  }
  writeFileSync(file, JSON.stringify(kept, null, 1))
}
