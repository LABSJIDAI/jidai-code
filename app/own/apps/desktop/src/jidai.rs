//! jidai-code's own profile. The app is a build of OpenCode that carries the jidai-code plugin, and
//! it can be installed beside OpenCode itself: its engine has its own configuration, database and
//! service registration, all under `~/.jidai-code/engine` (`JIDAI_CODE_HOME` moves the folder), so
//! neither app sees, stops or migrates the other's sessions.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

/// The engine's port when the profile is new: OpenCode's own service keeps its default.
const PORT: u16 = 29_146;
/// What a new profile starts with. No model: the person connects one, and nothing is sent anywhere before.
const CONFIG: &str = "{\n  // Your settings, for all projects. Settings in the app writes here too.\n}\n";

fn home() -> Option<PathBuf> {
    if let Some(home) = std::env::var_os("JIDAI_CODE_HOME").filter(|v| !v.is_empty()) {
        return Some(PathBuf::from(home));
    }
    // A run whose folders are all under a scratch root keeps its engine there too.
    if crate::dirs::rooted() {
        return Some(crate::dirs::data()?.join("home"));
    }
    Some(rune::dirs::home_from(|k| std::env::var_os(k))?.join(".jidai-code"))
}

/// The server half of the plugin, shipped in the app: `Contents/Resources/jidai-code` on macOS,
/// `jidai-code` beside the program elsewhere.
fn plugin() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    [dir.parent().map(|contents| contents.join("Resources/jidai-code")), Some(dir.join("jidai-code"))]
        .into_iter()
        .flatten()
        .find(|p| p.join("package.json").is_file())
}

