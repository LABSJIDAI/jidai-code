// One project: its code as facts, its notebook as meaning, and the questions both can answer together.
import { createHash } from "node:crypto"
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { divide, links, ownership, type Area, type Link, type Named } from "./atlas/areas.ts"
import { flow, type Flow } from "./atlas/flow.ts"
import { Graph } from "./atlas/graph.ts"
import { history, together, type History } from "./atlas/history.ts"
import { languageOf, roleOf } from "./atlas/languages.ts"
import { isProject, scan, type Scan } from "./atlas/scan.ts"
import { contents } from "./files.ts"
import { git } from "./git.ts"
import { Notebook, type Entry } from "./notebook.ts"
import { breaches, inspect, mark, readRule, type Breach, type Memory, type Rule } from "./rules.ts"

const n = (x: number) => x.toLocaleString("en"),
  plural = (x: number, one: string, many = `${one}s`) => `${n(x)} ${x === 1 ? one : many}`
/** Nobody agrees to more than this. A stranger's notebook can bring any number, and every one asks something of every file. */
const MOST_CHECKS = 500
export type AreaView = Omit<Area, "files"> & {
  /** All paths of a part the architect named. */ claims: string[] | null
  fileCount: number
  tests: number
  summary: string
  note: string | null
  /** Commits in the last months touching it, and its share of all of them. */ commits: number
  heat: number
  governed: number
  risks: number
  /** Places in it that break a rule of the project. */ broken: number
}
export type MapView = {
  focus: string
  title: string
  crumbs: { id: string; name: string }[]
  areas: AreaView[]
  links: (Link & {})[]
  flow: Flow
  stats: { files: number; lines: number; tests: number; languages: [string, number][]; commits: number; ms: number }
}

/** How far down each part stands, for telling them in order. */
const standing = (f: Flow) =>
  new Map([...f.floors, ...f.apart, f.alone].flatMap((ids, n) => ids.map((id) => [id, n] as const)))

/** A place that breaks a rule, with the note that says why the rule is there. */
export type Broken = Breach & { id: string; kind: Entry["kind"]; title: string; why: string }

/** The path with every link followed, also when its last part does not exist yet. */
function real(file: string): string {
  for (let at = file, rest = ""; ; rest = path.join(path.basename(at), rest), at = path.dirname(at)) {
    try {
      return path.join(realpathSync.native(at), rest)
    } catch {
      if (at === path.dirname(at)) return file
    }
  }
}

/**
 * Whether this folder really is one of that repository. What stands in `.git` is the folder's own word, and somebody else's folder could name the
 * repository of another project here, with its private notebook and the programs that were allowed for it.
 */
async function belongs(root: string, common: string): Promise<boolean> {
  const dot = path.join(root, ".git")
  try {
    const s = lstatSync(dot)
    const same = (a: string, b: string) => realpathSync.native(a) === realpathSync.native(b)
    if (s.isDirectory()) return same(common, dot)
    if (!s.isFile()) return false
    const own = (await git(root, ["rev-parse", "--absolute-git-dir"])).replace(/\n$/, "")
    // Its own store has to be the shared one or one of its worktrees. Otherwise the folder would vouch for itself.
    if (!same(own, common) && !same(path.dirname(realpathSync(own)), path.join(common, "worktrees"))) return false
    // A worktree: the repository has to know it. A submodule: its repository names the folder.
    const back = path.join(own, "gitdir")
    if (existsSync(back)) return same(path.resolve(own, readFileSync(back, "utf8").replace(/\n$/, "")), dot)
    for (const file of ["config.worktree", "config"]) {
      const named = await git(root, ["config", "--file", path.join(own, file), "core.worktree"]).then(
        (s) => s.replace(/\n$/, ""),
        () => "",
      )
      if (named) return same(path.resolve(own, named), root)
    }
    return false
  } catch {
    return false
  }
}

export class Project {
  /** The top of the repository, or the folder itself without one. */
  readonly root: string
  /** The folder the person opened, where the agent stands. It may be deep inside the repository. */
  readonly directory: string
  readonly notebook: Notebook
  /** The repository its `.git` names doesn't know it, so nothing that was noted there counts here. */
  readonly unknown: boolean
  #scan: Scan | null = null
  #graph: Graph | null = null
  #history: Promise<History> | null = null
  #historyHead: string | null = null
  #running: Promise<void> | null = null
  /** When it was read last, by a clock that nobody can set: put back by an hour, the other one would stop everything. */
  #at = 0
  #dirty = true
  readonly #words: Memory = new Map()
  private constructor(root: string, directory: string, notebook: Notebook, unknown: boolean) {
    this.unknown = unknown
    this.root = root
    this.directory = directory
    this.notebook = notebook
  }

