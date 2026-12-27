"""Names and headings are read before anything else, and stand on dots: they are semibold, and the larger ones larger. Last of the
screens, so that it also reaches what they wrote."""
import lib
from lib import edit


def run():
    edit("features/settings/src/pages/mod.rs", ("pub const TITLE: TextStyle = TextStyle::new(15.0, 640.0).lh(20.0);", "pub const TITLE: TextStyle = TextStyle::new(28.0, 600.0).lh(36.0).tracking(-0.7);"), ("pub const DESCRIPTION: TextStyle = TextStyle::new(13.0, 440.0).lh(24.0);", "pub const DESCRIPTION: TextStyle = TextStyle::new(15.0, 440.0).lh(23.0);"), ("pub const NAME: TextStyle = TextStyle::new(13.0, 530.0).lh(16.0);", "pub const NAME: TextStyle = TextStyle::new(16.0, 600.0).lh(22.0).tracking(-0.15);"))
    edit("crates/opencode-ui/src/dialog.rs", ("pub const TITLE: TextStyle = TextStyle::new(15.0, 530.0).lh(20.0).tracking(-0.13);", "pub const TITLE: TextStyle = TextStyle::new(18.0, 600.0).lh(24.0).tracking(-0.25);"))
    for file in ("features/connect/src/welcome.rs", "features/connect/src/usage_limit.rs"):
        edit(file, ("const TITLE: TextStyle = TextStyle::new(20.0, 530.0).lh(28.0).tracking(-0.3);", "const TITLE: TextStyle = TextStyle::new(30.0, 600.0).lh(38.0).tracking(-0.8);"))
    edit("features/automations/src/parts.rs", ("const TITLE: TextStyle = TextStyle::new(15.0, 560.0).lh(20.0).tracking(-0.13);", "const TITLE: TextStyle = TextStyle::new(20.0, 600.0).lh(26.0).tracking(-0.35);"))
    n = lib.sweep(lib.rust(), r"(TextStyle::new\(\d+\.\d+, )(?:510|530|540|560)\.0\)", r"\g<1>600.0)", 60, "names in a medium weight")
    return n
