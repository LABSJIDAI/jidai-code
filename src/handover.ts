// The account of a project as one page that can be given to somebody else: the next maintainer, a colleague,
// a client. Written by code and not by a model, so that nothing in it is claimed that was not recorded.
import { quoted } from "./plain.ts"
import { createHash } from "node:crypto"
import { STYLE } from "./handover/style.ts"
import {
  bdi,
  clean,
  code,
  count,
  day,
  esc,
  inline,
  markdown,
  moment,
  num,
  numbered,
  offset,
  series,
  word,
  Word,
} from "./handover/text.ts"
import type { Status } from "./notebook.ts"

export type Tried = { tried: string; got: string; ok: boolean; /** What came out before the work. */ before?: string }
export type HandedPromise = {
  title: string
  why: string
  /** What is known: it did, it did not, its own files changed since, or there is no result that still counts. */
  state: "works" | "fails" | "moved" | "untried"
  /** When it was last tried, in milliseconds, and by whom it was written. */
  at: number | null
  cases: Tried[]
  /** The person said that these answers are right, and when. */
  agreed: number | null
  /** Its own files that changed since. Empty for a `moved` promise when it cannot be told what changed. */
  moved: string[]
  /**
   * Standing.note of trials.ts: why there is no result that counts, or why a later try gave none. Empty when there is
   * nothing to add, which for an `untried` promise means that it was never tried. Left out, the page cannot tell those
   * two apart, and says so.
   */
  note?: string
  /** Other changed files that lead to its own or that they lead to, and how many changed besides. */
  connected?: string[]
  others?: number
  /** The person agreed to other answers than these, or to these from another program. */
  lapsed?: boolean
  /** What trying it touches outside a temporary folder, or null. */
  touches: string | null
  /** The program that tries it, for whoever wants to run it themselves. */
  program: string
}
export type HandoverData = {
  project: string
  /** When the page was made, in milliseconds. */
  at: number
  commit: string | null
  branch: string | null
  /** Files changed since that commit and not committed. */
  uncommitted: number
  overview: string
  stats: { files: number; lines: number; tests: number; languages: [string, number][] }
  parts: { name: string; path: string; summary: string; lines: number; files: number; tests: number; uses: string[] }[]
  promises: HandedPromise[]
  /**
   * The questions an owner should have an answer to, and whether a promise about it worked and still counts. `by` are the
   * promises about it, as positions in `promises`; with them the page shows each one and what came out.
   */
  questions: { question: string; answered: boolean; by?: number[] }[]
  /** `replacedBy` is the title of the decision that took the place of this one. */
  decisions: {
    title: string
    date: string
    status: Status
    summary: string
    body: string
    revisit: string
    replacedBy?: string
  }[]
  /**
   * `broken` are places that break it now and were not known. `known` is how many were known when the rule was written
   * down, and `still` how many of those break it now; without it the page says that it does not know.
   */
  rules: {
    title: string
    summary: string
    checks: string[]
    /** Checks that could not be read, so that nothing holds the code against them. */
    unread?: string[]
    broken: string[]
    known: number
    still?: number
  }[]
  /** Promises that were given up, and whether they did not hold when they were last tried. */
  given?: { title: string; date: string; failed: boolean; replaced?: boolean }[]
  /** The last time a person said yes to a whole version, and how much changed since: null when that cannot be told. */
  accepted?: {
    at: number
    by: string
    note: string
    /** Said by the person at the computer this was made on. Otherwise the project's notes say so. */
    here: boolean
    /** A script said it, in this name. */
    script?: boolean
    open: string[]
    files: number | null
    parts: string[]
  } | null
  /** Only when the person chose to include them. */
  risks: { title: string; summary: string }[] | null
  threads: { title: string; summary: string; date: string }[] | null
}

