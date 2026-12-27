// The account: what the software must do, what came out when that was tried, and what waits for the person. It says
// what happened and when, never that something is right.
const ui = require("@opencode/ui")
const { plain } = require("./map")
const { suggest } = require("./state")
const { toe } = require("./toe")
const { T, N, list, when } = require("./words")

const TITLE = Object.freeze({ size: 14, lineHeight: 20, weight: "semibold", color: "text-strong" })
const BODY = Object.freeze({ size: 13.5, lineHeight: 20, color: "text-base", wrap: true })
const QUIET = Object.freeze({ size: 12.5, lineHeight: 18, color: "text-weak", wrap: true })
const HINT = Object.freeze({ size: 12, lineHeight: 18, color: "text-weak", wrap: true })

const file = (p) => p.split("/").pop()
/** The first few names, and how many more there are. */
const few = (names, most) =>
  names.length > most
    ? T("{{names}} and {{more}} more", { names: names.slice(0, most).join(", "), more: names.length - most })
    : list(names)

/** How a promise stands, as a toe, and its colour where the usual one isn't meant. @type {Record<string, [any, any?]>} */
const LOOK = {
  works: ["kept"],
  /** It worked, and something it's connected with changed since. */ beside: ["kept", "icon-weak"],
  fails: ["broken"],
  moved: ["untried"],
  /** It works, but not the way the person agreed to. */ lapsed: ["untried", "status-warning"],
  untried: ["untried"],
}
/** It was tried and wasn't so. That its files changed since does not make that go away. */
const failed = (p) => p.state === "fails" || (p.state !== "works" && p.state !== "stuck" && p.cases.some((c) => !c.ok))
/** What a person has to know about first. */
const broken = (p) => failed(p) || p.state === "stuck"
function look(p) {
  if (failed(p) || p.state === "stuck") return LOOK.fails
  if (p.state === "works") return p.lapsed ? LOOK.lapsed : p.connected.length ? LOOK.beside : LOOK.works
  return p.state === "moved" ? LOOK.moved : LOOK.untried
}
/** What is known about a promise, in a sentence. It says what happened and when, and never that something is right. */
function stand(p) {
  const at = p.at ? when(p.at, true) : ""
  if (p.state === "works") {
    const near = p.connected.slice(0, 2).map(file)
    return [
      T("Worked on {{when}}", { when: at }),
      near.length ? T("{{names}} changed since, and it is connected with that", { names: list(near) }) : "",
      p.lapsed === "answers" ? T("These are not the answers you agreed to") : "",
      p.lapsed === "program" ? T("It is tried by another program than when you agreed") : "",
      p.lapsed === "words" ? T("Not what you agreed to") : "",
      p.agreed && !p.lapsed ? T("You said these answers are right") : "",
    ]
      .filter(Boolean)
      .join(". ")
  }
  if (p.state === "fails") return T("Does not do this now. Tried on {{when}}", { when: at })
  if (p.state === "stuck") return T("Could not be tried with the code as it is now")
  if (p.state === "moved") {
    const since = p.moved.length
      ? T("Changed and not tried since: {{names}}", { names: few(p.moved.map(file), 2) })
      : T("Not tried since something it rests on changed")
    return failed(p) ? `${T("Did not do this on {{when}}", { when: at })}. ${since}` : since
  }
  if (p.allowed) return T("Not tried on this computer")
  if (!p.program) return T("Nothing tries it yet")
  if (p.touches) return T("Waits for you, because of what trying it does: {{what}}", { what: p.touches })
  return p.foreign
    ? T("Came with the project, never allowed on this computer")
    : T("Its program was changed and has to be allowed again")
}

function press(env, v, directory, method, input, after) {
  v.busy = method + (input.ids ? input.ids.join() : input.id || "")
  env.state.changed.Fire()
  task.spawn(async () => {
    try {
      const answer = await env.state.call(directory, method, input)
      if (after) after(answer)
    } catch (e) {
      env.Toast.Show({ title: T("That didn't work"), description: String((e && e.message) || e), variant: "error" })
    }
    v.busy = ""
    env.state.changed.Fire()
  })
}

