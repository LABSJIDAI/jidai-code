"""Where the engine keeps things and which settings files it reads. Ours first; a project's `opencode.json` and `.opencode/` are read as before."""
import lib
from lib import edit


def folders():
    edit("util/src/global.ts", ('const app = "opencode"', 'const app = "jidai-code"'))
    edit("client/src/service-probe.ts", ('".local", "state"), "opencode", "service.json")', '".local", "state"), "jidai-code", "service.json")'))
    edit("cli/src/database-path.ts", ('      ? "opencode.db"\n      : `opencode-${', '      ? "jidai-code.db"\n      : `jidai-code-${'))
    edit("util/src/observability/logging.ts", ('"opencode.log"', '"jidai-engine.log"'), ("`opencode-${channel", "`jidai-engine-${channel"))
    edit(
        "core/src/shell/capture.ts",
        ('"opencode-shell"', '"jidai-shell"'),
        ("`opencode-shell-", "`jidai-shell-"),
        ('path.posix.join(home, ".cache", "opencode", "shell"', 'path.posix.join(home, ".cache", "jidai-code", "shell"'),
        ("`/tmp/opencode-shell-", "`/tmp/jidai-shell-"),
    )
    edit("core/src/plugin/plan.ts", ('path.join(global.home, ".opencode", "plan")', 'path.join(process.env.JIDAI_CODE_HOME ?? path.join(global.home, ".jidai-code"), "plan")'))
    # The program that holds the terminals, under our name.
    edit("core/src/persistent-pty/binary.bun.ts", ('  if (!asset) return "opencode-pty"', '  if (!asset) return "jidai-pty"'), ('    root: path.join(bin, "opencode-pty"),\n    name: "opencode-pty",', '    root: path.join(bin, "jidai-pty"),\n    name: "jidai-pty",'))
    # A project's mark in its .git folder: ours is asked for first.
    edit("core/src/git.ts", ('        path.join(commonDir, "opencode"),\n', '        path.join(commonDir, "opencode"),\n        path.join(commonDir, "jidai-code"),\n'))
    edit("core/src/project.ts", ('fs.readFileString(path.join(dir, "opencode")).pipe(', 'fs.readFileString(path.join(dir, "jidai-code")).pipe(\n        Effect.catch(() => fs.readFileString(path.join(dir, "opencode"))),'))

    # Files of its own in the snapshots, beside downloaded skills and where something is copied to.
    edit(
        "core/src/git.ts",
        ('const snapshotConfigFile = "opencode.gitconfig"', 'const snapshotConfigFile = "jidai.gitconfig"'),
        ('const temporaryIndexPrefix = "index.opencode-"', 'const temporaryIndexPrefix = "index.jidai-"'),
        ('"opencode-pack.lock"', '"jidai-pack.lock"'),
        ('literalPathspec(".opencode-probe")', 'literalPathspec(".jidai-probe")'),
    )
    edit("core/src/plugin/vcs/git.ts", ("`opencode-untracked-", "`jidai-untracked-"))
    lib.sweep([lib.ROOT / "core/src/skill/discovery.ts"], r'"\.opencode-version"', '".jidai-version"', 2, "the mark beside a downloaded skill")
    for file in ("core/src/environment/local.ts", "core/src/tool/plugin/machine.ts"):
        edit(file, ("`.opencode-copy-", "`.jidai-copy-"))


