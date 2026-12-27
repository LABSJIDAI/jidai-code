// Where one starts: what isn't as agreed any more and what was left open, so that nothing depends on remembering which
// conversation it was in. On a project's page only its own; on the page of all projects everyone's.
const ui = require("@opencode/ui")
const { plain } = require("./map")
const { toe } = require("./toe")
const { press, refused } = require("./account")
const { T, N } = require("./words")

const SMALL = Object.freeze({ size: 13, lineHeight: 18, color: "text-weak" })
const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"]
/** Small numbers are written out. */
const spelled = (n, one, many) => N(n, one, many, { count: WORDS[n] || n })

function days(date) {
  const then = Date.parse(`${date}T12:00:00`)
  if (!then) return ""
  const n = Math.round((Date.now() - then) / 86400000)
  return n <= 0 ? T("today") : n === 1 ? T("yesterday") : n < 30 ? N(n, "yesterday", "{{count}} days ago") : date
}

/** The one thing worth saying before anything is asked for. Empty when all is well. */
function sentence({ failing, due, threads }) {
  if (failing.length)
    return spelled(
      failing.length,
      "One thing doesn’t do what was agreed any more.",
      "{{count}} things don’t do what was agreed any more.",
    )
  if (due.length)
    return spelled(
      due.length,
      "One thing we agreed on hasn’t been tried since its code changed.",
      "{{count}} things we agreed on haven’t been tried since their code changed.",
    )
  return threads.length ? spelled(threads.length, "One thing was left open.", "{{count}} things were left open.") : ""
}

/** What is open, of one project or of all. */
function open(state, Sessions, directory) {
  const folders = [directory, ...Sessions.List().map((s) => s.directory)].filter(Boolean)
  const res = state.projects([...new Set(folders)].slice(0, 6))
  const all = (res.value && res.value.projects) || []
  const shown = directory ? all.filter((p) => p.root === directory || directory.startsWith(`${p.root}/`)) : all
  const of = (key) => shown.flatMap((p) => p[key].map((x) => ({ ...x, project: p.name, root: p.root })))
  return {
    failing: of("failing"),
    due: of("due"),
    threads: of("threads").sort((a, b) => b.updated.localeCompare(a.updated)),
  }
}

/** What is asked for when one of them is pressed. */
const repair = (f) =>
  f.stuck
    ? T(
        '"{{title}}" can\'t be tried any more with the code as it is now: {{why}} Please find out why and put it right.',
        { title: f.title, why: f.stuck },
      )
    : T(
        'This is not what was promised: "{{title}}". For "{{tried}}" it says "{{got}}". Please find out why and put it right.',
        { title: f.title, tried: f.tried, got: f.got },
      )

function row({ key, sign, title, small, label, onPress }) {
  return ui.row(
    {
      key,
      w: "full",
      px: 10,
      py: 8,
      mx: -10,
      gap: 12,
      align: "start",
      radius: 12,
      hover: "surface-hover",
      role: "button",
      focusable: true,
      label,
      onPress,
    },
    [
      ui.box({ key: "sign", w: 29, pt: 4 }, [sign]),
      ui.col({ key: "says", grow: 1, shrink: true, minW: 0, gap: 1 }, [
        ui.text(title, { key: "t", size: 15, lineHeight: 21, color: "text-strong", wrap: true, maxLines: 2 }),
        ui.text(small, { ...SMALL, key: "s", truncate: true }),
      ]),
    ],
  )
}

const list = (key, title, rows) =>
  ui.col({ key, grow: 1, shrink: true, minW: 280 }, [
    ui.text(title, { key: "h", size: 15, lineHeight: 22, weight: "semibold", color: "text-weak" }),
    ui.col({ key: "rows", w: "full", pt: 6 }, rows),
  ])

/** What is being tried from here, by project. */
const trying = {}

function lists(env, { failing, due, threads }, all) {
  const where = (x, small) => (all ? `${x.project} · ${small}` : small)
  const out = []
  if (failing.length)
    out.push(
      list(
        "failing",
        T("Not as agreed"),
        failing.slice(0, 4).map((f) =>
          row({
            key: `${f.root}:${f.id}`,
            sign: toe("broken"),
            title: f.title,
            small: where(f, f.stuck ? T("Can’t be tried with the code as it is now") : `${f.tried}: ${f.got}`),
            label: `${f.title}, ${f.project}`,
            onPress: () => env.Layout.NewDraft(f.root, repair(f)),
          }),
        ),
      ),
    )
  // On the page of all projects this would try the programs of several at once.
  if (due.length && !all) {
    const root = due[0].root
    const v = trying[root] || (trying[root] = { busy: "" })
    out.push(
      list("due", T("Changed since it was tried"), [
        ...due
          .slice(0, 4)
          .map((p) =>
            ui.row({ key: p.id, w: "full", py: 8, gap: 12, align: "start" }, [
              ui.box({ key: "sign", w: 29, pt: 4 }, [toe("untried")]),
              ui.text(p.title, { key: "t", size: 15, lineHeight: 21, color: "text-strong", wrap: true, maxLines: 2 }),
            ]),
          ),
        ui.row({ key: "try", pl: 41, pt: 4, gap: 10, align: "center" }, [
          v.busy
            ? ui.loader({ key: "trying" })
            : ui.button({
                key: "all",
                text: [T("Try it now"), T("Try both now")][due.length - 1] || T("Try all {{n}} now", { n: due.length }),
                size: "small",
                onPress: () => press(env, v, root, "attempt", { ids: due.map((p) => p.id) }, (a) => refused(env, a)),
              }),
        ]),
      ]),
    )
  }
  if (threads.length)
    out.push(
      list("open", T("Left open"), [
        ...threads.slice(0, 4).map((t) =>
          row({
            key: `${t.root}:${t.id}`,
            sign: toe("untried"),
            title: t.title,
            small: where(t, plain(t.summary) || days(t.updated)),
            label: `${t.title}, ${t.project}`,
            onPress: () => env.Layout.NewDraft(t.root, T('Let\'s pick up "{{title}}". ', { title: t.title })),
          }),
        ),
        ...(threads.length > 4
          ? [
              ui.text(T("and {{n}} more in the notebook", { n: threads.length - 4 }), {
                ...SMALL,
                key: "more",
                pl: 41,
                pt: 4,
              }),
            ]
          : []),
      ]),
    )
  return out.length ? ui.row({ key: "lists", w: "full", gap: 28, wrap: true, align: "start" }, out) : null
}

function add(ctx, env) {
  const Sessions = ctx.GetService("Sessions")
  const known = (view, name, props, draw) => {
    const what = open(env.state, Sessions, props.directory)
    return view.Memo(name, `${env.state.version()}:${props.directory || ""}`, () => draw(what))
  }
  ctx.AddSlot({
    id: "start-sentence",
    at: "composer.before",
    order: 5,
    render(view, props) {
      if (!props.draft) return null
      const says = sentence(open(env.state, Sessions, props.directory))
      return says ? ui.text(says, { size: 18, lineHeight: 26, color: "text-weak", wrap: true }) : null
    },
  })
  ctx.AddSlot({
    id: "start-open",
    at: "new-session.composer.after",
    order: 5,
    render: (view, props) => known(view, "start-open", props, (what) => lists(env, what, false)),
  })
  ctx.AddSlot({
    id: "left-open",
    at: "home.main",
    order: 5,
    render: (view, props) => known(view, "left-open", props, (what) => lists(env, what, !props.directory)),
  })
}

module.exports = { add, sentence, open, repair }
