import type { Plugin } from "@opencode/plugin"
import type { Person } from "../person.ts"
import type { Project } from "../project.ts"
import type { Trials } from "../trials.ts"

export type Context = Parameters<Parameters<typeof Plugin.define>[0]["setup"]>[0]

/** What the parts of the plugin share while one project is open. */
export type Desk = {
  ctx: Context
  project: Project
  person: Person
  trials: Trials
  /** Where Jidai keeps what it knows, across projects. */
  home: string
  /** Tells the panels that something they show has changed. */
  changed: (what: "map" | "notebook" | "evidence" | "promises" | "trust", sessionID?: string) => Promise<void>
  log: (what: string, error: unknown) => void
}

export const AGENT = "jidai"
/** The agents that work with the notebook; any other agent the person picks is left alone. */
export const OURS = new Set([AGENT, "critic", "surveyor", "inspector"])

/** A tool's input as named fields, whatever the model sent. */
export const fields = (input: unknown): Record<string, unknown> =>
  input && typeof input === "object" ? (input as Record<string, unknown>) : {}
