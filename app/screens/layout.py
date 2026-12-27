"""One layout: a strip across the top, and the list of sessions as a sheet that the footprint opens. The app's own list layout
with its list shut is what we build on; tabs and a list that stays open are gone. What is drawn is in view/{strip,sheet}.rs and
opencode-ui's list_sheet.rs."""
from lib import cut, edit

VIEW = "apps/desktop/src/shell/view"
SETTINGS = "features/settings/src"


def one_layout():
    edit(
        f"{SETTINGS}/new_navigation.rs",
        ("""        Sessions => "sessions", "rune.navigation.mode.sidebar",
    } default Tabs""", """        Sessions => "sessions", "rune.navigation.mode.sidebar",
    } default Sessions"""),
        # Whatever a profile was saved with. The first time it's opened here, its list is the one we begin with.
        ("            mode: if side_tabs { NavMode::Sessions } else { NavMode::parse(v[\"mode\"].as_str()) },", "            mode: NavMode::Sessions,"),
        ("            sidebar_sort: if side_tabs { SidebarSort::Manual } else { SidebarSort::parse(v[\"sidebarSort\"].as_str()) },", """            sidebar_sort: match () {
                _ if side_tabs => SidebarSort::Manual,
                _ if first => SidebarSort::Recent,
                _ => SidebarSort::parse(v["sidebarSort"].as_str()),
            },"""),
        ("            group_by: GroupBy::parse(v[\"groupBy\"].as_str()),", "            group_by: if first { d.group_by } else { GroupBy::parse(v[\"groupBy\"].as_str()) },"),
        ("            show_project: v[\"showProject\"].as_bool().unwrap_or(d.show_project),", "            show_project: if first { d.show_project } else { v[\"showProject\"].as_bool().unwrap_or(d.show_project) },"),
        ("        // Side tabs were Tabs at the side;", "        let first = v[\"sheet\"].as_bool() != Some(true);\n        // Side tabs were Tabs at the side;"),
        ("            \"mode\": self.mode.name(),\n", "            \"sheet\": true,\n            \"mode\": self.mode.name(),\n"),
        ("            mode: NavMode::Tabs,\n", "            mode: NavMode::Sessions,\n"),
        ("            group_by: GroupBy::None,\n", "            group_by: GroupBy::Date,\n"),
        ("            show_project: false,\n", "            show_project: true,\n"),
        # By day is offered again, and is how it begins.
        ("        vec![Self::None, Self::Status, Self::Project]", "        vec![Self::Date, Self::Project, Self::Status, Self::None]"),
        ("            Self::Status | Self::Project => self,\n            Self::None | Self::Server | Self::Date => Self::None,", "            Self::Status | Self::Project | Self::Date => self,\n            Self::None | Self::Server => Self::None,"),
        ("/// Desktop defaults to Tabs, matching `TabLayout::Horizontal`; the Sidebar defaults to Recent.\n", ""),
    )
    # There is nothing left to choose in the settings.
    cut(
        f"{SETTINGS}/pages/sidebar_nav.rs",
        "fn pick_mode(",
        "pub(crate) const PREFERENCES",
    )
    cut(f"{SETTINGS}/pages/sidebar_nav.rs", "/// Navigation rows at the top", "\n}\n", """/// Settings › Preferences begins with what plugins and the pages below put there: how one gets about isn't a setting.
pub(crate) fn rows<H: SettingsHost + PopupHost + 'static>(_: &H, _: &Pal) -> Vec<(&'static str, El)> {
    Vec::new()""")
    edit(
        f"{SETTINGS}/pages/sidebar_nav.rs",
        ("use opencode_i18n::t;\n", ""),
        ("use rune::{El, Tx};\n", "use rune::El;\n"),
        ("use crate::mode_card::{Sketch, card, group};\nuse crate::new_navigation::{NavMode, SidebarSort};\n", ""),
        ("use crate::{change_settings, setting_at};\n", ""),
    )
    # The list never stands beside the page.
    edit("apps/desktop/src/app.rs", ('            sidebar_open: (!flag("--sidebar-closed")).into(),', "            sidebar_open: false.into(),"))
    edit("apps/desktop/src/workspace/lifecycle/restore.rs", ("    fn set_sidebar_open(&mut self, open: bool) { *self.sidebar_open = open; }", "    fn set_sidebar_open(&mut self, _open: bool) {}"))


