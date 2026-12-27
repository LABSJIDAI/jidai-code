// Reads a project once and then only what changed. Git's own content hashes tell which files are the same as last time.
import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync } from "node:fs"
import { readdir } from "node:fs/promises"
import { homedir } from "node:os"
import path from "node:path"
import { contents, inside } from "../files.ts"
import { git } from "../git.ts"
import { declared, importsOf, namesIn } from "./imports.ts"
import { languageOf, roleOf, type Role } from "./languages.ts"
import { createResolver } from "./resolve.ts"

const FORMAT = 5,
  MAX_BYTES = 768 * 1024,
  MAX_FILES = 120_000
export type FileFacts = {
  path: string
  role: Role
  language: string | null
  lines: number
  key: string
  imports: string[]
  declared: string[]
  /** Files it names in its text without importing them. */ names: string[]
  /** Resolved targets: files, or directories ending in "/". */ uses: string[]
  /** What it imports from outside the project: packages and standard libraries. */ outside: string[]
}
export type Scan = {
  root: string
  head: string | null
  branch: string | null
  files: Map<string, FileFacts>
  readCount: number
  ms: number
  truncated: boolean
  /** What a file with these contents uses, by this reading of the project. */
  look: (file: string, text: string) => Pick<FileFacts, "uses" | "outside">
}

export const SKIP = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "target",
  ".venv",
  "venv",
  "__pycache__",
  ".next",
  ".turbo",
  ".gradle",
  "Pods",
  "DerivedData",
])
/** Without git there is no telling what belongs to a project, so a plain folder is read only this far. */
const MAX_LOOSE = 20_000
/** The home folder, or one that holds it: a place to start from, not a project. Reading through it would be
 * slow, and on macOS it asks the person for access to their documents and photos. */
export const isProject = (root: string, home = homedir()) => {
  const within = path.relative(root, home)
  return within !== "" && (within.startsWith("..") || path.isAbsolute(within))
}
export async function loose(root: string): Promise<Map<string, string>> {
  const found = new Map<string, string>(),
    queue = [""]
  while (queue.length && found.size < MAX_LOOSE) {
    const dir = queue.pop()!
    for (const e of await readdir(path.join(root, dir), { withFileTypes: true }).catch(() => [])) {
      const p = dir ? `${dir}/${e.name}` : e.name
      if (e.isDirectory()) {
        if (!SKIP.has(e.name)) queue.push(p)
      } else if (e.isFile()) found.set(p, "")
    }
  }
  return found
}

/** Path to content key. An empty key means "look at the file itself". */
async function listing(root: string): Promise<Map<string, string>> {
  if (!isProject(root)) return new Map()
  try {
    const [tracked, loose, changed] = await Promise.all([
      git(root, ["ls-files", "-s", "-z"]),
      git(root, ["ls-files", "-o", "--exclude-standard", "-z"]),
      git(root, ["diff", "--name-only", "--relative", "-z"]),
    ])
    const found = new Map<string, string>()
    for (const row of tracked.split("\0")) {
      const m = /^(\d+) ([0-9a-f]+) \d\t(.+)$/s.exec(row)
      if (m && m[1] !== "160000" && m[1] !== "120000") found.set(m[3], m[2])
    }
    for (const f of [...loose.split("\0"), ...changed.split("\0")]) if (f) found.set(f, "")
    return found
  } catch {
    return loose(root)
  }
}

type Cache = {
  format: number
  files: Record<string, [key: string, lines: number, imports: string[], declared: string[], names: string[]]>
}

