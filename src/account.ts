// The account of a project: what it must do, what came out when that was tried, and what waits for the person.
import { mkdirSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { git } from "./git.ts"
import { credentials } from "./guard.ts"
import { handover, type HandedPromise } from "./handover.ts"
import { QUESTIONS, slug, type Entry } from "./notebook.ts"
import type { Project } from "./project.ts"
import { since } from "./since.ts"
import { broken as isBroken, counts, failed, type Standing, type Trials } from "./trials.ts"

type Known = { project: Project; trials: Trials }

/** What needs the person first: broken, then answers that are not what they agreed to, then what is out of date. */
const order = (s: Standing) =>
  s.state === "fails"
    ? 0
    : failed(s)
      ? 1
      : s.state === "stuck"
        ? 2
        : s.lapsed
          ? 3
          : s.state === "moved"
            ? 4
            : s.state === "untried"
              ? 5
              : s.agreed
                ? 7
                : 6

const rank = { active: 0, proposed: 1, done: 2, superseded: 3 }

export async function account({ project, trials }: Known) {
  const { notebook } = project
  const all = notebook.list("promise")
  const standing = await trials.standing(all)
  const promises = all
    .map((e) => {
      const { id, title, summary, paths, status, touches, covers, updated } = e
      const about = { id, title, summary, paths, status, updated, touches: touches ?? null, covers: covers ?? null }
      // How much changed since is told, and by name what is connected. The whole list can be a project long.
      const { changed: _, ...known } = standing.get(id)!
      return { ...about, ...known }
    })
    .sort((a, b) => rank[a.status] - rank[b.status] || order(a) - order(b) || (b.at ?? 0) - (a.at ?? 0))
  const asked = promises.filter((p) => p.status === "active" || (p.status === "proposed" && p.cases.length > 0))
  const beside = trials.beside
  const moved = await since(project, trials)
  return {
    since: {
      ...moved,
      changes: moved.changes && moved.changes.slice(0, 200),
      unread: project.unreadable().map((u) => u.entry.title),
      files: moved.changes?.filter((c) => counts(c.file)).length ?? null,
    },
    promises,
    damaged: notebook.damaged(),
    questions: Object.entries(QUESTIONS).map(([key, question]) => ({
      key,
      question,
      by: asked.filter((p) => p.covers === key).map((p) => p.id),
      beside: beside.includes(key),
    })),
    open: notebook
      .list("thread")
      .filter((e) => e.status === "active")
      .sort((a, b) => b.updated.localeCompare(a.updated))
      .map(({ id, title, summary, updated }) => ({ id, title, summary, updated })),
    proposed: notebook
      .list("decision")
      .filter((e) => e.status === "proposed")
      .map(({ id, title, summary, updated }) => ({ id, title, summary, updated })),
  }
}

/** What a reader copies from the page: a quotation mark is one there, and not &quot;. */
const raw = (html: string) =>
  html.replace(/&(amp|lt|gt|quot|#39);/g, (_, n: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[n]!)
/** Writes the page that can be given to somebody else, and says where it is. */
export async function page({ project, trials }: Known, include: { risks: boolean; threads: boolean }) {
  const { notebook, root } = project
  // A page that leaves something out without a word would be worse than none.
  const damaged = notebook.damaged()
  if (damaged.length)
    return {
      error: `Not written: ${damaged.slice(0, 5).join(", ")} in the notebook can't be read, so the page would leave something out. Repair ${damaged.length === 1 ? "it" : "them"} first.`,
    }
  const live = (kind: Entry["kind"]) => notebook.list(kind).filter((e) => e.status === "active")
  const map = await project.map()
  const [broken, excused] = [await project.broken(), await project.excused()]
  const all = notebook.list("promise")
  const kept = all.filter((e) => e.status === "active")
  const standing = await trials.standing(all)
  const unread = project.unreadable()
  const run = (...args: string[]) =>
    git(root, args).then(
      (s) => s.trim(),
      () => "",
    )
  const [commit, branch, status] = await Promise.all([
    run("rev-parse", "HEAD"),
    run("branch", "--show-current"),
    run("status", "--porcelain", "--untracked-files=all"),
  ])
  const told = (e: Entry): HandedPromise => {
    const s = standing.get(e.id)!
    const { at, before, agreed, lapsed, moved, connected, others, note } = s
    // For the reader both are the same: there is no answer that counts, and the note says why.
    const state = s.state === "stuck" ? "untried" : s.state
    const cases =
      s.state === "stuck" ? [] : s.cases.map((c) => ({ ...c, before: before?.find((b) => b.tried === c.tried)?.got }))
    return {
      title: e.title,
      why: e.summary === e.title ? "" : e.summary,
      state,
      at,
      cases,
      agreed,
      moved,
      connected,
      others,
      lapsed: lapsed !== "",
      note,
      touches: e.touches ?? null,
      program: notebook.program(e)?.text ?? "",
    }
  }
  const promises = kept.map(told)
  const moves = await since(project, trials)
  const covered = new Set(kept.filter((e) => standing.get(e.id)!.state === "works").map((e) => e.covers))
  const successor = (e: Entry) => notebook.list("decision").find((d) => d.supersedes === e.id)?.title
  const names = new Map(map.areas.map((a) => [a.id, a.name]))
  const html = handover({
    project: path.basename(root),
    at: Date.now(),
    commit: commit || null,
    branch: branch || null,
    uncommitted: status ? status.split("\n").length : 0,
    overview: notebook.overview(),
    stats: map.stats,
    parts: map.areas
      .filter((a) => a.kind !== "rest" && a.kind !== "loose")
      .map((a) => ({
        name: a.name,
        path: a.path,
        summary: a.summary,
        lines: a.lines,
        files: a.fileCount,
        tests: a.tests,
        uses: map.links.filter((l) => l.from === a.id).map((l) => names.get(l.to) ?? l.to),
      })),
    promises,
    // Given up, or replaced while it did not hold: neither may be missing without a word.
    given: all
      .filter((e) => e.status === "done" || (e.status === "superseded" && isBroken(standing.get(e.id)!)))
      .map((e) => ({
        title: e.title,
        date: e.updated,
        failed: isBroken(standing.get(e.id)!),
        replaced: e.status === "superseded",
      })),
    accepted: moves.yes && {
      at: moves.yes.at,
      by: moves.yes.by,
      note: moves.yes.note,
      here: moves.mine,
      script: moves.yes.script ?? false,
      open: moves.yes.open ?? [],
      files: moves.changes?.filter((c) => counts(c.file)).length ?? null,
      parts: moves.parts.map((p) => p.name),
    },
    questions: Object.entries(QUESTIONS)
      .filter(([k]) => !trials.beside.includes(k))
      .map(([k, question]) => ({
        question,
        answered: covered.has(k as keyof typeof QUESTIONS),
        by: kept.flatMap((e, i) => (e.covers === k ? [i] : [])),
      })),
    decisions: notebook
      .list("decision")
      .filter((e) => e.status !== "proposed")
      .map((e) => ({
        title: e.title,
        date: e.created,
        status: e.status,
        summary: e.summary,
        body: e.body,
        revisit: e.revisit ?? "",
        ...(successor(e) ? { replacedBy: successor(e) } : {}),
      })),
    rules: live("rule").map((e) => ({
      title: e.title,
      summary: e.summary,
      checks: (e.check ?? []).filter((c) => !unread.some((u) => u.entry.id === e.id && u.check === c)),
      unread: unread.filter((u) => u.entry.id === e.id).map((u) => u.check),
      broken: broken.filter((b) => b.id === e.id).map((b) => `${b.file} ${b.what}`),
      known: e.known?.length ?? 0,
      still: excused.get(e.id) ?? 0,
    })),
    risks: include.risks
      ? [
          ...live("risk").map(({ title, summary }) => ({ title, summary })),
          // Tried, not so, and not promised: a risk by any other name.
          ...all
            .filter((e) => e.status === "proposed" && failed(standing.get(e.id)!))
            .map((e) => ({ title: e.title, summary: "This was tried and is not so. Nobody has promised it." })),
        ]
      : null,
    threads: include.threads
      ? live("thread").map(({ title, summary, updated }) => ({ title, summary, date: updated }))
      : null,
  })
    // Where things are on this computer is nobody else's business.
    .replaceAll(root, path.basename(root))
    .replaceAll(homedir(), "~")
  const [leak] = credentials(raw(html), true)
  if (leak) {
    const all = (e: Entry) => [e.title, e.summary, e.body, notebook.program(e)?.text].join("\n")
    const where = notebook.list().find((e) => credentials(all(e), true).some((c) => c.what === leak.what))
    return {
      error: `Not written: ${where ? `the note "${where.title}"` : "a note, or what came out of a trial,"} contains what looks like a live credential (${leak.what}).`,
    }
  }
  const dir = path.join(notebook.cacheDir, "handover")
  mkdirSync(dir, { recursive: true })
  const day = new Date().toLocaleDateString("sv")
  const file = path.join(dir, `${slug(path.basename(root))}-${day}.html`)
  writeFileSync(file, html)
  return { file }
}
