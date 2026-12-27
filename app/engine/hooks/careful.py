"""Where the engine takes a path, an address or another conversation at its word. A rule that says "ask" is only worth something if there is no way
around it: by a link, by a search, by a redirect, or by a conversation in the folder one would have to ask for."""
import lib
from lib import edit, sweep


def paths():
    """A link inside a folder can lead out of it, and one with a harmless name to a file with keys. So a path is judged by where it leads (own/core/src/where.ts),
    and by its own name as well, so that a rule for the link still counts. Reading and writing go to the place that was judged. What removes a file removes the
    link and leaves alone what it leads to."""
    edit(
        "core/src/file-access.ts",
        ("""import type { Tool } from "./tool.js"
""", """import type { Tool } from "./tool.js"
import { Where } from "./where.js"
"""),
        ("""  /** The machine the file is on, when it is not on this server. */
  readonly machine?: Environment.ID
}
""", """  /** The machine the file is on, when it is not on this server. */
  readonly machine?: Environment.ID
  /** jidai-code: the path as it was written, where a link leads from it to `resource`. Rules for either count. */
  readonly link?: { readonly resource: string; readonly externalDirectory?: ExternalDirectoryAuthorization }
  /** jidai-code: the link itself, where the path names one. Removing or moving the file is about this one. */
  readonly entry?: Target
}

/** jidai-code: every name a rule may know the target by. */
export const names = (target: Target): string[] => [target.resource, ...(target.link ? [target.link.resource] : [])]

/** jidai-code: what is taken away when the target is removed. */
export const removed = (target: Target): Target => target.entry ?? target

/** jidai-code: a home folder can be a project itself, and then "the whole project" is everything somebody has. */
const holdsHome = (folder: string, rules: path.PlatformPath) =>
  FSUtil.contains(Where.named(folder), Where.named(Global.Path.home), rules)
"""),
        ("""      const root =
        !machine && input.ready && input.targetEnvironment.id === environment.id
          ? yield* Project.root({ exists }, directory, undefined, rules)
          : undefined
""", """      const project =
        !machine && input.ready && input.targetEnvironment.id === environment.id
          ? yield* Project.root({ exists }, directory, undefined, rules)
          : undefined
      const root = project && holdsHome(project, rules) ? undefined : project
"""),
        ("""    targets.flatMap((target) => (target.externalDirectory ? [target.externalDirectory] : [])),
""", """    targets.flatMap((target) => [target.externalDirectory, target.link?.externalDirectory].filter((item) => item !== undefined)),
"""),
        ("""    const resolve = Effect.fn("FileAccess.resolve")(function* (input: ResolveInput) {""", """    const really = (absolute: string) =>
      environment.local
        ? Effect.tryPromise({
            try: () => Where.really(absolute),
            catch: (cause) => new Environment.Failed({ path: absolute, cause }),
          })
        : Effect.succeed(absolute)

    const resolve = Effect.fn("FileAccess.resolve")(function* (input: ResolveInput) {"""),
        ("""      const absolute = located.place.absolute
      const worktree = rules.resolve(location.project.directory)
      // A path that is textually under a cwd on another machine is still this server's own.
      const internal =
        (located.place.environment.id === workingDirectory.environment.id &&
          FSUtil.contains(workingDirectory.absolute, absolute, rules)) ||
        (worktree !== rules.parse(worktree).root && FSUtil.contains(worktree, absolute, rules))
      if (internal) {
        // The resource stays relative to the directory the path was written in; a cwd on another machine cannot name one.
        const base =
          located.place.environment.id === workingDirectory.environment.id
            ? workingDirectory.absolute
            : location.directory
        const relative = format(rules.relative(base, absolute) || ".")
        return {
          absolute,
          // Keep local folders named like environment paths distinct from cross-environment resources; reserved prefixes
          // (`local:`, `wrk_...:`) stay escaped even with `machines` off so saved rules never collide if it turns on.
          resource: EnvironmentPath.local(relative, { reservedOnly: !enabled }),
          environment,
        } satisfies Target
      }
      // Never wake a cold/lazy sandbox Location just to stat the approval boundary before permission is granted.
      const ready =
        environment.available &&
        (environment.local || (yield* environments.availability(environment.id))._tag === "Ready")
      return {
        absolute,
        resource: format(absolute),
        externalDirectory: yield* externalBoundary({
          absolute,
          targetEnvironment: environment,
          kind: input.kind,
          ready,
        }),
        environment,
      } satisfies Target
    })
""", """      const written = located.place.absolute
      // The whole project counts as one folder, unless somebody only opens folders. A home folder that is itself a project doesn't make everything in it one.
      const project = rules.resolve(location.project.directory)
      const alone = process.env.JIDAI_FOLDER_ONLY === "1" || holdsHome(project, rules)
      const worktree = alone ? rules.parse(project).root : project
      // A path that is textually under a cwd on another machine is still this server's own.
      const here = located.place.environment.id === workingDirectory.environment.id
      const folders: string[] = [
        ...(here ? [workingDirectory.absolute] : []),
        ...(worktree !== rules.parse(worktree).root ? [worktree] : []),
      ]
      const real = yield* Effect.forEach(folders, really)
      // The resource stays relative to the directory the path was written in; a cwd on another machine cannot name one.
      const base = here ? workingDirectory.absolute : location.directory
      // Keep local folders named like environment paths distinct from cross-environment resources; reserved prefixes
      // (`local:`, `wrk_...:`) stay escaped even with `machines` off so saved rules never collide if it turns on.
      const inside = (absolute: string) =>
        EnvironmentPath.local(format(rules.relative(base, absolute) || "."), { reservedOnly: !enabled })
      // Never wake a cold/lazy sandbox Location just to stat the approval boundary before permission is granted.
      const ready =
        environment.available &&
        (environment.local || (yield* environments.availability(environment.id))._tag === "Ready")
      const boundary = (absolute: string) =>
        externalBoundary({
          absolute: AbsolutePath.make(absolute),
          targetEnvironment: environment,
          kind: input.kind,
          ready,
        })
      const judge = Effect.fnUntraced(function* (place: string) {
        const within = real.findIndex((folder) => FSUtil.contains(folder, place, rules))
        if (within >= 0) {
          const absolute = rules.join(
            folders[within]!,
            Where.asWritten(rules.relative(real[within]!, place), written),
          )
          return { absolute: AbsolutePath.make(absolute), resource: inside(absolute), environment } satisfies Target
        }
        const absolute = Where.same(place, written) ? written : Where.named(place)
        return {
          absolute: AbsolutePath.make(absolute),
          resource: format(absolute),
          externalDirectory: yield* boundary(absolute),
          environment,
        } satisfies Target
      })
      const leads = yield* really(written)
      const target = yield* judge(leads)
      if (!environment.local || Where.same(target.absolute, written) || Where.same(leads, written)) return target
      // From here on a link somebody made is on the way.
      const lexical = folders.some((folder) => FSUtil.contains(folder, written, rules))
      const link = {
        resource: lexical ? inside(written) : format(written),
        ...(lexical || !target.externalDirectory ? {} : { externalDirectory: yield* boundary(written) }),
      }
      const self = rules.join(yield* really(rules.dirname(written)), rules.basename(written))
      const entry = Where.same(self, leads) ? undefined : yield* judge(self)
      return { ...target, link, ...(entry ? { entry } : {}) } satisfies Target
    })
"""),
        ("""        action: "read",
        resources: [target.resource],
        save: [always(target)],
        ...Permission.invocation(context),
      })
      return target
""", """        action: "read",
        resources: names(target),
        save: [always(target)],
        ...Permission.invocation(context),
      })
      return target
"""),
    )
    # A rule counts by whichever name of a place it was written with, and for whatever the disk takes as that name.
    edit(
        "core/src/permission/policy.ts",
        ("""import { Wildcard } from "../util/wildcard.js"
""", """import { Wildcard } from "../util/wildcard.js"
import { Where } from "../where.js"
"""),
        ("""function matchesAction(rule: Permission.Rule, action: string) {""", """const PLAIN = /^[\\x00-\\x7f]*$/

/** jidai-code: whether a pattern speaks of a resource. A place on the disk has several names, such as `/tmp` and `/private/tmp`, and the disk several spellings for each. */
export function covers(action: string, resource: string, pattern: string, ignoreCase?: boolean) {
  if (Wildcard.match(resource, pattern, ignoreCase)) return true
  if (!pathActions.some((item) => item === action)) return false
  const names = Where.names(resource)
  if (names.some((name) => Wildcard.match(name, pattern, ignoreCase))) return true
  if (!ignoreCase || (PLAIN.test(resource) && PLAIN.test(pattern))) return false
  return names.some((name) => Wildcard.match(Where.fold(name), Where.fold(pattern)))
}

function matchesAction(rule: Permission.Rule, action: string) {"""),
        ("""  return rules.findLast((rule) => matchesAction(rule, action) && Wildcard.match(resource, rule.resource, ignoreCase))
""", """  return rules.findLast((rule) => matchesAction(rule, action) && covers(action, resource, rule.resource, ignoreCase))
"""),
    )
    # Whoever asks about a target asks by every name it has.
    for file, n in (("core/src/file-write.ts", 1), ("core/src/tool/plugin/image-generate.ts", 1)):
        edit(file, ("""resources: [target.resource],""", """resources: FileAccess.names(target),"""))
    edit("core/src/tool/plugin/artifact.ts", ("""resources: targets.map((target) => target.resource),""", """resources: targets.flatMap(FileAccess.names),"""))
    edit(
        "core/src/tool/plugin/machine.ts",
        ("""        yield* access.authorizeExternal([source, target], context)
""", """        yield* access.authorizeExternal([source, target, ...(move ? [FileAccess.removed(source)] : [])], context)
"""),
        ("""          resources: [source.resource],
""", """          resources: FileAccess.names(source),
"""),
        ("""        if (move) yield* fileWrite.authorize(source, context)
""", """        if (move) yield* fileWrite.authorize(FileAccess.removed(source), context)
"""),
        ("""          if (move) yield* source.environment.files.remove(source.absolute)
          return result
""", """          if (move) yield* source.environment.files.remove(FileAccess.removed(source).absolute)
          return result
"""),
        ("""          const write = policy.gateWrite(target.environment.files.writeStream(target.absolute, chunks))
""", """          const write = policy.gateWrite(target.environment.files.writeStream(target.absolute, chunks))
"""),
    )
    edit(
        "core/src/codemode/bun.ts",
        ("""      const info = yield* handle.target.environment.files.stat(handle.target.absolute)
      if (info.type === "directory")
        return yield* new Environment.WrongKind({ path: handle.target.absolute, actual: info.type })
      yield* host.fileWrite.authorize(handle.target, host.context)
      yield* handle.target.environment.files.remove(handle.target.absolute)
      // Removing a file builds no diff, so the change is recorded without counts.
      yield* CodeModeDiffs.record({ file: handle.target.resource, status: "deleted" })
""", """      const gone = FileAccess.removed(handle.target)
      const info = yield* gone.environment.files.stat(gone.absolute)
      if (info.type === "directory")
        return yield* new Environment.WrongKind({ path: gone.absolute, actual: info.type })
      if (gone !== handle.target) yield* host.access.authorizeExternal([gone], host.context)
      yield* host.fileWrite.authorize(gone, host.context)
      yield* gone.environment.files.remove(gone.absolute)
      // Removing a file builds no diff, so the change is recorded without counts.
      yield* CodeModeDiffs.record({ file: gone.resource, status: "deleted" })
"""),
    )
    edit(
        "core/src/tool/plugin/patch.ts",
        ("""              const resolveTarget = Effect.fnUntraced(function* (value: string) {
                const target = yield* access.resolve({ path: value, kind: "file" })
                if (!target.externalDirectory) return target
                yield* access.authorizeExternal([target], context, {
                  filepath: target.absolute,
                  parentDir: target.externalDirectory.directory,
                })
                return target
              })
""", """              const resolveTarget = Effect.fnUntraced(function* (value: string, removes = false) {
                const target = yield* access.resolve({ path: value, kind: "file" })
                const all = [target, ...(removes && target.entry ? [target.entry] : [])]
                const external = all.find((item) => item.externalDirectory)
                if (!external?.externalDirectory) return target
                yield* access.authorizeExternal(all, context, {
                  filepath: external.absolute,
                  parentDir: external.externalDirectory.directory,
                })
                return target
              })
"""),
        ("""                  const target = yield* resolveTarget(hunk.path)
""", """                  const removes = hunk.type === "delete" || (hunk.type === "update" && hunk.movePath !== undefined)
                  const target = yield* resolveTarget(hunk.path, removes)
"""),
        ("""                resources: [...new Set(targets.map((target) => target.resource))],
""", """                resources: [...new Set(targets.flatMap((target) => [...FileAccess.names(target), ...(target.entry ? [target.entry.resource] : [])]))],
"""),
        ("""                    if (change.type === "delete")
                      yield* change.target.environment.files
                        .remove(change.target.absolute)
""", """                    if (change.type === "delete")
                      yield* change.target.environment.files
                        .remove(FileAccess.removed(change.target).absolute)
"""),
        ("""                    if (moveTarget && !recased)
                      yield* change.target.environment.files
                        .remove(change.target.absolute)
""", """                    if (moveTarget && !recased)
                      yield* change.target.environment.files
                        .remove(FileAccess.removed(change.target).absolute)
"""),
    )


