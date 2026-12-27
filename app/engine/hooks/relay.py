"""Pairing from outside goes through our own relay (relay/ in this project). Its identity is kept apart from the one OpenTunnel's own
programs share on a computer, which belongs to its makers' relay. While `addresses.json` names no relay, nobody is asked: a name that isn't ours
could belong to anybody one day."""
import json
from pathlib import Path

import lib
from lib import edit

ADDRESSES = json.loads((Path(__file__).resolve().parents[2] / "addresses.json").read_text(encoding="utf-8"))
FILE = "cli/src/services/remote-tunnel.ts"


def run():
    edit(
        FILE,
        ('import { EOL } from "os"\n', f'''import {{ EOL }} from "os"
import path from "path"
import {{ Global }} from "@opencode/util/global"

/** The relay this build was made with, if any. `OPENTUNNEL_API` names another one, for whoever runs their own. */
const relay = process.env.OPENTUNNEL_API || "{ADDRESSES["relay"]}"
const profile = () => ({{ env: {{ ...process.env, XDG_DATA_HOME: path.join(Global.Path.data, "relay", relay ? new URL(relay).hostname : "none") }} }})

/** Whether it is there at all. Without this question somebody waits five minutes to hear that a name doesn't exist. */
const answers = Effect.fnUntraced(function* () {{
  if (!relay)
    return yield* Effect.fail(new Error("Pairing from outside goes through a relay, and this jidai-code knows none. Pairing in the same network works without it."))
  const ok = yield* Effect.tryPromise(() => fetch(new URL("/health", relay), {{ signal: AbortSignal.timeout(10_000) }})).pipe(
    Effect.map((response) => response.ok),
    Effect.orElseSucceed(() => false),
  )
  if (!ok)
    return yield* Effect.fail(
      new Error(`The relay for pairing from outside (${{new URL(relay).hostname}}) doesn't answer. Pairing in the same network works without it.`),
    )
}})
'''),
        ("    Effect.provide(OpenTunnelClient.layer()),\n    Effect.catchCause(", "    Effect.provide(OpenTunnelClient.layer({ api: relay, storage: OpenTunnelStorage.xdg(profile()) })),\n    Effect.catchCause("),
        ("    Effect.provide(OpenTunnelClient.layer()),\n    Effect.timeoutOrElse(", "    Effect.provide(OpenTunnelClient.layer({ api: relay, storage: OpenTunnelStorage.xdg(profile()) })),\n    Effect.timeoutOrElse("),
        ('const { OpenTunnelClient, OpenTunnelAttachError } = yield*', 'const { OpenTunnelClient, OpenTunnelAttachError, OpenTunnelStorage } = yield*'),
        ('  const { OpenTunnelClient } = yield* Effect.promise(() => import("@opentunnel/client/effect"))\n', '  const { OpenTunnelClient, OpenTunnelStorage } = yield* Effect.promise(() => import("@opentunnel/client/effect"))\n  yield* answers()\n'),
        ('OpenTunnelStorage.xdg().load("default")', 'OpenTunnelStorage.xdg(profile()).load("default")'),
        ("`opencode service set remote true` to retry", "pairing from outside has to be turned on again"),
        ("// OpenTunnel keeps one tunnel per device in its default profile, shared by the opentunnel CLI and every app\n// using the SDK; each claims its own routes.", "// OpenTunnel keeps one tunnel per device and relay; ours is in the engine's own folder."),
    )
    edit("cli/src/commands/commands.ts", ("Pair through the OpenTunnel remote address, enabling", "Pair from anywhere through the relay, enabling"))
    text = lib.read(lib.ROOT / FILE).replace("remote access tunnel stopped; run pairing", "remote access tunnel stopped; pairing")
    lib.write(lib.ROOT / FILE, text)
