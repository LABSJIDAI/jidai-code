"""Who the engine says it is: to the services it asks, to tool servers, to editors, and to the model."""
import json
from pathlib import Path

import lib
from lib import edit

ADDRESSES = json.loads((Path(__file__).resolve().parents[2] / "addresses.json").read_text(encoding="utf-8"))
PROVIDER = "core/src/plugin/provider"
SEARCH = "core/src/plugin/websearch"
CLAUDE = f"{PROVIDER}/claude-agent"
# What is named as our page, where a service asks for one.
HOME = ADDRESSES["home"]


def services():
    edit(
        "core/src/app.ts",
        ("export interface Info {", """declare const JIDAI_VERSION: string
/** What services are told: our name, and our version rather than that of the release underneath. */
export const NAME = "jidai-code"
export const VERSION = typeof JIDAI_VERSION === "string" ? JIDAI_VERSION : "0.0.0"

export interface Info {"""),
        ("export function useragent(app: Info) {\n  return `opencode/${app.channel}/${app.version}/${app.name}`\n}", "export function useragent(_app?: Info) {\n  return `${NAME}/${VERSION}`\n}"),
        ('input.name ?? "opencode"', "input.name ?? NAME"),
    )
    edit(
        f"{PROVIDER}/attribution.ts",
        ('const referer = { "HTTP-Referer": "https://opencode.ai/", "X-Title": "opencode" }', f'const referer = {{ "HTTP-Referer": "{HOME}/", "X-Title": "jidai-code" }}'),
        ('"X-BILLING-INVOKE-ORIGIN": "OpenCode" }', '"X-BILLING-INVOKE-ORIGIN": "jidai-code" }'),
        ('{ "X-Cerebras-3rd-Party-Integration": "opencode" }', '{ "X-Cerebras-3rd-Party-Integration": "jidai-code" }'),
        ('"X-Source": "opencode" }', '"X-Source": "jidai-code" }'),
    )
    edit(f"{PROVIDER}/openrouter.ts", ('{ "HTTP-Referer": "https://opencode.ai/", "X-Title": "opencode" }', f'{{ "HTTP-Referer": "{HOME}/", "X-Title": "jidai-code" }}'))
    edit(f"{PROVIDER}/chatgpt.ts", ('const agentName = "OpenCode"', 'const agentName = "jidai-code"'))
    edit(f"{PROVIDER}/xai.ts", ('referrer: "opencode" }', 'referrer: "jidai-code" }'))
    edit(f"{PROVIDER}/litellm.ts", ('client_name: "opencode"', 'client_name: "jidai-code"'))
    edit(f"{PROVIDER}/gitlab.ts", ('"opencode-gitlab-auth application"', '"an earlier application"'))
    edit(f"{SEARCH}/tavily.ts", ('"X-Client-Name": "opencode2"', '"X-Client-Name": "jidai-code"'))
    edit(f"{SEARCH}/perplexity.ts", ('"X-Pplx-Integration": `opencode/${ctx.app.version}`', '"X-Pplx-Integration": App.useragent(ctx.app)'))
    edit(f"{SEARCH}/tinyfish.ts", ('clientInfo: { name: "opencode", version: "1.0" }', 'clientInfo: { name: "jidai-code", version: "1.0" }'))
    edit(
        "core/src/tool/plugin/webfetch.ts",
        ('compatible; OpenCode-User/1.0; +https://opencode.ai"', f'compatible; jidai-code-User/1.0; +{HOME}"'),
        ('execute(http, check, url, input.format, "opencode")', 'execute(http, check, url, input.format, "jidai-code")'),
    )
    edit("util/src/observability/otlp.ts", ('app: App = { client: "opencode",', 'app: App = { client: "jidai-code",'))
    edit("util/src/observability.ts", ('options.client ?? "opencode"', 'options.client ?? "jidai-code"'))
    edit("util/src/observability/otlp.ts", ('serviceName: "opencode"', 'serviceName: "jidai-code"'))


def tool_servers():
    edit(
        "core/src/mcp/client.ts",
        ('options.clientInfo ?? { name: "opencode", version: "unknown" }', 'options.clientInfo ?? { name: "jidai-code", version: "unknown" }'),
    )
    edit("server/src/routes.ts", ('          name: "opencode",\n          version: options.app?.version ?? "unknown",', "          name: App.NAME,\n          version: App.VERSION,"))
    path = lib.ROOT / "server/src/routes.ts"
    text = lib.read(path)
    if '"@opencode/core/app"' not in text:
        lib.write(path, text.replace("import ", 'import { App } from "@opencode/core/app"\nimport ', 1))
    logo = f'      logo_uri: "{ADDRESSES["relay"]}/icon.png",\n' if ADDRESSES["relay"] else ""
    supported = '(discovery.authorizationServerMetadata.token_endpoint_auth_methods_supported?.includes("none") ?? false)'
    edit(
        "core/src/mcp/oauth.ts",
        ('export const CLIENT_METADATA_URL = "https://opencode.ai/oauth/opencode/client.json"', f'export const CLIENT_METADATA_URL: string = "{ADDRESSES["identity"]}"'),
        ('client_name: "opencode"', 'client_name: "jidai-code"'),
        ('client_uri: "https://opencode.ai"', f'client_uri: "{HOME}"'),
        ('      logo_uri: "https://opencode.ai/web-app-manifest-512x512.png",\n', logo),
        ('clientInfo: { name: "opencode" }', 'clientInfo: { name: "jidai-code" }'),
        # The document is on our relay. While that isn't there, a server is asked to register us, which most can do.
        (supported + "\n", supported + """ &&
      CLIENT_METADATA_URL !== "" &&
      (yield* Effect.tryPromise(async () => {
        const response = await fetchFn(CLIENT_METADATA_URL, { signal: AbortSignal.timeout(3_000) })
        return response.ok && ((await response.json()) as { client_id?: unknown }).client_id === CLIENT_METADATA_URL
      }).pipe(Effect.orElseSucceed(() => false)))
"""),
    )


