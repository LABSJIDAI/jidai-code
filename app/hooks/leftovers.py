"""What is left of the other name outside the screens: what the app writes to the disk and into its log, what it says to its own parts, and the words that are
written into the finished program. What the engine says and writes is in engine/hooks/."""
import lib
from lib import edit

DESKTOP = "apps/desktop/src"


def browser_program():
    return sorted((lib.ROOT / "apps/browser-engine/src").rglob("*.rs"))


def database():
    """own/crates/opencode-storage/src/native/ours.rs has the file and its renaming."""
    edit(
        "crates/opencode-storage/src/native/mod.rs",
        ('StorageConfig::native(data.join("opencode.sqlite"), app.clock)', "StorageConfig::native(ours::database(&data), app.clock)"),
    )
    edit("crates/opencode-storage/src/native/mod.rs", ("pub(crate) mod lease;\n", "pub(crate) mod lease;\npub(crate) mod ours;\n"))
    edit("crates/opencode-storage/src/lib.rs", ("pub use native::{BootReport,", 'pub use native::ours::{database, lease_of};\n#[cfg(not(target_arch = "wasm32"))]\npub use native::{BootReport,'))
    edit(f"{DESKTOP}/workspace/lifecycle/launch/last_exit/mod.rs", ('dir.join("opencode.sqlite-boot")', "opencode_storage::lease_of(&dir)"))
    edit(f"{DESKTOP}/workspace/system/install.rs", ('held(d.join("opencode.sqlite-boot"))', "held(opencode_storage::lease_of(&d))"))
    lib.sweep(sorted((lib.ROOT / "features/updater/src").rglob("*.rs")), r'"opencode\.sqlite', '"jidai-code.sqlite', 6, "the updater's list of data")


def files():
    """Names a person finds: exports, parts of downloads, folders for a moment."""
    here = lib.rust(DESKTOP, "crates", "features")
    lib.sweep(here, r'"(\.?)opencode-(?=debug-|perf|capture-)', r'"\1jidai-code-', 9, "the names of exports")
    lib.sweep(here, r'"(\.?)opencode-(?=(?:tmp|install|download|output|stderr|heap|hist|svc|plugin)-|media-|file-download|browser(?!-engine))', r'"\1jidai-', 24, "the names of temporary files")
    edit(f"{DESKTOP}/workspace/system/install_cli.rs", ('SYSTEM_TARGET: &str = "/usr/local/bin/opencode"', 'SYSTEM_TARGET: &str = "/usr/local/bin/jidai-engine"'))
    # What a file that somebody exports calls itself, and the folder for a moment beside the command.
    lib.sweep(here, r"opencode\.(?=export\.|debug\.manifest)", "jidai-code.", 14, "the kinds of exported files")
    lib.sweep([lib.ROOT / f"{DESKTOP}/workspace/system/install_cli.rs"], r"\.opencode-cli\.|tmp_dir/opencode", lambda m: m[0].replace("opencode", "jidai"), 3, "the folder beside the command")
    lib.sweep(browser_program(), r"opencode-(?=cookie-key|ext-menus|ext-listeners|temp\.lock)", "jidai-", 8, "the browser's own files")
    # A profile of 0.4 has it under the old name: without it a build nobody signed wouldn't use its sign-ins any more.
    edit(
        "apps/browser-engine/src/profile.rs",
        ('    let marker = root.join("jidai-cookie-key");\n', '    let marker = root.join("jidai-cookie-key");\n    if !marker.exists() {\n        std::fs::rename(root.join("opencode-cookie-key"), &marker).ok();\n    }\n'),
    )


def log():
    here = lib.rust(DESKTOP, "crates", "features")
    lib.sweep(here, r'"opencode-(?:storage|kit|ui|mentions|desktop): ', '"jidai-code: ', 40, "what the log's lines begin with")
    # What `--version` says, and a crash report begins with. The packaging asks for it.
    lib.sweep(here, r'"opencode-rune(?=[ /])', '"jidai-code', 9, "the app's own introduction")
    path = lib.ROOT / "apps/desktop/scripts/build-app.sh"
    text = lib.read(path)
    if text.count('"opencode-rune $OPENCODE_RUNE_VERSION') != 2:
        lib.stop("hooks/leftovers.py: the packaging asks for the version another way")
    lib.write(path, text.replace('"opencode-rune $OPENCODE_RUNE_VERSION', '"jidai-code $OPENCODE_RUNE_VERSION'))
    for file in (f"{DESKTOP}/shell/perf/export.rs", "features/export-logs/src/perf_v1.rs"):
        lib.sweep([lib.ROOT / file], r'"opencode-(?:rune|dev)"', '"jidai-code"', 2, "the program's name in a measurement")


def between_our_parts():
    kit = [lib.ROOT / "crates/opencode-kit/src/client/http.rs", lib.ROOT / "apps/web/boot.js"]
    lib.sweep(kit, "X-OpenCode-Capabilities", "x-opencode-capabilities", 4, "the header for media")
    lib.sweep([lib.ROOT / "features/mcp-apps/src/server.rs"], "(?i)(x)-opencode-mcp-app", r"\1-jidai-mcp-app", 4, "the header of small apps")
    edit("crates/opencode-kit/src/client/mcp/mod.rs", ('"ai.opencode/sessionID"', '"com.openjidai/sessionID"'))
    # Names in the finished program.
    lib.sweep(lib.rust("features/updater/src"), r"\bOpenCodeUpdate(?=Store|Hooks)", "JidaiUpdate", 8, "the updater's types")
    # What a page can see of the browser.
    lib.sweep(browser_program(), r'"opencode-([a-z-]+\.js|copy-image)"', r'"jidai-\1"', 6, "the scripts the browser adds to a page")
    probe = [*browser_program(), *lib.rust("crates/browser-pane/src", "features/browser/src")]
    lib.sweep(probe, r"cookie-check\.opencode\.invalid", "cookie-check.jidai.invalid", 4, "the cookie the browser tries itself with")
    lib.sweep(probe, r"opencode_cookie_check", "jidai_cookie_check", 3, "the same cookie's name")


def words():
    edit("crates/opencode-kit/src/pairing.rs", ("Make a new one with `opencode pair`.", "Make a new one in Settings, Pairing."))
    edit("plugins/browser/init.js", ("opencode's browser", "jidai-code's browser"))
    # As in browser-policy (companions.py): no page gives the app orders through its own links.
    edit("plugins/browser/refusal.js", ('scheme.startsWith("opencode")', 'scheme.startsWith("opencode") || scheme.startsWith("jidai")'))
    # Sample data.
    lib.sweep([lib.ROOT / f"{DESKTOP}/surfaces/browser/scene.rs", lib.ROOT / f"{DESKTOP}/stories/shell/side.rs"], "anomalyco/rune", "example/shop", 6, "the page in the sample data")


def run():
    database()
    files()
    log()
    between_our_parts()
    words()
