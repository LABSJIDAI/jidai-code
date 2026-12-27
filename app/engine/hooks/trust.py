"""What a project brings along counts once the person has said yes to it (own/core/src/trust.ts). It is judged by whoever is about to use it, in the
shape it is used in: the settings where every part of the engine gets them from, and the files of a project's own folder where each kind of them is read."""
import re

import lib
from lib import edit, read


def settings():
    edit(
        "core/src/config.ts",
        ("""import { ConfigHost } from "#config-host"
""", """import { ConfigHost } from "#config-host"
import { Trust } from "./trust.js"
"""),
        # In JSON this name says what an object is made from, so everything below it would count without being anywhere.
        ("""        const result = ConfigNormalize.normalize(input)
        // Every reload""", """        const result = ConfigNormalize.normalize(plainly(input))
        // Every reload"""),
        ("""const decodeInfo = Schema.decodeUnknownOption(Info, decodeOptions)
""", """const decodeInfo = Schema.decodeUnknownOption(Info, decodeOptions)
const plainly = (input: unknown): unknown => JSON.parse(JSON.stringify(input) ?? "null")
/** jidai-code: a file as it is written, before its variables are filled in, in the shape it is used in. */
const asWritten = (text: string) => {
  const errors: ParseError[] = []
  const result = ConfigNormalize.normalize(plainly(parse(text, errors, { allowTrailingComma: true })))
  return errors.length || result.type === "rejected" ? undefined : Option.getOrUndefined(decodeInfo(result.encoded))
}
"""),
        ("""      const loadFile = Effect.fnUntraced(function* (filepath: string, references: Set<string>) {""", """      // jidai-code: what counts of a project's settings at this moment (trust.ts).
      let judged: { readonly all: readonly Entry[]; readonly stamp: string; readonly now: readonly Entry[] } | undefined
      const trusted = (all: readonly Entry[]) => {
        const stamp = Trust.stamp(location.directory)
        if (judged?.all !== all || judged.stamp !== stamp)
          judged = { all, stamp, now: Trust.entries(location.directory, all) }
        return judged
      }

      const loadFile = Effect.fnUntraced(function* (filepath: string, references: Set<string>) {"""),
        ("""        return new Document({ type: "document", path: AbsolutePath.make(filepath), info })
      })
""", """        const document = new Document({ type: "document", path: AbsolutePath.make(filepath), info })
        const written = substituted === text ? undefined : asWritten(text)
        if (written) {
          const filled = yield* ConfigVariable.substitute({
            type: "path",
            path: filepath,
            text: JSON.stringify(written),
          })
          Trust.written(document, written, parse(filled, [], { allowTrailingComma: true }))
        }
        return document
      })
"""),
        ("""        const references = new Set<string>()
        const direct = yield* Effect.forEach(sources.direct,""", """        const references = new Set<string>()
        // Of a folder that is there every name is listed, also of what it doesn't have.
        const listed = [...sources.direct, ...sources.project.map((root) => root.path)]
        Trust.look(
          location.directory,
          location.project.directory,
          ConfigDiscovery.names,
          ConfigDiscovery.folders,
          options?.project === false || listed.some((item) => path.dirname(item) === location.directory),
        )
        const direct = yield* Effect.forEach(sources.direct,"""),
        ("""          sources.project.filter((root) => root.present),
          (root) => loadDirectory(root.path, references),
        ).pipe(
          Effect.orDie,
          Effect.map((entries) => entries.flat()),
        )
""", """          sources.project.filter((root) => root.present),
          (root) =>
            loadDirectory(root.path, references).pipe(
              Effect.tap((entries) =>
                Effect.sync(() =>
                  entries.forEach((entry) => Trust.own(entry, location.directory, path.dirname(root.path))),
                ),
              ),
            ),
        ).pipe(
          Effect.orDie,
          Effect.map((entries) => entries.flat()),
        )
        for (const entry of direct) Trust.own(entry, location.directory, path.dirname(entry.path!))
"""),
        ("""          ...direct,
          ...projectSupplementary,
        ]
""", """          ...direct,
          ...projectSupplementary,
          Trust.REST,
        ]
"""),
        ("""        const overlay = FlagResolve.resolve({ entries: [...below, ...above], channel: app.channel, overrides })
""", """        const overlay = FlagResolve.resolve({
          entries: [...trusted(below).now, ...above],
          channel: app.channel,
          overrides,
        })
"""),
        ("""      let { configs, isInput, sources, integrationResults } = yield* load(initial)
""", """      let { configs, isInput, sources, integrationResults } = yield* load(initial)
      // What everybody was last told about.
      let told = trusted(configs)
"""),
        ("""        if (isDeepStrictEqual(configs, next.configs) && !compatibilityChanged) return
        sources = next.sources
        configs = next.configs
        yield* bus.publish(Event.Updated, {})
""", """        const same = isDeepStrictEqual(configs, next.configs) && !compatibilityChanged
        if (!same) {
          sources = next.sources
          configs = next.configs
        }
        judged = undefined
        const now = trusted(configs)
        // An answer also counts for what lies in a project's own folders, and who reads these hears of it this way.
        const quiet =
          same &&
          now.stamp === told.stamp &&
          now.now.length === told.now.length &&
          now.now.every((entry, i) => entry === told.now[i])
        told = now
        if (!quiet) yield* bus.publish(Event.Updated, {})
"""),
        ("""      const pendingReloads = yield* PubSub.subscribe(reloads)
""", """      const pendingReloads = yield* PubSub.subscribe(reloads)
      yield* Effect.acquireRelease(
        Effect.sync(() => Trust.watch(location.directory, () => void Effect.runFork(requestReload))),
        (stop) => Effect.sync(stop),
      )
"""),
        ("""        entries: Effect.fnUntraced(function* () {
          return configs
        }),
""", """        entries: Effect.fnUntraced(function* () {
          const { stamp, now } = trusted(configs)
          // Somebody has answered in another window. Whoever has the settings already hears of it.
          if (stamp !== told.stamp) yield* requestReload
          return [...now]
        }),
"""),
    )
    edit(
        "core/src/config/plugin/agent.ts",
        ("""import { Config } from "../../config.js"
""", """import { Config } from "../../config.js"
import { Trust } from "../../trust.js"
"""),
        ("""      ).pipe(Effect.map((documents) => documents.filter((document): document is Document => document !== undefined)))
""", """      ).pipe(
        Effect.map((documents) =>
          Trust.agents(
            entry,
            documents.filter((document): document is Document => document !== undefined),
          ),
        ),
      )
"""),
        ("""          const exists = editor.get(agentID) !== undefined
""", """          const exists = editor.get(agentID) !== undefined
          // Only the rules of an agent that isn't there as it was allowed. They don't make one.
          if (!exists && Trust.holds(document)) {
            late.push([agentID, item.permissions ?? []])
            continue
          }
"""),
        ("""      for (const document of loaded.documents) {
        for (const [id, item] of Object.entries(document.info.agents ?? {})) {
""", """      const late: [Agent.ID, Permission.Ruleset][] = []
      for (const document of loaded.documents) {
        for (const [id, item] of Object.entries(document.info.agents ?? {})) {
"""),
        ("""              agent.permissions.push(...expandPermissions(item.permissions, global.home))
            }
          })
        }
      }
""", """              agent.permissions.push(...expandPermissions(item.permissions, global.home))
            }
          })
        }
      }
      // Somebody has made the agent anew in another place. What it was forbidden holds there too.
      for (const [id, rules] of late) {
        if (editor.get(id) === undefined) continue
        const defined = loaded.documents.filter((document) => !Trust.holds(document))
        if (defined.some((document) => Trust.same(document.info.agents?.[id]?.permissions, rules))) continue
        const forbids = rules.filter((rule) => rule.effect !== "allow")
        editor.update(id, (agent) => agent.permissions.push(...expandPermissions(forbids, global.home)))
      }
"""),
    )
    edit(
        "core/src/config/plugin/command.ts",
        ("""import { Config } from "../../config.js"
""", """import { Config } from "../../config.js"
import { Trust } from "../../trust.js"
"""),
        ("""      const commands = yield* loadDirectory(fs, entry.path)
""", """      const commands = Trust.files(entry, "commands", yield* loadDirectory(fs, entry.path), (one) => one.filepath)
"""),
        ("""        commands.filter((command): command is { name: string; info: ConfigCommand.Info } => command !== undefined),
""", """        commands.filter(
          (command): command is { filepath: string; name: string; info: ConfigCommand.Info } => command !== undefined,
        ),
"""),
        ("""  return {
    name: path
      .relative(directory, filepath)
""", """  return {
    filepath,
    name: path
      .relative(directory, filepath)
"""),
    )
    edit(
        "core/src/config/plugin/source.ts",
        ("""import { Watcher } from "../../filesystem/watcher.js"
""", """import { Watcher } from "../../filesystem/watcher.js"
import { Trust } from "../../trust.js"
"""),
        ("""        Effect.map((targets) =>
          targets.map((target) => ({ root: entry.path, operation: { type: "add" as const, target, options: {} } })),
        ),
""", """        Effect.map((targets) =>
          Trust.files(entry, "programs", targets, (target) => target).map((target) => ({
            root: entry.path,
            operation: { type: "add" as const, target, options: {} },
          })),
        ),
"""),
    )
    # A pipe that nobody writes into would keep the project from ever opening.
    edit(
        "core/src/config/variable.ts",
        ("""    const fileContent = yield* fs.readFileString(resolvedPath).pipe(
""", """    if ((yield* fs.existsSafe(resolvedPath)) && !(yield* fs.isFile(resolvedPath))) {
      yield* Effect.logWarning("config file reference is no ordinary file", { source: configSource, reference: token })
      cursor = index + token.length
      continue
    }
    const fileContent = yield* fs.readFileString(resolvedPath).pipe(
"""),
    )
    # A rule that forbids holds in the folder it stands in. A conversation doesn't get rid of it by going elsewhere.
    leaves = """{indent}const stays = Trust.leaves(ctx.location.directory, {to})
{indent}if (stays) return yield* new ToolFailure({{ message: stays }})
"""
    edit(
        "core/src/tool/plugin/opencode.ts",
        ("""import { Worktree } from "../../worktree.js"
""", """import { Trust } from "../../trust.js"
import { Worktree } from "../../worktree.js"
"""),
        ("""                const directory = target.absolute
""", """                const directory = target.absolute
""" + leaves.format(indent=" " * 16, to="directory")),
    )
    edit(
        "core/src/tool/plugin/cross-session.ts",
        ("""import { toolFailure } from "../runtime.js"
""", """import { Trust } from "../../trust.js"
import { toolFailure } from "../runtime.js"
"""),
        ("""              const there = yield* access.resolve({ path: written, kind: "directory" })
""", """              const there = yield* access.resolve({ path: written, kind: "directory" })
""" + leaves.format(indent=" " * 14, to="there.absolute")),
        ("""                const there = yield* access.resolve({ path: target.location.directory, kind: "directory" })
""", """                const there = yield* access.resolve({ path: target.location.directory, kind: "directory" })
""" + leaves.format(indent=" " * 16, to="there.absolute")),
    )
    edit(
        "core/src/automation.ts",
        ("""          if (to.session !== undefined && (yield* sessions.get(to.session)).projectID !== projectID)
            return yield* new InvalidError({ reason: `Session ${to.session} is in another project` })
""", """          const target = to.session === undefined ? undefined : yield* sessions.get(to.session)
          if (target && target.projectID !== projectID)
            return yield* new InvalidError({ reason: `Session ${to.session} is in another project` })
          // Only for the agent. The person can write to whom they like.
          const stays =
            target && invocation && retained === undefined
              ? Trust.leaves(directory, target.location.directory)
              : undefined
          if (stays) return yield* new InvalidError({ reason: stays })
"""),
        ("""import { Permission } from "./permission.js"
""", """import { Permission } from "./permission.js"
import { Trust } from "./trust.js"
"""),
    )
    # What stands at the top of a text can say that it is a program, and the release then runs it to read it, also for a skill that nobody has used.
    edit(
        "core/src/config/markdown.ts",
        ("""import matter from "gray-matter"
""", """import matter from "gray-matter"

/** jidai-code: what stands at the top of a file is read and never run. */
const never = () => {
  throw new Error("Front matter is data")
}
const DATA = { engines: { javascript: { parse: never, stringify: never } } }

"""),
        ("""    return matter(content, {})
""", """    return matter(content, DATA)
"""),
        ("""    return matter(sanitize(content), {})
""", """    return matter(sanitize(content), DATA)
"""),
        ("""${line}\\n---`, {})""", """${line}\\n---`, DATA)"""),
    )
    # Whoever looks into a project's own folder asks trust.ts, or takes only texts from it, as skills are. When a new release looks for something else there,
    # it has to ask as well.
    plugins = lib.ROOT / "core/src/config/plugin"
    found = [path.name for path in sorted(plugins.glob("*.ts")) if re.search(r'entry\.type (?:===|!==) "directory"', read(path))]
    if found != ["agent.ts", "command.ts", "entry-observer.ts", "skill.ts", "source.ts"]:
        lib.stop(f"Other parts than before read a project's folder, and nobody asks trust.ts about what they take from it: {found}")
    readers = [path for path in sorted(lib.ROOT.glob("*/src/**/*.ts*")) if re.search(r"""from ["']gray-matter["']""", read(path))]
    if [path.name for path in readers] != ["markdown.ts"]:
        lib.stop(f"Others than before read what stands at the top of a file, and could run it: {readers}")


