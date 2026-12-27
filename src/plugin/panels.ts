import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { isProject } from "../atlas/scan.ts"
import type { Entry } from "../notebook.ts"
import type { Project } from "../project.ts"
import { failed, type Trials } from "../trials.ts"

/** A project as the home screen lists it, without opening it. */
export type Known = {
  name: string
  root: string
  seen: number
  overview: string
  threads: { id: string; title: string; summary: string; updated: string }[]
  /** Promises that were not kept when they were last tried, or can't be tried any more: what came out, or why not. */
  failing: { id: string; title: string; tried: string; got: string; stuck?: string }[]
  /** Promises that were kept when they were last tried, and rest on code that changed since. A press on a button can try them. */
  due: { id: string; title: string }[]
  risks: number
  decisions: number
  parts: number
}

const FILE = "project.json"

/** Leaves a note of this project for the home screen, which shows what is open in all of them. */
export async function announce({ project: { notebook, root }, trials }: { project: Project; trials: Trials }) {
  if (!isProject(root)) return
  const all = notebook.list()
  const active = (kind: Entry["kind"]) => all.filter((e) => e.kind === kind && e.status === "active")
  const standing = await trials.standing(active("promise"))
  const known: Known = {
    name: path.basename(root),
    root,
    seen: Date.now(),
    overview: notebook.overview().split("\n")[0].slice(0, 240),
    threads: active("thread")
      .slice(0, 12)
      .map(({ id, title, summary, updated }) => ({ id, title, summary, updated })),
    failing: active("promise").flatMap(({ id, title }) => {
      const now = standing.get(id)!
      if (now.state === "stuck") return [{ id, title, tried: "", got: "", stuck: now.note }]
      const bad = failed(now) && now.cases.find((c) => !c.ok)
      return bad ? [{ id, title, tried: bad.tried, got: bad.got }] : []
    }),
    due: active("promise")
      .filter(({ id }) => {
        const now = standing.get(id)!
        return now.state === "moved" && now.allowed && !failed(now)
      })
      .map(({ id, title }) => ({ id, title })),
    risks: active("risk").length,
    decisions: active("decision").length,
    parts: active("part").length,
  }
  mkdirSync(notebook.cacheDir, { recursive: true })
  writeFileSync(path.join(notebook.cacheDir, FILE), JSON.stringify(known))
}

/** The projects this person has worked on with Jidai and that still exist, the latest first. */
export function projects(home: string): Known[] {
  const dir = path.join(home, "projects")
  const names = existsSync(dir) ? readdirSync(dir) : []
  const read = (name: string): Known[] => {
    try {
      const known = JSON.parse(readFileSync(path.join(dir, name, FILE), "utf8")) as Known
      return existsSync(known.root) ? [{ ...known, failing: known.failing ?? [], due: known.due ?? [] }] : []
    } catch {
      return [] // Never announced, or half written: it returns when the project is next opened.
    }
  }
  return names.flatMap(read).sort((a, b) => b.seen - a.seen)
}