export async function scan(root: string, cacheFile: string | null): Promise<Scan> {
  const started = performance.now()
  let cache: Cache = { format: FORMAT, files: {} }
  if (cacheFile && existsSync(cacheFile))
    try {
      const c = JSON.parse(readFileSync(cacheFile, "utf8")) as Cache
      if (c.format === FORMAT) cache = c
    } catch {}
  const [list, head, branch] = await Promise.all([
    listing(root),
    git(root, ["rev-parse", "HEAD"]).then(
      (s) => s.trim(),
      () => null,
    ),
    git(root, ["branch", "--show-current"]).then(
      (s) => s.trim() || null,
      () => null,
    ),
  ])
  const entries = [...list].slice(0, MAX_FILES),
    files = new Map<string, FileFacts>()
  let readCount = 0
  const one = async ([p, sha]: [string, string]) => {
    const role = roleOf(p),
      language = languageOf(p),
      facts: FileFacts = {
        path: p,
        role,
        language,
        lines: 0,
        key: sha,
        imports: [],
        declared: [],
        names: [],
        uses: [],
        outside: [],
      }
    if (language && role !== "generated") {
      if (!sha) {
        const s = inside(root, p)?.stats
        if (!s) return
        facts.key = `${s.mtimeMs}:${s.size}`
      }
      const old = cache.files[p]
      if (old && old[0] === facts.key) [, facts.lines, facts.imports, facts.declared, facts.names] = old
      else {
        const s = inside(root, p)?.stats
        if (!s) return
        if (s.size <= MAX_BYTES) {
          const read = contents(root, p, MAX_BYTES)
          if (read === null) return
          const text = read.toString("utf8").replace(/^\uFEFF/, "")
          readCount++
          facts.lines = text.split("\n").length
          facts.imports = importsOf(p, text)
          facts.declared = declared(p, text)
          facts.names = namesIn(p, text)
        } else facts.lines = Math.round(s.size / 40)
      }
    }
    files.set(p, facts)
  }
  // Small batches, so a server sharing this process stays responsive while a large project is read.
  for (let i = 0; i < entries.length; i += 96) {
    await Promise.all(entries.slice(i, i + 96).map(one))
    if (i % 960 === 0) await new Promise((r) => setImmediate(r))
  }

  const all = [...files.keys()],
    withCode = [...files.values()].filter((f) => f.imports.length || f.declared.length),
    texts = new Map<string, string | null>()
  const read = (p: string) => {
    if (!texts.has(p)) {
      texts.set(p, contents(root, p, MAX_BYTES)?.toString("utf8") ?? null)
    }
    return texts.get(p)!
  }
  const resolve = createResolver(
    all,
    withCode.map((f) => ({ file: f.path, imports: f.imports, declared: f.declared })),
    read,
  )
  const connect = (file: string, imports: string[]): Pick<FileFacts, "uses" | "outside"> => {
    const uses = new Set<string>()
    const outside = new Set<string>()
    for (const spec of imports) {
      let t: string | null = null
      try {
        t = resolve(file, spec)
      } catch {
        // One manifest in a shape nobody expected costs its own connections, not the whole map.
      }
      if (t) uses.add(t)
      // `sqlalchemy.orm:Session` is a name from a Python module; `node:fs` is a module.
      else if (!/^[./]/.test(spec)) outside.add(languageOf(file) === "Python" ? spec.split(":")[0] : spec)
    }
    uses.delete(file)
    return { uses: [...uses], outside: [...outside] }
  }
  let n = 0
  for (const f of withCode) {
    Object.assign(f, connect(f.path, f.imports))
    if (++n % 2000 === 0) await new Promise((r) => setImmediate(r))
  }

  // A Go test belongs to the package it sits in without importing it.
  for (const f of files.values())
    if (f.language === "Go" && f.role === "test")
      f.uses = [...new Set([...f.uses, `${path.posix.dirname(f.path) === "." ? "" : path.posix.dirname(f.path)}/`])]

  const kept = [...files.values()].filter((f) => f.language && f.role !== "generated")
  if (cacheFile && (readCount > 0 || Object.keys(cache.files).length !== kept.length)) {
    const next: Cache = { format: FORMAT, files: {} }
    for (const f of kept) next.files[f.path] = [f.key, f.lines, f.imports, f.declared, f.names]
    mkdirSync(path.dirname(cacheFile), { recursive: true })
    const own = `${cacheFile}.${process.pid}.new`
    try {
      writeFileSync(own, JSON.stringify(next))
      renameSync(own, cacheFile)
    } catch {
      // It only saves time.
    }
  }
  return {
    root,
    head,
    branch,
    files,
    readCount,
    ms: Math.round(performance.now() - started),
    truncated: list.size > MAX_FILES,
    look: (file, text) => connect(file, importsOf(file, text)),
  }
}
