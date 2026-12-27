"""What reaches the engine from outside and was meant for OpenCode: pages of its makers, settings that a company lays down for it, and the
name it gives when an editor asks who it is."""
import lib
from lib import edit, sweep


def pages():
    """A page in a browser may only ask the engine when it is one of this computer. The release also let in every page of its makers and
    the windows of their earlier apps."""
    edit(
        "server/src/cors.ts",
        ("const opencodeOrigin = /^https:\\/\\/([a-z0-9-]+\\.)*opencode\\.ai$/\n\n", ""),
        ("  if (opencodeOrigin.test(input)) return true\n", ""),
        ('  if (input.startsWith("oc://renderer")) return true\n', ""),
        ("""  if (input === "tauri://localhost" || input === "http://tauri.localhost" || input === "https://tauri.localhost")
    return true
""", ""),
    )


def companies():
    """Rules that a company lays down for all its computers. Those for OpenCode aren't about this program, and these have a place of their own."""
    files = [lib.ROOT / "core/src/config" / name for name in ("discovery.ts", "host.ts", "host.bun.ts")]
    sweep(files, r"ai\.opencode\.managed", "app.jidai.code.managed", 3, "a company's settings on a Mac")
    sweep(files, r"(SOFTWARE\\\\?Policies\\\\?)opencode", r"\1jidai-code", 4, "a company's settings on Windows")
    edit("core/src/config/discovery.ts", ('"ProgramData", "opencode"))', '"ProgramData", "jidai-code"))'))


def editors():
    """An editor that starts the engine is told this name."""
    edit("cli/src/acp/agent.ts", ('agent({ name: "opencode" })', 'agent({ name: "jidai-code" })'))
    edit("cli/src/acp/service.ts", ('const AuthMethodID = "opencode-login"', 'const AuthMethodID = "jidai-code-login"'))


def sentences():
    """Names in small letters that stand in a sentence somebody reads."""
    files = [lib.ROOT / name for name in ("core/src/machine/driver.ts", "cli/src/commands/handlers/machine/common.ts")]
    sweep(files, r"update opencode-worker on that machine", "update the worker on that machine", 6, "the program on another machine")
    # An address for scripts that only a build for developers has.
    edit(
        "core/src/codemode/api.ts",
        ('failing("opencode:// URLs are unavailable in this environment.")', 'failing("The engine\'s own address isn\'t available here.")'),
        ("""  'opencode:// URLs are off. In a local or dev build, enable them with OPENCODE_FLAGS=opencode_api or "experimental": { "opencode_api": true }.',
""", """  "The engine's own address isn't available here.",
"""),
    )


def password():
    """The password opens the engine, and there questions are answered. The release takes it out of the surroundings of what it starts in one
    of its ways to run only."""
    edit("cli/src/server-process.ts", ("""      if (options.mode === "stdio") {
        delete process.env.OPENCODE_PASSWORD
        delete process.env.OPENCODE_SERVER_PASSWORD
      }
""", """      delete process.env.OPENCODE_PASSWORD
      delete process.env.OPENCODE_SERVER_PASSWORD
"""))


def packages():
    """One package that comes along for GitLab was written for OpenCode: it reads the keys OpenCode keeps, and tells people to sign in with it."""
    edit(
        "cli/script/build.ts",
        ("const wsReexportPlugin: BunPlugin = {", """const gitlabPlugin: BunPlugin = {
  name: "jidai-gitlab",
  setup(build) {
    build.onLoad({ filter: /gitlab-ai-provider[/\\\\]dist[/\\\\]index\\.m?js$/ }, async (args) => {
      const text = await Bun.file(args.path).text()
      const contents = text
        .replaceAll("Re-authenticate with 'opencode auth login gitlab'", "Connect GitLab again in Settings")
        .replaceAll("authenticate with 'opencode auth login gitlab'", "connect GitLab in Settings")
        .replaceAll('"opencode"', '"jidai-code"')
        .replaceAll('".opencode"', '".jidai-code"')
      // Names in its code may stay. A sentence or a folder may not.
      if (contents === text || /opencode auth|["']\\.?opencode["']/i.test(contents))
        throw new Error("engine/hooks/outside.py: the package for GitLab has changed")
      return { contents, loader: "js" }
    })
  },
}
const wsReexportPlugin: BunPlugin = {"""),
        ("wsReexportPlugin,", "wsReexportPlugin,\n      gitlabPlugin,"),
    )


def run():
    packages()
    pages()
    password()
    companies()
    editors()
    sentences()
