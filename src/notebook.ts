// What is known about a project beyond its code: what the parts are for, what was decided and why, what to respect,
// what to worry about, what is still open. Plain Markdown files, so a person can read, edit and version them.
//
// A shared notebook arrives with a repository, so it is somebody else's text: nothing in it may point outside the
// notebook or the project, or reach a command line unchecked.
import { createHash, randomBytes } from "node:crypto"
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"
import { contents } from "./files.ts"
import { git } from "./git.ts"
import { legible, oneLine } from "./plain.ts"
import { credentials } from "./guard.ts"

export const KINDS = ["part", "decision", "rule", "risk", "thread", "promise"] as const
export type Kind = (typeof KINDS)[number]
export const STATUSES = ["active", "proposed", "done", "superseded"] as const
export type Status = (typeof STATUSES)[number]
/** What can run the program that tries a promise, and the ending of its file. */
export const RUNNERS = {
  node: "mjs",
  python3: "py",
  bash: "sh",
  ruby: "rb",
  php: "php",
  deno: "ts",
  bun: "ts",
} as const
export type Runner = keyof typeof RUNNERS
/** The questions an owner should have an answer to before somebody else asks them. */
export const QUESTIONS = {
  access: "Can somebody see or change what belongs to somebody else?",
  money: "What happens when a payment fails or is sent twice?",
  loss: "If data is lost or deleted by mistake, does it come back?",
  outage: "What does a customer see when something it depends on is down?",
  twice: "What happens when two people do the same thing at once?",
} as const
export type Question = keyof typeof QUESTIONS
export type Entry = {
  kind: Kind
  id: string
  title: string
  /** One sentence. For a part: what it is responsible for. */
  summary: string
  /** Files or folders this is about, relative to the project. */
  paths: string[]
  status: Status
  created: string
  updated: string
  /** The commit it was written against, so later changes can be counted. */
  commit: string | null
  /** For decisions: what would make this worth reopening. */
  revisit?: string
  supersedes?: string
  /** Rules the code is held against (rules.ts), in their own small language. */
  check?: string[]
  /** Places that broke them when they were written down. Only new ones are reported. */
  known?: string[]
  /** For a promise: what runs the program that tries it. */
  with?: Runner
  /** For a promise: what trying it reaches outside a temporary folder, such as "sends a mail". Absent when nothing. */
  touches?: string
  /** For a promise: the question it answers. */
  covers?: Question
  /** Lines a person added to the front matter, kept as they are. */
  extra?: string[]
  body: string
}
/** A person said yes to the software as it was at one moment. What changes afterwards isn't covered by it. */
export type Acceptance = {
  at: number
  /** Who, as git knows them. */
  by: string
  note: string
  /** The version (versions.ts), known only on the computer where this was said. */
  version: string
  /** The commit, for everywhere else, and how many files were not in it. */
  commit: string | null
  uncommitted: number
  /** What was promised and not kept, or not tried, when the person said yes. */
  open?: string[]
  /** Said by a script in somebody's name, and not by a person at the computer. */
  script?: boolean
}
export type Draft = Pick<Entry, "kind" | "title" | "summary"> &
  Partial<
    Pick<
      Entry,
      "paths" | "status" | "body" | "revisit" | "supersedes" | "check" | "known" | "with" | "touches" | "covers"
    >
  >

const FOLDER: Record<Kind, string> = {
  part: "parts",
  decision: "decisions",
  rule: "rules",
  risk: "risks",
  thread: "threads",
  promise: "promises",
}
/** The programs that try the promises, each named like its promise. */
const TRIALS = "trials"
/** A note longer than this was not written by hand, or not to be read. */
const MOST = 128 * 1024
/** The list of acceptances only grows. */
const LONG = 16 * 1024 * 1024
const LIMITS = {
  title: 90,
  summary: 280,
  body: 12_000,
  overview: 4000,
  paths: 24,
  check: 12,
  known: 200,
  program: 24_000,
}
const OVERVIEW = "overview.md"
/** A name that can stand in a command somebody pastes, and on a screen. People name notes in their own language, so letters are any letters. */
const NAME = /^[\p{L}\p{N}_][\p{L}\p{M}\p{N}._-]*$/u
/** One line for each time a person accepted a version. Lines are only ever added. */
const ACCEPTED = "accepted.jsonl"
/** In the private folder: the notebook has been put in the repository. */
const SHARED = "shared"
/** In the private folder: notes written while a branch without the shared notebook was checked out. */
const APART = "apart.json"