const tell = (env, title, description) => env.Toast.Show({ title, description, variant: "error" })
/** What was asked for and didn't happen. */
const refused = (env, a) => {
  if (a.refused && a.refused.length) tell(env, T("Not tried"), list(a.refused.slice(0, 4)))
}
const button = (key, text, onPress, more) => ui.button({ key, text, size: "small", onPress, ...more })
const quiet = { variant: /** @type {const} */ ("ghost") }

/** What was tried and what came out, before and now. */
function answers(p) {
  // Old answers are never shown as if they had come out now.
  const old = p.answered && (p.state === "stuck" || p.state === "moved")
  const compare = p.before && p.cases.some((c) => p.before.some((b) => b.tried === c.tried && b.got !== c.got))
  const cell = (key, text, color, w) =>
    ui.col({ key, w, shrink: true, minW: 0 }, [
      ui.text(text, { size: 12.5, lineHeight: 18, color, wrap: true, selectable: true }),
    ])
  const third = compare ? "36%" : "46%"
  const rest = compare ? "32%" : "54%"
  const head = (key, text, w) => cell(key, text, "text-weak", w)
  return ui.col({ key: "answers", w: "full", radius: 11, border: "border-weak", clip: 11, fill: "bg-base" }, [
    ui.row(
      { key: "h", w: "full", px: 10, py: 5, gap: 10, fill: "surface-1" },
      [
        head("t", T("Tried"), third),
        compare ? head("b", T("Before"), rest) : null,
        head("n", old ? when(p.answered, true) : compare ? T("Now") : T("What came out"), rest),
      ].filter(Boolean),
    ),
    ...p.cases.map((c, i) => {
      const was = compare && p.before.find((b) => b.tried === c.tried)
      return ui.col({ key: `r${i}`, w: "full" }, [
        ui.divider({ key: "d" }),
        ui.row(
          { key: "r", w: "full", px: 10, py: 6, gap: 10, align: "start" },
          [
            cell("t", c.tried, "text-base", third),
            compare ? cell("b", was ? was.got : "", was && was.got !== c.got ? "text-base" : "text-weak", rest) : null,
            cell("n", c.got, c.ok ? "text-strong" : "status-danger", rest),
          ].filter(Boolean),
        ),
      ])
    }),
  ])
}

/** Files that changed beside its own. What it is connected with stands under its title already. */
function beside(p) {
  if (p.state === "untried" || !p.others) return ""
  return N(
    p.others,
    "Since then one other file changed. Nothing here connects it to this, which does not prove that nothing does.",
    "Since then {{count}} other files changed. Nothing here connects them to this, which does not prove that nothing does.",
  )
}

