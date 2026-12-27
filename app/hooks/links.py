"""Every way out of the app leads to our own pages (addresses.json). While one has no address, what would open it isn't shown.
Also what the release says about itself: About, and the licences."""
import json
import re
import shutil
from pathlib import Path

import lib
from lib import edit

HERE = Path(__file__).resolve().parent.parent
MENU = "apps/desktop/src/shell/menus"
SETTINGS = "features/settings/src/pages"
OLD_HELP = '"https://opencode.ai/desktop-feedback"'


def drop(file, pattern, what):
    path = lib.ROOT / file
    text, n = re.subn(pattern, "", lib.read(path), flags=re.S)
    if n != 1:
        lib.stop(f"hooks/links.py: {what} is not where it was in {file}")
    lib.write(path, text)


def menus(to):
    for id, key, words, old in (
        ("Documentation", "docs", "documentation", '"https://opencode.ai/docs"'),
        ("SupportForum", "community", "supportForum", '"https://discord.com/invite/opencode"'),
        ("ShareFeedback", "feedback", "shareFeedback", "FEEDBACK_URL"),
        ("ReportBug", "bug", "reportBug", "BUG_URL"),
    ):
        bar = f'        act_item(m, "Help/{id}", t!("desktop.menu.{words}"), Act::Open({old})),\n'
        drawn = f'        it(opencode_i18n::key!("desktop.menu.{words}"), Act::Open({old}), Keys::None),\n'
        new = json.dumps(to[key])
        edit(f"{MENU}/menubar.rs", (bar, bar.replace(old, new) if to[key] else ""))
        edit(f"{MENU}/app_menu.rs", (drawn, drawn.replace(old, new) if to[key] else ""))
    drop(f"{MENU}/app_menu.rs", r"/// Help › Share feedback and Report a bug.*?bug-report\.yml\";\n", "the addresses of the issue forms")
    edit(f"{MENU}/menubar.rs", ("use crate::app_menu::{Act, BUG_URL, EditKey, FEEDBACK_URL, run};", "use crate::app_menu::{Act, EditKey, run};"))
    if not (to["feedback"] or to["bug"]):
        # Nothing is left under these lines.
        edit(f"{MENU}/menubar.rs", ('        MenuItem::separator().menu("Help"),\n    ]', "    ]"))
        edit(f"{MENU}/app_menu.rs", ('Act::CheckForUpdates, Keys::None),\n        None,\n    ]),\n];', 'Act::CheckForUpdates, Keys::None),\n    ]),\n];'))


def help(to):
    url = to["feedback"]
    if url:
        for file in ("apps/desktop/src/shell/commands/mod.rs", "apps/desktop/src/shell/view/home/projects.rs", "features/narrow/src/tabs.rs", f"{SETTINGS}/general.rs"):
            edit(file, (OLD_HELP, json.dumps(url)))
        return
    drop("apps/desktop/src/shell/commands/mod.rs", r'    // Beyond Desktop: the same link as Help & feedback.*?\.slash\("feedback"\),\n    \);\n', "the feedback command")
    drop("apps/desktop/src/shell/view/home/projects.rs", r'    let help = nav_row\(p, "home-help".*?\n    \}\);\n', "Help on the home page")
    edit(
        "apps/desktop/src/shell/view/home/projects.rs",
        ("            .child(settings.w_full())\n            .child(help.w_full());", "            .child(settings.w_full());"),
        (".child(automations).child(settings).child(help)", ".child(automations).child(settings)"),
    )
    edit("features/narrow/src/tabs.rs", (f"    harness_log::open_url(tx, {OLD_HELP});\n", ""))
    path = lib.ROOT / "features/narrow/src/tabs.rs"
    text, n = re.subn(r"    let help = ops\.wire_drawer_action\(.*?DrawerAction::Help,\n    \);\n", "    let help = rune::el();\n", lib.read(path), flags=re.S)
    if n != 1:
        lib.stop("hooks/links.py: Help in the narrow layout moved")
    lib.write(path, text)
    edit(f"{SETTINGS}/general.rs", (f"    const URL: &str = {OLD_HELP};\n    help_feedback_link_face(p).on_press(|s: &mut H, tx: &mut Tx| crate::open_external(s, URL, tx))", "    let _ = (p, std::marker::PhantomData::<H>);\n    rune::el()"))
    drop(f"{SETTINGS}/general.rs", r"#\[inline\(never\)\]\nfn help_feedback_link_face\(p: &Pal\) -> El \{.*?\n\}\n\n", "the face of Help & feedback")


