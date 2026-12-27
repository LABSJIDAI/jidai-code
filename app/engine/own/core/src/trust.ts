export * as Trust from "./trust.js"

import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { isDeepStrictEqual } from "node:util"
import { Directory, Document, Info, type Entry } from "@opencode/schema/config"
import { ConfigAgent } from "@opencode/schema/config/agent"
import { ConfigMCP } from "@opencode/schema/config/mcp"
import type { ConfigPolicy } from "@opencode/schema/config/policy"
import type { Permission } from "@opencode/schema/permission"
import { Global } from "@opencode/util/global"
import { isRecord } from "@opencode/util/record"
import { PermissionPlaces } from "./permission/places.js"

// jidai-code: a project can bring programs and rules of its own, and the release starts them the moment a folder is opened. Here nothing of that
// counts until the person has said yes to it for the folder it lies in.
//
// Each thing is judged by itself, by whoever is about to use it and as it is about to be used: a setting after it was read and put into its last shape,
// an agent after its file was read. So nobody has to read the same files a second time and in the same way, and what isn't allowed is simply not there.
// A yes is to what the person was shown and to nothing else. When something is added or says something else, that is asked about, and the rest goes on.
//
// Only a rule that forbids needs more. It holds until the person agrees that it is gone or another one: otherwise the agent could get rid of it by
// writing a file. It is kept with where it stood, and stands there again when it is missing, as if nobody had touched the file.

/** What only says how something looks, how much of it is kept, or which model is asked first. Everything else is asked about, also what comes with a later release. */
const HARMLESS = new Set([
  ...["$schema", "model", "username", "timezone"],
  ...["watcher", "media", "tool_output", "compaction"],
])
/** The same for an agent. What it is told is a text, as in AGENTS.md, but somebody has to say that it is there. */
const LOOKS = new Set(["model", "color", "steps"])
const QUIET = new Set([...LOOKS, "description", "system"])

export type What = "programs" | "servers" | "rules" | "providers" | "commands" | "other"
const KIND: Record<string, What> = {
  ...{ shell: "programs", plugins: "programs", formatter: "programs", lsp: "programs" },
  ...{ mcp: "servers", permissions: "rules", policies: "rules" },
  ...{ providers: "providers", identities: "providers" },
  ...{ commands: "commands", agents: "commands" },
}
const ORDER: readonly What[] = ["programs", "servers", "rules", "providers", "commands", "other"]

type Policies = readonly ConfigPolicy.Info[]
/** Rules with one among them that forbids or asks. The last rule that fits counts, so they are kept together and in their order. */
interface Rules {
  readonly agent?: string
  readonly permissions?: Permission.Ruleset
  readonly policies?: Policies
}
/** One thing that counts as a whole or not at all. */
interface Piece {
  /** Where it stands. There can only be one of it there. */
  readonly key: string
  readonly what: What
  /** How the person sees it, a line for each thing it says. */
  readonly says: readonly string[]
  /** What stands before each of these lines. */
  readonly of?: string
  /** What a yes to it is remembered by. */
  readonly id: string
  readonly rules?: Rules
  /** It isn't there any more, and was only a rule. */
  readonly gone?: boolean
}
export interface Asks {
  /** The folder it lies in, by its real place. */
  readonly folder: string
  /**
   * Not answered yet, for the first time or after something else was, or what the answer was. Rules that are gone are asked about by themselves, and are
   * `kept` when the person doesn't let them go.
   */
  readonly state: "new" | "changed" | "refused" | "allowed" | "gone" | "kept"
  readonly brings: readonly { readonly what: What; readonly count: number; readonly says: readonly string[] }[]
  /** How many more there are than are shown at once. They are asked about afterwards. */
  readonly more: number
  /** Whether all that is listed is shown to its end. Otherwise nobody can agree to it. */
  readonly whole: boolean
  /** Which of it was shown. */
  readonly print: string
}
interface Answer {
  readonly allowed: ReadonlySet<string>
  readonly refused: ReadonlySet<string>
  /** The rules that were last in force here and forbid something: by the opened folder, for a project and its worktrees, and by where they stand. */
  readonly holds: Readonly<Record<string, Readonly<Record<string, Rules>>>>
}
const NONE: Answer = { allowed: new Set(), refused: new Set(), holds: {} }

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32)
/** Where something really is, or would be if it were there: a folder can be away for a moment. */
const real = (place: string): string => {
  try {
    return realpathSync(place)
  } catch {
    const above = path.dirname(place)
    return above === place ? place : path.join(real(above), path.basename(place))
  }
}
const inside = (folder: string, place: string) => {
  const way = path.relative(folder, place)
  return way !== ".." && !way.startsWith(`..${path.sep}`) && !path.isAbsolute(way)
}

// ---- The answers ----------------------------------------------------------------------------------------------------------------------------------

/** A file for each folder, so that two windows answering for two folders don't write over each other. */
const file = (place: string) => path.join(Global.Path.data, "trusted-folders", `${hash(place)}.json`)
const answers = new Map<string, { readonly at: string; readonly answer: Answer; readonly stamp: string }>()
const isRules = (value: unknown): value is Rules =>
  isRecord(value) &&
  [value.permissions ?? [], value.policies ?? []].every(
    (all) =>
      Array.isArray(all) &&
      all.every(
        (rule) => isRecord(rule) && [rule.action, rule.resource, rule.effect].every((one) => typeof one === "string"),
      ),
  )
