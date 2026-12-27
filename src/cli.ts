#!/usr/bin/env node
// The account of a project in a terminal, for whoever works with another agent, or with none.
import { randomBytes } from "node:crypto"
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { createInterface } from "node:readline/promises"
import { parseArgs } from "node:util"
import { account, page } from "./account.ts"
import { git } from "./git.ts"
import { beside as withGecko, BLUE, ORANGE, TOE } from "./gecko.ts"
import { visible } from "./handover/text.ts"
import { quoted } from "./plain.ts"
import type { Acceptance, Entry } from "./notebook.ts"
import { Project } from "./project.ts"
import { accept, since } from "./since.ts"
import { failed, leaveOnSignal, Trials, type Standing } from "./trials.ts"

const HELP = `jidai: what this software was promised to do, and what came out when it was tried

  jidai                     where things stand
  jidai try [id ...]        try promises again: those that something changed for, or the ones you name
  jidai show <id>           one promise: why, what was tried, what came out, and the program
  jidai agree <id>          say that the answers you see are right
  jidai since [commit]      what moved since you last accepted it, or since a commit
  jidai accept [words]      say yes to the software as it is now
  jidai check               for scripts: exits with 1 when a rule is broken or a promise is not kept
  jidai handover            write the page for the next maintainer, a colleague or a client
  jidai forget              remove what this computer keeps about the project, outside the project itself
  jidai mcp                 serve the tools to Claude Code and other agents

  --all                     try: all of them
  --allow                   check, on a build server: let programs that came with the repository run
  --by <name>               accept: for a script, in whose name. It is shown as said by a script
  --risks, --open           handover: include known risks, and what is still open
  --in <folder>             the project, when it isn't the current folder
  --version                 which version this is
`
/** Says what is wrong with how it was called, and ends with 2: 1 means that something isn't kept. */
function wrongly(what: string): never {
  console.log(`${visible(what.replace(/[\r\n]/g, (c) => (c === "\n" ? "[U+000A]" : "[U+000D]")))}\nSee: jidai --help`)
  process.exit(2)
}
const { values: flags, positionals } = (() => {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        all: { type: "boolean" },
        allow: { type: "boolean" },
        by: { type: "string" },
        risks: { type: "boolean" },
        open: { type: "boolean" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
        in: { type: "string" },
      },
    })
  } catch (e) {
    return wrongly((e as Error).message.split(". ")[0] + ".")
  }
})()
if (flags.version) {
  const about = readFileSync(path.join(import.meta.dirname, "../package.json"), "utf8")
  console.log(JSON.parse(about).version)
  process.exit(0)
}
const [command = "stand", ...rest] = positionals
const home = process.env.JIDAI_CODE_HOME ?? path.join(homedir(), ".jidai-code")
const directory = path.resolve(flags.in ?? (command === "mcp" ? process.env.CLAUDE_PROJECT_DIR : undefined) ?? ".")

if (!statSync(directory, { throwIfNoEntry: false })?.isDirectory()) wrongly(`There is no folder ${directory}.`)

const color = process.stdout.isTTY && !process.env.NO_COLOR
/** Whether something was said to type next. */
let mentioned = false
// File names and notes come from the project, and could carry codes that rewrite what stands on the screen. Only ours
// count: each is written as a word nobody else can know, and becomes a code after everything else was made visible.
const OURS = `<${randomBytes(9).toString("hex")}:`
const paint = (code: string) => (s: string) => (color ? `${OURS}${code}>${s}${OURS}0>` : s)
/** Orange where something isn't as agreed or a person is needed, blue where it is as agreed. What is only not known has no colour. */
const [orange, blue, dim, bold] = [ORANGE, BLUE, "2", "1"].map(paint)
const say = (...lines: string[]) => {
  mentioned ||= lines.some((l) => /\bjidai (?:try|show|agree|since|accept)\b/.test(l))
  console.log(lines.map((l) => visible(l).replace(new RegExp(`${OURS}([\\d;]+)>`, "g"), "\x1b[$1m")).join("\n"))
}
/** A file name can hold a line break, and must not pass for a line of ours. */
const name = (file: string) => file.replaceAll("\n", "[U+000A]").replaceAll("\r", "[U+000D]")
const several = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const day = (at: number) =>
  new Date(at).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })

