"""The gecko behind the window, in the place of the Easter egg on the new-session page: its slot, its tick, its layer, and
the grounds that would hide it."""
import re
import shutil

import lib
from lib import edit

VIEW = "apps/desktop/src/shell/view"


def instead_of_the_egg():
    shutil.rmtree(lib.ROOT / "features/egg")
    (lib.ROOT / "apps/desktop/src/surfaces/egg.rs").unlink()
    edit("Cargo.toml", ('    "features/egg",\n', '    "features/gecko",\n'))
    # It asks the system whether the battery is being saved, through the same crates everything else does.
    workspace = lib.read(lib.ROOT / "Cargo.toml")
    found = re.search(r'(?m)^rune-mac = (\{ git = .*\})$', workspace)
    if not found:
        lib.stop("hooks/gecko.py: the workspace names rune's crates another way now")
    lib.write(lib.ROOT / "Cargo.toml", workspace.replace(found[0], f"{found[0]}\nrune-objc = {found[1]}"))
    # The egg was for the app alone. The gecko lives in the page a phone opens as well.
    edit("apps/desktop/Cargo.toml", ('opencode-feature-egg = { path = "../../features/egg" }\n', ""), ("[target.'cfg(not(target_arch = \"wasm32\"))'.dependencies]\nrune-drive", "[dependencies.jidai-gecko]\npath = \"../../features/gecko\"\n\n[target.'cfg(not(target_arch = \"wasm32\"))'.dependencies]\nrune-drive"))
    edit("apps/desktop/src/surfaces/mod.rs", ("pub mod egg;", "pub mod gecko;"))
    edit("apps/desktop/src/exports.rs", ("surfaces::{browser, egg, files, glitch,", "surfaces::{browser, files, gecko, glitch,"))
    edit("apps/desktop/src/kernel.rs", ("surfaces::egg::EggFeature", "surfaces::gecko::GeckoFeature"), ('appearance_poll.after("egg.poll");', 'appearance_poll.after("gecko.poll");'))
    edit("apps/desktop/src/shell/commands/order.rs", ("pub const EGG_PLAY: u16 = 520;\n", ""))
    # What a tick may skip while nothing asks for it.
    edit(
        "features/tick-cadence/src/skip_flags.rs",
        ("pub const SKIP_EGG_IDLE", "pub const SKIP_GECKO_IDLE"),
        ('"egg.poll" => SKIP_EGG_IDLE', '"gecko.poll" => SKIP_GECKO_IDLE'),
    )
    edit(
        "features/tick-cadence/src/cadence.rs",
        ("SKIP_DICTATION_IDLE, SKIP_EGG_IDLE,", "SKIP_DICTATION_IDLE, SKIP_GECKO_IDLE,"),
        ("pub egg: Gate,", "pub gecko: Gate,"),
        ("pub egg: bool,", "pub gecko: bool,"),
        ("(if self.egg { SKIP_EGG_IDLE }", "(if self.gecko { SKIP_GECKO_IDLE }"),
        ("advance_gate(&mut self.egg, a.egg, is_drag, SKIP_EGG_IDLE,", "advance_gate(&mut self.gecko, a.gecko, is_drag, SKIP_GECKO_IDLE,"),
    )
    edit(
        "apps/desktop/src/shell/tick_cadence/adapter.rs",
        ("""        #[cfg(not(target_arch = "wasm32"))]
        egg: slot_is(sl, &crate::egg::EGG, |e| e.live.is_some()) || crate::egg::sound::capturing(),
        #[cfg(target_arch = "wasm32")]
        egg: false,
""", "        gecko: crate::gecko::due(s),\n"),
    )
    edit(
        "apps/desktop/src/shell/tick_cadence/adapter/cert.rs",
        ("""    #[cfg(not(target_arch = "wasm32"))]
    let egg_cap = crate::egg::sound::capturing();
    #[cfg(target_arch = "wasm32")]
    let egg_cap = false;
""", "    let gecko_due = crate::gecko::due(s);\n"),
        ("(u32::from(egg_cap) << 10)", "(u32::from(gecko_due) << 10)"),
    )
    # Its slot changes with every step it takes, and nothing that is kept may depend on that.
    edit("apps/desktop/src/workspace/search/switcher.rs", ("slot_ver(app, &crate::egg::EGG),", "0,"))
    lib.sweep([lib.ROOT / f"{VIEW}/composer.rs"], r"if !super::draft::egg_live\((?:s|self)\) && ", "if ", 2, "the composer without the egg")


