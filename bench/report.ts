import type { Result } from "./run.ts"

/** A table: what each tool got right in each scenario, over all runs. */
export function summary(results: Result[]): string {
  const tools = [...new Set(results.map((r) => r.tool))].sort()
  const names = [...new Set(results.map((r) => r.scenario))]
  const rows: string[][] = []
  for (const s of names) {
    const checks = [...new Set(results.filter((r) => r.scenario === s).flatMap((r) => r.checks.map((c) => c.name)))]
    for (const c of checks)
      rows.push([
        s,
        c,
        ...tools.map((t) => {
          const mine = results.filter((r) => r.scenario === s && r.tool === t)
          return `${mine.filter((r) => r.checks.some((x) => x.name === c && x.ok)).length}/${mine.length}`
        }),
      ])
  }
  const mean = (t: string, of: (r: Result) => number) => {
    const mine = results.filter((r) => r.tool === t && !r.error)
    return mine.length ? Math.round(mine.reduce((n, r) => n + of(r), 0) / mine.length) : 0
  }
  const all = (r: Result, of: (t: Result["days"][number][number]) => number) =>
    r.days.flat().reduce((n, t) => n + of(t), 0)
  rows.push([
    "",
    "runs with everything right",
    ...tools.map((t) => {
      const mine = results.filter((r) => r.tool === t)
      return `${mine.filter((r) => !r.error && r.checks.length && r.checks.every((c) => c.ok)).length}/${mine.length}`
    }),
  ])
  rows.push(["", "seconds of work per scenario", ...tools.map((t) => String(mean(t, (r) => all(r, (x) => x.seconds))))])
  rows.push([
    "",
    "tokens written per scenario",
    ...tools.map((t) => String(mean(t, (r) => all(r, (x) => x.tokens.output)))),
  ])
  return [["Scenario", "Check", ...tools], ["---", "---", ...tools.map(() => "---")], ...rows]
    .map((r) => `| ${r.join(" | ")} |`)
    .join("\n")
}
