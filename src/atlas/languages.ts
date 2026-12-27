import path from "node:path"

/** What a file is for. Only `source` files shape the map; tests are tracked as coverage. */
export type Role = "source" | "test" | "docs" | "config" | "generated" | "asset"

const LANGUAGE_BY_EXTENSION: Record<string, string> = {
  ts: "TypeScript",
  tsx: "TypeScript",
  mts: "TypeScript",
  cts: "TypeScript",
  js: "JavaScript",
  jsx: "JavaScript",
  mjs: "JavaScript",
  cjs: "JavaScript",
  vue: "Vue",
  svelte: "Svelte",
  astro: "Astro",
  py: "Python",
  pyi: "Python",
  go: "Go",
  rs: "Rust",
  java: "Java",
  kt: "Kotlin",
  kts: "Kotlin",
  scala: "Scala",
  groovy: "Groovy",
  cs: "C#",
  fs: "F#",
  swift: "Swift",
  m: "Objective-C",
  mm: "Objective-C",
  c: "C",
  h: "C",
  cc: "C++",
  cpp: "C++",
  cxx: "C++",
  hh: "C++",
  hpp: "C++",
  hxx: "C++",
  rb: "Ruby",
  php: "PHP",
  dart: "Dart",
  ex: "Elixir",
  exs: "Elixir",
  lua: "Lua",
  zig: "Zig",
  sh: "Shell",
  bash: "Shell",
  zsh: "Shell",
  proto: "Protobuf",
  tf: "Terraform",
  sql: "SQL",
}
const DOCS = new Set(["md", "mdx", "rst", "adoc", "txt"])
const CONFIG = new Set([
  "json",
  "jsonc",
  "yaml",
  "yml",
  "toml",
  "ini",
  "cfg",
  "xml",
  "lock",
  "env",
  "properties",
  "plist",
])

const TEST_SEGMENT = /(^|\/)(tests?|__tests__|specs?|testdata|fixtures|__fixtures__|e2e|testing)(\/|$)/i
const TEST_NAME =
  /(^test_.*\.py$|_test\.(py|go|dart|exs?)$|\.(test|spec|e2e)\.[cm]?[jt]sx?$|(Test|Tests|Spec|IT)\.(java|kt|scala|cs|swift|php)$|_spec\.rb$|^conftest\.py$)/
const GENERATED =
  /(^|\/)(dist|build|out|vendor|third_party|node_modules|generated|__generated__|\.next|target)(\/|$)|(\.min\.(js|css)|\.pb\.go|_pb2(_grpc)?\.py|\.g\.dart|\.freezed\.dart|\.generated\.\w+|\.gen\.\w+|-lock\.json|\.snap)$/

export const extension = (file: string) => path.posix.extname(file).slice(1).toLowerCase()
export const languageOf = (file: string): string | null => LANGUAGE_BY_EXTENSION[extension(file)] ?? null

export function roleOf(file: string): Role {
  if (GENERATED.test(file)) return "generated"
  // Hidden folders hold tooling, or whole copies of other projects; neither is this project's own code.
  if (/(^|\/)\.[^/]+\//.test(file))
    return LANGUAGE_BY_EXTENSION[extension(file)] ? "config" : DOCS.has(extension(file)) ? "docs" : "config"
  const ext = extension(file)
  if (LANGUAGE_BY_EXTENSION[ext])
    return TEST_SEGMENT.test(path.posix.dirname(file) + "/") || TEST_NAME.test(path.posix.basename(file))
      ? "test"
      : "source"
  if (DOCS.has(ext)) return "docs"
  if (CONFIG.has(ext)) return "config"
  return "asset"
}