/** What a reader has to be able to tell apart, which is more than the four states: a failure stays one when files move. */
type Group = "fails" | "failed" | "moved" | "unsure" | "noted" | "untried" | "none" | "works"
type Placed = HandedPromise & { id: string; group: Group }
/** What needs a reader's attention comes first, whatever its maker would prefer. */
const ORDER: Group[] = ["fails", "failed", "moved", "unsure", "noted", "untried", "none", "works"]
function groupOf(p: HandedPromise): Group {
  if (p.state === "works" || p.state === "fails") return p.state
  if (p.state === "moved") return p.cases.some((c) => !c.ok) ? "failed" : p.moved.length ? "moved" : "unsure"
  return !clean(p.program).trim() ? "none" : p.note?.trim() === "" ? "untried" : "noted"
}
/** How each group is told in a sentence: what is a link in it, and the rest. */
const SAY: Record<Group, (one: boolean) => [string, string]> = {
  works: () => ["worked", " when last tried"],
  fails: () => ["did not work", " when last tried"],
  failed: (one) => ["did not work", ` when last tried, and it is not known whether ${one ? "it does" : "they do"} now`],
  moved: (one) => [`${one ? "has" : "have"} not been tried`, ` since ${one ? "its" : "their"} own files changed`],
  unsure: (one) => [
    `${one ? "was" : "were"} tried`,
    `, but it cannot be told whether ${one ? "its" : "their"} files changed since`,
  ],
  noted: (one) => [`${one ? "has" : "have"} no result`, " that still counts"],
  untried: (one) => [`${one ? "was" : "were"} never tried`, " on the computer this was made on"],
  none: (one) => [`${one ? "has" : "have"} no program`, ` that tries ${one ? "it" : "them"}`],
}
const SAY_ALL: Record<Group, [string, string]> = {
  works: ["All of them worked", " when last tried"],
  fails: ["None of them worked", " when last tried"],
  failed: ["None of them worked", " when last tried, and it is not known whether they do now"],
  moved: ["None of them has been tried", " since its own files changed"],
  unsure: ["All of them were tried", ", but it cannot be told whether their files changed since"],
  noted: ["None of them has a result", " that still counts"],
  untried: ["None of them was ever tried", " on the computer this was made on"],
  none: ["None of them has a program", " that tries it"],
}
const OPEN = "not-tried"

const text = (html: string) => (html ? `<p dir="auto">${html}</p>` : "")
/**
 * Words out of the notes, set apart from what the page itself says. The first block gives up its own direction: the
 * browser looks past anything that has one, and would draw the line of an Arabic quotation on the wrong side.
 */
const said = (html: string, kind = "") =>
  html &&
  `<blockquote dir="auto"${kind && ` class="${kind}"`}>${html.replace(/^(<(?:p|ul|ol)\b[^>]*?) dir="auto"/, "$1")}</blockquote>`
const section = (id: string, title: string, body: string, kind = "") =>
  body && `<section id="${id}"${kind && ` class="${kind}"`}>\n<h2 class="plain">${title}</h2>\n${body}\n</section>`
const entry = (
  title: string,
  margin: string,
  body: string,
  extra: { id?: string; kind?: string; level?: 3 | 4 } = {},
) => {
  const h = `h${extra.level ?? 3}`
  return `<article class="entry${extra.kind ? ` ${extra.kind}` : ""}"${extra.id ? ` id="${extra.id}"` : ""}>
<${h} dir="auto">${esc(title).trim() || "Without a title"}</${h}>
<div class="margin">${margin}</div>
<div class="text">${body}</div>
</article>`
}

/** A toe of the gecko's foot, three dots that grow. The last one tells four things apart without colour, on paper, and for a reader who
 * sees none: whole, out of line, half and hollow. */
type Shape = HandedPromise["state"]
const ring = '<circle cx="54" cy="22" r="13.3" fill="none" stroke="currentColor" stroke-width="3.4"/>'
const SHAPE: Record<Shape, string> = {
  works: '<circle cx="54" cy="22" r="15"/>',
  fails: '<circle cx="80" cy="27" r="15"/>',
  moved: `${ring}<path d="M54 7a15 15 0 0 0 0 30z"/>`,
  untried: ring,
}
const mark = (s: Shape) =>
  `<svg class="mark${s === "works" ? " fine" : ""}" viewBox="0 0 98 44" fill="currentColor" aria-hidden="true"><circle cx="6" cy="22" r="5"/><circle cx="25" cy="22" r="9"/>${SHAPE[s]}</svg>`

/** The gecko's footprint, the sign of the program that made the page. */
const PRINT = `<svg class="print" viewBox="0 0 83.1 73.2" fill="currentColor" aria-hidden="true"><circle cx="39.7" cy="47.0" r="7.0"/><circle cx="28.8" cy="48.2" r="2.4"/><circle cx="20.7" cy="50.2" r="4.3"/><circle cx="7.9" cy="55.3" r="7.9"/><circle cx="32.1" cy="38.6" r="2.7"/><circle cx="25.4" cy="32.3" r="4.9"/><circle cx="13.2" cy="22.7" r="9.0"/><circle cx="41.3" cy="35.6" r="2.9"/><circle cx="42.9" cy="25.9" r="5.2"/><circle cx="45.7" cy="9.7" r="9.7"/><circle cx="49.7" cy="41.3" r="2.9"/><circle cx="58.4" cy="37.4" r="5.1"/><circle cx="73.7" cy="32.4" r="9.4"/><circle cx="49.8" cy="51.5" r="2.4"/><circle cx="56.8" cy="56.0" r="4.3"/><circle cx="67.0" cy="65.3" r="7.9"/></svg>`

