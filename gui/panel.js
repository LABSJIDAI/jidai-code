// The Project panel: what it must do, how it fits together with the part you are looking at, and the notebook.
const ui = require("@opencode/ui")
const account = require("./account")
const floors = require("./floors")
const maps = require("./map")
const notebook = require("./notebook")
const { openable, suggest } = require("./state")
const { toe } = require("./toe")
const { T, N, digits } = require("./words")

const TITLE = Object.freeze({ size: 14, lineHeight: 20, weight: "semibold", color: "text-strong" })
const BODY = Object.freeze({ size: 13.5, lineHeight: 20, color: "text-base", wrap: true, selectable: true })
const QUIET = Object.freeze({ size: 12.5, lineHeight: 18, color: "text-weak", wrap: true })
const HINT = Object.freeze({ size: 12, lineHeight: 18, color: "text-weak", wrap: true })
const lines = (n) => N(n, "1 line", "{{n}} lines", { n: digits(n) })
const files = (n) => N(n, "1 file", "{{n}} files", { n: digits(n) })
const tests = (n) => N(n, "1 test file", "{{n}} test files", { n: digits(n) })

const views = {}
function viewOf(directory) {
  return (
    views[directory] ||
    (views[directory] = {
      tab: "",
      focus: "",
      chosen: null,
      looking: null,
      lens: "structure",
      open: {},
      confirm: false,
      busy: "",
      program: {},
      accepting: false,
      risks: false,
      threads: false,
      /** The parts looked at before this one, for the way back. */ trail: [],
    })
  )
}

function render(env, view, props) {
  const state = env.state
  const v = viewOf(props.directory)
  // Until the person picks one: the account where something was promised, the map where nothing was yet.
  if (!v.tab) {
    const known = state.account(props.directory)
    if (known.value || known.error)
      v.tab = known.value && known.value.promises.some((p) => p.status === "active") ? "account" : "map"
  }
  const width = props.width
  const session = props.sessionId ? state.rootOf(props.sessionId) : ""
  return ui.col({ w: "full", h: "full" }, [
    ui.row(
      { key: "head", w: "full", h: 48, px: 16, gap: 8, align: "center", justify: "between" },
      [
        ui.segmented({
          key: "tabs",
          value: v.tab || "map",
          showLabels: true,
          items: [
            { id: "account", label: T("Must do"), icon: "jidai-account" },
            { id: "map", label: T("Map"), icon: "jidai-map" },
            { id: "notebook", label: T("Notebook"), icon: "jidai-notebook" },
          ],
          onChange: (e) => {
            v.tab = e.value
            state.changed.Fire()
          },
        }),
        v.tab === "map"
          ? ui.segmented({
              key: "lens",
              value: v.lens,
              showLabels: true,
              items: [
                { id: "structure", label: T("Structure") },
                { id: "change", label: T("Activity") },
              ],
              onChange: (e) => {
                v.lens = e.value
                state.changed.Fire()
              },
            })
          : null,
      ].filter(Boolean),
    ),
    v.tab === "map" || !v.tab
      ? mapView(env, view, props, v, session, width)
      : v.tab === "account"
        ? account.render(env, view, props, v)
        : notebook.render(env, view, props, v),
  ])
}

/** Where one is: the project, a part looked into, the part looked at. Each but the last leads back to itself. */
function crumbs(state, v, map, chosen) {
  const places = map.crumbs.map((c, i) => ({
    name: c.name,
    go: () => go(state, v, c.id),
    here: i === map.crumbs.length - 1 && !chosen,
  }))
  if (chosen) places.push({ name: chosen.name, go: () => {}, here: true })
  const items = []
  places.forEach((c, i) => {
    if (i) items.push(ui.text("/", { key: `s${i}`, size: 13, lineHeight: 20, color: "text-weak" }))
    items.push(
      ui.row(
        {
          key: `c${i}`,
          px: 5,
          py: 2,
          radius: 7,
          hover: c.here ? undefined : "surface-hover",
          role: c.here ? undefined : "button",
          label: c.name,
          focusable: !c.here,
          onPress: c.here ? undefined : c.go,
        },
        [
          ui.text(c.name, {
            size: 13.5,
            lineHeight: 20,
            weight: c.here ? "semibold" : "regular",
            color: c.here ? "text-strong" : "text-weak",
            noWrap: true,
          }),
        ],
      ),
    )
  })
  return ui.row({ key: "crumbs", gap: 1, ml: -5, align: "center", wrap: true, shrink: true, minW: 0 }, items)
}

