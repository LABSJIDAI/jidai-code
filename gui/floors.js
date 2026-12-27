// The project as floors: what starts things on top, what everything rests on at the bottom, and one line down through the
// parts that carry most. And one part at a time: who uses it above, what it uses below. No two lines ever cross, because
// there is only one.
const ui = require("@opencode/ui")
const { number, owner, plain } = require("./map")
const { T, N } = require("./words")

const CARD = 54
const GAP = 8
const BETWEEN = 30
const GUTTER = 26
/** @type {import("@opencode/ui").Color} */
const LINE = "text-interactive"
const times = (n) => (n === 1 ? T("once") : n === 2 ? T("twice") : N(n, "once", "{{n}} times", { n: number(n) }))

/** A way down, in the brand's dots. */
const dots = (key, h, color = LINE) =>
  ui.canvas({
    key,
    w: GUTTER,
    h,
    viewBox: [GUTTER, h],
    shapes: [{ kind: "path", d: `M 9 2 L 9 ${h}`, stroke: color, strokeWidth: 3, dash: [0.1, 7.5], cap: "round" }],
  })

/** Who uses a part and what it uses, among the parts shown. */
function around(map, id) {
  const uses = {}
  const by = {}
  for (const l of map.links) {
    if (l.from === id) uses[l.to] = l.count
    if (l.to === id) by[l.from] = l.count
  }
  return { uses, by }
}

/** What an agent is doing in each part, and how many files of it were changed in this conversation. */
function doing(areas, glow, edited) {
  const live = {}
  for (const f of Object.keys(glow || {})) {
    const a = owner(areas, f)
    if (a && (!live[a.id] || live[a.id].action !== "edit")) live[a.id] = glow[f]
  }
  const edits = {}
  for (const f of edited || []) {
    const a = owner(areas, f)
    if (a) edits[a.id] = (edits[a.id] || 0) + 1
  }
  return { live, edits }
}

function facts(map, a, lens) {
  if (lens === "change")
    return map.stats.commits
      ? N(a.commits, "1 change", "{{n}} changes", { n: number(a.commits) })
      : T("no history here")
  const lines = N(a.lines, "1 line", "{{n}} lines", { n: number(a.lines) })
  return a.kind === "file" ? lines : `${lines}, ${N(a.fileCount, "1 file", "{{n}} files", { n: number(a.fileCount) })}`
}

function marksOf(a, edits, state) {
  const out = []
  if (edits)
    out.push(
      ui.row({ key: "edits", gap: 3, align: "center" }, [
        ui.icon("pencil-line", {
          size: 12,
          color: state === "failing" || state === "breaking" ? "status-warning" : LINE,
        }),
        ui.text(String(edits), { size: 11.5, lineHeight: 14, tabular: true, color: "text-weak" }),
      ]),
    )
  if (a.broken)
    out.push(
      ui.icon("circle-x", {
        key: "broken",
        size: 12,
        color: "status-warning",
        help: N(a.broken, "One place in it breaks a rule", "{{count}} places in it break a rule"),
      }),
    )
  if (a.governed)
    out.push(
      ui.icon("shield", {
        key: "governed",
        size: 12,
        color: "icon-weak",
        help: N(a.governed, "One decision or rule about this", "{{count}} decisions or rules about this"),
      }),
    )
  if (a.risks)
    out.push(
      ui.icon("warning", {
        key: "risks",
        size: 12,
        color: "status-warning",
        help: N(a.risks, "One known risk", "{{count}} known risks"),
      }),
    )
  return out
}

/**
 * options: { key, map, width, looking, lens, marks, glow, edited, state, onHover, onPick }
 */
