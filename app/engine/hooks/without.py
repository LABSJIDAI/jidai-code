"""What is in the release and not in this engine: its makers' services, its updater, its interface for the terminal, and the two skills
that speak for OpenCode."""
import re

import lib
from lib import cut, edit


def services():
    """Go, Zen and Console: the part that signs in to them and asks them, and their models in the list everybody's models come from."""
    edit("core/src/plugin/provider.ts", ('import { OpencodePlugin } from "./provider/opencode.js"\n', ""), ("  OpencodePlugin,\n", ""))
    edit(
        "core/src/plugin/internal.ts",
        ('import { OpencodePlugin } from "./provider/opencode.js"\n', ""),
        ("new Set([OpencodePlugin.id, ConfigPolicyPlugin.Plugin.id])", "new Set([ConfigPolicyPlugin.Plugin.id])"),
        ("// Repository config must not switch off policy enforcement or the Console connection that delivers\n// organization statements, so plugin remove operations skip these IDs.", "// Repository config must not switch off policy enforcement, so plugin remove operations skip it."),
        ('import { SkillPlugin } from "./skill.js"\n', ""),
        ("  SkillPlugin.Plugin,\n", ""),
    )
    for old in ("opencode.ts", "opencode-artifacts.ts", "opencode-watches.ts"):
        (lib.ROOT / "core/src/plugin/provider" / old).unlink()
    (lib.ROOT / "core/src/plugin/skill.ts").unlink()
    edit(
        "core/src/voice.ts",
        ("an OpenAI API key (a stored key or OPENAI_API_KEY) or an OpenCode Console connection on the server.", "an OpenAI API key (a stored key or OPENAI_API_KEY) on the server."),
    )
    errors = "core/src/session/to-session-error.ts"
    gone = "This model belongs to a service that jidai-code doesn't have. Choose another model to keep going."
    edit(
        errors,
        ('"Free usage limit reached. Connect a provider or subscribe to OpenCode Go to keep going, or switch models."', f'"{gone}"'),
        ('"OpenCode Go is active. Switch to an OpenCode Go model to keep going."', "FREE_USAGE_LIMIT_MESSAGE"),
        ("""  "\\n\\nIf this certificate is trusted elsewhere, the OpenCode background service may have started before it changed. " +
  "Set the CA with `opencode service set env NODE_EXTRA_CA_CERTS <pem>`, then run `opencode service restart`."
""", """  "\\n\\nIf this certificate is trusted elsewhere, jidai-code may have started before it changed. " +
  "Quit jidai-code and open it again. If that doesn't help, set NODE_EXTRA_CA_CERTS to the certificate's file in your shell's settings."
"""),
    )
    path = lib.ROOT / errors
    text, n = re.subn(r"message: `OpenCode Go \$\{[^\n]*\n", "message: FREE_USAGE_LIMIT_MESSAGE,\n", lib.read(path))
    text, k = re.subn(r'  const name = /"limitName"[^\n]*\n', "", text)
    if (n, k) != (1, 1):
        lib.stop("engine/hooks/without.py: the sentence about Go's limit moved")
    lib.write(path, text)
    # Nobody's error body opens a page of theirs from here.
    edit(
        "schema/src/go-refusal.ts",
        ('  return url.hostname === "opencode.ai" || url.hostname.endsWith(".opencode.ai")\n    ? { ...action, url: url.href }\n    : undefined\n', "  return undefined\n"),
        ("    ? `https://opencode.ai/console/${encodeURIComponent(workspace)}/go`\n    : \"https://opencode.ai/console/go\"", '    ? ""\n    : ""'),
    )
    edit(
        "core/src/tool/plugin/websearch.ts",
        ('"OpenCode Web Search requires payment (HTTP 402). Check workspace credits in Console → Settings → Billing or choose another websearch.provider."', '"This web search asks for payment (HTTP 402). Choose another websearch.provider."'),
        ("(https://opencode.ai/docs/websearch)", "in Settings"),
    )
    edit(
        "schema/src/config/flag.ts",
        ("events through OpenCode Console, and wake sessions when they change.", "events, and wake sessions when they change. Needs a service that jidai-code doesn't have."),
    )


