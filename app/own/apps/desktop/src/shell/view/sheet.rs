//! The list of sessions as a sheet over the page (`opencode_ui::list_sheet`): what stands above the sessions and below them.
//! The machine that slides it (`layout_state::SidebarPeekState`) also slides it out for a pointer resting at the window's edge.
use opencode_i18n::t;
use opencode_ui::focus::FocusExt as _;
use opencode_ui::list_sheet as sheet;
use rune::{El, Icon, Tx, col, el, icon, row, text};
use rune_theme_opencode::icons as ic;

use super::UI;
use crate::layout_state::SidebarPeekState;
use crate::palette::Pal;
use crate::{App, Route};

/// Takes the press beside a sheet that a press opened.
pub(super) fn beside(s: &App) -> Option<El> {
    (s.peek_state() == SidebarPeekState::Held).then(|| {
        el().key("sheet-beside")
            .pin(Some(0.0), Some(0.0), Some(0.0), Some(0.0))
            .a11y_hidden()
            .paint_order(2)
            .on_press(|s: &mut App, tx: &mut Tx| s.queue_peek(crate::layout_state::PeekEvent::Escape, tx))
    })
}

/// The strip's line, which the footprint stands on, and the field that leads to the search.
pub(super) fn head(p: &Pal) -> El {
    col()
        .key("sheet-head")
        .w_full()
        .child(el().key("sheet-strip").w_full().h(sheet::STRIP_H).window_drag_thresholded())
        .child(
            sheet::field_button(p, t!("rune.list.find"), crate::keymap::Bind::Palette.keycaps())
                .key("sheet-find")
                .on_press(|s: &mut App, tx: &mut Tx| find(s, tx)),
        )
        .child(el().h(sheet::FIELD_GAP))
}

fn find(s: &mut App, tx: &mut Tx) {
    s.open_file_search(tx);
}

/// A letter typed while the list is out starts a search with it.
pub(crate) fn typed(s: &mut App, ev: &rune::KeyEvent, tx: &mut Tx) -> bool {
    if s.peek_state() != SidebarPeekState::Held {
        return false;
    }
    find(s, tx);
    let sw = s.kernel.slots.get_mut(&crate::switcher::SWITCHER);
    sw.search.key(ev, None);
    sw.query_changed();
    true
}

/// The places that aren't sessions.
pub(super) fn foot(s: &App, p: &Pal) -> El {
    let route = rune::Tracked::untracked(&s.route);
    let shown = !s.settings_open();
    let home = *route == Route::Home && *rune::Tracked::untracked(&s.gestures.home_open) && shown;
    let automations = *route == Route::Automations && shown;
    let settings = place(p, "sheet-settings", &ic::SETTINGS_GEAR, t!("sidebar.settings"), !shown);
    row()
        .key("sheet-foot")
        .w_full()
        .pt(8.0)
        .gap(2.0)
        .child(place(p, "sheet-home", &ic::FOLDER, t!("home.projects"), home).on_press(|s: &mut App, tx: &mut Tx| {
            s.toggle_home(tx);
        }))
        .child(place(p, "sheet-automations", &crate::automations::CLOCK, t!("automations.title"), automations).on_press(|s: &mut App, tx: &mut Tx| crate::automations::toggle(s, tx)))
        .child(settings.on_press(|s: &mut App, tx: &mut Tx| s.toggle_settings(tx)))
}

fn place(p: &Pal, key: &'static str, glyph: &'static Icon, label: &'static str, here: bool) -> El {
    let ink = if here { p.text } else { p.muted };
    let place = row()
        .key(key)
        .role("button")
        .label_static(label)
        .h(34.0)
        .px(9.0)
        .gap(7.0)
        .center_y()
        .shrink()
        .min_w(0.0)
        .radius(10.0)
        .hover_group_focus()
        .hover(p.hover)
        .press(p.pressed)
        .focus_inset(p)
        .child(icon(glyph, 16.0).color(ink).group_color(p.text))
        .child(text(label).font(UI).color(ink).group_color(p.text).truncate().min_w(0.0));
    if here { place.fill(p.pressed) } else { place }
}