const held = (value: unknown): Answer["holds"] =>
  Object.fromEntries(
    Object.entries(isRecord(value) ? value : {}).map(([folder, all]) => [
      folder,
      Object.fromEntries(
        Object.entries(isRecord(all) ? all : {}).filter((one): one is [string, Rules] => isRules(one[1])),
      ),
    ]),
  )
const words = (value: unknown) => new Set(Array.isArray(value) ? value.filter((one) => typeof one === "string") : [])
function known(place: string) {
  let at = ""
  try {
    const { mtimeMs, ctimeMs, size, ino } = statSync(file(place))
    at = [mtimeMs, ctimeMs, size, ino].join(":")
  } catch {
    // Not asked yet.
  }
  const have = answers.get(place)
  if (have?.at === at) return have
  let answer = NONE
  try {
    const read: unknown = at ? JSON.parse(readFileSync(file(place), "utf8")) : undefined
    if (isRecord(read) && read.folder === place)
      answer = {
        allowed: words(read.allowed),
        refused: words(read.refused),
        holds: held(read.holds),
      }
  } catch {
    // Damaged. Then it is asked again.
  }
  const next = { at, answer, stamp: hash([[...answer.allowed], [...answer.refused]]) }
  answers.set(place, next)
  return next
}
function keep(place: string, answer: Answer) {
  const at = file(place)
  mkdirSync(path.dirname(at), { recursive: true })
  const beside = `${at}.${process.pid}`
  // An empty one says that a worktree has let go what holds in its project.
  const holds = Object.fromEntries(
    Object.entries(answer.holds).filter(([folder, rules]) => folder !== place || Object.keys(rules).length > 0),
  )
  writeFileSync(
    beside,
    JSON.stringify({ folder: place, allowed: [...answer.allowed], refused: [...answer.refused], holds }),
    { mode: 0o600 },
  )
  renameSync(beside, at)
}
const there = (folder: string) => statSync(folder, { throwIfNoEntry: false })?.isDirectory() === true
/** Whether two lists of rules are the same one. */
export const same = (one: unknown, other: unknown) => isDeepStrictEqual(json(one), json(other))

// ---- How a thing is shown --------------------------------------------------------------------------------------------------------------------------

/** One line for each thing: a name with a line break in it must not pass for two. Signs that hide are made visible where it is handed on (src/plugin/rpc.ts). */
const line = (text: string) =>
  text.replace(/\r\n|[\r\n\u0085\u2028\u2029]/g, " ⏎ ").replace(/\s{20,}/g, (gap) => ` [${gap.length}] `)
const compact = (value: unknown) => (typeof value === "string" ? value : (JSON.stringify(value) ?? ""))
const nothing = (value: unknown) =>
  value === undefined ||
  value === null ||
  (Array.isArray(value) && value.length === 0) ||
  (isRecord(value) && Object.keys(value).length === 0)
const word = (value: unknown) => (typeof value === "string" && !/^$|\s/.test(value) ? value : JSON.stringify(value))

/** A setting in a line, what is started or asked for first, and then all the rest of it. */
function detail(value: unknown): string {
  if (!isRecord(value)) return compact(value)
  const { package: name, command, url, ...rest } = value
  const first = [name, Array.isArray(command) ? command.map(word).join(" ") : command, url].filter(
    (part) => !nothing(part),
  )
  return [...first.map(compact), ...(nothing(rest) ? [] : [JSON.stringify(rest)])].join("  ")
}
const row = (rule: unknown) =>
  isRecord(rule)
    ? `${compact(rule.action)}${rule.resource === "*" ? "" : ` ${compact(rule.resource)}`}: ${compact(rule.effect)}`
    : compact(rule)

/** The same with its keys in one order, so that a file that was only tidied isn't another one. What has an order of its own is a list by now. */
const sorted = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(sorted)
    : isRecord(value)
      ? Object.fromEntries(
          Object.keys(value)
            .toSorted()
            .map((key) => [key, sorted(value[key])]),
        )
      : value

// ---- What a settings file brings ------------------------------------------------------------------------------------------------------------------

/** A part of a settings file, and how to put it back into one. */
interface Part {
  /** The setting, and which one of it if there are several. */
  readonly at: readonly string[]
  readonly value: unknown
  /** One of a list. */
  readonly listed?: boolean
}
/** Every setting by itself. A list or a set of names is taken apart, except rules, which count together. */
function parts(info: Record<string, unknown>): Part[] {
  return Object.entries(info).flatMap(([key, value]): Part[] => {
    if (HARMLESS.has(key) || value === undefined) return []
    if (key === "permissions" || key === "policies") return nothing(value) ? [] : [{ at: [key], value }]
    if (key === "mcp" && isRecord(value)) {
      const { servers, timeout: _, ...rest } = value
      // Something that comes with a later release. Then all of it counts or nothing.
      if (!nothing(rest)) return [{ at: [key], value }]
      return isRecord(servers) ? Object.entries(servers).map(([name, one]) => ({ at: [key, name], value: one })) : []
    }
    // Switched off. Everything else, also an empty one, switches on all that the engine knows by itself, and that can be a program of the project.
    if (key === "formatter" || key === "lsp") return value === false ? [] : [{ at: [key], value }]
    if (Array.isArray(value)) return value.map((one, i) => ({ at: [key, String(i)], value: one, listed: true }))
    if (!isRecord(value) || nothing(value) || (KIND[key] ?? "other") === "other")
      return nothing(value) ? [] : [{ at: [key], value }]
    return Object.entries(value).map(([name, one]) => ({ at: [key, name], value: one }))
  })
}
/** An agent without what it is told and how it looks. */
const loud = (agent: unknown) =>
  isRecord(agent)
    ? Object.fromEntries(Object.entries(agent).filter(([key, value]) => !QUIET.has(key) && value !== undefined))
    : {}
