// The tools that write a promise down and try it. A promise is only ever as good as what came out when it was tried, so
// writing one and trying it are the same act.
import { existsSync } from "node:fs"
import path from "node:path"
import { credentials } from "../guard.ts"
import { QUESTIONS, RUNNERS, type Entry, type Question, type Runner } from "../notebook.ts"
import { broken, owing, counts, type Case, type Run, type Standing } from "../trials.ts"
import { ForThePerson, text, type Drop, type Host, type Left, type Tool } from "./tool.ts"

/** As long as a title is kept: two that differ only after that would be taken for one. */
const TITLE = 90
/** Past this many, nobody can keep them in mind, and they stop meaning anything. */
const MANY = 30
/** The most that one call tries, and for how long. */
const AT_ONCE = 10
const TOGETHER = 80_000

type PromiseInput = {
  title: string
  why?: string
  paths?: string[]
  with?: Runner
  program?: string
  touches?: string
  covers?: Question
  replaces?: string
  apart?: boolean
  status?: "active" | "proposed" | "done"
}

const shown = (now: Case[], before: Case[] | null, against: Run["against"] = null): string[] =>
  now.map((c) => {
    const then = against === "version" ? "Before this conversation" : "The last time it was different"
    const was = before?.find((b) => b.tried === c.tried)
    const mark = c.ok ? "" : " NOT AS PROMISED."
    return `- ${c.tried}: ${c.got}.${mark}${was ? (was.got === c.got ? " The same before." : ` ${then}: ${was.got}.`) : ""}`
  })
const said: Record<Run["outcome"], string> = {
  yes: "It does this now.",
  no: "It does NOT do this now.",
  unknown: "It could not be tried.",
}

/** How much two titles say the same, from 0 to 1: the words they share, of the shorter one. */
export function alike(a: string, b: string): number {
  const words = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter((w) => (w.length > 2 || /\d/.test(w)) && !SMALL.has(w))
        .map((w) => w.replace(/(?:ling|ing|led|ed|es|s|e)$/, "")),
    )
  const [x, y] = [words(a), words(b)]
  const least = Math.min(x.size, y.size)
  return least < 3 ? 0 : [...x].filter((w) => y.has(w)).length / least
}
const SMALL = new Set(
  "the and for not are can may who when that this with has have its their them they one any only also".split(" "),
)

/** Tries one that is allowed here, once it may be. */
async function attempt(host: Host, e: Entry): Promise<Run> {
  await host.permit(e)
  const run = await host.trials.run(e, await host.base())
  await host.tried(e)
  await host.changed("promises")
  return run
}

/** What to do when a program no longer gets through. */
export const outdated = ({ id }: Entry) =>
  `Either the code is wrong, or the program has to follow a change that the person asked for, such as a customer who now needs a signed form. Then \`atlas\` with view \`note\` and target "${id}" shows it: send the promise again under the same title, with the program brought up to date and still trying the same things. That needs no question to the person.`

/** Writes a promise down and tries it. */
export const promiseTool: Tool = {
  name: "promise",
  description: `Writes down one thing the software must do for the people who use it, in the person's own words, together with a small program that tries it, and runs that program right away. The person sees what was tried and what came out, before the work and now, and judges the answers; from then on it is tried again whenever the code it rests on changes. Use it for what would hurt if it silently stopped being true: a rule of the business, money, who may see what, data that must not be lost. Not for details of the code, and not for what nobody would miss. One promise for one thing they care about, trying every side of it, rather than one for each case: a person has to be able to keep them in mind.

The program uses the software the way its users do and prints one line of JSON for each thing it tried: {"tried": "Order at 18:05 for tomorrow", "got": "refused: orders closed at 18:00", "ok": true}. "tried" and "got" are read by somebody who does not read code: plain words, real values, no function names, and "got" is what really came out, never what should have. Try at least two things, one of them something that must be refused or come out differently. Let it set up everything it needs itself, such as a customer who may order. The project is its current folder, so load files from process.cwd() or its equivalent, not relative to the program. Print times and ids only when they matter, so that the answers are the same on every run. Put data in the folder named by TRIAL_TMP, take a free port, set the clock yourself, never touch real customers, money or mail. It must end by itself within a few seconds.

To make a promise try more, or to bring its program up to date after a change they asked for, send the same title again; \`atlas\` with view \`note\` shows the program as it is. With replaces, a new promise takes the place of an old one because the person changed their mind. With status "done" and only a title, a promise is given up, which is theirs to decide and never yours.`,
  input: {
    type: "object",
    additionalProperties: false,
    required: ["title"],
    properties: {
      title: text(
        'What the software does, as the person would say it: "Orders for tomorrow close at 18:00". At most 90 characters.',
      ),
      why: text("One sentence: the reason they gave, or who is hurt when it fails."),
      paths: {
        type: "array",
        items: { type: "string" },
        description:
          "The files that make it true. Only those: when one of them changes, the promise has to be tried again.",
      },
      with: { type: "string", enum: Object.keys(RUNNERS), description: "What runs the program." },
      program: text("The program itself, complete."),
      touches: text(
        'What a run reaches outside a temporary folder, such as "sends a real mail", for the rare thing that can only be tried that way. Leave it out when nothing. Such a promise is only ever tried by the person.',
      ),
      covers: {
        type: "string",
        enum: Object.keys(QUESTIONS),
        description: `The question it answers, if one: ${Object.entries(QUESTIONS)
          .map(([k, q]) => `${k} (${q})`)
          .join(" ")}`,
      },
      replaces: text("The id of the promise it takes the place of, because the person wants something else now."),
      apart: {
        type: "boolean",
        description: "Only after being told that one like it exists: true when it really is about something else.",
      },
      status: {
        type: "string",
        enum: ["active", "proposed", "done"],
        description:
          "`active` when the person said it or agreed to it, `proposed` when it is your own idea of what should hold: then it waits for their yes. `done` when they no longer want it promised.",
      },
    },
  },
  run: write as Tool["run"],
}

