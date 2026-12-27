// The notebook, to read: what the project is, what was decided and why, what to respect, what is still open.
const ui = require("@opencode/ui")
const { plain } = require("./map")
const { suggest } = require("./state")
const { T, N } = require("./words")

const SECTIONS = [
  { kind: "thread", title: () => T("Left open") },
  { kind: "decision", title: () => T("Decisions") },
  { kind: "rule", title: () => T("Rules") },
  { kind: "risk", title: () => T("Risks") },
  { kind: "part", title: () => T("Parts") },
]
const ICON = { thread: "bullet-list", decision: "branch", rule: "shield", risk: "warning", part: "cube" }
const QUIET = Object.freeze({ size: 12.5, lineHeight: 18, color: "text-weak", wrap: true })

/** One note in a list elsewhere; pressing it opens the notebook there. */
function line(env, v, n) {
  return ui.row(
    {
      key: `n-${n.id}`,
      w: "full",
      px: 6,
      py: 4,
      mx: -6,
      gap: 8,
      align: "start",
      radius: 9,
      hover: "surface-hover",
      role: "button",
      focusable: true,
      label: n.title,
      onPress: () => {
        v.tab = "notebook"
        v.open[n.id] = true
        env.state.changed.Fire()
      },
    },
    [
      ui.box({ key: "i", pt: 2 }, [
        ui.icon(ICON[n.kind] || "info", { size: 14, color: n.kind === "risk" ? "status-warning" : "icon-weak" }),
      ]),
      ui.col({ key: "t", shrink: true, minW: 0, grow: 1 }, [
        ui.text(n.title, { size: 13.5, lineHeight: 19, weight: "medium", color: "text-strong" }),
        ui.text(plain(n.summary), QUIET),
      ]),
    ],
  )
}

/** Asks the server for a change, and says so when it didn't happen. */
function change(env, directory, method, input, done) {
  task.spawn(async () => {
    let why = T("The note may have been removed or renamed since.")
    try {
      if (done(await env.state.call(directory, method, input))) return
    } catch (e) {
      why = String((e && e.message) || e)
    }
    env.Toast.Show({ title: T("The notebook could not be changed"), description: why, variant: "error" })
  })
}