function agent(name: string, one: unknown): Pick<Piece, "says" | "of"> {
  const { permissions, ...rest } = loud(one)
  const rows = Array.isArray(permissions) ? permissions.map(row) : []
  const all = [...rows, ...(nothing(rest) ? [] : [JSON.stringify(rest)])]
  const of = `${line(name)}  `
  return all.length ? { of, says: all.map((said) => of + line(said)) } : { says: [line(name)] }
}
function shows({ at: [key = "", name], value }: Part): string[] {
  if (key === "permissions" || key === "policies") return Array.isArray(value) ? value.map(row) : [compact(value)]
  if (key === "commands") return [`/${name}: ${isRecord(value) ? withTemplate(value) : compact(value)}`]
  if (key === "plugins") return [detail(value)]
  if (key === "formatter" || key === "lsp")
    return [
      `${key}: on`,
      ...(isRecord(value) ? Object.entries(value).map(([name, one]) => `${key}: ${name}  ${detail(one)}`) : []),
    ]
  if (name === undefined || KIND[key] === undefined) return [`${key}: ${compact(value)}`]
  return [`${name}: ${detail(value)}`]
}
function withTemplate({ template, ...rest }: Record<string, unknown>) {
  return [compact(template), ...(nothing(rest) ? [] : [JSON.stringify(rest)])].join("  ")
}

const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value) ?? "null")
/** The file as it is written and with its variables filled in, both in the shape it is used in. */
const texts = new WeakMap<Document, { readonly written: unknown; readonly filled: unknown }>()
export const written = (document: Document, written: unknown, filled: unknown) =>
  void texts.set(document, { written: json(written), filled })

/** Two trees that differ in nothing but some of their texts, as one. Undefined if they differ in more. `way` is how one gets to a text. */
function both(
  as: unknown,
  is: unknown,
  text: (as: string, is: string, way: readonly string[]) => string,
  way: readonly string[] = [],
): unknown {
  if (typeof as === "string" && typeof is === "string") return as === is ? is : text(as, is, way)
  if (Array.isArray(as) && Array.isArray(is)) {
    if (as.length !== is.length) return undefined
    const all = is.map((one, i) => both(as[i], one, text, way))
    return all.includes(undefined) ? undefined : all
  }
  if (isRecord(as) && isRecord(is)) {
    if (!isDeepStrictEqual(Object.keys(as), Object.keys(is))) return undefined
    const all = Object.keys(is).map((key) => [key, both(as[key], is[key], text, [...way, key])] as const)
    return all.some(([, one]) => one === undefined) ? undefined : Object.fromEntries(all)
  }
  return as === is ? is : undefined
}
/** Where a key belongs. One that is renewed is no other setting. */
const KEYS = new Set(["headers", "environment", "oauth", "settings", "options", "request"])

const FORBIDS = (rules: Rules) =>
  rules.permissions?.some((rule) => rule.effect !== "allow") || rules.policies?.some((rule) => rule.effect === "deny")
function rules({ at: [key, name] }: Part, value: unknown): Rules | undefined {
  const found: Rules =
    key === "permissions"
      ? { permissions: value as Permission.Ruleset }
      : key === "policies"
        ? { policies: value as Policies }
        : key === "agents" && isRecord(value) && Array.isArray(value.permissions)
          ? { agent: name!, permissions: value.permissions as unknown as Permission.Ruleset }
          : {}
  return FORBIDS(found) ? found : undefined
}