function promise(env, v, props, p) {
  const open = Boolean(v.open[p.id])
  const { state } = env
  const sign = look(p)
  const go = (method, input, after) => press(env, v, props.directory, method, input, after)
  const session = props.sessionId ? { sessionID: props.sessionId } : {}
  const gone = p.status === "done" || p.status === "superseded"
  const head = ui.row(
    {
      key: "head",
      w: "full",
      px: 8,
      py: 6,
      gap: 9,
      align: "start",
      radius: 9,
      hover: "surface-hover",
      role: "button",
      focusable: true,
      label: `${p.title}. ${stand(p)}`,
      onPress: () => {
        v.open[p.id] = !open
        state.changed.Fire()
      },
    },
    [
      ui.box({ key: "i", w: 29, pt: 3 }, [gone ? toe("untried", "icon-weaker") : toe(sign[0], sign[1])]),
      ui.col({ key: "t", grow: 1, shrink: true, minW: 0, gap: 1 }, [
        ui.text(p.title, { ...TITLE, wrap: true, color: gone ? "text-weak" : "text-strong" }),
        ui.text(
          gone
            ? [
                p.status === "done" ? T("No longer promised") : T("Something else was promised instead"),
                failed(p) ? T("It did not do this when it was last tried") : "",
              ]
                .filter(Boolean)
                .join(". ")
            : stand(p),
          {
            ...QUIET,
            color: !gone && broken(p) ? "status-danger" : "text-weak",
          },
        ),
      ]),
      ui.box({ key: "chev", pt: 4 }, [
        ui.icon(open ? "chevron-down" : "chevron-right", { size: 12, color: "icon-weaker" }),
      ]),
    ],
  )
  if (!open) return ui.col({ key: `p-${p.id}`, w: "full" }, [head])

  const body = []
  if (p.summary && p.summary !== p.title) body.push(ui.text(plain(p.summary), BODY, { key: "why", selectable: true }))
  const note =
    p.note &&
    ui.text(
      T(p.note),
      { ...QUIET, ...(p.state === "stuck" ? { color: "status-danger" } : {}) },
      { key: "note", selectable: true },
    )
  // Why it can't be tried stands before what came out when it could.
  if (note && p.state === "stuck") body.push(note)
  if (p.cases.length) body.push(answers(p))
  if (note && p.state !== "stuck") body.push(note)
  const also = beside(p)
  if (also) body.push(ui.text(also, HINT, { key: "also" }))
  if (p.touches)
    body.push(
      ui.text(T("It is only tried when you ask, because of what that does: {{what}}", { what: p.touches }), QUIET, {
        key: "touches",
      }),
    )

  const busy = v.busy === `attempt${p.id}`
  const actions = []
  const can = !gone && p.allowed
  const talk = env.Composer.Active()
  const attempt = (more) =>
    busy
      ? ui.loader({ key: "busy" })
      : button("again", T("Try it now"), () => go("attempt", { ids: [p.id], ...session }, (a) => refused(env, a)), more)
  // What a person can answer depends on what they are looking at: a failure, an old answer, or a fresh one.
  if (can && p.state === "fails") {
    const bad = p.cases.find((c) => !c.ok) || p.cases[0]
    if (talk) {
      actions.push(
        button("fix", T("Have it put right"), () =>
          suggest(
            env.Composer,
            T(
              'This is not what was promised: "{{title}}". For "{{tried}}" it says "{{got}}". Please find out why and put it right.',
              { title: p.title, tried: bad.tried, got: bad.got },
            ),
          ),
        ),
      )
      actions.push(
        button("new", T("I want something else now"), () =>
          suggest(env.Composer, T('About "{{title}}": I want it different now. It should ', { title: p.title })),
        ),
      )
    }
    actions.push(attempt(quiet))
  } else if (can && p.state === "stuck") {
    if (talk)
      actions.push(
        button("fix", T("Have it put right"), () =>
          suggest(
            env.Composer,
            T(
              '"{{title}}" can\'t be tried any more with the code as it is now: {{why}} Please find out why and put it right.',
              { title: p.title, why: p.note },
            ),
          ),
        ),
      )
    actions.push(attempt(quiet))
  } else if (can && p.state === "works") {
    if (!p.agreed)
      // Said about a suggestion, it is the yes that the suggestion waits for.
      actions.push(
        button("right", p.status === "proposed" ? T("That's right, keep it so") : T("That's right"), () =>
          go("agree", { id: p.id, answers: p.answers }, (a) => {
            if (!a.ok)
              tell(env, T("Something else came out in the meantime"), T("Look again before you say that it is right."))
          }),
        ),
      )
    if (talk) {
      // With more than one answer only the person knows which one is wrong.
      const wrong =
        p.cases.length === 1
          ? T('"{{title}}" is not right. For "{{tried}}" it says "{{got}}", but it should ', {
              title: p.title,
              tried: p.cases[0].tried,
              got: p.cases[0].got,
            })
          : T('"{{title}}" is not right. ', { title: p.title })
      actions.push(button("wrong", T("That's wrong"), () => suggest(env.Composer, wrong), p.agreed ? quiet : {}))
    }
    actions.push(attempt(quiet))
  } else if (can) actions.push(attempt({}))
  const read = v.program[p.id] && v.program[p.id].name === p.program ? v.program[p.id] : null
  if (!gone && !p.allowed && p.program)
    actions.push(
      button("allow", read ? T("Allow it and try") : T("Read its program"), () =>
        read
          ? go("attempt", { ids: [p.id], allow: read.name, ...session }, (a) => refused(env, a))
          : go("program", { id: p.id }, (a) => {
              v.program[p.id] = a
            }),
      ),
    )
  if (!gone && p.allowed)
    actions.push(
      button(
        "how",
        read ? T("Hide the program") : T("How it is tried"),
        () => {
          if (read) {
            delete v.program[p.id]
            state.changed.Fire()
          } else
            go("program", { id: p.id }, (a) => {
              v.program[p.id] = a
            })
        },
        quiet,
      ),
    )
  if (p.status === "proposed" && p.state !== "works")
    actions.push(
      button("hold", T("Promise it all the same"), () => go("settle", { id: p.id, kind: "promise", status: "active" })),
    )
  if (p.status === "proposed")
    actions.push(
      button("away", T("Not needed"), () => go("settle", { id: p.id, kind: "promise", status: "done" }), quiet),
    )
  if (p.status === "active")
    actions.push(
      button("drop", T("No longer promised"), () => go("settle", { id: p.id, kind: "promise", status: "done" }), quiet),
    )
  if (p.status === "done")
    actions.push(
      button("back", T("Promise it again"), () => go("settle", { id: p.id, kind: "promise", status: "active" }), quiet),
    )
  if (actions.length) body.push(ui.row({ key: "actions", gap: 6, wrap: true, align: "center" }, actions))
  const program = read
  if (program && program.text)
    body.push(
      ui.col({ key: "program", w: "full", px: 10, py: 8, radius: 11, fill: "surface-1", gap: 6 }, [
        ui.text(program.command, {
          size: 11.5,
          lineHeight: 17,
          mono: true,
          color: "text-weak",
          wrap: true,
          selectable: true,
        }),
        ui.col({ key: "code", w: "full", maxH: 260, scrollY: true }, [
          ui.text(program.text, {
            size: 11.5,
            lineHeight: 17,
            mono: true,
            color: "text-base",
            wrap: true,
            selectable: true,
          }),
        ]),
      ]),
    )
  return ui.col({ key: `p-${p.id}`, w: "full" }, [
    head,
    ui.col({ key: "open", w: "full", pl: 46, pr: 10, pt: 2, pb: 14, gap: 10 }, body),
  ])
}

