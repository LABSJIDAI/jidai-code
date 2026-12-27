"""The conversation: the person's words lead at the left without a bubble, every step is one line with its sign, nothing it says
is cut off unread, and no line lies on a flat ground. What is drawn is in session-view's ours.rs and tools/told.rs."""
import lib
from lib import cut, edit

SV = "crates/session-view/src"
STYLE = "crates/opencode-ui/src/style.rs"


def letters():
    edit(
        STYLE,
        ("pub const MD: TextStyle = TextStyle::new(14.0, 440.0).lh(22.4);", "pub const MD: TextStyle = TextStyle::new(15.5, 440.0).lh(25.0);"),
        ("pub const BUBBLE: TextStyle = TextStyle::new(14.0, 440.0).lh(21.0);", "pub const BUBBLE: TextStyle = TextStyle::new(15.0, 480.0).lh(23.0);"),
        ("""    TextStyle::new(17.0, 600.0).lh(25.5),
    TextStyle::new(15.0, 600.0).lh(22.5),
    TextStyle::new(14.0, 670.0).lh(21.0),
    TextStyle::new(14.0, 530.0).lh(21.0),
];

fn readable_weight""", """    TextStyle::new(22.0, 620.0).lh(30.0).tracking(-0.3),
    TextStyle::new(18.5, 620.0).lh(26.0).tracking(-0.2),
    TextStyle::new(16.0, 640.0).lh(24.0),
    TextStyle::new(15.5, 600.0).lh(24.0),
];

fn readable_weight"""),
    )
    # The letters' own height, which the room over and under a paragraph is taken from.
    edit(
        f"{SV}/timeline/rhythm.rs",
        ("(md.size * s * 1984.0 / 2048.0).round() + (md.size * s * 494.0 / 2048.0).round()", "(md.size * s).round() + (md.size * s * 0.303).round()"),
    )


def person():
    edit(f"{SV}/lib.rs", ("pub mod popover;", "pub mod ours;\npub mod popover;"))
    ui = f"{SV}/timeline/parts_ui.rs"
    edit(
        ui,
        ("    below: bool,\n    glow: f32,\n) -> BubbleChrome {", "    below: bool,\n    glow: f32,\n    bare: bool,\n) -> BubbleChrome {"),
        ("    let fill = if pending { p.layer1 } else { p.layer2 };\n    let mut bubble = col()\n        .key(\"bubble\")\n        .px(12.0)\n        .pt(8.0)\n        .corners([14.0, top, end, 14.0])", """    // What was pasted keeps a ground of its own: it's a thing that was handed over, and folds.
    let fill = match () {
        _ if bare => Color::TRANSPARENT,
        _ if pending => p.layer1,
        _ => p.layer2,
    };
    let _ = (top, end);
    let mut bubble = col()
        .key("bubble")
        .px(if bare { 0.0 } else { 14.0 })
        .pt(if bare { 2.0 } else { 10.0 })
        .radius(14.0)"""),
        ("                .corners([14.0, top, end, 14.0])\n", "                .radius(14.0)\n"),
        ("            .justify_end()\n            .child(face.max_w_frac(1.0).shrink())", "            .child(face.max_w_frac(1.0).shrink())"),
        ("        .w_frac(0.82)\n        .max_w(crate::style::bubble_max())\n        .self_end()\n        .items_end()", "        .w_frac(0.94)\n        .max_w(crate::style::bubble_max())\n        .items_start()"),
        ("                .mt(8.0)\n                .justify_end()\n", "                .mt(8.0)\n"),
        ("            .pin(None, None, Some(0.0), Some(-room))", "            .pin(Some(-4.0), None, None, Some(-room))"),
        ("        .h(PENDING_H)\n        .justify_end()\n", "        .h(PENDING_H)\n"),
    )
    edit(
        f"{SV}/timeline/parts.rs",
        ("        .font(crate::style::bubble_font(p.dark))\n        .color(ink)", "        .font(crate::ours::said(&shown, p.dark))\n        .color(ink)"),
        ("    let chrome = ui::user_bubble_shell(p, pending, above, below, glow);\n", """    let bare = quotes.is_none() && crate::ours::is_said(body) && !crate::user_markdown::scan_str(body).is_active();
    let chrome = ui::user_bubble_shell(p, pending, above, below, glow, bare);
"""),
    )
    edit(
        f"{SV}/timeline/attachments.rs",
        (".flex_wrap().justify_end().items_start()", ".flex_wrap().items_start()"),
        ("    Some(row().w_full().justify_end().child(items))", "    Some(row().w_full().child(items))"),
    )
    edit(f"{SV}/timeline/row_build.rs", ('.mt(8.0).justify_end().child(status)', '.mt(8.0).child(status)'))
    edit(f"{SV}/composer/attachments/split_bridge.rs", ("    Some(row().w_full().justify_end().child(slot))", "    Some(row().w_full().child(slot))"))