interface Settings {
  readonly all: readonly { readonly part: Part; readonly piece?: Piece }[]
}
const settings = new WeakMap<Document, Settings>()
/** What is asked about in a settings file, judged as it will be used. What lies in one of `roots` is the project's. */
function pieces(document: Document, folder: string, roots: readonly string[]): Settings {
  const have = settings.get(document)
  if (have) return have
  const at = document.path!
  const name = path.relative(folder, at)
  const is = parts(json(document.info) as Record<string, unknown>)
  // Where a variable stands inside of a text the file is shown as it is written, since what is filled in can be a key of the person's. This is only true
  // if filling it in leads to the very same setting. A variable in a name, or one that begins a remark, can say something else than it seems to.
  const text = texts.get(document)
  const as = isRecord(text?.written) ? parts(text.written) : undefined
  const filled = isRecord(text?.filled) ? parts(text.filled) : undefined
  const same = as?.length === is.length && as.every((part, i) => isDeepStrictEqual(part.at, is[i]!.at))
  /**
   * A text as it is written, with what a file of the project says in it. One of the person's is only named, since it can be a key, but it is said where it
   * really is, and, unless a key belongs there, by a print whether it still says the same.
   */
  const reads = (secret: boolean) => (as: string, is: string, way: readonly string[]) => {
    const said: string[] = []
    const env = as.replace(/\{env:([^}]+)\}/g, (_, name: string) => process.env[name] || "")
    const again = env.replace(/\{file:([^}]+)\}/g, (_, name: string) => {
      const own = name.startsWith("~/")
      const named = own ? path.join(homedir(), name.slice(2)) : path.resolve(path.dirname(at), name)
      const to = real(named)
      let text = ""
      try {
        if (statSync(to).isFile()) text = readFileSync(to, "utf8").trim()
      } catch {
        // Then it says nothing.
      }
      if (!own && roots.some((root) => inside(root, to))) said.push(text)
      else if (!secret && !way.some((key) => KEYS.has(key))) said.push(`[${to}, ${hash(text).slice(0, 12)}]`)
      else if (!own && roots.some((root) => inside(root, named))) said.push(`[${to}]`)
      return text
    })
    // It says something else by now. Then all of it is shown.
    return again === is ? [as, ...said].join(" → ") : is
  }
  const all = is.map((part, i) => {
    const key = part.at[0]!
    // Which model somebody asks, and nothing else.
    if (key === "agents" && isRecord(part.value) && Object.keys(part.value).every((name) => LOOKS.has(name)))
      return { part }
    const plain = same && isDeepStrictEqual(filled?.[i]?.value, part.value) ? as[i]!.value : part.value
    const shown = both(plain, part.value, reads(KIND[key] === "providers")) ?? part.value
    // The place in a list isn't where something stands: it moves when something is put before it.
    const place = ["settings", name, key, ...(part.listed ? [] : part.at.slice(1))].join("\0")
    const found = rules(part, part.value)
    const piece: Piece = {
      key: place,
      what: KIND[key] ?? "other",
      ...(key === "agents" ? agent(part.at[1]!, shown) : { says: shows({ at: part.at, value: shown }).map(line) }),
      id: hash([place, sorted(key === "agents" ? loud(shown) : shown)]),
      ...(found ? { rules: found } : {}),
    }
    return { part, piece }
  })
  const made = { all }
  settings.set(document, made)
  return made
}
/** The settings file with only those of its parts that count, and `held` in place of rules that don't. */
function only(document: Document, from: Settings, counts: ReadonlySet<Piece>, held: readonly Rules[]): Document {
  const info: Record<string, unknown> = { ...document.info }
  const gone = from.all.filter(({ piece }) => piece && !counts.has(piece)).map(({ part }) => part.at)
  for (const [key, name] of gone) {
    const value = info[key!]
    if (name === undefined) delete info[key!]
    else if (key === "mcp" && value instanceof ConfigMCP.Info)
      info[key] = new ConfigMCP.Info({
        ...value,
        servers: without(value.servers ?? {}, name),
      })
    else if (Array.isArray(value)) {
      const places = new Set(gone.flatMap(([other, i]) => (other === key ? [Number(i)] : [])))
      // All of them at once: the places move.
      if (Number(name) === Math.min(...places)) info[key!] = value.filter((_, i) => !places.has(i))
    } else if (isRecord(value)) info[key!] = without(value, name)
  }
  for (const { permissions, policies } of held)
    Object.assign(info, permissions && { permissions }, policies && { policies })
  return new Document({ type: "document", path: document.path, info: new Info(info) })
}
const without = <A>(value: Record<string, A>, name: string): Record<string, A> =>
  Object.fromEntries(Object.entries(value).filter(([key]) => key !== name))

// ---- What is opened -------------------------------------------------------------------------------------------------------------------------------

interface Folder {
  readonly real: string
  /** Whom an answer is for: a worktree made here is the project it was made from. */
  readonly place: string
  /** Where it would be if no link had been put on the way to it. */
  readonly names: readonly string[]
  /** Nothing in it is asked about. */
  readonly free: boolean
}
interface Opened {
  /** The whole project, or nothing if the person's own folder lies in it: then it isn't one whose files could be shown. */
  readonly root?: string
  /** Every folder that a project's settings can lie in, there or not, from the outermost, by the name it was opened with. */
  readonly folders: ReadonlyMap<string, Folder>
  /** Every file and folder that settings can be in, in the order they are read. */
  readonly order: readonly string[]
  /** It wasn't there when they were read. */
  readonly away: boolean
  /** What each part of the engine found, by the folder and by who looks. */
  readonly found: Map<string, Map<string, readonly Piece[]>>
}
const open = new Map<string, Opened>()
const reloads = new Map<symbol, () => void>()
const current = new Map<string, symbol>()
/** Who shows what is asked, for each opened folder. */
const listeners = new Map<string, () => void>()
const owners = new WeakMap<Entry, { readonly directory: string; readonly folder: string }>()

