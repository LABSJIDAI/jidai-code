"""The pages that aren't a conversation: all projects, the settings, the automations. A heading one can read from across the
room, and the same ground everywhere, so that nothing needs a flat strip behind it."""
import lib
from lib import cut, edit

VIEW = "apps/desktop/src/shell/view"
SET = "features/settings/src"


def projects():
    home = f"{VIEW}/home.rs"
    edit(
        home,
        ("    let mut header = col().key(\"home-sessions-header\").w_full().pt(tier.pick(24.0, 48.0)).pb(tier.pick(4.0, 12.0)).fill(p.bg_base).sticky_top(0.0);", """    let title = selected.map_or_else(|| t!("rune.home.all").to_owned(), |proj| proj.name.clone());
    let mut header = col().key("home-sessions-header").w_full().pt(tier.pick(16.0, 28.0)).pb(tier.pick(4.0, 12.0))
        .child(text(title).key("home-title").font(PAGE).color(p.text).w_full().truncate().pl(tier.pick(6.0, 12.0)).mb(18.0));"""),
        ("            .fill(p.bg_base).sticky_top(tier.header_top()).stuck_fade(16.0, 16.0).child(text(title).font(HOME).color(p.muted));", "            .child(text(title).font(DAY).color(p.muted));"),
        ("const HOME: rune::TextStyle = rune::TextStyle::new(13.0, 440.0).lh(24.0);", "const HOME: rune::TextStyle = rune::TextStyle::new(13.0, 440.0).lh(24.0);\n/// A group of sessions by day.\nconst DAY: rune::TextStyle = rune::TextStyle::new(15.0, 600.0).lh(24.0);\n/// The page's own name.\nconst PAGE: rune::TextStyle = rune::TextStyle::new(30.0, 600.0).lh(38.0).tracking(-0.8);"),
        # The button to start one stands on the title's line.
        ("header.child(new_session_button(p).pin(None, Some(tier.header_top()), Some(0.0), None).paint_order(-1));", "header.child(new_session_button(p).pin(None, Some(tier.pick(20.0, 32.0)), Some(0.0), None));"),
    )
    cut(home, "        if n == 0 {\n            // Only the first header carries", "        // `gap-px pt-2 md:pt-4`", "")
    edit(home, ("        let mut head = with_prefixed_key(\"h-\", title, |k| row().key(k))", "        let head = with_prefixed_key(\"h-\", title, |k| row().key(k))"))


def without_a_server():
    """What is wrong is said the way the start page says hello, and not in a box."""
    home = [lib.ROOT / f"{VIEW}/home.rs"]
    box = r"        \.max_w\(460\.0\)\n        \.padding\(20\.0\)\n        \.gap\(14\.0\)\n        \.radius\(14\.0\)\n        \.fill\(p\.layer2\)\n        \.box_shadow\(Pal::ring_out\(p\.ring\)\)\n"
    lib.sweep(home, box, "        .max_w(560.0)\n        .pt(96.0)\n        .gap(20.0)\n", 2, "the boxes without a server")
    lib.sweep(home, r"\.font\(H2\)\.color\(p\.text\)", ".font(PAGE).color(p.text)", 2, "their headings")
    edit(f"{VIEW}/server_unavailable.rs", ("const TITLE: rune::TextStyle = rune::TextStyle::new(16.0, 530.0).lh(28.8);", "const TITLE: rune::TextStyle = rune::TextStyle::new(28.0, 600.0).lh(36.0).tracking(-0.7);"))


def settings():
    pages = f"{SET}/pages/mod.rs"
    cut(pages, "    let fade = el()\n        .key(\"settings-tab-header-fade\")", "    col()\n        .key(key.to_owned())\n        .w_full()\n        .px(4.0)", "")
    edit(
        pages,
        ("                .fill(p.bg_base)\n                .sticky_top(0.0)\n                .child(header)\n                .child(fade),", "                .child(header),"),
    )
    edit(f"{SET}/search/view.rs", ("                    .fill(p.bg_base)\n                    .sticky_top(0.0)\n", ""))


def automations():
    edit("features/automations/src/view.rs", ("        .fill(p.bg_base.mix(p.bg_deep, 0.25))\n", ""))


def run():
    projects()
    without_a_server()
    settings()
    automations()
