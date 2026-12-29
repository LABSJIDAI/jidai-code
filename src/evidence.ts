// Keeps two facts apart that are easy to mix up: what was changed, and what has been seen to work since. It says what
// was seen and no more: a build that passes shows that it builds, and tests that pass show that the tests pass.
import { decides, steps } from "./shell.ts"
import type { Drop, Left } from "./tools/tool.ts"

export type CheckKind = "test" | "build" | "types" | "lint" | "trial" | "run"
export type Check = {
  command: string
  kind: CheckKind
  ok: boolean
  at: number
  seq: number
  /** The files it says something about, when that isn't all of them. */ files?: string[]
}
/** A rule of the project that a change breaks: where, how, and the note behind it. */
export type Offence = { rule: string; file: string; what: string; id: string; title: string; why: string }
export type Ledger = {
  seq: number
  edits: Record<string, number>
  checks: Check[]
  /** The project as it was before the first change made here (versions.ts). */
  base?: string | null
  /** Something was pointed out since the person last spoke. It happens once; after that it is between them and Jidai. */
  spoken?: boolean
  /** The last edit there was when something was pointed out, so that the same work isn't spoken about twice. */
  said?: number
  /** The last edit after which the promises were tried again. */
  triedAt?: number
  /** Files that a second look was suggested for. Once for each is enough. */
  asked?: string[]
  /** Promises that were given up, replaced, or got another program, and how they stood until then. */
  dropped?: { id: string; title: string; how: Drop; left: Left }[]
  /** Promises that did not hold before anything was done here. The person was told, and it is their call. */
  before?: string[]
  /** Promises that did not hold when the work stopped last. */ bad?: string[]
  /** Promises that broke here though nothing visible connects them with what was changed. */ beside?: string[]
  /** Promises that a change made here can matter to, and that there was no time to try. */ missed?: string[]
  /** Text files that were changed here and that code reads, by the last edit: no test is asked for them. */
  texts?: Record<string, number>
  /** What the person was told last when the work stopped. */
  told?: string
  /** Rules broken by the files changed here, as they are now. */
  broken?: Offence[]
}
export type Standing = {
  /** The weakest thing that is true of every changed file, or what is wrong. */
  state: "clean" | "untried" | "builds" | "tried" | "tested" | "failing" | "breaking"
  files: string[]
  /** Changed files that nothing has run on since. */ open: string[]
  /** Changed files that have only been seen to build, or to run without an error. */ built: string[]
  /** Changed files that were there when tests passed, though no test leads to them. */ beyond: string[]
  /** The strongest check that passed last. */
  last: Check | null
  failing: Check | null
  broken: Offence[]
}

export const emptyLedger = (): Ledger => ({ seq: 0, edits: {}, checks: [] })

/** Programs that run something else, with their own options. */
const WRAPPER =
  /^(?:(?:env|cross-env|sudo|command|time|nice|xvfb-run|npx|bunx|pnpx|uvx|exec)(?:\s+-{1,2}[\w-]+(?:=\S+)?)*|timeout(?:\s+-\S+)*\s+\S+|(?:uv|poetry|pipenv|pdm|hatch|rye)\s+run(?:\s+--\S+)*|bundle\s+exec|python[\d.]*\s+-m|(?:npm|pnpm|yarn|bun)\s+(?:exec|x|dlx)(?:\s+--)?|(?:docker(?:-|\s+)compose|docker|podman|kubectl)\s+(?:run|exec)(?:\s+-{1,2}\S+)*\s+\S+)\s+/
/** A script of the project, run by name: `npm run test:unit`, `pnpm --filter web test`, `make check`. */
const SCRIPT =
  /^(?:npm|pnpm|yarn|bun|make|gmake|just|rake|task|composer|deno\s+task|turbo|nx|lerna|poe|invoke|tox\s+-e)(?:\s+-{1,2}[\w-]+(?:[= ](?!run\b|test\b)[\w@/.*-]+)?)*(?:\s+workspace\s+\S+)?(?:\s+(?:run|run-script))?(?:\s+-{1,2}[\w-]+)*\s+([\w:./-]+)/
