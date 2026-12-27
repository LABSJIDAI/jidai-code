import path from "node:path"
import { languageOf } from "./languages.ts"
import type { FileFacts, Scan } from "./scan.ts"

const parent = (p: string) => {
  const d = path.posix.dirname(p)
  return d === "." ? "" : d
}

/** Who uses whom, file by file. */
export class Graph {
  readonly files: Map<string, FileFacts>
  readonly #users = new Map<string, Set<string>>()
  readonly #members = new Map<string, string[]>()
  /** Which code names which file. Made when it is first asked for. */
  #named: { by: Map<string, string[]>; lost: Map<string, string[]> } | null = null
  constructor(scan: Scan) {
    this.files = scan.files
    for (const f of scan.files.values()) {
      for (const t of f.uses) {
        const s = this.#users.get(t)
        if (s) s.add(f.path)
        else this.#users.set(t, new Set([f.path]))
      }
      if (f.role === "source") {
        const d = `${parent(f.path)}/`,
          m = this.#members.get(d)
        if (m) m.push(f.path)
        else this.#members.set(d, [f.path])
      }
    }
  }

  /** Files a target stands for: itself, or the source files of a package directory. */
  expand = (target: string): string[] => (target.endsWith("/") ? (this.#members.get(target) ?? []) : [target])
  uses = (file: string): string[] => this.files.get(file)?.uses ?? []
  /** Direct users, including those that import the file's whole package directory. */
  usedBy(file: string): string[] {
    const own = this.#users.get(file),
      pack = this.#users.get(`${parent(file)}/`)
    return [...new Set([...(own ?? []), ...(pack ?? [])])].filter((f) => f !== file)
  }

  /** Code that names this file in a string without importing it, as code does that reads it. */
  namedBy(file: string): string[] {
    this.#named ??= this.#read()
    if (this.files.has(file)) return this.#named.by.get(file) ?? []
    // It is gone, and the code may still ask for it.
    const parts = file.split("/")
    return parts.flatMap((_, i) => this.#named!.lost.get(parts.slice(i).join("/")) ?? [])
  }
  /** Which file each name means: the one seen from the code itself, or else the only one in the project it fits. */
  #read() {
    const by = new Map<string, string[]>()
    const lost = new Map<string, string[]>()
    const alike = new Map<string, string[]>()
    const add = (to: Map<string, string[]>, key: string, f: string) => {
      const s = to.get(key)
      if (s) s.push(f)
      else to.set(key, [f])
    }
    const named = new Set<string>()
    for (const f of this.files.values()) for (const n of f.names) named.add(path.posix.basename(n))
    for (const f of this.files.keys()) {
      const name = path.posix.basename(f)
      if (named.has(name)) add(alike, name, f)
    }
    for (const { path: from, names } of this.files.values())
      for (const n of names) {
        const beside = path.posix.join(path.posix.dirname(from), n)
        const plain = n.replace(/^(?:\.{0,2}\/)+/, "")
        if (this.files.has(beside)) {
          if (beside !== from) add(by, beside, from)
          continue
        }
        // With a dot in front it is an import in other clothes, and a bare name of code is mostly talk: "main.py".
        if (!plain || (languageOf(plain) && (n.startsWith(".") || !plain.includes("/")))) continue
        const all = alike.get(path.posix.basename(plain)) ?? []
        const fit = all.length > 500 ? [] : all.filter((f) => f === plain || f.endsWith(`/${plain}`))
        if (fit.length === 1 && fit[0] !== from) add(by, fit[0], from)
        else if (!fit.length) add(lost, plain, from)
      }
    return { by, lost }
  }

  /** Everything that could notice a change in these files, nearest first. */
  dependents(files: string[], depth = Infinity): Map<string, number> {
    const seen = new Map<string, number>(files.map((f) => [f, 0]))
    let edge = files
    for (let d = 1; d <= depth && edge.length; d++) {
      const next: string[] = []
      for (const f of edge)
        for (const u of this.usedBy(f))
          if (!seen.has(u)) {
            seen.set(u, d)
            next.push(u)
          }
      edge = next
    }
    for (const f of files) seen.delete(f)
    return seen
  }

  /** The shortest chain of imports from one place to another. */
  route(from: Set<string>, to: Set<string>): string[] | null {
    const back = new Map<string, string | null>([...from].map((f) => [f, null]))
    let edge = [...from]
    while (edge.length) {
      const next: string[] = []
      for (const f of edge)
        for (const t of this.uses(f))
          for (const x of this.expand(t)) {
            if (back.has(x)) continue
            back.set(x, f)
            if (to.has(x)) {
              const chain = [x]
              for (let c = back.get(x); c; c = back.get(c)) chain.unshift(c)
              return chain
            }
            next.push(x)
          }
      edge = next
    }
    return null
  }
}
