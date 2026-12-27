import { readFileSync } from "node:fs"
import path from "node:path"
import { AGENT, type Context } from "./desk.ts"

const prompt = (name: string) =>
  readFileSync(path.join(import.meta.dirname, "..", "prompts", `${name}.md`), "utf8").trim()

type Rule = { action: string; resource: string; effect: "allow" | "deny" }
const deny = (action: string): Rule => ({ action, resource: "*", effect: "deny" })

/** Jidai, who the person talks to, and the three colleagues it can send off on their own. */
export async function agents(ctx: Context) {
  await ctx.agent.transform((all) => {
    all.update(AGENT, (a) => {
      a.name = "Jidai" as typeof a.name
      a.description =
        "Senior architect and engineer who knows this project. Talks it through, decides with you, builds it, and shows the evidence."
      a.mode = "primary"
      a.color = "#7F9FF7" as typeof a.color
      // Added to the engine's own prompt, which teaches the tools, instead of replacing it.
      a.instructions = prompt("jidai")
      a.permissions.push({ action: "question", resource: "*", effect: "allow" })
    })
    all.update("critic", (a) => {
      a.name = "Critic" as typeof a.name
      a.description =
        "Independent second opinion. Tries to prove a change or a design wrong, by reading the code and running things. Give it the goal and where to look, not your conclusion."
      a.mode = "subagent"
      a.system = prompt("critic")
      a.permissions.push(deny("edit"), deny("remember"), deny("question"))
    })
    all.update("surveyor", (a) => {
      a.name = "Surveyor" as typeof a.name
      a.description =
        "Studies one part of the codebase and writes what matters about it into the notebook. Give it one path. Run several at once to learn a whole project."
      a.mode = "subagent"
      a.system = prompt("surveyor")
      a.permissions.push(deny("edit"), deny("question"))
    })
    all.update("inspector", (a) => {
      a.name = "Inspector" as typeof a.name
      a.description =
        "Uses the software the way its users will and writes down what really happens, for the person to judge. Give it the person's own words and where to look, not your conclusion. For something larger that is finished and handles money, sign-in, personal data or deletion, or when the person asks. Not for a small change."
      a.mode = "subagent"
      a.system = prompt("inspector")
      a.permissions.push(deny("edit"), deny("remember"), deny("question"))
    })
    all.default(AGENT)
  })
}
