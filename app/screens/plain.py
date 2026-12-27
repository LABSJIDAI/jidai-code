"""Said so that nobody has to know the program first (plainer.json), and what somebody needs next is where they are: without a model, sending leads to
connecting one; the list of commands begins with more than going from session to session; an empty page says what belongs there."""
import json

import lib
from lib import edit

SET = "features/settings/src"


def words():
    texts = json.loads(lib.read(lib.APP / "plainer.json"))
    left = set(texts)
    for layer in ("official", "rune"):
        path = lib.ROOT / f"crates/opencode-i18n/locales/{layer}/en.json"
        catalog = json.loads(lib.read(path))
        for key in set(texts) & set(catalog):
            holes = [sorted(lib.HOLE.findall(t)) for t in (catalog[key], texts[key])]
            if holes[0] != holes[1]:
                lib.stop(f"plainer.json: {key} fills in {holes[1]}, the release {holes[0]}")
            catalog[key] = texts[key]
            left.discard(key)
        lib.write(path, json.dumps(catalog, ensure_ascii=False, indent=2) + "\n")
    if left:
        lib.stop(f"plainer.json: the release no longer has {', '.join(sorted(left))}")


def without_a_model():
    edit("apps/desktop/src/session/inbox/send.rs", ("""            if resolved.id.is_empty() || (loaded && !self.composer_ext.pickers.is_model_available(&resolved)) {
""", """            if resolved.id.is_empty() || (loaded && !self.composer_ext.pickers.is_model_available(&resolved)) {
                // Nothing is connected yet: this is the moment to do it, and what was written stays in the box.
                let dir = Some(self.draft_dir().to_owned()).filter(|d| !d.is_empty());
                if crate::view::home::tip::any_connection(self, dir.as_deref()) == Some(false) {
                    return self.open_connect(None, false, tx);
                }
"""))


def commands():
    edit("features/switcher/src/entries.rs",
        ('pub const COMMON: [&str; 3] = ["session.new", "previous-tab", "next-tab"];', 'pub const COMMON: [&str; 7] = ["session.new", "open-project", "provider.connect", "automations.open", "settings", "previous-tab", "next-tab"];'),
        ('pub const HOME_COMMON: [&str; 5] = ["settings", "previous-tab", "next-tab", "previous-unread", "next-unread"];', 'pub const HOME_COMMON: [&str; 7] = ["session.new", "open-project", "provider.connect", "automations.open", "settings", "previous-tab", "next-tab"];'),
    )


