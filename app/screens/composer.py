"""The field one says things in: one shape, one button in the text's colour, and under the words one quiet row that says no
more than it has to."""
from lib import cut, edit

CV = "crates/session-view/src/composer"
VIEW = "apps/desktop/src/shell/view/composer"


def shape():
    edit(
        "crates/opencode-ui/src/style.rs",
        ("    if p.dark { p.layer1 } else { p.bg_base }\n", "    p.layer1\n"),
    )
    edit(
        f"{CV}/mod.rs",
        ("pub const PROMPT: TextStyle = TextStyle::new(13.0, 440.0).lh(20.0);", """pub const PROMPT: TextStyle = TextStyle::new(13.0, 440.0).lh(20.0);
/// What is being written.
pub const SAY: TextStyle = TextStyle::new(15.5, 440.0).lh(23.0);
/// The button that sends it, and the row it stands in.
pub const SEND: f32 = 36.0;
pub const ROW: f32 = 52.0;"""),
    )
    edit(
        f"{CV}/view/build.rs",
        ("    let prompt_font = if shell { SHELL_PROMPT } else { crate::style::bubble_font(p.dark) };", "    let prompt_font = if shell { SHELL_PROMPT } else { crate::composer::SAY };"),
        ("        SHELL_PROMPT\n    } else {\n        crate::style::bubble_font(p.dark)\n    };", "        SHELL_PROMPT\n    } else {\n        crate::composer::SAY\n    };"),
    )
    edit(
        f"{CV}/view.rs",
        ("    prompt_font.line_px() + 16.0 + 8.0\n", "    prompt_font.line_px() + 17.0 + 6.0\n"),
        ("            spec.min_editor_h + 44.0\n", "            spec.min_editor_h + super::ROW\n"),
        ("        .pl(16.0)\n        .pr(12.0 - SCROLLBAR)\n        .pt(16.0)\n        .pb(8.0)\n", "        .pl(18.0)\n        .pr(14.0 - SCROLLBAR)\n        .pt(17.0)\n        .pb(6.0)\n"),
        ('el().key("submit-slot").size(28.0, 28.0)', 'el().key("submit-slot").size(super::SEND, super::SEND)'),
        ('                .key("submit-host")\n                .transition(Transition::none())\n                .size(28.0, 28.0)', '                .key("submit-host")\n                .transition(Transition::none())\n                .size(super::SEND, super::SEND)'),
        ('            .key("toolbar-trailing")\n            .h(28.0)', '            .key("toolbar-trailing")\n            .h(super::SEND)'),
        ("        .h(44.0)\n        .px(8.0)\n", "        .h(super::ROW)\n        .pl(12.0)\n        .pr(8.0)\n"),
        ('icon(&ic::STOP, 16.0).key("stop-glyph")', 'icon(&ic::STOP, 18.0).key("stop-glyph")'),
        ('icon(&ic::ARROW_UNDO_DOWN, 16.0).key("send-glyph")', 'icon(&ic::ARROW_UNDO_DOWN, 18.0).key("send-glyph")'),
        ('icon(&ic::ARROW_UP, 16.0).key("send-glyph")', 'icon(&ic::ARROW_UP, 18.0).key("send-glyph")'),
    )
    widgets = "crates/opencode-ui/src/widgets.rs"
    edit(widgets, ('el().key("submit").role("button").size(28.0, 28.0).radius(9.0).center()', 'el().key("submit").role("button").size(36.0, 36.0).radius(11.0).center()'))
    # Flat, in the text's colour: it's the one thing here that is pressed.
    cut(widgets, "    let shadow = |y: f32, blur: f32, spread: f32, color: Color, inset: bool| Shadow", "        .motion(Spring::NONE)\n        .motion_intent(MotionIntent::CUT);", "    let (white, black) = (Color::WHITE, Color::BLACK);\n    let b = base.fill(dim(p.q.submit))\n")
    edit(widgets, ("use rune::{Color, El, Icon, MotionIntent, Shadow, Spring,", "use rune::{Color, El, Icon, MotionIntent, Spring,"))


def row():
    # Who sells the model is told where it's picked.
    cut("crates/opencode-pickers/src/presets/view.rs", "    // The Go nameplate already identifies the provider.\n", "\n}\n", "    let _ = (pk, sel, full);\n    None")
    edit(
        f"{VIEW}/toolbar.rs",
        ("Agent::Name => Some(picker_trigger(s, p, Kind::Agent, name, p.muted, fold.chevrons)),", "Agent::Name => Some(picker_trigger(s, p, Kind::Agent, name, p.muted, false)),"),
        ("opencode_pickers::presets::view::trigger(s, p, fold.chevrons)", "opencode_pickers::presets::view::trigger(s, p, false)"),
        ("                m.badge.as_ref().map(|(l, d)| (l.as_str(), *d)),\n                fold.chevrons,\n", "                m.badge.as_ref().map(|(l, d)| (l.as_str(), *d)),\n                false,\n"),
        ("opencode_pickers::view::effort_trigger(s, p, &model.variant, fold.chevrons)", "opencode_pickers::view::effort_trigger(s, p, &model.variant, false)"),
        ("opencode_pickers::view::speed_trigger(s, p, fold.chevrons)", "opencode_pickers::view::speed_trigger(s, p, false)"),
        ("(30.0 + 0.0 + 28.0_f32, 3usize)", "(30.0 + 0.0 + session_view::composer::SEND, 3usize)"),
    )
    edit(
        "apps/desktop/src/shell/view/composer.rs",
        ('            t!("ui.promptInput.placeholder.followUp", slash = "/", at = "@")\n', '            t!("rune.say.more").to_owned()\n'),
        ('            t!("ui.promptInput.placeholder.normal", slash = "/", at = "@")\n', '            t!("rune.say.what").to_owned()\n'),
    )


def run():
    shape()
    row()