function go(state, v, focus) {
  v.focus = focus
  v.chosen = null
  v.looking = null
  v.trail = []
  state.changed.Fire()
}

/** Looks at a part, and remembers which one it came from. */
function choose(state, v, id) {
  if (v.chosen) v.trail = [...v.trail, v.chosen].slice(-20)
  v.chosen = id
  v.looking = null
  state.changed.Fire()
}

function mapView(env, view, props, v, session, width) {
  const state = env.state
  const res = state.map(props.directory, v.focus)
  const map = res.value
  if (!map) {
    return ui.col(
      { key: "wait", grow: 1, w: "full", center: true, pad: 24, gap: 10 },
      res.error
        ? [ui.text(T("The map could not be drawn."), TITLE), ui.text(res.error, QUIET, { textAlign: "center" })]
        : [ui.loader({ key: "loader" }), ui.text(T("Reading how this project fits together"), QUIET)],
    )
  }
  if (map.areas.length === 0) return empty(v)
  const evidence = session ? state.standing(session, props.directory) : null
  const inner = Math.max(260, Math.min(820, width - 32))
  const chosen = v.chosen ? map.areas.find((a) => a.id === v.chosen) : null
  const key = `${state.version()}:${v.focus}:${v.chosen}:${v.looking}:${v.lens}:${inner}`
  return ui.col(
    {
      key: `map-${v.focus}-${v.chosen || ""}`,
      grow: 1,
      w: "full",
      minH: 0,
      shrink: true,
      scrollY: true,
      px: 16,
      pb: 24,
    },
    [
      ui.row(
        { key: "where", w: "full", minH: 32, gap: 8, align: "center", justify: "between" },
        [
          ui.row(
            { key: "way", gap: 4, align: "center", shrink: true, minW: 0 },
            [
              v.trail.length
                ? ui.iconButton({
                    key: "back",
                    icon: "arrow-left",
                    size: "small",
                    label: T("Back"),
                    onPress: () => {
                      v.chosen = v.trail[v.trail.length - 1]
                      v.trail = v.trail.slice(0, -1)
                      state.changed.Fire()
                    },
                  })
                : null,
              crumbs(state, v, map, chosen),
            ].filter(Boolean),
          ),
          chosen
            ? null
            : ui.text(
                map.stats.languages
                  .slice(0, 2)
                  .map(([l, n]) => `${l} ${Math.round((100 * n) / Math.max(1, map.stats.lines))}%`)
                  .join("  "),
                { key: "langs", size: 12, lineHeight: 16, color: "text-weak", noWrap: true },
              ),
        ].filter(Boolean),
      ),
      ...(chosen
        ? [ui.col({ key: "part", w: "full", pt: 6, gap: 16 }, part(env, props, v, map, chosen))]
        : [
            view.Memo("floors", key, () =>
              floors.draw({
                key: `f-${v.focus}`,
                map,
                width: inner,
                looking: v.looking,
                lens: v.lens,
                glow: session ? state.glow(session) : {},
                edited: evidence ? evidence.files : [],
                state: evidence ? evidence.state : "untried",
                onHover: (id, self) => {
                  if (id === null && v.looking !== self) return
                  v.looking = id
                  state.changed.Fire()
                },
                onPick: (a) => choose(state, v, a.id),
              }),
            ),
            floors.against(map, (a) => choose(state, v, a.id)),
            legend(map),
          ]),
    ].filter(Boolean),
  )
}

function legend(map) {
  const s = map.focus
    ? {
        files: map.areas.reduce((n, a) => n + a.fileCount, 0),
        lines: map.areas.reduce((n, a) => n + a.lines, 0),
        tests: map.areas.reduce((n, a) => n + a.tests, 0),
      }
    : map.stats
  return ui.text(
    `${N(s.files, "1 source file", "{{n}} source files", { n: digits(s.files) })}, ${lines(s.lines)}, ${tests(s.tests)}. ${T("Each floor uses what is below it. Press a part to see who uses it and what it uses.")}`,
    HINT,
    { key: "legend", pt: 14 },
  )
}

function empty(v) {
  return ui.col({ key: "empty", grow: 1, w: "full", center: true, pad: 28, gap: 6 }, [
    ui.text(v.focus ? T("Nothing to divide further here.") : T("No source code here yet."), TITLE),
    ui.text(v.focus ? T("This part is a single piece.") : T("The map appears as soon as the project has code."), QUIET),
  ])
}

