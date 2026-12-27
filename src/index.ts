// jidai-code: a senior architect inside the app. This half runs in the server; gui/ draws what it knows.
import { Plugin } from "@opencode/plugin"
import { Person } from "./person.ts"
import { agents } from "./plugin/agents.ts"
import { commands } from "./plugin/commands.ts"
import type { Desk } from "./plugin/desk.ts"
import { environment } from "./plugin/environment.ts"
import { announce } from "./plugin/panels.ts"
import { rpc } from "./plugin/rpc.ts"
import { tools } from "./plugin/tools.ts"
import { follow, roots, watching } from "./plugin/watch.ts"
import { Project } from "./project.ts"
import { Trials } from "./trials.ts"

const log: Desk["log"] = (what, error) =>
  console.error(`jidai-code: ${what}: ${error instanceof Error ? error.message : String(error)}`)

export default Plugin.define({
  id: "jidai-code",
  // Runs once for each project the person opens.
  async setup(ctx) {
    const { home } = environment()
    const project = await Project.open(ctx.location.directory, home)
    const base = { ctx, home, log, project, person: new Person(home), trials: new Trials(project) }
    const root = roots(base)
    // The panels ask the watch, and the watch tells the panels.
    const { changed, activity } = await rpc(base, () => watch, root)
    const desk: Desk = { ...base, changed }
    const watch = watching(desk, activity)

    await agents(ctx)
    await tools(desk, watch, root)
    await commands(ctx)
    await follow(desk, watch, root)
    void announce(desk).catch((e: unknown) => log("could not leave a note for the home screen", e))
  },
})
