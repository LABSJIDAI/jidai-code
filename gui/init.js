// jidai-code in the app: the Project panel, maps inside replies, and the evidence pill. The server half is ../src.
const plugin = require("@opencode/plugin")
const ui = require("@opencode/ui")
const ending = require("./ending")
const evidence = require("./evidence")
const floors = require("./floors")
const maps = require("./map")
const panel = require("./panel")
const start = require("./start")
const store = require("./state")
const trust = require("./trust")
const { T, speak } = require("./words")

const PANEL = "project"

module.exports = plugin.defineWindow((ctx) => {
  const Layout = ctx.GetService("Layout")
  const Sessions = ctx.GetService("Sessions")
  const Store = ctx.GetService("Store")
  const App = ctx.GetService("App")
  speak(ctx.GetService("I18n"))
  const env = {
    state: store.create(ctx),
    Composer: ctx.GetService("Composer"),
    Workspace: ctx.GetService("Workspace"),
    Toast: ctx.GetService("Toast"),
    Layout,
    App,
    /** @type {(props: any, tab: string, id?: string) => void} */ show: () => {},
  }
  /** Opens the panel at a tab, and one entry in it. */
  env.show = (props, tab, id) => {
    const v = panel.viewOf(props.directory)
    v.tab = tab
    if (id) v.open[id] = true
    Layout.OpenPanel(PANEL, { sessionId: props.sessionId })
    env.state.changed.Fire()
  }
  const seen = Store.Value("seen", { panel: false })

  ctx.AddPanel({
    id: PANEL,
    title: T("Project"),
    description: T("What it must do, how it fits together, and what you decided"),
    icon: "jidai-map",
    order: 5,
    width: 440,
    mobile: { title: T("Project"), order: 15, kind: "menu", icon: "jidai-map" },
    render: (view, props) => panel.render(env, view, props),
  })

  const toggle = () => {
    if (!Sessions.Routed()) return false
    Layout.TogglePanel(PANEL)
    return true
  }
  ctx.AddCommand({
    id: "project",
    title: T("Show or hide the project"),
    description: T("What it must do, how it fits together, and what you decided"),
    keywords: "map architecture notebook decisions promises account jidai",
    section: "session",
    bind: App.Platform === "macos" ? "ctrl+mod+m" : "ctrl+alt+m",
    editable: true,
    requiresSession: true,
    featured: true,
    run: toggle,
  })

  // What a tip's button leads to, and the quickest way there for whoever knows it.
  const at = (id, tab, title, more) =>
    ctx.AddCommand({
      id,
      title,
      ...more,
      section: "session",
      editable: true,
      requiresSession: true,
      run: () => {
        const session = Sessions.Routed()
        if (!session) return false
        env.show({ sessionId: session.id, directory: session.directory }, tab)
        return true
      },
    })
  at("must-do", "account", T("Show what it must do"), {
    featured: true,
    description: T("What was promised, and what came out when it was tried"),
  })
  at("map", "map", T("Show the project map"), { description: T("How its parts fit together") })
  at("notebook", "notebook", T("Show the notebook"), { description: T("What you decided, and why") })

  ctx.AddSlot({
    id: "open-project",
    at: "session.header",
    order: 15,
    render: (view, props) => {
      if (!props.sessionId) return null
      const shown = Layout.PanelState(PANEL, props.sessionId)
      return ui.iconButton({
        key: "jidai-project",
        icon: "jidai-map",
        label: T("Project"),
        help: T("Project"),
        keybind: `${ctx.id}.project`,
        pressed: shown === "visible",
        onPress: toggle,
      })
    },
  })

  // The first conversation opens the map once, so that it is found.
  const introduce = (session) => {
    if (!session || seen.Get().panel || Layout.Narrow()) return
    seen.Set({ panel: true })
    Layout.OpenPanel(PANEL, { sessionId: session.id })
  }
  Sessions.RoutedChanged.Connect(introduce)
  introduce(Sessions.Routed())

  // ```map blocks in a reply: a piece of the live map where the words are.
  ctx.AddCodeBlock({
    id: "map",
    languages: ["map"],
    render: (view, props) => {
      const session = props.sessionId ? Sessions.Get(props.sessionId) : Sessions.Routed()
      if (!session || props.streaming)
        return props.streaming
          ? ui.col({ w: "full", h: 120, center: true, radius: 12, border: "border-weak" }, [ui.loader({ key: "l" })])
          : null
      const ask = {}
      for (const row of props.code.split("\n")) {
        const m = /^\s*(focus|highlight)\s*:\s*(.*)$/.exec(row)
        if (m) ask[m[1]] = m[2].trim()
      }
      const focus = (ask.focus || "")
        .replace(/^\.?\/?/, "")
        .replace(/\/$/, "")
        .replace(/^\.$/, "")
      const res = env.state.map(session.directory, focus)
      if (!res.value)
        return ui.col({ w: "full", h: 120, center: true, radius: 12, border: "border-weak" }, [
          res.error ? ui.text(res.error, { size: 12, color: "text-weak" }) : ui.loader({ key: "l" }),
        ])
      if (!res.value.areas.length) return null
      const marks = {}
      for (const words of (ask.highlight || "").split(",")) {
        const a = maps.find(res.value.areas, words)
        if (a) marks[a.id] = true
      }
      const glow = env.state.glow(env.state.rootOf(session.id))
      return ui.col({ w: "full", radius: 14, border: "border-weak", clip: 14 }, [
        view.Memo(`map-${focus}-${ask.highlight || ""}`, `${env.state.version()}`, () =>
          ui.col({ w: "full", px: 14, pt: 10, pb: 6 }, [
            floors.draw({
              key: "inline",
              map: res.value,
              width: 600,
              looking: null,
              marks,
              glow,
              edited: [],
              lens: "structure",
              onPick: (a) => {
                const v = panel.viewOf(session.directory)
                v.tab = "map"
                v.focus = focus
                v.chosen = a.id
                v.trail = []
                Layout.OpenPanel(PANEL, { sessionId: session.id })
                env.state.changed.Fire()
              },
            }),
          ]),
        ),
        ui.row({ key: "foot", w: "full", px: 12, pb: 8, justify: "between", align: "center" }, [
          ui.text(focus || res.value.title, { size: 12, lineHeight: 18, color: "text-weak" }),
          ui.text(marks && Object.keys(marks).length ? T("Outlined: what this is about") : "", {
            size: 12,
            lineHeight: 18,
            color: "text-weak",
          }),
        ]),
      ])
    },
  })

  evidence.add(ctx, env)
  ending.add(ctx, env)
  start.add(ctx, env)
  trust.add(ctx, env)
})