/** A neighbour as it's shown beside a part: another part to go on to, or a file by its own name. */
function neighbour(state, v, map, x) {
  const target = maps.find(map.areas, x.path)
  const whole = target && (target.path === x.path || target.id === x.path)
  return {
    name: whole ? target.name : x.path.split("/").slice(-1)[0],
    help: whole ? undefined : x.path,
    count: x.count,
    onPress: target && target.id !== v.chosen ? () => choose(state, v, target.id) : undefined,
  }
}

const label = (text) =>
  ui.text(text, { key: "label", size: 12.5, lineHeight: 20, weight: "medium", color: "text-weak" })
const section = (title, rows) => ui.col({ key: `s-${title}`, w: "full", gap: 3, pt: 4 }, [label(title), ...rows])

/** What a change in it can reach, in words, with what was promised about it. */
function reach(env, v, d) {
  const r = d.reach
  const rows = []
  const where = r.parts.slice(0, 3).map((p) => p.path.split("/").slice(-2).join("/"))
  const more = r.parts.length - where.length
  rows.push(
    ui.text(
      r.files
        ? [
            r.near === r.files
              ? N(r.files, "One file can feel it at once.", "{{n}} files can feel it, all of them at once.", {
                  n: digits(r.files),
                })
              : N(
                  r.files,
                  "One file can feel it, through others.",
                  "{{n}} files can feel it, {{near}} of them at once.",
                  { n: digits(r.files), near: digits(r.near) },
                ),
            where.length
              ? more > 0
                ? T("In {{parts}} and {{more}} more.", { parts: where.join(", "), more })
                : T("In {{parts}}.", { parts: where.join(", ") })
              : "",
            r.tests
              ? N(r.tests, "One test file would notice.", "{{n}} test files would notice.", { n: digits(r.tests) })
              : T("No test would notice."),
          ]
            .filter(Boolean)
            .join(" ")
        : T("Nothing else uses it. A change stays here."),
      BODY,
      { key: "far" },
    ),
  )
  for (const p of (d.promises || []).slice(0, 6))
    rows.push(
      ui.row(
        {
          key: `p-${p.id}`,
          w: "full",
          px: 8,
          py: 5,
          mx: -8,
          gap: 10,
          align: "start",
          radius: 10,
          hover: "surface-hover",
          role: "button",
          focusable: true,
          label: p.title,
          onPress: () => {
            v.tab = "account"
            v.open[p.id] = true
            env.state.changed.Fire()
          },
        },
        [
          ui.box({ key: "toe", pt: 3 }, [
            toe(p.failed || p.state === "stuck" ? "broken" : p.state === "works" ? "kept" : "untried"),
          ]),
          ui.text(p.title, {
            key: "t",
            size: 13.5,
            lineHeight: 20,
            color: "text-base",
            wrap: true,
            shrink: true,
            minW: 0,
            grow: 1,
          }),
        ],
      ),
    )
  const left = (d.promises || []).length - 6
  if (left > 0)
    rows.push(ui.text(N(left, "and one more promise", "and {{count}} more promises"), HINT, { key: "left" }))
  if (!(d.promises || []).length) rows.push(ui.text(T("Nothing was promised about it yet."), HINT, { key: "none" }))
  return section(T("If this changes"), rows)
}

