"""The page a paired phone or another browser opens. It is the app itself; this is what stands there before the app has started, what its tab
and its place on the home screen look like, and the letters it fetches."""
import json
import re
import subprocess
from pathlib import Path

import lib
from lib import edit

WEB = "apps/web"
HERE = Path(__file__).resolve().parent.parent
MARK = json.loads((HERE / "face/mark.json").read_text(encoding="utf-8"))
EAGER = [f"HankenGrotesk-{w}.woff2" for w in ("Regular", "Medium", "SemiBold", "Bold")] + [f"DMMono-{w}.woff2" for w in ("Regular", "Medium")]
LATER = ["DMMono-Italic.woff2", "DMMono-MediumItalic.woff2", "TerminalIcons.woff2"]
DAY = {"--bg-deep": "#f4f6f5", "--bg-surface": "#ffffff", "--border": "#d3dadb", "--fg": "#0b0f12", "--fg-muted": "#55626a", "--contrast-bg": "#0b0f12", "--contrast-fg": "#f4f6f5", "--dot": "#cdd5d6", "--paw": "#2f57d6"}
NIGHT = {"--bg-deep": "#090c0f", "--bg-surface": "#12181c", "--border": "#2a343b", "--fg": "#edf1f3", "--fg-muted": "#98a5ac", "--contrast-bg": "#edf1f3", "--contrast-fg": "#090c0f", "--dot": "#262e34", "--paw": "#7f9ff7"}


def colours(c):
    return "".join(f"    {k}: {v};\n" for k, v in c.items())


def letters():
    folder = lib.ROOT / WEB / "fonts"
    for old in ("InterVariable", "OpenMono-Regular", "OpenMono-Bold", "OpenMono-Italic", "OpenMono-Icons"):
        (folder / f"{old}.woff2").unlink()
    icons = lib.ROOT / "apps/desktop/assets/fonts/TerminalIcons.ttf"
    if subprocess.run(["node", str(HERE / "page.mjs"), "woff2", str(icons), str(folder / "TerminalIcons.woff2")]).returncode:
        lib.stop("screens/phone.py: the terminal's icons couldn't be packed for the page")
    if missing := [f for f in EAGER + LATER if not (folder / f).is_file()]:
        lib.stop(f"screens/phone.py: {', '.join(missing)} missing in own/apps/web/fonts (app/page.mjs makes them)")
    line = lambda f: f'<link rel="preload" href="fonts/{f}" as="fetch" crossorigin>\n'
    edit(f"{WEB}/index.html", ("".join(line(f) for f in ("InterVariable.woff2", "OpenMono-Regular.woff2", "OpenMono-Bold.woff2")), "".join(line(f) for f in EAGER)))
    edit(f"{WEB}/sw.js", ("".join(f"      'fonts/{f}',\n" for f in ("InterVariable.woff2", "OpenMono-Regular.woff2", "OpenMono-Bold.woff2")), "".join(f"      'fonts/{f}',\n" for f in EAGER)))
    edit("scripts/web-page.mjs", ("".join(f'  "fonts/{f}.woff2",\n' for f in ("InterVariable", "OpenMono-Regular", "OpenMono-Bold", "OpenMono-Italic", "OpenMono-Icons")), "".join(f'  "fonts/{f}",\n' for f in EAGER + LATER)))
    quoted = lambda files: ", ".join(f"'{f}'" for f in files)
    edit(
        "scripts/web.ps1",
        ("$eagerFontFiles = @('InterVariable.woff2', 'OpenMono-Regular.woff2', 'OpenMono-Bold.woff2')", f"$eagerFontFiles = @({quoted(EAGER)})"),
        ("$lazyFontFiles = @('OpenMono-Italic.woff2', 'OpenMono-Icons.woff2')", f"$lazyFontFiles = @({quoted(LATER)})"),
        ("'*-LICENSE.txt', 'OpenMono-OFL.txt'", "'*-LICENSE.txt'"),
    )