def search():
    """What reading asks about a search doesn't show: a line of a file with keys is the key. Such files are left out before anything is counted, and the note says so
    whether there are any or not. What a search says about a file it doesn't show would tell a key letter by letter."""
    edit(
        "core/src/tool/plugin/grep.ts",
        ("""              const cwd = type === "directory" ? root : path.dirname(root)
              const result = yield* ToolSearch.bounded(input.limit ?? FileSystem.DEFAULT_SEARCH_LIMIT, (limit) =>
                ripgrep.grep({
                  environment: target.environment,
                  cwd,
                  pattern: input.pattern,
                  file: type === "file" ? path.basename(root) : undefined,
                  include: input.include,
                  literal: input.literal,
                  caseSensitive: input.caseSensitive,
                  limit,
                }),
              )
""", """              const cwd = type === "directory" ? root : path.dirname(root)
              const reading = (names: string[]) => ({
                action: "read",
                resources: names,
                save: ["*"],
                ...Permission.invocation(context),
              })
              if (type === "file") yield* permission.assert(reading(FileAccess.names(target)))
              // Where reading asks about any file, the search asks once for all of them, and only files with keys and those that are refused stay out.
              const ordinary = reading([path.join(target.resource, "*")])
              const freely = yield* permission.allows(ordinary)
              const can = (request: Permission.AssertInput) =>
                permission.assertNotDenied(request).pipe(Effect.as(true), Effect.orElseSucceed(() => false))
              const agreed = type === "directory" && !freely && (yield* can(ordinary))
              if (agreed) yield* permission.assert(ordinary)
              const judged = new Map<string, boolean>()
              const shows = Effect.fnUntraced(function* (file: string) {
                const known = judged.get(file)
                if (known !== undefined) return known
                const request = yield* access.resolve({ path: path.join(cwd, file), kind: "file" }).pipe(
                  Effect.map((found) => reading(FileAccess.names(found))),
                  Effect.orElseSucceed(() => undefined),
                )
                const shown =
                  request !== undefined &&
                  (agreed
                    ? !/(^|[\\\\/.])env($|\\.(?!example$))/i.test(path.basename(file)) && (yield* can(request))
                    : yield* permission.allows(request).pipe(Effect.orElseSucceed(() => false)))
                judged.set(file, shown)
                return shown
              })
              const result = yield* ToolSearch.bounded(input.limit ?? FileSystem.DEFAULT_SEARCH_LIMIT, (limit) =>
                ripgrep.grep({
                  environment: target.environment,
                  cwd,
                  pattern: input.pattern,
                  file: type === "file" ? path.basename(root) : undefined,
                  include: input.include,
                  literal: input.literal,
                  caseSensitive: input.caseSensitive,
                  ...(type === "file" ? {} : { shows }),
                  limit,
                }),
              )
"""),
        ("""  const lines = matches.length === 0 ? ["No matches found"] : [`Found ${matches.length} matches`]
""", """  const lines =
    matches.length === 0
      ? ["No matches found. Files that reading asks about, such as .env, are never searched here: read them if it matters."]
      : [`Found ${matches.length} matches`]
"""),
    )


    edit(
        "core/src/ripgrep.ts",
        ("""  readonly caseSensitive?: boolean
  readonly limit: number
  readonly signal?: AbortSignal
}

export interface Interface {""", """  readonly caseSensitive?: boolean
  /** jidai-code: whether what was found in a file, named relative to `cwd`, may be shown. What isn't shown isn't counted either. */
  readonly shows?: (file: string) => Effect.Effect<boolean>
  readonly limit: number
  readonly signal?: AbortSignal
}

export interface Interface {"""),
        ("""                  Effect.mapError((cause) => failure("Invalid ripgrep match output", cause)),
                )
""", """                  Effect.mapError((cause) => failure("Invalid ripgrep match output", cause)),
                  Effect.flatMap((match) =>
                    input.shows
                      ? Effect.map(input.shows(match.path.text), (shown) => (shown ? match : undefined))
                      : Effect.succeed(match),
                  ),
                )
"""),
    )


