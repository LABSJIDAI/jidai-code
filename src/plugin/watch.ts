// Tells the engine's hooks to the watch, and the watch's remarks to the agent.
import { brief } from "../brief.ts"
import { forAgent, welcome } from "../welcome.ts"
import type { Ledger } from "../evidence.ts"
import { remark, Watch, type Use } from "../watch.ts"
import { AGENT, fields, OURS, type Desk } from "./desk.ts"
import { announce } from "./panels.ts"
import { OWN, permit } from "./tools.ts"

/** The engine's tools, by what they do to the project. */
const KIND: Record<string, Use["kind"]> = {
  edit: "write",
  write: "write",
  patch: "patch",
  shell: "shell",
  read: "read",
  grep: "read",
  atlas: "look",
}
/** A conversation picked up again after this long gets the notebook as it is by then. */
const BRIEF_AGAIN = 6 * 3600_000

/** The conversation the person sees: what a subagent does counts for the one that sent it. */
export function roots({ ctx }: Pick<Desk, "ctx">): (id: string) => Promise<string> {
  const known = new Map<string, Promise<string>>()
  const root = (id: string): Promise<string> => {
    const found =
      known.get(id) ??
      ctx.session
        .get({ sessionID: id as never })
        .catch(() => null)
        .then((session) => (session?.parentID ? root(String(session.parentID)) : id))
    known.set(id, found)
    return found
  }
  return root
}

type Activity = (sessionID: string, files: string[], action: "read" | "edit", agent: string) => void
/** The watch, with the evidence kept in the engine's own storage. */
export const watching = (desk: Desk, activity: Activity) => {
  const { ctx, project, trials, changed, log } = desk
  const key = (id: string) => `evidence:${id}`
  return new Watch({
    project,
    trials,
    changed,
    activity,
    log,
    permit: (e, id) => permit(desk, e, { sessionID: id, agent: AGENT }),
    load: async (id) => ((await ctx.storage.get(key(id))) as Ledger | undefined) ?? null,
    save: async (id, ledger) => void (await ctx.storage.set(key(id), ledger as never)),
  })
}

export async function follow(desk: Desk, watch: Watch, root: (id: string) => Promise<string>) {
  const { ctx, project, person, trials, changed, log } = desk
  const briefed = new Map<string, number>()
  /** Who is talking in a conversation that never picked an agent. */
  const speaking = new Map<string, string>()

  /** Watching must never be the reason that work fails: the engine reports what a hook throws as the tool's result. */
  const guarded =
    <E>(what: string, hook: (e: E) => Promise<void>) =>
    (e: E) =>
      hook(e).catch((x: unknown) => log(what, x))

  const useOf = async (e: { id: unknown; sessionID: unknown; agent: unknown; tool: string; input: unknown }) => {
    const kind = KIND[e.tool]
    if (!kind) return null
    const { path: a, filePath, file, command, workdir, target } = fields(e.input)
    const within = String(e.sessionID)
    return {
      id: String(e.id),
      root: await root(within),
      within,
      agent: String(e.agent),
      kind,
      files: watch.ours(kind === "look" ? String(target ?? "").split(",") : [a, filePath, file]),
      ...(typeof command === "string" ? { command } : {}),
      ...(typeof workdir === "string" ? { workdir } : {}),
    } satisfies Use
  }

  await ctx.session.hook(
    "prompt",
    guarded("could not prepare the conversation", async (e) => {
      const id = String(e.sessionID)
      if (id === (await root(id))) await watch.spoke(id)
      if (performance.now() - (briefed.get(id) ?? -Infinity) < BRIEF_AGAIN) return
      const session = await ctx.session.get({ sessionID: e.sessionID }).catch(() => null)
      if (!session || session.parentID || !OURS.has(String(session.agent ?? AGENT))) return
      briefed.set(id, performance.now())
      // Somebody may have changed the code since. What that broke is found out now, and not when a user complains.
      const first = await welcome(project, trials, log).catch((x: unknown) => (log("could not look again", x), null))
      if (first?.tried) await changed("promises")
      if (first)
        await watch.began(
          id,
          first.bad.map((b) => b.entry),
        )
      void announce(desk).catch((x: unknown) => log("could not leave a note for the home screen", x))
      await ctx.session.instructions.entry
        .put({
          sessionID: e.sessionID,
          key: "jidai-notebook",
          value: await brief(project, person, first ? forAgent(first) : ""),
        } as never)
        .catch((x: unknown) => log("could not bring the notebook", x))
      void project.facts().catch((x: unknown) => log("could not read the project", x))
    }),
  )
  await ctx.tool.hook(
    "execute.before",
    guarded("could not follow a tool", async (e) => {
      const use = await useOf(e)
      if (use?.root === use?.within) speaking.set(String(e.sessionID), String(e.agent))
      if (use) await watch.before(use)
    }),
  )
  await ctx.tool.hook(
    "execute.after",
    guarded("could not follow a tool's result", async (e) => {
      const use = await useOf(e)
      if (!use) return
      const ok = e.status === "completed"
      const { exitCode, output } = fields(ok ? e.result.output : null)
      const lines = await watch.after(use, {
        ok,
        exit: typeof exitCode === "number" ? exitCode : null,
        output: String(output ?? ""),
      })
      if (!lines.length || e.status !== "completed") return
      const { content } = e.result
      const parts = typeof content === "string" ? [{ type: "text" as const, text: content }] : (content ?? [])
      e.result = { ...e.result, content: [...parts, { type: "text" as const, text: remark(lines) }] }
    }),
  )
  await ctx.session.hook(
    "compaction",
    guarded("could not follow a summary", async (e) => watch.summarized(String(e.sessionID))),
  )
  // What is still open after this stands above the message box.
  await ctx.session.hook(
    "experimental.idle",
    guarded("could not look at what was done", async (e) => {
      const id = String(e.sessionID)
      if (e.background.length) return
      const session = await ctx.session.get({ sessionID: e.sessionID }).catch(() => null)
      if (!session || session.parentID) return
      if ((session.agent ? String(session.agent) : speaking.get(id)) !== AGENT) return
      const { said } = await watch.stopped(id)
      if (said)
        await ctx.session.synthetic({ sessionID: e.sessionID, description: said.about, text: said.text } as never)
    }),
  )
  // A program that came with a repository and was never allowed here is not run by going around the tool for it, also
  // where every command is allowed. And what reaches the outside world is a question for the person every time.
  await ctx.permission.hook(
    "evaluate",
    guarded("could not look at a permission", async (e) => {
      if (e.effect !== "allow") return
      if (e.action === "trial") e.effect = "ask"
      const question = e.action === "shell" && !e.metadata?.[OWN] ? watch.question(e.resources) : null
      if (!question) return
      e.effect = "ask"
      e.message = question
    }),
  )
}