def elsewhere(to):
    if to["skills"]:
        edit(f"{SETTINGS}/console_link.rs", ('"https://opencode.ai/docs/skills"', json.dumps(to["skills"])))
    else:
        path = lib.ROOT / f"{SETTINGS}/console_link.rs"
        text, n = re.subn(r"fn skills_link_inner\(p: &Pal, font: TextStyle, wire: fn\(El\) -> El\) -> El \{.*?\n\}\n", "fn skills_link_inner(_p: &Pal, _font: TextStyle, wire: fn(El) -> El) -> El {\n    wire(rune::el())\n}\n", lib.read(path), flags=re.S)
        if n != 1:
            lib.stop("hooks/links.py: the link to the page about skills moved")
        lib.write(path, text)
    if to["themes"]:
        edit(f"{SETTINGS}/appearance.rs", ('"https://opencode.ai/docs/themes"', json.dumps(to["themes"])))
    else:
        edit(
            f"{SETTINGS}/appearance.rs",
            ('''    let more = t!("common.learnMore");
    let theme_text = format!("{desc} {more}");
    let more_start = desc.len() + 1;
''', ""),
            ("        text(theme_text)\n", "        text(desc)\n"),
            ('''            .wrap()
            .spans(vec![Span::new(more_start, more_start + more.len()).color(p.accent)])
            .link(Link::new(more_start..more_start + more.len(), "https://opencode.ai/docs/themes").role("link").label(more).hover(LinkPaint::new().color(p.accent_hover))),
''', "            .wrap(),\n"),
        )


def no_updates():
    """The app doesn't replace itself, and says so in About. The page that sets how it would, and the command to look for new versions, are gone."""
    shutil.rmtree(lib.ROOT / "plugins/updater")
    edit("apps/desktop/src/dialogs/settings/updater_fallback.rs", ("    if crate::plugin_host::has_live_settings_section(app, \"updater\", \"general\") {\n", "    if !app.plugins.find(\"updater\").is_some() || crate::plugin_host::has_live_settings_section(app, \"updater\", \"general\") {\n"))
    signed_by_us()


def signed_by_us():
    """Were that part ever to run, it would ask nobody and take only what our team has signed."""
    edit("features/updater/src/config.rs", ('"https://opencode.ai/update"', '"https://updates.jidai.invalid"'), ('MAC_SIGNING_TEAM: &str = "5NZ4Q7NXJ4"', 'MAC_SIGNING_TEAM: &str = env!("JIDAI_TEAM")'))
    edit("features/updater/src/windows.rs", ('EXPECTED_PUBLISHER: &str = "Anomaly Innovations, Inc https://anoma.ly/"', 'EXPECTED_PUBLISHER: &str = "jidai labs"'))


