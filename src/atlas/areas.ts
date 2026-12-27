// Divides a project into the dozen or so parts a person would draw on a whiteboard, whatever its size. Every part can
// be divided again the same way.
import path from "node:path"
import type { Graph } from "./graph.ts"

const P = path.posix,
  parent = (p: string) => {
    const d = P.dirname(p)
    return d === "." ? "" : d
  }
const MANIFESTS = new Set([
  "package.json",
  "Cargo.toml",
  "go.mod",
  "pyproject.toml",
  "setup.py",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "Package.swift",
  "pubspec.yaml",
  "mix.exs",
  "composer.json",
  "Gemfile",
])

export type AreaKind = "folder" | "package" | "file" | "loose" | "rest"
export type Area = {
  id: string
  name: string
  kind: AreaKind
  path: string
  files: string[]
  lines: number
  languages: [string, number][]
  /** True when looking inside shows more than one part. */
  divisible: boolean
}
export type Link = {
  from: string
  to: string
  count: number
  examples: [string, string][]
  /** Runs against the main direction of the project. */ against: boolean
}
export type Named = { id: string; name: string; paths: string[] }

type Folder = {
  path: string
  lines: number
  folders: Map<string, Folder>
  files: { path: string; lines: number }[]
  package: boolean
}

function tree(graph: Graph, only: Set<string> | null): Folder {
  const make = (p: string): Folder => ({ path: p, lines: 0, folders: new Map(), files: [], package: false }),
    root = make(""),
    at = new Map([["", root]])
  const folder = (p: string): Folder => {
    const have = at.get(p)
    if (have) return have
    const f = make(p)
    at.set(p, f)
    folder(parent(p)).folders.set(P.basename(p), f)
    return f
  }
  for (const f of graph.files.values())
    if (f.role === "source" && f.lines > 0 && (!only || only.has(f.path))) {
      const d = folder(parent(f.path))
      d.files.push({ path: f.path, lines: f.lines })
      for (let x = d; ; x = at.get(parent(x.path))!) {
        x.lines += f.lines
        if (!x.path) break
      }
    }
  for (const f of graph.files.keys())
    if (MANIFESTS.has(P.basename(f))) {
      const d = at.get(parent(f))
      if (d?.path) d.package = true
    }
  return root
}
const settle = (f: Folder): Folder => {
  while (f.files.length === 0 && f.folders.size === 1) f = [...f.folders.values()][0]
  return f
}

type Piece = { id: string; kind: AreaKind; path: string; lines: number; folder: Folder | null; files: string[] | null }
// A folder that holds one file is that file.
const wholeFolder = (raw: Folder): Piece => {
  const f = settle(raw),
    one = f.folders.size === 0 && f.files.length === 1 ? f.files[0] : null
  if (one) return { id: one.path, kind: "file", path: one.path, lines: one.lines, folder: null, files: [one.path] }
  return {
    id: f.path,
    kind: f.package || raw.package ? "package" : "folder",
    path: f.path,
    lines: f.lines,
    folder: f,
    files: null,
  }
}

function pieces(f: Folder, total: number): Piece[] {
  const out = [...f.folders.values()].map(wholeFolder),
    big = f.files.length <= 6 && out.length < 6 ? f.files : f.files.filter((x) => x.lines / total >= 0.035)
  for (const x of big)
    out.push({ id: x.path, kind: "file", path: x.path, lines: x.lines, folder: null, files: [x.path] })
  const loose = f.files.filter((x) => !big.includes(x))
  if (loose.length)
    out.push({
      id: `${f.path}/*`,
      kind: "loose",
      path: f.path,
      lines: loose.reduce((n, x) => n + x.lines, 0),
      folder: null,
      files: loose.map((x) => x.path),
    })
  return out
}
const filesIn = (f: Folder): string[] => [...f.files.map((x) => x.path), ...[...f.folders.values()].flatMap(filesIn)]

