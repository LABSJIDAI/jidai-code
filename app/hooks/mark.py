"""Our footprint and word where the release draws its own block letters."""
import re

import lib
from lib import edit


def run():
    path = lib.ROOT / "apps/desktop/src/workspace/servers/connect_screen/view.rs"
    text, n = re.subn(
        r"/// 160 pt OpenCode wordmark matching[^\n]*\nfn brand_wordmark\(p: &Pal\) -> El \{.*?\n\}\n",
        "fn brand_wordmark(p: &Pal) -> El {\n    row().w_full().justify_center().mb(24.0).child(rune_theme_opencode::mark::word(200.0, p.text, p.accent))\n}\n",
        lib.read(path),
        flags=re.S,
    )
    if n != 1:
        lib.stop("hooks/mark.py: the connect screen draws its word mark another way now")
    lib.write(path, text)

    path = lib.ROOT / "apps/desktop/src/shell/view/splash.rs"
    text, n = re.subn(r"const WORDMARK_PATHS: \[&str; 8\] = \[.*?\];", 'const WORDMARK_PATHS: [&str; 8] = [""; 8];', lib.read(path), flags=re.S)
    if n != 1:
        lib.stop("hooks/mark.py: the splash draws its word mark another way now")
    lib.write(path, text)
    edit(
        "apps/desktop/src/shell/view/splash.rs",
        ("                canvas(wordmark_shape(stroke, progress))\n", "                rune_theme_opencode::mark::word((mark_w * 0.6).clamp(200.0, 340.0), p.text.alpha(progress), stroke)\n"),
        ("                    .absolute(mark_x, mark_y)\n                    .size(mark_w, mark_h)\n", "                    .absolute(mark_x + (mark_w - (mark_w * 0.6).clamp(200.0, 340.0)) / 2.0, mark_y)\n"),
        ("let stroke = p.icon_faint.alpha(p.icon_faint.a * 0.5);", "let stroke = p.accent.alpha(progress);"),
    )
    # The provider that stands for OpenCode's own services goes in a later part. Its mark goes now.
    path = lib.ROOT / "crates/opencode-ui/src/widgets.rs"
    text, n = re.subn(r'(name: "opencode-logo",\n    view: )16\.0(,\n    body: r#").*?("#,)', r'\g<1>16.0\g<2><circle cx="8" cy="8" r="5" fill="currentColor"/>\g<3>', lib.read(path), flags=re.S)
    if n != 1:
        lib.stop("hooks/mark.py: the logo in widgets.rs moved")
    lib.write(path, text)
