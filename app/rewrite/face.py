"""The outside package that holds the app's icons, type sizes, corners and shadows, taken into the workspace and given our
own. Its name stays, because some thirty packages know it by that name and nobody else ever meets it."""
import json
import os
import re
import shutil
from pathlib import Path

import lib
from colours import full

FACE = Path(__file__).resolve().parent.parent / "face"
KEEP = {"mcp", "github", "discord"}  # other makers' marks
DOT = 0.5  # of the distance between two dots: they just touch, as beads do


def upstream():
    line = re.search(r'^rune-theme-opencode = \{ git = "[^"]+", rev = "(\w{7})\w*" \}$', (lib.ROOT / "Cargo.toml").read_text(encoding="utf-8"), re.M)
    if not line:
        lib.stop("face: the icon package is not where it used to be in Cargo.toml")
    found = list(Path(os.environ.get("CARGO_HOME", Path.home() / "Library/Caches/jidai-code-build/cargo")).glob(f"git/checkouts/rune-*/{line[1]}/themes/opencode"))
    if not found:
        lib.stop("face: the icon package isn't fetched yet: run `cargo fetch` in the release's packages/desktop")
    return line[0], found[0]


def drawings():
    """name → its seven rows"""
    out = {}
    for block in (FACE / "icons.txt").read_text(encoding="utf-8").split("\n\n")[1:]:
        names, *rows = block.strip().split("\n")
        if len(rows) != 7 or any(len(r) != 7 or set(r) - set("#.") for r in rows):
            lib.stop(f"icons.txt: {names} is not seven by seven")
        out.update(dict.fromkeys(names.split(), rows))
    return out


def number(v):
    return f"{v:.3f}".rstrip("0").rstrip(".")


def dots(rows, view):
    """One path of round dots. `view` is the size the icon was drawn at, which the app goes by."""
    step = view / 7
    r = step * DOT
    path = ""
    for j, row in enumerate(rows):
        for i, c in enumerate(row):
            if c == "#":
                x, y = (i + 0.5) * step, (j + 0.5) * step
                path += f"M{number(x - r)} {number(y)}a{number(r)} {number(r)} 0 1 0 {number(2 * r)} 0a{number(r)} {number(r)} 0 1 0 -{number(2 * r)} 0Z"
    return f'<path d="{path}" fill="currentColor"/>'


def icons(folder):
    path, ours = folder / "src/icons.rs", drawings()
    text = lib.read(path)
    missing = []

    def one(m):
        if m[1] in KEEP:
            return m[0]
        if m[1] not in ours:
            missing.append(m[1])
            return m[0]
        return f'Icon {{ name: "{m[1]}", view: {m[2]}, body: r#"{dots(ours[m[1]], float(m[2]))}"# }}'

    text, n = re.subn(r'Icon \{ name: "([a-z0-9-]+)", view: ([0-9.]+), body: r#"(.*?)"# \}', one, text, flags=re.S)
    # Some are written as another icon under a second name.
    text, k = re.subn(r'Icon \{ name: "([a-z0-9-]+)", \.\.([A-Z0-9_]+) \}', lambda m: m[0], text)
    if missing:
        lib.stop(f"face: no drawing for {', '.join(missing)}")
    lib.write(path, text)
    return n + k


ICON = r'(Icon\s*\{\s*name:\s*"([^"]+)",\s*view:\s*([0-9.]+),\s*body:\s*)(?:r(#+)".*?"\4|"(?:[^"\\]|\\.)*"|[A-Z_]+)'


def single_files(ours):
    """Icons drawn where they are used, in the app's own source and in its built-in plugins."""
    n = 0

    def one(m):
        nonlocal n
        if m[2] not in ours:
            return m[0]
        n += 1
        return f'{m[1]}r#"{dots(ours[m[2]], float(m[3]))}"#'

    for path in lib.rust():
        if "crates/face" in path.as_posix():
            continue
        text = lib.read(path)
        after = re.sub(ICON, one, text, flags=re.S)
        if after != text:
            lib.write(path, after)
    for path in (lib.ROOT / "plugins").glob("*/icons/*.svg"):
        if path.stem in ours:
            n += 1
            lib.write(path, svg(ours[path.stem]))
    if n < 100:
        lib.stop(f"face: {n} icons in files of their own, at least 100 expected")
    return n


def svg(rows, view=16):
    return f'<svg viewBox="0 0 {view} {view}" width="{view}" height="{view}">{dots(rows, view)}</svg>\n'


def circle(x, y, r):
    return f"M{number(x - r)} {number(y)}a{number(r)} {number(r)} 0 1 0 {number(2 * r)} 0a{number(r)} {number(r)} 0 1 0 -{number(2 * r)} 0Z"


