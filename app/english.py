"""Leaves the app one language, English. The release brings sixty-two more, which would have to be kept right with every change of ours.
How a date and a time are written is another matter: that goes by the place somebody is in, and stands in own/crates/opencode-i18n/src/place.rs."""
import json

import lib

LOCALES = "crates/opencode-i18n/locales"
LANGUAGE = "apps/desktop/src/shell/appearance/language.rs"
GENERAL = "features/settings/src/pages/general.rs"


def texts():
    n = 0
    for folder in [lib.ROOT / LOCALES, *(lib.ROOT / "plugins").glob("*/locales")]:
        for file in folder.rglob("*.json"):
            if file.name not in ("en.json", "locales.json"):
                file.unlink()
                n += 1
        for layer in [d for d in folder.iterdir() if d.is_dir() and not any(d.iterdir())]:
            layer.rmdir()
    if n < 1000:
        lib.stop(f"english.py: {n} files in other languages, at least 1000 expected. Have they moved?")
    path = lib.ROOT / LOCALES / "locales.json"
    known = json.loads(lib.read(path))
    known["layers"] = [layer for layer in known["layers"] if (lib.ROOT / LOCALES / layer).is_dir()]
    known["locales"] = [one for one in known["locales"] if one["id"] == "en"]
    lib.write(path, json.dumps(known, ensure_ascii=False, indent=2) + "\n")


def packing():
    """The other languages of the app and of its plugins lay beside the program. Now there is nothing to put there."""
    lib.edit("crates/opencode-i18n/build.rs", ("    if !bundled {\n", '    if !bundled || std::fs::read_dir("locales/official")?.count() < 2 {\n'))
    lib.cut(
        "apps/desktop/scripts/build-app.sh",
        "  # Built-in plugin message catalogs (apps/desktop/embed_plugins.rs; English stays embedded as fallback).\n",
        "  # Built-in plugin bytecode packs",
    )
    lib.edit(
        "apps/desktop/scripts/build-app.sh",
        ('if [ "${OPENCODE_RUNE_BUNDLE_ASSETS:-1}" = 1 ] || [ "${OPENCODE_RUNE_BUNDLE_I18N:-0}" = 1 ]; then\n'
         "  # Pack non-English locales beside the exe into one raw-DEFLATE archive (crates/opencode-i18n/src/bundle.rs).\n"
         '  python3 "$ROOT/apps/desktop/scripts/stage-i18n-pack.py" "$(dirname "$BIN")/i18n" "$APP/Contents/Resources/i18n/locales.pack"\nfi\n', ""),
    )


def choosing():
    lib.cut(GENERAL, "fn current_locale(", "fn ")
    lib.cut(GENERAL, '    gen_select(\n        "settings-language",', "    gen_choice::<StartIn>(")
    lib.edit(
        LANGUAGE,
        ("pub(super) fn apply_host(host: &mut dyn AppearanceHost) {\n",
         """pub(super) fn apply_host(host: &mut dyn AppearanceHost) {
    // `--region TR` writes dates as they are written there. A headless run without it doesn't follow the machine.
    match super::cli_arg("--region") {
        Some(region) => opencode_i18n::place::follow(&[format!("en-{region}")]),
        None if rune::is_headless() => {}
        None => opencode_i18n::place::follow(&rune::system_languages()),
    }
"""),
    )


def dates():
    lib.edit("crates/opencode-i18n/src/lib.rs", ("pub mod names;\n", "pub mod names;\npub mod place;\n"))
    lib.edit("crates/opencode-i18n/src/date.rs", ("    let mut rest = text(pattern);\n", "    let mut rest = crate::place::pattern(style).unwrap_or_else(|| text(pattern));\n"))


def run():
    texts()
    packing()
    choosing()
    dates()
