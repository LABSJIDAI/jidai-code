"""Corners. One table for every place that sets one, and the composer and what floats by name."""
import re

import lib

TABLE = {"2.0": "3.0", "2.5": "3.0", "3.0": "4.0", "3.5": "5.0", "4.0": "6.0", "5.0": "7.0", "6.0": "9.0", "7.0": "10.0", "8.0": "11.0", "9.0": "12.0", "10.0": "14.0", "12.0": "16.0"}
NUMBER = r"(?<![\d.])(2\.0|2\.5|3\.0|3\.5|4\.0|5\.0|6\.0|7\.0|8\.0|9\.0|10\.0|12\.0)(?![\d.])"


def grow(text):
    return re.sub(NUMBER, lambda m: TABLE[m[1]], text)


def run():
    files = [p for p in lib.rust() if "crates/face" not in p.as_posix() and "/stories/" not in p.as_posix()]
    n = lib.sweep(files, r"\.(?:radius|corners|clip_corners|clip_radius)\([^()]*(?:\([^()]*\)[^()]*)*\)", lambda m: grow(m[0]), 600, "corners")
    n += lib.sweep(files, r"\b(?:const [A-Z_]*RADIUS[A-Z_]*: f32 = |(?:row_)?radius: )\d+\.\d+", lambda m: grow(m[0]), 20, "corners with a name")
    lib.edit("crates/opencode-ui/src/style.rs", ("pub const COMPOSER_RADIUS: f32 = 14.0;", "pub const COMPOSER_RADIUS: f32 = 18.0;"))
    scripts = sorted((lib.ROOT / "plugins").glob("*/*.js"))
    n += lib.sweep(scripts, r"\bradius: \d+\b", lambda m: re.sub(r"\d+", lambda d: str({2: 3, 3: 4, 4: 6, 5: 7, 6: 9, 8: 11, 10: 14, 12: 16}.get(int(d[0]), int(d[0]))), m[0]), 20, "corners in the plugins")
    return f"{n} places"