def about():
    """The mark, the word, the version, one sentence, and the licences."""
    path = lib.ROOT / f"{SETTINGS}/about.rs"
    text = lib.read(path)
    a = text.index("#[inline(never)]\nfn build_about_page(")
    b = text.index("/// The wordmark's letters, as `AnimatedWordmark` spells it")
    text = text[:a] + '''#[inline(never)]
fn build_about_page(p: &Pal, version_button: El, notices: El) -> El {
    let line = |key: &str, words: &str, ink: rune::Color| text(words.to_owned()).key(key.to_owned()).font(BODY).color(ink).wrap().align(rune::Align::Center);
    let heading = el()
        .key("settings-about-heading")
        .absolute(0.0, 0.0).w(1.0).h(1.0).clip_soft(0.0)
        .role("heading").level(1).label_static(t!("settings.tab.about"))
        .child(text(t!("settings.tab.about")).color(rune::Color::TRANSPARENT).nowrap());
    let content = col()
        .key("settings-about-content")
        .child(heading)
        .w_full()
        .max_w(420.0)
        .pt(88.0)
        .pb(80.0)
        .items_center()
        .child(rune_theme_opencode::mark::footprint(64.0, p.accent))
        .child(rune_theme_opencode::mark::word(230.0, p.text, p.accent).key("settings-about-wordmark").mt(22.0))
        .child(line("description", t!("rune.about.description"), p.text).mt(26.0))
        .child(el().mt(6.0).child(version_button))
        .child(line("versions", t!("rune.about.versions"), p.muted).mt(6.0))
        .child(line("license", t!("settings.about.license"), p.muted).mt(36.0))
        .child(el().mt(8.0).child(notices));
    col().key("settings-about").w_full().px(24.0).items_center().child(content)
}

''' + text[b:]
    text, n = re.subn(r"    let link_hover = LinkPaint::new\(\)\.color\(p\.text\)\.underline\(p\.text\);\n    let site_words = .*?\n        \.on_link\([^\n]*\n", "", text, flags=re.S)
    if n != 1:
        lib.stop("hooks/links.py: About's link to the website moved")
    lib.write(path, text)
    # The page is called what it is.
    edit(f"{SETTINGS}/about.rs", ('    let notices_words = t!("settings.about.notices.title");', '    let notices_words = t!("rune.about.licences");'))
    edit(f"{SETTINGS}/about/notices/view.rs", ('t!("settings.about.notices.title")', 't!("rune.about.licences")'))
    edit(f"{SETTINGS}/about.rs", ("    build_about_page(s, p, info.other_contributors, [version_button, site, notices], wire_external_link::<H>)\n", "    build_about_page(p, version_button, notices)\n"))
    edit("apps/desktop/src/dialogs/settings/mod.rs", ("    if !crate::headless() {\n        ABOUT_ASKED.call_once(|| {", "    if false {\n        ABOUT_ASKED.call_once(|| {"))
    # Its letters, which a word mark of eight scrambled on opening.
    path = lib.ROOT / f"{SETTINGS}/about.rs"
    text, n = re.subn(r"const LETTERS: \[&\[LetterRect\]; 6\] = \[.*?\n\];", "const LETTERS: [&[LetterRect]; 6] = [&[]; 6];", lib.read(path), flags=re.S)
    if n != 1:
        lib.stop("hooks/links.py: About's letters moved")
    lib.write(path, text)


def notices():
    """The licence asks that its text goes with every copy: the client's and the engine's, first in the list."""
    repo = lib.ROOT.parent.parent
    ours = (HERE.parent / "LICENSE").read_text(encoding="utf-8").split("\n\n---")[0].strip()
    client, engine = ((d / "LICENSE").read_text(encoding="utf-8").strip() for d in (lib.ROOT, repo))
    path = lib.ROOT / "THIRD_PARTY_NOTICES.md"
    text = lib.read(path)
    old = "OpenCode (Rune) incorporates the third-party software"
    if text.count(old) != 1:
        lib.stop("hooks/links.py: the notices begin another way now")
    text = text.replace(old, "jidai-code incorporates the third-party software")
    head = f"""## 0. OpenCode (MIT)

jidai-code is built from the source of OpenCode (https://github.com/anomalyco/opencode). OpenCode is a registered trademark of Anomaly Innovations, Inc.
jidai-code is an independent project, not affiliated with or endorsed by it.

The desktop client:

```text
{client}
```

The engine:

```text
{engine}
```

---

## 1. UI & Terminal Fonts"""
    text = text.replace("## 1. UI & Terminal Fonts", head, 1)
    # A tool's message, with a path on somebody's computer, was pasted into the licence of the terminal's icons.
    text, n = re.subn(r"\[showing lines [^\]\n]*full output saved to[^\]\n]*\]\n", "", text)
    if n != 1 or text.count("OpenCode (Rune) uses these crates") != 1:
        lib.stop("hooks/links.py: the notices have another shape")
    text = text.replace("OpenCode (Rune) uses these crates", "jidai-code uses these crates")
    lib.write(path, text)
    if "MIT License" not in ours:
        lib.stop("hooks/links.py: our own LICENSE doesn't begin with the MIT licence any more")


def run():
    to = json.loads((HERE / "addresses.json").read_text(encoding="utf-8"))
    menus(to)
    help(to)
    elsewhere(to)
    no_updates()
    about()
    notices()
