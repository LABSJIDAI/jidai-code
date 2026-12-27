"""The question whether something may be done. The button that lies ready says yes to this one time. A yes for always stands beside it and says what
it would cover: the engine keeps a pattern, and `git add *` is more than the one command somebody has just read."""
import lib
from lib import edit

KIT = "crates/opencode-kit/src/model"


def run():
    edit(f"{KIT}/pending.rs",
        ("    /// `can_save` reflects a non-empty `save` list (`session-permission-dock.tsx:55`), and\n", "    /// `can_save` are the patterns a yes for always would keep, none where that can't be said, and\n"),
        ("        can_save: bool,\n", "        can_save: Vec<String>,\n"),
    )
    edit(f"{KIT}/pending/wire.rs",
        ("    let mut can_save = false;\n", "    let mut can_save = Vec::new();\n"),
        ("map.next_value::<NonEmptySeq>()?.0", "map.next_value::<StrictSeq<StrictStringItem>>()?.0"),
    )
    edit(f"{KIT}/pending/wire.rs", ("struct NonEmptySeq(bool);\n", "#[allow(dead_code)]\nstruct NonEmptySeq(bool);\n"))
    edit("apps/desktop/src/shell/view/composer/dock.rs", ("                    *can_save,\n", "                    can_save.as_slice(),\n"))
    lib.sweep([lib.ROOT / "apps/desktop/src/stories/composer/auto_accept.rs", lib.ROOT / "apps/desktop/src/stories/composer/activity_rows.rs",
               lib.ROOT / "apps/desktop/src/session/timeline/agent_rows/event_marks_stories.rs"], r"can_save: true", 'can_save: vec!["cargo test *".to_owned()]', 5, "questions in the stories")
    edit("crates/session-view/src/dock/permission.rs",
        ("    let approve = if !can_save {", "    let approve = if can_save.is_empty() {"),
        ('answer("perm-always", t!("ui.permission.allowAlways"), Variant::Submit, "always")', 'answer("perm-once", t!("ui.permission.allowOnce"), Variant::Submit, "once")'),
    )
    edit("apps/desktop/src/session/timeline/permission/mod.rs",
        ("    let menu = Menu::new(t!(\"rune.permission.options\"))\n        .item(Item::new(\"once\", t!(\"ui.permission.allowOnce\")))\n", """    let always = match s.pending.iter().find(|p| p.id() == id) {
        Some(Pending::Permission { action, can_save, .. }) if !can_save.is_empty() => session_view::ours::always(action, can_save),
        _ => return,
    };
    let menu = Menu::new(t!("rune.permission.options"))
        .item(Item::new("always", always))
"""),
    )
    # A notification has no room to say what "always" would cover.
    edit("features/notifications/src/actions.rs", ('            .action("always", opencode_i18n::t!("ui.permission.allowAlways"))\n', ""))
