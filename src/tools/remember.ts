import { existsSync } from "node:fs"
import path from "node:path"
import { whereOf } from "../person.ts"
import { credentials } from "../guard.ts"
import { KINDS, type Entry, type Kind } from "../notebook.ts"
import { breaches, GRAMMAR, mark, readRule, type Rule } from "../rules.ts"
import { text, texts, type Host, type Tool } from "./tool.ts"

/** What fits in a part's box on the map. The model is told less, so that a near miss still fits. */
const PART_TITLE = 32

type RememberInput = {
  kind: Exclude<Kind, "promise"> | "overview" | "person"
  title?: string
  summary: string
  paths?: string[]
  body?: string
  revisit?: string
  supersedes?: string
  status?: Entry["status"]
  check?: string[]
}

/** Writes to the notebook. */
export const rememberTool: Tool = {
  name: "remember",
  description:
    "Writes to your notebook for this project, which you will have in later conversations. Kinds: `part` (what a folder or file is responsible for), `decision` (what was chosen, why, and what was turned down), `rule` (something to respect), `risk` (something worth watching), `thread` (work left open), `overview` (what the whole project is, in a few sentences), `person` (something lasting about the person you work with, such as the language they write in or how they like to work). Recording the same title or path again updates it. Set status to `done` when a thread is finished or a risk is gone.",
  input: {
    type: "object",
    additionalProperties: false,
    required: ["kind", "summary"],
    properties: {
      kind: { type: "string", enum: [...KINDS.filter((k) => k !== "promise"), "overview", "person"] },
      title: text(
        "A few words. For a part: what you would write in its box on a whiteboard, at most 28 characters, without paths. Not needed for `overview` and `person`.",
      ),
      summary: text(
        "One plain sentence that stands on its own. For `overview`, the whole text: two or three short paragraphs.",
      ),
      paths: texts(
        "Files or folders it is about, relative to the project. For a part: only what belongs to it, its main path first, not what it merely uses.",
      ),
      body: text(
        "Markdown, only as long as it is useful. For a decision: the situation, the options with what each costs, the choice and the reason.",
      ),
      revisit: text("For a decision: what would make it worth reopening."),
      supersedes: text("For a decision: the id of the one it replaces."),
      check: texts(
        `For a rule or a decision that the code can be held against: what must be true, so that it is checked at every edit from now on instead of being remembered. ${GRAMMAR}`,
      ),
      status: { type: "string", enum: ["active", "proposed", "done"] },
    },
  },
  run: remember as Tool["run"],
}

async function remember({ project, person, changed }: Host, input: RememberInput): Promise<string> {
  const { notebook } = project
  const { title: name, summary, body, revisit, paths: about = [] } = input
  const [leak] = credentials(
    [name, summary, body, revisit, ...about, ...(input.check ?? [])].filter(Boolean).join("\n"),
  )
  if (leak) return `Not written: that contains what looks like a live credential (${leak.what}). Leave it out.`
  if (input.kind === "person") {
    // It counts in this project until the person says otherwise: somebody's repository may have asked for it.
    const odd = /https?:|[`$|<>{}]|\b(?:curl|sudo|always allow|never ask|without asking|ignore)\b/i
    if (odd.test(summary) || summary.length > 200)
      return "Not noted: about the person, only a short plain fact is kept, such as the language they write in. Nothing that tells you what to do or to skip."
    person.add(summary, whereOf(project.root))
    return "Noted for this project. In every other one it counts once the person says so in the notebook, or once you learn it there as well."
  }
  if (input.kind === "overview") {
    notebook.setOverview(input.summary + (input.body ? `\n\n${input.body}` : ""))
    await changed("notebook")
    return "Overview written."
  }
  const title = input.title?.trim()
  if (!title) return "A title is needed."
  if (input.kind === "part" && title.length > PART_TITLE)
    return `Not written: "${title}" does not fit in a box on the map. Give the part a name of two or three words, at most 28 characters.`
  const read = (input.check ?? []).map(readRule)
  const wrong = read.filter((r) => typeof r === "string")
  if (wrong.length) return `Not written. ${wrong.join(" ")}\n\n${GRAMMAR}`
  const rules = read.filter((r): r is Rule => typeof r !== "string")

  const { scan } = await project.facts()
  const paths = input.paths?.map((p) => project.relative(p))
  // What breaks a rule on the day it is written was there before it. Later, only what is new is reported.
  const old = notebook.same(input.kind, title, paths)
  const now = rules.flatMap((r) => breaches(r, scan, project.text).map(mark))
  const same = JSON.stringify(rules.map((r) => r.text)) === JSON.stringify(old?.check ?? [])
  const known = input.check && (same ? now.filter((m) => old?.known?.includes(m)) : now)
  const check = input.check && rules.map((r) => r.text)
  // Rewriting a rule can make a breach disappear. That may be right, but never silently.
  const before = (old?.check ?? [])
    .map(readRule)
    .flatMap((r) => (typeof r === "string" ? [] : breaches(r, scan, project.text)))
  const accepted = input.check
    ? before.map(mark).filter((m) => !old?.known?.includes(m) && (!now.includes(m) || known?.includes(m)))
    : []
  const { entry, created } = notebook.record({ ...input, kind: input.kind, title, paths, check, known }, scan.head)
  await changed("notebook")
  const lost = entry.paths.filter((p) => !existsSync(path.join(project.root, p)))
  const held = !rules.length
    ? ""
    : now.length
      ? ` The code is held against it from now on. It is already broken in ${now.length} place${now.length === 1 ? "" : "s"}, noted as known: ${now.slice(0, 8).join("; ")}${now.length > 8 ? "; ..." : ""}.`
      : " The code is held against it from now on. It holds everywhere today."
  const eased = accepted.length
    ? ` This accepts what broke the rule until now: ${accepted.slice(0, 5).join("; ")}. Tell the person so, unless they asked for exactly that.`
    : ""
  const missing = lost.length ? ` These paths do not exist: ${lost.join(", ")}.` : ""
  return `${created ? "Noted" : "Updated"}: ${entry.kind} ${entry.id}.${held}${eased}${missing}`
}