/** Tries promises again. */
export const tryTool: Tool = {
  name: "try",
  description:
    "Tries promises again and says what came out, before and now. Without names: all that something changed for since they were last tried, those whose own code changed first. Use this instead of running their programs yourself, so that the result is recorded.",
  input: {
    type: "object",
    additionalProperties: false,
    properties: { promises: { type: "array", items: { type: "string" }, description: "Ids of promises." } },
  },
  run: again as Tool["run"],
}

/** How it stands, as far as that is known: an answer about older code says nothing about this one, whatever it was. */
const stood = (s: Standing): Left =>
  s.held && s.state !== "stuck" && (owing(s) || s.state === "untried") ? "untried" : broken(s) ? "broken" : "kept"
async function write(host: Host, input: PromiseInput): Promise<string> {
  const { project, trials, changed } = host
  const { notebook } = project
  const title = input.title.trim()
  if (!title) return "A promise needs words."
  if (title.length > TITLE) return `Not written: say it in at most ${TITLE} characters. The reason goes into \`why\`.`
  const old = notebook.same("promise", title)
  if (input.status === "done") {
    if (!old) return `Nothing like "${title}" was promised.`
    const left = stood((await trials.standing([old])).get(old.id)!)
    notebook.settle(old.id, "done", "promise")
    await host.dropped(old, "given up", left)
    await changed("promises")
    const more = {
      kept: "",
      untried: " It was not tried since something changed. The person will see that.",
      broken:
        " It did not hold when it was given up. The person will see that. If they did not ask for this, take it back: status `active`.",
    }[left]
    return `"${old.title}" is no longer promised.${more}`
  }
  const [leak] = credentials(
    [title, input.why, input.program, input.touches, ...(input.paths ?? [])].filter(Boolean).join("\n"),
  )
  if (leak)
    return `Not written: it contains what looks like a live credential (${leak.what}). Read it from the environment, or better, do without.`
  const paths = (input.paths ?? old?.paths ?? []).map((p) => project.relative(p))
  const lost = paths.filter((p) => !existsSync(path.join(project.root, p)))
  if (!paths.length || lost.length)
    return lost.length
      ? `Not written: ${lost.join(", ")} does not exist.`
      : "Not written: say in `paths` which files make it true, so that it is tried again when they change."
  const runner = input.with ?? old?.with
  if (!input.program && !(old && notebook.program(old))) return "Not written: a promise needs a program that tries it."
  if (!runner) return "Not written: say in `with` what runs the program."
  const replaced = input.replaces ? notebook.get(input.replaces, "promise") : null
  if (input.replaces && !replaced) return `Not written: there is no promise ${input.replaces}.`

  if (!old && !input.apart) {
    const like = notebook
      .list("promise")
      .filter((p) => (p.status === "active" || p.status === "proposed") && p.id !== replaced?.id)
      .find((p) => alike(p.title, title) >= (p.paths.some((x) => paths.includes(x)) ? 0.65 : 0.8))
    if (like)
      return `Not written: "${like.title}" (${like.id}) sounds much like it, and the person should not have to read the same thing twice. If this is about something else, or somebody else, send it again with \`apart\`: true. If it is the same thing, make that one try more: send it again under its own title with the fuller program, which \`atlas\` with view \`note\` shows. If the person wants something else now, use \`replaces\`.`
  }

  // What only the person may start doesn't become harmless by leaving out the warning.
  const same = (a = "", b = "") => a.replace(/\s+/g, "") === b.replace(/\s+/g, "")
  const unchanged = (e: Entry) => same(input.program, notebook.program(e)?.text)
  if (input.touches === undefined && !old && replaced?.touches && !unchanged(replaced))
    return `Not written: "${replaced.title}", whose place it takes, ${replaced.touches}. Say in \`touches\` what this program reaches, and send it empty when that is nothing.`
  const touches = input.touches ?? old?.touches ?? replaced?.touches ?? ""
  if (input.program && !touches) {
    const warned = notebook.list("promise").find((p) => p.touches && (p.id === old?.id || unchanged(p)))
    if (warned)
      return `Not written: this program ${warned.touches}, ${unchanged(warned) ? "and it is the same as before" : `as "${warned.title}" says`}. Only the person can say that it doesn't any more: then give this promise up and write it under another title, with the program that reaches nothing.`
  }
  if (!input.program && old) {
    // Without a program in the call nobody was shown one, so it has to be one that is allowed already, unchanged.
    if (touches !== (old.touches ?? "") || runner !== old.with)
      return "Not written: send the program again when what runs it or what it touches changes."
    if (!trials.allowed(old))
      return `Not written: the program of this promise came with the repository and was never allowed on this computer. ${host.allowing(old)}`
  }

  // How things stood before this call, so that nothing that doesn't hold can disappear behind it.
  const another = Boolean(input.program && old && !unchanged(old))
  const was = await trials.standing([old, replaced].filter((e): e is Entry => Boolean(e)))
  const { scan } = await project.facts()
  const back = old && notebook.snapshot(old)
  const undo = () => {
    if (back) back()
    else notebook.remove(entry.id, "promise")
    if (replaced) notebook.settle(replaced.id, replaced.status, "promise")
  }
  const { entry, created } = notebook.record(
    {
      kind: "promise",
      title,
      summary: input.why?.trim() || old?.summary || title,
      paths,
      with: runner,
      touches,
      covers: input.covers ?? old?.covers ?? replaced?.covers,
      // Said again after it was given up, it is promised again. A suggestion stays one until the person says yes.
      status: input.status ?? (old?.status === "proposed" ? "proposed" : "active"),
      supersedes: replaced?.id,
    },
    scan.head,
  )
  if (input.program) {
    notebook.setProgram(entry, input.program)
    trials.noteWritten(entry)
  }
  // The program as it stands in the call, which is the one that somebody was shown. Whatever its file says by now is another one.
  const read = input.program ? trials.nameOf(entry, input.program) : trials.name(entry)
  const again = old && (old.status === "done" || old.status === "superseded")
  const as =
    entry.status === "proposed"
      ? " It is a suggestion and waits for the person's yes."
      : again
        ? " It is promised again."
        : ""
  const drops = async (run?: Run) => {
    const lost = (e: Entry, how: Drop) => {
      const before = was.get(e.id)!
      const left = stood(before)
      // The new program was asked the same and got the same answers: then nothing is lost.
      const again = (c: Case) => run?.cases.some((d) => d.ok && d.tried === c.tried && d.got === c.got)
      if (
        before.held &&
        (left === "broken" || (left === "untried" && !(before.cases.length && before.cases.every(again))))
      )
        return host.dropped(e, how, left)
      // Noted all the same, and nothing is said of it: what is done to it later in this work is news.
      if (how === "replaced" && before.held) return host.dropped(e, how, "kept")
    }
    if (replaced) await lost(replaced, "replaced")
    if (old && another) await lost(old, "program changed")
    if (old?.status === "active" && entry.status === "proposed") {
      // The same program has just been tried, and then it is known.
      const now = another || !run ? null : run.outcome === "yes" ? "kept" : "broken"
      await host.dropped(old, "given up", now ?? stood(was.get(old.id)!))
    }
  }
  const moved = !another && old && was.get(old.id)!.held && old.paths.some((p) => !paths.includes(p))
  const before = await trials.versions.take()
  let run: Run
  try {
    // Refused, it is as if it had never been written. Only then does the program count as allowed.
    await host.permit(entry)
    if (!trials.allow(entry, read)) throw new Error("Not written: its program was changed in the meantime.")
    run = await trials.run(entry, await host.base())
  } catch (e) {
    if (e instanceof ForThePerson) {
      await drops()
      if (old && moved && stood(was.get(old.id)!) !== "kept")
        await host.dropped(old, "files changed", stood(was.get(old.id)!))
      await changed("promises")
      return `Written down: promise ${entry.id}.${as} Not tried: ${e.message}`
    }
    undo()
    await changed("promises")
    throw e
  }
  if (run.outcome === "unknown" && input.program) {
    undo()
    await changed("promises")
    return `Not written: it could not be tried. ${run.note}${run.cases.length ? `\nUntil then it said:\n${shown(run.cases, null).join("\n")}` : ""}`
  }
  await drops(run)
  // The same program about other files: when the work stops, nothing would lead from what was changed to it.
  if (old && moved && run.outcome !== "yes") await host.dropped(old, "files changed", "broken")
  await host.tried(entry)
  await changed("promises")
  const after = await trials.versions.take()
  const left = before && after ? ((await trials.versions.between(before, after)) ?? []).filter(counts) : []
  const lines = [
    `${created ? "Written down" : "Updated"}: promise ${entry.id}.${as} ${said[run.outcome]}${run.note ? ` ${run.note}` : ""}`,
    ...shown(run.cases, run.before, run.against),
  ]
  const yes = run.outcome === "yes" && created ? host.agreeing(entry) : ""
  if (yes) lines.push(yes)
  if (run.cases.length < 2)
    lines.push(
      "Only one thing was tried. Add one that must be refused or come out differently: a program that can only say yes shows little.",
    )
  if (
    input.program &&
    run.against === "version" &&
    run.before &&
    run.cases.every((c) => run.before!.some((b) => b.tried === c.tried && b.got === c.got))
  )
    lines.push(
      "Every answer is the same as on the version from before this conversation. That is right for something that already worked. If it is meant to show what was just built, it doesn't.",
    )
  if (left.length)
    lines.push(
      `Trying it changed files of the project: ${left.slice(0, 5).join(", ")}. Put its data in TRIAL_TMP instead, and undo what it left.`,
    )
  const active = notebook.list("promise").filter((p) => p.status === "active").length
  if (active > MANY)
    lines.push(
      `There are ${active} promises now. More than ${MANY} are hard to keep in mind: ask the person which ones they would let go.`,
    )
  return lines.join("\n")
}