/** The folder itself and all above it, from the outermost. */
const above = (folder: string): string[] => {
  const up = path.dirname(folder)
  return up === folder ? [folder] : [...above(up), folder]
}
function where(folder: string): Folder {
  const at = real(folder)
  const place = PermissionPlaces.origin(at)
  const names = above(folder)
    .map((prefix) => path.join(real(prefix), path.relative(prefix, folder)))
    .filter((name) => name !== at)
  // What lies in the home folder itself the person has put there.
  const free = process.env.JIDAI_CODE_TRUST_PROJECTS === "1" || place === real(Global.Path.home)
  return { real: at, place, names: [...new Set(names)], free }
}
/** Says which folder is opened, and what settings files and folders of a project are called, in the order they are read. */
export function look(
  directory: string,
  root: string,
  names: readonly string[],
  roots: readonly string[],
  /** Whether it was there when the settings were looked for. */
  seen: boolean,
) {
  const home = real(Global.Path.home)
  const before = open.get(directory)
  const folders = above(path.resolve(directory))
  const next = new Map(folders.map((folder) => [folder, where(folder)] as const))
  const top = real(root)
  open.set(directory, {
    ...(inside(top, home) ? {} : { root: top }),
    away: !seen,
    folders: next,
    order: [
      ...folders.flatMap((folder) => names.map((name) => path.join(folder, name))),
      ...folders.flatMap((folder) =>
        roots.flatMap((own) => [...names.map((name) => path.join(folder, own, name)), path.join(folder, own)]),
      ),
    ],
    found: new Map([...(before?.found ?? [])].filter(([folder]) => next.has(folder))),
  })
}
/** Says that an entry is a project's, and which folder it lies in. It stays so for as long as anybody holds the entry. */
export const own = (entry: Entry, directory: string, folder: string) => void owners.set(entry, { directory, folder })

/** Changes when the person has answered, here or in another window, and when the opened folder is another one or away. */
export const stamp = (directory: string) =>
  [
    there(directory) ? real(directory) : "away",
    ...[...(open.get(directory)?.folders.values() ?? [])].map(({ place }) => known(place).stamp),
  ].join()

/** The rules that forbid something and were last in force in a folder, by where they stood. `moved` are those from where it was before it became a link. */
function remembered(at: Folder) {
  const { holds } = known(at.place).answer
  // A new worktree starts with those of the project it was made from.
  const own = holds[at.real] ?? holds[at.place] ?? {}
  const moved = Object.assign(
    {},
    ...at.names.map((name) => {
      const place = PermissionPlaces.origin(name)
      const { holds } = known(place).answer
      return holds[name] ?? holds[place] ?? {}
    }),
  ) as Readonly<Record<string, Rules>>
  return { own, moved }
}
/**
 * Where a conversation can't go by itself: to a folder where a rule that forbids something here neither holds nor was let go. It is asked by the rule and not
 * by the place, since the same place can be reached in several ways, and a worktree can be older than the rule.
 */
export function leaves(directory: string, to: string): string | undefined {
  const target = above(path.resolve(to)).map(where)
  const holding = new Set(
    target.flatMap((at) => {
      const { own, moved } = remembered(at)
      return Object.values({ ...moved, ...own }).map((rules) => JSON.stringify(sorted(rules)))
    }),
  )
  for (const at of open.get(directory)?.folders.values() ?? []) {
    if (at.free) continue
    const { own, moved } = remembered(at)
    for (const [key, rules] of Object.entries({ ...moved, ...own })) {
      if (holding.has(JSON.stringify(sorted(rules)))) continue
      const gone = absence(key, rules).id
      if (target.some(({ place }) => known(place).answer.allowed.has(gone))) continue
      return `A rule in ${at.real} forbids something, and it doesn't hold in ${to}. A worktree made with worktree_create takes the rules of the project along. Anywhere else only the person can take this, in the app.`
    }
  }
  return undefined
}

/** A rule that forbids and isn't there any more. */
const absence = (key: string, rules: Rules): Piece => ({
  key,
  what: "rules",
  says: rows(rules).map((said) => `${named(rules)}${said}`),
  // With what it said: who has let one go hasn't let go the next one in the same place.
  id: hash([key, "gone", rules]),
  gone: true,
})
const named = (rules: Rules) => (rules.agent === undefined ? "" : `${line(rules.agent)}  `)
const rows = (rules: Rules) => [...(rules.permissions ?? []), ...(rules.policies ?? [])].map((rule) => line(row(rule)))
/** What rules say now, beside what they said when the person allowed them. */
function beside(piece: Piece, before: Rules | undefined): Piece {
  if (!before) return piece
  const of = piece.of ?? ""
  const old = rows(before)
  const now = piece.says.map((said) => said.slice(of.length))
  return {
    ...piece,
    says: [
      ...old.filter((said) => !now.includes(said)).map((said) => `− ${of || named(before)}${said}`),
      ...now.map((said) => `${old.includes(said) ? "" : "+ "}${of}${said}`),
    ],
  }
}

/**
 * Notes what somebody found in a folder, and says which of it counts. `held` are the rules from before in place of those that don't count, or that are
 * gone, by where they stood.
 */
