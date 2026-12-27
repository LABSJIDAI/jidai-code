"""Ways of signing in. An app can hold only those that are its own, or that a service gives to everybody.

The release brings several that were registered for OpenCode or for another program. A person would agree to that name on the service's page, and
whoever registered it could end it for all of ours. Google's is limited by its terms to a few named apps, and somebody who uses it elsewhere can lose
that access. For all of these an API key works as before, and ChatGPT has a sign-in of its own that is made for this (chatgpt.ts).

JIDAI_SIGNINS=all leaves those in that aren't known to harm the person: for a build that somebody keeps to themselves (app/env.sh)."""
import hashlib
import os
import re

import lib
from lib import cut, edit

PROVIDER = "core/src/plugin/provider"
LIST = "core/src/plugin/provider.ts"
CLAUDE = f"{PROVIDER}/claude-agent"


def leave_out(name, file):
    """A provider's part that is nothing but such a sign-in, and what hangs on it."""
    edit(LIST, (f'import {{ {name} }} from "./provider/{file}.js"\n', ""), (f"  {name},\n", ""))
    path = lib.ROOT / PROVIDER / f"{file}.ts"
    if path.is_file():
        path.unlink()


def google():
    leave_out("GoogleAIPlanPlugin", "google-ai-plan")


def codex():
    """Two older ways to ChatGPT, registered for OpenAI's own Codex, and all that is only done for somebody who came in by them."""
    file = f"{PROVIDER}/openai.ts"
    text = lib.read(lib.ROOT / file)
    if hashlib.sha256(text.encode()).hexdigest() != "a984d8a1d57f9583f601c285aa7cc80e4e8389859406a2e6a85e65f12ab22b14":
        lib.stop(f"engine/hooks/signins.py: {file} has changed. See what is new in it, then take over its new sum")
    lib.write(lib.ROOT / file, '''import { define } from "@opencode/plugin/effect/plugin"
import { Effect } from "effect"
import { Provider } from "../../provider.js"
import type { PluginInternal } from "../internal.js"

export const OpenAIPlugin = define({
  id: "opencode.provider.openai",
  effect: Effect.fn(function* (ctx) {
    yield* ctx.provider.transform((providers) => {
      const item = providers.get(Provider.ID.openai)
      if (!item) return
      providers.update(item.provider.id, (provider) => {
        provider.settings = Provider.mergeOverlay(provider.settings, {
          transport: provider.settings?.transport ?? "websocket",
        })
      })
    })
  }),
} satisfies PluginInternal.InternalPlugin)
''')


def xai():
    """Without the subscription, which was registered for another program. An API key stays."""
    file = f"{PROVIDER}/xai.ts"
    edit(
        file,
        ("      editor.method.update(device(ctx.app))\n", ""),
        ('import type { IntegrationOAuthMethodRegistration } from "@opencode/plugin/effect/integration"\n', ""),
        ('import { Clock, Effect, Option, Schema } from "effect"\nimport { App } from "../../app.js"\nimport { Credential } from "../../credential.js"\nimport { Integration } from "../../integration.js"\n', 'import { Effect } from "effect"\n'),
    )
    cut(file, "const clientID = ", "const providerID = ")
    cut(file, "const Token = Schema.Struct({", "export const XAIPlugin = ")
    cut(file, "    const credentials = yield* Credential.Service\n", "    yield* ctx.integration.transform(")
    path = lib.ROOT / file
    text = lib.read(path)
    lib.write(path, text[: text.index("\nfunction refresh(")])