function draw(o) {
  const { map, looking } = o
  const at = {}
  for (const a of map.areas) at[a.id] = a
  const lead = new Set(map.flow.main)
  const near = looking ? around(map, looking) : null
  const { live, edits } = doing(map.areas, o.glow, o.edited)
  const room = o.width - GUTTER
  const across = Math.max(1, Math.floor((room + GAP) / (150 + GAP)))
  const wide = Math.min(232, Math.floor((room - (across - 1) * GAP) / across))

  const card = (id) => {
    const a = at[id]
    const now = live[id]
    const mine = near && (id === looking || near.uses[id] || near.by[id])
    const marked = o.marks && o.marks[id]
    const second = now
      ? now.action === "edit"
        ? T("being changed now")
        : T("being read now")
      : near && id !== looking && near.uses[id]
        ? T("it uses this {{times}}", { times: times(near.uses[id]) })
        : near && id !== looking && near.by[id]
          ? T("uses it {{times}}", { times: times(near.by[id]) })
          : facts(map, a, o.lens)
    const said = now || (mine && id !== looking)
    return ui.col(
      {
        key: `part-${id}`,
        w: wide,
        h: CARD,
        px: 13,
        justify: "center",
        gap: 1,
        radius: 12,
        clip: 12,
        fill: "surface-1",
        hover: "surface-hover",
        border: now || marked || (near && mine) ? (now && now.action === "edit" ? "text-strong" : LINE) : "border-base",
        borderWidth: now || marked || id === looking ? 1.5 : 1,
        opacity: near && !mine ? 0.34 : 1,
        role: "button",
        focusable: true,
        label: `${a.name}, ${second}`,
        help: a.summary ? plain(a.summary) : undefined,
        onHover: (e) => o.onHover && o.onHover(e.entered ? id : null, id),
        onPress: () => o.onPick && o.onPick(a),
      },
      [
        o.lens === "change" && a.heat > 0
          ? ui.box({
              key: "heat",
              pin: { left: 0, bottom: 0 },
              w: Math.max(4, Math.round(wide * a.heat)),
              h: 3,
              fill: LINE,
            })
          : null,
        ui.row({ key: "line", w: "full", gap: 6, align: "center" }, [
          ui.text(a.name, {
            key: "name",
            size: 13.5,
            lineHeight: 19,
            weight: "semibold",
            color: "text-strong",
            truncate: true,
            shrink: true,
            minW: 0,
            grow: 1,
          }),
          ...marksOf(a, edits[id], o.state),
        ]),
        ui.text(second, {
          key: "facts",
          size: 11.5,
          lineHeight: 16,
          color: said ? "text-base" : "text-weak",
          truncate: true,
          tabular: true,
        }),
      ].filter(Boolean),
    )
  }

  const rows = (n) => Math.ceil(n / across)
  const high = (n) => rows(n) * CARD + (rows(n) - 1) * GAP
  const out = []
  const floors = map.flow.floors
  const label = (key, text) =>
    ui.row({ key, h: 22, pl: GUTTER, align: "center" }, [
      ui.text(text, { size: 12, lineHeight: 16, color: "text-weak" }),
    ])
  if (floors.length > 1) out.push(label("top", T("Where it starts")))
  floors.forEach((ids, n) => {
    const h = high(ids.length)
    const last = n === floors.length - 1
    const on = lead.has(ids[0])
    // From the middle of the first card on this floor to the middle of the one below.
    const ahead = map.flow.main.some((id) => floors.slice(n + 1).some((f) => f.includes(id)))
    const begun = map.flow.main.some((id) => floors.slice(0, n).some((f) => f.includes(id)))
    out.push(
      ui.row({ key: `floor-${n}`, w: "full", align: "start" }, [
        ui.box(
          { key: "gutter", w: GUTTER, h },
          [
            begun || (on && ahead)
              ? ui.box({ key: "line", pin: { left: 0, top: begun ? 0 : CARD / 2 } }, [
                  dots("d", ahead ? h - (begun ? 0 : CARD / 2) : CARD / 2),
                ])
              : null,
            on
              ? ui.box({ key: "stop", pin: { left: 3.5, top: CARD / 2 - 5.5 }, w: 11, h: 11, radius: 5.5, fill: LINE })
              : null,
          ].filter(Boolean),
        ),
        ui.row({ key: "parts", grow: 1, minW: 0, gap: GAP, wrap: true }, ids.map(card)),
      ]),
    )
    if (last) return
    const next = floors[n + 1][0]
    const step = on && lead.has(next) && map.links.find((l) => l.from === ids[0] && l.to === next)
    out.push(
      ui.row(
        { key: `step-${n}`, w: "full", h: BETWEEN, align: "center" },
        [
          (begun || on) && ahead ? dots("d", BETWEEN) : ui.box({ key: "d", w: GUTTER, h: BETWEEN }),
          step
            ? ui.text(T("uses {{name}} {{times}}", { name: at[next].name, times: times(step.count) }), {
                key: "says",
                size: 11.5,
                lineHeight: 16,
                color: "text-weak",
                truncate: true,
                shrink: true,
                minW: 0,
              })
            : null,
        ].filter(Boolean),
      ),
    )
  })
  if (floors.length > 1) out.push(label("bottom", T("What everything rests on")))

  const beside = [...map.flow.apart, ...(map.flow.alone.length ? [map.flow.alone] : [])]
  if (beside.length) {
    if (floors.length) out.push(ui.box({ key: "room", h: 14 }), label("beside", T("On their own")))
    beside.forEach((ids, n) =>
      out.push(ui.row({ key: `beside-${n}`, w: "full", pl: GUTTER, gap: GAP, mb: GAP, wrap: true }, ids.map(card))),
    )
  }
  return ui.col({ key: o.key, w: o.width }, out)
}

