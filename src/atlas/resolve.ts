// Turns the words a file uses for its dependencies into files of this project. A target ending in "/" is a package
// directory: some languages import directories, not files. Anything outside the project resolves to null.
import path from "node:path"
import { extension } from "./languages.ts"

const P = path.posix
export type Source = { file: string; imports: string[]; declared: string[] }
export type ReadText = (file: string) => string | null
type Resolver = (file: string, spec: string) => string | null

const SCRIPT_EXTENSIONS = [
  "ts",
  "tsx",
  "mts",
  "cts",
  "d.ts",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "vue",
  "svelte",
  "astro",
  "json",
]
const join = (...parts: string[]) => {
  const p = P.normalize(P.join(...parts))
  return p === "." ? "" : p.replace(/^\.\//, "")
}
const inside = (p: string) => p !== ".." && !p.startsWith("../") && !p.startsWith("/")
const parent = (p: string) => {
  const d = P.dirname(p)
  return d === "." ? "" : d
}

function parseLoose(text: string | null): any {
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {}
  try {
    return JSON.parse(
      text
        .replace(/("(?:[^"\\]|\\.)*")|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_, s) => s ?? "")
        .replace(/("(?:[^"\\]|\\.)*")|,(\s*[}\]])/g, (m, s, end) => s ?? end),
    )
  } catch {
    return null
  }
}

const isText = (v: unknown): v is string => typeof v === "string"
const record = (v: unknown): Record<string, any> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, any>) : null
const SOURCE_ROOTS = new Set(["src", "lib", "python", "source"])