function entry(env, view, props, v, e) {
  const open = Boolean(v.open[e.id])
  const state = env.state
  const quiet = e.status !== "active" && e.status !== "proposed"
  const head = ui.row(
    {
      key: "head",
      w: "full",
      px: 8,
      py: 6,
      gap: 8,
      align: "start",
      radius: 9,
      hover: "surface-hover",
      role: "button",
      focusable: true,
      label: e.title,
      onPress: () => {
        v.open[e.id] = !open
        state.changed.Fire()
      },
    },
    [
      ui.box({ key: "chev", pt: 3 }, [
        ui.icon(open ? "chevron-down" : "chevron-right", { size: 12, color: "icon-weak" }),
      ]),
      ui.col({ key: "text", grow: 1, shrink: true, minW: 0, gap: 1 }, [
        ui.row(
          { key: "t", w: "full", gap: 6, align: "center" },
          [
            ui.text(e.title, {
              size: 13,
              lineHeight: 20,
              weight: "medium",
              color: quiet ? "text-weak" : "text-strong",
              truncate: !open,
              wrap: open,
              shrink: true,
              minW: 0,
            }),
            e.stale ? ui.badge({ key: "stale", text: T("Changed since"), variant: "warning" }) : null,
            e.status === "active" && e.check
              ? e.unread
                ? ui.badge({ key: "held", text: T("Not checked"), variant: "warning" })
                : e.broken.length
                  ? ui.badge({ key: "held", text: T("Broken"), variant: "danger" })
                  : ui.badge({ key: "held", text: T("Holds"), variant: "success" })
              : null,
            e.status !== "active"
              ? ui.badge({
                  key: "status",
                  text: e.status === "done" ? T("Done") : e.status === "superseded" ? T("Replaced") : T("Proposed"),
                })
              : null,
          ].filter(Boolean),
        ),
        ui.text(plain(e.summary), QUIET),
      ]),
      ui.text(e.updated, { key: "date", size: 11, lineHeight: 20, color: "text-weak", tabular: true, noWrap: true }),
    ],
  )
  if (!open) return ui.col({ key: `e-${e.id}`, w: "full" }, [head])
  const answer = state.entry(props.directory, e.id, e.kind)
  const full = answer.value
  const body = []
  if (!full) body.push(answer.error ? ui.text(answer.error, QUIET) : ui.loader({ key: "l" }))
  if (full && full.body) body.push(ui.markdown({ key: "body", source: full.body, size: 13, lineHeight: 20 }))
  if (e.check) {
    body.push(
      ui.col({ key: "check", w: "full", gap: 3 }, [
        ui.text(
          e.unread
            ? T(
                "This can't be read as a rule about the code, so nothing checks it. Jidai can put it into words that can be checked:",
              )
            : T("Checked in the code at every change:"),
          QUIET,
        ),
        ...e.check.map((c, i) =>
          ui.text(c, {
            key: `c-${i}`,
            size: 12,
            lineHeight: 18,
            mono: true,
            color: "text-base",
            wrap: true,
            selectable: true,
          }),
        ),
        ...e.broken.slice(0, 6).map((b, i) =>
          ui.text(b, {
            key: `b-${i}`,
            size: 12,
            lineHeight: 18,
            color: "status-danger",
            wrap: true,
            selectable: true,
          }),
        ),
        ...(e.known
          ? [
              ui.text(
                N(
                  e.known,
                  "One place broke it before it was written down.",
                  "{{count}} places broke it before it was written down.",
                ),
                QUIET,
                {
                  key: "known",
                },
              ),
            ]
          : []),
      ]),
    )
  }
  if (full && full.revisit)
    body.push(ui.text(T("Reopen if: {{when}}", { when: full.revisit }), QUIET, { selectable: true }))
  if (full && full.stale)
    body.push(
      ui.text(full.stale.replace(/^\(|\)$/g, ""), { size: 12, lineHeight: 18, color: "status-warning", wrap: true }),
    )
  if (e.paths.length)
    body.push(
      ui.text(e.paths.join("   "), { size: 12, lineHeight: 18, color: "text-weak", wrap: true, selectable: true }),
    )
  const settle = (status) =>
    change(env, props.directory, "settle", { id: e.id, kind: e.kind, status }, (answer) => answer.ok !== false)
  const actions = []
  if (env.Composer.Active())
    actions.push(
      ui.button({
        key: "talk",
        text: T("Talk it over"),
        size: "small",
        onPress: () => {
          suggest(
            env.Composer,
            e.kind === "thread"
              ? T('Let\'s pick up "{{title}}". ', { title: e.title })
              : `${T("About {{what}}", { what: e.kind === "part" ? e.paths[0] || e.title : `"${e.title}"` })}: `,
          )
        },
      }),
    )
  if (e.status === "active" && (e.kind === "thread" || e.kind === "risk"))
    actions.push(
      ui.button({
        key: "done",
        text: e.kind === "thread" ? T("Mark done") : T("No longer a risk"),
        size: "small",
        variant: "ghost",
        onPress: () => settle("done"),
      }),
    )
  if (quiet && e.kind !== "decision")
    actions.push(
      ui.button({ key: "again", text: T("Reopen"), size: "small", variant: "ghost", onPress: () => settle("active") }),
    )
  if (actions.length) body.push(ui.row({ key: "actions", gap: 6, pt: 2 }, actions))
  return ui.col({ key: `e-${e.id}`, w: "full" }, [
    head,
    ui.col({ key: "open", w: "full", pl: 28, pr: 12, pt: 2, pb: 12, gap: 8 }, body),
  ])
}