/** One part: who uses it above, what it uses below, and everything known about it. */
function part(env, props, v, map, area) {
  const state = env.state
  const res = state.part(props.directory, area.id, v.focus)
  const d = res.value
  const ask = (text) => suggest(env.Composer, text)
  const file = area.kind === "file" ? openable(map.prefix, area.path) : null
  const facts = [
    lines(area.lines),
    area.kind === "file" ? "" : files(area.fileCount),
    area.tests ? tests(area.tests) : T("no tests"),
  ].filter(Boolean)
  const head = ui.col({ key: "title", w: "full", gap: 2 }, [
    ui.text(d && d.title ? d.title : area.name, {
      key: "n",
      size: 19,
      lineHeight: 25,
      weight: "semibold",
      color: "text-strong",
      wrap: true,
    }),
    ui.text([area.path && area.path !== area.name ? area.path : "", ...facts].filter(Boolean).join(" · "), {
      key: "f",
      size: 12.5,
      lineHeight: 18,
      color: "text-weak",
      wrap: true,
    }),
  ])
  const card = [head]
  if (d && d.summary) card.push(ui.text(maps.plain(d.summary), BODY, { key: "summary" }))
  else if (d && area.kind !== "rest")
    card.push(ui.text(T("Jidai has not described this part yet."), QUIET, { key: "summary" }))
  const actions = []
  if (area.divisible)
    actions.push(
      ui.button({ key: "inside", text: T("Look inside"), size: "small", onPress: () => go(state, v, area.id) }),
    )
  if (file)
    actions.push(
      ui.button({
        key: "open",
        text: T("Open file"),
        size: "small",
        onPress: () => env.Workspace.OpenFile(props.sessionId, file),
      }),
    )
  if (area.kind !== "rest" && env.Composer.Active()) {
    actions.push(
      ui.button({
        key: "ask",
        text: T("Ask about it"),
        size: "small",
        variant: "ghost",
        onPress: () => ask(`${T("About {{what}}", { what: area.path || map.title })}: `),
      }),
    )
    if (d && !d.summary)
      actions.push(
        ui.button({
          key: "study",
          text: T("Have it studied"),
          size: "small",
          variant: "ghost",
          onPress: () => ask(`/survey ${area.path}`),
        }),
      )
  }
  if (actions.length) card.push(ui.row({ key: "actions", gap: 6, pt: 4, wrap: true }, actions))
  const mine = ui.col(
    { key: "mine", w: "full", px: 16, py: 14, gap: 8, radius: 14, fill: "surface-1", border: "text-interactive" },
    card,
  )
  const rows = []
  if (!d) rows.push(mine, res.error ? ui.text(res.error, QUIET) : ui.loader({ key: "loading" }))
  else {
    if (d.usedBy.length)
      rows.push(
        floors.side(
          "by",
          T("Used by"),
          d.usedBy.map((x) => neighbour(state, v, map, x)),
        ),
      )
    else
      rows.push(
        ui.text(T("Nothing in this project uses it: it starts things, or is reached another way."), HINT, {
          key: "nobody",
          pb: 6,
        }),
      )
    rows.push(mine)
    if (d.uses.length)
      rows.push(
        floors.side(
          "uses",
          T("Uses"),
          d.uses.map((x) => neighbour(state, v, map, x)),
        ),
      )
    rows.push(reach(env, v, d))
    if (d.broken.length)
      rows.push(
        section(
          T("Breaks a rule"),
          d.broken.map((b, i) =>
            ui.col({ key: `b-${i}`, w: "full", px: 8, py: 6, radius: 9, fill: "surface-1" }, [
              ui.text(b.title, { size: 12.5, lineHeight: 18, color: "text-strong", wrap: true }),
              ui.text(`${b.file} ${b.what}`, {
                size: 12,
                lineHeight: 18,
                color: "status-danger",
                wrap: true,
                selectable: true,
              }),
            ]),
          ),
        ),
      )
    const notes = d.notes
    if (notes.length)
      rows.push(
        section(
          T("From the notebook"),
          notes.map((n) => notebook.line(env, v, n)),
        ),
      )
    if (d.files.length > 1)
      rows.push(
        section(
          T("Start reading here"),
          d.files.slice(0, 7).map((f) => {
            const own = openable(map.prefix, f.path)
            return ui.row(
              {
                key: `f-${f.path}`,
                w: "full",
                h: 26,
                px: 6,
                mx: -6,
                gap: 8,
                align: "center",
                radius: 9,
                hover: own ? "surface-hover" : undefined,
                role: own ? "button" : undefined,
                focusable: Boolean(own),
                label: f.path,
                onPress: own ? () => env.Workspace.OpenFile(props.sessionId, own) : undefined,
              },
              [
                ui.icon(`file:${f.path.split("/").pop()}`, { size: 14 }),
                ui.text(area.path && f.path.startsWith(`${area.path}/`) ? f.path.slice(area.path.length + 1) : f.path, {
                  size: 12.5,
                  lineHeight: 18,
                  color: "text-base",
                  truncate: true,
                  shrink: true,
                  minW: 0,
                  grow: 1,
                }),
                ui.text(
                  f.users
                    ? T("used by {{n}}", { n: f.users })
                    : N(f.lines, "1 line", "{{n}} lines", { n: maps.number(f.lines) }),
                  {
                    size: 11,
                    lineHeight: 16,
                    color: "text-weak",
                    tabular: true,
                    noWrap: true,
                  },
                ),
              ],
            )
          }),
        ),
      )
  }
  return rows
}

module.exports = { render, viewOf, go }