async function again(host: Host, { promises: ids = [] }: { promises?: string[] }): Promise<string> {
  const { project, trials } = host
  const { notebook } = project
  const all = notebook.list("promise").filter((p) => p.status === "active" || p.status === "proposed")
  const missing = ids.filter((id) => !all.some((p) => p.id === id))
  if (missing.length) return `There is no promise ${missing.join(", ")}.`
  const standing = await trials.standing(all)
  const wanted = ids.length
    ? all.filter((p) => ids.includes(p.id))
    : all.filter((p) => {
        const s = standing.get(p.id)!
        return p.status === "active" && !p.touches && (s.state !== "works" || owing(s))
      })
  // What is known to be affected comes first: there may not be time for all.
  const sure = (p: Entry) => Number(standing.get(p.id)!.state === "works" && !standing.get(p.id)!.connected.length)
  if (!ids.length) wanted.sort((a, b) => sure(a) - sure(b))
  // Never tried in passing, because trying it reaches the outside world.
  const theirs = ids.length
    ? []
    : all.filter((p) => p.status === "active" && p.touches && standing.get(p.id)!.state !== "works")
  const left = theirs.length ? `Not tried, because only the person can: ${theirs.map((p) => p.id).join(", ")}.` : ""
  if (!all.length) return "Nothing is promised yet."
  if (!wanted.length)
    return (
      left ||
      "Every promise was tried, and nothing has changed since that is known to matter to one. Name the ones to try anyway."
    )
  const lines: string[] = []
  const started = performance.now()
  let done = 0
  for (const e of wanted.slice(0, AT_ONCE)) {
    if (performance.now() - started > TOGETHER) break
    done++
    if (!standing.get(e.id)!.allowed) {
      lines.push(
        `${e.id}: not tried. Its program is not allowed on this computer: it came with the repository, or was changed by hand. ${host.allowing(e)}`,
      )
      continue
    }
    let run: Run
    try {
      run = await attempt(host, e)
    } catch (x) {
      if (!(x instanceof ForThePerson)) throw x
      lines.push(`${e.id}: not tried. ${x.message}`)
      continue
    }
    lines.push(
      `"${e.title}" (${e.id}): ${said[run.outcome]}${run.note ? ` ${run.note}` : ""}`,
      ...(run.outcome === "unknown" ? [outdated(e)] : shown(run.cases, run.before, run.against)),
    )
  }
  if (wanted.length > done)
    lines.push(
      `Not tried yet: ${wanted
        .slice(done)
        .map((e) => e.id)
        .join(", ")}.`,
    )
  if (left) lines.push(left)
  return lines.join("\n")
}