const section = (key, title, count, rows, action) =>
  ui.col({ key, w: "full", gap: 2 }, [
    ui.row({ key: "h", w: "full", px: 8, pb: 2, gap: 6, align: "center", justify: "between" }, [
      ui.row({ key: "l", gap: 6, align: "center" }, [
        ui.text(title, { size: 12, lineHeight: 18, weight: "medium", color: "text-weak" }),
        ...(count === ""
          ? []
          : [ui.text(String(count), { size: 12, lineHeight: 18, color: "text-weak", tabular: true })]),
      ]),
      ...(action ? [action] : []),
    ]),
    ...rows,
  ])

/** A few sentences for whoever opens this after two weeks, worst first. */
function headline(kept, waiting) {
  if (!kept.length)
    return waiting
      ? N(
          waiting,
          "Nothing is promised yet. One suggestion waits for your yes.",
          "Nothing is promised yet. {{count}} suggestions wait for your yes.",
        )
      : T("Nothing is promised yet.")
  const bad = kept.filter(failed).length
  const stuck = kept.filter((p) => p.state === "stuck").length
  const other = kept.filter((p) => p.state === "works" && p.lapsed === "answers").length
  const program = kept.filter((p) => p.state === "works" && p.lapsed === "program").length
  const old = kept.filter((p) => !failed(p) && p.state === "moved").length
  const never = kept.filter((p) => p.state === "untried").length
  const works = kept.length - bad - stuck - other - program - old - never
  if (works === kept.length)
    return N(
      works,
      "The one promise worked when it was last tried.",
      "All {{count}} promises worked when they were last tried.",
    )
  const rest = bad + stuck + other + program + old + never
  const say = [
    bad
      ? N(
          bad,
          "{{count}} of {{all}} does not do what was promised.",
          "{{count}} of {{all}} do not do what was promised.",
          { all: kept.length },
        )
      : "",
    stuck
      ? N(
          stuck,
          "{{count}} could not be tried with the code as it is now.",
          "{{count}} of them could not be tried with the code as it is now.",
        )
      : "",
    other
      ? N(other, "{{count}} does something else than you agreed to.", "{{count}} do something else than you agreed to.")
      : "",
    program
      ? N(
          program,
          "{{count}} is tried by another program than when you agreed.",
          "{{count}} are tried by another program than when you agreed.",
        )
      : "",
    old
      ? N(old, "{{count}} was not tried since the code changed.", "{{count}} were not tried since the code changed.")
      : "",
    never ? N(never, "{{count}} was never tried here.", "{{count}} were never tried here.") : "",
    works && rest
      ? N(works, "The other one worked when last tried.", "The other {{count}} worked when last tried.")
      : "",
  ]
  return say.filter(Boolean).join(" ")
}