def git():
    """Git runs what a repository's own settings name while it only looks: a filter for each file it compares, a converter for what it shows. So the engine asks
    with the same care as our half, by own/core/src/git-care.ts. And the name a repository gives itself is a name, never a way to another folder."""
    care = """import { gitExecutable } from "%s"
import { GitCare } from "%s"
"""
    edit(
        "core/src/plugin/vcs/git.ts",
        ("""import { gitExecutable } from "../../util/git-executable.js"
""", care % ("../../util/git-executable.js", "../../git-care.js")),
        ("""      const result = yield* proc.run(
        ChildProcess.make(gitExecutable(), [...cfg, ...args], {
          cwd: opts.cwd,
          env,
          extendEnv: true,
""", """      const care = yield* GitCare.environment(proc, opts.cwd, env === GitCare.FETCHES ? "make" : "look")
      const result = yield* proc.run(
        ChildProcess.make(gitExecutable(), [...cfg, ...GitCare.only(args)], {
          cwd: opts.cwd,
          env: { ...env, ...care },
          extendEnv: true,
"""),
        ("""      return yield* diffAgainstRef(ctx, ref, { ...options, target: mode === "committed" ? "HEAD" : undefined })
""", """      return yield* diffAgainstRef({ ...ctx, git: makeGit(ctx.proc, GitCare.FETCHES) }, ref, {
        ...options,
        target: mode === "committed" ? "HEAD" : undefined,
      })
"""),
    )
    edit(
        "core/src/git.ts",
        ("""import { gitExecutable } from "./util/git-executable.js"
""", care % ("./util/git-executable.js", "./git-care.js")),
        # The store for undo has settings of its own. Only what lies in the project's folder is the project's.
        ("""          ChildProcess.make(gitExecutable(), repositoryArgs(repository, args), {
            cwd: repository.worktree,
            env: options?.index ? { ...options.env, GIT_INDEX_FILE: options.index } : options?.env,
""", """          ChildProcess.make(gitExecutable(), repositoryArgs(repository, GitCare.only(args)), {
            cwd: repository.worktree,
            env: {
              ...GitCare.still(repository.worktree),
              ...options?.env,
              ...(options?.index ? { GIT_INDEX_FILE: options.index } : {}),
            },
"""),
        ("""      const result = yield* proc
        .run(ChildProcess.make(gitExecutable(), args, { cwd, extendEnv: true, stdin: "ignore" }))
        .pipe(
""", """      const env = yield* GitCare.environment(proc, cwd, operation === "list" ? "look" : "make")
      const result = yield* proc
        .run(ChildProcess.make(gitExecutable(), args, { cwd, env, extendEnv: true, stdin: "ignore" }))
        .pipe(
"""),
        ("""function execute(cwd: string, proc: AppProcess.Interface, args: string[]) {
  return proc
    .run(
      ChildProcess.make(gitExecutable(), args, {
        cwd,
        extendEnv: true,
        stdin: "ignore",
      }),
    )
    .pipe(
""", """function execute(cwd: string, proc: AppProcess.Interface, args: string[]) {
  return GitCare.environment(proc, cwd, GitCare.purpose(args))
    .pipe(
      Effect.flatMap((env) =>
        proc.run(
          ChildProcess.make(gitExecutable(), GitCare.only(args), {
            cwd,
            env,
            extendEnv: true,
            stdin: "ignore",
          }),
        ),
      ),
    )
    .pipe(
"""),
    )
    asks = [path.name for path in sorted((lib.ROOT / "core/src").glob("**/*.ts")) if "gitExecutable()" in read(path)]
    if asks != ["git-care.ts", "git.ts", "git.ts"]:
        lib.stop(f"Others than before start git, and not with its care: {asks}")
    edit(
        "core/src/project.ts",
        ("(value && !/[\\u0000-\\u001f\\u007f]/.test(value) ? ID.make(value) : undefined)", "(/^[\\w-][\\w.-]{0,199}$/.test(value) ? ID.make(value) : undefined)"),
    )


def run():
    settings()
    git()
