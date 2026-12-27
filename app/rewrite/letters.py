"""Hanken Grotesk for the interface, DM Mono for code, Commit Mono for the terminal and for what DM Mono has no signs for. Inter and
OpenMono, which is OpenCode's own typeface, go. The terminal's icons stay under a name of their own."""
import re

import fontname
import lib

FONTS = "apps/desktop/assets/fonts"
UI = "Hanken Grotesk"
FACES = [f"HankenGrotesk-{s}.ttf" for s in ("Regular", "Medium", "SemiBold", "Bold")]
COMMIT = ["CommitMono-400-Regular.otf", "CommitMono-700-Regular.otf"]
SLANTED = ["CommitMono-400-Italic.otf", "CommitMono-700-Italic.otf"]
DM = ["DMMono-Regular.ttf", "DMMono-Medium.ttf"]
DM_SLANTED = ["DMMono-Italic.ttf", "DMMono-MediumItalic.ttf"]
ICONS = "TerminalIcons"


def listed(files):
    return ", ".join(f'"{f}"' for f in files)


def run():
    folder = lib.ROOT / FONTS
    if missing := [f for f in FACES + DM + DM_SLANTED if not (folder / f).is_file()]:
        lib.stop(f"letters: {', '.join(missing)} missing in own/")
    slanted = SLANTED + DM_SLANTED
    icons = fontname.rename((folder / "OpenMono-Icons.ttf").read_bytes(), ICONS, "Regular")
    (folder / f"{ICONS}.ttf").write_bytes(icons)
    for old in ("InterVariable.ttf", "Inter-LICENSE.txt", *(f"OpenMono-{s}.ttf" for s in ("Regular", "Bold", "Italic", "Icons"))):
        (folder / old).unlink()
    # The icons came with it, and so does their licence.
    (folder / "OpenMono-OFL.txt").rename(folder / f"{ICONS}-LICENSE.txt")

    eager = FACES + DM + COMMIT
    woff = lambda files: [re.sub(r"\.[ot]tf$", ".woff2", f) for f in files]
    path = lib.ROOT / "apps/desktop/src/lib.rs"
    text, n = re.subn(
        r"define_fonts!\(\n.*?\n\);",
        "define_fonts!(\n"
        f"    eager: [{listed(eager)}],\n    eager_web: [{listed(woff(eager))}],\n"
        f"    italic: [{listed(slanted)}],\n    italic_web: [{listed(woff(slanted))}],\n"
        f'    terminal: ["{ICONS}.ttf"],\n    terminal_web: ["{ICONS}.woff2"],\n'
        f"    commit: [{listed(COMMIT)}],\n    commit_web: [{listed(woff(COMMIT))}]\n);",
        lib.read(path),
        flags=re.S,
    )
    if n != 1:
        lib.stop("letters: the list of fonts has another shape")
    lib.write(path, text)
    lib.edit("features/updater/src/config_os.rs", (
        "".join(f'            "{f}".to_owned(),\n' for f in ("InterVariable.ttf", "OpenMono-Regular.ttf", "OpenMono-Bold.ttf", "OpenMono-Italic.ttf")),
        "".join(f'            "{f}".to_owned(),\n' for f in eager + slanted),
    ))

    face = lambda family, weight, low, high: f'    rune::text::FaceWeights {{ family: "{family}", weight: {weight}.0, range: ({low}.0, {high}.0) }},\n'
    lib.edit("apps/desktop/src/shell/appearance/mod.rs", (
        face("OpenMono", 400, 100, 599) + face("OpenMono", 700, 600, 900),
        face(UI, 400, 100, 484) + face(UI, 500, 485, 569) + face(UI, 600, 570, 639) + face(UI, 700, 640, 900)
        + face("DMMono", 400, 100, 599) + face("DMMono", 500, 600, 900),
    ))

    code = [("DM Mono", f"DMMono, CommitMono, {ICONS}"), ("Commit Mono", f"CommitMono, {ICONS}"), ("SF Mono", f"ui-monospace, CommitMono, {ICONS}")]
    ui = [(UI, f"{UI}, System Font"), ("SF Pro", f"System Font, {UI}"), ("Commit Mono", f"CommitMono, {UI}")]
    rows = lambda fonts: "".join(f'    font("{name}", "{family}"),\n' for name, family in fonts)
    lib.edit(
        "features/settings/src/types.rs",
        ('''(Desktop's default OpenMono at index 3, `opencode#64797`).
pub const TERMINAL_FONTS: [&str; 4] = ["Commit Mono", "IBM Plex Mono", "SF Mono", "OpenMono"];''', '''(the first is the default).
pub const TERMINAL_FONTS: [&str; 3] = ["Commit Mono", "IBM Plex Mono", "SF Mono"];'''),
        ("choices, Desktop's default (Inter) first.\npub const UI_FONTS: [Font; 4] = [\n" + rows([("Inter", "Inter"), ("SF Pro", "System Font, Inter"), ("OpenMono", "OpenMono, Inter"), ("Commit Mono", "CommitMono, Inter")]),
         f"choices, the default first.\npub const UI_FONTS: [Font; {len(ui)}] = [\n" + rows(ui)),
        ("choices, Desktop's default (OpenMono, `opencode#64797`) first.\npub const CODE_FONTS: [Font; 3] = [\n" + rows([("OpenMono", "OpenMono, OpenMono Icons"), ("Commit Mono", "CommitMono, OpenMono, OpenMono Icons"), ("SF Mono", "ui-monospace, OpenMono, OpenMono Icons")]),
         f"choices, the default first.\npub const CODE_FONTS: [Font; {len(code)}] = [\n" + rows(code)),
    )
    # A profile that has the old defaults written into it gets the new ones.
    lib.edit(
        "features/settings/src/lib.rs",
        ('let ui_font = v["uiFont"].as_str();', 'let ui_font = v["uiFont"].as_str().filter(|&s| !matches!(s, "Inter" | "OpenMono"));'),
        ('''        // Previous versions wrote the old default names into `settings.json` even when
        // untouched; migrate them to the new default OpenMono (`opencode#64797`).
        let code_font = v["codeFont"].as_str().filter(|&s| s != "IBM Plex Mono");''', '''        // Previous versions wrote their default names into `settings.json` even when untouched.
        let code_font = v["codeFont"].as_str().filter(|&s| !matches!(s, "IBM Plex Mono" | "OpenMono"));'''),
        ('terminal_font: v["terminalFont"].as_u64().map_or(3, |i| (i as usize).min(TERMINAL_FONTS.len() - 1)),', 'terminal_font: v["terminalFont"].as_u64().map_or(0, |i| if (i as usize) < TERMINAL_FONTS.len() { i as usize } else { 0 }),'),
        ("terminal_font: 3,", "terminal_font: 0,"),
    )
    lib.edit(
        "features/settings/src/pages/appearance.rs",
        ('const UI_DEFAULT: &str = "Inter";', f'const UI_DEFAULT: &str = "{UI}";'),
        ('const CODE_DEFAULT: &str = "OpenMono";', f'const CODE_DEFAULT: &str = "{code[0][0]}";'),
        ('const TERMINAL_DEFAULT: &str = "OpenMono";', 'const TERMINAL_DEFAULT: &str = "Commit Mono";'),
        ("s.terminal_font == 3)", "s.terminal_font == 0)"),
    )
    lib.edit(
        "features/terminal-surface/src/lib.rs",
        ('&["Commit Mono", "IBM Plex Mono", "SF Mono", "OpenMono"],\n    3,', '&["Commit Mono", "IBM Plex Mono", "SF Mono"],\n    0,'),
        ('''    "Kit's Ghostty Commit Mono face",
    "System IBM Plex Mono face (falls back to OpenMono)",
    "macOS SF Mono system face",
    "Desktop's bundled OpenMono with Nerd Fonts icons",
''', '''    "Commit Mono, with Nerd Fonts icons",
    "IBM Plex Mono if it is installed",
    "macOS's own SF Mono",
'''),
    )
    lib.edit(
        "features/terminal-surface/src/grid/metrics.rs",
        ('        3 => Family::Named("OpenMono, OpenMono Icons"),\n', ""),
        ('''        // OpenMono's font box (hhea 965 up, 220 down at 1000 UPM, `opencode#64797`), each side
        // rounded as the canvas reports it; another face keeps its line height.
        let ch = if choice == 3 {
            let px = style.size * scale;
            ((px * 0.965).round() + (px * 0.22).round()).max(1.0) / scale
        } else {
            style.line_px().max(style.size.ceil() + 2.0)
        };
''', "        let ch = style.line_px().max(style.size.ceil() + 2.0);\n"),
    )
    lib.edit("apps/desktop/src/plugin_host/services/session_peer.rs", ('{ "OpenMono" } else { "Inter" }', f'{{ "{code[0][1].split(",")[0]}" }} else {{ "{UI}" }}'))
    lib.edit("crates/opencode-ui/src/terminal_font.rs", ('"inter" => Some("Inter, ', '"hanken grotesk" => Some("Hanken Grotesk, '))
    lib.sweep(lib.rust(), r"CommitMono, OpenMono, OpenMono Icons", f"CommitMono, {ICONS}", 2, "terminal fonts")
    n = lib.sweep(lib.rust(), r'(?<=[", ])OpenMono, OpenMono Icons', f"CommitMono, {ICONS}", 8, "terminal fallbacks")
    lib.sweep(lib.rust("crates/session-view/examples"), r'\("Inter", "OpenMono"\)', f'("{UI}", "CommitMono")', 1, "the example's fonts")

    path = lib.ROOT / "THIRD_PARTY_NOTICES.md"
    text = lib.read(path)
    ours = f"- **{UI}** (`https://github.com/marcologous/hanken-grotesk`) — SIL Open Font License 1.1\n  - `{FONTS}/HankenGrotesk-LICENSE.txt`\n  - `Copyright 2021 The Hanken Grotesk Project Authors (https://github.com/marcologous/hanken-grotesk)`\n"
    ours += f"- **DM Mono** (`https://github.com/googlefonts/dm-mono`) — SIL Open Font License 1.1\n  - `{FONTS}/DMMono-LICENSE.txt`\n  - `Copyright 2020 The DM Mono Project Authors (https://www.github.com/googlefonts/dm-mono)`\n"
    text, a = re.subn(r"- \*\*Inter\*\* .*?\n(?=- \*\*OpenMono)", ours, text, flags=re.S)
    text, b = re.subn(r"- \*\*OpenMono\*\* — SIL Open Font License 1\.1\n  - The code and terminal font\. It is built on Iosevka\.\n  - `[^`]*`", f"- **Terminal icons** — SIL Open Font License 1.1\n  - Taken from a build of the font OpenMono.\n  - `{FONTS}/{ICONS}-LICENSE.txt`", text)
    text, c = re.subn(r"The terminal icons in OpenMono\.", "The icons themselves.", text)
    if (a, b, c) != (1, 1, 1):
        lib.stop("letters: the notices about fonts have another shape")
    lib.write(path, text)
    return f"{UI}, {code[0][0]}, {n} terminal fallbacks"
