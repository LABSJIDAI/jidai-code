import type { Entry } from "../notebook.ts"
import type { Person } from "../person.ts"
import type { Project } from "../project.ts"
import type { Trials } from "../trials.ts"

/** What can make a promise disappear from sight. The person is told when it may not have held. */
export type Drop = "given up" | "replaced" | "program changed" | "files changed"
/** How it stood until then, as far as that is known. Nothing is run to find out: whoever puts a promise away didn't ask for that. */
export type Left = "kept" | "broken" | "untried"

/** What a tool needs from the program it runs in: the app, Claude Code, or a terminal. */
export type Host = {
  project: Project
  person: Person
  trials: Trials
  /** Tells whoever shows it that something has changed. */
  changed: (what: "notebook" | "promises") => Promise<void>
  /** Asks whether a promise's program may run. Throws when it may not, `ForThePerson` when only they can do it. */
  permit: (e: Entry) => Promise<void>
  /** Where the person reads and allows a program that came with the repository. */
  allowing: (e: Entry) => string
  /** The project as it was before the work at hand, to compare with. */
  base: () => Promise<string | null>
  /** Called after a promise was tried. */
  tried: (e: Entry) => Promise<void>
  /** Called when a promise is given up, replaced or tried by another program, with whether it was kept until then. */
  dropped: (e: Entry, how: Drop, left: Left) => Promise<void>
  /** Where the person says that the answers are right. Empty where they see a button for it. */
  agreeing: (e: Entry) => string
}
/** Something that is not for an agent to do. What it wrote down stays, for the person to go on with. */
export class ForThePerson extends Error {}
export type Tool = {
  name: string
  description: string
  input: Record<string, unknown>
  run: (host: Host, input: never) => Promise<string>
}

export const text = (description: string) => ({ type: "string", description })
export const texts = (description: string) => ({ type: "array", items: { type: "string" }, description })