/// What the engine is started with, the same for the life of the process. `None` takes a variable
/// away: a configuration file the person's shell names is meant for their OpenCode.
///
/// The engine reads these once, when it starts. The plugin then gives it back what was there before
/// (`RESTORE`), so that commands, terminals and language servers see the person's own environment.
fn variables() -> &'static [(&'static str, Option<String>)] {
    static VARIABLES: OnceLock<Vec<(&'static str, Option<String>)>> = OnceLock::new();
    VARIABLES.get_or_init(|| {
        let Some(home) = home() else { return Vec::new() };
        let engine = home.join("engine");
        let path = |p: PathBuf| Some(p.to_string_lossy().into_owned());
        let mut out = vec![
            // Tells the plugin that this is its own app, not somebody's OpenCode.
            ("JIDAI_CODE_APP", Some("1".to_owned())),
            ("JIDAI_CODE_HOME", path(home)),
            ("OPENCODE_CONFIG", None),
            ("OPENCODE_CONFIG_DIR", path(engine.join("config"))),
            ("OPENCODE_DB", path(engine.join("jidai-code.db"))),
            // Otherwise the runtime keeps what it has read of the plugin in a folder of its own, among those of other programs.
            ("BUN_RUNTIME_TRANSPILER_CACHE_PATH", path(engine.join("cache"))),
            // The engine belongs to this build. A newer one comes with a newer app.
            ("OPENCODE_DISABLE_AUTOUPDATE", Some("1".to_owned())),
            ("XDG_DATA_HOME", path(engine.join("data"))),
            ("XDG_STATE_HOME", path(engine.join("state"))),
        ];
        // The services of OpenCode's makers (their accounts, the models they sell and give away) are not in jidai-code. The engine is
        // built without them; a project's own settings can't bring them back either.
        let plugins: Vec<_> = plugin().map(|p| serde_json::json!(p)).into_iter().collect();
        let deny = |action: &str, resource: &str| serde_json::json!({ "effect": "deny", "action": action, "resource": resource });
        let mut policies = Vec::new();
        for id in ["opencode", "opencode-go"] {
            policies.extend([deny("provider.use", id), deny("integration.use", id), deny("integration.use", &format!("{id}#*"))]);
        }
        let config = serde_json::json!({ "plugins": plugins, "policies": policies });
        out.push(("OPENCODE_CONFIG_CONTENT", Some(config.to_string())));
        out
    })
}

/// The variables the app itself looks the engine up with.
const LOOKED_UP: [&str; 2] = ["OPENCODE_CONFIG_DIR", "XDG_STATE_HOME"];
/// Carries what `apply` replaced to the plugin, as JSON: a value, or null for what wasn't set.
const RESTORE: &str = "JIDAI_CODE_RESTORE";
/// What the app was started with, before `enter`.
static BEFORE: OnceLock<BTreeMap<&'static str, Option<String>>> = OnceLock::new();

/// `PORT`, or one the system picks when another program holds it.
fn free_port() -> u16 {
    let bound = |port: u16| std::net::TcpListener::bind(("127.0.0.1", port)).and_then(|l| l.local_addr());
    bound(PORT).or_else(|_| bound(0)).map_or(PORT, |addr| addr.port())
}

fn write_new(file: &Path, text: &str) {
    if !file.exists() && let Err(e) = std::fs::write(file, text) {
        eprintln!("jidai-code: could not write {}: {e}", file.display());
    }
}

/// Puts the process in jidai-code's profile. Runs before any other thread: everything in the app
/// that looks for the engine reads these variables.
pub(crate) fn enter() {
    // A setting from outside is `JIDAI_CODE_…`. The code underneath knows it as `OPENCODE_…`; ours has the last word.
    for (key, value) in std::env::vars() {
        if let Some(rest) = key.strip_prefix("JIDAI_CODE_").filter(|rest| !matches!(*rest, "APP" | "HOME" | "RESTORE")) {
            // SAFETY: as below, the main thread is the only one.
            #[allow(unsafe_code)]
            unsafe {
                std::env::set_var(format!("OPENCODE_{rest}"), value);
            }
        }
    }
    BEFORE.get_or_init(|| variables().iter().map(|(k, _)| (*k, std::env::var(k).ok())).collect());
    for (key, value) in variables() {
        if let Some(value) = value && LOOKED_UP.contains(key) {
            // SAFETY: `run_native` calls this first, while the main thread is the only one.
            #[allow(unsafe_code)]
            unsafe {
                std::env::set_var(key, value);
            }
        }
    }
}

/// Gives something from a build before 0.3 its new name, and leaves the old name leading to it, so that such a build still finds everything
/// when it is opened again. Nothing is copied and nothing is deleted. What an engine may have open while it runs (its database and data) is
/// moved by the engine itself, when it starts (`app/engine/own/cli/src/moved.ts`).
fn renamed(folder: &Path, old: &str, new: &str) {
    let (from, to) = (folder.join(old), folder.join(new));
    if to.symlink_metadata().is_ok() || !from.symlink_metadata().is_ok_and(|m| !m.file_type().is_symlink()) {
        return;
    }
    if let Err(e) = std::fs::rename(&from, &to) {
        eprintln!("jidai-code: could not rename {}: {e}", from.display());
        return;
    }
    #[cfg(unix)]
    if let Err(e) = std::os::unix::fs::symlink(new, &from) {
        eprintln!("jidai-code: an earlier build won't find {}: {e}", from.display());
    }
}

/// Creates the profile before the engine first starts in it. What is there stays as it is.
pub(crate) fn prepare() {
    let Some((_, Some(config))) = variables().iter().find(|(k, _)| *k == "OPENCODE_CONFIG_DIR") else { return };
    let config = Path::new(config);
    if let Err(e) = std::fs::create_dir_all(config) {
        eprintln!("jidai-code: could not create {}: {e}", config.display());
        return;
    }
    for kind in ["json", "jsonc"] {
        renamed(config, &format!("opencode.{kind}"), &format!("jidai-code.{kind}"));
    }
    if let Some((_, Some(state))) = variables().iter().find(|(k, _)| *k == "XDG_STATE_HOME") {
        renamed(Path::new(state), "opencode", "jidai-code");
    }
    if !config.join("jidai-code.json").exists() {
        write_new(&config.join("jidai-code.jsonc"), CONFIG);
    }
    if !config.join("service.json").exists() {
        write_new(&config.join("service.json"), &format!("{{ \"port\": {} }}\n", free_port()));
    }
}

/// The file with the person's own settings, as `prepare` left it there.
pub(crate) fn settings_file() -> Option<std::path::PathBuf> {
    let config = variables().iter().find(|(k, _)| *k == "OPENCODE_CONFIG_DIR").and_then(|(_, v)| v.as_deref())?;
    ["jidai-code.json", "jidai-code.jsonc"].iter().map(|name| Path::new(config).join(name)).find(|file| file.is_file())
}

/// Keeps the engine in the profile whatever the person's login shell sets, and notes what it was.
pub(crate) fn apply(env: &mut BTreeMap<String, String>) {
    let mut restore = serde_json::Map::new();
    for (key, value) in variables() {
        let ours = value.as_deref();
        let had = match value {
            Some(v) => env.insert((*key).to_owned(), v.clone()),
            None => env.remove(*key),
        };
        // A login shell started by this process repeats the value `enter` gave it.
        let theirs = had.filter(|h| Some(h.as_str()) != ours).or_else(|| BEFORE.get()?.get(key)?.clone());
        restore.insert((*key).to_owned(), theirs.map_or(serde_json::Value::Null, serde_json::Value::String));
    }
    env.insert(RESTORE.to_owned(), serde_json::Value::Object(restore).to_string());
}