def addresses():
    """Whoever agreed to one site hasn't agreed to where it sends one on. What they agree to on the way holds for this call, and no clock runs while they decide."""
    edit(
        "core/src/permission.ts",
        ("""// Tools copy optional inputs straight into metadata,""", """/** jidai-code: one site, with or without `www.` before its name. */
export const place = (url: string) => new URL(url).host.replace(/^www\\./, "")

// Tools copy optional inputs straight into metadata,"""),
    )
    edit(
        "core/src/tool/plugin/webfetch.ts",
        ("""              const { body, contentType } = yield* Effect.gen(function* () {
                const check = (next: string) =>
                  permission.assertNotDenied({
                    action: name,
                    resources: [next],
                    metadata: { ...input, url: next },
                    ...Permission.invocation(context),
                  })
""", """              const web = http
              const inTime = Effect.timeoutOrElse({
                duration: Duration.seconds(input.timeout ?? DEFAULT_TIMEOUT_SECONDS),
                orElse: () => Effect.fail(new Error("Request timed out")),
              })
              const { body, contentType } = yield* Effect.gen(function* () {
                const agreed = new Set([Permission.place(url)])
                const check = Effect.fnUntraced(function* (next: string) {
                  const request = {
                    action: name,
                    resources: [next],
                    metadata: { ...input, url: next },
                    ...Permission.invocation(context),
                  }
                  if (agreed.has(Permission.place(next))) return yield* permission.assertNotDenied(request)
                  yield* permission.assert({ ...request, save: Permission.site(next) })
                  agreed.add(Permission.place(next))
                })
                const http = { execute: (request: HttpClientRequest.HttpClientRequest) => inTime(web.execute(request)) }
"""),
        ("""                return { body: yield* collectBody(response), contentType }
              }).pipe(
                Effect.timeoutOrElse({
                  duration: Duration.seconds(input.timeout ?? DEFAULT_TIMEOUT_SECONDS),
                  orElse: () => Effect.fail(new Error("Request timed out")),
                }),
              )
""", """                return { body: yield* inTime(collectBody(response)), contentType }
              })
"""),
        ("""const execute = (
  http: HttpClient.HttpClient,
""", """const execute = (
  http: {
    readonly execute: (request: HttpClientRequest.HttpClientRequest) => Effect.Effect<HttpClientResponse.HttpClientResponse, Error>
  },
"""),
    )
    edit(
        "core/src/codemode/fetch.ts",
        ("""    const check = (next: string) =>
      permission.assertNotDenied({
        action: "webfetch",
        resources: [next],
        metadata: { ...display([next, init]), redirectedFrom: url },
        ...Permission.invocation(execution),
      })
    const signal = AbortSignal.any([execution.signal, AbortSignal.timeout(TIMEOUT_MS)])
""", """    const agreed = new Set([Permission.place(url)])
    const check = Effect.fnUntraced(function* (next: string) {
      const request = {
        action: "webfetch",
        resources: [next],
        metadata: { ...display([next, init]), redirectedFrom: url },
        ...Permission.invocation(execution),
      }
      if (agreed.has(Permission.place(next))) return yield* permission.assertNotDenied(request)
      yield* ask(permission, next, { ...request, save: Permission.site(next) })
      agreed.add(Permission.place(next))
    })
"""),
        ("""    for (let redirects = 0; ; redirects++) {
      const response""", """    for (let redirects = 0; ; redirects++) {
      const signal = AbortSignal.any([execution.signal, AbortSignal.timeout(TIMEOUT_MS)])
      const response"""),
    )


