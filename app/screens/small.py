"""A window under 768 points: the same strip and the same sheet. What stands beside the conversation in a wide window is chosen in
the strip and takes its place. There is no drawer of tabs and no second bar."""
from lib import cut, edit

VIEW = "apps/desktop/src/shell/view"


def run():
    edit(
        f"{VIEW}/mod.rs",
        ("    let layout = if narrow { crate::layout_state::TabLayout::Horizontal } else { s.tab_layout() };", "    let layout = s.tab_layout();"),
        ("s.settings.mobile_titlebar == crate::settings::TitlebarPosition::Bottom, safe[0] > 0.0", "false, safe[0] > 0.0"),
        ("let inset = if s.narrow() { 1.0 } else { 0.0 };", "let inset = 0.0;"),
        ("{ 0.0 } else if s.narrow() { 10.0 } else { 0.0 };", "{ 0.0 } else { 0.0 };"),
        ("    let bot_r = if !s.narrow() || sb.narrow_bleed_x || ", "    let bot_r = if true || sb.narrow_bleed_x || "),
        ("    root = root.children((!s.narrow()).then(|| strip::corner(s, p)).flatten());", "    root = root.children(strip::corner(s, p));"),
    )
    for file, host in (("features/narrow/src/lib.rs", "    host.layout_has_sidebar() && !narrow(host)"), ("apps/desktop/src/shell/narrow.rs", "    s.tab_layout().has_sidebar() && !narrow(s)")):
        edit(file, (host, host.split(" && ")[0]))
    edit("apps/desktop/src/shell/tabs/actions.rs", ("        if self.narrow() { return NavSurface::Narrow; }\n", ""))
    edit(f"{VIEW}/sidebar.rs", ("    let base = SIDEBAR_W;\n", "    let base = opencode_ui::list_sheet::width(s.layout.narrow.width()) - GAP_ROOM;\n"))
    # The page's own strip in place of the switcher and the bar under it.
    cut(
        f"{VIEW}/session.rs",
        "    // A narrow window hides the header under its view switcher",
        "    session_body(s, p, id, \"session\", true)",
        """    if s.narrow() {
        if crate::narrow::narrow_view(s) == crate::narrow::CONVERSATION {
            return session_body(s, p, id, "conversation", true);
        }
        super::clear_rendered_dock(s);
        let page = crate::narrow::session::page(s, p, id, el);
        return col().key("session-instead").grow(1.0).w_full().min_h(0.0).child(super::strip::over_instead(s, p, id)).child(page);
    }
""",
    )
    cut("features/narrow/src/session.rs", "    let (above, below) = if chrome.bottom\n", "    let has_tabs = above.is_some()", "    let (above, below): (Option<El>, Option<El>) = (None, None);\n    let _ = chrome;\n")
    edit(
        f"{VIEW}/header.rs",
        ("        .children(if scope.is_empty() && !s.narrow() { super::strip::dots(s, p) } else { None })", "        .children(if scope.is_empty() { super::strip::dots(s, p) } else { None })"),
        ("        Some(info) => plugins::header_actions(", "        // The strip has the room for one button, and all of them are behind it.\n        Some(_) if s.narrow() => Vec::new(),\n        Some(info) => plugins::header_actions("),
        ("    let reserve_side = !toggle_in_strip && s.fixture_run.stage.is_none();", "    let reserve_side = !toggle_in_strip && !s.narrow() && s.fixture_run.stage.is_none();"),
        ("        .children(slots)\n", "        .children(slots)\n        .children(info.filter(|_| scope.is_empty()).and_then(|i| super::strip::instead(s, p, &i.id)))\n"),
    )
    # The menu of projects over it already says which one it is.
    edit(f"{VIEW}/home.rs", ('.child(text(title).key("home-title")', '.children((tier != Tier::Narrow).then(|| text(title).key("home-title")'), ('.pl(tier.pick(6.0, 12.0)).mb(18.0));\n', '.pl(tier.pick(6.0, 12.0)).mb(18.0)));\n'))
    edit(f"{VIEW}/home.rs", ('row().key("home-projects-bar").w_full().px(12.0).pt(12.0)', 'row().key("home-projects-bar").w_full().px(12.0).pt(super::strip::H)'))
    edit("features/settings/src/shell.rs", ("        let bar = ops.narrow_bar(p, inset, &frame);\n", "        let bar = ops.narrow_bar(p, inset, &frame);\n        // Under the strip, which the window of its own doesn't have.\n        let bar = if s.is_settings_window() { bar } else { bar.mt(opencode_ui::list_sheet::STRIP_H) };\n"))
    edit(f"{VIEW}/safe_area.rs", ("            (8.0 - self.bar_inset_b).max(0.0)\n", "            0.0\n"))
    edit(f"{VIEW}/sidebar/section_head.rs", ("    if active { p.text } else { p.muted }\n", "    let _ = active;\n    p.text\n"))