def settings_file():
    """The words "Show the settings file" do that. On another computer's page, where there is no such file, they aren't there."""
    page = f"{SET}/pages/extensions.rs"
    edit(f"{SET}/host.rs", ("    fn set_language(&mut self, id: &str) {\n", """    /// The person's own settings file, where the engine that is asked runs on this computer.
    fn settings_file(&self) -> Option<std::path::PathBuf> {
        None
    }
    fn show_settings_file(&mut self) {}

    fn set_language(&mut self, id: &str) {
"""))
    edit("apps/desktop/src/dialogs/settings/mod.rs", ("    fn set_language(&mut self, id: &str) {\n        crate::language::set(self, id);\n", """    #[cfg(not(target_arch = "wasm32"))]
    fn settings_file(&self) -> Option<std::path::PathBuf> {
        (self.can_reveal_outside() && crate::servers::runtime::active(self).is_sidecar()).then(crate::jidai::settings_file).flatten()
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn show_settings_file(&mut self) {
        if let Some(file) = crate::jidai::settings_file() {
            crate::open_in::reveal_abs(self, file.to_string_lossy().into_owned());
        }
    }

    fn set_language(&mut self, id: &str) {
        crate::language::set(self, id);
"""))
    edit(page,
        ("    fn wire_tab(&self, pill: El, tab: ExtensionsTab) -> El;\n", "    fn wire_tab(&self, pill: El, tab: ExtensionsTab) -> El;\n    fn wire_manage(&self, words: El) -> El;\n"),
        ("fn wire_check_updates_for<H: ConsoleHost>", """fn wire_manage_for<H: ConsoleHost>(words: El) -> El {
    words.on_press(|s: &mut H, _: &mut Tx| <H as ConsoleHost>::with_host_mut(s, |h| h.show_settings_file()))
}
fn wire_check_updates_for<H: ConsoleHost>"""),
        ("ExtensionsTab::Mcps => (manage(p), mcps(s, ops, p)),", "ExtensionsTab::Mcps => (manage(s, ops, p), mcps(s, ops, p)),"),
        ("row().gap(12.0).center_y().child(manage(p)).children(check_btn)", "row().gap(12.0).center_y().child(manage(s, ops, p)).children(check_btn)"),
        ('fn manage(p: &Pal) -> El {\n    text(t!("rune.settings.file")).font(LINE).color(p.muted)\n}', """fn manage(s: &dyn SettingsHost, ops: &dyn ExtensionsOps, p: &Pal) -> El {
    if s.settings_file().is_none() {
        return rune::el();
    }
    let words = text(t!("rune.settings.file")).font(LINE).color(p.muted).group_color(p.text);
    ops.wire_manage(row().key("settings-extensions-file").role("button").label_static(t!("rune.settings.file")).h(24.0).px(6.0).radius(6.0).center_y().focus_default(p).hover_group().child(words))
}"""),
        ("    let tab_id = match tab {\n", """    let known = match tab {
        ExtensionsTab::Mcps => s.mcp_servers("").is_some(),
        ExtensionsTab::Plugins => s.settings_pages().extensions.plugins.is_some(),
        ExtensionsTab::Skills => s.settings_pages().extensions.skills.is_some(),
    };
    let content = if known && content.is_empty() && extra.is_none() { vec![nothing_yet(p, tab)] } else { content };
    let tab_id = match tab {
"""),
        ("#[inline(never)]\nfn sorted_mcps(", """/// What belongs here, where there is none of it.
fn nothing_yet(p: &Pal, tab: ExtensionsTab) -> El {
    let (none, about) = match tab {
        ExtensionsTab::Mcps => (t!("project.settings.extensions.empty.mcps.title"), t!("project.settings.extensions.empty.mcps.description")),
        ExtensionsTab::Plugins => (t!("project.settings.extensions.empty.plugins.title"), t!("project.settings.extensions.empty.plugins.description")),
        ExtensionsTab::Skills => (t!("project.settings.extensions.empty.skills.title"), t!("project.settings.extensions.empty.skills.description")),
    };
    rune::col().key("settings-extensions-none").w_full().max_w(460.0).gap(4.0).pt(12.0)
        .child(text(none).font(NAME).color(p.text))
        .child(text(about).font(BODY).color(p.muted).wrap())
}

#[inline(never)]
fn sorted_mcps("""),
    )
    text = lib.read(lib.ROOT / page)
    tab = "    fn wire_tab(&self, pill: El, tab: ExtensionsTab) -> El { wire_tab_for::<H>(pill, tab) }\n"
    if text.count(tab) != 2:
        lib.stop("screens/plain.py: the extensions page is wired in other places")
    lib.write(lib.ROOT / page, text.replace(tab, tab + "    fn wire_manage(&self, words: El) -> El { wire_manage_for::<H>(words) }\n"))


def hidden_agent():
    """Who doesn't want to choose the agent gets Jidai. The release falls back to its own there."""
    edit("crates/opencode-pickers/src/lib.rs", ("""cat.agents.iter().any(|a| a == "build") {
            return "build";""", """cat.agents.iter().any(|a| a == "jidai") {
            return "jidai";"""))


def leftovers():
    """A stroke before a session said that it is open as a tab, and there are no tabs."""
    edit("apps/desktop/src/shell/view/home/row.rs", ('    crate::icons::session_avatar(s, p, project, name, open, unread).key("avatar")', '    let _ = open;\n    crate::icons::session_avatar(s, p, project, name, false, unread).key("avatar")'))
    edit("apps/desktop/src/workspace/search/switcher.rs", ("        crate::icons::session_avatar(self, p, project, name, open, unread)", "        let _ = open;\n        crate::icons::session_avatar(self, p, project, name, false, unread)"))


def run():
    words()
    without_a_model()
    commands()
    settings_file()
    hidden_agent()
    leftovers()