def strip():
    edit("crates/opencode-ui/src/lib.rs", ("pub mod keymap;", "pub mod keymap;\npub mod list_sheet;"))
    edit("crates/opencode-ui/src/style.rs", ("pub const HEADER_H: f32 = 48.0;", "pub const HEADER_H: f32 = crate::list_sheet::STRIP_H;"))
    edit(f"{VIEW}/mod.rs", ("mod session;\n", "mod session;\npub(crate) mod sheet;\npub(crate) mod strip;\n"))
    edit(
        f"{VIEW}/chrome.rs",
        ('{ 44.0 } else { 48.0 };', '{ 44.0 } else { super::strip::H };'),
        ("const TOP_INSET: f32 = 8.0;", "const TOP_INSET: f32 = 0.0;"),
        # Their middle on the strip's middle.
        ("TabLayout::Vertical => Titlebar::new(TITLEBAR_H).traffic_lights((27.0 * zoom - 7.0).round(), (32.0 * zoom - 7.0).round()),", "TabLayout::Vertical => Titlebar::new((TITLEBAR_H * zoom).round()).traffic_lights(20.0, (26.0 * zoom - 7.0).round()),"),
        # The footprint's room: from the page's padding to its own end.
        ("        if self.lights_end > 0.0 { self.lights_end + 10.0 - 18.0 + 32.0 } else { 32.0 }", "        opencode_ui::list_sheet::footprint_at().0 - 10.0 + opencode_ui::list_sheet::FOOTPRINT_BOX + 8.0"),
        ("        let x = if open { w - super::INSET_END - 28.0 } else { 18.0 + self.collapsed_slot() - 4.0 - 28.0 };\n        (x, 18.0)", "        let _ = (open, w);\n        opencode_ui::list_sheet::footprint_at()"),
        ("    CHROME.with(|c| c.set(chrome));\n    // Keep modal", "    CHROME.with(|c| c.set(chrome));\n    opencode_ui::list_sheet::set_controls_end(insets.leading);\n    // Keep modal"),
    )
    # The page reaches the window's edges: there's no frame for it to stand in.
    edit(
        f"{VIEW}/mod.rs",
        ("let inset = if s.narrow() { 1.0 } else { 8.0 };", "let inset = if s.narrow() { 1.0 } else { 0.0 };"),
        ("else { frame.radius(14.0) };", "else { frame };"),
        ("session::pose::timeline_owns_pose(s).is_some() { 0.0 } else { 10.0 };", "session::pose::timeline_owns_pose(s).is_some() { 0.0 } else if s.narrow() { 10.0 } else { 0.0 };"),
        ("    let drop_bot_r = if sb.narrow_bleed_x { 0.0 } else { 10.0 };", "    let drop_bot_r = 0.0;"),
        ("    let bot_r = if sb.narrow_bleed_x || ", "    let bot_r = if !s.narrow() || sb.narrow_bleed_x || "),
        (".clip_corners([14.0, 14.0, drop_bot_r, drop_bot_r]);", ".clip_corners([0.0, 0.0, drop_bot_r, drop_bot_r]);"),
        ("        .children(sidebar::peek(s))\n", "        .children(sidebar::peek(s))\n        .children(sheet::beside(s))\n"),
        ("    if side_tabs && chrome().sidebar_header() {\n", "    root = root.children((!s.narrow()).then(|| strip::corner(s, p)).flatten());\n    if side_tabs && chrome().sidebar_header() {\n"),
    )
    cut(
        f"{VIEW}/sidebar/peek_chrome.rs",
        "    let ring = 7.0 + 3.0;\n",
        "\n}\n\n/// One toggle",
        "    let _ = handoff;\n    super::super::strip::footprint(p, unread)",
    )
    edit(f"{VIEW}/header.rs", ("        .h(48.0)\n", "        .h(super::strip::H)\n"), (
        "        .no_window_drag()\n        .children(status_el)\n",
        "        .no_window_drag()\n        .children(if scope.is_empty() && !s.narrow() { super::strip::dots(s, p) } else { None })\n        .children(status_el)\n",
    ))
    edit(f"{VIEW}/draft.rs", ('row().key("header").h(48.0)', 'row().key("header").h(super::strip::H)'))
    edit("features/panels/src/view/strip.rs", ("        48.0\n", "        opencode_ui::list_sheet::STRIP_H\n"))