/** Somebody at the keyboard. An agent's shell is not, and neither is a script. */
const person = Boolean(process.stdin.isTTY && process.stdout.isTTY)
async function ask(question: string): Promise<boolean> {
  const io = createInterface({ input: process.stdin, output: process.stdout })
  const answer = await io.question(`${visible(question)} [y/N] `)
  io.close()
  return /^y(?:es)?$/i.test(answer.trim())
}

/** Files that changed beside its own: no reason to doubt it by itself, but said. */
function beside(s: Standing): string {
  if (s.fresh || (!s.connected.length && !s.others)) return ""
  const near = s.connected.length
    ? `${s.connected.slice(0, 3).map(name).join(", ")}${s.connected.length > 3 ? ", …" : ""} changed since, which it is connected with`
    : ""
  const far = s.others ? `${several(s.others, near ? "more file" : "other file")} changed since` : ""
  return [near, far].filter(Boolean).join("; ")
}
function stand(s: Standing & { touches?: string | null }): string {
  const { touches } = s
  const lapsed = {
    "": "",
    answers: ". These are not the answers you agreed to",
    program: ". It is tried by another program than when you agreed",
    words: ". It is worded differently than when you agreed",
  }[s.lapsed]
  if (s.state === "works") {
    const also = beside(s)
    const text = `worked on ${day(s.at!)}${lapsed}${also ? `. ${also}` : ""}`
    return s.connected.length || lapsed ? dim(text) : blue(text)
  }
  if (s.state === "fails") return orange(`does not do this now, tried on ${day(s.at!)}`)
  if (s.state === "stuck") return orange(`could not be tried with the code as it is now: ${s.note}`)
  if (s.state === "moved" && failed(s))
    return orange(`did not do this on ${day(s.at!)}, not tried since its files changed`)
  if (s.state === "moved")
    return dim(`not tried since ${s.moved.slice(0, 3).map(name).join(", ") || "something"} changed`)
  if (s.allowed) return dim(`not tried on this computer${s.note ? `. ${s.note}` : ""}`)
  if (!s.program) return dim("nothing tries it yet")
  if (touches) return dim(`waits for you, because trying it ${touches}`)
  return dim(
    s.foreign
      ? "came with the project, never allowed on this computer"
      : "its program was changed and has to be allowed again",
  )
}
const accepted = (a: Acceptance, mine: boolean) =>
  `${mine ? "you" : `"${quoted(a.by)}"`} accepted it${mine ? "" : a.script ? ", as a script says," : ", according to the notebook,"} on ${day(a.at)}`
const [KEPT, BROKEN, UNTRIED] = [blue(TOE.kept), orange(TOE.broken), dim(TOE.untried)]
const mark = (s: Standing) => {
  if (failed(s) || s.state === "stuck") return BROKEN
  if (s.state === "works") return s.lapsed ? orange(TOE.untried) : s.connected.length ? dim(TOE.kept) : KEPT
  return UNTRIED
}
/** What is said about a thing stands under its name, past its toe. */
const IN = " ".repeat(TOE.kept.length + 1)
const cases = (s: Pick<Standing, "cases" | "before"> & Partial<Pick<Standing, "state" | "answered">>) => [
  // Old answers are never shown as if they had come out now.
  ...(s.cases.length && s.answered && (s.state === "stuck" || s.state === "moved")
    ? [dim(`${IN}When it was last tried, on ${day(s.answered)}:`)]
    : []),
  ...s.cases.map((c) => {
    const was = s.before?.find((b) => b.tried === c.tried)
    const changed = was && was.got !== c.got ? dim(`  (before: ${was.got})`) : ""
    return `${IN}${c.tried}: ${c.ok ? c.got : orange(c.got)}${changed}`
  }),
]