const NAMED: [CheckKind, RegExp][] = [
  ["test", /^(?:t|tests?|unit|e2e|spec|verify|check|ci|(?:tests?|unit|e2e|spec|check)[:_-][\w:.-]+|[\w-]+:test)$/],
  ["types", /^(?:type-?check|types?|check-types|tsc)(?:[:_-][\w:.-]+)?$/],
  ["build", /^(?:build|compile|all)(?:[:_-][\w:.-]+)?$/],
  ["lint", /^(?:lint|format-check|clippy)(?:[:_-][\w:.-]+)?$/],
]
const PROGRAMS: [CheckKind, RegExp][] = [
  [
    "test",
    /^(?:pytest|py\.test|unittest|nose2|tox|jest|vitest|mocha|ava|tap|playwright\s+test|cypress\s+run|rspec|minitest|phpunit|pest|bats|ctest|behave|robot)(?=\s|$)/,
  ],
  [
    "test",
    /^(?:go\s+test|cargo\s+(?:\+\S+\s+)?(?:t|test|nextest\s+run)|swift\s+test|dotnet\s+(?:test|vstest)|mix\s+test|flutter\s+test|dart\s+(?:run\s+)?test|deno\s+test|bun\s+test|zig\s+(?:test|build\s+test)|bazel(?:isk)?\s+test|sbt\s+(?:\S+\/)?test(?:Only)?|xcodebuild\s+(?:\S+\s+)*test|php\s+artisan\s+test|python[\d.]*\s+\S*manage\.py\s+test|rails\s+test)(?=\s|$)/,
  ],
  ["test", /^(?:\.\/)?gradlew?\s+(?:\S+\s+)*(?:\S*:)?(?:check|\w*[tT]est\w*)(?=\s|$)/],
  ["test", /^(?:\.\/)?mvnw?\s+(?:\S+\s+)*(?:test|verify|integration-test|install)(?=\s|$)/],
  ["test", /^node\s+(?:-\S+\s+)*--test(?=\s|$|=|-)/],
  // A test file run directly.
  [
    "test",
    /^(?:node|deno\s+run|tsx|ts-node|bun(?:\s+run)?|python[\d.]*|ruby|php|bash|sh|zsh|perl)\s+(?:-\S+\s+)*(?:\S*\/)?(?:tests?\/\S+|(?:run[_-]?)?tests?\.\w+|test[_-]\w[\w-]*\.py|[\w.-]+[._-](?:test|spec)\.\w+)(?=\s|$)/,
  ],
  ["test", /^\.{0,2}\/(?:\S*\/)?(?:run[_-]?)?tests?(?:\.\w+)?(?=\s|$)/],
  ["types", /^(?:tsc|vue-tsc|tsgo|svelte-check|mypy|pyright|basedpyright|pyre|flow\s+check|srb\s+tc)(?=\s|$)/],
  [
    "build",
    /^(?:go\s+(?:build|vet)|cargo\s+(?:\+\S+\s+)?(?:build|check|b|c)|swift\s+build|dotnet\s+(?:build|publish)|mix\s+compile|cmake\s+--build|zig\s+build|xcodebuild|bazel(?:isk)?\s+build|(?:vite|next|nuxt|astro|remix)\s+build|webpack|rollup|esbuild|ninja)(?=\s|$)/,
  ],
  ["build", /^g?make(?:\s+-\S+(?:\s+\d+)?)*$/],
  ["build", /^(?:\.\/)?gradlew?\s+(?:\S+\s+)*(?:\S*:)?(?:build|assemble\w*|compile\w*)(?=\s|$)/],
  ["build", /^(?:\.\/)?mvnw?\s+(?:\S+\s+)*(?:compile|package)(?=\s|$)/],
  [
    "lint",
    /^(?:eslint|oxlint|biome\s+(?:check|lint|ci)|ruff|flake8|pylint|golangci-lint|cargo\s+clippy|rubocop|swiftlint|ktlint|phpstan|psalm|shellcheck|stylelint)(?=\s|$)/,
  ],
]
/** The software itself, or a script of the project, or a question to a server on this computer. */
const RUNS =
  /^(?:(?:node|deno\s+run|tsx|ts-node|bun(?:\s+run)?|python[\d.]*|ruby|php|perl|bash|sh|zsh)\s+(?:-\S+\s+)*\S|(?:go|cargo|swift|dotnet)\s+run\b|java\s+\S|\.{0,2}\/[\w@./-]+|(?:curl|http|wget)\s.*(?:localhost|127\.0\.0\.1|\[::1\]))/