def new_session_page():
    path = lib.ROOT / f"{VIEW}/draft.rs"
    text, n = re.subn(r"(?:///[^\n]*\n)*pub\(super\) fn egg_live\(s: &App\) -> bool \{\n.*?\n\}\n+", "", lib.read(path), flags=re.S)
    if n != 1:
        lib.stop("hooks/gecko.py: the new-session page asks for the egg another way now")
    lib.write(path, text)
    edit(
        f"{VIEW}/draft.rs",
        ("let retained = !missing && !egg_live(s) && slot.is_some();", "let retained = !missing && slot.is_some();"),
        ("            s.kernel.slots.version(&crate::egg::EGG),\n", ""),
        ("    let egg = egg_live(s);\n", ""),
        ("let retained = !missing && !egg;", "let retained = !missing;"),
        ("        } else if !egg\n            && let Some(slot)", "        } else if let Some(slot)"),
        ("""        #[cfg(not(target_arch = "wasm32"))]
        {
            let composer = crate::egg::view::composer_part(s, primary);
            let composer = if egg { composer.paint_order(1) } else { composer };
            let tray = crate::egg::view::composer_part(s, location);
            let wrap = col()
                .key("draft-composer")
                .w_full()
                .mt(32.0)
                .gap(4.0)
                .child(composer)
                .child(tray)
                .children(crate::egg::view::front(s));
            crate::egg::view::composer_wrap(s, wrap)
        }
        #[cfg(target_arch = "wasm32")]
        col()""", "        col()"),
        (".child(crate::egg::view::wordmark(s, p, width, above_h.map(|a| 48.0 + a), p.dark))", '.child(row().key("wordmark").w_full().justify_center().child(rune_theme_opencode::mark::word((width * 0.4).clamp(200.0, 340.0), p.text, p.accent)))'),
        ("""    #[cfg(not(target_arch = "wasm32"))]
    let root = root.children(crate::egg::view::under(s).into_iter().flatten());
""", ""),
        ("""    let root = root
        .child(header)""", """    root
        .child(header)"""),
        ("""        .children(super::home::tip::new_session(s, p));
    #[cfg(not(target_arch = "wasm32"))]
    let root = root.children(crate::egg::view::over(s, p));
    root
""", """        .children(super::home::tip::new_session(s, p))
"""),
    )


def layer():
    path = lib.ROOT / "apps/desktop/src/shell/chrome/compositor.rs"
    text = lib.read(path)
    lib.write(path, text.replace("Easter egg (`egg::gpu`)", "gecko (`gecko::gpu`)").replace("EGG_YIELD", "GECKO_YIELD").replace("egg_", "gecko_").replace("had_egg", "had_gecko").replace("has_egg", "has_gecko"))
    edit(
        "apps/desktop/src/shell/chrome/compositor.rs",
        ("    egg: crate::egg::gpu::EggGpu,", "    gecko: crate::gecko::gpu::GeckoGpu,"),
        ("self.egg.draws_own()", "self.gecko.draws_own()"),
        ("""            use crate::egg::EggHost as _;
            let has_gecko = f.rt.state.egg().live.is_some()
                && f.effect_slots().any(|slot| crate::egg::gpu::is_mark(slot.mark));
""", """            let has_gecko = f.effect_slots().any(|slot| crate::gecko::gpu::is_mark(slot.mark));
"""),
        ("""            let (egg, gecko_blocking) = {
                use crate::egg::EggHost as _;
                let drew = self.egg.prepare(f);
                let live_active = drew || f.rt.state.egg().live.is_some();
                let blocking = live_active || self.had_gecko;
                self.had_gecko = live_active;
                (drew, blocking)
            };
            #[cfg(target_arch = "wasm32")]
            let (egg, gecko_blocking) = (false, false);
""", """            let (gecko, gecko_blocking) = {
                let drew = self.gecko.prepare(f);
                let blocking = self.gecko.changed() || drew != self.had_gecko;
                self.had_gecko = drew;
                (drew, blocking)
            };
            #[cfg(target_arch = "wasm32")]
            let (gecko, gecko_blocking) = (false, false);
"""),
        ("if !office && !egg {", "if !office && !gecko {"),
        ("            let egg = &mut self.egg;\n", "            let gecko = &mut self.gecko;\n"),
        ("if crate::egg::gpu::is_mark(site.mark) {\n                    egg.draw(", "if crate::gecko::gpu::is_mark(site.mark) {\n                    gecko.draw("),
        ("if self.egg.animating() {", "if self.gecko.animating() {"),
    )