  static async open(opened: string, dataDir: string): Promise<Project> {
    // Git speaks of real paths, so a folder reached through a link has to be one as well.
    const directory = real(opened)
    const top = await git(directory, ["rev-parse", "--show-toplevel"]).then(
      (s) => s.replace(/\n$/, ""),
      () => directory,
    )
    // A home folder kept in git, for its settings, doesn't make every folder in it one project.
    const root = isProject(top) ? top : directory
    const common =
      root === top
        ? await git(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]).then(
            (s) => s.replace(/\n$/, ""),
            () => null,
          )
        : null
    const shared = common && existsSync(common) && (await belongs(root, common)) ? common : null
    return new Project(root, directory, new Notebook(root, dataDir, shared), Boolean(common) && !shared)
  }

  /** Tells the folders of one repository apart in the names of files. */
  get name(): string {
    return createHash("sha256").update(this.root).digest("hex").slice(0, 12)
  }
  /** Call when files may have changed. The next question reads what is new. */
  touch() {
    this.#dirty = true
  }
  /** What is known already, without reading anything again. */
  get graph(): Graph | null {
    return this.#graph
  }

  async refresh(maxAge = 20_000): Promise<void> {
    if (this.#graph && !this.#dirty && performance.now() - this.#at < maxAge) return
    this.#running ??= (async () => {
      // Edits come in bursts: at most one reading a second. Whoever asks waits for it, because an answer
      // from before the edit would stay on the map until something else changes.
      if (this.#graph) await sleep(Math.max(0, 1000 - (performance.now() - this.#at)))
      this.#dirty = false
      const s = await scan(this.root, path.join(this.notebook.cacheDir, "code.json"))
      this.#scan = s
      this.#graph = new Graph(s)
      this.#at = performance.now()
      if (this.#historyHead !== s.head || !this.#history) {
        this.#historyHead = s.head
        this.#history = history(this.root)
      }
    })().finally(() => {
      this.#running = null
    })
    return this.#running
  }
  async facts(): Promise<{ scan: Scan; graph: Graph; history: History }> {
    await this.refresh()
    return { scan: this.#scan!, graph: this.#graph!, history: await this.#history! }
  }

  #checks(): { entry: Entry; check: string }[] {
    return this.notebook
      .list()
      .filter((e) => e.status === "active")
      .flatMap((entry) => (entry.check ?? []).map((check) => ({ entry, check })))
  }
  /** The rules in force, each with the note it comes from. */
  rules(): { entry: Entry; rule: Rule }[] {
    return this.#checks()
      .slice(0, MOST_CHECKS)
      .flatMap(({ entry, check }) => {
        const rule = readRule(check)
        return typeof rule === "string" ? [] : [{ entry, rule }]
      })
  }
  /** Rules in force that nothing holds the code against: they can't be read, or there are too many. */
  unreadable(): { entry: Entry; check: string; why: string }[] {
    return this.#checks().flatMap(({ entry, check }, i) => {
      const why = i < MOST_CHECKS ? readRule(check) : `Only the first ${MOST_CHECKS} are looked at.`
      return typeof why === "string" ? [{ entry, check, why }] : []
    })
  }
  /**
   * Where the project breaks its rules now, apart from places that were known when a rule was written. With `files`,
   * only those are looked at, as they are on disk at this moment, and nothing else is read again.
   */
  async broken(files?: string[]): Promise<Broken[]> {
    const rules = this.rules()
    if (!rules.length || files?.length === 0) return []
    if (!this.#scan || !files) await this.refresh()
    const now = this.#scan!
    const found = (entry: Entry, all: Breach[]): Broken[] =>
      all
        .filter((b) => !entry.known?.includes(mark(b)))
        .map((b) => ({ ...b, id: entry.id, kind: entry.kind, title: entry.title, why: entry.summary }))
    if (!files) return rules.flatMap(({ entry, rule }) => found(entry, breaches(rule, now, this.text, this.#words)))
    return files.flatMap((path) => {
      const text = this.text(path)
      if (!text || !languageOf(path)) return []
      const file = { path, role: roleOf(path), ...now.look(path, text) }
      return rules.flatMap(({ entry, rule }) =>
        found(
          entry,
          inspect(rule, file, () => text),
        ),
      )
    })
  }
  /** How many of the places that broke a rule when it was written still do, by the note it comes from. */
  async excused(): Promise<Map<string, number>> {
    const found = new Map<string, number>()
    const { scan: now } = await this.facts()
    for (const { entry, rule } of this.rules()) {
      const still = breaches(rule, now, this.text, this.#words).filter((b) => entry.known?.includes(mark(b))).length
      found.set(entry.id, (found.get(entry.id) ?? 0) + still)
    }
    return found
  }
  /** Whether any test leads to a file through imports. True as well when that cannot be told. */
  reached = (file: string): boolean => {
    const known = this.#graph?.files.get(file)
    // Styles, settings and templates are not imported in a way that shows; a test may still cover them.
    if (!known || known.role !== "source" || !known.language) return true
    for (const f of this.#graph!.dependents([file]).keys()) if (this.#graph!.files.get(f)?.role === "test") return true
    // Rust, Zig and some others keep the tests in the file they are about.
    return /#\[(?:cfg\(test\)|test|tokio::test)\]|^test\s+"|import\.meta\.vitest|^\s*>>> /m.test(this.text(file))
  }
  /** A file of the project, or nothing when it is gone, too large to be written by hand, or not text. */
  text = (file: string): string => {
    try {
      return (contents(this.root, file, 768 * 1024)?.toString("utf8") ?? "").replace(/^\uFEFF/, "")
    } catch {
      return ""
    }
  }

  /** A path as the map and the notebook write it: from the top of the project. */
  relative(file: string): string {
    const tidy = (p: string) => p.split(path.sep).join("/").replace(/^\.\//, "").replace(/\/$/, "")
    const given = file.trim()
    if (path.isAbsolute(given)) return tidy(path.relative(this.root, real(given)))
    // The agent's own paths start where it stands; those it read on the map start at the top.
    const here = tidy(path.relative(this.root, path.join(this.directory, given)))
    const top = tidy(path.normalize(given))
    if (here === top || existsSync(path.join(this.root, here)) || !existsSync(path.join(this.root, top))) return here
    return top
  }

  /** The architect's own division, used once it covers most of the project; until then folders have to do. */
  #named(all: { path: string; lines: number }[]): Named[] {
    const parts = this.notebook
        .list("part")
        .filter((p) => p.status === "active" && p.paths.length)
        .map((p) => ({ id: p.paths[0], name: p.title, paths: p.paths })),
      owner = ownership(parts)
    const covered = all.reduce((x, f) => x + (owner(f.path) ? f.lines : 0), 0),
      total = all.reduce((x, f) => x + f.lines, 0)
    return parts.length >= 4 && covered >= 0.6 * total ? parts : []
  }

  /** What the map calls the part that a file is in. */
  async naming(): Promise<(file: string) => string> {
    const { scan: s, graph } = await this.facts()
    const all = [...s.files.values()].filter((f) => f.role === "source")
    const named = this.#named(all)
    const parts = this.notebook.list("part").filter((e) => e.status === "active")
    const names = new Map(
      divide(graph, "", 13, named).flatMap((a) => {
        const note = a.kind === "loose" ? undefined : parts.find((p) => p.paths[0] === a.path)
        return a.files.map((f) => [f, note && a.kind !== "file" ? note.title : a.name] as const)
      }),
    )
    // A file that is gone, or isn't code, goes by its folder.
    return (f) => names.get(f) ?? (f.includes("/") ? f.split("/")[0] : f)
  }

  async map(focus = "", rules = true): Promise<MapView> {
    const { scan: s, graph, history: h } = await this.facts(),
      notes = this.notebook.list(),
      parts = notes.filter((e) => e.kind === "part" && e.status === "active")
    const all = [...s.files.values()].filter((f) => f.role === "source"),
      everyone = this.#named(all),
      inside = everyone.find((n) => n.id === focus),
      owner = ownership(everyone),
      only = inside ? new Set(all.filter((f) => owner(f.path) === inside).map((f) => f.path)) : null
    const named = focus ? [] : everyone
    const areas = divide(graph, only ? "" : focus, 13, named, only),
      list = links(graph, areas),
      tests = new Map<string, Set<string>>(),
      at = new Map(areas.flatMap((a) => a.files.map((f) => [f, a.id] as const)))
    for (const f of s.files.values())
      if (f.role === "test")
        for (const t of f.uses)
          for (const x of graph.expand(t)) {
            const id = at.get(x)
            if (id) (tests.get(id) ?? tests.set(id, new Set()).get(id)!).add(f.path)
          }
    const busy = areas.map((a) => a.files.reduce((x, f) => x + (h.touched.get(f) ?? 0), 0)),
      most = Math.max(1, ...busy)
    const touching = (a: Area, kinds: Entry["kind"][]) => {
      const own = new Set(a.files)
      return notes.filter(
        (e) =>
          e.status === "active" &&
          kinds.includes(e.kind) &&
          e.paths.some(
            (p) =>
              own.has(p) ||
              (a.kind !== "loose" &&
                a.kind !== "rest" &&
                a.path !== "" &&
                (p === a.path || a.path.startsWith(`${p}/`) || (a.kind !== "file" && p.startsWith(`${a.path}/`)))),
          ),
      ).length
    }
    const broken = rules ? await this.broken() : []
    const noteFor = (a: Area) =>
      parts.find((p) => p.paths[0] === a.path && a.kind !== "loose") ??
      parts.find((p) => p.paths.includes(a.id)) ??
      null
    const parent = focus.replace(/\/(\*|…)$/, ""),
      segments = parent.split("/").filter(Boolean)
    return {
      focus,
      title: path.basename(this.root),
      crumbs: [
        { id: "", name: path.basename(this.root) },
        ...(inside
          ? [{ id: focus, name: inside.name }]
          : segments.map((name, i) => ({ id: segments.slice(0, i + 1).join("/"), name }))),
      ],
      areas: areas.map((a, i) => {
        const note = noteFor(a),
          { files, ...rest } = a
        return {
          ...rest,
          claims: named.find((x) => x.id === a.id)?.paths ?? null,
          name: note && a.kind !== "file" ? note.title : a.name,
          fileCount: files.length,
          tests: tests.get(a.id)?.size ?? 0,
          summary: note?.summary ?? "",
          note: note?.id ?? null,
          commits: busy[i],
          heat: busy[i] / most,
          governed: touching(a, ["decision", "rule"]),
          risks: touching(a, ["risk"]),
          broken: broken.filter((b) => at.get(b.file) === a.id).length,
        }
      }),
      links: list,
      flow: flow(areas, list),
      stats: {
        files: all.length,
        lines: all.reduce((x, f) => x + f.lines, 0),
        tests: [...s.files.values()].filter((f) => f.role === "test").length,
        languages: this.#languages(all),
        commits: h.commits,
        ms: s.ms,
      },
    }
  }
  #languages(files: { language: string | null; lines: number }[]): [string, number][] {
    const m = new Map<string, number>()
    for (const f of files) if (f.language) m.set(f.language, (m.get(f.language) ?? 0) + f.lines)
    return [...m].sort((a, b) => b[1] - a[1]).slice(0, 6)
  }

  /** One part, for the card beside the map. Its neighbours are named the way the map on screen names them. */
  async detail(target: string, focus = "") {
    const t = this.relative(target),
      loose = /\/\*$/.test(t),
      base = t.replace(/\/(\*|…)$/, ""),
      { scan: s, graph, history: h } = await this.facts(),
      all = [...s.files.values()].filter((f) => f.role === "source"),
      everyone = this.#named(all),
      owner = ownership(everyone),
      own = everyone.find((n) => n.id === t && !focus)
    const files = own
        ? all.filter((f) => owner(f.path) === own).map((f) => f.path)
        : loose
          ? (await this.members(base)).filter((f) => path.posix.dirname(f) === (base || "."))
          : await this.members(base),
      mine = new Set(files),
      uses = new Map<string, number>(),
      users = new Map<string, number>(),
      tests = new Set<string>()
    const named = focus ? [] : everyone,
      seen = new Map(divide(graph, focus, 13, named).flatMap((a) => a.files.map((f) => [f, a.id] as const))),
      group = (f: string) => seen.get(f) ?? this.#neighbour(f, base),
      single = files.length === 1
    for (const f of files) {
      for (const u of graph.uses(f)) {
        const x = graph.expand(u)[0]
        if (x && !mine.has(x) && graph.files.get(x)?.role === "source") {
          const g = single ? x : group(x)
          uses.set(g, (uses.get(g) ?? 0) + 1)
        }
      }
      for (const u of graph.usedBy(f)) {
        const role = graph.files.get(u)?.role
        if (role === "test") tests.add(u)
        else if (!mine.has(u) && role === "source") {
          const g = single ? u : group(u)
          users.set(g, (users.get(g) ?? 0) + 1)
        }
      }
    }
    const top = (m: Map<string, number>) =>
        [...m]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 10)
          .map(([p, count]) => ({ path: p, count })),
      outside = (f: string) => graph.usedBy(f).filter((u) => graph.files.get(u)?.role === "source").length
    const about = this.notebook.about(base),
      below = this.notebook
        .list()
        .filter(
          (e) =>
            e.status === "active" &&
            base &&
            e.paths.some((p) => p.startsWith(`${base}/`) || mine.has(p)) &&
            !about.includes(e),
        ),
      part = [...about, ...below].find((e) => e.kind === "part" && e.paths[0] === base),
      notes = [...about, ...below].filter((e) => e.kind !== "part").slice(0, 12)
    return {
      path: base,
      exists: files.length > 0,
      lines: files.reduce((x, f) => x + graph.files.get(f)!.lines, 0),
      fileCount: files.length,
      tests: tests.size,
      commits: files.reduce((x, f) => x + (h.touched.get(f) ?? 0), 0),
      title: part?.title ?? null,
      summary: part?.summary ?? "",
      note: part?.id ?? null,
      uses: top(uses),
      usedBy: top(users),
      reach: this.#reach(files, group, graph),
      files: files
        .map((f) => ({ path: f, lines: graph.files.get(f)!.lines, users: outside(f), commits: h.touched.get(f) ?? 0 }))
        .sort((a, b) => b.users * 40 + b.lines - (a.users * 40 + a.lines))
        .slice(0, 12),
      broken: (await this.broken())
        .filter((b) => mine.has(b.file))
        .slice(0, 8)
        .map(({ id, title, file, what, why }) => ({ id, title, file, what, why })),
      notes: await Promise.all(
        notes.map(async (e) => ({
          id: e.id,
          kind: e.kind,
          title: e.title,
          summary: e.summary,
          stale: (await this.staleness(e)) !== "",
        })),
      ),
    }
  }

  /** What could notice a change here: everything that uses it, and everything that uses that. */
  #reach(files: string[], group: (f: string) => string, graph: Graph) {
    const parts = new Map<string, number>()
    let source = 0,
      tests = 0,
      near = 0
    for (const [f, far] of graph.dependents(files)) {
      const role = graph.files.get(f)?.role
      if (role === "test") tests++
      if (role !== "source") continue
      source++
      if (far === 1) near++
      const g = group(f)
      parts.set(g, (parts.get(g) ?? 0) + 1)
    }
    const all = [...graph.files.values()].filter((f) => f.role === "source").length
    return {
      files: source,
      near,
      tests,
      /** Of everything in the project, from 0 to 1. */ share: source / Math.max(1, all - files.length),
      parts: [...parts]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([p, count]) => ({ path: p, count })),
    }
  }

  /** Source files under a path, or the file itself. */
  async members(target: string): Promise<string[]> {
    const { scan: s } = await this.facts(),
      t = this.relative(target).replace(/\/(\*|…)$/, "")
    return [...s.files.values()]
      .filter((f) => f.role === "source" && (f.path === t || !t || f.path.startsWith(`${t}/`)))
      .map((f) => f.path)
  }

  // ---- answers in words, for the agent

  /** The shape of the project in a few lines, for someone about to start talking about it. */
  async glance(): Promise<string> {
    const m = await this.map("", false),
      at = standing(m.flow),
      label = (a: AreaView) =>
        a.kind === "file" ? a.path : a.kind === "loose" ? `${a.path || "top level"}/*` : a.path || a.name,
      name = new Map(m.areas.map((a) => [a.id, label(a)]))
    if (!isProject(this.root))
      return "This is a home folder, not a project. When the person wants to work on one, they open its folder."
    if (!m.areas.length) return "It has no source code yet."
    const shown = [...m.areas]
      .sort((x, y) => at.get(x.id)! - at.get(y.id)!)
      .slice(0, 14)
      .map((a) => {
        const out = m.links
          .filter((l) => l.from === a.id && !l.against)
          .slice(0, 3)
          .map((l) => name.get(l.to))
        return `- ${label(a)} (${n(a.lines)} lines)${out.length ? ` uses ${out.join(", ")}` : ""}`
      })
    return `${plural(m.stats.files, "source file")}, ${n(m.stats.lines)} lines, mostly ${m.stats.languages
      .slice(0, 2)
      .map(([l]) => l)
      .join(
        " and ",
      )}; ${plural(m.stats.tests, "test file")}. Its parts, from what starts things to what everything rests on:\n${shown.join("\n")}`
  }

  async overview(): Promise<string> {
    const m = await this.map(),
      { graph, history: h } = await this.facts(),
      name = new Map(
        m.areas.map((a) => [
          a.id,
          a.kind === "file" ? a.path : a.kind === "loose" ? `${a.path || "top level"}/*` : a.name,
        ]),
      ),
      lines: string[] = []
    lines.push(
      `${m.title}: ${plural(m.stats.files, "source file")}, ${n(m.stats.lines)} lines (${m.stats.languages
        .slice(0, 4)
        .map(([l, x]) => `${l} ${Math.round((100 * x) / Math.max(1, m.stats.lines))}%`)
        .join(", ")}), ${plural(m.stats.tests, "test file")}.`,
    )
    lines.push("", "Parts, from what starts things to what everything rests on. Numbers count importing files.")
    const layer = standing(m.flow)
    for (const a of [...m.areas].sort((x, y) => layer.get(x.id)! - layer.get(y.id)! || y.lines - x.lines)) {
      const out = m.links.filter((l) => l.from === a.id).slice(0, 5)
      lines.push(
        `- ${a.kind === "file" ? a.path : a.kind === "loose" ? `${a.path || "top level"}/*` : `${a.name}${a.name !== a.path && a.path ? ` [${a.path}]` : ""}`}: ${n(a.lines)} lines, ${plural(a.fileCount, "file")}, ${a.tests} tests${a.summary ? `. ${a.summary}` : ""}${out.length ? ` Uses ${out.map((l) => `${name.get(l.to)} (${l.count})`).join(", ")}.` : ""}`,
      )
    }
    const loops = m.links.filter((l) => l.against && l.count >= 2).slice(0, 5)
    if (loops.length) {
      lines.push("", "Against the main direction:")
      for (const l of loops) {
        const back = m.links.find((x) => x.from === l.to && x.to === l.from)
        lines.push(
          `- ${name.get(l.from)} uses ${name.get(l.to)} in ${plural(l.count, "place")}${back ? `, which uses it back in ${back.count}` : ""}; e.g. ${l.examples[0].join(" -> ")}`,
        )
      }
    }
    const hubs = [...graph.files.values()]
      .filter((f) => f.role === "source")
      .map((f) => [f.path, graph.usedBy(f.path).filter((u) => graph.files.get(u)?.role === "source").length] as const)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .filter(([, c]) => c > 2)
    if (hubs.length) lines.push("", `Most depended on: ${hubs.map(([f, c]) => `${f} (${c})`).join(", ")}.`)
    const hot = [...h.touched]
      .filter(([f]) => graph.files.get(f)?.role === "source")
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
    if (hot.length && h.commits > 10)
      lines.push(`Changes most (${n(h.commits)} commits): ${hot.map(([f, c]) => `${f} (${c})`).join(", ")}.`)
    return lines.join("\n")
  }

  async part(target: string): Promise<string> {
    const t = this.relative(target),
      files = await this.members(t),
      { graph, history: h } = await this.facts()
    if (files.length === 0) return this.#missing(t)
    if (files.length === 1 && files[0] === t) return this.file(t)
    const own = new Set(files),
      lines: string[] = [],
      total = files.reduce((x, f) => x + graph.files.get(f)!.lines, 0),
      out = new Map<string, string[]>(),
      into = new Map<string, string[]>(),
      group = (f: string) => this.#neighbour(f, t)
    for (const f of files) {
      for (const u of graph.uses(f)) {
        const x = graph.expand(u)[0]
        if (x && !own.has(x)) out.set(group(x), [...(out.get(group(x)) ?? []), `${f} -> ${u}`])
      }
      for (const u of graph.usedBy(f))
        if (!own.has(u) && graph.files.get(u)?.role === "source")
          into.set(group(u), [...(into.get(group(u)) ?? []), `${u} -> ${f}`])
    }
    lines.push(`${t || path.basename(this.root)}: ${plural(files.length, "source file")}, ${n(total)} lines.`)
    const inner = await this.map(t)
    if (inner.areas.length > 1)
      lines.push(
        "",
        "Inside:",
        ...inner.areas
          .slice(0, 13)
          .map(
            (a) =>
              `- ${a.name}: ${n(a.lines)} lines, ${plural(a.fileCount, "file")}${a.summary ? `. ${a.summary}` : ""}`,
          ),
      )
    const show = (m: Map<string, string[]>) =>
      [...m]
        .sort((a, b) => b[1].length - a[1].length)
        .slice(0, 10)
        .map(([k, v]) => `- ${k} (${new Set(v).size}), e.g. ${v[0]}`)
    lines.push(
      "",
      "Uses:",
      ...(out.size ? show(out) : ["- nothing else in this project"]),
      "",
      "Used by:",
      ...(into.size ? show(into) : ["- nothing in this project imports it: an entry point, or loaded another way"]),
    )
    const doors = files
      .map((f) => [f, graph.usedBy(f).filter((u) => !own.has(u)).length] as const)
      .filter(([, c]) => c)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
    if (doors.length)
      lines.push("", `Its front doors (files others import): ${doors.map(([f, c]) => `${f} (${c})`).join(", ")}.`)
    const hot = files
      .filter((f) => h.touched.has(f))
      .sort((a, b) => h.touched.get(b)! - h.touched.get(a)!)
      .slice(0, 5)
    if (hot.length) lines.push(`Changes most: ${hot.map((f) => `${f} (${h.touched.get(f)})`).join(", ")}.`)
    lines.push(...(await this.#governing(t)))
    return lines.join("\n")
  }

  async file(target: string): Promise<string> {
    const f = this.relative(target),
      { graph, history: h } = await this.facts(),
      x = graph.files.get(f)
    if (!x) return this.#missing(f)
    const users = graph.usedBy(f),
      source = users.filter((u) => graph.files.get(u)?.role === "source"),
      tests = users.filter((u) => graph.files.get(u)?.role === "test"),
      pair = together(h, f).slice(0, 5),
      lines = [`${f}: ${n(x.lines)} lines, ${x.language ?? x.role}.`]
    lines.push(
      `Uses: ${x.uses.slice(0, 20).join(", ") || "nothing else in this project"}${x.uses.length > 20 ? ` and ${x.uses.length - 20} more` : ""}.`,
      `Used by ${plural(source.length, "source file")}: ${source.slice(0, 15).join(", ") || "none found"}${source.length > 15 ? ", …" : ""}.`,
      `Tests that import it: ${tests.slice(0, 8).join(", ") || "none"}.`,
    )
    if (h.touched.has(f))
      lines.push(
        `History: ${plural(h.touched.get(f)!, "commit")} by ${plural(h.authors.get(f)!.size, "person", "people")}, last ${new Date(h.last.get(f)!).toLocaleDateString("sv")}.`,
      )
    if (pair.length)
      lines.push(
        `Usually changes together with: ${pair.map((p) => `${p.file} (${Math.round(p.share * 100)}% of ${plural(Math.round(p.times / p.share), "commit")}${x.uses.includes(p.file) || users.includes(p.file) ? "" : ", though neither imports the other"})`).join(", ")}.`,
      )
    lines.push(...(await this.#governing(f)))
    return lines.join("\n")
  }

  /** What a change to these files could reach. */
  async impact(
    targets: string[],
  ): Promise<{ text: string; files: string[]; direct: number; total: number; tests: string[] }> {
    const { graph, history: h } = await this.facts(),
      files = (
        await Promise.all(
          targets.map(async (t) => {
            const r = this.relative(t)
            return graph.files.has(r) ? [r] : this.members(r)
          }),
        )
      ).flat()
    if (files.length === 0)
      return { text: await this.#missing(targets.join(", ")), files: [], direct: 0, total: 0, tests: [] }
    const reach = graph.dependents(files),
      near = [...reach],
      source = near.filter(([f]) => graph.files.get(f)?.role === "source"),
      direct = source.filter(([, d]) => d === 1),
      tests = near
        .filter(([f]) => graph.files.get(f)?.role === "test")
        .sort((a, b) => a[1] - b[1])
        .map(([f]) => f)
    const by = new Map<string, number>()
    for (const [f] of source) {
      const g = this.#neighbour(f, "")
      by.set(g, (by.get(g) ?? 0) + 1)
    }
    const hidden =
      files.length <= 4
        ? files.flatMap((f) =>
            together(h, f)
              .filter((p) => !files.includes(p.file) && !reach.has(p.file) && !graph.uses(f).includes(p.file))
              .map((p) => `${p.file} (${Math.round(p.share * 100)}% of the commits that touch ${f})`),
          )
        : []
    const lines = [
      `Changing ${targets.join(", ")} can reach ${plural(source.length, "source file")}, ${direct.length} of them directly.`,
    ]
    if (direct.length)
      lines.push(
        `Direct: ${direct
          .slice(0, 20)
          .map(([f]) => f)
          .join(", ")}${direct.length > 20 ? ", …" : ""}.`,
      )
    if (by.size)
      lines.push(
        `By part: ${[...by]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 10)
          .map(([g, c]) => `${g} (${c})`)
          .join(", ")}.`,
      )
    lines.push(
      tests.length
        ? `Tests that exercise it, closest first: ${tests.slice(0, 12).join(", ")}${tests.length > 12 ? ` and ${tests.length - 12} more` : ""}.`
        : "No test in this project reaches it through imports.",
    )
    if (hidden.length)
      lines.push(`Not linked by any import but usually changed in the same commit: ${hidden.slice(0, 5).join(", ")}.`)
    for (const t of targets.slice(0, 4)) lines.push(...(await this.#governing(this.relative(t))))
    lines.push(
      "Imports show what can be reached, not what will break. Dynamic loading, reflection, network calls and shared data are not visible here.",
    )
    return { text: lines.join("\n"), files, direct: direct.length, total: source.length, tests }
  }

  async route(from: string, to: string): Promise<string> {
    const { graph } = await this.facts(),
      a = new Set(await this.members(from)),
      b = new Set(await this.members(to))
    if (!a.size) return this.#missing(from)
    if (!b.size) return this.#missing(to)
    const there = graph.route(a, b),
      back = graph.route(b, a),
      show = (r: string[]) => r.join("\n  -> ")
    return [
      there ? `${from} reaches ${to}:\n  ${show(there)}` : `No chain of imports leads from ${from} to ${to}.`,
      back ? `${to} also reaches ${from}:\n  ${show(back)}` : "",
    ]
      .filter(Boolean)
      .join("\n\n")
  }

  /** The two-level folder a file is in, relative to where we are looking from. */
  #neighbour(file: string, here: string): string {
    const f = file.split("/"),
      h = here.split("/").filter(Boolean)
    let same = 0
    while (same < h.length && f[same] === h[same]) same++
    return f.slice(0, Math.min(f.length, Math.max(same + 1, 2))).join("/")
  }
  async #governing(target: string): Promise<string[]> {
    const list = this.notebook.about(target),
      below = this.notebook
        .list()
        .filter(
          (e) =>
            e.status === "active" && target && e.paths.some((p) => p.startsWith(`${target}/`)) && !list.includes(e),
        ),
      all = [...list, ...below].slice(0, 10)
    if (!all.length) return []
    return [
      "",
      "In the notebook:",
      ...(await Promise.all(
        all.map(async (e) => `- ${e.kind} ${e.id}: ${e.title}. ${e.summary}${await this.staleness(e)}`),
      )),
    ]
  }
  async staleness(e: Entry): Promise<string> {
    const d = await this.notebook.drift(e)
    return !d
      ? ""
      : d.missing.length
        ? ` (${d.missing.join(", ")} no longer exists; check before relying on this)`
        : d.changed >= 5
          ? ` (${d.changed} files it covers have changed since; check before relying on this)`
          : ""
  }
  async #missing(t: string): Promise<string> {
    const { scan: s } = await this.facts(),
      last = t.split("/").at(-1)!.toLowerCase(),
      near = [...s.files.keys()].filter((f) => last && f.toLowerCase().includes(last)).slice(0, 8)
    return `Nothing in this project matches "${t}".${near.length ? ` Close: ${near.join(", ")}.` : ""}`
  }
}