def shapes(folder):
    """The mark and the word (face/mark.json) as icons, for src/mark.rs."""
    mark = json.loads((FACE / "mark.json").read_text(encoding="utf-8"))
    text = "//! Made from app/face/mark.json.\nuse rune::Icon;\n"
    add = lambda const, view, body: f'pub static {const}: Icon = Icon {{ name: "jidai-{const.lower().replace("_", "-")}", view: {view:.1f}, body: r#"{body}"# }};\n'
    for const, key in (("FOOTPRINT", "big"), ("FOOTPRINT_SMALL", "small")):
        dots = mark[key]
        x0, x1 = min(x - r for x, _, r in dots), max(x + r for x, _, r in dots)
        y0, y1 = min(y - r for _, y, r in dots), max(y + r for _, y, r in dots)
        view = max(x1 - x0, y1 - y0)
        dx, dy = (view - x0 - x1) / 2, (view - y0 - y1) / 2
        text += add(const, view, f'<path d="{"".join(circle(x + dx, y + dy, r) for x, y, r in dots)}" fill="currentColor"/>')
    word = mark["word"]
    view = word["w"] + 8
    move = f'<g transform="translate(4 {number(view / 2 + 54)})">'
    dots = [circle(*d) for d in word["dots"]]
    text += add("WORD", view, f'{move}<path d="{word["d"]}" fill="none" stroke="currentColor" stroke-width="21" stroke-linejoin="round"/><path d="{"".join(dots[:3])}" fill="currentColor"/></g>')
    text += add("WORD_TOE", view, f'{move}<path d="{"".join(dots[3:])}" fill="currentColor"/></g>')
    (folder / "src/shapes.rs").write_text(text, encoding="utf-8")


def loaders():
    """Whatever turns while something is under way becomes the footprint."""
    n = lib.sweep([p for p in lib.rust() if "crates/face" not in p.as_posix()], r"\b(?:rune_kit::)?Loader::new\(\)", "rune_theme_opencode::mark::Loader::new()", 38, "loaders")
    for path in lib.rust():
        text = lib.read(path)
        if "mark::Loader::new()" in text and not re.search(r"(?<!mark::)\bLoader::", text):
            after = re.sub(r"(use rune_kit::(?:\w+::)*\{[^;]*?)\bLoader,\s*", r"\1", text)
            after = re.sub(r"(use rune_kit::(?:\w+::)*\{[^;]*?),\s*Loader(\s*\})", r"\1\2", after)
            after = re.sub(r"(?m)^\s*use rune_kit::Loader;\n", "", after)
            if after != text:
                lib.write(path, after)
    lib.edit(
        "crates/opencode-ui/src/style.rs",
        ("""    let s = rune_kit::Spinner::new().size(size).color(busy_ink(k));
    (if settled_software() { s.fps(8.0) } else { s }).build(k).key("ring")
""", """    rune_theme_opencode::mark::Loader::new().size(size).build(k).key("ring")
"""),
        ("""    let color = if k.dark { k.c.icon_base } else { busy_ink(k) };
    if settled_software() { static_ring(size, color) } else { rune_kit::Spinner::new().size(size).color(color).build(k).key("ring") }
""", """    busy_glyph(k, size)
"""),
    )
    return n


def glyphs(folder, ours):
    """The kit's own controls (checkboxes, menus, fields) take theirs from here."""
    more = {"CHEVRON_UP": "chevron-up", "TRIANGLE": "oc-menu-sub-triangle"}
    text = "//! Drawings the release's catalogue has no name for.\nuse rune::Icon;\n"
    for const, name in more.items():
        text += f'pub static {const}: Icon = Icon {{ name: "{name}", view: 16.0, body: r#"{dots(ours[name], 16.0)}"# }};\n'
    (folder / "src/more.rs").write_text(text, encoding="utf-8")
    lib.edit(
        "crates/face/src/lib.rs",
        ("mod pack;\n", "pub mod mark;\nmod more;\nmod pack;\nmod shapes;\n"),
        ("    close: &icons::CLOSE,\n    ..glyphs::DEFAULT\n", """    close: &icons::CLOSE,
    check: &icons::CHECK,
    check_small: &icons::CHECK_SMALL,
    chevron_down: &icons::CHEVRON_DOWN,
    chevron_up: &more::CHEVRON_UP,
    caret_right: &more::TRIANGLE,
    triangle_right: &more::TRIANGLE,
    lock: &icons::LOCK,
    eye: &icons::EYE,
    eye_off: &icons::OUTLINE_EYE_SLASH,
    dash: &icons::DASH,
    ..glyphs::DEFAULT
"""),
    )


