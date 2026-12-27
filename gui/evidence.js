// The pill above the composer: what was changed in this conversation, and what has been seen to work since.
const ui = require("@opencode/ui")
const { openable } = require("./state")
const { T, N } = require("./words")

const LOOK = {
  untried: { icon: "circle-exclamation", tone: "warning" },
  builds: { icon: "circle-exclamation", tone: "warning" },
  tried: { icon: "circle-check", tone: "success" },
  tested: { icon: "circle-check", tone: "success" },
  /** Nothing to do about it, and nothing to be sure of either. */
  held: { icon: "circle-check", tone: undefined },
  failing: { icon: "circle-x", tone: "danger" },
  breaking: { icon: "circle-x", tone: "danger" },
}
const short = (c, max = 34) => (c.length > max ? `${c.slice(0, max - 1)}…` : c)

/** The promises that the changes can affect: not kept, not possible to try, and not tried with the changes in place. */
function promised(e) {
  const all = e.promises || []
  const broken = all.filter((p) => p.failed || p.state === "stuck")
  const lapsed = all
    .filter((p) => !broken.includes(p) && p.lapsed)
    .sort((a, b) => Number(a.lapsed === "program") - Number(b.lapsed === "program"))
  const fine = all.filter((p) => !broken.includes(p) && !p.lapsed && !p.fresh)
  // `held`: worked with all of these changes in place. Something else in the project changed after that.
  return { all, broken, lapsed, due: fine.filter((p) => !p.held), held: fine.filter((p) => p.held) }
}
function label(e) {
  const changed = N(e.files.length, "1 file changed", "{{count}} files changed")
  const { all, broken, lapsed, due, held } = promised(e)
  if (e.state === "breaking") return T("Breaks a rule: {{rule}}", { rule: short(e.broken[0].title, 40) })
  if (broken.length)
    return `${broken[0].state === "stuck" ? T("Can't be tried now") : T("Not as agreed")}: ${short(broken[0].title, 42)}`
  if (e.state === "failing") return T("Failing: {{command}}", { command: short(e.failing.command) })
  if (lapsed.length)
    return `${lapsed[0].lapsed === "program" ? T("Tried by another program") : T("Not what you agreed to")}: ${short(lapsed[0].title, 40)}`
  if (due.length)
    return `${changed}. ${N(due.length, "1 promise not tried since", "{{count}} promises not tried since")}`
  if (held.length)
    return `${changed}. ${N(all.length, "1 promise worked with them", "{{count}} promises worked with them")}. ${T("Other files changed since")}`
  const kept = all.length ? N(all.length, "1 promise tried, works", "{{count}} promises tried, all work") : ""
  if (e.state === "untried")
    return kept
      ? `${N(e.open.length, "1 file changed that nothing has tried", "{{count}} files changed that nothing has tried")}. ${kept}`
      : N(
          e.open.length,
          "1 file changed, no test or promise tried since",
          "{{count}} files changed, no test or promise tried since",
        )
  if (kept) return `${changed}. ${kept}`
  if (e.state === "builds")
    return `${changed}. ${e.last && e.last.kind === "run" ? T("It ran, no test has run since") : T("It builds, no test has run since")}`
  return `${changed}. ${e.beyond.length ? T("Tests pass, not covered by any: {{n}}", { n: e.beyond.length }) : T("Tests pass")}`
}
function look(e) {
  const { broken, lapsed, due, held } = promised(e)
  if (e.state !== "breaking" && broken.length) return LOOK.breaking
  if (held.length && !due.length && !lapsed.length && LOOK[e.state].tone === "success") return LOOK.held
  return (due.length || lapsed.length) && LOOK[e.state].tone === "success" ? LOOK.untried : LOOK[e.state]
}
/** What stands behind the label, in a sentence. */
function explain(e) {
  const { all, broken, lapsed, due, held } = promised(e)
  if (e.state === "breaking") return T("This goes against something you decided for this project.")
  if (broken.length)
    return broken[0].state === "stuck"
      ? T("With these changes, something that was promised can't even be tried.")
      : T("The software does not do something that was promised.")
  if (e.state === "failing") return T("This failed the last time it ran:")
  if (lapsed.length)
    return lapsed[0].lapsed === "program"
      ? T("It works, but the program that tries it is not the one you agreed to.")
      : T("It works, but not the way you said was right.")
  if (due.length) return T("These changes can affect a promise that was not tried since.")
  if (held.length)
    return T(
      "What was promised worked with every one of these changes in place. Something else in the project changed since.",
    )
  if (e.state === "untried")
    return e.last
      ? T("Changed since this last ran without a mistake:")
      : T("Nothing has been run that would show a mistake here.")
  if (e.state === "builds")
    return e.last && e.last.kind === "run"
      ? T("This ran without an error, which does not show that it does the right thing:")
      : T("This passed, which shows that it builds and not that it does the right thing:")
  if (all.length && e.state === "tried")
    return T("What was promised about these files was tried with every change in place.")
  return T("The tests passed with every change in place:")
}
/**
 * What is known about one changed file: a sign, its color, and a few words.
 * @returns {[string, import("@opencode/ui").Color, string]}
 */