def before_it_starts():
    """The ground, and the footprint whose toes light one after the other."""
    path = lib.ROOT / WEB / "index.html"
    text = lib.read(path)

    def swap(pattern, new, what, times=1):
        nonlocal text
        text, n = re.subn(pattern, lambda _: new, text, flags=re.S)
        if n != times:
            lib.stop(f"screens/phone.py: {what} is not where it was in index.html")

    kept = lambda c: "    color-scheme: " + ("light" if c is DAY else "dark") + ";\n" + colours(c) + "    --shadow: none;\n"
    swap(r"(?<=:root, :root\[data-scheme=\"light\"\] \{\n).*?(?=  \}\n)", kept(DAY), "the light colours")
    swap(r"(?<=    :root:not\(\[data-scheme=\"light\"\]\) \{\n).*?(?=    \}\n)", kept(NIGHT), "the dark colours")
    swap(r"(?<=  :root\[data-scheme=\"dark\"\] \{\n).*?(?=  \}\n)", kept(NIGHT), "the chosen dark colours")
    swap(r"  /\* `oc-2` light/dark shell surfaces[^\n]*\n", "  /* jidai-code's ground by day and by night, so that nothing flashes when the app takes over. */\n", "the note about colours")
    swap(
        r"  /\* Pure-CSS 0 ms FCP shell skeleton.*?(?=  #status \{)",
        """  #shell-skeleton {
    position: fixed;
    inset: 0;
    z-index: 1;
    display: grid;
    place-items: center;
    background: radial-gradient(circle at 4px 4px, var(--dot) 0.7px, transparent 1px) 0 0 / 8px 8px, var(--bg-deep);
    pointer-events: none;
    user-select: none;
  }
  #shell-skeleton[hidden] { display: none; }
  #shell-skeleton svg { width: 64px; height: 64px; fill: var(--paw); }
  .toe { opacity: .25; animation: toe 1.5s ease-in-out infinite; }
  .toe:nth-of-type(2) { animation-delay: .15s; }
  .toe:nth-of-type(3) { animation-delay: .3s; }
  .toe:nth-of-type(4) { animation-delay: .45s; }
  .toe:nth-of-type(5) { animation-delay: .6s; }
  @keyframes toe { 0%, 70%, 100% { opacity: .25; } 35% { opacity: 1; } }
  @media (prefers-reduced-motion: reduce) { .toe { animation: none; opacity: 1; } }

""",
        "the skeleton",
    )
    dots = MARK["big"]
    ring = lambda d: f'<circle cx="{d[0]}" cy="{d[1]}" r="{d[2]}"/>'
    toes = "".join(f'<g class="toe">{"".join(map(ring, dots[1 + i * 3 : 4 + i * 3]))}</g>' for i in range(5))
    swap(r'<div id="shell-skeleton" aria-hidden="true">.*?</main>\n</div>', f'<div id="shell-skeleton" aria-hidden="true"><svg viewBox="-42 -50 86 86">{ring(dots[0])}{toes}</svg></div>', "the skeleton's boxes")
    swap(r'(?<=media="\(prefers-color-scheme: light\)" content=")#fafafa', DAY["--bg-deep"], "the light colour of the browser's bars")
    swap(r'(?<=media="\(prefers-color-scheme: dark\)" content=")#080808', NIGHT["--bg-deep"], "the dark colour of the browser's bars")
    swap(r'(?<=apple-mobile-web-app-title" content=")OpenCode', "jidai-code", "the name on the home screen")
    swap(r"<title>OpenCode</title>", "<title>jidai-code</title>", "the title")
    text, n = re.subn(r"  @media \(max-width: 767px\) \{\n    #shell-skeleton \{ padding: 0; \}.*?\n  \}\n(?=</style>)", "  @media (max-width: 767px) {\n    #status { inset: 0; padding-bottom: 72px; }\n  }\n  /* Under the footprint. */\n  #status[data-kind=\"loading\"] { padding-top: 130px; padding-bottom: 0; }\n", text, flags=re.S)
    if n != 1:
        lib.stop("screens/phone.py: the narrow skeleton is not where it was in index.html")
    text = text.replace("  :root[data-sidebar=\"open\"] #status:not([data-kind=\"error\"]) {\n    inset-inline-start: var(--sk-side-w, 240px);\n  }\n", "")
    text = re.sub(r"(  \.panic-card \{.*?border-radius: )10px", r"\g<1>18px", text, flags=re.S)
    text = re.sub(r"(  \.panic-btn \{.*?border-radius: )6px", r"\g<1>13px", text, flags=re.S)
    if left := re.findall(r".*(?:\bsk-|OpenCode).*", text):
        lib.stop("screens/phone.py: something of the old skeleton is left in index.html:\n" + "\n".join(left))
    lib.write(path, text)
    edit(
        f"{WEB}/boot.js",
        ("const THEME_COLORS = { light: '#fafafa', dark: '#080808' };", f"const THEME_COLORS = {{ light: '{DAY['--bg-deep']}', dark: '{NIGHT['--bg-deep']}' }};"),
        ("heading.textContent = 'OpenCode ran into a problem';", "heading.textContent = 'jidai-code ran into a problem';"),
    )
    edit(
        f"{WEB}/pwa/manifest.webmanifest",
        ('"name":"OpenCode","short_name":"OpenCode"', '"name":"jidai-code","short_name":"jidai-code"'),
        ('"background_color":"#fafafa","theme_color":"#fafafa"', f'"background_color":"{DAY["--bg-deep"]}","theme_color":"{DAY["--bg-deep"]}"'),
        ('"background_color":"#080808","theme_color":"#080808"', f'"background_color":"{NIGHT["--bg-deep"]}","theme_color":"{NIGHT["--bg-deep"]}"'),
    )


