"""The page a session starts from: a greeting, the field, and what is open in the project. What is drawn is in view/start.rs and
gui/start.js. And what stands there instead when the engine didn't start."""
from lib import cut, edit

VIEW = "apps/desktop/src/shell/view"


def run():
    edit(f"{VIEW}/mod.rs", ("pub(crate) mod strip;\n", "mod start;\npub(crate) mod strip;\n"))
    draft = f"{VIEW}/draft.rs"
    edit(
        draft,
        # Higher than the middle, so that what is open has room under the field.
        ("let above_h = draft_h.map(|h| (0.25375 * h - 48.0).max(0.0));", "let above_h = draft_h.map(|h| (0.2 * h - super::strip::H).max(0.0));"),
        ("            crate::location_missing::panel(s, p).max_w(880.0)\n", "            crate::location_missing::panel(s, p).max_w(super::start::W)\n"),
        ("            composer_retained(s, p, &slot.draft_region, &slot.draft_submit_region).max_w(880.0)\n", "            composer_retained(s, p, &slot.draft_region, &slot.draft_submit_region).max_w(super::start::W)\n"),
        ("            composer(s, p).max_w(880.0)\n", "            composer(s, p).max_w(super::start::W)\n"),
        ('            .mt(32.0)\n            .gap(4.0)\n            .child(primary)', '            .mt(24.0)\n            .gap(6.0)\n            .child(primary)'),
        ("    let content = col()\n        .key(\"draft-content\")\n        .w_full()\n        .max_w(880.0)\n", "    let before = crate::plugin_host::composer_before_slots(s, p, true);\n    let content = col()\n        .key(\"draft-content\")\n        .w_full()\n        .max_w(super::start::W)\n"),
        ("        .child(row().key(\"wordmark\").w_full().justify_center().child(rune_theme_opencode::mark::word((width * 0.4).clamp(200.0, 340.0), p.text, p.accent)))\n", "        .child(super::start::head(s, p, width, !before.is_empty()))\n"),
        ("            let before = crate::plugin_host::composer_before_slots(s, p, true);\n            (!before.is_empty()).then(|| col().key(\"plugin-composer-before\").w_full().mt(16.0).mb(-20.0).gap(6.0).children(before))", "            (!before.is_empty()).then(|| col().key(\"plugin-composer-before\").w_full().mt(6.0).gap(6.0).children(before))"),
        # The greeting says it where it can be seen (view/start.rs).
        ("        .children(super::home::tip::new_session(s, p))\n", ""),
        ('col().key("plugin-draft-composer-after").w_full().mt(12.0).gap(8.0)', 'col().key("plugin-draft-composer-after").w_full().mt(26.0).gap(8.0)'),
    )
    tip = f"{VIEW}/home/tip.rs"
    edit(tip, ("fn any_connection(", "pub(crate) fn any_connection("))
    cut(tip, "/// The same hint at the new-session page's foot", "/// Nothing connected, and not dismissed")
    # The engine is inside the app, and nobody has to know a command for it.
    home = f"{VIEW}/home.rs"
    cut(home, "/// `--service` writes the server's address and password to `service.json`", "fn no_server_home(")
    cut(home, '    let copy_key = "no-server-copy";\n', '    let mut retry = row()\n        .key("no-server-retry")')
    edit(home, ('t!("rune.home.noServer.description").to_owned()', 't!("rune.start.noEngine").to_owned()'), ("        .children(local.then_some(cmd_row))\n", ""))
