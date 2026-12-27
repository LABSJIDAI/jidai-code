//! The page a session starts from: a greeting by the hour over the field, and under it what is open (`gui/start.js`).
use opencode_i18n::t;
use opencode_ui::focus::FocusExt as _;
use rune::{El, TextStyle, Tx, col, icon, row, text};
use rune_theme_opencode::icons as ic;

use crate::App;
use crate::palette::Pal;

/// The field and what stands round it.
pub(super) const W: f32 = 680.0;
const HELLO: TextStyle = TextStyle::new(40.0, 600.0).lh(46.0).tracking(-1.2);
const SMALLER: TextStyle = TextStyle::new(31.0, 600.0).lh(37.0).tracking(-0.8);
const ASKS: TextStyle = TextStyle::new(18.0, 440.0).lh(26.0).tracking(-0.1);

pub(super) fn greeting(hour: u32) -> &'static str {
    match hour {
        5..=11 => t!("rune.start.morning"),
        12..=17 => t!("rune.start.afternoon"),
        18..=22 => t!("rune.start.evening"),
        _ => t!("rune.start.night"),
    }
}

/// Nothing can be answered yet, so this comes before anything else the page could ask. It goes when a model is connected.
fn connect(p: &Pal) -> El {
    row()
        .key("start-connect")
        .role("button")
        .label_static(t!("rune.start.connect"))
        .shrink()
        .center_y()
        .gap(4.0)
        .h(30.0)
        .radius(8.0)
        .focus_inset(p)
        .hover_group()
        .on_press(|s: &mut App, tx: &mut Tx| s.open_connect(None, false, tx))
        .child(text(t!("rune.start.connect")).font(ASKS).color(p.accent).group_color(p.text))
        .child(icon(&ic::CHEVRON_DOWN, 16.0).color(p.accent).group_color(p.text).icon_rotation(-std::f32::consts::FRAC_PI_2).mirror_in_rtl())
}

/// `spoken`: our panel has something to say about the project under the greeting, and says it itself.
pub(super) fn head(s: &App, p: &Pal, width: f32, spoken: bool) -> El {
    let hour = rune::LocalTime::at(s.now_minute_ms()).hour;
    let font = if width > 0.0 && width < 560.0 { SMALLER } else { HELLO };
    let dir = Some(s.draft_dir()).filter(|d| !d.is_empty());
    let silent = super::home::tip::any_connection(s, dir) == Some(false);
    col()
        .key("start-head")
        .w_full()
        .gap(6.0)
        .child(text(greeting(hour)).key("start-hello").font(font).color(p.text))
        .children(silent.then(|| connect(p)))
        .children((!spoken && !silent).then(|| text(t!("rune.start.what")).key("start-asks").font(ASKS).color(p.muted)))
}