def finding_the_way():
    """The engine isn't a command that somebody has at hand, so the page that asks for a link doesn't name one: the link is in the app, under Pairing."""
    lib.cut(
        "apps/desktop/src/workspace/servers/connect_screen/view.rs",
        "            // `packages/app/src/servers/connect/screen.css:106` (`code { user-select: all }`).\n",
        "            let footer = col()",
        "",
    )
    edit("apps/desktop/src/workspace/servers/connect_screen/view.rs", (""".align(Align::Center).wrap())
                .child(code_pill);
""", """.align(Align::Center).wrap());
"""))


def in_a_project():
    """A page that was never here before knows no project, and the release begins in the folder the engine was started in: the whole home folder of the
    person. It begins where somebody worked last instead, unless that home is worked in."""
    start = "apps/desktop/src/workspace/lifecycle/start_location.rs"
    edit(start, ("fn is_home_dir(home: &str, dir: &str) -> bool {\n", """/// Called when the engine's folder or its sessions have become known. Does its work once.
#[cfg(target_arch = "wasm32")]
pub(crate) fn begin_in_a_project(s: &mut App) {
    static DONE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    if DONE.load(Ordering::Relaxed) || crate::arg("--directory").is_some() {
        return;
    }
    let Some(engine) = server_directory(s).filter(|dir| !dir.is_empty()).map(str::to_owned) else { return };
    let sessions = rune::Tracked::untracked(&s.sessions);
    if sessions.is_empty() {
        return;
    }
    DONE.store(true, Ordering::Relaxed);
    if sessions.iter().any(|one| *one.directory == *engine) {
        return;
    }
    let last = sessions
        .iter()
        .filter(|one| !one.directory.is_empty() && !opencode_kit::path::is_scratch(&one.directory))
        .max_by_key(|one| one.updated)
        .map(|one| one.directory.to_string());
    let Some(last) = last else { return };
    let untouched = |dir: &str| dir.is_empty() || dir == engine;
    if untouched(&s.default_dir) {
        *s.default_dir = last.clone();
    }
    let server = crate::servers::runtime::current();
    let mut moved = false;
    for tab in s.tabs.iter_mut() {
        if tab.server == server && tab.is_draft() && untouched(&tab.directory) {
            tab.directory.clone_from(&last);
            moved = true;
        }
    }
    if moved {
        s.save_tabs();
    }
}
#[cfg(not(target_arch = "wasm32"))]
pub(crate) fn begin_in_a_project(_: &mut App) {}

fn is_home_dir(home: &str, dir: &str) -> bool {
"""))
    edit("apps/desktop/src/session/events/incoming.rs",
        ("            s.sessions_listed(list);\n            s.sort_projects();\n", "            s.sessions_listed(list);\n            s.sort_projects();\n            crate::start_location::begin_in_a_project(s);\n"),
        ("crate::start_location::answered(s, seq, directory); if empty { return false; }", "crate::start_location::answered(s, seq, directory); crate::start_location::begin_in_a_project(s); if empty { return false; }"),
    )


def run():
    letters()
    before_it_starts()
    finding_the_way()
    in_a_project()
