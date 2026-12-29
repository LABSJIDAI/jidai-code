// What the commit history says that the code does not: what changes often, and what changes together.
import { git } from "../git.ts"

export type History = {
  commits: number
  since: number | null
  /** Commits touching the file. */ touched: Map<string, number>
  churn: Map<string, number>
  last: Map<string, number>
  /** Files of each ordinary commit, newest first. */ sets: string[][]
  authors: Map<string, Set<string>>
}

export async function history(root: string, limit = 2500): Promise<History> {
  const h: History = {
    commits: 0,
    since: null,
    touched: new Map(),
    churn: new Map(),
    last: new Map(),
    sets: [],
    authors: new Map(),
  }
  const text = await git(root, [
    "log",
    "--no-merges",
    "--no-renames",
    "--numstat",
    `-n${limit}`,
    "--since=18 months ago",
    "--format=%x01%at%x09%aN",
  ]).catch(() => "")
  for (const block of text.split("\x01")) {
    if (!block.trim()) continue
    const [head, ...rows] = block.split("\n"),
      [at, author] = head.split("\t"),
      time = Number(at) * 1000,
      files: string[] = []
    for (const r of rows) {
      const [a, d, f] = r.split("\t")
      if (!f) continue
      files.push(f)
      h.touched.set(f, (h.touched.get(f) ?? 0) + 1)
      h.churn.set(f, (h.churn.get(f) ?? 0) + (Number(a) || 0) + (Number(d) || 0))
      if (!h.last.has(f)) h.last.set(f, time)
      const s = h.authors.get(f)
      if (s) s.add(author)
      else h.authors.set(f, new Set([author]))
    }
    h.commits++
    h.since = time
    // A commit that touches a hundred files is a rename or a format run and says nothing about what belongs together.
    if (files.length > 1 && files.length <= 40) h.sets.push(files)
  }
  return h
}

/** Files that tend to change in the same commit as this one, with how often: a hidden dependency when no import explains it. */
export function together(h: History, file: string, min = 4): { file: string; times: number; share: number }[] {
  const own = h.sets.filter((s) => s.includes(file)),
    count = new Map<string, number>()
  for (const s of own) for (const f of s) if (f !== file) count.set(f, (count.get(f) ?? 0) + 1)
  return [...count]
    .filter(([, n]) => n >= min && n / own.length >= 0.35)
    .map(([f, n]) => ({ file: f, times: n, share: n / own.length }))
    .sort((a, b) => b.share - a.share)
}