def gitlab():
    """An application that the person has registered with GitLab themselves, also on gitlab.com. The access token stays."""
    file = f"{PROVIDER}/gitlab.ts"
    cut(file, "// Instance-owned, trusted GitLab OAuth application for OpenCode.", 'const gitlabComHost = "gitlab.com"\n')
    edit(
        file,
        ('const gitlabComHost = "gitlab.com"\n', ""),
        ("            const override = process.env.GITLAB_OAUTH_CLIENT_ID?.trim()\n            const clientID = override || bundledClientID\n", "            const clientID = process.env.GITLAB_OAUTH_CLIENT_ID?.trim()\n"),
        ("            if (!override && url.host !== gitlabComHost)\n", "            if (!clientID)\n"),
        ("`The bundled GitLab OAuth application only exists on ${gitlabComHost}. To sign in to ${url.host},` +\n                    ` register", "`To sign in to ${url.host} this way,` +\n                    ` register"),
        ("then set GITLAB_OAUTH_CLIENT_ID to its application ID.`", "then set GITLAB_OAUTH_CLIENT_ID to its application ID. An access token works without that.`"),
        ("    process.env.GITLAB_OAUTH_CLIENT_ID?.trim() ||\n    legacyClientID\n", '    process.env.GITLAB_OAUTH_CLIENT_ID?.trim() ||\n    ""\n'),
        ("// The application that issued the token. Credentials without a recorded client ID were\n// issued by opencode-gitlab-auth, using GITLAB_OAUTH_CLIENT_ID or its default.\n", "// The application that issued the token.\n"),
        ("  const custom = clientID !== bundledClientID\n", ""),
        ("  if (custom) {\n    hints.push(\n", "  hints.push(\n"),
        (''' NOT marked "Confidential" (PKCE requires a public client). Unset GITLAB_OAUTH_CLIENT_ID to' +
        " fall back to the bundled application.",
    )
  }
''', ''' NOT marked "Confidential" (PKCE requires a public client).',
  )
'''),
    )
    cut(file, "  const source =\n    clientID === bundledClientID\n", "}\n", "  return `client_id used: ${clientID.slice(0, 12)}... (from GITLAB_OAUTH_CLIENT_ID)`\n")


def copilot():
    leave_out("GithubCopilotPlugin", "github-copilot")
    # Its models can't be asked without that part, so they aren't offered with a key either.
    line = "    if (!item || OPENAI_SUBSCRIPTIONS.includes(item.id)) return []\n"
    edit("core/src/models-dev.ts", (line, line + '    if (item.id === "github-copilot") return []\n'))


def claude():
    """The Claude plan. Anthropic asks makers of other products to use API keys, and its Agent SDK, which this is built on, isn't open source."""
    leave_out("ClaudeAgentPlugin", "claude-agent/index")
    edit("core/src/plugin/internal.ts", ('import { ClaudeWebSearch } from "./provider/claude-agent/claude/websearch.js"\n', ""), ("  ClaudeWebSearch.node,\n", ""))
    edit("cli/script/build.ts", (', "./src/claude-folder-worker.ts"]', "]"))
    (lib.ROOT / "cli/src/claude-folder-worker.ts").unlink()


def plan():
    """What the Claude plan does in a build that has it: it starts Claude Code under the label its maker's own kit uses, and stays with the account it was given.
    The release gives another label, because the usual one is said to use a plan up faster, and goes on with the next account when one has reached its limit."""
    edit(
        f"{CLAUDE}/claude/query-options.ts",
        ("  // The SDK's default `sdk-ts` label uses the 5-hour plan limit about 1.8x faster (anthropics/claude-code#97074)\n  CLAUDE_CODE_ENTRYPOINT: \"opencode\",\n  // Claude Code turns its scratchpad off only for sdk-* entrypoints, so the label above turns it back on;\n  // disable it explicitly so Claude uses OpenCode's temporary directory instruction instead.\n", "  // Whatever this process was started from, Claude Code is started by the SDK.\n  CLAUDE_CODE_ENTRYPOINT: undefined,\n"),
        ("  for (const item of Array.isArray(value) ? value : [value]) {\n", "  // One account. A limit is a limit.\n  for (const item of [Array.isArray(value) ? value[0] : value]) {\n"),
    )


def run():
    google()
    codex()
    plan()
    if os.environ.get("JIDAI_SIGNINS") == "all":
        return
    for name, file in (("DigitalOceanPlugin", "digitalocean"), ("PoePlugin", "poe")):
        leave_out(name, file)
    xai()
    gitlab()
    copilot()
    claude()