def colours(folder):
    """What the kit takes from this package and not from the app's theme: a few old names and the shadows."""
    face = json.loads((FACE / "colours.json").read_text(encoding="utf-8"))
    path = folder / "assets/theme.json"
    theme = json.loads(lib.read(path))
    for mode, name in (("light", "day"), ("dark", "night")):
        role, tokens = face[name], theme[mode]
        for key, colour in role.items():
            if f"v2-{key}" in tokens:
                tokens[f"v2-{key}"] = full(colour)
        for ramp, steps in face["ramps"].items():
            for step, colour in steps.items():
                if f"v2-{ramp}-{step}" in tokens:
                    tokens[f"v2-{ramp}-{step}"] = full(colour)
        old = {
            "background-base": "background-bg-base", "surface-base": "background-bg-layer-02", "surface-weak": "background-bg-layer-01",
            "surface-raised-base": "background-bg-layer-02", "surface-raised-base-hover": "background-bg-layer-03",
            "surface-raised-stronger-non-alpha": "background-bg-layer-01", "surface-float-base": "background-bg-inverse",
            "border-base": "border-border-base", "border-weak-base": "border-border-muted", "border-hover": "border-border-strong",
            "border-active": "border-border-focus", "text-base": "text-text-muted", "text-strong": "text-text-base", "text-weak": "text-text-faint",
            "icon-base": "icon-icon-muted", "icon-strong-base": "icon-icon-base", "icon-info-active": "state-fg-info",
            "icon-success-active": "state-fg-success", "icon-warning-active": "state-fg-warning",
        }
        for key, ours in old.items():
            if key not in tokens:
                lib.stop(f"face: the icon package's colours have no {key}")
            tokens[key] = full(role[ours])
        ring = role["border-border-base"]
        # What floats has one soft shadow and a line round it. What lies flat has the line.
        dark = mode == "dark"
        soft = lambda y, blur: f"#000000{'66' if dark else '1a'} 0px {y}px {blur}px 0px"
        line = f"{full(ring)} 0px 0px 0px 1px"
        none = "#00000000 0px 0px 0px 0px"
        for key, value in {
            "v2-elevation-raised": [none, line, none],
            "v2-elevation-floating": [none, line, soft(6, 22)],
            "v2-elevation-overlay": [none, line, soft(16, 48)],
            "v2-elevation-input": [none, line, none],
            "v2-elevation-button-neutral": [none, line, none],
            "v2-elevation-button-contrast": [none, none, none],
        }.items():
            if key not in theme["shadows"][mode]:
                lib.stop(f"face: the icon package has no shadow {key}")
            theme["shadows"][mode][key] = ", ".join(value)
    lib.write(path, json.dumps(theme, ensure_ascii=False, indent=1) + "\n")


def run():
    line, source = upstream()
    folder = lib.ROOT / "crates/face"
    shutil.copytree(source, folder, dirs_exist_ok=True, ignore=shutil.ignore_patterns("tools", "tests.rs", "rustfmt.toml"))
    (folder / "Cargo.toml").write_text(
        '''[package]
name = "rune-theme-opencode"
version = "0.0.1"
edition.workspace = true
license.workspace = true
description = "jidai-code's icons, type sizes, corners and shadows, on the base of Rune's OpenCode theme (MIT)."

[lib]
test = false
doctest = false

[features]
slim-web-icons = []

[dependencies]
rune.workspace = true
rune-json.workspace = true
rune-kit.workspace = true
''',
        encoding="utf-8",
    )
    shutil.copy(source.parent.parent / "LICENSE", folder / "LICENSE")
    lib.edit("Cargo.toml", (line, 'rune-theme-opencode = { path = "crates/face" }'), ('    "crates/browser-pane",\n', '    "crates/browser-pane",\n    "crates/face",\n'))
    for path in (folder / "src").rglob("*.rs"):
        text = lib.read(path)
        lib.write(path, text.replace("rune_kit_core", "rune_kit"))
    colours(folder)
    lib.edit(
        "crates/face/src/lib.rs",
        ("radius: Radius { xs: 2.0, sm: 4.0, md: 6.0, lg: 8.0, xl: 10.0 }", "radius: Radius { xs: 3.0, sm: 6.0, md: 9.0, lg: 11.0, xl: 14.0 }"),
        # Hanken Grotesk is a little smaller to the eye than the letters these sizes were made for, and needs no tightening.
        ("ui: inter(13.0, 440.0, 20.0, -0.04)", "ui: inter(13.5, 440.0, 20.0, 0.0)"),
        ("ui_medium: inter(13.0, 530.0, 20.0, -0.04)", "ui_medium: inter(13.5, 530.0, 20.0, 0.0)"),
        ("ui_compact: inter(13.0, 440.0, 16.0, -0.04)", "ui_compact: inter(13.5, 440.0, 16.0, 0.0)"),
        ("small: inter(11.0, 440.0, 12.0, 0.05)", "small: inter(11.5, 440.0, 12.0, 0.05)"),
        ("small_medium: inter(11.0, 530.0, 12.0, 0.05)", "small_medium: inter(11.5, 530.0, 12.0, 0.05)"),
    )
    ours = drawings()
    glyphs(folder, ours)
    shapes(folder)
    n = loaders()
    return f"{icons(folder)} icons in the catalogue, {single_files(ours)} in files of their own, {n} loaders"