async function main(): Promise<number> {
  if (flags.help || command === "help") return (say(HELP), 0)
  if (command === "mcp") {
    const { serve } = await import("./mcp.ts")
    await serve(directory, home)
    return 0
  }
  leaveOnSignal()
  const project = await Project.open(directory, home)
  const trials = new Trials(project)
  const { notebook } = project
  const promised = () => notebook.list("promise").filter((p) => p.status === "active")
  const find = (id = ""): Entry | undefined => {
    const all = notebook.list("promise")
    return all.find((p) => p.id === id) ?? all.find((p) => id && p.id.includes(id))
  }
  const missing = (id?: string) => (
    say(
      id
        ? `There is no promise called "${id}". The names stand in \`jidai\`.`
        : "Which one? The names stand in `jidai`.",
    ),
    2
  )
  const program = (e: Entry) => {
    const p = notebook.program(e)
    if (!p) return
    // What hides in a program is shown: it is there to be read before it runs. Nor can a thousand empty lines push its beginning off the screen.
    // For JavaScript two more signs end a line, and what follows them is no longer part of a comment.
    const script = /\r\n?|\n|(?<=[\u2028\u2029])/
    const ends = e.with === "ruby" ? /\r?\n/ : e.with === "python3" ? /\r\n?|\n/ : script
    const all = p.text.trimEnd().split(ends)
    const wide = String(all.length).length
    let empty = 0
    const shown = all.flatMap((row, i) => {
      if (!row.trim() && ++empty > 1) return []
      const gap = empty > 1 ? [dim(`${" ".repeat(wide)} (${empty - 1} more empty)`)] : []
      empty = row.trim() ? 0 : 1
      return [
        ...gap,
        `${dim(String(i + 1).padStart(wide))} ${name(row).replace(/[ \t]{80,}/g, (s) => `[${s.length} spaces]`)}`,
      ]
    })
    say(dim(trials.command(e)), "", ...shown)
  }

  /** Tries these and says what came out. How many were kept, how many were not, and which were left out. */
  const attempt = async (entries: Entry[], named: boolean) => {
    const out = { kept: 0, bad: 0, left: [] as string[], theirs: 0 }
    for (const e of entries) {
      if (!notebook.program(e)) {
        say(
          `${UNTRIED} ${e.title}`,
          dim(`${IN}Not tried: the program that tries it is missing. Your agent can write it anew.`),
        )
        out.left.push(e.title)
        continue
      }
      // What reaches the outside world happens when a person has named it, and never on the way.
      if (e.touches && !(named && person)) {
        say(`${UNTRIED} ${e.title}`, dim(`${IN}Not tried: it ${e.touches}. In a terminal: jidai try ${e.id}`))
        out.theirs++
        continue
      }
      if (!trials.allowed(e)) {
        if (flags.allow && (process.env.CI || person)) trials.allow(e)
        else if (named && person) {
          // The one that is shown now is the one that is allowed.
          const read = trials.name(e)
          program(e)
          const hides = trials.hides(e)
          if (hides) {
            say("", orange(`Not tried. ${hides}`))
            out.left.push(e.title)
            continue
          }
          if (!(await ask("This program has never run on this computer. Let it run?"))) {
            out.left.push(e.title)
            continue
          }
          if (!trials.allow(e, read)) {
            say(
              `${UNTRIED} ${e.title}`,
              dim(`${IN}Not tried: its program was changed while you read it. See: jidai try ${e.id}`),
            )
            out.left.push(e.title)
            continue
          }
        } else {
          say(
            `${UNTRIED} ${e.title}`,
            dim(`${IN}Not tried: its program was never allowed here. See: jidai try ${e.id}`),
          )
          out.left.push(e.title)
          continue
        }
      }
      if (e.touches && !(await ask(`"${e.title}": trying it ${e.touches}. Go on?`))) {
        out.theirs++
        continue
      }
      const run = await trials.run(e)
      run.outcome === "yes" ? out.kept++ : out.bad++
      const sign = run.outcome === "yes" ? KEPT : BROKEN
      say(`${sign} ${bold(e.title)}`, ...cases(run), ...(run.note ? [dim(`${IN}${run.note}`)] : []))
    }
    return out
  }

  switch (command) {
    case "stand": {
      const a = await account({ project, trials })
      if (a.damaged.length)
        say(
          orange(
            `${several(a.damaged.length, "note")} can't be read, and what ${a.damaged.length === 1 ? "it says" : "they say"} is missing here:`,
          ),
          ...a.damaged.map((f) => `  ${name(f)}`),
          "",
        )
      const kept = a.promises.filter((p) => p.status === "active")
      const waiting = a.promises.filter((p) => p.status === "proposed")
      const wrong = kept.filter((p) => failed(p) || p.state === "stuck").length
      if (person && (process.stdout.columns ?? 0) >= 64 && process.env.TERM !== "dumb") {
        const how = !kept.length
          ? ""
          : wrong
            ? orange(`${several(wrong, "thing isn’t", "things aren’t")} as agreed any more`)
            : kept.every((p) => p.state === "works")
              ? "Everything that was agreed worked when last tried"
              : `${several(kept.length, "promise")}, not all of them tried lately`
        say("", ...withGecko([`${bold("jidai")} ${dim(path.basename(project.root))}`, how].filter(Boolean), blue), "")
      }
      if (project.unknown)
        say(
          "The repository that this folder names as its own doesn't know the folder. What was noted and allowed there doesn't count here.",
          "",
        )
      if (!kept.length && !waiting.length)
        say("Nothing is promised yet. Ask your agent for `/promises`, or tell it what must never stop being true.")
      for (const p of kept)
        say(`${mark(p)} ${bold(p.title)}  ${dim(p.id)}`, `${IN}${stand(p)}`, ...(failed(p) ? cases(p) : []))
      if (waiting.length)
        say(
          "",
          `${several(waiting.length, "suggestion waits", "suggestions wait")} for your yes. Tell your agent which ones to keep, or: jidai agree <id>`,
          ...waiting.map((p) => `${mark(p)} ${p.title}  ${dim(p.id)}\n${IN}${stand(p)}`),
        )
      const unsaid = kept.filter((p) => p.state === "works" && !p.agreed)
      if (unsaid.length) say("", dim(`Are the answers right? Only you can say so: jidai agree ${unsaid[0].id}`))
      const { yes, mine, files } = a.since
      if (yes) {
        const since = `since ${accepted(yes, mine)}`
        say(
          "",
          dim(
            files === null
              ? `What changed ${since} can't be told on this computer.`
              : `${several(files, "file")} changed ${since}. See: jidai since`,
          ),
        )
      }
      if (a.open.length) say("", "Left open:", ...a.open.slice(0, 8).map((t) => `  ${t.title}. ${dim(t.summary)}`))
      return 0
    }
    case "try": {
      const wanted = rest.map((id) => ({ id, entry: find(id) }))
      const lost = wanted.find((n) => !n.entry)
      if (lost) return missing(lost.id)
      const all = promised()
      const standing = await trials.standing(all)
      const due = all.filter((p) => flags.all || !standing.get(p.id)!.fresh)
      if (!wanted.length && !due.length)
        return (say(all.length ? "Every promise was tried with exactly this code." : "Nothing is promised yet."), 0)
      const { bad, left, theirs } = await attempt(wanted.length ? wanted.map((n) => n.entry!) : due, wanted.length > 0)
      return bad || (wanted.length && left.length + theirs) ? 1 : 0
    }
    case "show": {
      const e = find(rest[0])
      if (!e) return missing(rest[0])
      const s = (await trials.standing([e])).get(e.id)!
      say(`${mark(s)} ${bold(e.title)}`, `${IN}${stand({ ...s, touches: e.touches })}`)
      if (e.summary !== e.title) say(`${IN}${e.summary}`)
      say(...cases(s))
      if (s.note && s.state !== "stuck") say(dim(`${IN}${s.note}`))
      say("", dim(`${e.id}, rests on ${e.paths.join(", ") || "everything"}`))
      program(e)
      return 0
    }
    case "agree": {
      const e = find(rest[0])
      if (!e) return missing(rest[0])
      const s = (await trials.standing([e])).get(e.id)!
      say(`${mark(s)} ${bold(e.title)}`, `${IN}${stand(s)}`, ...cases(s))
      if (s.state !== "works")
        return (
          say(
            s.state === "untried" || s.state === "stuck"
              ? `There is no answer yet to agree to. See: jidai try ${e.id}`
              : s.state === "moved"
                ? `These answers are about older code. See: jidai try ${e.id}`
                : "These answers are not as promised.",
          ),
          1
        )
      if (!person) return (say("Only a person can say this, in a terminal."), 2)
      const waits = e.status === "proposed"
      if (!(await ask(waits ? "Are these answers right, and must it stay like this?" : "Are these answers right?")))
        return 1
      if (!(await trials.agree(e, s.answers)))
        return (say(`Something else came out in the meantime. Look again: jidai show ` + e.id), 1)
      if (waits) notebook.settle(e.id, "active", "promise")
      say(`${waits ? "Promised from now on. Your yes" : "Noted. It"} lapses when something else comes out.`)
      return 0
    }
    case "since": {
      const s = await since(project, trials, rest[0])
      const lead = rest[0]
        ? `Since ${rest[0]}`
        : s.yes && `Since ${accepted(s.yes, s.mine)}${s.yes.note ? `: "${quoted(s.yes.note)}"` : ""}`
      if (!lead) return (say(`You have not accepted a version yet. See: jidai accept`), 0)
      say(bold(lead))
      if (!rest[0] && s.later) say(dim(`  Later ${accepted(s.later, false)}. That is not your yes.`))
      // Nothing to compare is an answer. Only a version somebody named and that isn't there is a mistake.
      if (!s.changes) return (say("  That version can't be compared on this computer."), rest[0] ? 2 : 0)
      if (!rest[0] && s.yes?.open?.length)
        say(dim(`  Not kept, or not tried, at that moment: ${s.yes.open.map((t) => `"${quoted(t)}"`).join("; ")}`))
      if (!s.parts.length) say("  Nothing that matters has changed.")
      for (const p of s.parts) say(`  ${name(p.name)}: ${several(p.files, "file")}, ${several(p.lines, "line")}`)
      for (const l of s.links) say(`  New connection: ${name(l.from)} now uses ${name(l.to)} (${name(l.file)})`)
      if (s.outside.length) say(`  Now uses from outside: ${s.outside.map((o) => name(o.name)).join(", ")}`)
      for (const b of s.broken) say(orange(`  Breaks a rule, ${b.title}: ${name(b.file)} ${name(b.what)}`))
      for (const p of s.promises) {
        const { bad } = p
        const sign = bad ? BROKEN : p.triedSince ? KEPT : UNTRIED
        say(`  ${sign} ${p.title}${bad ? "" : p.triedSince ? ", tried since" : ", not tried since"}`)
      }
      if (s.unseen.length)
        say(
          dim(
            `  No promise and no test covers: ${s.unseen.slice(0, 12).map(name).join(", ")}${s.unseen.length > 12 ? ", …" : ""}`,
          ),
        )
      return 0
    }
    case "accept": {
      const all = promised()
      const standing = await trials.standing(all)
      const open = all.filter((p) => standing.get(p.id)!.state !== "works")
      if (open.length)
        say(
          "Not everything that was promised is so, or was tried:",
          ...open.map((p) => `  ${mark(standing.get(p.id)!)} ${p.title}`),
        )
      if (!person && !flags.by)
        return (say("Only a person can say this, in a terminal. A script has to say in whose name: --by <name>"), 2)
      if (person && !flags.by && !(await ask("Accept the software as it is now?"))) return 1
      const by =
        flags.by ??
        (await git(project.root, ["config", "user.name"]).then(
          (x) => x.trim(),
          () => "",
        ))
      const a = await accept(project, trials, by || "The owner", rest.join(" "), !person || Boolean(flags.by)).catch(
        (e: Error) => e.message,
      )
      if (typeof a === "string") return (say(a), 2)
      if (!a) return (say("This folder can't be remembered as a version."), 2)
      say(`Accepted as it is now${a.commit ? `, at ${a.commit.slice(0, 10)}` : ""}.`)
      if (a.uncommitted)
        say(dim(`${several(a.uncommitted, "file")} not committed: on another computer only the commit is known.`))
      return 0
    }
    case "check": {
      if (flags.allow && !process.env.CI && !person)
        return (say("--allow is for a build server, where CI is set, or for you in a terminal."), 2)
      const broken = await project.broken()
      const unread = project.unreadable()
      for (const b of broken) say(`${BROKEN} ${b.title}: ${name(b.file)} ${name(b.what)}`)
      for (const u of unread.slice(0, 20)) say(`${BROKEN} ${u.entry.title}: nothing checks this rule. ${u.why}`)
      if (unread.length > 20) say(`${BROKEN} and ${unread.length - 20} more that nothing checks`)
      const damaged = notebook.damaged()
      for (const f of damaged)
        say(`${BROKEN} ${name(f)}: this note can't be read, and whatever it asks for is not checked.`)
      const all = promised()
      const { kept, bad, left, theirs } = await attempt(all, false)
      const rules = project.rules().length
      const told = [
        rules
          ? broken.length
            ? `${several(broken.length, "place breaks", "places break")} a rule`
            : `every ${unread.length ? "other " : ""}rule holds`
          : "",
        unread.length ? several(unread.length, "rule is not checked", "rules are not checked") : "",
        !all.length
          ? damaged.length
            ? ""
            : "nothing is promised here"
          : `${kept} of ${several(all.length, "promise")} tried and kept`,
        bad ? `${bad} not kept` : "",
        left.length ? `${left.length} not tried` : "",
        theirs ? `${theirs} left out, because only a person may try ${theirs === 1 ? "it" : "them"}` : "",
        damaged.length ? `${several(damaged.length, "note")} could not be read` : "",
      ].filter(Boolean)
      // What only a person may try is said and decides nothing: a build server could never pass otherwise.
      const wrong = broken.length + unread.length + damaged.length + bad + left.length > 0
      const text = `${told.join(", ")}.`.replace(/^./, (c) => c.toUpperCase())
      say("", wrong ? orange(text) : text)
      return wrong ? 1 : 0
    }
    case "handover": {
      const { file, error } = await page(
        { project, trials },
        { risks: Boolean(flags.risks), threads: Boolean(flags.open) },
      )
      say(error ?? `Written: ${file}`, ...(error ? [] : [dim("Read it before you send it.")]))
      return error ? 1 : 0
    }
    case "forget": {
      const dir = notebook.cacheDir
      if (!existsSync(dir)) return (say("Nothing is kept about this project."), 0)
      const pages = path.join(dir, "handover")
      const written = existsSync(pages) ? readdirSync(pages).length : 0
      say(
        `This removes ${dir}: what came out when promises were tried and the versions they were tried on, which programs may run here, every "that's right" and what you accepted${written ? `, and ${several(written, "page")} written to hand over` : ""}. What was followed in conversations about this project goes as well.`,
        notebook.shared
          ? "The notebook in the project, .jidai, stays."
          : orange(
              "The notebook of this project is only there. It would be gone as well, with every promise and decision.",
            ),
      )
      if (!person) return (say("Only a person can do this, in a terminal."), 2)
      if (!(await ask("Remove it for good?"))) return 1
      rmSync(dir, { recursive: true, force: true })
      const talks = path.join(home, "conversations")
      for (const name of existsSync(talks) ? readdirSync(talks) : [])
        try {
          const file = path.join(talks, name)
          if (JSON.parse(readFileSync(file, "utf8")).project === project.root) rmSync(file)
        } catch {
          // Not one of ours.
        }
      say("Removed.")
      return 0
    }
    default:
      say(`There is no "${command}".`, "", HELP)
      return 2
  }
}
process.exitCode = await main()
// Started by its file, as from the plugin, "jidai" is nothing the person could type.
if (mentioned && path.basename(process.argv[1] ?? "") !== "jidai" && command !== "help" && !flags.help)
  say("", dim(`Here "jidai" stands for: node ${JSON.stringify(process.argv[1])}`))
if (command !== "mcp") process.exit()
