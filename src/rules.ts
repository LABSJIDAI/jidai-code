// Decisions that check themselves. A note can carry a line such as
//
//   src/ui must not use src/store except src/ui/legacyReport.js
//
// which is tested against the project's real imports: when it is written, at every edit, and before work is called
// done. The language is small on purpose. A person has to be able to read a rule and know what it means, and a rule
// that arrives with somebody else's repository must not be able to do anything but be true or false.
import type { FileFacts, Scan } from "./atlas/scan.ts"

export type Rule = {
  text: string
  kind: "use" | "only" | "contain"
  /** Who the rule is about. For "only": who may. */
  scope: string[]
  /** Paths of the project, or packages from outside when `packages` is set. For "contain": the words. */
  target: string[]
  packages: boolean
  except: string[]
}
export type Breach = { rule: string; file: string; what: string }

export const GRAMMAR = `One rule to a line, in one of these forms:
  <paths> must not use <paths>
  <paths> must not use package <names>
  only <paths> may use <paths>
  only <paths> may use package <names>
  <paths> must not contain "<words>"
Any of them can end with: except <paths>
Paths are folders or files of the project, separated by commas, with * and ** as wildcards. "all" stands for the whole project.`

const place = (p: string) =>
  p
    .replaceAll("\\", "/")
    .replace(/^\.?\//, "")
    .replace(/\/+$/, "")

/** Reads a rule, or says what is wrong with it. */
export function readRule(text: string): Rule | string {
  const line = text.trim().replace(/\s+/g, " ").replace(/\.$/, "")
  if (line.length > 400) return `"${line.slice(0, 60)}..." is too long for one rule.`
  const wrong = `"${line}" is not a rule that can be checked.`
  const tokens = line.match(/"[^"]*"|,|[^\s,"]+/g) ?? []
  let at = 0
  const word = (...words: string[]) => {
    if (!words.every((w, k) => tokens[at + k]?.toLowerCase() === w)) return false
    at += words.length
    return true
  }
  const list = (): string[] => {
    const found: string[] = []
    do {
      const t = tokens[at]
      if (t === undefined || t === ",") return []
      found.push(t.startsWith('"') ? t.slice(1, -1) : t)
      at++
    } while (tokens[at] === "," && ++at)
    return found.filter(Boolean)
  }
  const only = word("only")
  const scope = list().map(place)
  const kind = only
    ? word("may", "use") && "only"
    : (word("must", "not", "use") && "use") || (word("must", "not", "contain") && "contain")
  if (!kind || !scope.length) return wrong
  const packages = kind !== "contain" && (word("package") || word("packages"))
  const target = list()
  const except = word("except") ? list().map(place) : []
  if (!target.length || at !== tokens.length || (/ except /i.test(line) && !except.length && kind !== "contain"))
    return wrong
  return {
    text: line,
    kind,
    scope,
    target: kind === "contain" || packages ? target : target.map(place),
    packages,
    except,
  }
}

/** `*` within one name, by walking and never by backtracking over everything. */
function nameMatches(pattern: string, name: string): boolean {
  let p = 0
  let n = 0
  let star = -1
  let from = 0
  while (n < name.length) {
    if (pattern[p] === "*") {
      star = p++
      from = n
    } else if (pattern[p] === name[n]) {
      p++
      n++
    } else if (star >= 0) {
      p = star + 1
      n = ++from
    } else return false
  }
  while (pattern[p] === "*") p++
  return p === pattern.length
}
/** Whether a path matches, or lies in a folder that does. `**` crosses folders. */
function pathMatches(glob: string[], names: string[]): boolean {
  // reach[k]: the first k parts of the pattern can end where we stand.
  let reach = glob.map(() => false)
  let start = true
  const settle = () => {
    for (let k = 0; k < glob.length; k++) if (glob[k] === "**" && (k === 0 ? start : reach[k - 1])) reach[k] = true
  }
  settle()
  for (const name of names) {
    const next = glob.map((g, k) => (g === "**" ? reach[k] : (k === 0 ? start : reach[k - 1]) && nameMatches(g, name)))
    start = false
    reach = next
    settle()
    if (reach.at(-1)) return true
  }
  return false
}
/** Whether a path is one of these, or lies in one of them. */
export function matcher(globs: string[]): (path: string) => boolean {
  const tests = globs.map((glob) => {
    if (glob === "" || glob === "." || glob === "**" || glob.toLowerCase() === "all") return () => true
    if (!glob.includes("*")) return (p: string) => p === glob || p.startsWith(`${glob}/`)
    const parts = glob.split("/")
    return (p: string) => pathMatches(parts, p.split("/"))
  })
  return (p) => tests.some((t) => t(p))
}
/** `sqlite3` is also `sqlite3/verbose`, and `sqlalchemy` is also `sqlalchemy.orm`. */
const packageMatcher = (names: string[]) => {
  const tests = names.map((name) => {
    if (name.includes("*")) return matcher([name])
    return (p: string) =>
      p === name || p === `node:${name}` || (p.startsWith(name) && /^[/.:]/.test(p.slice(name.length)))
  })
  return (p: string) => tests.some((t) => t(p))
}

