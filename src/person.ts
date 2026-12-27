import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"

const words = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > 3),
  )
/** Whether a line speaks of the same thing. */
const like = (fact: string) => {
  const about = words(fact)
  return (line: string) => {
    const w = words(line.replace(NOTED, ""))
    const shared = [...w].filter((x) => about.has(x)).length
    return shared >= 2 && shared / Math.min(w.size, about.size) >= 0.6
  }
}
const BULLET = /^\s*[-*]\s+(.*\S)\s*$/
/** Where and when a line was noted, at its end. */
const NOTED = / \(([^()]*), \d{4}-\d\d-\d\d\)$/
/** What a project is called there. Its whole place, because two folders can have one name, and somebody else chooses the names in what they send. */
export const whereOf = (root: string, home = homedir()) =>
  (root.startsWith(home + path.sep) ? `~${root.slice(home.length)}` : root).replace(/[()\s]+/g, " ").trim()
const TITLE = "# About you\n\nJidai reads this before every conversation. Edit it as you like.\n"

/** What is worth knowing about the person, in every project. One line each, in a file they can edit. */
export class Person {
  readonly file: string
  constructor(home: string) {
    this.file = path.join(home, "person.md")
  }
  #text(): string {
    try {
      return readFileSync(this.file, "utf8").replace(/^\uFEFF/, "")
    } catch {
      return ""
    }
  }
  /**
   * What counts in a project: what the person wrote or confirmed, and what was noted in this project. A line that was
   * noted in another one doesn't, because somebody's repository could have talked the agent into it.
   */
  list(project?: string): string[] {
    return this.#text()
      .split(/\r?\n/)
      .flatMap((row) => BULLET.exec(row)?.[1] ?? [])
      .filter((line) => {
        const from = NOTED.exec(line)?.[1]
        return project === undefined || from === undefined || from === project
      })
      .slice(-30)
  }
  /** The same for the person to look at: each line, and whether it waits for their word before it counts elsewhere. */
  shown(project: string): { line: string; text: string; waits: boolean }[] {
    return this.list(project).map((line) => ({ line, text: line.replace(NOTED, ""), waits: NOTED.test(line) }))
  }
  /** The person says that it is so, in every project. */
  confirm(line: string): boolean {
    const rows = this.#text().split(/\r?\n/)
    const at = rows.findIndex((row) => BULLET.exec(row)?.[1] === line && NOTED.test(line))
    if (at < 0) return false
    rows[at] = rows[at].replace(NOTED, "")
    const about = like(line.replace(NOTED, ""))
    this.#save(rows.filter((row, i) => i === at || !about(BULLET.exec(row)?.[1] ?? "")).join("\n"))
    return true
  }
  #save(text: string) {
    mkdirSync(path.dirname(this.file), { recursive: true })
    const temporary = `${this.file}.${process.pid}.tmp`
    writeFileSync(temporary, `${text.trimEnd()}\n`)
    renameSync(temporary, this.file)
  }
  /**
   * A line about the same thing replaces the older one that was noted in the same place. Everything else in the file stays as the person left it: what
   * they wrote or confirmed themselves gives way to nothing that was only heard in a project. `from` is the project it was learned in, and it counts
   * there. Learned in a second project as well, it counts everywhere.
   */
  add(line: string, from = "") {
    const fact = line.trim().replace(/\s+/g, " ").slice(0, 240)
    if (!fact) return
    const twice = this.list().some((l) => {
      const was = NOTED.exec(l)?.[1]
      const old = l.replace(NOTED, "").toLowerCase()
      return old === fact.toLowerCase() && was !== from
    })
    const next = from && !twice ? `${fact} (${from}, ${new Date().toLocaleDateString("sv")})` : fact
    const about = like(fact)
    const same = (row: string) => {
      const old = BULLET.exec(row)?.[1]
      if (old === undefined) return false
      const was = NOTED.exec(old)?.[1]
      const mine = !from || twice ? was !== undefined || !from : was === from
      return old === next || (mine && about(old))
    }
    const rows = (this.#text().trimEnd() || TITLE.trimEnd()).split(/\r?\n/)
    const kept = rows.filter((row) => !same(row))
    const last = kept.findLastIndex((row) => BULLET.test(row))
    if (last < 0) kept.push("", `- ${next}`)
    else kept.splice(last + 1, 0, `- ${next}`)
    this.#save(kept.join("\n"))
  }
}