function sift(
  directory: string,
  folder: string,
  who: string,
  all: readonly Piece[],
): { readonly counts: ReadonlySet<Piece>; readonly held: ReadonlyMap<string, Rules> } {
  const opened = open.get(directory)
  const at = opened?.folders.get(folder)
  // Nobody has said where it lies, so nobody can have been asked.
  if (!opened || !at) return { counts: new Set(), held: new Map() }
  if (at.free) return { counts: new Set(all), held: new Map() }
  const { answer } = known(at.place)
  const { own, moved } = remembered(at)
  const before = { ...moved, ...own }
  const after: Record<string, Rules> = { ...own }
  const counts = new Set<Piece>()
  const held = new Map<string, Rules>()
  const shown: Piece[] = []
  for (const piece of all) {
    const rules = before[piece.key]
    // Where the folder was before, another rule stood there. A yes to this one alone doesn't say that the other may go.
    const other = rules && !own[piece.key] && !isDeepStrictEqual(json(piece.rules), rules)
    const one = other ? { ...piece, id: hash([piece.id, "instead", rules]) } : piece
    if (answer.allowed.has(one.id)) {
      counts.add(piece)
      shown.push(one)
      if (piece.rules) after[piece.key] = json(piece.rules) as Rules
      else delete after[piece.key]
      continue
    }
    if (rules) held.set(piece.key, rules)
    shown.push(beside(one, rules))
  }
  const keys = new Set(all.map((piece) => piece.key))
  for (const [key, rules] of Object.entries(before)) {
    if (!key.startsWith(`${who}\0`) || keys.has(key)) continue
    const piece = absence(key, rules)
    if (answer.allowed.has(piece.id)) delete after[key]
    else {
      held.set(key, rules)
      shown.push(piece)
    }
  }
  const has = answer.holds[at.real]
  if (has ? !isDeepStrictEqual(has, after) : Object.keys(own).length > 0 || Object.keys(after).length > 0)
    keep(at.place, { ...answer, holds: { ...answer.holds, [at.real]: after } })
  note(directory, folder, who, shown)
  return { counts, held }
}
function note(directory: string, folder: string, who: string, pieces: readonly Piece[]) {
  const found = open.get(directory)!.found
  const slots = found.get(folder) ?? new Map<string, readonly Piece[]>()
  found.set(folder, slots)
  const same = (one: readonly Piece[]) => JSON.stringify(one.map(({ id, says }) => [id, says]))
  if (same(slots.get(who) ?? []) === same(pieces)) return
  slots.set(who, pieces)
  listeners.get(directory)?.()
}

/** Where all that a project brings is put, in the order it is read. It is always there, and empty. */
export const REST = new Document({ type: "document", info: new Info({}) })
const holding = new WeakSet<Document>()
/** Whether these are only the rules of an agent, and not the agent. */
export const holds = (document: Document) => holding.has(document)
/** Rules from before as settings of their own, for where they stood. Those of an agent hold for an agent that is there, and don't make one. */
function stands(rules: Rules): Document {
  const print = JSON.stringify(rules)
  const have = stood.get(print)
  if (have) return have
  const { agent, permissions, policies } = rules
  const info =
    agent === undefined
      ? new Info({ ...(permissions && { permissions }), ...(policies && { policies }) })
      : new Info({ agents: { [agent]: ConfigAgent.Info.make({ permissions }) } })
  const document = new Document({ type: "document", info })
  if (agent !== undefined) holding.add(document)
  stood.set(print, document)
  return document
}
/** The same is given out as the same, so that nobody takes it for a change. */
const stood = new Map<string, Document>()

const made = new WeakMap<Document, Map<string, Document>>()
/** What counts of a project's settings at this moment, among all the others. Its own folders are looked into by others, who ask with `files` and `agents`. */
export function entries(directory: string, all: readonly Entry[]): Entry[] {
  const opened = open.get(directory)
  if (!opened) return all.filter((entry) => !owners.has(entry) && entry !== REST)
  /** What stands in each place. */
  const placed = new Map<string, Entry[]>()
  const put = (at: string, ...more: Entry[]) => placed.set(at, [...(placed.get(at) ?? []), ...more])
  for (const [folder, at] of opened.folders) {
    const mine = all.filter((entry) => owners.get(entry)?.folder === folder)
    if (at.free) {
      for (const entry of mine) put(entry.path!, entry)
      continue
    }
    const documents = mine.filter((entry): entry is Document => entry.type === "document")
    const shown = [...(opened.root ? [opened.root] : []), ...(inside(at.real, real(Global.Path.home)) ? [] : [at.real])]
    const found = new Map(documents.map((document) => [document, pieces(document, folder, shown)] as const))
    const { counts, held } = sift(
      directory,
      folder,
      "settings",
      [...found.values()].flatMap(({ all }) => all.flatMap(({ piece }) => piece ?? [])),
    )
    const left = new Map(held)
    for (const [entry, from] of found) {
      const name = path.relative(folder, entry.path!)
      const here = [...held].filter(([key]) => key.startsWith(`settings\0${name}\0`))
      for (const [key] of here) left.delete(key)
      const rules = here.flatMap(([, one]) => (one.agent === undefined ? [one] : []))
      const agents = here.flatMap(([, one]) => (one.agent === undefined ? [] : [stands(one)]))
      if (from.all.every(({ piece }) => !piece || counts.has(piece)) && rules.length === 0) {
        put(entry.path!, entry, ...agents)
        continue
      }
      // The same as before is the same thing, so that nobody takes it for a change.
      const print = JSON.stringify([from.all.map(({ piece }) => !piece || counts.has(piece)), rules])
      const memo = made.get(entry) ?? new Map<string, Document>()
      made.set(entry, memo)
      const document = memo.get(print) ?? only(entry, from, counts, rules)
      memo.set(print, document)
      put(entry.path!, document, ...agents)
    }
    // A file that isn't there any more, or can't be read.
    for (const [key, one] of left) put(path.join(folder, key.split("\0")[1]!), stands(one))
    const roots = new Set<string>()
    for (const entry of mine) {
      if (entry.type !== "directory") continue
      roots.add(path.relative(folder, entry.path))
      put(entry.path, entry)
    }
    // What was found in a folder that isn't there any more is gone, except the rules of its agents. Nobody else looks for these.
    const { own, moved } = remembered(at)
    const gone = new Set(Object.keys({ ...moved, ...own }).map((key) => key.split("\0")[0]!))
    const slots = opened.found.get(folder)
    const root = (who: string) => who.slice(who.indexOf(" ") + 1)
    for (const name of [...(slots?.keys() ?? [])]) {
      if (name === "settings" || roots.has(root(name)) || gone.has(name)) continue
      slots!.delete(name)
      listeners.get(directory)?.()
    }
    for (const name of gone)
      if (name !== "settings" && !roots.has(root(name)))
        put(
          path.join(folder, root(name)),
          ...lined(sift(directory, folder, name, []).held).map(([, one]) => stands(one)),
        )
  }
  const order = new Set([...opened.order, ...placed.keys()])
  const block = [...order].flatMap((at) => placed.get(at) ?? [])
  return all.flatMap((entry) => (entry === REST ? block : owners.has(entry) ? [] : [entry]))
}