/** Connections that run against the direction, in words: a net of dashed lines says only that there are some. */
function against(map, onPick) {
  if (!map.flow.back.length) return null
  const at = {}
  for (const a of map.areas) at[a.id] = a
  return ui.col({ key: "against", w: "full", pt: 10, gap: 2 }, [
    ui.text(T("Against the direction"), { key: "h", size: 12, lineHeight: 20, color: "text-weak" }),
    ...map.flow.back.map((l) =>
      ui.row(
        {
          key: `${l.from}>${l.to}`,
          w: "full",
          h: 30,
          px: 8,
          mx: -8,
          gap: 7,
          align: "center",
          radius: 9,
          hover: "surface-hover",
          role: "button",
          focusable: true,
          label: T("{{from}} uses {{to}} {{times}}", {
            from: at[l.from].name,
            to: at[l.to].name,
            times: times(l.count),
          }),
          onPress: () => onPick(at[l.from]),
        },
        [
          ui.icon("arrow-up", { size: 13, color: "icon-weak" }),
          ui.text(at[l.from].name, {
            key: "a",
            size: 13,
            lineHeight: 18,
            color: "text-base",
            truncate: true,
            shrink: true,
            minW: 0,
          }),
          ui.text(T("uses"), { key: "u", size: 13, lineHeight: 18, color: "text-weak" }),
          ui.text(at[l.to].name, {
            key: "b",
            size: 13,
            lineHeight: 18,
            color: "text-base",
            truncate: true,
            shrink: true,
            minW: 0,
          }),
          ui.text(times(l.count), { key: "n", size: 12, lineHeight: 18, color: "text-weak", noWrap: true }),
        ],
      ),
    ),
  ])
}

/** How much, as dots, one more for each doubling: a column of numbers would have to be read, a longer row is seen. */
function amount(count) {
  const n = Math.min(9, 1 + Math.floor(Math.log2(Math.max(1, count))))
  const w = 9 * 7
  return ui.canvas({
    key: "amount",
    w,
    h: 8,
    viewBox: [w, 8],
    shapes: [
      {
        kind: "path",
        d: `M ${w - 3} 4 L ${w - 3 - (n - 1) * 7 - 0.1} 4`,
        stroke: LINE,
        strokeWidth: 4,
        dash: [0.1, 6.9],
        cap: "round",
      },
    ],
  })
}

/** One side of a part: `list` of { name, count, onPress }, on a line that leads to it or away from it. */
function side(key, title, list) {
  const H = 32
  return ui.col({ key, w: "full" }, [
    ui.row({ key: "h", h: 24, pl: GUTTER, align: "center" }, [
      ui.text(title, { size: 12, lineHeight: 16, color: "text-weak" }),
    ]),
    ui.row({ key: "rows", w: "full", align: "start" }, [
      dots("line", H * list.length),
      ui.col(
        { key: "list", grow: 1, minW: 0 },
        list.map((x, i) =>
          ui.row(
            {
              key: `r-${i}`,
              w: "full",
              h: H,
              px: 9,
              ml: -4,
              gap: 10,
              align: "center",
              radius: 10,
              hover: x.onPress ? "surface-hover" : undefined,
              role: x.onPress ? "button" : undefined,
              focusable: Boolean(x.onPress),
              label: `${x.name}, ${times(x.count)}`,
              help: x.help,
              onPress: x.onPress,
            },
            [
              ui.text(x.name, {
                key: "n",
                size: 13.5,
                lineHeight: 18,
                weight: "medium",
                color: x.onPress ? "text-strong" : "text-base",
                truncate: true,
                shrink: true,
                minW: 0,
                grow: 1,
              }),
              amount(x.count),
              ui.text(number(x.count), {
                key: "c",
                w: 36,
                size: 12,
                lineHeight: 16,
                color: "text-weak",
                tabular: true,
                textAlign: "end",
              }),
            ],
          ),
        ),
      ),
    ]),
  ])
}

module.exports = { draw, against, around, side, dots, times, GUTTER }