/** What the margin says about a promise: the first thing about it that is certain. */
function outcome(p: Placed): string {
  const at = moment(p.at)
  const on = at && ` on ${at}`
  const files = p.moved.map((f) => `<bdi>${esc(f)}</bdi>`)
  const since = files.length
    ? `Not tried since ${series(files, 3, files.length === 4 ? "other file" : "other files")} changed`
    : "It cannot be told whether its files changed since"
  const line = (shape: Shape, words: string) => `<p>${mark(shape)}${words}</p>`
  const wrong = `<p class="wrong">${mark("fails")}Did not work when tried${on}</p>`
  switch (p.group) {
    case "works":
      return line("works", `Worked when tried${on}`)
    case "fails":
      return wrong
    case "failed":
      return `${wrong}<p>${since}</p>`
    case "moved":
      return line("moved", since)
    case "unsure":
      return line("moved", `${since} it was tried`)
    case "noted":
      return line("untried", "No result that still counts")
    case "untried":
      return line("untried", "Never tried on the computer this was made on")
    case "none":
      return line("untried", "No program tries it")
  }
}

function promise(p: Placed): string {
  const body = [said(text(inline(p.why)))]
  const at = moment(p.at)
  const wrong = p.cases.some((c) => !c.ok)
  if ((p.group === "moved" || p.group === "unsure") && (at || p.cases.length))
    body.push(
      `<p>It ${p.cases.length ? "worked" : "was last tried"}${at && ` on ${at}`}${p.group === "moved" ? ", before that change" : ""}.</p>`,
    )
  // For the other groups the margin has said the same already.
  if (p.note?.trim() && p.group !== "none" && (p.state !== "moved" || p.moved.length))
    body.push(`<p>The record of what was run says:</p>`, said(text(esc(p.note))))
  else if (p.group === "noted")
    body.push(
      "<p>It was never tried on the computer this was made on, or could not be tried there, or its wording or its program changed after it was tried. The record given to this page does not say which.</p>",
    )
  if (p.cases.length) body.push(answers(p.cases))
  else if (p.state === "works" || p.state === "fails") body.push("<p>What exactly was tried was not recorded.</p>")
  // What changed beside its own files gives no reason to doubt it by itself, and is not kept quiet.
  const near = p.connected ?? []
  if (p.state === "works" && (near.length || p.others)) {
    const names = near.slice(0, 4).map((f) => `<code>${esc(f)}</code>`)
    const said = near.length
      ? `Since it was tried, ${series(names, 4)}${near.length > 4 ? ` and ${count(near.length - 4, "more file")}` : ""} changed, which its own files are connected with.`
      : ""
    const rest = p.others
      ? `${near.length ? `${Word(p.others)} more` : `Since it was tried, ${word(p.others)} other`} ${p.others === 1 ? "file" : "files"} changed that no connection to it is known of.`
      : ""
    body.push(`<p>${[said, rest].filter(Boolean).join(" ")}</p>`)
  }
  const agreed = moment(p.agreed)
  if (p.lapsed && p.cases.length)
    body.push(
      "<p>The owner once called other answers right, or these from another program or for a promise in other words. They have not said so about these.</p>",
    )
  else if (agreed && wrong)
    body.push(
      `<p>The owner said on ${agreed} that these answers are right, although the program that tries the promise says that they are not. One of the two is wrong, so ask the owner.</p>`,
    )
  else if (agreed) body.push(`<p>The owner called these answers right on ${agreed}.</p>`)
  else if (p.cases.length) body.push(`<p class="quiet">The owner has not said whether these answers are right.</p>`)
  if (p.touches?.trim())
    body.push("<p>The program reaches further than a temporary folder:</p>", said(text(esc(p.touches))))
  const program = clean(p.program).trim()
  const lines = p.program.trimEnd().split(/\r\n?|\n/).length
  if (!program)
    body.push(
      p.group === "none"
        ? "<p>Nothing tries this promise, so there is no result to show.</p>"
        : `<p class="quiet">The program that tried it is not in this document.</p>`,
    )
  const box = program
    ? `<details><summary>The program that tries it, ${count(lines, "line")}</summary>
<pre dir="ltr"><code>${numbered(p.program.trimEnd())}</code></pre></details>`
    : ""
  const core = `<div class="core">${body.filter(Boolean).join("\n")}</div>`
  return entry(p.title, outcome(p), `${core}\n${box}`, { id: p.id, kind: "long" })
}

/** What was tried and what came out, beside what came out before the work where that is known and was different. */
function answers(cases: Tried[]): string {
  const compare = cases.some((c) => c.before !== undefined && c.before !== c.got)
  const head = ["What was tried", ...(compare ? ["Before the work", "Now"] : ["What came out"])]
  const rows = cases.map((c) => {
    const bad = c.ok ? "" : `<span class="wrong">${mark("fails")}Not as agreed</span>`
    const was = compare ? `<td class="was"><bdi>${esc(c.before ?? "")}</bdi></td>` : ""
    return `<tr><td><bdi>${esc(c.tried)}</bdi></td>${was}<td><bdi>${esc(c.got)}</bdi>${bad}</td></tr>`
  })
  return `<table${compare ? ' class="three"' : ""}>
<thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead>
<tbody>${rows.join("\n")}</tbody>
</table>`
}