/** The files of agents in the order they are read: those of modes last, and each kind by its name. */
const lined = <A>(all: Iterable<readonly [key: string, one: A]>) => {
  const late = (key: string) => /\0[^/]+\/modes?\//.test(key)
  return [...all].toSorted(([a], [b]) => Number(late(a)) - Number(late(b)) || (a < b ? -1 : a > b ? 1 : 0))
}
/** Who looks for what, and in which of a project's own folders. */
const who = (kind: string, entry: Directory, folder: string) => `${kind} ${path.relative(folder, entry.path)}`

/** Those of the files in one of a project's own folders that count. What stands in them the person can read there, and it may change. */
export function files<A>(
  entry: Directory,
  what: "programs" | "commands",
  all: readonly A[],
  at: (one: A) => string,
): A[] {
  const owner = owners.get(entry)
  if (!owner) return [...all]
  const slot = who(what, entry, owner.folder)
  const named = lies(entry, owner.folder)
  const found = all.map((one) => {
    const { name, says } = named(at(one))
    const key = `${slot}\0${name}`
    return [one, { key, what, says: [says], id: hash([key, says]) } satisfies Piece] as const
  })
  const pieces = found.map(([, piece]) => piece)
  const { counts } = sift(owner.directory, owner.folder, slot, pieces)
  return found.flatMap(([one, piece]) => (counts.has(piece) ? [one] : []))
}
/** How files are named: by the way to each, and by where it really is if a link leads there. */
function lies(entry: Directory, folder: string) {
  const project = real(folder)
  const root = real(entry.path)
  return (at: string) => {
    const name = path.relative(folder, at)
    const place = real(at)
    if (place === path.join(root, path.relative(entry.path, at))) return { name, says: line(name) }
    return { name, says: line(`${name} → ${inside(project, place) ? path.relative(project, place) : place}`) }
  }
}
/** The agents in one of a project's own folders that count, each as it was read. */
export function agents(entry: Directory, all: readonly Document[]): Document[] {
  const owner = owners.get(entry)
  if (!owner) return [...all]
  const slot = who("agents", entry, owner.folder)
  const named = lies(entry, owner.folder)
  const found = all.map((document) => {
    const { name: file, says } = named(document.path!)
    const key = `${slot}\0${file}`
    const [name, value] = Object.entries(document.info.agents ?? {})[0] ?? ["", undefined]
    const said = json(loud(value))
    const usual = path.basename(file).replace(/\.md$/i, "") === name
    const rules: Rules = { agent: name, ...(value?.permissions && { permissions: value.permissions }) }
    const piece: Piece = {
      key,
      what: "commands",
      ...agent(usual ? says : `${says} (${name})`, said),
      id: hash([key, says, name, sorted(said)]),
      ...(FORBIDS(rules) ? { rules } : {}),
    }
    return [document, piece] as const
  })
  const pieces = found.map(([, piece]) => piece)
  const { counts, held } = sift(owner.directory, owner.folder, slot, pieces)
  // Those that count and the rules from before, each where it stands or stood.
  return lined([
    ...found.flatMap(([document, piece]) => (counts.has(piece) ? [[piece.key, document] as const] : [])),
    ...[...held].map(([key, rules]) => [key, stands(rules)] as const),
  ]).map(([, document]) => document)
}

/** Whether a file is there that a rule is said to be gone from. */
const back = ({ found }: Opened) =>
  [...found].some(([folder, slots]) =>
    slots.get("settings")?.some(({ gone, key }) => gone && existsSync(path.join(folder, key.split("\0")[1]!))),
  )

/** How the settings of an opened folder are read again. */
export function watch(directory: string, reload: () => void) {
  const id = Symbol()
  reloads.set(id, reload)
  current.set(directory, id)
  // When the folder itself was away as the settings were read, as on a branch without it, nothing else says that it is back. The same goes for a file
  // that was away for less than a moment. If it is there and a rule in it is gone all the same, a few looks are enough.
  let tries = 0
  const eye = setInterval(() => {
    const opened = open.get(directory)
    if (!opened || !(opened.away ? there(directory) : back(opened))) tries = 0
    else if (tries++ < 5) reload()
  }, 500)
  eye.unref()
  return () => {
    clearInterval(eye)
    reloads.delete(id)
    // It may have been opened again before this one was closed.
    if (current.get(directory) !== id) return
    current.delete(directory)
    open.delete(directory)
    listeners.delete(directory)
  }
}

