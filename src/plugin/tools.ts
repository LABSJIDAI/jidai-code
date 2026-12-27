import type { Entry } from "../notebook.ts"
import { TOOLS } from "../tools/index.ts"
import type { Desk } from "./desk.ts"
import type { Watch } from "../watch.ts"

/** Marks a question of our own tool, which has shown the program: the hook that looks for others leaves it alone. */
export const OWN = "jidai-code"
type Call = { sessionID: string; agent: string; messageID?: string; id?: string }

/** Asks the way the engine asks for a shell command. What reaches outside the project is asked about every time. */
export async function permit(desk: Desk, e: Entry, call: Call) {
  const command = desk.trials.command(e)
  const source =
    call.messageID && call.id ? { source: { type: "tool" as const, messageID: call.messageID, id: call.id } } : {}
  await desk.ctx.permission.assert({
    sessionID: call.sessionID,
    agent: call.agent,
    action: e.touches ? "trial" : "shell",
    resources: [e.touches ? `${command} (${e.touches})` : command],
    metadata: { [OWN]: true },
    ...source,
  } as never)
}

/** Gives the tools to the engine's agents. */
export async function tools(desk: Desk, watch: Watch, rootOf: (id: string) => Promise<string>) {
  const { project, person, trials, changed } = desk
  await desk.ctx.tool.transform((all) => {
    for (const { name, description, input, run } of TOOLS)
      all.add({
        name,
        options: { codemode: false },
        description,
        input,
        execute: async (raw: unknown, context: unknown) => {
          const call = context as Call
          const root = await rootOf(call.sessionID)
          const ledger = await watch.ledger(root)
          // Edits that arrive while it is being tried are not in what is tried.
          const { seq } = ledger
          const content = await run(
            {
              project,
              person,
              trials,
              changed,
              permit: (e) => permit(desk, e, call),
              base: async () => ledger.base ?? null,
              tried: (e) => watch.tried(root, [e], seq),
              dropped: (e, how, left) => watch.dropped(root, e, how, left),
              agreeing: () => "",
              allowing: () => "The person can read it and allow it in the Account, in the project panel.",
            },
            raw as never,
          )
          return { content }
        },
      } as never)
  })
}
