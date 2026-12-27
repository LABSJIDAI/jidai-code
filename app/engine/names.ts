// The other name in the engine's texts, the ones people and models read. The TypeScript compiler says what is a text and what is code, so a
// name that is part of the program isn't taken for one. What stands as a value of its own (an id, a header, a folder) is left alone here: those
// that somebody meets are changed one by one in hooks/.
//
// The program's own words, `OpenCode` and the like, are renamed as well: they are written into the finished engine. No plugin sees them; it gets
// `effect` and `@opencode/plugin` from the engine, and brings a client of its own.
//
//   bun names.ts <packages of the release>
import { createRequire } from "node:module"
import path from "node:path"
import { Glob } from "bun"

const ts = createRequire(path.join(import.meta.dirname, "../../package.json"))(
  "typescript",
) as typeof import("typescript")
const root = process.argv[2]!
const PACKAGES = [
  "ai",
  "cli",
  "client",
  "codemode",
  "core",
  "plugin",
  "plugin-browser",
  "protocol",
  "schema",
  "server",
  "tui",
  "util",
]
// Prompts and the like, which are texts from end to end.
const PROMPTS = [
  "core/src/plugin/system-prompt/*.txt",
  "core/src/session/runner/prompt/*.txt",
  "core/src/plugin/command/*.txt",
  "core/src/plugin/goal/*.txt",
  "core/src/tool/plugin/*.md",
]

export function rename(text: string) {
  return (
    text
      .replace(/(?<![\w./@-])OpenCode(?![\w-]|\.[a-z])/g, "jidai-code")
      // A command in backticks, or the program's name before one of its commands.
      .replace(/`opencode(?=[ `])/g, "`jidai-engine")
      .replace(
        /(?<![\w./@-])opencode (?=(?:service|serve|pair|auth|mcp|run|models|api|session|plugin|machine|stats|acp)\b)/g,
        "jidai-engine ",
      )
      .replace(/(?<![\w./@-])opencode-pty(?![\w-])/g, "jidai-pty")
      .replace(/(?<![\w./-])opencode\.(jsonc?)\b/g, "jidai-code.$1")
      .replace(/~\/\.config\/opencode\//g, "the settings folder's ")
      .replace(/(?<![\w/-])\.opencode(?=[/ ])/g, ".jidai-code")
      .replace(/(?<!\$\{)\bOPENCODE_([A-Z_]+)/g, "JIDAI_CODE_$1")
      // The word by itself, inside a sentence.
      .replace(/(?<=[A-Za-z,.:(] )opencode(?=[ ,.)'’]|$)/g, "jidai-code")
      .replace(/^opencode(?= [a-z])/, "jidai-code")
  )
}

/** A value of its own rather than a text: no space in it. */
const value = (text: string) => !/\s/.test(text.trim())

let changed = 0
const left: string[] = []
for (const name of PACKAGES)
  for (const file of new Glob("**/*.{ts,tsx}").scanSync(path.join(root, name, "src"))) {
    if (/\.test\.|\.d\.ts$|(^|\/)generated\//.test(file)) continue
    const full = path.join(root, name, "src", file)
    const text = await Bun.file(full).text()
    if (!/open ?code/i.test(text)) continue
    const source = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    )
    const edits: [number, number, string][] = []
    const visit = (node: import("typescript").Node) => {
      const literal =
        ts.isStringLiteralLike(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node) ||
        ts.isJsxText(node)
      if (literal) {
        const raw = text.slice(node.getStart(source), node.end)
        const piece = !ts.isStringLiteralLike(node)
        if (/open ?code/i.test(raw) && (piece || !value(raw) || /^["'`]OpenCode["'`]$/.test(raw))) {
          const after = rename(raw)
          if (after !== raw) edits.push([node.getStart(source), node.end, after])
          if (/OpenCode|(?<![\w./@:$-])opencode(?![\w./:@-])/.test(after))
            left.push(`${name}/${file}: ${after.slice(0, 160).replace(/\s+/g, " ")}`)
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
    if (!edits.length) continue
    changed += edits.length
    let out = text
    for (const [from, to, after] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, from) + after + out.slice(to)
    await Bun.write(full, out)
  }
for (const pattern of PROMPTS)
  for (const file of new Glob(pattern).scanSync(root)) {
    const text = await Bun.file(path.join(root, file)).text()
    const after = rename(text).replace(/^You are opencode,/, "You are jidai-code,")
    if (after === text) continue
    changed++
    await Bun.write(path.join(root, file), after)
  }

// Identifiers, and the few values that repeat one. Every package that may use another's words, with what was generated for it.
let words = 0
for (const name of [...PACKAGES, "sdk", "simulation"])
  for (const file of new Glob("**/*.{ts,tsx}").scanSync(path.join(root, name))) {
    if (/(^|\/)(node_modules|test|dist)\//.test(file)) continue
    const full = path.join(root, name, file)
    const text = await Bun.file(full).text()
    if (!text.includes("OpenCode")) continue
    const kind = file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind)
    const at: number[] = []
    const visit = (node: import("typescript").Node) => {
      if (ts.isIdentifier(node) || (ts.isStringLiteral(node) && /^OpenCode(Tools)?\.\w+$/.test(node.text))) {
        const place = text.indexOf("OpenCode", node.getStart(source))
        if (place >= 0 && place < node.end) at.push(place)
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
    if (!at.length) continue
    words += at.length
    let out = text
    for (const place of at.sort((a, b) => b - a))
      out = out.slice(0, place) + "Jidai" + out.slice(place + "OpenCode".length)
    await Bun.write(full, out)
  }
if (words < 150) throw new Error(`app/engine/names.ts: ${words} of the program's own words, at least 150 expected`)

// Far fewer than there used to be means that the release says it another way now.
if (changed < 120) throw new Error(`app/engine/names.ts: ${changed} texts, at least 120 expected`)
console.log(`    names: ${changed} texts and ${words} words, ${left.length} texts left with the other name in them`)
if (process.env.JIDAI_LEFT) for (const line of left) console.log(`      ${line}`)
