"""The page a browser shows when a sign-in has come back: our mark, our colours, and the state as a toe instead of a round sign."""
import re
from pathlib import Path

import lib
from lib import edit

FACE = Path(__file__).resolve().parents[2] / "face"
FILE = "core/src/oauth/page.ts"
NIGHT = dict(bg="#090c0f", card="#12181c", strong="#edf1f3", base="#98a5ac", weak="#98a5ac", line="#2a343b", rest="#262e34", accent="#7f9ff7", spot="#ff8a4a", box="#090c0f")
DAY = dict(bg="#f4f6f5", card="#ffffff", strong="#0b0f12", base="#55626a", weak="#55626a", line="#d3dadb", rest="#cdd5d6", accent="#2f57d6", spot="#c23f00", box="#f4f6f5")


def variables(c):
    pairs = [
        ("bg", c["bg"]), ("card", c["card"]), ("text-strong", c["strong"]), ("text-base", c["base"]), ("text-weak", c["weak"]),
        ("border-weak", c["line"]), ("icon-strong", c["strong"]), ("icon-base", c["base"]), ("icon-weak", c["rest"]),
        ("success", c["accent"]), ("error", c["spot"]), ("accent", c["accent"]), ("detail-bg", c["box"]), ("detail-border", c["line"]), ("shadow", "none"),
    ]
    return "`" + "".join(f"\n    --oc-{k}: {v};" for k, v in pairs) + "`"


def lockup():
    """The footprint and the word (face/logo.svg), in the page's own colours."""
    svg = (FACE / "logo.svg").read_text(encoding="utf-8").strip()
    for colour, name in (("#7F9FF7", "accent"), ("#EDF1F3", "icon-strong")):
        if colour not in svg:
            lib.stop(f"engine/hooks/page.py: face/logo.svg has no {colour}")
        svg = svg.replace(colour, f"var(--oc-{name})")
    return svg.replace("<svg ", '<svg class="wordmark" ', 1)


def toe(third, spin=False):
    """Three dots growing in line. `third` is how the last one stands."""
    last = {
        "good": '<circle cx="35" cy="14" r="6" fill="currentColor"/>',
        "out": '<circle cx="35" cy="21" r="6" fill="var(--oc-error)"/>',
        "open": '<circle cx="35" cy="14" r="5" stroke="currentColor" stroke-width="2"/>',
    }[third]
    return f'<svg{" class=" + chr(34) + "spinner" + chr(34) if spin else ""} width="46" height="28" viewBox="0 0 46 28" fill="none"><circle cx="7" cy="14" r="2.4" fill="currentColor"/><circle cx="18" cy="14" r="4" fill="currentColor"/>{last}</svg>'


def run():
    path = lib.ROOT / FILE
    text = lib.read(path)

    def swap(pattern, new, what):
        nonlocal text
        text, n = re.subn(pattern, lambda _: new, text, flags=re.S)
        if n != 1:
            lib.stop(f"engine/hooks/page.py: {what} is not where it was in {FILE}")

    swap(r"const LIGHT_VARS = `.*?`", "const LIGHT_VARS = " + variables(DAY), "the colours by day")
    swap(r"const DARK_VARS = `.*?`", "const DARK_VARS = " + variables(NIGHT), "the colours by night")
    swap(r"// OpenCode wordmark[^\n]*\nconst WORDMARK = `.*?`", f"const WORDMARK = `{lockup()}`", "the word mark")
    for name, new in (("SPINNER", toe("open", True)), ("CHECK", toe("good")), ("CROSS", toe("out")), ("DASH", toe("open"))):
        swap(rf"const ICON_{name} = `.*?`", f"const ICON_{name} = `{new}`", f"the sign {name}")
    lib.write(path, text)
    edit(
        FILE,
        ("    border-radius: 14px;\n", "    border-radius: 18px;\n"),
        ("    border-radius: 8px;\n", "    border-radius: 10px;\n"),
        (".brand svg { height: 19px; width: auto; }", ".brand svg { height: 34px; width: auto; }"),
        (".spinner { animation: oc-spin 0.8s linear infinite; transform-origin: center; }\n  @keyframes oc-spin { to { transform: rotate(360deg); } }", ".spinner circle { animation: oc-step 1.2s ease-in-out infinite; }\n  .spinner circle:nth-child(2) { animation-delay: .15s; }\n  .spinner circle:nth-child(3) { animation-delay: .3s; }\n  @keyframes oc-step { 0%, 60%, 100% { opacity: .35; } 30% { opacity: 1; } }\n  @media (prefers-reduced-motion: reduce) { .spinner circle { animation: none; } }"),
        ("font-weight: 500; line-height: 1.3; letter-spacing: -0.012em;", "font-weight: 600; line-height: 1.3; letter-spacing: -0.012em;"),
        ("// The visual language mirrors the OpenCode app: the design tokens are a curated\n// subset of the OC-2 semantic tokens in `packages/ui/src/styles/theme.css`, and\n// the wordmark is the same geometry as `packages/ui/src/components/logo.tsx`.\n// Keep this file in sync with those sources when the brand changes.", "// Colours and mark are jidai-code's (app/engine/hooks/page.py)."),
    )