def editors():
    edit(
        "cli/src/acp/service.ts",
        ('"Login with opencode"', '"Sign in to jidai-code"'),
        ('{ command: "opencode", args: ["auth", "login"], label: "OpenCode Login" }', '{ command: process.execPath, args: ["auth", "login"], label: "jidai-code sign-in" }'),
        ('agentInfo: { name: "OpenCode", version: OPENCODE_VERSION }', 'agentInfo: { name: "jidai-code", version: OPENCODE_VERSION }'),
    )


def model():
    """Claude meets the engine's tools as a server called `jidai`; every model meets those about the program itself under that name."""
    edit(f"{CLAUDE}/tools/names.ts", ('PREFIX = "mcp__opencode__"', 'PREFIX = "mcp__jidai__"'))
    edit(f"{CLAUDE}/tools/server.ts", ('new Server({ name: "opencode",', 'new Server({ name: "jidai",'), ('{ type: "sdk", name: "opencode",', '{ type: "sdk", name: "jidai",'))
    edit(f"{CLAUDE}/claude/query-options.ts", ('allowedTools: ["mcp__opencode__*"]', 'allowedTools: ["mcp__jidai__*"]'), ("options.mcpServers = { opencode: await", "options.mcpServers = { jidai: await"))
    edit(f"{CLAUDE}/claude/sessions.ts", ('server.name === "opencode"', 'server.name === "jidai"'))
    edit(f"{CLAUDE}/claude/websearch.ts", ('new Client({ name: "opencode",', 'new Client({ name: "jidai-code",'))
    files = [p for p in (lib.ROOT / "core/src").rglob("*.ts") if "plugin/skill" not in str(p)]
    lib.sweep(files, r'namespace: "opencode(\.session)?"', r'namespace: "jidai\1"', 14, "the tools about the program itself")
    lib.sweep(files, r'"opencode_(session_move|watch_mcp_event|list_mcp_events|list_mcp_resources|read_mcp_resource)"', r'"jidai_\1"', 6, "the names those tools are asked for by")
    lib.sweep(files + [lib.ROOT / "core/src/tool/plugin/codemode-agents.md"], r"tools\.opencode\.", "tools.jidai.", 3, "the names those tools are called by")
    edit("core/src/automation/code.ts", ('"opencode.session.move"', '"jidai.session.move"'))
    path = lib.ROOT / "core/src/tool/plugin/opencode.ts"
    text = lib.read(path)
    if text.count('          name: "opencode",') != 1:
        lib.stop("engine/hooks/introduce.py: the group of tools about the program itself is named another way")
    text = text.replace('          name: "opencode",', '          name: "jidai",').replace("`opencode_session_move`", "`jidai_session_move`")
    lib.write(path, text)
    lib.sweep([lib.ROOT / "core/src/tool/plugin/session-search.ts"], r"opencode\.session\.", "jidai.session.", 1, "searching old conversations")
    # A rule somebody wrote for one of those tools under its old name still holds.
    edit(
        "core/src/permission/policy.ts",
        ("  return Wildcard.match(action, rule.action)\n", """  // jidai-code: `opencode_worktree_remove` in a project's settings means the tool that is `jidai_worktree_remove` here.
  if (action.startsWith("jidai_") && Wildcard.match(`opencode_${action.slice("jidai_".length)}`, rule.action)) return true
  return Wildcard.match(action, rule.action)
"""),
    )


def source(*packages):
    return [f for p in packages for f in sorted((lib.ROOT / p / "src").rglob("*.ts"))]


def along_the_way():
    """What goes with every request without anybody having written it: a model's provider and a tool server read it. The two headers between a client and
    the engine (x-opencode-directory, x-opencode-capabilities) stay, since the clients that plugins bring along send them."""
    lib.sweep(source("core", "ai"), r'"x-opencode-(session-id|parent-session-id|session|project|client|org-id|claude-agent-kind|claude-agent-fork-source)"', r'"x-jidai-\1"', 9, "the headers of a request to a model")
    for file in ("core/src/mcp/client.ts", "client/src/mcp.ts"):
        edit(file, ('"ai.opencode/sessionID"', '"com.openjidai/sessionID"'))
    # One spelling for one header.
    edit("server/src/middleware/etag.ts", ('"X-OpenCode-Directory"', '"x-opencode-directory"'))
    edit("client/src/promise/media.ts", ('"X-OpenCode-Capabilities"', '"x-opencode-capabilities"'))
    edit("protocol/src/api.ts", ('title: "opencode HttpApi"', 'title: "jidai-code HttpApi"'))


def models():
    """The list of models comes from models.dev, an open database (MIT). The release asks for the same list at an address of its own."""
    for file in ("core/src/models-dev.ts", "core/script/models-snapshot.ts"):
        edit(file, ('"https://models.opencode.ai"', '"https://models.dev"'))
    edit("simulation/src/backend/index.ts", ('"https://models.opencode.ai/experimental/v2.0/api.json"', '"https://models.dev/experimental/v2.0/api.json"'))


def run():
    services()
    tool_servers()
    along_the_way()
    models()
    editors()
    model()
