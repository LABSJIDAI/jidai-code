"""No gloss: a filled button is one even colour, as everything in the brand is. The release lights its buttons from above."""
import re

import lib
from lib import edit


def run():
    edit(
        "crates/opencode-ui/src/widgets.rs",
        ("    Button::new(label.clone())\n        .variant(variant)\n", "    Button::new(label.clone())\n        .variant(variant)\n        .skin_with(|skin| skin.sheen(None))\n"),
    )
    # The knob of a switch and the dot of a choice take their light from these two.
    edit(
        "crates/opencode-ui/src/palette.rs",
        ("    let v = &p.v2;\n    (c.bg_inverse,", "    (c.depth_top, c.depth_bottom) = (Color::TRANSPARENT, Color::TRANSPARENT);\n    let v = &p.v2;\n    (c.bg_inverse,"),
    )
    edit(
        "crates/session-view/src/dock/mod.rs",
        ("            let lit = if variant == Variant::Submit && p.dark { 0.6 } else { 0.2 };\n", ""),
        ("b.gradient(Color::WHITE.alpha(lit), Color::WHITE.alpha(0.0)).shadow(", "b.shadow("),
    )
    edit(
        "crates/session-view/src/dock/question/shared.rs",
        ("b.fill(p.bg_accent).gradient(Color::WHITE.alpha(0.2), Color::WHITE.alpha(0.0))", "b.fill(p.bg_accent)"),
        ("b.fill(p.bg_base).gradient(Color::WHITE.alpha(0.06), Color::WHITE.alpha(0.0))", "b.fill(p.bg_base)"),
    )
    edit(
        "crates/opencode-plugin-runtime/src/ui_nodes.rs",
        ("control.fill(c.bg_accent).gradient(k.light_on(0.2, c.bg_accent), k.light(0.0))", "control.fill(c.bg_accent)"),
    )
    edit("features/settings/src/pages/timeline.rs", (".gradient(p.bg_accent.mix(Color::WHITE, 0.2), p.bg_accent)", ".fill(p.bg_accent)"))
    edit("features/settings/src/pages/project/avatar.rs", ("        .gradient(Color::WHITE.alpha(0x29 as f32 / 255.0), Color::WHITE.alpha(0.0))\n", ""))
    # Whatever else a later release lights up is seen here.
    left = [str(p.relative_to(lib.ROOT)) for p in lib.rust("crates/session-view/src", "crates/opencode-ui/src", "crates/opencode-plugin-runtime/src", "features/settings/src") if re.search(r"\.gradient\((?:Color::WHITE|p\.bg_accent)", lib.read(p))]
    if left:
        lib.stop(f"screens/flat.py: gloss is left in {', '.join(left)}")
