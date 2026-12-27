// When a piece of work ends, three lines under the reply: what changed, what was tried, and what it needs from the person. They
// stay with the reply that did it; a later one that changes nothing says nothing.
const ui = require("@opencode/ui")
const { promised } = require("./evidence")
const { suggest } = require("./state")
const { toe } = require("./toe")
const { T, N, list } = require("./words")

const name = (f) => f.split("/").pop()

/** "refund.js, order.js and 3 more" */
function names(files) {
  if (files.length < 4) return list(files.map(name))
  return T("{{names}} and {{more}} more", {
    names: files.slice(0, 2).map(name).join(", "),
    more: files.length - 2,
  })
}

/**
 * What the evidence comes to: { changed, tried, state, needs, ask, act }. `ask` is what a press says for the person.
 */
function sum(e) {
  const { all, broken, lapsed, due, held } = promised(e)
  const changed =
    e.files.length < 4
      ? names(e.files)
      : N(e.files.length, "One file: {{names}}", "{{count}} files: {{names}}", { names: names(e.files) })
  const right = T("Put it right")
  const whether = T("Whether it should be put right")
  const said = (state, tried, needs, act = "", ask = "") => ({ changed, state, tried, needs, act, ask })
  if (e.state === "breaking")
    return said(
      "broken",
      T("It breaks a rule: {{rule}}", { rule: e.broken[0].title }),
      T("Whether the rule still holds"),
      right,
      T('This breaks the rule "{{rule}}". Please put it right.', { rule: e.broken[0].title }),
    )
  if (broken.length) {
    const p = broken[0]
    return p.state === "stuck"
      ? said(
          "broken",
          T("Can’t be tried any more: {{title}}", { title: p.title }),
          whether,
          right,
          T('"{{title}}" can\'t be tried any more. Please find out why and put it right.', { title: p.title }),
        )
      : said(
          "broken",
          T("Not as agreed: {{title}}", { title: p.title }),
          whether,
          right,
          T('This is not what was agreed: "{{title}}". Please put it right.', { title: p.title }),
        )
  }
  if (e.state === "failing")
    return said(
      "broken",
      T("It fails: {{command}}", { command: e.failing.command }),
      whether,
      right,
      T("`{{command}}` fails. Please put it right.", { command: e.failing.command }),
    )
  if (lapsed.length)
    return said(
      "untried",
      T("It works, but not the way you agreed to: {{title}}", { title: lapsed[0].title }),
      T("Whether this is right now"),
      T("Look at it"),
    )
  if (due.length)
    return said(
      "untried",
      N(
        due.length,
        "One promise that it can affect was not tried since",
        "{{count}} promises that it can affect were not tried since",
      ),
      T("Nothing, unless you want it tried first"),
      T("Try it"),
      T("Please try what these changes can affect."),
    )
  const kept = held.length
    ? `${N(all.length, "1 promise, it worked with this in place", "{{count}} promises, all worked with this in place")}. ${T("Other files changed since")}`
    : all.length
      ? N(all.length, "1 promise, it works", "{{count}} promises, all work")
      : ""
  const please = T("Please try what you changed, the way a person would use it.")
  if (e.state === "untried")
    return said(
      "untried",
      kept
        ? `${kept}. ${N(e.open.length, "Nothing has tried one of the files", "Nothing has tried {{count}} of the files")}`
        : T("Nothing has tried it yet"),
      T("Nothing, unless you want it tried first"),
      T("Try it"),
      please,
    )
  if (e.state === "builds")
    return said(
      "untried",
      kept ||
        (e.last && e.last.kind === "run"
          ? T("It ran without an error, no more than that")
          : T("It builds, no more than that")),
      T("Nothing, unless you want it tried first"),
      T("Try it"),
      please,
    )
  const passed = [kept, e.state === "tested" ? T("The tests pass") : ""].filter(Boolean).join(". ")
  // Not wrong, and not known either: whether it is tried again is up to the person.
  if (held.length)
    return said("untried", kept, T("Nothing"), T("Try it"), T("Please try what these changes can affect."))
  return said("kept", passed, T("Nothing"))
}

const LINE = Object.freeze({ size: 14, lineHeight: 21, wrap: true })
const line = (key, title, rest) =>
  ui.row({ key, w: "full", gap: 14, align: "start" }, [
    ui.text(title, { key: "k", w: 96, size: 13, lineHeight: 21, color: "text-weak", noWrap: true }),
    ui.row({ key: "v", grow: 1, shrink: true, minW: 0, gap: 9, align: "start" }, rest),
  ])

function draw(env, props, directory, s) {
  const press = () => (s.ask ? suggest(env.Composer, s.ask) : env.show({ ...props, directory }, "account"))
  return ui.col({ key: s.state === "broken" ? "not-as-agreed" : "ending", w: "full", pt: 14, gap: 3 }, [
    line("changed", T("Changed"), [
      ui.text(s.changed, { ...LINE, key: "t", color: "text-base", shrink: true, minW: 0 }),
    ]),
    line("tried", T("Tried"), [
      ui.box({ key: "toe", pt: 3.5 }, [toe(s.state)]),
      ui.text(s.tried, {
        ...LINE,
        key: "t",
        color: s.state === "broken" ? "text-strong" : "text-base",
        shrink: true,
        minW: 0,
      }),
    ]),
    line("needs", T("Needs from you"), [
      ui.text(s.needs, { ...LINE, key: "t", color: "text-base", shrink: true, minW: 0 }),
      ...(s.act
        ? [
            ui.row({ key: "act", role: "button", focusable: true, label: s.act, radius: 6, onPress: press }, [
              ui.text(s.act, { size: 14, lineHeight: 21, weight: "semibold", color: "text-interactive", noWrap: true }),
            ]),
          ]
        : []),
    ]),
  ])
}

function add(ctx, env) {
  const Sessions = ctx.GetService("Sessions")
  const last = {}
  const at = {}
  ctx.AddSlot({
    id: "ending",
    at: "session.message.footer",
    order: 5,
    render(view, props) {
      env.state.version()
      const { sessionId, messageId } = props
      if (!sessionId || !messageId) return null
      const session = Sessions.Get(sessionId)
      if (!session || session.parentId) return null
      // Ids grow with time, so the greatest is the latest reply. One still being written counts: what moves now is its doing.
      if (!last[sessionId] || messageId > last[sessionId]) last[sessionId] = messageId
      if (props.completed === false) return null
      const mine = at[sessionId] || (at[sessionId] = {})
      if (messageId === last[sessionId]) {
        const e = env.state.standing(sessionId, session.directory)
        if (e && e.state !== "clean") {
          const mark = JSON.stringify([e.files, e.state, (e.promises || []).map((p) => [p.id, p.state, p.fresh])])
          // What an earlier reply did is told there.
          if (mine.mark !== mark) {
            mine.mark = mark
            mine[messageId] = sum(e)
          }
        }
      }
      const s = mine[messageId]
      return s ? draw(env, props, session.directory, s) : null
    },
  })
}

module.exports = { add, sum, names }
