import { unmarked } from "../plain.ts"
import { text, type Host, type Tool } from "./tool.ts"

type AtlasInput = { view: "overview" | "part" | "file" | "impact" | "route" | "note"; target?: string; to?: string }

/** How the project fits together. */
export const atlasTool: Tool = {
  name: "atlas",
  description:
    "Answers how this project fits together, computed from its code, history and the notebook. Views: `overview` (its parts and how they depend on each other), `part` (a folder: what is inside, what it uses, who uses it), `file` (one file's users, tests and history), `impact` (what a change to these paths can reach, and the tests that exercise it), `route` (the chain of imports from one place to another), `note` (a notebook entry in full, a promise with the program that tries it; `promises` as the target lists what is promised). Fast, even on very large projects. Reach for it first when the question is where something lives, how things are connected, or what would be affected; then read the files it points to.",
  input: {
    type: "object",
    additionalProperties: false,
    required: ["view"],
    properties: {
      view: { type: "string", enum: ["overview", "part", "file", "impact", "route", "note"] },
      target: text(
        "A path relative to the project, or the name of a note. For `impact`, several paths separated by commas.",
      ),
      to: text("For `route`: where the chain should end."),
    },
  },
  // What notes say can't pass for a word of ours. A program is shown as it is.
  run: async (host, input) => {
    const said = await atlas(host, input as AtlasInput)
    return typeof said === "string" ? unmarked(said) : unmarked(said.about) + said.program
  },
}

async function atlas(host: Host, { view, target = "", to = "" }: AtlasInput): Promise<string | Full> {
  const { project } = host
  if (view !== "overview" && !target.trim()) return `\`${view}\` needs a target.`
  switch (view) {
    case "overview":
      return project.overview()
    case "part":
      return project.part(target)
    case "file":
      return project.file(target)
    case "impact": {
      const paths = target.split(",").map((t) => t.trim())
      return (await project.impact(paths.filter(Boolean))).text
    }
    case "route":
      return to.trim() ? project.route(target, to) : "`route` needs `to` as well."
    case "note":
      return note(host, target)
  }
}

type Full = { about: string; program: string }
async function note({ project }: Host, target: string): Promise<string | Full> {
  const want = target.trim().toLowerCase()
  const all = project.notebook.list()
  if (/^promises?$/.test(want)) {
    const promised = all.filter((e) => e.kind === "promise" && (e.status === "active" || e.status === "proposed"))
    if (!promised.length) return "Nothing is promised yet."
    return promised
      .map((e) => `- ${e.title} (${e.id}${e.status === "proposed" ? ", suggested" : ""}): ${e.paths.join(", ")}`)
      .join("\n")
  }
  const entry =
    all.find((e) => e.id === want) ??
    all.find((e) => e.title.toLowerCase() === want) ??
    all.find((e) => e.id.includes(want) || e.title.toLowerCase().includes(want))
  if (!entry) {
    const names = all.slice(0, 40).map((e) => e.id)
    return `No note matches "${target}". ${names.length ? `There ${all.length === 1 ? "is" : "are"} ${all.length}: ${names.join(", ")}.` : "The notebook is empty."}`
  }
  const program = entry.kind === "promise" ? project.notebook.program(entry) : null
  const dates = `written ${entry.created}${entry.updated !== entry.created ? `, updated ${entry.updated}` : ""}`
  const about = [
    `# ${entry.title}`,
    `${entry.kind} ${entry.id}, ${entry.status}, ${dates}${await project.staleness(entry)}`,
    ...(entry.paths.length ? [`About: ${entry.paths.join(", ")}`] : []),
    `\n${entry.summary}`,
    ...(entry.body ? [`\n${entry.body}`] : []),
    ...(entry.revisit ? [`\nReopen if: ${entry.revisit}`] : []),
  ].join("\n")
  return { about, program: program ? `\n\nThe program that tries it, for ${entry.with}:\n\n${program.text}` : "" }
}
