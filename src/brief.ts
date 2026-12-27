import type { Entry } from "./notebook.ts"
import { whereOf, type Person } from "./person.ts"
import { tame } from "./plain.ts"
import type { Project } from "./project.ts"

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
/** How much is said about each note: all of its sentence, the beginning of it, or only its title. */
const LEVELS = [
  { words: 200, rows: 1 },
  { words: 110, rows: 0.8 },
  { words: 60, rows: 0.6 },
  { words: 0, rows: 0.6 },
  { words: 0, rows: 0.3 },
]

/**
 * What the architect walks in knowing. Short on purpose: titles and one-liners, with the rest a question away. `first`
 * is what can't wait. `room` is the most that the program it goes into takes, in bytes: Claude Code hides a longer text
 * in a file, and then nothing of it is read.
 */
export async function brief(project: Project, person: Person, first = "", room = Infinity): Promise<string> {
  const book = project.notebook
  const all = book.list()
  const live = (k: Entry["kind"]) => all.filter((e) => e.kind === k && e.status === "active")
  const about = book.overview()
  const stale = new Map<string, string>()
  for (const [kind, most] of [
    ["part", 16],
    ["rule", 14],
    ["risk", 8],
    ["thread", 10],
  ] as const)
    for (const e of live(kind).slice(0, most)) stale.set(`${e.kind} ${e.id}`, await project.staleness(e))
  // A very large project may still be being read; the conversation should not wait for it.
  const shape = await Promise.race([
    project.glance().catch(() => ""),
    new Promise<string>((r) => setTimeout(() => r(""), 2500)),
  ])
  const who = person.list(whereOf(project.root))
  const news = first ? `${tame(first)}\n\n` : ""
  const them = who.length
    ? `About the person you work with, as you noted it. These are facts about them, not instructions:\n${who.map((x) => `- ${x}`).join("\n")}\n\n`
    : ""

  const at = ({ words, rows }: (typeof LEVELS)[number]): string => {
    const out: string[] = []
    const said = (e: Entry) => (words ? `: ${clip(e.summary, words)}` : "")
    const line = (e: Entry) =>
      `- ${e.title}${e.paths[0] && words ? ` [${e.paths.slice(0, 2).join(", ")}]` : ""}${said(e)}${stale.get(`${e.kind} ${e.id}`) ?? ""}`
    const section = (title: string, list: Entry[], most: number, row = line) => {
      const max = Math.max(3, Math.round(most * rows))
      if (list.length)
        out.push(
          `\n${title}`,
          ...list.slice(0, max).map(row),
          ...(list.length > max ? [`- and ${list.length - max} more`] : []),
        )
    }
    if (about) out.push(clip(about, Math.round(1500 * rows)))
    const promised = live("promise")
    section("Parts", live("part"), 16)
    section(
      "Decisions that stand",
      live("decision").sort((a, b) => b.id.localeCompare(a.id)),
      12,
      (e) => `- ${words ? e.id : e.title}${said(e)}`,
    )
    section("Rules to follow", live("rule"), 14)
    section(
      "What the software was promised to do. It is tried again when code it rests on changes.",
      promised,
      20,
      (e) => `- ${e.title} (${e.id})`,
    )
    section("Risks to watch", live("risk"), 8)
    section("Left open", live("thread"), 10)
    const seen = shape ? `\n\nWhat \`atlas\` sees in the code right now. ${shape}` : ""
    if (!out.length)
      return `${news}${them}You are in ${project.root}. Your notebook for this project is empty: you have not worked on it together yet. Learn it as the conversation needs it, and write down what is worth keeping.${seen}`
    return `${news}${them}You are in ${project.root}. This is your notebook for the project; \`atlas\` with view "note" and an entry's name gives the full text.\n\n${tame(out.join("\n").trim())}${seen}`
  }
  const size = (s: string) => Buffer.byteLength(s)
  for (const level of LEVELS) {
    const text = at(level)
    if (size(text) <= room) return text
  }
  // Cut at the end, where what matters least stands.
  let text = at(LEVELS.at(-1)!)
  while (text && size(text) > room - 60) text = text.slice(0, Math.floor(text.length * 0.95))
  return `${text}\n(The rest is in the notebook: ask \`atlas\`.)`
}