def inference():
    """The addresses their models are asked at."""
    for old in ("opencode.ts", "opencode/decisions.ts", "opencode/speech.ts", "opencode/transcriptions.ts"):
        (lib.ROOT / "ai/src/providers" / old).unlink()
    edit("ai/src/providers.ts", ('export { opencode } from "./providers/opencode.js"\n', ""))
    edit("core/src/variant.ts", ('  "@opencode/ai/providers/opencode": undefined,\n', ""))
    path = lib.ROOT / "core/src/provider-packages.generated.ts"
    text, n = re.subn(r'  "@opencode/ai/providers/opencode(?:/\w+)?": \{\n.*?\n  \},\n', "", lib.read(path), flags=re.S)
    if n != 4:
        lib.stop(f"engine/hooks/without.py: {n} packages for OpenCode's own models, 4 expected")
    lib.write(path, text)
    path = lib.ROOT / "core/src/model-resolver.ts"
    text, n = re.subn(r"const gzipProviders = .*?\n\nconst isOpencodeHost = .*?\n\}\n\n", "", lib.read(path), flags=re.S)
    text, k = re.subn(r'  if \(\["1", "true"\]\.includes\(globalThis\.process\?\.env\?\.OPENCODE_DISABLE_GZIP[^\n]*\n  return gzipProviders.*?: undefined\n', "  return undefined\n", text, flags=re.S)
    if (n, k) != (1, 1):
        lib.stop("engine/hooks/without.py: their servers are told apart another way")
    lib.write(path, text)


def catalog():
    """What OpenCode's makers sell and give away in the list of models is left out as it is read. Where that list comes from is in introduce.py."""
    edit(
        "core/src/models-dev.ts",
        ("    if (!item || OPENAI_SUBSCRIPTIONS.includes(item.id)) return []\n", "    if (!item || OPENAI_SUBSCRIPTIONS.includes(item.id)) return []\n    if (item.id === \"opencode\" || item.id === \"opencode-go\") return []\n"),
    )


def updater():
    for old in ("upgrade.ts", "uninstall.ts", "mini.ts"):
        (lib.ROOT / "cli/src/commands/handlers" / old).unlink()
    for old in ("mini.ts", "mini-host.ts", "services/update-preflight.tsx"):
        (lib.ROOT / "cli/src" / old).unlink()
    edit(
        "cli/src/main.ts",
        ('  upgrade: () => import("./commands/handlers/upgrade"),\n  uninstall: () => import("./commands/handlers/uninstall"),\n', ""),
        ('  mini: () => import("./commands/handlers/mini"),\n', ""),
    )
    commands = "cli/src/commands/commands.ts"
    cut(commands, '    Spec.make("upgrade", {', '    Spec.make("acp", {')
    cut(commands, '    Spec.make("mini", {', '    Spec.make("run", {')
    edit(commands, ('"OpenCode command line interface"', '"The engine of jidai-code"'), ('"Run OpenCode with a message"', '"Run jidai-code with a message"'))
    # Without a command it only says what it is, so it takes nothing.
    cut(commands, "  params: {\n    ...ServerParams,\n    ...PermissionParams,\n    directory:", "  commands: [\n    Spec.make(\"acp\"", "  params: {},\n")
    edit(commands, ("const ServerParams = {\n  standalone: Standalone.flag,\n  server: Server.flag,\n}\n\n", ""))
    text = lib.read(lib.ROOT / commands)
    lib.write(lib.ROOT / commands, re.sub(r'import \{ Updater \} from "[^"]*"\n', "", text))


def addresses():
    """Pages of theirs that a text or a file would send somebody to."""
    edit("client/src/service-contender.ts", ("may be too old for OpenCode: https://opencode.ai/docs/troubleshooting#illegal-instruction-at-startup", "may be too old for jidai-code"))
    # Settings are written without the address of their description, so the script that makes that description goes as well.
    (lib.ROOT / "cli/script/schema.ts").unlink()
    edit("cli/src/config/schema.ts", ('export const SchemaURL = "https://opencode.ai/v2/cli.json"\n\n', ""))
    edit("cli/src/config/migrate.ts", ("import { Info, SchemaURL }", "import { Info }"), ("{ $schema: SchemaURL, ...values }", "values"))
    edit("cli/src/config/config.ts", ("import { Info, normalizeLegacyTabs, SchemaURL }", "import { Info, normalizeLegacyTabs }"), ("JSON.stringify({ $schema: SchemaURL }, null, 2)", '"{}"'))
    path = lib.ROOT / "cli/src/commands/handlers/stats.ts"
    text = lib.read(path)
    if text.count('style("opencode.ai", "2", options.color)') != 2:
        lib.stop("engine/hooks/without.py: the statistics are signed another way")
    lib.write(path, text.replace('style("opencode.ai", "2", options.color)', 'style("jidai-code", "2", options.color)'))
    edit("ai/src/auth-source.ts", ('Symbol("opencode.ai.auth")', 'Symbol("ai.auth")'))
    edit("ai/src/api-internal.ts", ('Symbol("opencode.ai.api")', 'Symbol("ai.api")'))


def run():
    services()
    inference()
    catalog()
    updater()
    addresses()