def settings():
    edit(
        "core/src/config/discovery.ts",
        ('export const names = ["opencode.json", "opencode.jsonc"]', """/** In the order they are read: a later one has the last word. The app writes only ours. */
export const names = ["opencode.json", "opencode.jsonc", "jidai-code.json", "jidai-code.jsonc"]
/** A project's own folders, in the same order. */
export const folders = [".opencode", ".jidai-code"]"""),
        ('const candidates = [".claude", ".agents", ".opencode", ...names.toReversed()]', 'const candidates = [".claude", ".agents", ...folders.toReversed(), ...names.toReversed()]'),
        ('![".agents", ".claude", ".opencode"].includes(path.basename(item))', '![".agents", ".claude", ...folders].includes(path.basename(item))'),
        ('visibleEntries.filter((entry) => path.basename(entry.item) === ".opencode").toReversed()', "visibleEntries.filter((entry) => folders.includes(path.basename(entry.item))).toReversed()"),
        ('AbsolutePath.make("/Library/Application Support/opencode")', 'AbsolutePath.make("/Library/Application Support/jidai-code")'),
        ('return AbsolutePath.make("/etc/opencode")', 'return AbsolutePath.make("/etc/jidai-code")'),
    )
    edit("core/src/config/plugin/source.ts", ('path.basename(root) === ".opencode")', "ConfigDiscovery.folders.includes(path.basename(root)))"))
    path = lib.ROOT / "core/src/config/plugin/source.ts"
    text = lib.read(path)
    if "ConfigDiscovery }" not in text:
        lib.write(path, text.replace("import ", 'import { ConfigDiscovery } from "../discovery.js"\nimport ', 1))
    # One file under both names, which is how a profile from before is left for the build it came from, is read once.
    edit(
        "core/src/config.ts",
        ("          ...(yield* Effect.forEach(ConfigDiscovery.names, (file) =>\n            loadFile(path.join(directory, file), references),\n          )", """          ...(yield* Effect.forEach(yield* once(ConfigDiscovery.names.map((file) => path.join(directory, file))), (file) =>
            loadFile(file, references),
          )"""),
        ("      const loadDirectory = Effect.fnUntraced(", """      const once = Effect.fnUntraced(function* (files: readonly string[]) {
        const real = yield* Effect.forEach(files, (file) => fs.resolve(file))
        return files.filter((_, index) => real.lastIndexOf(real[index]!) === index)
      })

      const loadDirectory = Effect.fnUntraced("""),
        ('?? path.join(directory, "opencode.jsonc")', '?? path.join(directory, "jidai-code.jsonc")'),
    )
    edit(
        "cli/src/commands/handlers/mcp/add.ts",
        ("""    path.join(directory, "opencode.json"),
    path.join(directory, "opencode.jsonc"),
    path.join(directory, ".opencode", "opencode.json"),
    path.join(directory, ".opencode", "opencode.jsonc"),
""", """    path.join(directory, "jidai-code.json"),
    path.join(directory, "jidai-code.jsonc"),
    path.join(directory, ".jidai-code", "jidai-code.json"),
    path.join(directory, ".jidai-code", "jidai-code.jsonc"),
"""),
    )


def variables():
    """Settings from outside are `JIDAI_CODE_…`; the release's own names are read as well, since tools and scripts set them."""
    # They have to be known before any other part of the engine is loaded, which reads them as it loads. So the release's start becomes a part
    # of its own (main.ts), and ours comes first.
    start = lib.ROOT / "cli/src/index.ts"
    lib.write(lib.ROOT / "cli/src/main.ts", lib.read(start))
    lib.write(start, """#!/usr/bin/env bun

// jidai-code: whose settings and which folders comes first. Everything else reads them as it is loaded, so it is loaded afterwards.
import "./variables"
import "./moved"

await import("./main")

export {}
""")
    # What a command finds in its surroundings, under both names.
    edit(
        "core/src/worktree.ts",
        ("                OPENCODE_WORKTREE_BASE: sourceDirectory,\n                OPENCODE_WORKTREE_PATH: result.directory,\n", """                JIDAI_CODE_WORKTREE_BASE: sourceDirectory,
                JIDAI_CODE_WORKTREE_PATH: result.directory,
                OPENCODE_WORKTREE_BASE: sourceDirectory,
                OPENCODE_WORKTREE_PATH: result.directory,
"""),
    )
    edit(
        "core/src/tool/plugin/shell.ts",
        ("invocation.env.OPENCODE_SESSION_ID = context.sessionID", "invocation.env.JIDAI_CODE_SESSION_ID = context.sessionID\n                  invocation.env.OPENCODE_SESSION_ID = context.sessionID"),
        # By this a program can tell which agent started it, and some pass it on to a service. OPENCODE=1 stays for scripts that look for it.
        ('invocation.env.AI_AGENT ||= "opencode"', 'invocation.env.AI_AGENT ||= "jidai-code"'),
        ("available in the OPENCODE_SESSION_ID environment variable.", "available in the JIDAI_CODE_SESSION_ID environment variable."),
    )


def run():
    folders()
    settings()
    variables()