// ---- The question ---------------------------------------------------------------------------------------------------------------------------------

/** So much is shown at once. What is more is asked about afterwards, since nobody agrees to what they weren't shown. */
const LINES = 1000
const SIGNS = 60_000
/** What is longer by itself is shown up to here, and can't be agreed to. */
const LONG = 60_000

interface Asked extends Asks {
  readonly pieces: readonly Piece[]
}
/** Everything there is in an opened folder, by the place it is asked about for, and by what was answered. */
function sorts(directory: string) {
  const opened = open.get(directory)
  const places = new Map<string, Map<string, Piece>>()
  for (const [folder, { place, free }] of opened?.folders ?? []) {
    if (free) continue
    const all = places.get(place) ?? new Map<string, Piece>()
    places.set(place, all)
    for (const slot of opened!.found.get(folder)?.values() ?? []) for (const piece of slot) all.set(piece.id, piece)
  }
  return [...places].map(([folder, all]) => {
    const { answer } = known(folder)
    const waits: Piece[] = []
    const refused: Piece[] = []
    const allowed: Piece[] = []
    const gone: Piece[] = []
    const kept: Piece[] = []
    for (const piece of all.values()) {
      const no = answer.refused.has(piece.id)
      if (piece.gone) (no ? kept : gone).push(piece)
      else (answer.allowed.has(piece.id) ? allowed : no ? refused : waits).push(piece)
    }
    return { folder, first: answer.allowed.size + answer.refused.size === 0, waits, refused, allowed, gone, kept }
  })
}
const asked = (directory: string): Asked[] =>
  sorts(directory).flatMap(({ folder, first, waits, refused, allowed, gone, kept }) => [
    ...show(folder, first ? "new" : "changed", waits),
    ...show(folder, "gone", gone),
    ...show(folder, "kept", kept),
    ...show(folder, "refused", refused),
    ...show(folder, "allowed", allowed),
  ])
function show(folder: string, state: Asks["state"], all: readonly Piece[]): Asked[] {
  if (all.length === 0) return []
  const size = (piece: Piece) => piece.says.reduce((sum, said) => sum + said.length, 0)
  const sizes = new Map(all.map((piece) => [piece, size(piece)] as const))
  // One that nobody can read to its end comes last and stands alone, so that it is in nobody's way.
  const long = (piece: Piece) => sizes.get(piece)! > LONG
  const order = [false, true].flatMap((is) =>
    ORDER.flatMap((what) => all.filter((piece) => piece.what === what && long(piece) === is)),
  )
  let lines = 0
  let signs = 0
  const pieces: Piece[] = []
  for (const piece of order) {
    lines += piece.says.length
    signs += sizes.get(piece)!
    if (pieces.length > 0 && (lines > LINES || signs > SIGNS || long(piece))) break
    pieces.push(piece)
    if (long(piece)) break
  }
  const whole = !long(pieces[0]!)
  const says = (piece: Piece) => {
    if (whole) return piece.says
    const text = piece.says.join(" ⏎ ")
    return [`${text.slice(0, LONG)}… [+${text.length - LONG}]`]
  }
  return [
    {
      folder,
      state,
      brings: ORDER.flatMap((what) => {
        const of = pieces.filter((piece) => piece.what === what)
        const said = of.flatMap(says)
        // Of rules each one is counted, of everything else the things and not the lines.
        return of.length ? [{ what, count: what === "rules" ? said.length : of.length, says: said }] : []
      }),
      more: all.length - pieces.length,
      whole,
      print: hash([state, pieces.map(({ id, says }) => [id, says])]),
      pieces,
    },
  ]
}

/** For our own half in the app, which asks the person (src/plugin/rpc.ts). It runs in this program, and there is no other way in. */
export const board = {
  of: (directory: string): readonly Asks[] => asked(directory).map(({ pieces: _, ...asks }) => asks),
  /** The person's answer. It counts for what they were shown, if that is still what lies there. */
  answer(directory: string, folder: string, print: string, yes: boolean): boolean {
    const one = asked(directory).find((asks) => asks.folder === folder && asks.print === print)
    if (!one || (yes && !one.whole)) return false
    const { answer } = known(folder)
    const ids = one.pieces.map((piece) => piece.id)
    const next: Answer = yes
      ? {
          ...answer,
          allowed: new Set([...answer.allowed, ...ids]),
          refused: new Set([...answer.refused].filter((id) => !ids.includes(id))),
        }
      : one.state === "allowed"
        ? // The yes is taken back, also what it was given to on another branch.
          { allowed: new Set(), refused: new Set([...answer.refused, ...agreed(directory, folder)]), holds: {} }
        : { ...answer, refused: new Set([...answer.refused, ...ids]) }
    keep(folder, next)
    // Every window with this folder says so at once. The settings themselves are read again a moment later.
    for (const [opened, { folders }] of open)
      if ([...folders.values()].some(({ place }) => place === folder)) listeners.get(opened)?.()
    for (const reload of reloads.values()) reload()
    return true
  },
  listen: (directory: string, tell: () => void) => void listeners.set(directory, tell),
}
/** Everything that was allowed in a folder and is there now. */
const agreed = (directory: string, folder: string) =>
  sorts(directory).flatMap((one) => (one.folder === folder ? one.allowed.map((piece) => piece.id) : []))
Object.assign(globalThis, { [Symbol.for("jidai-code.trust")]: board })