def sheet():
    # Opened by a press it stays until it's closed; resting at the edge it follows the pointer, as it did.
    edit(
        "apps/desktop/src/shell/nav/layout_state.rs",
        ("    Peeking,\n    Grace {", "    Peeking,\n    /// Opened by the footprint or its key: it stays whatever the pointer does.\n    Held,\n    Grace {"),
        ("    Interrupt,\n    Escape,", "    Interrupt,\n    /// The footprint was pressed.\n    Press,\n    Escape,"),
        ("matches!(self, Self::Peeking | Self::Grace { .. } | Self::Leaving { .. } | Self::HandingOff { .. })", "matches!(self, Self::Peeking | Self::Held | Self::Grace { .. } | Self::Leaving { .. } | Self::HandingOff { .. })"),
        ("        matches!(self, Self::Peeking | Self::Grace { .. })\n", "        matches!(self, Self::Peeking | Self::Held | Self::Grace { .. })\n"),
        ("Self::Idle | Self::Suppressed | Self::Peeking => None,", "Self::Idle | Self::Suppressed | Self::Peeking | Self::Held => None,"),
        ("            (_, E::Disabled) => Self::Idle,\n", "            (_, E::Disabled) => Self::Idle,\n            (Self::Held, E::Press | E::Escape) => leaving(true),\n            (_, E::Press) => Self::Held,\n"),
        ("    let input = s.kernel.slots.untracked(&PEEK_INPUT);\n    input.dwell.set(dwell);", """    let input = s.kernel.slots.untracked(&PEEK_INPUT);
    // Somewhere was gone to from the list: it's done its part.
    let place = (rune::Tracked::version(&s.route), s.settings_open());
    if input.place.replace(place) != place && *s.kernel.slots.untracked(&PEEK) == SidebarPeekState::Held {
        input.queued.borrow_mut().push(PeekEvent::Escape);
    }
    input.dwell.set(dwell);"""),
        ("    last_edge: Cell<bool>,\n", "    last_edge: Cell<bool>,\n    place: Cell<(u64, bool)>,\n"),
    )
    cut(
        "apps/desktop/src/shell/tabs/actions.rs",
        "        crate::view::sidebar::toggle_dock(self, tx);\n",
        "        true\n    }\n",
        "        self.queue_peek(crate::layout_state::PeekEvent::Press, tx);\n",
    )
    side = f"{VIEW}/sidebar.rs"
    edit(
        side,
        ("pub const SIDEBAR_W: f32 = 240.0;", "pub const SIDEBAR_W: f32 = opencode_ui::list_sheet::W - GAP_ROOM;"),
        ("pub(crate) const INSET_START: f32 = 11.0;\npub(crate) const INSET_END: f32 = 3.0;", "pub(crate) const INSET_START: f32 = opencode_ui::list_sheet::PAD;\npub(crate) const INSET_END: f32 = opencode_ui::list_sheet::PAD - GAP_ROOM;"),
        ("    let base = *rune::Tracked::untracked(&s.sidebar_w);\n", "    let base = SIDEBAR_W;\n"),
        ("        .pin(Some(0.0), Some(0.0), Some(0.0), Some(0.0))\n        .fill(p.bg_deep)\n        .opacity(dim_opacity)", "        .pin(Some(0.0), Some(0.0), Some(0.0), Some(0.0))\n        .fill(p.layer1)\n        .opacity(dim_opacity)"),
        ("        .fill(p.bg_deep)\n        .frame_motion(slide)", "        .fill(p.layer1)\n        .frame_motion(slide)"),
        ("        .children(has_native_header.then(|| native_header(s, p, chrome.lights_end, header_slots_iter.take().unwrap_or_default())))\n", "        .children(has_native_header.then(|| sheet::head(p)))\n        .children(has_native_header.then(|| header_slots_iter.take().unwrap_or_default()).into_iter().flatten())\n"),
        ("        .children(crate::plugin_host::sidebar_items(s, p))\n}\n\n/// Native", "        .children(crate::plugin_host::sidebar_items(s, p))\n        .child(sheet::foot(s, p))\n}\n\n/// Native"),
    )
    # Over the page, and under whatever asks something: a dialog that the list opens dims it with everything else.
    edit(side, ("        aside.child(inner.raise())\n", "        aside.paint_order(3).child(inner)\n"))
    edit(f"{VIEW}/sidebar/peek_chrome.rs", ("        toggle = toggle.raise();\n", "        toggle = toggle.paint_order(4);\n"))
    cut(side, "/// Native sidebar header row", "fn actions(p: &Pal,")
    cut(side, "    if lift > 0.0 {\n", "    // Out of sight it's out of reach", "    if lift > 0.0 {\n        inner = opencode_ui::list_sheet::lift(p, inner);\n    }\n")
    # Above the sessions only what starts one: the field has the search, and the foot has the places.
    cut(side, "fn actions(p: &Pal,", "/// The sidebar's list:", """fn actions(p: &Pal, _home: bool, _automations: bool, _search: &'static str) -> Vec<El> {
    vec![
        action_row(p, "new", &ic::EDIT, t!("command.session.new"), crate::keymap::Bind::TabNew.keycaps(), false)
            .preserve_focus_on_press(true)
            .on_press(|s: &mut App, tx: &mut Tx| s.new_session(tx))
            .on_secondary_press(|s: &mut App, press, tx| crate::recently_closed::open(s, press, tx)),
    ]
}

""")
    cut(
        "apps/desktop/src/shell/navigation/list.rs",
        "        let home = action_btn(",
        "    });\n\n    let shelf_idx",
        """        col()
            .w_full()
            .child(new_btn.on_press(|s: &mut App, tx: &mut Tx| s.new_session(tx)).on_secondary_press(|s: &mut App, press, tx| crate::recently_closed::open(s, press, tx)))
""",
    )
    edit("apps/desktop/src/shell/commands/type_to_compose.rs", ("    // While an OS screen reader reads a document", "    if crate::view::sheet::typed(s, ev, tx) {\n        return true;\n    }\n    // While an OS screen reader reads a document"))
    edit("apps/desktop/src/shell/commands/mod.rs", ('opencode_i18n::key!("command.sidebar.toggle"), order::SIDEBAR', 'opencode_i18n::key!("rune.list.toggle"), order::SIDEBAR'))


