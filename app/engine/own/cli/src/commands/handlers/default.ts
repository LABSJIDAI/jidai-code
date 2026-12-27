// jidai-code: started without a command, the release opens its own interface for the terminal. This engine has none: it works for the
// app, and `jidai` is the command for a terminal.
import { EOL } from "node:os"
import { Effect } from "effect"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"

declare const JIDAI_VERSION: string

export default Runtime.handler(
  Commands,
  Effect.fn("cli.default")(() =>
    Effect.sync(() => {
      process.stdout.write(
        [
          `This is the engine of jidai-code ${JIDAI_VERSION}. It works in the background while the app is open and has no window of its own.`,
          "Open jidai-code, or type `jidai` in a project's folder.",
          "`jidai-engine --help` lists what it can be asked.",
          "",
        ].join(EOL),
      )
    }),
  ),
)
