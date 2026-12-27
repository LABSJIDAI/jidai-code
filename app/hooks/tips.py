"""The release's tips advertise its makers' other products. Ours say what this app can do, one a day at most, and the button shows it."""
import re

import lib
from lib import cut, edit

QUEUE = "features/tips/src/queue.rs"
HOST = "apps/desktop/src/workspace/lifecycle/tips.rs"
TIPS = [("Promises", "promises"), ("Map", "map"), ("Notebook", "notebook"), ("Gecko", "gecko")]


def each(what):
    return "".join(f'            Tip::{name} => opencode_i18n::t!("rune.tips.{id}.{what}"),\n' for name, id in TIPS)


def run():
    edit(
        QUEUE,
        ("    Browse,\n    Hex,\n    Mobile,\n}", "".join(f"    {name},\n" for name, _ in TIPS) + "}"),
        ("pub const TIPS: [Tip; 3] = [Tip::Browse, Tip::Hex, Tip::Mobile];", f"pub const TIPS: [Tip; {len(TIPS)}] = [{', '.join('Tip::' + n for n, _ in TIPS)}];"),
        ('            Tip::Browse => "browse",\n            Tip::Hex => "hex",\n            Tip::Mobile => "mobile",\n', "".join(f'            Tip::{name} => "{id}",\n' for name, id in TIPS)),
        ("""            Tip::Browse => opencode_i18n::t!("tips.browse.title"),
            Tip::Hex => opencode_i18n::t!("tips.hex.title"),
            Tip::Mobile => opencode_i18n::t!("rune.tips.mobile.title"),
""", each("title")),
        ("""            Tip::Browse => opencode_i18n::t!("tips.browse.description"),
            Tip::Hex => opencode_i18n::t!("tips.hex.description"),
            Tip::Mobile => opencode_i18n::t!("rune.tips.mobile.description"),
""", each("description")),
        ("""            Tip::Browse | Tip::Mobile => opencode_i18n::t!("tips.browse.install"),
            Tip::Hex => opencode_i18n::t!("tips.hex.install"),
""", """            Tip::Gecko => opencode_i18n::t!("rune.tips.done"),
            _ => opencode_i18n::t!("rune.tips.show"),
"""),
        # Nothing has to be looked up on the computer before one is shown.
        ("            let check_hex = !poll.touch && poll.hex_installed.is_none();\n", "            let check_hex = false;\n"),
        ("            if selected != Some(Tip::Browse) && !poll.touch && poll.hex_installed.is_none() {\n                return effects;\n            }\n", ""),
        ("            // A dismissed Browse tip can leave Mobile next while the higher-priority Hex check is pending.\n", ""),
    )
    cut(QUEUE, "    /// What its button opens.\n    pub fn url(self)", "    /// Desktop has no local install check", """    /// The command of our panel that its button runs.
    pub fn shows(self) -> Option<&'static str> {
        match self {
            Tip::Promises => Some("jidai-code.must-do"),
            Tip::Map => Some("jidai-code.map"),
            Tip::Notebook => Some("jidai-code.notebook"),
            Tip::Gecko => None,
        }
    }

""")
    cut(QUEUE, "    /// Desktop has no local install check", "/// `model.ts` `History`", """    /// The gecko's only while there is one.
    fn applies(self, installed: &Installed) -> bool {
        self != Tip::Gecko || !installed.touch
    }
}

""")
    edit(
        "features/tips/src/lib.rs",
        ("    fn open_tip_target(&mut self, tip: Tip, tx: &mut Tx) {\n        harness_log::open_url(tx, tip.url());\n    }", "    fn open_tip_target(&mut self, tip: Tip, tx: &mut Tx);"),
        ("    /// Whether the pointer cannot hover (`(hover: none)` in `packages/app/src/tips/model.ts`, #64583).\n", "    /// Whether the gecko is off, and its tip with it.\n"),
    )
    edit(
        HOST,
        ("        !self.plugins.window_blurred.get() && self.toast.stack.page() == rune_kit::ToastPage::Shown\n", """        // In a conversation, where what a tip speaks of can be shown.
        matches!(rune::Tracked::untracked(&self.route), crate::Route::Session { .. })
            && !self.plugins.window_blurred.get()
            && self.toast.stack.page() == rune_kit::ToastPage::Shown
"""),
        ("        session_view::style::hover_none()\n", "        self.settings.gecko == opencode_feature_settings::types::Gecko::Off\n"),
        ("    fn dismiss_toast(&mut self, id: u64) {\n        crate::status_toast::dismiss_id(self, id);\n    }\n", """    fn dismiss_toast(&mut self, id: u64) {
        crate::status_toast::dismiss_id(self, id);
    }

    fn open_tip_target(&mut self, tip: Tip, tx: &mut Tx) {
        if let Some(command) = tip.shows() {
            crate::plugin_host::run_command(self, command, tx);
        }
    }
"""),
        ("""    ("tip-browse", |s| force_scene(s, Tip::Browse)),
    ("tip-hex", |s| force_scene(s, Tip::Hex)),
    ("tip-mobile", |s| force_scene(s, Tip::Mobile)),
""", "".join(f'    ("tip-{id}", |s| force_scene(s, Tip::{name})),\n' for name, id in TIPS)),
    )
    left = re.findall(r"Tip::(?:Browse|Hex|Mobile)\b", lib.read(lib.ROOT / QUEUE) + lib.read(lib.ROOT / HOST))
    if left:
        lib.stop(f"hooks/tips.py: {', '.join(sorted(set(left)))} still stand in the tips")