def steps():
    """One line each, and what a line can't hold goes on in the next."""
    edit(
        f"{SV}/tools/chrome.rs",
        ("""    let mut words = row()
        .key("words")
        .gap(gap)
        .center_y()
        .shrink()
        .min_w(0.0)
        .child_exit(rune::Transition::none())
        .child(title_el);
    if t.console_command {""", """    // A line that opens shows the rest when it does. One that doesn't has to say it all here.
    let whole = !toggles && !t.console_command;
    let mut words = row()
        .key("words")
        .gap(gap)
        .center_y()
        .shrink()
        .min_w(0.0)
        .child_exit(rune::Transition::none());
    if whole {
        words = words.flex_wrap().grow(1.0);
    }
    words = words.child(row().key("head").gap(8.0).center_y().shrink().child(crate::ours::lead(p, c.name, d.busy(), *c.status == ToolStatus::Error)).child(title_el));
    if t.console_command {"""),
        ("""                .font(font)
                .color(p.text)
                .truncate_fade(),
        )
        .shrink()
        .min_w(0.0);""", """                .font(font)
                .color(p.text),
        );
        let sub_el = if whole { sub_el.wrap_anywhere() } else { sub_el.truncate_fade() }.shrink().min_w(0.0);"""),
        ("""                    .font(UI.features("\\"tnum\\""))
                    .color(p.text)
                    .truncate_fade(),
            )
            .shrink()
            .min_w(0.0),
        );""", """                    .font(UI.features("\\"tnum\\""))
                    .color(p.text)
                    .wrap_anywhere(),
            )
            .shrink()
            .min_w(0.0),
        );"""),
        ('        .key(id)\n        .h(28.0)\n', '        .key(id)\n        .min_h(28.0)\n        .py(if whole { 6.0 } else { 0.0 })\n'),
        ('    let line = row().key("line").w_full().h(28.0).gap(2.0).center_y();\n    let decorated', '    let line = row().key("line").w_full().min_h(28.0).gap(2.0).center_y();\n    let decorated'),
    )
    lists = f"{SV}/tools/lists.rs"
    edit(
        lists,
        ("fn generic_trigger(", "pub(super) fn generic_trigger("),
        ("    let d = Display::of(s, cx, c, false);\n    still(trigger(s, p, cx, c, d, generic_trigger(c.name, c.summary()), Press::None, None))", "    super::told::view(s, p, cx, c)"),
        ('    row().key("loaded").shrink().min_w(0.0).min_h(28.0).gap(6.0).center_y()\n', '    row().key("loaded").shrink().min_w(0.0).min_h(28.0).gap(8.0).center_y()\n        .child(crate::ours::lead(p, "skill", false, false))\n'),
    )
    edit(f"{SV}/tools/mod.rs", ("mod trigger_inner;", "mod told;\nmod trigger_inner;"))
    edit(
        f"{SV}/tools/codemode.rs",
        ("#[inline(never)]\nfn mcp_params_card(", """/// Everything a call was told, by name.
pub(super) fn params<S: TimelineHost>(s: &S, p: &Pal, c: &Call) -> El {
    let s: &dyn ops::CodemodeOps = s;
    let input = c.payload.input();
    let raw = serde_json::to_string_pretty(&input).unwrap_or_else(|_| "{}".into());
    let copy = s.copy_button(p, format!("codemode-params-{}", c.id), raw);
    mcp_params_card(p, &input, copy, &|pretty| s.large_body(p, pretty))
}

#[inline(never)]
fn mcp_params_card("""),
        ("        .child_exit(rune::Transition::none())\n        .child(title);\n    if split_tool_namespace(c.name).is_some() {", "        .child_exit(rune::Transition::none())\n        .child(crate::ours::lead(p, c.name, d.busy(), false))\n        .child(title);\n    if split_tool_namespace(c.name).is_some() {"),
    )
    # A command's words are laid over its line, so they have to know what stands before them.
    edit(f"{SV}/tools/console.rs", ('&[], crate::style::UI, None).0 + 6.0;\n                    let arrow_gap', '&[], crate::style::UI, None).0 + 6.0 + crate::ours::LEAD;\n                    let arrow_gap'))
    edit(
        f"{SV}/tools/error.rs",
        ('.shrink().min_w(0.0).child(text(title.clone()).key("title").font(UI).color(p.muted));', '.shrink().min_w(0.0).child(crate::ours::lead(p, c.name, false, true).mr(2.0)).child(text(title.clone()).key("title").font(UI).color(p.muted));'),
        ("    let name = rune::text::measure(title, &[], UI, None).0;", "    let name = crate::ours::LEAD + rune::text::measure(title, &[], UI, None).0;"),
    )
    edit(
        lists,
        ('    let title_w = rune::text::measure(opencode_i18n::t!("ui.tool.read"), &[], UI, None).0;', '    let title_w = crate::ours::LEAD + rune::text::measure(opencode_i18n::t!("ui.tool.read"), &[], UI, None).0;'),
        ("    let mut r = read_group_row_face(p, first.id, title, list, args, [open, long]);", '    let title = row().key("head").gap(8.0).center_y().child(crate::ours::lead(p, "read", pending, false)).child(title);\n    let mut r = read_group_row_face(p, first.id, title, list, args, [open, long]);'),
    )
    # What goes on now carries the footprint.
    edit(f"{SV}/timeline/tail.rs", ("        status_pair = status_pair.child(word_el);\n", '        status_pair = status_pair.child(row().key("under-way").pr(8.0).child(crate::ours::under_way(p))).child(word_el);\n'))
    # A group of steps, and thoughts.
    edit(
        f"{SV}/turns/chrome.rs",
        ("    trigger.child(words).child(a.group_opacity(", "    trigger.child(crate::ours::lead_steps(p)).child(words.ml(4.0)).child(a.group_opacity("),
    )
    edit(
        f"{SV}/activity/label.rs",
        ("                    self.use_tool(title, script_steps && title == name);", "                    self.use_tool(if title == name { crate::ours::tool_name(name) } else { title }, script_steps && title == name);"),
    )


