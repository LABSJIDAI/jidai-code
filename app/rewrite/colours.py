"""Our night and day (face/colours.json) in the place of the release's own theme, which is then a theme like the others:
the release paints its own from colours written into the code. The orange variants of its brand go."""
import json
import re
from pathlib import Path

import lib

FACE = Path(__file__).resolve().parent.parent / "face"
NAME, ID, OLD = "jidai-code", "jidai", "oc-2"
MODES = {"light": "day", "dark": "night"}


def full(c):
    return c if len(c) == 9 else c + "ff"


def dump(path, data, indent=1):
    lib.write(path, json.dumps(data, ensure_ascii=False, indent=indent) + "\n")


def base(face):
    path = lib.ROOT / "apps/desktop/assets/theme.json"
    theme = json.loads(lib.read(path))
    theme["name"] = NAME
    for ramp, steps in face["ramps"].items():
        for step, colour in steps.items():
            if f"{ramp}-{step}" not in theme["palette"]:
                lib.stop(f"colours: no {ramp}-{step} in the release's palette")
            theme["palette"][f"{ramp}-{step}"] = full(colour)
    for mode, ours in MODES.items():
        for role, colour in face[ours].items():
            if role not in theme[mode]:
                lib.stop(f"colours: no role {role} in the release's theme")
            theme[mode][role] = full(colour)
    dump(path, theme)


def themes(face):
    path = lib.ROOT / "apps/desktop/assets/themes.json"
    known = json.loads(lib.read(path))
    ours = next(t for t in known if t["id"] == OLD)
    ours["id"], ours["name"] = ID, NAME
    for mode, name in MODES.items():
        role, code = face[name], face["code"][name]
        ours[mode].update({k: full(v) for k, v in code.items()})
        for token, colour in {
            "text-stronger": role["text-text-base"],
            "text-strong": role["text-text-base"],
            "text-base": role["text-text-muted"],
            "text-weak": role["text-text-faint"],
            "background-stronger": role["background-bg-layer-01"],
            "surface-raised-stronger-non-alpha": role["background-bg-layer-01"],
            "surface-raised-base-hover": role["background-bg-layer-03"],
            "icon-base": role["icon-icon-muted"],
            "icon-weak-base": role["icon-icon-faint"],
            "icon-warning-base": role["state-fg-warning"],
            "icon-interactive-base": role["background-bg-accent"],
        }.items():
            if token not in ours[mode]:
                lib.stop(f"colours: the release's own theme has no {token}")
            ours[mode][token] = full(colour)
    left = [t for t in known if t["id"] not in face["removed"]]
    if len(left) != len(known) - len(face["removed"]):
        lib.stop("colours: a theme that should go isn't there")
    dump(path, left, None)
    return left


def previews(face, known):
    """The small pictures in the theme picker, kept as one string of names with offsets into it."""
    path = lib.ROOT / "crates/opencode-ui/src/theme_swatch.rs"
    text = lib.read(path)
    rows = dict((i, bands) for bands, i in re.findall(r"    swatch\(\d+, \d+, (.*)\), // (\S+)", text))
    n, d = face["night"], face["day"]
    band = lambda r: "band({})".format(", ".join("0x" + c.strip("#") for c in (r["background-bg-deep"], r["background-bg-layer-01"], r["background-bg-layer-03"], r["text-text-base"], r["text-text-accent"])))
    rows[ID] = f"{band(n)}, {band(d)}"
    ids = sorted(t["id"] for t in known)
    if missing := [i for i in ids if i not in rows]:
        lib.stop(f"colours: no preview for {missing}")
    at, table = 0, []
    for i in ids:
        table.append(f"    swatch({at}, {len(i)}, {rows[i]}), // {i}")
        at += len(i)
    text, a = re.subn(r"(const BUNDLED_IDS: &str = concat!\(\n).*?\n\);", lambda m: m[1] + "".join(f'    "{i}",\n' for i in ids) + ");", text, flags=re.S)
    text, b = re.subn(r"const BUNDLED_SWATCHES: \[BundledSwatch; \d+\] = \[\n.*?\n\];", lambda m: f"const BUNDLED_SWATCHES: [BundledSwatch; {len(ids)}] = [\n" + "\n".join(table) + "\n];", text, flags=re.S)
    if (a, b) != (1, 1):
        lib.stop("colours: the previews' table has another shape")
    lib.write(path, text)


def code():
    for file in ("crates/opencode-ui/build.rs", "crates/opencode-ui/src/themes.rs"):
        lib.edit(file, (f': &str = "{OLD}";', f': &str = "{ID}";'))
    path = lib.ROOT / "crates/opencode-ui/build_themes.rs"
    text = lib.read(path)
    lib.write(path, text.replace(OLD, ID))
    lib.edit("crates/opencode-ui/src/themes/web.rs", ('    ("lucent-orng", "Lucent Orng"), ', "    "), (' ("orng", "Orng"),', ""))
    lib.edit("plugins/details/lists.js", (f'v1: id === "{OLD}"', "v1: false"))
    # Our theme goes by its own colours everywhere, as every other theme does.
    lib.edit(
        "crates/opencode-ui/src/palette.rs",
        ("(themed, success, danger, code_bg) = (theme > 0 && !fell_back,", "(themed, success, danger, code_bg) = (!fell_back,"),
        ("    k.c.border_focus = p.v2.border_focus;\n    if p.theme == 0 {\n        return k;\n    }\n", "    k.c.border_focus = p.v2.border_focus;\n"),
    )
    n = lib.sweep(lib.rust(), r"p\.dark && p\.theme == 0\b", "false", 5, "colours written for the release's own theme")
    lib.edit("features/connect/src/steps/auth.rs", ("if p.theme == 0 {", "if false {"))
    return n


def run():
    face = json.loads((FACE / "colours.json").read_text(encoding="utf-8"))
    base(face)
    known = themes(face)
    previews(face, known)
    code()
    return f"night and day, and {len(known) - 1} known themes"