export function divide(
  graph: Graph,
  focus = "",
  limit = 13,
  named: Named[] = [],
  only: Set<string> | null = null,
): Area[] {
  const all = tree(graph, only)
  let start = all
  for (const part of focus.replace(/\/\*$/, "").split("/").filter(Boolean)) {
    const next = start.folders.get(part)
    if (!next) return []
    start = next
  }
  if (focus.endsWith("/*")) start = { ...start, folders: new Map() }
  const root = settle(start),
    total = Math.max(1, root.lines)
  let list = pieces(root, total)
  if (focus.endsWith("/*") && list.length === 1 && list[0].files)
    list = root.files.map((x) => ({
      id: x.path,
      kind: "file" as const,
      path: x.path,
      lines: x.lines,
      folder: null,
      files: [x.path],
    }))
  const fixed = new Set<string>()
  while (list.length < limit) {
    const next = list
      .filter(
        (p) =>
          p.folder &&
          !fixed.has(p.id) &&
          p.lines / total > (list.length < 6 ? 0.05 : p.kind === "package" ? 0.3 : 1.5 / limit),
      )
      .sort((a, b) => b.lines - a.lines)[0]
    if (!next) break
    const inner = pieces(next.folder!, total)
    if (inner.length < 2) {
      fixed.add(next.id)
      continue
    }
    const room = limit - (list.length - 1)
    // A large part is worth opening even when not everything inside fits; the rest is gathered below.
    if (inner.length > room + 2 && next.lines / total < 0.35) {
      fixed.add(next.id)
      continue
    }
    list = [...list.filter((p) => p !== next), ...inner]
  }
  // Size alone would hide a small part that everything rests on, so being used counts as much as being large.
  const filesOf = new Map(list.map((p) => [p, p.files ?? filesIn(p.folder!)])),
    at = new Map<string, Piece>(),
    used = new Map<Piece, number>()
  for (const [p, files] of filesOf) for (const f of files) at.set(f, p)
  let uses = 1
  for (const [p, files] of filesOf)
    for (const f of files)
      for (const t of graph.uses(f)) {
        const to = at.get(graph.expand(t)[0])
        if (to && to !== p) {
          used.set(to, (used.get(to) ?? 0) + 1)
          uses++
        }
      }
  const weight = (p: Piece) => p.lines / total + (used.get(p) ?? 0) / uses
  list = list.filter((p) => p.lines / total > 0.0008 || used.get(p)).sort((a, b) => weight(b) - weight(a))
  if (list.length > limit + 2) {
    const small = list.splice(limit - 1),
      files = small.flatMap((p) => p.files ?? filesIn(p.folder!)),
      common = small
        .map((p) => parent(p.path))
        .reduce((a, b) => {
          while (a && b !== a && !b.startsWith(`${a}/`)) a = parent(a)
          return a
        })
    list.push({
      id: `${common}/…`,
      kind: "rest",
      path: common,
      lines: small.reduce((n, p) => n + p.lines, 0),
      folder: null,
      files,
    })
  }
  const areas = list.map((p): Area => {
    const files = p.files ?? filesIn(p.folder!),
      languages = new Map<string, number>()
    for (const f of files) {
      const x = graph.files.get(f)!
      languages.set(x.language!, (languages.get(x.language!) ?? 0) + x.lines)
    }
    const trim = root.path ? p.path.slice(root.path.length + 1) : p.path
    const name =
      p.kind === "file"
        ? P.basename(p.path)
        : p.kind === "loose"
          ? list.length === 1
            ? P.basename(p.path)
            : `Other ${P.basename(p.path) || "top-level"} files`
          : p.kind === "rest"
            ? `${files.length.toLocaleString("en")} more files`
            : trim || P.basename(p.path) || p.path
    return {
      id: p.id,
      name,
      kind: p.kind,
      path: p.path,
      files,
      lines: p.lines,
      languages: [...languages].sort((a, b) => b[1] - a[1]),
      divisible: p.kind !== "file" && files.length > 1,
    }
  })
  return named.length ? withNames(graph, areas, named) : areas
}