export const slug = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60)
    .replace(/-$/, "") || "note"
const clean = (p: string) =>
  path.posix
    .normalize(p.trim().replaceAll("\\", "/").replace(/^\.\//, ""))
    .replace(/\/?\*+$/, "")
    .replace(/\/$/, "")
const within = (p: string) => p !== "" && p !== "." && !p.startsWith("..") && !path.isAbsolute(p)
const plain = oneLine
/** Two titles are the same when a person would read them as the same. */
const alike = (a: string, b: string) => {
  const bare = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase()
  return bare(a) === bare(b)
}

const KEYS = [
  "title",
  "summary",
  "check",
  "known",
  "paths",
  "status",
  "created",
  "updated",
  "commit",
  "revisit",
  "supersedes",
  "with",
  "touches",
  "covers",
] as const
export function write(e: Entry): string {
  const given = KEYS.filter((k) => {
    const v = e[k]
    return v !== undefined && v !== null && !(Array.isArray(v) && v.length === 0)
  })
  const head = [...given.map((k) => `${k}: ${JSON.stringify(e[k])}`), ...(e.extra ?? [])]
  return `---\n${head.join("\n")}\n---\n\n${e.body.trim()}\n`
}

const FRONT = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n([\s\S]*))?$/
/** A value as the tool writes it, in JSON, or as a person does, in plain words. */
function value(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    const list = /^\[(.*)\]$/.exec(raw)
    return list ? list[1].split(",").map((x) => x.trim().replace(/^(["'])(.*)\1$/, "$2")) : raw
  }
}
export function parse(kind: Kind, id: string, text: string): Entry | null {
  const m = FRONT.exec(text)
  if (!m) return null
  const head: Record<string, unknown> = {}
  const extra: string[] = []
  let key = ""
  for (const row of m[1].split(/\r?\n/)) {
    const pair = /^([A-Za-z][\w-]*)[ \t]*:[ \t]*(.*)$/.exec(row)
    if (pair) key = pair[1]
    const ours = (KEYS as readonly string[]).includes(key)
    if (!ours) {
      if (row.trim()) extra.push(row)
    } else if (pair) head[key] = pair[2].trim() === "" ? [] : value(pair[2].trim())
    else {
      // `paths:` followed by a list, one to a line.
      const item = /^\s*-\s+(.*)$/.exec(row)
      if (item) {
        if (!Array.isArray(head[key])) head[key] = []
        ;(head[key] as unknown[]).push(value(item[1].trim()))
      }
    }
  }
  // These end up in lists and in what the agent is told, so they are one line of plain text whoever wrote them.
  const words = (k: string) => (typeof head[k] === "string" ? plain(head[k] as string) : "")
  const among = <T extends string>(all: object, k: string) =>
    Object.hasOwn(all, words(k)) ? (words(k) as T) : undefined
  const paths = Array.isArray(head.paths) ? head.paths : words("paths").split(",")
  const status = STATUSES.find((s) => s === words("status")) ?? "active"
  const texts = (k: string) =>
    [head[k] ?? []].flat().filter((x): x is string => typeof x === "string" && x.trim() !== "")
  const check = texts("check").slice(0, LIMITS.check)
  const known = texts("known").slice(0, LIMITS.known)
  const commit = words("commit") || (typeof head.commit === "number" ? String(head.commit) : "")
  return {
    kind,
    id,
    title: words("title").slice(0, LIMITS.title) || id,
    summary: words("summary").slice(0, LIMITS.summary),
    paths: paths
      .filter((p) => typeof p === "string" || typeof p === "number")
      .slice(0, LIMITS.paths)
      .map((p) => clean(plain(String(p)).slice(0, 400)))
      .filter(within),
    status,
    created: words("created"),
    updated: words("updated") || words("created"),
    // Reaches git's command line, so it is a commit or nothing.
    commit: /^[0-9a-f]{7,64}$/i.test(commit) ? commit : null,
    ...(check.length ? { check } : {}),
    ...(known.length ? { known } : {}),
    ...(words("revisit") ? { revisit: words("revisit").slice(0, 400) } : {}),
    ...(words("supersedes") ? { supersedes: words("supersedes") } : {}),
    ...(kind === "promise"
      ? {
          ...(among(RUNNERS, "with") ? { with: among<Runner>(RUNNERS, "with") } : {}),
          ...(words("touches") ? { touches: words("touches").slice(0, 120) } : {}),
          ...(among(QUESTIONS, "covers") ? { covers: among<Question>(QUESTIONS, "covers") } : {}),
        }
      : {}),
    ...(extra.length ? { extra } : {}),
    body: legible(m[2] ?? "").trim(),
  }
}

const today = (now = new Date()) => now.toLocaleDateString("sv")

export class Notebook {
  readonly root: string
  readonly #private: string
  constructor(root: string, dataDir: string, commonDir: string | null) {
    this.root = root
    // Every worktree of a repository shares one notebook.
    const identity = realpathSync(commonDir ?? root)
    const name = path.basename(commonDir ? path.dirname(identity) : identity)
    const mark = createHash("sha256").update(identity).digest("hex").slice(0, 10)
    this.#private = path.join(dataDir, "projects", `${slug(name)}-${mark}`)
  }

  /** In the repository once the person puts it there, private to this computer until then. */
  get shared(): boolean {
    const dir = path.join(this.root, ".jidai")
    try {
      // A folder of this repository, not a link to somewhere else.
      if (!lstatSync(dir).isDirectory()) return false
    } catch {
      return false
    }
    this.#adopt(dir)
    return true
  }
  /** It was shared, but what is checked out now doesn't have it: another branch, or an older commit. */
  get apart(): boolean {
    return existsSync(path.join(this.#private, SHARED)) && !this.shared
  }
  get dir() {
    return this.shared ? path.join(this.root, ".jidai") : this.#private
  }
  get cacheDir() {
    return this.#private
  }

  overview(): string {
    return legible(this.#read(OVERVIEW) ?? "").trim()
  }
  setOverview(text: string) {
    this.#save(OVERVIEW, `${text.trim().slice(0, LIMITS.overview)}\n`)
  }

  acceptances(): Acceptance[] {
    return (this.#read(ACCEPTED) ?? "").split("\n").flatMap((row) => {
      try {
        const a = JSON.parse(row) as Acceptance
        const known = typeof a.at === "number" && typeof a.version === "string" && typeof a.by === "string"
        if (!known) return []
        // These reach git's command line and the screen, whoever wrote them.
        const commit = typeof a.commit === "string" && /^[0-9a-f]{7,64}$/.test(a.commit) ? a.commit : null
        const { at, version } = a
        const note = typeof a.note === "string" ? plain(a.note).slice(0, LIMITS.summary) : ""
        const open = Array.isArray(a.open)
          ? a.open.slice(0, 40).map((x) => plain(String(x)).slice(0, LIMITS.title))
          : []
        const by = plain(a.by).slice(0, 80)
        const script = a.script === true ? { script: true } : {}
        return [{ at, by, note, version, commit, uncommitted: Number(a.uncommitted) || 0, open, ...script }]
      } catch {
        return []
      }
    })
  }
  accept(a: Acceptance) {
    const before = this.#read(ACCEPTED)
    if (before === null && existsSync(path.join(this.dir, ACCEPTED)))
      throw new Error(`${ACCEPTED} can't be read, so nothing was added to it.`)
    this.#save(ACCEPTED, `${(before ?? "").trimEnd()}\n${JSON.stringify(a)}\n`.trimStart())
  }

  list(kind?: Kind): Entry[] {
    const dir = this.dir
    return (kind ? [kind] : KINDS).flatMap((k) => {
      let names: string[]
      try {
        // A folder that is a link would show the names of somebody's private files.
        if (!this.#safe(dir, FOLDER[k])) return []
        names = readdirSync(path.join(dir, FOLDER[k]))
      } catch {
        return []
      }
      return names
        .filter((n) => n.endsWith(".md") && NAME.test(n))
        .sort()
        .flatMap((n) => parse(k, n.slice(0, -3), this.#read(path.join(FOLDER[k], n), dir) ?? "") ?? [])
    })
  }
  /**
   * Notes that can't be read, or that a merge has left with both sides in them. What such a file says is not in any
   * list, so whoever lists something has to say that it is missing.
   */
  damaged(): string[] {
    const dir = this.dir
    return KINDS.flatMap((k) => {
      let names: string[]
      try {
        if (!existsSync(path.join(dir, FOLDER[k]))) return []
        if (!this.#safe(dir, FOLDER[k])) return [FOLDER[k]]
        names = readdirSync(path.join(dir, FOLDER[k]))
      } catch {
        return []
      }
      return names
        .filter((n) => n.endsWith(".md"))
        .filter((n) => {
          if (!NAME.test(n)) return true
          const text = this.#read(path.join(FOLDER[k], n), dir) ?? ""
          return parse(k, n.slice(0, -3), text) === null || /^(?:<{7} |>{7} |={7}$)/m.test(text)
        })
        .map((n) => `${FOLDER[k]}/${NAME.test(n) ? n : plain(n).replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "?")}`)
    })
  }
  /** Ids are unique in what this tool writes; `kind` tells apart files a person named the same. */
  get(id: string, kind?: Kind): Entry | null {
    return this.list(kind).find((e) => e.id === id) ?? null
  }
  file = (e: Pick<Entry, "kind" | "id">) => path.join(this.dir, FOLDER[e.kind], `${e.id}.md`)

  /** Adds an entry, or updates the one with the same title or, for a part, the same main path. */
  record(d: Draft, commit: string | null, now = new Date()): { entry: Entry; created: boolean } {
    const title = d.title.trim().replace(/\s+/g, " ").slice(0, LIMITS.title)
    const summary = d.summary.trim().replace(/\s+/g, " ").slice(0, LIMITS.summary)
    if (!title || !summary) throw new Error("A title and a one-sentence summary are required.")
    const paths = [...new Set((d.paths ?? []).map(clean).filter(within))].slice(0, LIMITS.paths)
    const old = this.same(d.kind, title, paths)
    const day = today(now)
    const entry: Entry = {
      kind: d.kind,
      id: old?.id ?? this.#newId(d.kind, title),
      title,
      summary,
      paths: paths.length || !old ? paths : old.paths,
      status: d.status ?? old?.status ?? "active",
      created: old?.created || day,
      updated: day,
      commit,
      body: d.body === undefined ? (old?.body ?? "") : d.body.trim().slice(0, LIMITS.body),
      check: (d.check ?? old?.check)?.slice(0, LIMITS.check),
      known: (d.known ?? old?.known)?.slice(0, LIMITS.known),
      revisit: d.revisit ?? old?.revisit,
      supersedes: d.supersedes ?? old?.supersedes,
      with: d.with ?? old?.with,
      touches: d.touches === undefined ? old?.touches : d.touches || undefined,
      covers: d.covers ?? old?.covers,
      extra: old?.extra,
    }
    this.#save(path.join(FOLDER[d.kind], `${entry.id}.md`), write(entry))
    if (d.supersedes && d.supersedes !== entry.id) this.settle(d.supersedes, "superseded", d.kind, now)
    return { entry, created: !old }
  }

  /** The note that recording this would update. */
  same(kind: Kind, title: string, paths: string[] = []): Entry | undefined {
    const all = this.list(kind)
    if (kind !== "part") return all.find((e) => alike(e.title, title))
    // In a large repository two parts may well be called "Storage": what they are is where they are.
    const main = paths[0]
    return (
      (main && all.find((e) => e.paths[0] === main)) ||
      all.find((e) => alike(e.title, title) && (!main || !e.paths[0] || !existsSync(path.join(this.root, e.paths[0]))))
    )
  }
  #newId(kind: Kind, title: string): string {
    const taken = (id: string) => KINDS.some((k) => existsSync(path.join(this.dir, FOLDER[k], `${id}.md`)))
    const numbers = kind === "decision" ? this.#names(kind).map((n) => Number(/^\d+/.exec(n)?.[0]) || 0) : []
    const base =
      kind === "decision" ? `${String(1 + Math.max(0, ...numbers)).padStart(4, "0")}-${slug(title)}` : slug(title)
    // A name in use may belong to a file that can't be read as a note; it is never written over.
    for (let n = 1; ; n++) {
      const id = n === 1 ? base : `${base}-${n}`
      if (!taken(id)) return id
    }
  }
  #names(kind: Kind): string[] {
    try {
      return this.#safe(this.dir, FOLDER[kind]) ? readdirSync(path.join(this.dir, FOLDER[kind])) : []
    } catch {
      return []
    }
  }

  /** Changes where an entry stands and nothing else: the rest of the file may be a person's own words. */
  settle(id: string, status: Status, kind?: Kind, now = new Date()): boolean {
    const entry = this.get(id, kind)
    if (!entry) return false
    if (entry.status === status) return true
    const name = path.join(FOLDER[entry.kind], `${id}.md`)
    const text = this.#read(name) ?? ""
    const m = FRONT.exec(text)
    if (!m) return false
    let head = m[1]
    for (const [key, v] of [
      ["status", status],
      ["updated", today(now)],
    ]) {
      const row = `${key}: ${JSON.stringify(v)}`
      const line = new RegExp(`^${key}[ \\t]*:.*$`, "m")
      head = line.test(head) ? head.replace(line, () => row) : `${head}\n${row}`
    }
    this.#save(
      name,
      text.replace(m[1], () => head),
    )
    return true
  }
  remove(id: string, kind?: Kind): boolean {
    const entry = this.get(id, kind)
    if (!entry) return false
    const name = path.join(FOLDER[entry.kind], `${id}.md`)
    for (const dir of new Set([this.dir, this.#private]))
      for (const file of [name, this.#program(entry) ?? name])
        if (this.#safe(dir, file)) rmSync(path.join(dir, file), { force: true })
    return true
  }

  /** A note and its program as they are, to be put back when what came next didn't work out. */
  snapshot(e: Pick<Entry, "kind" | "id" | "with">): () => void {
    const name = path.join(FOLDER[e.kind], `${e.id}.md`)
    const [note, file] = [this.#read(name), this.#program(e)]
    const program = file && this.#read(file)
    return () => {
      if (note !== null) this.#save(name, note)
      if (file && program !== null) this.#save(file, program)
    }
  }
  #program = (e: Pick<Entry, "id" | "with">) => (e.with ? path.join(TRIALS, `${e.id}.${RUNNERS[e.with]}`) : null)
  /** The program that tries a promise: where it is and what it says. Null when there is none. */
  program(e: Pick<Entry, "id" | "with">): { file: string; text: string } | null {
    const name = this.#program(e)
    const text = name && this.#read(name)
    return text && text.length <= LIMITS.program ? { file: path.join(this.dir, name), text } : null
  }
  setProgram(e: Pick<Entry, "id" | "with">, text: string) {
    const name = this.#program(e)
    if (!name) throw new Error("Nothing says what runs this program.")
    if (text.length > LIMITS.program) throw new Error("The program is too long to be read by anybody.")
    this.#save(name, text.endsWith("\n") ? text : `${text}\n`)
  }

  /** Puts the notebook in the repository, for a team or another computer. The person commits it when they like. */
  share() {
    if (this.shared) return
    const names = [OVERVIEW, ...KINDS.flatMap((k) => this.#names(k).map((n) => path.join(FOLDER[k], n)))]
      .filter((n) => n.endsWith(".md"))
      .concat(existsSync(path.join(this.#private, ACCEPTED)) ? [ACCEPTED] : [])
      .concat(this.list("promise").flatMap((e) => (this.program(e) ? [this.#program(e)!] : [])))
    for (const name of names) {
      const text = this.#read(name, this.#private)
      if (text === null && existsSync(path.join(this.#private, name)))
        throw new Error(`${name} can't be read, so nobody knows what is in it. Shorten it or take it out first.`)
      const [leak] = credentials(text ?? "", true)
      if (leak) throw new Error(`${name} contains what looks like a live credential (${leak.what}). Take it out first.`)
    }
    // Built beside its place and then moved there, so that half a notebook is never mistaken for a whole one.
    const next = path.join(this.root, `.jidai-${randomBytes(4).toString("hex")}`)
    try {
      mkdirSync(next)
      for (const name of names) {
        const from = path.join(this.#private, name)
        if (!existsSync(from)) continue
        mkdirSync(path.dirname(path.join(next, name)), { recursive: true })
        copyFileSync(from, path.join(next, name))
      }
      renameSync(next, path.join(this.root, ".jidai"))
    } catch (e) {
      rmSync(next, { recursive: true, force: true })
      throw e
    }
    this.#mark()
    rmSync(path.join(this.#private, APART), { force: true })
  }

  /** What governs this file, promises aside: entries about it or about a folder it is in, the closest first. */
  about(file: string): Entry[] {
    const f = clean(file)
    const near = (e: Entry) =>
      Math.max(-1, ...e.paths.filter((p) => f === p || f.startsWith(`${p}/`)).map((p) => p.length))
    return this.list()
      .filter((e) => e.kind !== "promise" && e.status === "active" && near(e) >= 0)
      .sort((a, b) => near(b) - near(a))
  }

  /** How much of what an entry describes has changed since it was written. Null when that cannot be known. */
  async drift(e: Entry): Promise<{ changed: number; missing: string[] } | null> {
    const missing = e.paths.filter((p) => !existsSync(path.join(this.root, p)))
    const unknown = missing.length ? { changed: 0, missing } : null
    if (!e.commit || e.paths.length === 0) return unknown
    try {
      const names = await git(this.root, ["diff", "--name-only", "-z", e.commit, "--", ...e.paths])
      return { changed: names.split("\0").filter(Boolean).length, missing }
    } catch {
      return unknown
    }
  }

  // ---- files

  /** Whether a name in the notebook really is in it, with every link followed. */
  #safe(dir: string, name: string): boolean {
    try {
      const base = realpathSync(dir)
      const file = path.join(dir, name)
      const real = existsSync(file)
        ? realpathSync(file)
        : path.join(realpathSync(path.dirname(file)), path.basename(file))
      return real.startsWith(base + path.sep)
    } catch {
      return false
    }
  }
  #read(name: string, dir = this.dir): string | null {
    try {
      return this.#safe(dir, name)
        ? (contents(dir, name, name === ACCEPTED ? LONG : MOST)?.toString("utf8") ?? null)
        : null
    } catch {
      return null
    }
  }
  #save(name: string, text: string) {
    const shared = this.shared
    if (shared) {
      this.#put(path.join(this.root, ".jidai"), name, text)
      this.#mark()
    }
    // The private copy follows, so that a branch from before the sharing still finds what was written.
    this.#put(this.#private, name, text)
    if (!shared && existsSync(path.join(this.#private, SHARED)))
      this.#put(this.#private, APART, JSON.stringify([...new Set([...this.#apart(), name])]))
  }
  #put(dir: string, name: string, text: string) {
    const file = path.join(dir, name)
    mkdirSync(path.dirname(file), { recursive: true })
    if (!this.#safe(dir, name)) throw new Error(`${name} leads outside the notebook, so it was not written.`)
    const next = `${file}.${randomBytes(4).toString("hex")}.tmp`
    writeFileSync(next, text, { flag: "wx" })
    renameSync(next, file)
  }
  #mark() {
    const file = path.join(this.#private, SHARED)
    if (existsSync(file)) return
    mkdirSync(this.#private, { recursive: true })
    writeFileSync(file, "This project's notebook is in the repository, in .jidai.\n")
  }
  #apart(): string[] {
    try {
      const names = JSON.parse(readFileSync(path.join(this.#private, APART), "utf8"))
      return Array.isArray(names) ? names.filter((n): n is string => typeof n === "string") : []
    } catch {
      return []
    }
  }
  /** Brings notes written on a branch without the shared notebook into it, once it is there again. */
  #adopt(dir: string) {
    const names = this.#apart()
    if (!names.length) return
    const written = (text: string) => /^updated:\s*"?([\d-]+)/m.exec(text)?.[1] ?? ""
    for (const name of names)
      try {
        const mine = this.#read(name, this.#private)
        const theirs = this.#read(name, dir)
        // Somebody may have changed the same note there in the meantime. The later one stands.
        if (mine !== null && (theirs === null || written(mine) >= written(theirs))) this.#put(dir, name, mine)
      } catch {
        // Removed since, or not ours to write: the private copy stays.
      }
    rmSync(path.join(this.#private, APART), { force: true })
  }
}