def misses():
    """A group of steps is told in one line. What didn't work isn't told there as done, and the line says how much of it there was."""
    label, plan = f"{SV}/activity/label.rs", f"{SV}/turns/plan.rs"
    edit(
        label,
        ("            continue;\n        }\n        // A flattened error describes the calls alongside it, not an extra command.\n", """            continue;
        }
        if !matches!(rule.name, "shell" | "execute") && crate::ours::missed(t.status, sum) {
            continue;
        }
        // A flattened error describes the calls alongside it, not an extra command.
"""),
        ("    let (buckets, _) = events::summarize_shells(work);\n", """    let (buckets, _) = events::summarize_shells(work);
    if buckets.is_empty() && fallback_scripts.is_empty() && PRIORITY.into_iter().all(|m| !counts.has_mode(m)) && let Some(tried) = crate::ours::only_tried(steps) {
        return Some(tried);
    }
"""),
    )
    # Said aloud it is what stands there.
    cut(label, "    pub fn text(&self) -> String {\n", "    }\n}\n\n/// Appends `parts`", """    pub fn text(&self) -> String {
        let mut out = String::new();
        for (i, car) in self.cars.iter().enumerate() {
            if i > 0 {
                out.push_str(" · ");
            }
            let verb = (!car.verb.is_empty()).then_some(car.verb.as_str());
            push_joined(&mut out, verb.into_iter(), " ");
            if verb.is_some() {
                out.push(' ');
            }
            push_joined(&mut out, car.chips.iter().map(String::as_str).chain(car.clauses.iter().map(|c| c.text.as_str())), ", ");
        }
        out
""")
    edit(
        plan,
        ("script_failed: bool }", "mark: Option<String> }"),
        ("            return Self::Activity { activity, script_failed };\n", """            let mark = match script_failed {
                true => Some(crate::activity::script_notice::outcome_label(Outcome::Error)),
                false => crate::ours::mark(steps),
            };
            return Self::Activity { activity, mark };
"""),
        ('            Self::Activity { activity, script_failed: true } => format!("{} · {}", activity.text(), crate::activity::script_notice::outcome_label(Outcome::Error)),\n',
         '            Self::Activity { activity, mark: Some(mark) } => format!("{} · {mark}", activity.text()),\n'),
    )
    edit(
        f"{SV}/turns/view.rs",
        ("Heading::Activity { activity, script_failed } => activity_words(self, p, a.session, a.key, activity, a.live, *script_failed),",
         "Heading::Activity { activity, mark } => activity_words(self, p, a.session, a.key, activity, a.live, mark.as_deref()),"),
    )
    edit(
        f"{SV}/turns/labels.rs",
        ("    live: bool,\n    failed: bool,\n) -> El {\n    let mut activity_hash", "    live: bool,\n    label: Option<&str>,\n) -> El {\n    let mut activity_hash"),
        ("    let label = failed.then(|| crate::activity::script_notice::outcome_label(opencode_kit::model::Outcome::Error));\n    let reserved = label.as_deref().map_or(", "    let reserved = label.map_or("),
        (".child(crate::activity::tag(p, &t, true)),", ".child(crate::activity::tag(p, t, true)),"),
    )