/** Decides which described part a file belongs to: the one that names it most closely, and of two such the one that names it first. */
export function ownership(named: Named[]): (file: string) => Named | undefined {
  const claims = named
    .flatMap((n) => n.paths.map((p, i) => ({ n, p: p.replace(/\/?\**$/, ""), i })))
    .sort((a, b) => b.p.length - a.p.length || a.i - b.i)
  return (f) => claims.find(({ p }) => f === p || f.startsWith(`${p}/`))?.n
}

/** Parts the architect has described take the place of the folders they are made of. */
function withNames(graph: Graph, areas: Area[], named: Named[]): Area[] {
  const owner = ownership(named),
    taken = new Map<string, string[]>(),
    rest: Area[] = []
  for (const a of areas) {
    const left: string[] = []
    for (const f of a.files) {
      const n = owner(f)
      if (n) taken.set(n.id, [...(taken.get(n.id) ?? []), f])
      else left.push(f)
    }
    if (left.length) rest.push(rebuild(graph, a, left))
  }
  const known = named.flatMap((n): Area[] => {
    const files = taken.get(n.id)
    return files
      ? [
          rebuild(
            graph,
            {
              id: n.id,
              name: n.name,
              kind: "folder",
              path: n.paths[0].replace(/\/?\**$/, ""),
              files,
              lines: 0,
              languages: [],
              divisible: files.length > 1,
            },
            files,
          ),
        ]
      : []
  })
  return [...known, ...rest]
}
function rebuild(graph: Graph, a: Area, files: string[]): Area {
  const languages = new Map<string, number>()
  let lines = 0
  for (const f of files) {
    const x = graph.files.get(f)!
    lines += x.lines
    languages.set(x.language!, (languages.get(x.language!) ?? 0) + x.lines)
  }
  return { ...a, files, lines, languages: [...languages].sort((x, y) => y[1] - x[1]) }
}

export function links(graph: Graph, areas: Area[]): Link[] {
  const at = new Map<string, string>(),
    found = new Map<string, Link>()
  for (const a of areas) for (const f of a.files) at.set(f, a.id)
  for (const a of areas)
    for (const f of a.files)
      for (const t of graph.uses(f)) {
        const target = graph.expand(t)[0],
          to = target && at.get(target)
        if (!to || to === a.id) continue
        const key = `${a.id}\0${to}`,
          l = found.get(key)
        if (l) {
          l.count++
          if (l.examples.length < 12) l.examples.push([f, t])
        } else found.set(key, { from: a.id, to, count: 1, examples: [[f, t]], against: false })
      }
  const list = [...found.values()].sort((a, b) => b.count - a.count),
    rank = order(
      areas.map((a) => a.id),
      list,
    )
  for (const l of list) l.against = rank.get(l.from)! > rank.get(l.to)!
  return list
}

/** An order in which as few imports as possible point backwards: users first, foundations last. */
export function order(ids: string[], list: Link[]): Map<string, number> {
  const out = new Map(ids.map((i) => [i, 0])),
    into = new Map(ids.map((i) => [i, 0])),
    left = new Set(ids),
    head: string[] = [],
    tail: string[] = []
  for (const l of list) {
    out.set(l.from, out.get(l.from)! + l.count)
    into.set(l.to, into.get(l.to)! + l.count)
  }
  const drop = (id: string) => {
    left.delete(id)
    for (const l of list) {
      if (l.from === id && left.has(l.to)) into.set(l.to, into.get(l.to)! - l.count)
      if (l.to === id && left.has(l.from)) out.set(l.from, out.get(l.from)! - l.count)
    }
  }
  while (left.size) {
    const sink = [...left].find((i) => out.get(i) === 0 && into.get(i)! > 0) ?? null,
      source = [...left].find((i) => into.get(i) === 0) ?? null
    if (sink) {
      tail.unshift(sink)
      drop(sink)
    } else if (source) {
      head.push(source)
      drop(source)
    } else {
      const best = [...left].reduce((a, b) => (out.get(b)! - into.get(b)! > out.get(a)! - into.get(a)! ? b : a))
      head.push(best)
      drop(best)
    }
  }
  return new Map([...head, ...tail].map((i, n) => [i, n]))
}
