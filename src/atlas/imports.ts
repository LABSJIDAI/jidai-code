// Finds what a file says it depends on, in the words of its own language. Nothing is executed and nothing is guessed:
// a specifier that cannot be resolved to a file of the project is dropped later.
import { extension } from "./languages.ts"

/** Long runs of blanks would be searched again and again, and say nothing: one blank or one line end stands for them. */
const squeeze = (s: string) => s.replace(/[^\S\n]{2,}/g, " ").replace(/\n\s+/g, "\n")
/** A comment leaves one space or line end. One that is never closed goes on to the end. */
const blank = (s: string) => (s.includes("\n") ? "\n" : " ")
const slashComments = (s: string) =>
  s.replace(/\/\*(?:[\s\S]*?\*\/|[\s\S]*$)|(^|[^:"'`\\])\/\/[^\n]*/g, (m, lead) =>
    lead === undefined ? blank(m) : lead + blank(m.slice(lead.length)),
  )
const hashComments = (s: string) => s.replace(/(^|\s)#[^\n]*/g, (m) => blank(m))

function all(text: string, pattern: RegExp, group = 1): string[] {
  const found: string[] = []
  for (const m of text.matchAll(pattern)) if (m[group]) found.push(m[group])
  return found
}

function script(text: string): string[] {
  const s = slashComments(text)
  return [
    // Here and below: as far as the longest list that anybody writes, so that a text made for it can't take minutes.
    ...all(s, /\b(?:import|export)\b[\w$*{}\s,]{1,8000}?\bfrom\s{0,99}["']([^"'\n]+)["']/g),
    ...all(s, /\bimport\s+["']([^"'\n]+)["']/g),
    ...all(s, /\b(?:require|import)\s*\(\s*["'`]([^"'`\n$]+)["'`]\s*[,)]/g),
    ...all(s, /\brequire\.resolve\s*\(\s*["']([^"'\n]+)["']/g),
  ]
}

function python(text: string): string[] {
  const s = hashComments(text.replace(/("""|''')(?:[\s\S]*?\1|[\s\S]*$)/g, blank)),
    found: string[] = []
  for (const m of s.matchAll(/^[ \t]*import[ \t]+([^\n;]+)/gm))
    for (const part of m[1].split(",")) {
      const name = part
        .trim()
        .split(/\s+as\s+/)[0]
        .trim()
      if (/^[\w.]+$/.test(name)) found.push(name)
    }
  for (const m of s.matchAll(/^[ \t]*from[ \t]+([\w.]*)[ \t]+import[ \t]*(\([^)]{0,8000}\)|[^\n;]+)/gm)) {
    if (!m[1]) continue
    // "from a import b" may name the module a/b or something inside a; the resolver tries both.
    const names = m[2]
      .replace(/[()\\]/g, " ")
      .split(",")
      .map((n) =>
        n
          .trim()
          .split(/\s+as\s+/)[0]
          .trim(),
      )
      .filter((n) => /^\w+$/.test(n))
    if (names.length === 0) found.push(m[1])
    else for (const n of names) found.push(`${m[1]}:${n}`)
  }
  return found
}

function go(text: string): string[] {
  const s = slashComments(text),
    found = all(s, /^[ \t]*import\s+(?:[\w.]+\s+)?"([^"]+)"/gm)
  for (const m of s.matchAll(/^[ \t]*import\s*\(([^)]{0,20000})\)/gm)) found.push(...all(m[1], /"([^"]+)"/g))
  return found
}

/** Expands `a::{b, c::{d, e}}` into full paths. Nobody nests them deeper than a few levels. */
function rustPaths(tree: string, prefix = "", depth = 0): string[] {
  if (depth > 20) return []
  const text = tree.trim(),
    open = text.indexOf("{")
  if (open < 0) return [prefix + text.split(/\s+as\s+/)[0].trim()]
  const lead = prefix + text.slice(0, open),
    inner = text.slice(open + 1, text.lastIndexOf("}")),
    parts: string[] = []
  let deep = 0,
    start = 0
  for (let i = 0; i <= inner.length; i++) {
    const c = inner[i]
    if (c === "{") deep++
    else if (c === "}") deep--
    else if ((c === "," && deep === 0) || i === inner.length) {
      const part = inner.slice(start, i).trim()
      if (part) parts.push(part)
      start = i + 1
    }
  }
  return parts.flatMap((p) => rustPaths(p, lead, depth + 1))
}

function rust(text: string): string[] {
  const s = slashComments(text),
    found = all(s, /^[ \t]*(?:pub(?:\([^)\n]{0,200}\))?\s+)?mod\s+(\w+)\s*;/gm).map((n) => `mod ${n}`)
  for (const m of s.matchAll(/^[ \t]*(?:pub(?:\([^)\n]{0,200}\))?\s+)?use\s+([^;]{1,8000});/gm))
    found.push(...rustPaths(m[1].replace(/\s+/g, " ")).map((p) => p.replace(/\s/g, "")))
  // Calls written with their full path need no `use`.
  for (const m of s.matchAll(/\b((?:crate|super)(?:::\w+)+)/g)) found.push(m[1])
  for (const m of s.matchAll(/(?<![:\w])(?!(?:crate|super|self|std|core|alloc)::)([a-z][a-z0-9_]*)::[A-Za-z_]/g))
    found.push(`${m[1]}::`)
  return found
}

const jvm = (text: string) => {
  const s = slashComments(text)
  return all(s, /^[ \t]*import\s+(?:static\s+)?([\w.]+(?:\.[*_])?)/gm)
}
const csharp = (text: string) =>
  all(slashComments(text), /^[ \t]*(?:global\s+)?using\s+(?:static\s+)?(?:\w+\s*=\s*)?([\w.]+)\s*;/gm)
const swift = (text: string) =>
  all(
    slashComments(text),
    /^[ \t]*(?:@\w+\s+){0,9}import\s+(?:(?:struct|class|enum|protocol|func|var|typealias)\s+)?([\w.]+)/gm,
  )
const c = (text: string) => [
  ...all(slashComments(text), /^[ \t]*#\s*(?:include|import)\s*"([^"\n]+)"/gm),
  ...all(text, /^[ \t]*#\s*(?:include|import)\s*<([^>\n]+)>/gm).map((x) => `<${x}`),
]
const ruby = (text: string) => {
  const s = hashComments(text)
  return [
    ...all(s, /^[ \t]*require_relative\s*\(?\s*["']([^"']+)["']/gm).map((x) => (x.startsWith(".") ? x : `./${x}`)),
    ...all(s, /^[ \t]*require\s*\(?\s*["']([^"']+)["']/gm),
  ]
}
const php = (text: string) => {
  const s = slashComments(text),
    found = all(s, /\b(?:require|include)(?:_once)?\s*\(?\s*(?:__DIR__\s*\.\s*)?["']([^"']+)["']/g).map(
      (x) => `./${x.replace(/^\//, "")}`,
    )
  for (const m of s.matchAll(
    /^[ \t]*use\s+(?:function\s+|const\s+)?([\w\\]+?)(?:\\\{([^}]{1,8000})\})?(?:\s+as\s+\w+)?\s*[;,]/gm,
  ))
    found.push(...(m[2] ? m[2].split(",").map((n) => `${m[1]}\\${n.trim().split(/\s+as\s+/)[0]}`) : [m[1]]))
  return found
}
const dart = (text: string) => all(slashComments(text), /^[ \t]*(?:import|export|part)\s+["']([^"']+)["']/gm)
const elixir = (text: string) => {
  const s = hashComments(text),
    found: string[] = []
  for (const m of s.matchAll(
    /^[ \t]*(?:alias|import|use|require)\s+([A-Z]\w*(?:\.[A-Z]\w*)*)(?:\.\{([^}]{1,8000})\})?/gm,
  ))
    found.push(...(m[2] ? m[2].split(",").map((n) => `${m[1]}.${n.trim()}`) : [m[1]]))
  return found
}
const lua = (text: string) => all(text, /\brequire\s*\(?\s*["']([^"']+)["']/g)
const zig = (text: string) => all(slashComments(text), /@import\(\s*"([^"]+\.zig)"\s*\)/g)
const shell = (text: string) =>
  all(
    hashComments(text),
    /(?:^|[;&|]\s*|\s)(?:source|\.)\s+["']?((?:\$\{?\w+\}?\/|\.{0,2}\/)?[\w./-]+\.(?:sh|bash|zsh))["']?/gm,
  )
const proto = (text: string) => all(slashComments(text), /^[ \t]*import\s+(?:public\s+|weak\s+)?"([^"]+)"/gm)
const terraform = (text: string) => all(text, /\bsource\s*=\s*"(\.{1,2}\/[^"]+)"/g)

const EXTRACT: Record<string, (text: string) => string[]> = {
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
  rb: ruby,
  php,
  dart,
  ex: elixir,
  exs: elixir,
  lua,
  zig,
  sh: shell,
  bash: shell,
  zsh: shell,
  proto,
  tf: terraform,
}

/** Names a file declares that others import by name rather than by path. */
export function declared(file: string, written: string): string[] {
  const text = squeeze(written)
  switch (extension(file)) {
    case "java":
    case "kt":
    case "kts":
    case "scala":
    case "groovy":
      return all(text, /^[ \t]*package\s+([\w.]+)/gm).slice(0, 1)
    case "cs":
      return [...new Set(all(slashComments(text), /^[ \t]*namespace\s+([\w.]+)/gm))]
    case "ex":
    case "exs":
      return all(text, /\bdefmodule\s+([\w.]+)/g)
    case "php":
      return all(text, /^[ \t]*namespace\s+([\w\\]+)/gm).slice(0, 1)
    default:
      return []
  }
}

/** Languages whose comments begin with something else than slashes. */
const HASH = new Set(["py", "pyi", "rb", "sh", "bash", "zsh", "ex", "exs", "tf"])
const DASH = new Set(["lua", "sql"])
const speech = (file: string, text: string): string => {
  const ext = extension(file)
  if (ext === "py" || ext === "pyi") return hashComments(text.replace(/("""|''')(?:[\s\S]*?\1|[\s\S]*$)/g, blank))
  if (HASH.has(ext)) return hashComments(text)
  if (DASH.has(ext)) return text.replace(/--[^\n]*/g, blank)
  return slashComments(ext === "php" ? hashComments(text) : text)
}
const MOST_NAMED = 300
const LONGEST_NAME = 160
/** Letters, digits and what else stands in a path: @ + - . / \ _ */
const inPath = (c: number) =>
  (c >= 97 && c <= 122) || (c >= 64 && c <= 90) || (c >= 45 && c <= 57) || c === 95 || c === 43 || c === 92

/**
 * The files that it names in a string, as code does that reads them: `"config/hours.json"`. No import says so. What
 * stands in a comment is talk, and what stands in an address is somewhere else. Which file of the project is meant is
 * only known once all of them are.
 */
export function namesIn(file: string, text: string): string[] {
  const found = new Set<string>()
  const said = speech(file, text)
  // From the ending back: endings are few, and words are many.
  for (const m of said.matchAll(/\.[a-z][a-z0-9]{0,9}(?=["'`?#])/gi)) {
    let from = m.index
    const first = Math.max(0, from - LONGEST_NAME)
    while (from > first && inPath(said.charCodeAt(from - 1))) from--
    const name = said.slice(from, m.index + m[0].length).replaceAll("\\", "/")
    if (name.startsWith("//") || /[/.]$/.test(name.slice(0, -m[0].length))) continue
    found.add(name)
    if (found.size === MOST_NAMED) break
  }
  return [...found]
}

export function importsOf(file: string, text: string): string[] {
  const extract = EXTRACT[extension(file)]
  return extract ? [...new Set(extract(squeeze(text)))] : []
}