def window():
    """Its slot is the first child of the window, and the window tells it what the person does."""
    edit(
        f"{VIEW}/mod.rs",
        ('col().key("window-column").w_full().h_full().child(body)', 'col().key("window-column").w_full().h_full().child(crate::gecko::under(s, p)).child(body)'),
        ("""        .on_key_preview(|s: &mut App, ev, tx| {
            let mut changed""", """        .on_key_preview(|s: &mut App, ev, tx| {
            jidai_gecko::GeckoHost::gecko(s).nudge();
            let mut changed"""),
        ("""        .on_any_press(|s: &mut App, _, at, tx| {
""", """        .on_any_press(|s: &mut App, _, at, tx| {
            jidai_gecko::GeckoHost::gecko(s).pressed([at.window_x, at.window_y]);
"""),
        ("""        .on_background_press(|s: &mut App| {
            let side =""", """        .on_background_press(|s: &mut App| {
            jidai_gecko::GeckoHost::gecko_mut(s).ground();
            let side ="""),
    )


def grounds():
    """The page's own colour is the window's, and lies under the field."""
    edit(f"{VIEW}/mod.rs", ("\n            .fill(p.bg_base).elevate(p.raised);", ";"))
    edit(f"{VIEW}/session.rs", ("            .corners([10.0, 10.0, 0.0, 0.0])\n            .fill(p.bg_base);", ";"))
    edit("crates/session-view/src/lib.rs", (".corners([10.0, 10.0, 0.0, 0.0]).fill(p.bg_base).child(hdr)", ".child(hdr)"))
    # Rows fade out at both ends of the conversation instead of going under a strip of colour.
    edit(
        "crates/session-view/src/jump/controls.rs",
        ("let top_fade = (fade_top && !landing).then(|| {", "let top_fade = false.then(|| {"),
        ("let bottom_fade = (edge > 0.0).then(|| {", "let bottom_fade = false.then(|| {"),
        (".clip_fade_linear(0.0, if landing { TOP_FADE_HEIGHT } else { 0.0 }, 0.0, 0.0)", ".clip_fade_linear(0.0, if fade_top || landing { TOP_FADE_HEIGHT } else { 0.0 }, 0.0, edge.max(0.0))"),
        ("        .w_full()\n        .fill(p.bg_base)\n        .clip_soft(0.0);\n    let fade = if top > 0.0 { fade.corners([10.0, 10.0, 0.0, 0.0]) } else { fade };\n", "        .w_full()\n        .clip_soft(0.0);\n"),
    )
    edit("crates/session-view/src/turns/view.rs", ("(None, trigger.fill(p.bg_base))", "(None, trigger)"))
    # The side panel stands on the same ground.
    edit("features/panels/src/view/region/frame.rs", ("        .radius(CARD_RADIUS)\n        .fill(p.bg_base)\n        .elevate(p.raised)\n", ""))


def in_a_browser():
    """The release leaves its animal out of the page in a browser. Ours is drawn there as well, wherever the browser lends the graphics chip."""
    path = lib.ROOT / "apps/desktop/src/shell/chrome/compositor.rs"
    text = lib.read(path)
    only = '#[cfg(not(target_arch = "wasm32"))]\n'
    for line, times in (
        ("    gecko: crate::gecko::gpu::GeckoGpu,", 1), ("    had_gecko: bool,", 1), ("        if self.gecko.draws_own() {", 1), ("        if self.gecko.animating() {", 1),
        ("            let (gecko, gecko_blocking) = {", 1), ("            let gecko = &mut self.gecko;", 1), ("                if crate::gecko::gpu::is_mark(site.mark) {", 1),
    ):
        pad = line[: len(line) - len(line.lstrip())]
        old = f"{pad}{only}{line}"
        if text.count(old) != times:
            lib.stop(f"hooks/gecko.py: drawn another way now: {line.strip()}")
        text = text.replace(old, line)
    for old, new in (
        ('        #[cfg(any(feature = "office", not(target_arch = "wasm32")))]\n        {\n', "        {\n"),
        ('            #[cfg(target_arch = "wasm32")]\n            let (gecko, gecko_blocking) = (false, false);\n', ""),
        ('        #[cfg(all(not(feature = "office"), target_arch = "wasm32"))]\n        f.draw_ui();\n', ""),
    ):
        if text.count(old) != 1:
            lib.stop(f"hooks/gecko.py: drawn another way now: {old.strip()}")
        text = text.replace(old, new)
    lib.write(path, text)


def run():
    instead_of_the_egg()
    new_session_page()
    layer()
    window()
    grounds()
    in_a_browser()
