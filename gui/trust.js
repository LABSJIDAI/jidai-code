// What a project brings along, such as plugins and tool servers. It came with the folder, so it doesn't count until the person has said yes to it.
// Until then the project works, and the question stands above the message box without being in the way.
const ui = require("@opencode/ui")
const { T, digits } = require("./words")

const DIALOG = "trust"
const SMALL = Object.freeze({ size: 13, lineHeight: 19, color: "text-weak", wrap: true })
/** A function, so that each word is asked for in the language of the moment. */
const NAMES = {
  programs: () => T("Programs"),
  servers: () => T("Tool servers"),
  rules: () => T("Rules"),
  providers: () => T("Model providers"),
  commands: () => T("Commands and agents"),
  other: () => T("Other settings"),
}
const open = (one) => one.state === "new" || one.state === "changed" || one.state === "gone"
/** Rules that were allowed and aren't there any more. They hold until the person lets them go, so here a yes takes something away. */
const lost = (one) => one.state === "gone" || one.state === "kept"

/** What it is about, in a sentence. */
const SAYS = {
  allowed: () => T("Allowed. They count in this folder."),
  refused: () => T("Not allowed. The project works without them."),
  changed: () => T("This was added or changed since your last answer. It counts once you allow it."),
  gone: () => T("They still hold here until you let them go."),
  kept: () => T("Kept. These rules hold, although the project no longer has them."),
}
const says = (one) =>
  SAYS[one.state]
    ? SAYS[one.state]()
    : T(
        "They came with the folder and would run on this computer. Allow them only if you know who made them. The project works without them as well.",
      )
const title = (one) =>
  one.state === "gone"
    ? T("Rules you had allowed are gone from this project")
    : T("This project brings programs and rules of its own")

const named = (what) => (NAMES[what] || NAMES.other)()
/** How much there is of each kind, so that nobody overlooks what lies further down in a long list. */
const counts = (one) => one.brings.map(({ what, count }) => `${named(what)}: ${digits(count)}`).join("  ·  ")

/** All of it, line by line: what isn't seen can't be agreed to. */
const list = (one) =>
  ui.col(
    { key: "brings", w: "full", maxH: 230, scrollY: true, gap: 8, px: 12, py: 10, radius: 11, fill: "surface-1" },
    one.brings.map(({ what, says }) =>
      ui.col({ key: what, w: "full", gap: 1 }, [
        ui.text(named(what), { key: "h", size: 12, lineHeight: 18, color: "text-weak" }),
        ...says.map((said, i) =>
          ui.text(said, {
            key: `n${i}`,
            size: 12,
            lineHeight: 18,
            mono: true,
            color: "text-strong",
            wrap: true,
          }),
        ),
      ]),
    ),
  )

function card(env, directory, one, key) {
  const answer = (yes) => () =>
    task.spawn(async () => {
      try {
        const done = await env.state.call(directory, "answer", { folder: one.folder, print: one.print, yes })
        if (!done.ok) env.Toast.Error(T("That didn't work"))
      } catch (e) {
        env.Toast.Error(T("That didn't work"), String((e && e.message) || e))
      }
    })
  const button = (key, text, first, yes) =>
    ui.button({ key, text, size: "small", variant: first ? "contrast" : "neutral", onPress: answer(yes) })
  // First comes what one would mostly choose. Rules that forbid are better kept than let go by mistake.
  const yes =
    one.state === "allowed" || !one.whole
      ? null
      : button("yes", lost(one) ? T("Let them go") : T("Allow them"), !lost(one), true)
  const no =
    one.state === "refused" || one.state === "kept"
      ? null
      : button("no", lost(one) ? T("Keep them") : T("Work without them"), lost(one), false)
  return ui.col({ key, w: "full", gap: 10, role: "group", label: title(one) }, [
    // Once it is answered, the answer is what one looks for.
    ui.text(open(one) ? title(one) : says(one), {
      key: "title",
      size: 15,
      lineHeight: 21,
      weight: "semibold",
      color: "text-strong",
      wrap: true,
    }),
    open(one) ? ui.text(says(one), { ...SMALL, key: "says" }) : null,
    ui.text(one.folder, { ...SMALL, key: "folder", mono: true, size: 12 }),
    ui.text(counts(one), { ...SMALL, key: "counts" }),
    list(one),
    one.whole
      ? null
      : ui.text(T("This is too long to be shown to its end, so it can’t be allowed."), { ...SMALL, key: "long" }),
    one.more
      ? ui.text(
          open(one)
            ? T("Not shown yet, and asked about afterwards: {{count}}", { count: digits(one.more) })
            : `+ ${digits(one.more)}`,
          { ...SMALL, key: "more" },
        )
      : null,
    ui.row({ key: "answers", gap: 8, wrap: true }, lost(one) ? [no, yes] : [yes, no]),
  ])
}

const asked = (env, directory) => {
  const known = directory ? env.state.trust(directory).value : null
  return (known && known.asks) || []
}

function add(ctx, env) {
  const Dialog = ctx.GetService("Dialog")
  const Sessions = ctx.GetService("Sessions")
  // The folder that is open, also before a conversation in it has begun.
  let here = ""
  ctx.AddSlot({
    id: "trust",
    at: "composer.before",
    order: 1,
    render(view, props) {
      here = props.directory || here
      const one = asked(env, props.directory).find(open)
      return one
        ? ui.col({ key: "trust", w: "full", mt: 10, pad: 16, radius: 14, border: "border-weak", fill: "bg-base" }, [
            card(env, props.directory, one, "card"),
          ])
        : null
    },
  })
  ctx.AddDialog({
    id: DIALOG,
    title: T("What this project may run"),
    render(view, props) {
      const directory = props.data && props.data.directory
      const all = asked(env, directory)
      return ui.col({ key: "all", w: "full", pad: 16, gap: 22 }, [
        ...(all.length
          ? all.map((one) => card(env, directory, one, `${one.folder} ${one.state}`))
          : [ui.text(T("This project brings nothing of its own that would run."), { ...SMALL, key: "none" })]),
      ])
    },
  })
  ctx.AddCommand({
    id: "trust",
    title: T("What this project may run"),
    description: T("The plugins, tool servers and rules you allowed it. Take back your trust here"),
    keywords: "trust allow plugins tool servers mcp rules permissions jidai",
    section: "session",
    editable: true,
    featured: true,
    run: () => {
      const session = Sessions.Routed()
      const directory = session ? session.directory : here
      if (!directory) return false
      Dialog.Open(DIALOG, { directory })
      return true
    },
  })
}

module.exports = { add, card, says, open }