function mark(e, f) {
  if (e.broken.some((b) => b.file === f)) return ["circle-x", "status-danger", T("breaks a rule")]
  const bad = (e.promises || []).find((p) => (p.failed || p.state === "stuck") && p.files.includes(f))
  if (bad) return ["circle-x", "status-danger", bad.state === "stuck" ? T("can't be tried now") : T("not as promised")]
  if (e.open.includes(f)) return ["circle-exclamation", "status-warning", T("not tried since")]
  if (e.state === "failing") return ["circle-exclamation", "status-danger", ""]
  if (e.built.includes(f))
    return ["circle-exclamation", "status-warning", e.last && e.last.kind === "run" ? T("only ran") : T("only builds")]
  if (e.beyond.includes(f)) return ["circle-exclamation", "status-warning", T("no test leads to it")]
  return ["circle-check", "status-success", ""]
}

/**
 * Says that a promise broke: once, when the work that broke it has ended, and not about what was broken before one came to a
 * conversation. The id tells the app which of its sounds is meant (app/hooks/sounds.py).
 */
function announce(ctx, env) {
  const Sessions = ctx.GetService("Sessions")
  const Notifications = ctx.GetService("Notifications")
  const told = {}
  let nth = 0
  const look = () => {
    for (const [id, value] of env.state.known()) {
      if (!value) continue
      const now = promised(value).broken
      const before = told[id]
      const s = Sessions.Get(id)
      if (before && s && s.busy) continue
      told[id] = now.map((p) => p.id)
      const fresh = before ? now.filter((p) => !before.includes(p.id)) : []
      if (fresh.length)
        Notifications.Notify({
          id: `promise:${id}:${fresh[0].id}:${++nth}`,
          title: T("Not as agreed"),
          body: fresh.map((p) => p.title).join("\n"),
          sessionId: id,
          variant: "error",
          sound: true,
        })
    }
  }
  env.state.changed.Connect(look)
  Sessions.Changed.Connect(look)
}