export function createResolver(files: string[], sources: Source[], read: ReadText): Resolver {
  const known = new Set(files),
    dirs = new Set<string>()
  for (const f of files)
    for (let d = parent(f); ; d = parent(d)) {
      if (dirs.has(d)) break
      dirs.add(d)
      if (!d) break
    }
  const named = (name: string) => files.filter((f) => P.basename(f) === name)
  const nearest = <T>(map: Map<string, T>, file: string): [string, T] | null => {
    for (let d = parent(file); ; d = parent(d)) {
      const v = map.get(d)
      if (v !== undefined) return [d, v]
      if (!d) return null
    }
  }

  // ---- JavaScript and TypeScript
  const asScript = (base: string): string | null => {
    if (!inside(base)) return null
    if (known.has(base) && !dirs.has(base)) return base
    const bare = base.replace(/\.(js|mjs|cjs|jsx)$/, "")
    for (const b of bare === base ? [base] : [bare, base])
      for (const e of SCRIPT_EXTENSIONS) if (known.has(`${b}.${e}`)) return `${b}.${e}`
    for (const e of SCRIPT_EXTENSIONS) if (known.has(join(base, `index.${e}`))) return join(base, `index.${e}`)
    return null
  }
  const configs = new Map<string, { base: string; paths: [string, string[]][] }>()
  const readConfig = (file: string, depth = 0): { base: string; paths: [string, string[]][] } | null => {
    const c = parseLoose(read(file))
    if (!c) return null
    const dir = parent(file),
      own = record(c.compilerOptions) ?? {}
    const extended = [c.extends ?? []]
      .flat()
      .filter((e: unknown): e is string => typeof e === "string" && e.startsWith("."))
      .map((e) => join(dir, e))
      .map((e) => (known.has(e) ? e : `${e}.json`))
      .find((e) => known.has(e))
    const up = extended && depth < 5 ? readConfig(extended, depth + 1) : null
    const paths = record(own.paths)
    const base = typeof own.baseUrl === "string" ? join(dir, own.baseUrl) : paths ? dir : (up?.base ?? dir)
    const given = Object.entries(paths ?? {}).map(([k, v]): [string, string[]] => [k, [v].flat().filter(isText)])
    return { base, paths: paths ? given : (up?.paths ?? []) }
  }
  for (const f of files)
    if (/^(ts|js)config(\.\w+)?\.json$/.test(P.basename(f))) {
      const d = parent(f)
      if (!configs.has(d) || P.basename(f) === "tsconfig.json") {
        const c = readConfig(f)
        if (c) configs.set(d, c)
      }
    }
  const packages = new Map<string, { dir: string; exports: any; main: string | null; imports: any }>()
  const packageDirs = new Map<string, { dir: string; exports: any; main: string | null; imports: any }>()
  for (const f of named("package.json")) {
    const m = parseLoose(read(f))
    if (!m) continue
    const e = {
      dir: parent(f),
      exports: m.exports,
      main: [m.source, m.module, m.main, m.types].flat().find(isText) ?? null,
      imports: m.imports,
    }
    packageDirs.set(e.dir, e)
    if (typeof m.name === "string") packages.set(m.name, e)
  }
  const conditions = (v: any): string[] =>
    typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(conditions) : []
  /** Built output is rarely committed, so `dist/x.js` is looked for where it came from. */
  const published = (dir: string, target: string): string | null => {
    const t = target.replace(/^\.\//, "")
    for (const c of [
      t,
      t.replace(/^(dist|build|lib|out|esm|cjs)\//, "src/"),
      t.replace(/^(dist|build|lib|out)\/(esm|cjs|types|es)\//, "src/"),
      t.replace(/^(dist|build|lib|out)\//, ""),
    ]) {
      const hit = asScript(join(dir, c.replace(/\.d\.ts$/, "")))
      if (hit) return hit
    }
    return null
  }
  const mapped = (dir: string, table: any, key: string): string | null => {
    if (typeof table === "string") return key === "." ? published(dir, table) : null
    if (!table || typeof table !== "object") return null
    const keys = Object.keys(table).some((k) => k.startsWith(".") || k.startsWith("#")) ? table : { ".": table }
    if (keys[key] !== undefined)
      for (const c of conditions(keys[key])) {
        const hit = published(dir, c)
        if (hit) return hit
      }
    for (const [k, v] of Object.entries(keys)) {
      const [lead, tail] = k.split("*")
      if (tail === undefined || !key.startsWith(lead) || !key.endsWith(tail)) continue
      const middle = key.slice(lead.length, key.length - tail.length)
      for (const c of conditions(v)) {
        const hit = published(dir, c.replaceAll("*", middle))
        if (hit) return hit
      }
    }
    return null
  }
  const script: Resolver = (file, raw) => {
    const spec = raw.replace(/[?#](?!\w+\/).*$/, (m) => (raw.startsWith("#") ? m : ""))
    if (spec.startsWith(".")) return asScript(join(parent(file), spec))
    if (spec.startsWith("#")) {
      const own = nearest(packageDirs, file)
      return own ? mapped(own[1].dir, own[1].imports, spec) : null
    }
    const config = nearest(configs, file)?.[1]
    if (config) {
      for (const [pattern, targets] of config.paths) {
        const [lead, tail] = pattern.split("*")
        if (
          tail === undefined
            ? spec !== pattern
            : !(spec.startsWith(lead) && spec.endsWith(tail) && spec.length >= lead.length + tail.length)
        )
          continue
        const middle = tail === undefined ? "" : spec.slice(lead.length, spec.length - tail.length)
        for (const target of targets ?? []) {
          const hit = asScript(join(config.base, target.replace("*", middle)))
          if (hit) return hit
        }
      }
    }
    const parts = spec.split("/"),
      name = spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0],
      own = packages.get(name)
    if (own) {
      const rest = parts.slice(spec.startsWith("@") ? 2 : 1).join("/"),
        key = rest ? `./${rest}` : "."
      return (
        mapped(own.dir, own.exports, key) ??
        (rest
          ? (asScript(join(own.dir, rest)) ?? asScript(join(own.dir, "src", rest)))
          : (own.main && published(own.dir, own.main)) ||
            asScript(join(own.dir, "src/index")) ||
            asScript(join(own.dir, "index"))) ??
        `${own.dir}/`
      )
    }
    if (config) {
      const hit = asScript(join(config.base, spec))
      if (hit) return hit
    }
    if (/^[@~]\//.test(spec)) {
      const root = nearest(packageDirs, file)?.[0] ?? ""
      return asScript(join(root, "src", spec.slice(2))) ?? asScript(join(root, spec.slice(2)))
    }
    return null
  }

  // ---- Python: a module is known by every dotted path it could be imported as.
  const pyModules = new Map<string, string>()
  const manifests = new Set(
    ["pyproject.toml", "setup.py", "setup.cfg", "requirements.txt"].flatMap((n) => named(n).map(parent)),
  )
  for (const f of files) {
    if (!/\.pyi?$/.test(f)) continue
    const parts = f.replace(/\.pyi?$/, "").split("/")
    if (parts.at(-1) === "__init__") parts.pop()
    let start = parts.length - 1
    while (start > 0 && known.has([...parts.slice(0, start), "__init__.py"].join("/"))) start--
    // By its bare name only where Python would look for it: at the top, in a source folder, or beside the manifest.
    // Elsewhere `import logging` means the standard library, whatever scripts/logging.py there is.
    const holder = parts.slice(0, start).join("/")
    const bare = start < parts.length - 1 || SOURCE_ROOTS.has(P.basename(holder)) || !holder || manifests.has(holder)
    for (let i = bare ? start : start - 1; i >= 0; i--) {
      const dotted = parts.slice(i).join(".")
      if (dotted && !pyModules.has(dotted)) pyModules.set(dotted, f)
    }
  }
  const python: Resolver = (file, spec) => {
    const [module, name] = spec.split(":")
    if (module.startsWith(".")) {
      const up = module.match(/^\.+/)![0].length,
        rest = module.slice(up).split(".").filter(Boolean)
      let dir = parent(file)
      for (let i = 1; i < up; i++) dir = parent(dir)
      const base = join(dir, ...rest)
      for (const c of name ? [join(base, `${name}.py`), join(base, name, "__init__.py")] : [])
        if (known.has(c)) return c
      for (const c of [`${base}.py`, `${base}.pyi`, join(base, "__init__.py")]) if (known.has(c)) return c
      return null
    }
    if (name && pyModules.has(`${module}.${name}`)) return pyModules.get(`${module}.${name}`)!
    const sibling = join(parent(file), ...module.split("."))
    // A script can import its neighbours by bare name; a module inside a package cannot, so there "io" is the standard library's.
    return (
      pyModules.get(module) ??
      (!known.has(join(parent(file), "__init__.py")) && known.has(`${sibling}.py`) ? `${sibling}.py` : null)
    )
  }

  // ---- Go
  const goModules = named("go.mod")
    .map((f) => ({ dir: parent(f), name: /^\s*module\s+"?([^\s"]+)/m.exec(read(f) ?? "")?.[1] ?? "" }))
    .filter((m) => m.name)
    .sort((a, b) => b.name.length - a.name.length)
  const go: Resolver = (_, spec) => {
    for (const m of goModules)
      if (spec === m.name || spec.startsWith(`${m.name}/`)) {
        const d = join(m.dir, spec.slice(m.name.length + 1))
        return dirs.has(d) ? `${d}/` : null
      }
    return null
  }

  // ---- Rust
  const crates = new Map<string, string>(),
    crateDirs = new Map<string, string>()
  for (const f of named("Cargo.toml")) {
    const text = read(f) ?? "",
      section = /^\s*\[package\]([\s\S]*?)(?=^\s*\[|$(?![\s\S]))/m.exec(text)?.[1],
      name = section && /^\s*name\s*=\s*"([^"]+)"/m.exec(section)?.[1]
    if (!name) continue
    const d = parent(f),
      lib = /^\s*\[lib\]([\s\S]*?)(?=^\s*\[|$(?![\s\S]))/m.exec(text)?.[1],
      given = lib && /^\s*path\s*=\s*"([^"]+)"/m.exec(lib)?.[1],
      as = (lib && /^\s*name\s*=\s*"([^"]+)"/m.exec(lib)?.[1]) || name
    const root = [given && join(d, given), join(d, "src/lib.rs"), join(d, "src/main.rs")].find((x) => x && known.has(x))
    crateDirs.set(d, root || `${d}/`)
    if (root) crates.set(as.replaceAll("-", "_"), root)
  }
  const rustIn = (base: string, segments: string[], fallback: string | null): string | null => {
    for (let n = segments.length; n > 0; n--) {
      const p = join(base, ...segments.slice(0, n))
      for (const c of [`${p}.rs`, join(p, "mod.rs")]) if (known.has(c)) return c
    }
    return fallback
  }
  /** Where a module's children live: beside lib.rs, main.rs and mod.rs, else in a folder named after the file. */
  const rustHome = (file: string) => (/(^|\/)(lib|main|mod)\.rs$/.test(file) ? parent(file) : file.replace(/\.rs$/, ""))
  const rust: Resolver = (file, spec) => {
    if (spec.startsWith("mod ")) return rustIn(rustHome(file), [spec.slice(4)], null)
    const parts = spec.split("::").filter((x) => x && x !== "*"),
      own = nearest(crateDirs, file)
    if (parts[0] === "crate") {
      if (!own) return null
      const root = own[1].endsWith("/") ? join(own[0], "src") : parent(own[1])
      return rustIn(root, parts.slice(1), own[1].endsWith("/") ? null : own[1])
    }
    if (parts[0] === "self") return rustIn(rustHome(file), parts.slice(1), null)
    if (parts[0] === "super") {
      let d = rustHome(file),
        i = 0
      while (parts[i] === "super") {
        d = parent(d)
        i++
      }
      return rustIn(
        d,
        parts.slice(i),
        [join(d, "mod.rs"), `${d}.rs`, join(d, "lib.rs")].find((x) => known.has(x)) ?? null,
      )
    }
    const other = crates.get(parts[0])
    return other ? rustIn(parent(other), parts.slice(1), other) : null
  }

  // ---- Languages that import by declared name
  const byPackage = new Map<string, string[]>()
  for (const s of sources)
    for (const d of s.declared) {
      const list = byPackage.get(d)
      if (list) list.push(s.file)
      else byPackage.set(d, [s.file])
    }
  // A namespace can hold thousands of files and be named in thousands more, so it is counted once.
  const homes = new Map<string[], string>()
  const home = (list: string[] | undefined): string | null => {
    if (!list?.length) return null
    if (list.length === 1) return list[0]
    const known = homes.get(list)
    if (known) return known
    const count = new Map<string, number>()
    for (const f of list) count.set(parent(f), (count.get(parent(f)) ?? 0) + 1)
    const found = `${[...count].sort((a, b) => b[1] - a[1])[0][0]}/`
    homes.set(list, found)
    return found
  }
  const jvm: Resolver = (_, spec) => {
    const parts = spec.replace(/\.[*_]$/, "").split(".")
    if (/\.[*_]$/.test(spec) && byPackage.has(parts.join("."))) return home(byPackage.get(parts.join(".")))
    for (let n = parts.length - 1; n > 0; n--) {
      const list = byPackage.get(parts.slice(0, n).join("."))
      if (list) return list.find((f) => P.basename(f).replace(/\.\w+$/, "") === parts[n]) ?? home(list)
    }
    return null
  }
  const csharp: Resolver = (_, spec) => home(byPackage.get(spec))
  const elixir: Resolver = (_, spec) => {
    const parts = spec.split(".")
    for (let n = parts.length; n > 0; n--) {
      const l = byPackage.get(parts.slice(0, n).join("."))
      if (l) return l[0]
    }
    return null
  }
  const psr4: [string, string][] = named("composer.json")
    .flatMap((f) => {
      const m = parseLoose(read(f))
      return Object.entries({ ...record(m?.autoload?.["psr-4"]), ...record(m?.["autoload-dev"]?.["psr-4"]) }).flatMap(
        ([ns, d]) => [d].flat().map((x) => [ns, join(parent(f), String(x))] as [string, string]),
      )
    })
    .sort((a, b) => b[0].length - a[0].length)
  const php: Resolver = (file, spec) => {
    if (spec.startsWith("./")) {
      const p = join(parent(file), spec)
      return known.has(p) ? p : known.has(spec.slice(2)) ? spec.slice(2) : null
    }
    const name = spec.replace(/^\\/, "")
    for (const [ns, d] of psr4)
      if (name.startsWith(ns)) {
        const p = join(d, `${name.slice(ns.length).replaceAll("\\", "/")}.php`)
        if (known.has(p)) return p
      }
    const i = name.lastIndexOf("\\"),
      list = byPackage.get(name.slice(0, i))
    return list?.find((f) => P.basename(f, ".php") === name.slice(i + 1)) ?? null
  }

  // ---- Swift modules, C headers, and plain paths
  const swiftTargets = new Map<string, string>()
  for (const f of named("Package.swift"))
    for (const kind of ["Sources", "Source", "src"]) {
      const d = join(parent(f), kind)
      if (dirs.has(d)) for (const x of dirs) if (parent(x) === d && x) swiftTargets.set(P.basename(x), `${x}/`)
    }
  const swift: Resolver = (file, spec) => {
    const t = swiftTargets.get(spec.split(".")[0])
    return t && !file.startsWith(t) ? t : null
  }
  const bySuffix = new Map<string, string[]>()
  for (const f of files)
    if (/\.(h|hh|hpp|hxx|inc|ipp|proto|rb|lua)$/.test(f)) {
      const parts = f.split("/")
      for (let i = parts.length - 1; i >= 0; i--) {
        const s = parts.slice(i).join("/")
        const l = bySuffix.get(s)
        if (l) l.push(f)
        else bySuffix.set(s, [f])
      }
    }
  /** With several matches the one sharing the longest path with the importer wins. */
  const closest = (file: string, list: string[] | undefined): string | null => {
    if (!list?.length) return null
    const near = (f: string) => {
      let i = 0
      while (i < f.length && f[i] === file[i]) i++
      return i
    }
    return list.reduce((a, b) => (near(b) > near(a) ? b : a))
  }
  const c: Resolver = (file, spec) => {
    const angled = spec.startsWith("<"),
      name = angled ? spec.slice(1) : spec,
      local = join(parent(file), name)
    if (!angled && known.has(local)) return local
    return angled && !name.includes("/") ? null : closest(file, bySuffix.get(name.replace(/^(\.\.?\/)+/, "")))
  }
  const ruby: Resolver = (file, spec) => {
    if (spec.startsWith(".")) {
      const p = join(parent(file), spec.endsWith(".rb") ? spec : `${spec}.rb`)
      return known.has(p) ? p : null
    }
    return spec.includes("/")
      ? closest(file, bySuffix.get(`${spec}.rb`))
      : closest(file, bySuffix.get(`lib/${spec}.rb`))
  }
  const lua: Resolver = (file, spec) => {
    const p = spec.replaceAll(".", "/")
    return closest(file, bySuffix.get(`${p}.lua`)) ?? closest(file, bySuffix.get(`${p}/init.lua`))
  }
  const dartPackages = new Map(
    named("pubspec.yaml").map((f) => [/^name:\s*["']?(\w+)/m.exec(read(f) ?? "")?.[1] ?? "", parent(f)]),
  )
  const dart: Resolver = (file, spec) => {
    const m = /^package:(\w+)\/(.+)$/.exec(spec),
      p = m
        ? dartPackages.has(m[1])
          ? join(dartPackages.get(m[1])!, "lib", m[2])
          : null
        : spec.includes(":")
          ? null
          : join(parent(file), spec)
    return p && known.has(p) ? p : null
  }
  const relative: Resolver = (file, spec) => {
    for (const p of [join(parent(file), spec), spec]) if (inside(p) && known.has(p)) return p
    return null
  }
  const proto: Resolver = (file, spec) => relative(file, spec) ?? closest(file, bySuffix.get(spec))
  const shell: Resolver = (file, spec) =>
    relative(file, spec.replace(/^\$\{?\w+\}?\//, "")) ?? relative("", spec.replace(/^\$\{?\w+\}?\//, ""))
  const terraform: Resolver = (file, spec) => {
    const d = join(parent(file), spec)
    return dirs.has(d) ? `${d}/` : null
  }

  const by: Record<string, Resolver> = {
    ts: script,
    tsx: script,
    mts: script,
    cts: script,
    js: script,
    jsx: script,
    mjs: script,
    cjs: script,
    vue: script,
    svelte: script,
    astro: script,
    py: python,
    pyi: python,
    go,
    rs: rust,
    java: jvm,
    kt: jvm,
    kts: jvm,
    scala: jvm,
    groovy: jvm,
    cs: csharp,
    swift,
    ex: elixir,
    exs: elixir,
    php,
    rb: ruby,
    lua,
    dart,
    proto,
    c,
    h: c,
    cc: c,
    cpp: c,
    cxx: c,
    hh: c,
    hpp: c,
    hxx: c,
    m: c,
    mm: c,
    zig: relative,
    sh: shell,
    bash: shell,
    zsh: shell,
    tf: terraform,
  }
  return (file, spec) => {
    const r = by[extension(file)]
    const hit = r ? r(file, spec) : null
    return hit === file ? null : hit
  }
}