def conversations():
    """In a conversation in another folder everything there is inside. So opening one there, moving there and giving orders to one there is asked about like looking
    into that folder, and it is the real folder that counts."""
    edit(
        "core/src/tool/plugin/cross-session.ts",
        ("    const environment = yield* Environment.Service\n", "    const environment = yield* Environment.Service\n    const access = yield* FileAccess.Service\n"),
        ("""              const directory = AbsolutePath.make(
                FileAccess.resolvePath(from.location.directory, input.directory?.trim() ?? "."),
              )
              if (!(yield* fs.isDir(directory)))
                return yield* new ToolFailure({ message: `Directory does not exist: ${directory}` })
""", """              const written = AbsolutePath.make(
                FileAccess.resolvePath(from.location.directory, input.directory?.trim() ?? "."),
              )
              const there = yield* access.resolve({ path: written, kind: "directory" })
              if (!(yield* Effect.promise(() => PermissionPlaces.own(ctx.location, there.absolute))))
                yield* access.authorizeExternal([there], context)
              const directory = there.absolute
              if (!(yield* fs.isDir(directory)))
                return yield* new ToolFailure({ message: `Directory does not exist: ${directory}` })
"""),
        ("""              const target = yield* sessions.get(input.sessionID)
""", """              const target = yield* sessions.get(input.sessionID)
              if (target.location.workspaceID === undefined) {
                const there = yield* access.resolve({ path: target.location.directory, kind: "directory" })
                if (!(yield* Effect.promise(() => PermissionPlaces.own(ctx.location, there.absolute))))
                  yield* access.authorizeExternal([there], context)
              }
"""),
        ("""import { FileAccess } from "../../file-access.js"
""", """import { FileAccess } from "../../file-access.js"
import { PermissionPlaces } from "../../permission/places.js"
"""),
    )
    edit(
        "core/src/tool/plugin/opencode.ts",
        ("""                const directory = AbsolutePath.make(
                  FileAccess.resolvePath(session.location.directory, input.directory.trim()),
                )
""", """                const written = AbsolutePath.make(
                  FileAccess.resolvePath(session.location.directory, input.directory.trim()),
                )
"""),
        ("""                const target = yield* access.resolve({ path: directory, kind: "directory" })
                const worktrees = target.externalDirectory
                  ? yield* ctx.worktree.list({ projectID: ctx.location.project.id })
                  : []
                if (!worktrees.some((worktree) => FSUtil.contains(worktree.directory, directory)))
""", """                const target = yield* access.resolve({ path: written, kind: "directory" })
                const directory = target.absolute
                if (!(yield* Effect.promise(() => PermissionPlaces.own(ctx.location, directory))))
"""),
        ("""import { FSUtil } from "@opencode/util/fs-util"
""", ""),
        ("""                const target = yield* access.resolve({ path: input.directory, kind: "directory" })
                yield* permission.assert({
""", """                const target = yield* access.resolve({ path: input.directory, kind: "directory" })
                if (!(yield* Effect.promise(() => PermissionPlaces.own(ctx.location, target.absolute))))
                  yield* access.authorizeExternal([target], context)
                yield* permission.assert({
"""),
        ("""import { Permission } from "../../permission.js"
""", """import { Permission } from "../../permission.js"
import { PermissionPlaces } from "../../permission/places.js"
"""),
    )
    edit(
        "core/src/tool/plugin/cd.ts",
        ("""              if (target.externalDirectory) {
                const worktrees = target.environment.local
                  ? yield* ctx.worktree.list({ projectID: ctx.location.project.id })
                  : []
                if (!worktrees.some((worktree) => FSUtil.contains(worktree.directory, target.absolute)))
                  yield* access.authorizeExternal([target], context, { cd: true })
              }
""", """              if (target.externalDirectory) {
                const own =
                  target.environment.local &&
                  (yield* Effect.promise(() => PermissionPlaces.own(ctx.location, target.absolute)))
                if (!own) yield* access.authorizeExternal([target], context, { cd: true })
              }
"""),
        ("""import { FSUtil } from "@opencode/util/fs-util"
""", ""),
        ("""import { Flag } from "../../flag.js"
""", """import { Flag } from "../../flag.js"
import { PermissionPlaces } from "../../permission/places.js"
"""),
    )
    # Which worktrees there are the repository says, and it can name any folder. So the folder has to say it too, and whose they are is written down when they are made.
    edit(
        "core/src/worktree/git.ts",
        ("""import { canonical, DirectoryUnavailableError } from "./directory.js"
""", """import { canonical, DirectoryUnavailableError } from "./directory.js"
import { Where } from "../where.js"
"""),
        ("""      const entries = yield* git.worktree.list(repository)
""", """      const entries = yield* Effect.filter(yield* git.worktree.list(repository), (entry) =>
        entry.kind === "main"
          ? Effect.succeed(true)
          : Effect.promise(() => Where.belongs(entry.directory, repository.commonDirectory)),
      )
"""),
    )
    edit(
        "core/src/worktree.ts",
        ("""import { Project } from "./project.js"
""", """import { Project } from "./project.js"
import { PermissionPlaces } from "./permission/places.js"
"""),
        ("""      const result = { directory: yield* canonical(fs, created.directory) }
""", """      const result = { directory: yield* canonical(fs, created.directory) }
      yield* Effect.promise(() => PermissionPlaces.made(result.directory, sourceDirectory))
"""),
    )