/** Who said yes to a whole version, when, and how much has changed since. */
function accepted(a: NonNullable<HandoverData["accepted"]>): string {
  const name = a.here ? bdi(a.by) : a.by ? `“${bdi(quoted(a.by))}”` : "Somebody"
  const who = !a.here ? name : a.by && a.by !== "The owner" ? `The owner, ${name},` : "The owner"
  const how = a.script ? ". A script said so in that name" : a.here ? "" : ", as the project’s notes say"
  const out = [`<p>${who} accepted a version of the software on ${moment(a.at)}${how}.</p>`]
  if (a.note.trim()) out.push(said(text(inline(a.note))))
  if (a.open.length)
    out.push(
      `<p>At that moment these were not kept, or had not been tried:</p>`,
      said(`<ul dir="auto">${a.open.map((t) => `<li>${bdi(t)}</li>`).join("")}</ul>`),
    )
  const parts = a.parts.length ? `, in ${series(a.parts.slice(0, 6).map(bdi), 6)}` : ""
  out.push(
    a.files === null
      ? "<p>What changed since then cannot be told on the computer this was made on.</p>"
      : a.files
        ? `<p>${Word(a.files)} ${a.files === 1 ? "file has" : "files have"} changed since${parts}.</p>`
        : "<p>Nothing that matters to what it does has changed since.</p>",
  )
  return out.join("\n")
}

type Behind = { question: string; by: Placed[] | null; answered: boolean }
/** The first thing anybody reads: how things stand, in sentences and not in figures. */
function standing(d: HandoverData, of: Record<Group, Placed[]>, questions: Behind[]): string {
  const n = d.promises.length
  const to = (g: Group, words: string) =>
    `<a href="#${of[g][0].id}"${g === "fails" || g === "failed" ? ' class="wrong"' : ""}>${words}</a>`
  const [w, f] = [of.works.length, of.fails.length]
  const say: string[] = []
  if (!n)
    say.push(
      "No promises are written down for this product, so this document cannot say whether it does what it should.",
    )
  else if (n === 1) say.push("One promise is written down for this product: a thing it must do.")
  else say.push(`${Word(n)} promises are written down for this product: things it must do.`)
  if (w && f) say.push(`When last tried, ${to("works", `${word(w)} worked`)} and ${to("fails", `${word(f)} did not`)}.`)
  for (const g of ["works", ...ORDER.slice(0, -1)] as Group[]) {
    const k = of[g].length
    if (!k || (w && f && (g === "works" || g === "fails"))) continue
    const more = g === "failed" && (w || f) ? " more" : ""
    const [linked, rest] = SAY[g](k === 1)
    if (n === 1) say.push(`It ${to(g, linked)}${rest}.`)
    else if (k === n) say.push(`${to(g, SAY_ALL[g][0])}${SAY_ALL[g][1]}.`)
    else say.push(`${to(g, `${Word(k)}${more} ${linked}`)}${rest}.`)
  }
  const later = [...of.works, ...of.fails].filter((p) => p.note?.trim()).length
  if (later) say.push(n === 1 ? "A later try gave no result." : `A later try of ${word(later)} of them gave no result.`)
  const open = questions.filter((q) => !q.answered).length
  if (open && n)
    say.push(
      `${Word(open)} ${open === 1 ? "question" : "questions"} an owner should be able to answer ${open === 1 ? "has" : "have"} <a href="#${OPEN}">no answer in this document</a>.`,
    )
  const broken = d.rules.filter((r) => r.broken.length).length
  if (broken)
    say.push(
      `The code breaks <a class="wrong" href="#rules">${word(broken)} of ${d.rules.length === 1 ? "its rules" : `its ${word(d.rules.length)} rules`}</a>.`,
    )
  const old = d.rules.filter((r) => !r.broken.length && (r.still ?? 0) > 0).length
  if (old)
    say.push(
      `In places that were known before, the code still breaks <a href="#rules">${word(old)} ${broken ? "more" : old === 1 ? "rule" : "rules"}</a>.`,
    )
  const unclear = d.rules.filter((r) => !r.broken.length && r.known > 0 && r.still === undefined).length
  if (unclear)
    say.push(
      `<a href="#rules">${Word(unclear)} ${unclear === 1 ? "rule" : "rules"}</a> ${unclear === 1 ? "was" : "were"} broken in places when written down, and this document cannot say whether ${unclear === 1 ? "it still is" : "they still are"}.`,
    )
  return say.join(" ")
}