/** Asks a tool about itself, or for its plan, and runs nothing. */
const IDLE =
  /(?:^|\s)(?:--(?:help|version|list(?:-tests?|Tests)?|collect-only|dry-?run|just-print|init|show-?config|no-run|setup-plan)|-h|-V)(?=\s|=|$)|^(?:g?make|just)\s+(?:\S+\s+)*-n(?=\s|$)|^cargo\s+(?:add|install|search|new)\b/i

function kindOf(words: string): CheckKind | null {
  if (IDLE.test(words)) return null
  const script = SCRIPT.exec(words)
  const named = script && NAMED.find(([, re]) => re.test(script[1]))
  // `yarn jest` and `pnpm vitest run` start a program by its name.
  const program = (w: string) => PROGRAMS.find(([, re]) => re.test(w))
  const known = named || program(words) || (script && program(words.slice(script[0].length - script[1].length)))
  return (
    known?.[0] ?? (RUNS.test(words) || (script && /^(?:start|dev|serve|smoke|demo)\b/.test(script[1])) ? "run" : null)
  )
}
const strip = (words: string) => {
  let w = words.replace(/^[({!\s]+/, "").replace(/[)}\s]+$/, "")
  for (let last = ""; last !== w;) {
    last = w
    w = w.replace(/^\w+=\S*\s+/, "").replace(WRAPPER, "")
  }
  return w
}

export type Verdict = {
  kind: CheckKind
  command: string
  /** The exit code of the whole command is not that of the check, so it says nothing by itself. */
  masked: boolean
}
/**
 * What a shell command can prove about the code, or null. `inside` tells whether a folder the command moves to is part
 * of the project: a test that passes somewhere else says nothing about this one.
 */