function render(env, view, props, v) {
  const state = env.state
  const res = state.notebook(props.directory)
  const book = res.value
  if (!book)
    return ui.col({ key: "wait", grow: 1, w: "full", center: true, pad: 24 }, [
      res.error ? ui.text(res.error, QUIET) : ui.loader({ key: "l" }),
    ])
  const rows = []
  if (!book.entries.length && !book.overview) {
    return ui.col(
      { key: "none", grow: 1, w: "full", center: true, pad: 32, gap: 8 },
      [
        ui.icon("jidai-notebook", { size: 28, color: "icon-weaker" }),
        ui.text(T("Nothing written down yet"), { size: 15, lineHeight: 22, weight: "medium", color: "text-strong" }),
        ui.col({ key: "why", maxW: 340 }, [
          ui.text(
            T(
              "Jidai writes here as you work together: what each part is for, what you decided and why, what is still open. It reads it again before every conversation.",
            ),
            QUIET,
            { textAlign: "center" },
          ),
        ]),
        env.Composer.Active()
          ? ui.button({
              key: "start",
              text: T("Get to know this project"),
              mt: 6,
              onPress: () => suggest(env.Composer, "/survey"),
            })
          : null,
      ].filter(Boolean),
    )
  }
  if (book.overview)
    rows.push(
      ui.col({ key: "overview", w: "full", px: 8, pb: 4 }, [
        ui.markdown({ key: "o", source: book.overview, size: 13, lineHeight: 21 }),
      ]),
    )
  for (const s of SECTIONS) {
    const order = { active: 0, proposed: 1, done: 2, superseded: 3 }
    const list = book.entries
      .filter((e) => e.kind === s.kind)
      .sort(
        (a, b) =>
          order[a.status] - order[b.status] ||
          (s.kind === "part"
            ? a.title.localeCompare(b.title)
            : b.updated.localeCompare(a.updated) || b.id.localeCompare(a.id)),
      )
    if (!list.length) continue
    const live = list.filter((e) => e.status === "active").length
    rows.push(
      ui.col({ key: `sec-${s.kind}`, w: "full", gap: 1 }, [
        ui.row({ key: "h", px: 8, pb: 2, gap: 6, align: "center" }, [
          ui.text(s.title(), { size: 12.5, lineHeight: 20, weight: "semibold", color: "text-weak" }),
          ui.text(String(live), { size: 12, lineHeight: 18, color: "text-weak", tabular: true }),
        ]),
        ...list.map((e) => entry(env, view, props, v, e)),
      ]),
    )
  }
  if (book.about.length)
    rows.push(
      ui.col({ key: "about", w: "full", gap: 1 }, [
        ui.row({ key: "h", px: 8, pb: 2, gap: 6, align: "center" }, [
          ui.text(T("About you"), { size: 12.5, lineHeight: 20, weight: "semibold", color: "text-weak" }),
        ]),
        ...book.about.map((a) =>
          ui.row({ key: a.line, w: "full", px: 8, py: 3, gap: 8, align: "center" }, [
            ui.text(
              a.text,
              { size: 13, lineHeight: 20, color: "text-base", wrap: true },
              { grow: 1, shrink: true, minW: 0 },
            ),
            ...(a.waits
              ? [
                  ui.button({
                    key: "all",
                    text: T("True in every project"),
                    size: "small",
                    variant: "ghost",
                    help: T("Noted here, so it counts here only until you say so"),
                    onPress: () => change(env, props.directory, "everywhere", { line: a.line }, (answer) => answer.ok),
                  }),
                ]
              : []),
          ]),
        ),
      ]),
    )
  const foot = book.shared
    ? ui.text(T("Kept in this repository, in .jidai. Commit it to share it."), QUIET)
    : book.apart
      ? ui.text(
          T(
            "What is checked out here doesn't have the shared notebook. New notes are kept on this computer and join it when it is back.",
          ),
          QUIET,
        )
      : v.confirm
        ? ui.row({ key: "ask", gap: 8, align: "center", wrap: true }, [
            ui.text(
              T("Copy the notebook into .jidai in this repository? It is committed only when you commit it."),
              QUIET,
            ),
            ui.button({
              key: "yes",
              text: T("Copy it"),
              size: "small",
              onPress: () => {
                v.confirm = false
                change(env, props.directory, "share", {}, (answer) => Boolean(answer.dir))
              },
            }),
            ui.button({
              key: "no",
              text: T("Not now"),
              size: "small",
              variant: "ghost",
              onPress: () => {
                v.confirm = false
                state.changed.Fire()
              },
            }),
          ])
        : ui.row({ key: "private", gap: 8, align: "center", wrap: true }, [
            ui.text(T("Private to this computer."), QUIET),
            ui.button({
              key: "share",
              text: T("Keep it in the repository"),
              size: "small",
              variant: "ghost",
              onPress: () => {
                v.confirm = true
                state.changed.Fire()
              },
            }),
          ])
  return ui.col(
    {
      key: "book",
      grow: 1,
      w: "full",
      minH: 0,
      shrink: true,
      h: props.height - 45,
      scrollY: true,
      px: 8,
      pt: 12,
      pb: 20,
      gap: 18,
    },
    [...rows, ui.col({ key: "foot", w: "full", px: 8 }, [foot])],
  )
}

module.exports = { render, line }