function facts(d: HandoverData): string {
  const rows: [string, string][] = [["Made on", moment(d.at) || "a date that was not recorded"]]
  if (d.commit) rows.push(["Commit", `<code>${esc(d.commit.slice(0, 12))}</code>`])
  else rows.push(["Commit", "None. The project was not in git, or nothing was committed yet."])
  if (d.branch) rows.push(["Branch", bdi(d.branch)])
  if (d.commit || d.uncommitted)
    rows.push(["Not committed", d.uncommitted ? count(d.uncommitted, "changed file") : "No changed files"])
  return `<dl class="facts">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>`
}

/** A question, and for each promise about it what came out. An answer is only as good as the result behind it. */
function asked(q: Behind): string {
  if (!q.by) {
    const words = q.answered
      ? "A promise about this worked when last tried."
      : "There is no promise about this that worked and still counts. Ask the owner."
    return `<li>${inline(q.question)}<p>${words}</p></li>`
  }
  const rows = q.by.slice(0, 10).map((p) => {
    const words = SAY[p.group](true).join("")
    const bad = p.group === "fails" || p.group === "failed"
    return `<li><a href="#${p.id}">${bdi(p.title)}</a> ${bad ? `<span class="wrong">${words}</span>` : words}</li>`
  })
  if (q.by.length > 10) rows.push(`<li>and ${num(q.by.length - 10)} more</li>`)
  return `<li>${inline(q.question)}<ul>${rows.join("")}</ul></li>`
}

function untried(d: HandoverData, of: Record<Group, Placed[]>, questions: Behind[]): string {
  const names = (list: Placed[]) =>
    series(
      list.map((p) => `<a href="#${p.id}">${bdi(p.title)}</a>`),
      10,
    )
  const out = [
    d.promises.length
      ? `<p>This document only knows about what is listed under <a href="#promises">What it promises</a>. Anything else the product does was not tried here.</p>`
      : `<p>Nothing was tried, because there are no promises to try. That is a gap in what is written down. It does not mean that the product fails.</p>`,
  ]
  const lists: [Group, string][] = [
    ["none", "No program tries this:"],
    ["untried", "Never tried on the computer this was made on:"],
    ["noted", "No result that still counts:"],
    ["failed", "Did not work, and not known whether that is still so:"],
    ["moved", "Not tried again after a change to their own files:"],
    ["unsure", "Tried, but it cannot be told whether their files changed since:"],
  ]
  for (const [g, words] of lists) if (of[g].length) out.push(`<p>${words} ${names(of[g])}.</p>`)
  if (questions.length) {
    // One list for those that nothing here is about, instead of the same sentence under each.
    const silent = questions.filter((q) => q.by?.length === 0)
    const told = questions.filter((q) => q.by?.length !== 0).sort((a, b) => Number(a.answered) - Number(b.answered))
    if (silent.length)
      out.push(
        `<p>No promise is about ${silent.length === 1 ? "this question, which an owner should be able to answer. Ask them" : "these questions, which an owner should be able to answer. Ask them"}:</p><ul>${silent.map((q) => `<li>${inline(q.question)}</li>`).join("\n")}</ul>`,
      )
    if (told.length)
      out.push(
        `<p>${silent.length ? "About other" : "About the"} questions an owner should be able to answer, this is what came out:</p><ul>${told.map(asked).join("\n")}</ul>`,
      )
  }
  if (d.uncommitted)
    out.push(
      d.commit
        ? `<p>${Word(d.uncommitted)} changed ${d.uncommitted === 1 ? "file was" : "files were"} not committed when this was made. Whoever takes the commit named above gets the project without ${d.uncommitted === 1 ? "that change" : "those changes"}, and it may behave differently.</p>`
        : `<p>${Word(d.uncommitted)} ${d.uncommitted === 1 ? "file was" : "files were"} not committed when this was made.</p>`,
    )
  return `<div class="plain">${out.join("\n")}</div>`
}