export function classify(command: string, inside: (dir: string) => boolean = () => true): Verdict | null {
  const all = steps(command)
  const found: Verdict[] = []
  let away = false
  all.forEach((step, i) => {
    const words = strip(step.words)
    const cd = /^(?:cd|pushd)\s+(\S+)/.exec(words)
    if (cd) {
      // A quoted folder is only visible in what was written.
      const dir = cd[1] === '""' ? (/(?:cd|pushd)\s+["']([^"']+)["']/.exec(step.shown)?.[1] ?? ".") : cd[1]
      away = !inside(dir)
      return
    }
    const kind = away ? null : kindOf(words)
    if (!kind) return
    const shown = step.shown.replace(/^[({\s]+/, "").replace(/^(?:\w+=(?:"[^"]*"|'[^']*'|\S*)\s+)+/, "")
    found.push({ kind, command: shown.replace(/\s*\d?>(?:&\d|>?\s*\S+)/g, "").trim(), masked: !decides(all, i) })
  })
  for (const kind of ["test", "build", "types", "lint", "run"] as const) {
    const hit = found.find((f) => f.kind === kind)
    if (hit) return hit
  }
  return null
}
const FAILED =
  /\b(?:[1-9]\d* (?:failed|failing|failures?|errors?)\b|fail(?:ed|ures?)?:?\s*[1-9]\d*|FAILED|FAIL\b|error(?:\[\w+\])?: |✖|✗ |npm ERR!|Traceback \(most recent)/
const PASSED =
  /\b(?:[1-9]\d* (?:passed|passing|tests? passed)|pass(?:ed)?:?\s*[1-9]\d*|test result: ok|OK \(|BUILD SUCCESS(?:FUL)?|All (?:tests|checks) passed|0 (?:failed|errors?|failures)|Success: no issues)|^ok\s+\S+/m
/** The check itself is missing here, which says nothing about the code. */
const ABSENT =
  /command not found|No module named ['"]?(?:pytest|unittest|tox|nose|mypy|ruff|pylint|flake8)\b|not recognized as an internal|(?:Cannot find (?:module|package)|Could not resolve|ERR_MODULE_NOT_FOUND)[^\n]*(?:jest|vitest|mocha|typescript|eslint)|Missing script|no such command|executable file not found|(?:python3?|node|npm|cargo|go|java|dotnet|swift): (?:not found|No such file)/i
/** It ran, and there was nothing to run. */
const EMPTY =
  /\bno tests? (?:found|ran|to run|files? found|were (?:found|run))|\bcollected 0 items\b|^ℹ tests 0$|^# tests 0$|\bRan 0 tests\b|\b0 (?:passing|tests? (?:passed|run|total))\b(?![^\n]*[1-9]\d* fail)|\[no test files\]\s*$/im
/** Whether a finished check passed; null when that cannot be told. */
export function outcome(
  check: Pick<Verdict, "masked"> & { kind?: CheckKind },
  exit: number | null,
  output: string,
): boolean | null {
  if (exit === null || ABSENT.test(output)) return null
  if (check.kind === "test" && exit === 0 && EMPTY.test(output) && !PASSED.test(output)) return null
  if (!check.masked) return exit === 126 || exit === 127 ? null : exit === 0
  // `npm test | tail` succeeds when tail does. Such a result says nothing unless the output was read as well.
  return FAILED.test(output) ? false : PASSED.test(output) ? true : null
}

const IGNORED =
  /(^|\/)(\.jidai|\.git|node_modules)(\/|$)|\.(?:md|mdx|txt|rst|adoc|png|jpe?g|gif|svg|ico|lock)$|(^|\/)(?:LICENSE|CHANGELOG)[^/]*$/i
/** Whether an edit to it calls for evidence. */
export const matters = (file: string) => !IGNORED.test(file)
export function edited(l: Ledger, files: string[]): boolean {
  const code = files.filter(matters)
  if (!code.length) return false
  l.seq++
  for (const f of code) l.edits[f] = l.seq
  return true
}
/** `seen` is the last edit the check can have seen: the one before it started, when others arrived while it ran. */
export function checked(l: Ledger, command: string, kind: CheckKind, ok: boolean, seen = l.seq, files?: string[]) {
  const check: Check = { command: command.trim().split("\n")[0].slice(0, 160), kind, ok, at: Date.now(), seq: seen }
  l.checks.push(files ? { ...check, files } : check)
  if (l.checks.length > 60) l.checks.splice(0, l.checks.length - 60)
}

/**
 * Where the work stands. A failing check stands until the same kind of check passes: a clean type check does not make up
 * for a failing test. `reached` says whether any test leads to a file.
 */
export function standing(l: Ledger, reached: (file: string) => boolean = () => true): Standing {
  const files = Object.keys(l.edits).sort()
  /** The latest of these checks that passed with the file as it is now. */
  const by = (f: string, kinds: CheckKind[]) =>
    l.checks.findLast((c) => c.ok && kinds.includes(c.kind) && c.seq >= l.edits[f] && (!c.files || c.files.includes(f)))
  const open = files.filter((f) => !by(f, ["test", "trial", "build", "types", "run"]))
  const built = files.filter((f) => !open.includes(f) && !by(f, ["test", "trial"]))
  const beyond = files.filter((f) => !open.includes(f) && !built.includes(f) && !by(f, ["trial"]) && !reached(f))
  const tested = files.some((f) => by(f, ["test"]))
  const latest = (["test", "build", "types"] as const).map((kind) => l.checks.findLast((c) => c.kind === kind))
  const failing = latest.find((c) => c && !c.ok) ?? null
  const passed = (kinds: CheckKind[]) => l.checks.findLast((c) => c.ok && kinds.includes(c.kind)) ?? null
  const last = open.length || built.length ? passed(["test", "build", "types", "run"]) : passed(["test"])
  const broken = l.broken ?? []
  const state = !files.length
    ? "clean"
    : broken.length
      ? "breaking"
      : failing
        ? "failing"
        : open.length
          ? "untried"
          : built.length
            ? "builds"
            : tested
              ? "tested"
              : "tried"
  return { state, files, open, built, beyond, last, failing, broken }
}