/** What changed since the person last accepted a version. */
function moved(env, v, props, s) {
  const go = (method, input, after) => press(env, v, props.directory, method, input, after)
  const yes = button("yes", s.yes ? T("Accept it as it is now") : T("Accept this version"), () => {
    v.accepting = true
    env.state.changed.Fire()
  })
  const confirm = ui.row({ key: "sure", gap: 8, align: "center", wrap: true }, [
    ui.text(
      s.doubt
        ? `${s.doubt} ${T("Remember the software as it is now all the same?")}`
        : T("Remember the software as it is now, as the version you said yes to?"),
      QUIET,
    ),
    button("do", T("Yes, accept it"), () => {
      v.accepting = false
      go("accept", {}, (a) => {
        if (!a.ok) tell(env, T("Not accepted"), T("This folder can't be remembered as a version."))
      })
    }),
    button(
      "no",
      T("Not now"),
      () => {
        v.accepting = false
        env.state.changed.Fire()
      },
      quiet,
    ),
  ])
  const act = v.accepting ? confirm : yes
  if (!s.yes)
    return section("since", T("Your last yes"), "", [
      ui.col({ key: "b", w: "full", px: 8, gap: 8, align: "start" }, [
        ui.text(
          T(
            "When you are content with the software as it is, accept it. From then on you see here what moved since, and what nobody has looked at.",
          ),
          QUIET,
        ),
        act,
      ]),
    ])
  // A yes that came with the notebook is somebody else's.
  const who = (a) => ({ name: a.by, when: when(a.at, true) })
  const title = s.mine
    ? T("Since you accepted it on {{when}}", who(s.yes))
    : s.yes.script
      ? T("Since {{name}} accepted it on {{when}}, as a script says", who(s.yes))
      : T("Since {{name}} accepted it on {{when}}, according to the notebook", who(s.yes))
  if (!s.changes)
    return section("since", title, "", [
      ui.col({ key: "b", w: "full", px: 8, gap: 8, align: "start" }, [
        ui.text(T("That version can't be compared on this computer."), QUIET),
        act,
      ]),
    ])
  const facts = []
  if (s.yes.note) facts.push(ui.text(`"${s.yes.note}"`, QUIET, { key: "words" }))
  if (s.later)
    facts.push(
      ui.text(
        s.later.script
          ? T("Later {{name}} accepted it on {{when}}, as a script says. That is not your yes.", who(s.later))
          : T("Later {{name}} accepted it on {{when}}, according to the notebook. That is not your yes.", who(s.later)),
        QUIET,
        { key: "later" },
      ),
    )
  if (s.yes.open && s.yes.open.length)
    facts.push(
      ui.text(T("Not kept at that moment, or not tried: {{names}}.", { names: few(s.yes.open, 4) }), QUIET, {
        key: "then",
      }),
    )
  if (!s.parts.length)
    return section("since", title, "", [
      ui.col(
        { key: "b", w: "full", px: 8, gap: 8, align: "start" },
        [...facts, ui.text(T("Nothing that matters has changed."), QUIET, { key: "same" }), s.mine ? null : act].filter(
          Boolean,
        ),
      ),
    ])
  const say = (key, text, color) =>
    facts.push(
      ui.text(text, { ...BODY, size: 12.5, lineHeight: 19, ...(color ? { color } : {}) }, { key, selectable: true }),
    )
  say(
    "parts",
    N(
      s.parts.reduce((n, p) => n + p.files, 0),
      "One file changed, in {{parts}}.",
      "{{count}} files changed, in {{parts}}.",
      {
        parts: few(
          s.parts.map((p) => p.name),
          4,
        ),
      },
    ),
  )
  if (s.promises.length) {
    const works = s.promises.filter((p) => p.state === "works" && p.triedSince).length
    const fails = s.promises.filter((p) => p.bad).length
    const rest = s.promises.length - works - fails
    const told = [
      works ? T("tried again and working: {{n}}", { n: works }) : "",
      fails ? T("not kept: {{n}}", { n: fails }) : "",
      rest ? T("not tried since: {{n}}", { n: rest }) : "",
    ].filter(Boolean)
    say(
      "promises",
      N(s.promises.length, "It can affect one promise ({{how}}).", "It can affect {{count}} promises ({{how}}).", {
        how: told.join(", "),
      }),
      fails ? "status-danger" : undefined,
    )
  }
  for (const l of s.links.slice(0, 3))
    say(
      `l-${l.from}-${l.to}`,
      T("New connection: {{from}} now uses {{to}} ({{file}}).", { from: l.from, to: l.to, file: file(l.file) }),
    )
  if (s.outside.length)
    say(
      "outside",
      T("Now uses from outside: {{names}}.", {
        names: few(
          s.outside.map((o) => o.name),
          6,
        ),
      }),
    )
  if (s.broken.length)
    say(
      "rules",
      N(s.broken.length, "One place breaks a rule: {{rule}}.", "{{count}} places break a rule: {{rule}}.", {
        rule: s.broken[0].title,
      }),
      "status-danger",
    )
  if (s.unseen.length)
    say(
      "unseen",
      T("No promise and no test covers {{names}}.", { names: few(s.unseen.map(file), 3) }),
      "status-warning",
    )
  if (env.Composer.Active())
    facts.push(
      ui.row({ key: "act", gap: 6, pt: 4, wrap: true, align: "center" }, [
        act,
        button(
          "walk",
          T("Walk me through it"),
          () =>
            suggest(
              env.Composer,
              T(
                "Walk me through what changed since the version accepted on {{when}}: what is different for the people who use it, what you are least sure of, and what I should look at myself before I accept it. ",
                { when: when(s.yes.at) },
              ),
            ),
          quiet,
        ),
      ]),
    )
  else facts.push(act)
  return section("since", title, "", [ui.col({ key: "b", w: "full", px: 8, gap: 4, align: "start" }, facts)])
}