function add(ctx, env) {
  announce(ctx, env)
  ctx.AddComposerPill({
    id: "evidence",
    order: 20,
    show(props) {
      env.state.version()
      const e = env.state.standing(env.state.rootOf(props.sessionId), props.directory)
      if (!e || e.state === "clean" || !LOOK[e.state]) return null
      return {
        label: label(e),
        title: T("Evidence for the changes in this conversation"),
        icon: look(e).icon,
        tone: look(e).tone,
      }
    },
    renderMenu(view, props) {
      const e = env.state.standing(env.state.rootOf(props.sessionId), props.directory)
      if (!e) return null
      const command = e.state === "breaking" || e.state === "tried" ? null : e.state === "failing" ? e.failing : e.last
      const rules = e.broken.slice(0, 4).map((b, i) =>
        ui.col({ key: `rule-${i}`, w: "full", px: 8, py: 6, radius: 9, fill: "surface-1", gap: 1 }, [
          ui.text(b.title, { size: 12.5, lineHeight: 18, weight: "medium", color: "text-strong", wrap: true }),
          ui.text(b.why, { size: 12, lineHeight: 18, color: "text-weak", wrap: true }),
          ui.text(`${b.file} ${b.what}`, {
            size: 12,
            lineHeight: 18,
            color: "status-danger",
            wrap: true,
            selectable: true,
          }),
        ]),
      )
      const promises = promised(e)
        .all.slice(0, 6)
        .map((p) => {
          const bad = p.failed || p.state === "stuck"
          const old = !bad && !p.held && (p.lapsed || !p.fresh)
          return ui.row(
            {
              key: `promise-${p.id}`,
              w: "full",
              px: 6,
              py: 3,
              mx: -6,
              gap: 7,
              align: "start",
              radius: 9,
              hover: "surface-hover",
              role: "button",
              focusable: true,
              label: p.title,
              onPress: () => env.show(props, "account", p.id),
            },
            [
              ui.box({ key: "i", pt: 2 }, [
                ui.icon(bad ? "circle-x" : old ? "circle-exclamation" : "circle-check", {
                  size: 13,
                  color: bad ? "status-danger" : old ? "status-warning" : "status-success",
                }),
              ]),
              ui.text(p.title, {
                size: 12.5,
                lineHeight: 18,
                color: "text-base",
                wrap: true,
                shrink: true,
                minW: 0,
                grow: 1,
              }),
              ui.text(
                bad
                  ? p.state === "stuck"
                    ? T("can't be tried now")
                    : T("does not do this")
                  : p.lapsed
                    ? p.lapsed === "program"
                      ? T("tried by another program")
                      : T("not as you agreed")
                    : old
                      ? T("not tried since")
                      : p.held
                        ? T("worked with this")
                        : T("tried, works"),
                {
                  key: "w",
                  size: 11,
                  lineHeight: 18,
                  color: "text-weak",
                  noWrap: true,
                },
              ),
            ],
          )
        })
      return ui.col(
        { w: "full", px: 8, pt: 4, pb: 8, gap: 8 },
        [
          ui.text(explain(e), { size: 13, lineHeight: 20, color: "text-chrome", wrap: true }),
          ...rules,
          promises.length ? ui.col({ key: "promises", w: "full", gap: 0 }, promises) : null,
          command
            ? ui.col({ key: "cmd", w: "full", px: 8, py: 5, radius: 9, fill: "surface-1" }, [
                ui.text(command.command, {
                  size: 12,
                  lineHeight: 18,
                  mono: true,
                  color: "text-base",
                  wrap: true,
                  selectable: true,
                }),
              ])
            : null,
          ui.col(
            { key: "files", w: "full", maxH: 220, scrollY: true, gap: 1 },
            e.files.map((f) => {
              const own = openable(e.prefix, f)
              const [icon, color, words] = mark(e, f)
              return ui.row(
                {
                  key: f,
                  w: "full",
                  h: 24,
                  px: 6,
                  mx: -6,
                  gap: 7,
                  align: "center",
                  radius: 9,
                  hover: own ? "surface-hover" : undefined,
                  role: own ? "button" : undefined,
                  focusable: Boolean(own),
                  label: f,
                  onPress: own ? () => env.Workspace.OpenFile(props.sessionId, own) : undefined,
                },
                [
                  ui.icon(icon, { size: 13, color }),
                  ui.text(f, {
                    size: 12.5,
                    lineHeight: 18,
                    color: "text-base",
                    truncate: true,
                    shrink: true,
                    minW: 0,
                    grow: 1,
                  }),
                  words
                    ? ui.text(words, { key: "w", size: 11, lineHeight: 16, color: "text-weak", noWrap: true })
                    : null,
                ].filter(Boolean),
              )
            }),
          ),
        ].filter(Boolean),
      )
    },
  })
}

module.exports = { add, announce, promised }