function decisions(d: HandoverData): string {
  const placed = d.decisions.map((x, i) => ({ ...x, id: `decision-${i + 1}` }))
  const by = new Map(placed.map((x) => [x.title, x.id]))
  const show = (x: (typeof placed)[number], level: 3 | 4) => {
    const past = x.status === "superseded"
    const heir = x.replacedBy && x.replacedBy !== x.title ? x.replacedBy : ""
    const name = by.has(heir) ? `<a href="#${by.get(heir)}">${bdi(heir)}</a>` : bdi(heir)
    const stand = {
      active: "",
      proposed: "Proposed, not decided",
      done: "Carried out",
      superseded: heir ? `Replaced by ${name}` : "Replaced by a later decision",
    }[x.status]
    const margin = `<p>${x.date.trim() ? day(x.date) : "No date noted"}</p>${stand && `<p>${stand}</p>`}`
    const body = [said([text(inline(x.summary)), markdown(x.body)].filter(Boolean).join("\n"))]
    // What would reopen it only matters while it holds.
    if (x.revisit.trim() && !past) body.push("<p>Worth reopening when:</p>", said(text(inline(x.revisit))))
    const kind = [past && "past", x.body.length > 300 && "long"].filter(Boolean).join(" ")
    return entry(x.title, margin, body.filter(Boolean).join("\n"), { id: x.id, kind, level })
  }
  const apart = (title: string, words: string, status: Status) => {
    const list = placed.filter((x) => x.status === status)
    return list.length
      ? [`<h3 class="part plain">${title}</h3>\n<p class="plain">${words}</p>`, ...list.map((x) => show(x, 4))]
      : []
  }
  const now = placed.filter(holds).map((x) => show(x, 3))
  if (!now.length)
    now.push(
      `<p class="plain">${placed.length ? "Nothing that is written down here is in force." : "No decisions are written down."} Ask the owner why the product is built the way it is.</p>`,
    )
  return [
    ...now,
    ...apart("Proposed", "Nobody has decided these yet.", "proposed"),
    ...apart(
      "No longer in force",
      "Later decisions took the place of these. They show how the product got here, and do not describe it now.",
      "superseded",
    ),
  ].join("\n")
}
const holds = (x: { status: Status }) => x.status === "active" || x.status === "done"

function rule(r: HandoverData["rules"][number]): string {
  const still = r.known > 0 ? r.still : 0
  const margin = r.broken.length
    ? `<p class="wrong">${mark("fails")}The code breaks it in ${word(r.broken.length)} ${r.broken.length === 1 ? "place" : "places"}</p>`
    : !r.checks.length
      ? `<p>${r.unread?.length ? `${mark("moved")}Could not be read, so nothing checks it` : "No program checks this one"}</p>`
      : still === 0
        ? `<p>${mark("works")}The code kept it when this was made</p>`
        : still === undefined
          ? `<p>${mark("moved")}The code broke it nowhere new when this was made</p>`
          : `<p>${mark("moved")}The code still breaks it in ${count(still, "place")} known before</p>`
  const body = [said(text(inline(r.summary)))]
  if (r.checks.length)
    body.push(`<p>Checked against the code as:</p><pre dir="ltr"><code>${r.checks.map(code).join("\n")}</code></pre>`)
  if (r.unread?.length)
    body.push(
      `<p>This was meant to be checked and could not be read:</p><pre dir="ltr"><code>${r.unread.map(code).join("\n")}</code></pre>`,
    )
  if (r.broken.length) {
    const rest = r.broken.length - 20
    const rows = r.broken.slice(0, 20).map((b) => `<li dir="auto">${esc(b)}</li>`)
    if (rest > 0) rows.push(`<li>and ${count(rest, "more place")}</li>`)
    body.push(`<p>Broken here:</p><ul>${rows.join("")}</ul>`)
  }
  if (r.known > 0) {
    const now =
      still === undefined
        ? "This document cannot say whether that is still so, and does not count them above."
        : still === 0
          ? `${r.known === 1 ? "It no longer does" : "None of them does now"}.`
          : `${still < r.known ? `${Word(still)} of them still ${still === 1 ? "does" : "do"}` : r.known === 1 ? "It still does" : "All of them still do"}.`
    body.push(`<p>${Word(r.known)} ${r.known === 1 ? "place" : "places"} broke it when it was written down. ${now}</p>`)
  }
  return entry(r.title, margin, body.filter(Boolean).join("\n"))
}

function parts(d: HandoverData): string {
  const ids = new Map<string, string>()
  d.parts.forEach((p, i) => {
    for (const k of [p.path, p.name]) if (k && !ids.has(k)) ids.set(k, `part-${i + 1}`)
  })
  const uses = (u: string) => (ids.has(u) ? `<a href="#${ids.get(u)}">${bdi(u)}</a>` : bdi(u))
  return d.parts
    .map((p, i) => {
      const size = [
        `${count(p.lines, "line")} in ${count(p.files, "file")}`,
        p.tests ? count(p.tests, "test file") : "no test files",
      ]
      const body = [
        p.summary.trim()
          ? said(text(inline(p.summary)))
          : `<p class="quiet">What it is for has not been written down.</p>`,
        p.uses.length ? `<p>Uses ${series(p.uses.map(uses), 12)}.</p>` : "",
      ]
      const place = p.path && p.path !== p.name ? `<p><code>${esc(p.path)}</code></p>` : ""
      return entry(p.name, `${place}<p>${size.join(", ")}</p>`, body.filter(Boolean).join("\n"), {
        id: `part-${i + 1}`,
      })
    })
    .join("\n")
}