function empty(env) {
  return ui.col(
    { key: "none", w: "full", center: true, pad: 28, gap: 8 },
    [
      ui.icon("jidai-account", { size: 28, color: "icon-weaker" }),
      ui.text(T("Nothing is promised yet"), { size: 15, lineHeight: 22, weight: "medium", color: "text-strong" }),
      ui.col({ key: "why", maxW: 360 }, [
        ui.text(
          T(
            'A promise is one thing the software must do, in your words: "Orders for tomorrow close at 18:00". Jidai writes a small program that tries it, and you see what comes out, before a change and after it. When the code it rests on changes, it is tried again.',
          ),
          QUIET,
          { textAlign: "center" },
        ),
      ]),
      env.Composer.Active()
        ? button("start", T("Find what matters here"), () => suggest(env.Composer, "/promises"), { mt: 6 })
        : null,
    ].filter(Boolean),
  )
}

function render(env, view, props, v) {
  const res = env.state.account(props.directory)
  const a = res.value
  if (!a)
    return ui.col({ key: "wait", grow: 1, w: "full", center: true, pad: 24 }, [
      res.error ? ui.text(res.error, QUIET) : ui.loader({ key: "l" }),
    ])
  const kept = a.promises.filter((p) => p.status === "active")
  const also = a.promises.filter((p) => p.status === "proposed")
  const gone = a.promises.filter((p) => p.status === "done" || p.status === "superseded")
  const due = kept.filter(
    (p) => p.allowed && !p.touches && (p.state !== "works" || p.connected.length || p.hidden.length),
  )
  const all = kept.filter((p) => p.allowed && !p.touches)
  const trying = v.busy.startsWith("attempt") && v.busy.includes(",")
  const rows = []
  if (a.damaged.length)
    rows.push(
      section("damaged", T("Notes that can't be read"), a.damaged.length, [
        ui.text(
          T("{{names}}: what stands there is missing here. A merge can leave a note like that.", {
            names: few(a.damaged, 5),
          }),
          { ...QUIET, color: "status-danger" },
          { px: 8, selectable: true },
        ),
      ]),
    )
  if (!a.promises.length) rows.push(empty(env))
  else {
    rows.push(
      ui.col({ key: "say", w: "full", px: 8 }, [
        ui.text(headline(kept, also.length), {
          size: 15,
          lineHeight: 23,
          color: "text-strong",
          wrap: true,
          selectable: true,
        }),
      ]),
    )
    const some = due.length > 1 ? due : all
    const session = props.sessionId ? { sessionID: props.sessionId } : {}
    rows.push(
      section(
        "promises",
        T("What it must do"),
        kept.length,
        kept.map((p) => promise(env, v, props, p)),
        trying
          ? ui.loader({ key: "trying" })
          : some.length > 1
            ? button(
                "all",
                due.length > 1 ? T("Try {{n}} again", { n: due.length }) : T("Try all {{n}} again", { n: all.length }),
                () =>
                  press(env, v, props.directory, "attempt", { ids: some.map((p) => p.id), ...session }, (a) =>
                    refused(env, a),
                  ),
                quiet,
              )
            : null,
      ),
    )
  }
  const open = kept.filter((p) => p.state !== "works").length
  rows.push(
    moved(env, v, props, {
      ...a.since,
      doubt: open
        ? N(open, "One promise is not kept, or not tried.", "{{count}} promises are not kept, or not tried.")
        : "",
    }),
  )
  if (a.since.unread.length)
    rows.push(
      section("unread", T("Rules that nothing checks"), a.since.unread.length, [
        ui.text(
          T("{{names}}: what the code should be held against could not be read.", { names: list(a.since.unread) }),
          QUIET,
          { px: 8 },
        ),
      ]),
    )
  const waiting = [
    ...a.proposed.map((d) => ({
      ...d,
      icon: "branch",
      ask: T('About the proposal "{{title}}": ', { title: d.title }),
    })),
    ...a.open
      .slice(0, 5)
      .map((t) => ({ ...t, icon: "bullet-list", ask: T('Let\'s pick up "{{title}}". ', { title: t.title }) })),
  ]
  if (waiting.length)
    rows.push(
      section(
        "open",
        T("Left open"),
        a.open.length + a.proposed.length,
        waiting.map((w) =>
          ui.row(
            {
              key: `w-${w.id}`,
              w: "full",
              px: 8,
              py: 5,
              gap: 9,
              align: "start",
              radius: 9,
              hover: "surface-hover",
              role: "button",
              focusable: true,
              label: w.title,
              onPress: () => env.Composer.Active() && suggest(env.Composer, w.ask),
            },
            [
              ui.box({ key: "i", pt: 3 }, [ui.icon(/** @type {any} */ (w.icon), { size: 14, color: "icon-weak" })]),
              ui.col({ key: "t", grow: 1, shrink: true, minW: 0 }, [
                ui.text(w.title, TITLE),
                ui.text(plain(w.summary), QUIET),
              ]),
            ],
          ),
        ),
      ),
    )
  const folded = (key, title, entries) => {
    // Something that does not work is not put away in a drawer.
    const open = v.open[key] === undefined ? key === "also" && (!kept.length || entries.some(broken)) : v.open[key]
    return section(
      key,
      title,
      entries.length,
      open ? entries.map((p) => promise(env, v, props, p)) : [],
      button(
        "fold",
        open ? T("Hide") : T("Show"),
        () => {
          v.open[key] = !open
          env.state.changed.Fire()
        },
        quiet,
      ),
    )
  }
  if (also.length) rows.push(folded("also", T("Suggested, waiting for your yes"), also))
  const unknown = a.questions.filter((q) => !q.by.length && !q.beside)
  if (a.promises.length && unknown.length)
    rows.push(
      section("questions", T("Questions nobody has tried to answer"), "", [
        ...unknown.map((q) =>
          ui.row(
            {
              key: q.key,
              w: "full",
              px: 8,
              py: 2,
              gap: 8,
              align: "center",
              radius: 9,
              hover: "surface-hover",
              role: "button",
              focusable: true,
              label: T(q.question),
              help: T("Ask Jidai to find out"),
              onPress: () =>
                env.Composer.Active() &&
                suggest(
                  env.Composer,
                  `${T(q.question)} ${T("Please find out by trying it, and promise it if it matters here.")} `,
                ),
            },
            [
              ui.text(T(q.question), { ...BODY, size: 12.5, lineHeight: 19 }, { grow: 1, shrink: true, minW: 0 }),
              ui.iconButton({
                key: "away",
                icon: "close-small",
                size: "small",
                label: T("Does not apply here"),
                help: T("Does not apply here"),
                onPress: () => press(env, v, props.directory, "beside", { key: q.key, yes: true }),
              }),
            ],
          ),
        ),
      ]),
    )
  if (gone.length) rows.push(folded("gone", T("No longer promised"), gone))
  if (a.promises.length || a.open.length)
    rows.push(
      section("hand", T("Hand it over"), "", [
        ui.col({ key: "b", w: "full", px: 8, gap: 8, align: "start" }, [
          ui.text(
            T(
              "One page for the next maintainer, a colleague or a client: what it is, what was decided and why, and what came out when it was tried. It is made on this computer and goes nowhere by itself. Read it before you send it.",
            ),
            QUIET,
          ),
          ui.row({ key: "with", gap: 14, wrap: true, align: "center" }, [
            ui.checkbox({
              key: "risks",
              checked: v.risks,
              text: T("With known risks"),
              onChange: (e) => {
                v.risks = Boolean(e.checked)
                env.state.changed.Fire()
              },
            }),
            ui.checkbox({
              key: "threads",
              checked: v.threads,
              text: T("With what is still open"),
              onChange: (e) => {
                v.threads = Boolean(e.checked)
                env.state.changed.Fire()
              },
            }),
          ]),
          v.busy === "handover"
            ? ui.loader({ key: "busy" })
            : button("write", T("Write the page"), () =>
                press(env, v, props.directory, "handover", { risks: v.risks, threads: v.threads }, (answer) => {
                  if (answer.error)
                    env.Toast.Show({
                      title: T("The page was not written"),
                      description: answer.error,
                      variant: "error",
                    })
                  else if (!env.App.OpenPath(answer.file))
                    env.Toast.Show({ title: T("The page is written"), description: answer.file })
                }),
              ),
        ]),
      ]),
    )
  return ui.col(
    {
      key: "account",
      grow: 1,
      w: "full",
      minH: 0,
      shrink: true,
      h: props.height - 45,
      scrollY: true,
      px: 8,
      pt: 14,
      pb: 24,
      gap: 20,
    },
    rows,
  )
}

module.exports = { render, press, refused }