/** What a rule asks of every file, made ready once: with many rules and files that is most of the work. */
type Ready = Record<"scope" | "except" | "target", (path: string) => boolean>
const made = new WeakMap<Rule, Ready>()
function ready(rule: Rule): Ready {
  const known = made.get(rule)
  if (known) return known
  const target =
    rule.kind === "contain" ? () => false : rule.packages ? packageMatcher(rule.target) : matcher(rule.target)
  const now = { scope: matcher(rule.scope), except: matcher(rule.except), target }
  made.set(rule, now)
  return now
}

/** How one file stands to a rule. `text` is only asked for by rules about words. */
export function inspect(
  rule: Rule,
  file: Pick<FileFacts, "path" | "role" | "uses" | "outside">,
  text: () => string,
): Breach[] {
  if (file.role !== "source") return []
  const { scope, except, target } = ready(rule)
  if (scope(file.path) === (rule.kind === "only") || except(file.path)) return []
  if (rule.kind === "contain") {
    const body = text()
    return rule.target.flatMap((words) => {
      const at = body.indexOf(words)
      return at < 0
        ? []
        : [
            {
              rule: rule.text,
              file: file.path,
              what: `contains "${words}" (line ${body.slice(0, at).split("\n").length})`,
            },
          ]
    })
  }
  if (rule.packages) {
    return [...new Set(file.outside.filter(target))].map((p) => ({
      rule: rule.text,
      file: file.path,
      what: `uses package ${p}`,
    }))
  }
  // "Only the service may use the store" says nothing about the store's own files using each other.
  if (rule.kind === "only" && target(file.path)) return []
  return file.uses
    .map((u) => u.replace(/\/$/, ""))
    .filter(target)
    .map((u) => ({ rule: rule.text, file: file.path, what: `uses ${u}` }))
}

/** What was found, by the rule and then by the version of the file. */
export type Memory = Map<string, Map<string, Breach[]>>
/**
 * Every place in the project where a rule is broken. Words are looked for in the files themselves; `memory` keeps what
 * was found in each version of a file, so that a large project is read once and not at every question.
 */
export function breaches(
  rule: Rule,
  scan: Pick<Scan, "files">,
  text: (file: string) => string,
  memory: Memory = new Map(),
): Breach[] {
  if (rule.kind !== "contain") return [...scan.files.values()].flatMap((f) => inspect(rule, f, () => ""))
  const { scope } = ready(rule)
  const seen = memory.get(rule.text) ?? new Map<string, Breach[]>()
  memory.set(rule.text, seen)
  return [...scan.files.values()].flatMap((f) => {
    if (!scope(f.path)) return []
    const version = `${f.key} ${f.path}`
    const known = seen.get(version)
    if (known) return known
    const found = inspect(rule, f, () => text(f.path))
    seen.set(version, found)
    return found
  })
}

/** How a breach is written down, so that one that was there already can be told from a new one. */
export const mark = (b: Breach) => `${b.file} ${b.what.replace(/ \(line \d+\)$/, "")}`
