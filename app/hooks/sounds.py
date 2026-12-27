"""Six sounds of ours (app/sounds.py makes them) instead of the release's forty-five, and one event more: a promise that breaks."""
import lib
from lib import cut, edit

# The file, its name in the settings, and the event it is meant for.
OURS = [("finished", "finished"), ("needs-you", "needsYou"), ("permission", "permission"), ("failed", "failed"), ("broken-promise", "brokenPromise"), ("message", "message")]
FOLDER = "apps/desktop/assets/sounds"
PREFS = "features/settings/src/prefs.rs"
PAGE = "features/settings/src/pages/notifications.rs"
DELIVER = "apps/desktop/src/plugin_host/services/notifications.rs"


def run():
    ours = {f"{id}.wav" for id, _ in OURS}
    files = {f.name: f for f in (lib.ROOT / FOLDER).glob("*.wav")}
    if missing := ours - set(files):
        lib.stop(f"hooks/sounds.py: {', '.join(sorted(missing))} missing. Run app/sounds.py")
    for name in set(files) - ours:
        files[name].unlink()
    cut("crates/opencode-platform/build.rs", "const SOUND_IDS: [&str; 45] = [", "];", f"const SOUND_IDS: [&str; {len(OURS)}] = [" + ", ".join(f'"{id}"' for id, _ in OURS))
    cut(PREFS, "pub const SOUNDS: &[(&str, opencode_i18n::Key)] = &[", "];", "pub const SOUNDS: &[(&str, opencode_i18n::Key)] = &[\n" + "".join(f'    ("{id}", opencode_i18n::key!("rune.sound.{key}")),\n' for id, key in OURS))
    edit(
        PREFS,
        ("    pub errors: Option<String>,\n    /// Interface sounds", "    pub errors: Option<String>,\n    /// Something that was agreed doesn't hold any more.\n    pub promises: Option<String>,\n    /// Interface sounds"),
        ('            agent: on("staplebops-01"),\n            permissions: on("staplebops-02"),\n            questions: on("staplebops-05"),\n            errors: on("nope-03"),\n', '            agent: on("finished"),\n            permissions: on("permission"),\n            questions: on("needs-you"),\n            errors: on("failed"),\n            promises: on("broken-promise"),\n'),
        ("        let (ee, e) = pair(&self.errors, d.errors.as_deref().unwrap_or_default());\n", "        let (ee, e) = pair(&self.errors, d.errors.as_deref().unwrap_or_default());\n        let (be, b) = pair(&self.promises, d.promises.as_deref().unwrap_or_default());\n"),
        ('"errorsEnabled": ee, "errors": e, ', '"errorsEnabled": ee, "errors": e, "promisesEnabled": be, "promises": b, '),
        ('            errors: read("errors", &d.errors),\n', '            errors: read("errors", &d.errors),\n            promises: read("promises", &d.promises),\n'),
    )
    edit(
        PAGE,
        ('fn errors_sound(s: &dyn SettingsHost) -> &str { s.settings().sounds.errors.as_deref().unwrap_or("none") }\n', 'fn errors_sound(s: &dyn SettingsHost) -> &str { s.settings().sounds.errors.as_deref().unwrap_or("none") }\nfn promises_sound(s: &dyn SettingsHost) -> &str { s.settings().sounds.promises.as_deref().unwrap_or("none") }\n'),
    )
    # The word mark makes no sound here, so there is nothing to switch off.
    cut(PAGE, '    PreferenceRow::switch(\n        PreferencePage::Notifications,\n        PreferenceKey::new("settings-sounds-interface"', "];", '    sound_row("settings-sounds-promises", "settings-sounds-promises-select", key!("rune.sounds.promises.title"), key!("rune.sounds.promises.description"), promises_sound, |s, id, _| set_sound(s, |x| &mut x.promises, id), "sound audio promise agreed broken"),\n')
    # It is heard whether or not messages about errors are wanted: those are off to begin with, and this is what the app is for.
    edit(
        DELIVER,
        ("    // Check user notification preference BEFORE claiming dedup, playing sound, or posting.\n", """    let promise = req.id.as_deref().filter(|id| id.starts_with("promise:"));
    if let Some(id) = promise
        && req.sound
        && app.persists()
        && let Some(clip) = app.settings.sounds.promises.as_deref()
        && claim_dedup(plugin, &format!("{id}:sound"))
    {
        crate::sounds::play(clip);
    }
    // Check user notification preference BEFORE claiming dedup, playing sound, or posting.
"""),
        ("    if req.sound && app.persists() {\n        let clip", "    if req.sound && promise.is_none() && app.persists() {\n        let clip"),
    )
