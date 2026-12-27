"""The app and its engine: under our name, in our folders, and never another engine than the one that came with the app. The engine itself is
built by engine.sh; own/apps/desktop/src/jidai.rs has the profile."""
import re

import lib
from lib import cut, edit

SIDECAR = "apps/desktop/src/workspace/servers/sidecar"


def only_ours():
    cli = f"{SIDECAR}/cli.rs"
    edit(
        cli,
        ('if cfg!(windows) { "opencode-cli.exe" } else { "opencode-cli" }', 'if cfg!(windows) { "jidai-engine.exe" } else { "jidai-engine" }'),
        ('if cfg!(windows) { "opencode-cli-dev.exe" } else { "opencode-cli-dev" }', 'if cfg!(windows) { "jidai-engine-dev.exe" } else { "jidai-engine-dev" }'),
        ('join("opencode-cli.version")', 'join("jidai-engine.version")'),
        ("""    // 3. System-installed opencode CLI or official OpenCode Desktop's CLI.
    if let Some(command) = find_system_or_official_cli(env) {
        return Ok(ResolvedCli { version: None, command, staged_binary: None, bundled: false });
    }

""", "    // The release goes on to look for an OpenCode installed on this computer. jidai-code runs its own engine or none.\n"),
        ("        return Some(vec![bundled.to_string_lossy().into_owned()]);\n    }\n    find_system_or_official_cli(env)\n", "        return Some(vec![bundled.to_string_lossy().into_owned()]);\n    }\n    None\n"),
        ("fn cli_binary_name() -> &'static str {\n    if cfg!(windows) { \"opencode.exe\" } else { \"opencode\" }\n}\n\n", ""),
    )
    cut(cli, "/// Looks up the user's installed opencode CLI", "fn find_official_app_cli() -> Option<PathBuf> {")
    path = lib.ROOT / cli
    text, n = re.subn(r"fn find_official_app_cli\(\) -> Option<PathBuf> \{\n.*?\n\}\n", "", lib.read(path), flags=re.S)
    text, k = re.subn(r'"[^"]*CLI executable not found\.[^"]*"', '"The engine is missing from this copy of the app. Install jidai-code again."', text)
    if (n, k) != (1, 1):
        lib.stop("hooks/engine.py: the search for other engines has another shape")
    lib.write(path, text)
    # What only that search asked for.
    path = lib.ROOT / f"{SIDECAR}/host.rs"
    text, n = re.subn(r"(?:///[^\n]*\n)*pub\(super\) fn official_dirs\(\) -> Vec<PathBuf> \{\n.*?\n\}\n\n?", "", lib.read(path), flags=re.S)
    text, k = re.subn(r"(?:    ///[^\n]*\n)*    pub official_dirs: fn\(\) -> Vec<PathBuf>,\n", "", text)
    if (n, k) != (1, 1):
        lib.stop("hooks/engine.py: the folders of OpenCode Desktop are asked for another way")
    lib.write(path, text)
    edit("apps/desktop/src/workspace/servers/adapter/sidecar.rs", ("        official_dirs: crate::dirs::official,\n", ""))


def folders():
    edit(
        f"{SIDECAR}/mod.rs",
        ('.map(|d| d.join("opencode").join("service.json"))', '.map(|d| d.join("jidai-code").join("service.json"))'),
        ('Some(state.join("opencode").join(name))', 'Some(state.join("jidai-code").join(name))'),
    )
    edit(f"{SIDECAR}/shell_env.rs", ('    Some(base.join("opencode"))', '    Some(base.join("jidai-code"))'))
    edit(
        "crates/opencode-kit/src/local_service.rs",
        ('.map(|d| d.join("opencode").join(registration_filename(&var)))', '.map(|d| d.join("jidai-code").join(registration_filename(&var)))'),
        ('.map(|d| d.join("opencode").join(SERVICE_FILE))', '.map(|d| d.join("jidai-code").join(SERVICE_FILE))'),
    )
    edit(
        "features/export-logs/src/archive.rs",
        ('push(PathBuf::from(xdg).join("opencode").join("log"));', 'push(PathBuf::from(xdg).join("jidai-code").join("log"));'),
        ('push(Path::new(home).join(".local").join("share").join("opencode").join("log"));', 'push(Path::new(home).join(".jidai-code").join("engine").join("data").join("jidai-code").join("log"));'),
        ('push(data.join("opencode").join("log"));', 'push(data.join("jidai-code").join("log"));'),
    )
    # Settings: ours has the last word, as in the engine (app/engine/hooks/folders.py). One file under both names is read once.
    path = lib.ROOT / "apps/desktop/src/plugin_host/services/app_meta.rs"
    text = lib.read(path)
    old = 'for name in ["opencode.json", "opencode.jsonc"] {'
    if text.count(old) != 2:
        lib.stop("hooks/engine.py: the app reads the settings files in other places")
    lib.write(path, text.replace(old, 'for name in ["opencode.json", "opencode.jsonc", "jidai-code.json", "jidai-code.jsonc"] {'))
    edit(
        "apps/desktop/src/shell/appearance/custom_themes.rs",
        ('Some(base.join("opencode").join("themes"))', 'Some(base.join("jidai-code").join("themes"))'),
        ('            scan_dir(&proj.join(".opencode").join("themes"), &mut merged);\n', '            scan_dir(&proj.join(".opencode").join("themes"), &mut merged);\n            scan_dir(&proj.join(".jidai-code").join("themes"), &mut merged);\n'),
    )


def packing():
    """The release fetches its published engine here. Ours is laid beside the app."""
    script = "apps/desktop/scripts/build-app.sh"
    path = lib.ROOT / script
    text, n = re.subn(
        r'  bash "\$ROOT/scripts/guardrails/run-js\.sh" "\$ROOT/scripts/fetch-cli\.mjs" \\\n[^\n]*\n',
        '  cp "$JIDAI_ENGINE" "$APP/Contents/Resources/jidai-engine"\n  printf \'%s\\n\' "$JIDAI_ENGINE_VERSION" > "$APP/Contents/Resources/jidai-engine.version"\n',
        lib.read(path),
    )
    if n != 1:
        lib.stop("hooks/engine.py: the engine is packed another way")
    lib.write(path, text)


def run():
    only_ours()
    folders()
    packing()
