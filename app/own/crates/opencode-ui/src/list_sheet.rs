//! The sheet at the window's left: the list of sessions, and the search that takes its place. Both are drawn here, so that
//! one turns into the other without anything moving.
use std::cell::Cell;

use rune::{El, Shadow, Spring, TextStyle, Transition, col, el, icon, row, text};
use rune_theme_opencode::icons as ic;
use rune_theme_opencode::mark;

use crate::focus::FocusExt as _;
use crate::keycap::{Size, Tone, chord};
use crate::palette::Pal;

/// As wide as the window's strip is high, times seven or so: a title of six words and what stands beside it.
pub const W: f32 = 360.0;
/// The strip across the window's top.
pub const STRIP_H: f32 = 52.0;
/// The footprint in it, and what takes a press round it.
pub const FOOTPRINT: f32 = 22.0;
pub const FOOTPRINT_BOX: f32 = 32.0;
/// The field under the strip's line, and the room after it.
pub const FIELD_H: f32 = 40.0;
pub const FIELD_GAP: f32 = 10.0;
/// What the sheet keeps clear at its sides.
pub const PAD: f32 = 12.0;
const ROUND: f32 = 18.0;
pub const FIELD: TextStyle = TextStyle::new(14.0, 440.0).lh(20.0);

thread_local! {
    /// Where the footprint stands in this window: after its own controls, which differ by system and in full screen.
    static AT: Cell<f32> = const { Cell::new(14.0) };
}

/// Notes for the frame being drawn how much of the strip's start the window's own controls take.
pub fn set_controls_end(end: f32) {
    AT.set(if end > 0.0 { end + 10.0 } else { 14.0 });
}

/// The footprint's box, from the window's corner.
pub fn footprint_at() -> (f32, f32) {
    (AT.get(), (STRIP_H - FOOTPRINT_BOX) / 2.0)
}

pub fn width(window: f32) -> f32 {
    if window > 0.0 { W.min(window - 44.0) } else { W }
}

/// Lifts `sheet` off the page beside it. Nothing behind it is dimmed: it's a drawer, not a question.
pub fn lift(p: &Pal, sheet: El) -> El {
    let shadow = |x: f32, blur: f32, k: f32| Shadow { x, blur, color: p.shadow.alpha((p.shadow.a * k).min(1.0)), ..Shadow::default() };
    let sheet = sheet.fill(p.layer1).box_shadow(shadow(14.0, 40.0, 1.6)).box_shadow(shadow(1.0, 4.0, 1.4));
    // Round where it ends, square where it leaves the window.
    match opencode_i18n::direction() {
        opencode_i18n::Direction::Rtl => sheet.corners([ROUND, 0.0, 0.0, ROUND]),
        opencode_i18n::Direction::Ltr => sheet.corners([0.0, ROUND, ROUND, 0.0]),
    }
}

/// The field's place, the same whether it takes words or only leads to the one that does.
pub fn field(p: &Pal) -> El {
    row().w_full().h(FIELD_H).pl(12.0).pr(8.0).gap(10.0).center_y().radius(12.0).fill(p.layer2)
}

/// The list's field: a press on it, or the first letter typed, puts the search in the sheet's place.
pub fn field_button(p: &Pal, says: &'static str, keys: Vec<String>) -> El {
    let row = field(p).role("button").label_static(says).hover(p.layer3).focus_inset(p)
        .child(icon(&ic::MAGNIFYING_GLASS, 16.0).color(p.icon_muted))
        .child(text(says).font(FIELD).color(p.faint).grow(1.0).min_w(0.0).truncate());
    if keys.is_empty() { row } else { row.child(chord(p, &keys, Size::Md, Tone::Selected)) }
}

/// The search as the sheet: the strip's line with the footprint in its place, the field, and what was found below it.
pub fn search(p: &Pal, key: &'static str, says: &'static str, size: [f32; 2], leading: El, input: El, trailing: Option<El>) -> El {
    let (x, y) = footprint_at();
    let foot = row().size(FOOTPRINT_BOX, FOOTPRINT_BOX).absolute(x, y).center().child(mark::footprint(FOOTPRINT, p.accent));
    lift(p, col().key(key).role("dialog").label_static(says).w(size[0]).h(size[1]).clip_soft(0.0))
        .transition(Transition::none())
        .motion(Spring::NONE)
        .child(foot)
        .child(el().key("switcher-strip").w_full().h(STRIP_H))
        .child(
            col().key("switcher-search").w_full().px(PAD).pb(FIELD_GAP)
                .child(field(p).key("switcher-field").child(leading).child(input.grow(1.0).min_w(0.0)).children(trailing)),
        )
}

/// What [`search`] has above its results.
pub const SEARCH_HEAD: f32 = STRIP_H + FIELD_H + FIELD_GAP;

/// `sheet` where it belongs, over a layer that only takes the press beside it.
pub fn layer(scrim: &'static str, sheet: El) -> [El; 2] {
    let sheet = sheet.pin(Some(0.0), Some(0.0), None, Some(0.0));
    [el().key(scrim).absolute(0.0, 0.0).w_full().h_full().transition(Transition::none()), sheet]
}