def search():
    """The search in the sheet's place, at the same width, with its field where the list's is."""
    view = "features/switcher/src/view.rs"
    edit(
        view,
        ("""    let size = DialogSize::Large;
    let w = size.width(win[0]);
    dlg::compact_modal_layer("switcher-scrim", p, size, win, dialog(s, p, w, size.height(win[1])))""", """    let w = sheet::width(win[0]);
    sheet::layer("switcher-scrim", dialog(s, p, w, win[1]))"""),
        ("use opencode_ui::widgets::DialogSize;\n", "use opencode_ui::list_sheet as sheet;\n"),
        (".w_full().fill(p.bg_base).sticky_top(0.0)", ".w_full().fill(p.layer1).sticky_top(0.0)"),
    )
    cut(view, "fn header_height(host: &dyn SwitcherHost) -> f32 {\n", "/// `command-palette-meta`", """fn header_height(host: &dyn SwitcherHost) -> f32 {
    sheet::SEARCH_HEAD + if host.unified_search() && tabs::visible(host) { tabs::height(host) } else { 0.0 }
}

""")
    cut(view, "    let search_metrics = if unified {", "    let mut results = col()", """    let leading = if unified && can_back { ops.back_button(p) } else { rune::icon(&ic::MAGNIFYING_GLASS, 16.0).color(p.icon_muted) };
    let trailing = (!host.switcher().search.text.is_empty()).then(|| ops.clear_button(p));

""")
    cut(view, "    if unified {\n        let show_tabs = tabs::visible(host);", "/// Isolated [`rune::RetainedRegion`]", """    let tabs = (unified && tabs::visible(host)).then(|| ops.type_tabs(p));
    let card = sheet::search(p, "switcher", placeholder, [w, max_h], leading, input, trailing);
    ops.wire_modal(card.children(tabs).child(scroll.shrink().min_h(0.0)))
}

""")


def run():
    one_layout()
    strip()
    sheet()
    search()