def helpers():
    # What a sub-agent was asked is told in full: a line that is too long goes on under itself.
    edit(
        f"{SV}/activity/event_row.rs",
        ("""    let mut line = row().key("subagent").h(28.0).gap(8.0).center_y().shrink()""", """    let mut line = row().key("subagent").min_h(28.0).py(6.0).gap(8.0).items_start().shrink()"""),
        ("""        .children((!name.is_empty()).then(|| text(name.clone()).key("subagent-agent").font(UI).color(p.muted)))
        .children((!shown_title.is_empty()).then(|| subagent_title_el(shown_title, p.text)))""", """        .children((!name.is_empty()).then(|| text(name.clone()).key("subagent-agent").font(UI).color(p.muted)))
        .children((!shown_title.is_empty()).then(|| text(shown_title).key("title").dir(rune::Direction::Auto).font(UI).color(p.text).wrap_anywhere().shrink().min_w(0.0)))"""),
        ("""    row().w_full().child(line)
}

#[inline(never)]
fn subagent_classic_inner(""", """    row().w_full().child(line.max_w_frac(1.0))
}

#[inline(never)]
fn subagent_classic_inner("""),
    )


def dots():
    """The ground is the same everywhere: headings no longer stick over what they head, so they need none of their own."""
    cut(
        f"{SV}/turns/chrome.rs",
        "    let trigger = trigger.fill(p.bg_base).sticky_top(sticky);\n",
        "\n}\n\n#[inline(never)]\npub(super) fn finish_group_trigger(",
        "    let _ = (p, sticky, files, open_thought);\n    trigger",
    )
    cut(
        f"{SV}/style/outline.rs",
        "    if has_details {\n        head = head.fill(p.bg_base);",
        "    col()\n        .w_full()\n        .children(head_anchor)",
        "    let _ = (p, has_details, open_or_closing, sticky, hold);\n    let head_anchor: Option<El> = None;\n",
    )
    edit(f"{SV}/style/outline.rs", ('    let mut head = row().key("head").w_full().child(trigger);', '    let head = row().key("head").w_full().child(trigger);'))
    comp = f"{SV}/compaction.rs"
    cut(comp, "        // Keep `bar` opaque before opening", "    }\n    let mut bar_anchor = None;")
    cut(comp, "        const STICKY_UNDER: f32 = 12.0;\n", "    }\n    let mut out = col().w_full().children(bar_anchor).child(bar);")
    edit(comp, ("    let mut bar_anchor = None;\n", "    let bar_anchor: Option<El> = None;\n"))


def numbers():
    """How full the conversation is stands there as a ring; the number comes when it begins to matter, or under the pointer."""
    edit(
        "apps/desktop/src/shell/view/header/plugins/context.rs",
        ("                .on_press(toggle_context_panel)\n                .child(circle);\n", """                .on_press(toggle_context_panel)
                .child(circle);
            if percent < TELLS {
                let said = match (tokens_text.as_deref(), usage.show_cost, usage.cost_text()) {
                    (Some(tokens), true, cost) => format!("{} · {tokens} · {percent}% · {cost}", label.as_ref()),
                    (Some(tokens), false, _) => format!("{} · {tokens} · {percent}%", label.as_ref()),
                    _ => label.as_ref().to_owned(),
                };
                let inner = row().key(scoped(scope, "session-header-context")).center_y().child(btn.help(said));
                return if scope.is_empty() { row().center_y().child(inner) } else { inner };
            }
"""),
        ("const RING_SIZE: f32 = 16.0;\n", "const RING_SIZE: f32 = 16.0;\n/// From here on, in percent, the number is told.\nconst TELLS: u32 = 60;\n"),
        ("/// Single-pass per-frame snapshot", """impl ContextUsage {
    fn cost_text(&self) -> String {
        format_number(self.cost, &NumberFormat { style: Some(NumberStyle::Currency), ..Default::default() })
    }
}

/// Single-pass per-frame snapshot"""),
    )
    # The strip's words are read more often than any others.
    edit(
        "apps/desktop/src/shell/view/header.rs",
        ("const CRUMB: TextStyle = TextStyle::new(13.0, 530.0).lh(16.0).tracking(-0.04);", "const CRUMB: TextStyle = TextStyle::new(14.0, 620.0).lh(18.0).tracking(-0.1);"),
    )


def run():
    letters()
    person()
    steps()
    misses()
    helpers()
    dots()
    numbers()