def projects():
    """What a folder says about itself in its .git: that its files lie elsewhere (core.worktree), so that everything there would count as inside, or which project it
    is, and with that which "always" holds in it."""
    edit(
        "core/src/git.ts",
        ("""        worktree: AbsolutePath.make(topLevel ? resolvePath(cwd, topLevel) : cwd),
""", """        // jidai-code: its files lie beside its .git, whatever its settings say.
        worktree: AbsolutePath.make(topLevel ? yield* fs.resolve(cwd) : cwd),
"""),
    )
    # Mercurial starts the extensions a repository's own settings name. Not when it is only asked what is there.
    for file, n in (("core/src/project.ts", 1), ("core/src/plugin/vcs/hg.ts", 1)):
        sweep([lib.ROOT / file], r'HGPLAIN: "1"', 'HGPLAIN: "1", HGRCSKIPREPO: "1"', n, "what Mercurial is started with")
    edit(
        "core/src/permission.ts",
        ("""import { PermissionSaved } from "./permission/saved.js"
""", """import { PermissionSaved } from "./permission/saved.js"
import { PermissionPlaces } from "./permission/places.js"
"""),
        ("""    const savedPolicy = Effect.fnUntraced(function* () {
      return PermissionPolicy.fromRules(
        (yield* saved.list({ projectID: location.project.id })).map(
""", """    const place = Effect.promise(() => PermissionPlaces.here(location))
    const savedPolicy = Effect.fnUntraced(function* () {
      const given = PermissionPlaces.given(yield* place)
      return PermissionPolicy.fromRules(
        (yield* saved.list()).filter((item) => given(item.id)).map(
"""),
        ("""              resources: existing.request.save,
            })
          }
""", """              resources: existing.request.save,
            })
            const all = yield* saved.list({ projectID: location.project.id })
            const mine = all.filter(
              (item) => item.action === existing.request.action && existing.request.save?.includes(item.resource),
            )
            const known = new Set((yield* saved.list()).map((item) => item.id as string))
            const at = yield* place
            yield* Effect.sync(() => PermissionPlaces.add(mine.map((item) => item.id), at, known))
          }
"""),
    )
    # Whoever doesn't want what a folder says about how to work in it doesn't want it from a folder below either.
    edit(
        "core/src/tool/plugin/read.ts",
        ("""                  names: InstructionDiscovery.filenames(discovery),
""", """                  names: discovery.project ? InstructionDiscovery.filenames(discovery) : [],
"""),
    )
    # What stands in AGENTS.md goes to the model at once. So a link by that name is followed to instructions, and to nothing else.
    edit(
        "core/src/session/instructions.ts",
        ("""import { Location } from "../location.js"
""", """import { Location } from "../location.js"
import { Where } from "../where.js"
"""),
        ("""  Effect.forEach(targets, (target) => readFile(environment, target, formatPath(target)), {
    concurrency: "unbounded",
  })""", """  Effect.forEach(
    targets,
    (target) =>
      Effect.flatMap(
        "local" in environment && environment.local ? Effect.promise(() => Where.instructs(target)) : Effect.succeed(true),
        (instructs) => (instructs ? readFile(environment, target, formatPath(target)) : Effect.undefined),
      ),
    { concurrency: "unbounded" },
  )"""),
    )


def lasting():
    """A yes for always isn't offered for what can't be undone or runs whatever it is handed (own/core/src/shell/lasting.ts)."""
    edit(
        "core/src/shell/permissions.ts",
        ('import { ShellParse } from "./parse.js"\n', 'import { ShellLasting } from "./lasting.js"\nimport { ShellParse } from "./parse.js"\n'),
        ("  return [external, command].flatMap((request) =>\n    request ? [{ ...request, save: input.once ? undefined : request.save }] : [],\n  )\n", """  const lasts = !input.once && ShellLasting.all(parsed.commands.map((command) => command.save))
  return [external, command].flatMap((request) =>
    request ? [{ ...request, save: input.once || (request === command && !lasts) ? undefined : request.save }] : [],
  )
"""),
    )


def run():
    paths()
    search()
    addresses()
    conversations()
    projects()
    lasting()