function outlook(d: HandoverData): string {
  const line = (words: string) => `<p class="plain">${words}</p>`
  if (!d.risks && !d.threads) return line("The owner left the known risks and the open work out of this document.")
  const out: string[] = []
  if (!d.risks) out.push(line("The owner left the known risks out of this document."))
  else if (!d.risks.length) out.push(line("No risks are written down, which is not the same as there being none."))
  else out.push(...d.risks.map((r) => entry(r.title, "<p>Risk</p>", said(text(inline(r.summary))))))
  if (!d.threads) out.push(line("The owner left the open work out of this document."))
  else if (!d.threads.length) out.push(line("No open work is written down."))
  else
    out.push(
      ...d.threads.map((t) =>
        entry(
          t.title,
          `<p>Open work</p>${t.date.trim() && `<p>Noted on ${day(t.date.trim())}</p>`}`,
          said(text(inline(t.summary))),
        ),
      ),
    )
  return out.join("\n")
}

/** For the reader who is going to check: what the words mean, and what the page rests on. */
function method(d: HandoverData, of: Record<Group, Placed[]>): string {
  const terms: [Group[], string, string][] = [
    [
      ["works"],
      "Worked when tried",
      "The program ran to its end and every answer was the one that was promised. It says nothing about cases that are not in the table.",
    ],
    [["fails", "failed"], "Did not work when tried", "At least one answer was not the one that was promised."],
    [
      ["moved", "failed"],
      "Not tried since a file changed",
      "There is an earlier result, but the promise’s own files have changed after it.",
    ],
    [
      ["unsure"],
      "It cannot be told whether its files changed",
      "There is an earlier result, but the version of the project it was taken on can no longer be compared.",
    ],
    [
      ["noted"],
      "No result that still counts",
      "It could not be tried, or its wording or its program changed after it was tried. An older result, good or bad, is then no longer about this promise.",
    ],
    [
      ["untried"],
      "Never tried on the computer this was made on",
      "There is a program, and it has not been run there. It may have been tried somewhere else.",
    ],
    [["none"], "No program tries it", "It is written down as a promise, and nothing more than that."],
  ]
  const used = terms.filter(([groups]) => groups.some((g) => of[g].length))
  return `<div class="plain">
<p>A program put this page together from the project’s notes and from its record of what was run. Titles, and text beside a line, are the words of the owner and of the owner’s tools. The tables show what the programs under the promises printed. The page itself runs nothing and loads nothing.</p>
<p>To check a promise yourself, ${d.commit ? `take commit <code>${esc(d.commit)}</code>` : "ask for a copy of the project"}, read the program under the promise before you run it, and run it with the project as the current folder.</p>${d.commit ? "\n<p>Files that git is told to ignore, often passwords and local settings, are not in a commit and are not counted here. Ask the owner which of them the product needs.</p>" : ""}
<p>Times are those of the maker’s computer, which was at ${offset(d.at)} when this was made.</p>
${used.length ? `<dl class="terms">${used.map(([, k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("\n")}</dl>\n` : ""}</div>`
}

/** The first paragraph of the overview says what the product is, if it is short enough to stand under the name. */
function introduce(overview: string): { lead: string; rest: string } {
  const [first = "", ...rest] = clean(overview)
    .trim()
    .split(/\n\s*\n/)
  const usable = first.length <= 280 && !/^\s*(?:[#>|~`+*-]|\d+[.)])(?!\*)/m.test(first)
  return usable ? { lead: first, rest: rest.join("\n\n") } : { lead: "", rest: overview }
}

/** What it is written in, with shares: whoever has to hire for it must not take one stray file for a third of the code. */
function written(languages: [string, number][]): string {
  const all = languages.filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])
  const total = all.reduce((sum, [, n]) => sum + n, 0)
  if (all.length < 2) return all.length ? `, all ${bdi(all[0][0])}` : ""
  const large = all.filter(([, n], i) => i === 0 || n / total >= 0.1)
  const small = all.slice(large.length).map(([l]) => bdi(l))
  const share = (n: number) => (n / total > 0.99 ? "more than 99%" : `${Math.round((n / total) * 100)}%`)
  const shown = large.map(([l, n]) => `${bdi(l)} ${share(n)}`)
  if (small.length) shown.push(`a little ${series(small.length > 3 ? [...small.slice(0, 3), "others"] : small)}`)
  return `: ${shown.length > 1 && small.length > 1 ? shown.join(", ") : series(shown)}`
}

/** One self-contained HTML page. */
export function handover(d: HandoverData): string {
  const placed = d.promises.map((p) => ({ ...p, id: "", group: groupOf(p) }))
  const sorted: Placed[] = ORDER.flatMap((g) => placed.filter((p) => p.group === g))
  sorted.forEach((p, i) => (p.id = `promise-${i + 1}`))
  const of = Object.fromEntries(ORDER.map((g) => [g, sorted.filter((p) => p.group === g)])) as Record<Group, Placed[]>
  const questions = d.questions.map(({ question, answered, by }): Behind => {
    const about = by?.map((i) => placed[i]).filter((p) => p !== undefined) ?? null
    return {
      question,
      by: about,
      answered: about ? about.some((p) => p.group === "works") : answered && of.works.length > 0,
    }
  })
  const { lead, rest } = introduce(d.overview)

  const about = [said(markdown(rest))]
  if (d.stats.files) {
    about.push(
      `<p>The code is ${count(d.stats.lines, "line")} in ${count(d.stats.files, "source file")}${written(d.stats.languages)}. ${d.stats.tests ? `${count(d.stats.tests, "test file")} ${d.stats.tests === 1 ? "comes" : "come"} on top of that.` : "There are no test files."}</p>`,
    )
  } else about.push("<p>No source code was found in the project.</p>")

  const tried = d.promises.length - of.none.length
  const programs =
    tried === d.promises.length
      ? "Each promise comes with a program that tries it."
      : tried
        ? `${Word(tried)} of the ${word(d.promises.length)} promises ${tried === 1 ? "comes with a program that tries it" : "come with a program that tries them"}.`
        : "No program tries any of these promises."
  const first = of.fails.length + of.failed.length ? " What did not work comes first." : ""
  const given = (d.given ?? []).map(
    (g) =>
      `<li>${bdi(g.title)}, ${g.replaced ? "replaced by another promise" : "given up"} on ${day(g.date)}${g.failed ? `. <span class="wrong">It did not work when it was last tried.</span>` : ""}</li>`,
  )
  const promises = d.promises.length
    ? `<p class="plain">${programs} A result belongs to the moment it was taken and to the answers shown with it. Where the owner has said that the answers are right, that is the owner’s word and not a result.${first}</p>\n${sorted.map(promise).join("\n")}${given.length ? `\n<div class="plain"><p>No longer promised:</p><ul>${given.join("")}</ul></div>` : ""}`
    : given.length
      ? `<div class="plain"><p>Nothing is promised now. No longer promised:</p><ul>${given.join("")}</ul></div>`
      : ""
  const none = (words: string) => `<p class="plain">${words}</p>`
  const sections: [id: string, title: string, short: string, html: string][] = [
    ["about", "What this is", "", `<div class="plain">${about.filter(Boolean).join("\n")}</div>`],
    ["accepted", "What was accepted", "", d.accepted ? `<div class="plain">${accepted(d.accepted)}</div>` : ""],
    [OPEN, "What was not tried", "", untried(d, of, questions)],
    ["promises", "What it promises", num(d.promises.length), promises],
    ["decisions", "What was decided, and why", num(d.decisions.filter(holds).length), decisions(d)],
    [
      "rules",
      "Rules for the code",
      num(d.rules.length),
      d.rules.map(rule).join("\n") || none("No rules are written down for the code."),
    ],
    ["parts", "What it is made of", num(d.parts.length), parts(d)],
    ["outlook", "Risks and open work", "", outlook(d)],
    ["method", "How to read and check this", "", method(d, of)],
  ]
  const present = sections.filter(([, , , html]) => html)
  const contents = present
    .map(
      ([id, title, n]) =>
        `<li><a href="#${id}">${title}</a>${n && n !== "0" ? ` <span class="quiet">(${n})</span>` : ""}</li>`,
    )
    .join("")

  const name = clean(d.project).trim() || "Unnamed project"
  const hash = createHash("sha256").update(STYLE).digest("base64")
  // The style is allowed by its hash and not by its place: a note that got a style into the page after all could
  // otherwise hide the promises that failed.
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'sha256-${hash}'; font-src data:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
<title>${esc(name.replace(/\s+/g, " "))}: handover</title>
<style>${STYLE}</style>
</head>
<body>
<header class="head">
<div class="words">
${PRINT}
<h1 dir="auto">${esc(name)}</h1>
${lead && `${said(text(inline(lead)), "lead")}\n<p class="source quiet">Quoted from the project’s notes, like every title and all text beside a line. The rest was written by the program that made this page.</p>`}
<p class="standing">${standing(d, of, questions)}</p>
<p class="limits">The checks in this document were written and run by the maker’s own tools, on the maker’s computer, and are not an audit.${lead ? "" : " Titles, and text beside a line, are quoted from the project’s notes."}</p>
</div>
${facts(d)}
<nav aria-label="Contents"><p class="quiet">Contents</p><ul>${contents}</ul></nav>
</header>
<main>
${present.map(([id, title, , html]) => section(id, title, html, id === "parts" ? "tight" : "")).join("\n")}
</main>
</body>
</html>
`
}
