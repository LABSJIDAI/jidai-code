"""The programs behind the browser panel and the Office preview: ours, inside the app, and no others. They are built by companions.sh.

The release fetches both from its makers when they are first used, looks at who signed them, and keeps them in the profile. Here they come with the app,
so there is no address to ask, nothing to unpack, and what is found beside the app is what runs."""
import json
import re

import lib
from lib import edit

PANE = "crates/browser-pane/src"
OFFICE = "features/office/src/engine"
BROWSER = "apps/browser-engine/src"

BESIDE = '''/// The program that came with this app, in its `Contents/Helpers`. No other is looked for, and none is fetched.
{gate}
pub(crate) fn beside_app() -> Option<PathBuf> {{
    let exe = std::env::current_exe().ok()?;
    let exe = exe.canonicalize().unwrap_or(exe);
    let bin = exe.parent()?.parent()?.join("Helpers").join(ENGINE_BUNDLE_NAME).join(ENGINE_BIN_REL);
    is_plain_file(&bin).then_some(bin)
}}

'''


OWN_BUNDLE = '''

/// The browser's own app, or a place in it.
#[cfg(target_os = "macos")]
fn own_bundle(inside: &str) -> CefString {
    let Ok(exe) = std::env::current_exe().and_then(|exe| exe.canonicalize()) else { return CefString::default() };
    let Some(app) = exe.ancestors().nth(3) else { return CefString::default() };
    let path = if inside.is_empty() { app.to_path_buf() } else { app.join(inside) };
    CefString::from(path.to_string_lossy().as_ref())
}
'''


def files(*folders):
    return [p for f in folders for p in sorted((lib.ROOT / f).rglob("*.rs")) if p not in lib.OWN]


def nowhere_else(file, program):
    """No address to fetch from, and nobody whose signature would do."""
    lib.sweep([lib.ROOT / file], rf'"https://opencode\.ai/update/api/(?:latest|dev)/{program}/opencode"', '""', 4, f"{program}'s addresses")
    lib.sweep([lib.ROOT / file], r'"publisher:(?:5NZ4Q7NXJ4|Anomaly Innovations, Inc https://anoma\.ly/)"', '""', 2, f"{program}'s signers")


def browser():
    edit(
        f"{PANE}/installer.rs",
        ('    "OpenCode Browser Engine"\n', '    "jidai-code Browser"\n'),
        ('    "OpenCode Browser Engine.app"\n', '    "jidai-code Browser.app"\n'),
        ('    "opencode-browser-engine.exe"\n', '    "jidai-browser.exe"\n'),
        ('    "opencode-browser-engine"\n', '    "jidai-browser"\n'),
        ('    "Contents/MacOS/opencode-browser-engine"\n', '    "Contents/MacOS/jidai-browser"\n'),
    )
    path = lib.ROOT / f"{PANE}/installer.rs"
    text, n = re.subn(
        r"    let root = try_engines_root\(\)\?;\n    installed_versions\(&root\)\n.*?\n\}\n",
        "    beside_app().map(|bin| Installed { version: None, bin })\n}\n\n" + BESIDE.format(gate='#[cfg(feature = "engine")]').rstrip("\n") + "\n",
        lib.read(path), count=1, flags=re.S,
    )
    if n != 1:
        lib.stop("hooks/companions.py: the browser is looked for in another way")
    lib.write(path, text)
    nowhere_else(f"{PANE}/source.rs", "browser-engine")
    edit(f"{PANE}/client/mod.rs", ("            crate::source::configured()\n                || crate::source::has_trust()\n", "            crate::installer::beside_app().is_some()\n                || crate::source::has_trust()\n"))
    # A profile of its own: what the release's program wrote is locked with a key that only that program may read. And one wherever the app stands: the
    # release has one for each place, so that sign-ins would be gone after moving the app. A second copy that runs at the same time gets one to throw away.
    edit(
        f"{PANE}/profile.rs",
        ('pub fn profile_dir_for(root: &Path, exe: &Path) -> PathBuf {\n    root.join(format!("browser-profile-{}", exe_tag(exe)))', 'pub fn profile_dir_for(root: &Path, _exe: &Path) -> PathBuf {\n    root.join("jidai-browser")'),
        ("/// The app's own lasting profile, tagged like its socket (`browser-profile-<tag>`).", "/// The app's own lasting profile."),
        ("use crate::installer::exe_tag;\n\n", ""),
    )
    # The release's scheme can't be opened by a page, and neither can ours: it would give orders to the app.
    edit("crates/browser-policy/src/app_links.rs", ('scheme.starts_with("opencode") {', 'scheme.starts_with("opencode") || scheme.starts_with("jidai") {'))


def browser_program():
    edit(
        f"{BROWSER}/mac_app.rs",
        (r'identifier \"co.anomaly.opencode.browser-engine\"', r'identifier \"app.jidai.code.browser\"'),
        (r'certificate leaf[subject.OU] = \"5NZ4Q7NXJ4\""', r'certificate leaf[subject.OU] = \"", env!("JIDAI_TEAM"), "\"")'),
        ('const DEVELOPER_ID_REQUIREMENT: &str = "anchor', 'const DEVELOPER_ID_REQUIREMENT: &str = concat!("anchor'),
    )
    edit(
        f"{BROWSER}/cef_runtime.rs",
        ('keychain_service_name: CefString::from("OpenCode Browser Safe Storage")', 'keychain_service_name: CefString::from("jidai-code Browser Safe Storage")'),
        ('keychain_account_name: CefString::from("OpenCode Browser")', 'keychain_account_name: CefString::from("jidai-code Browser")'),
        ('.unwrap_or_else(|| "opencode-browser-engine".into())', '.unwrap_or_else(|| "jidai-browser".into())'),
        # Chromium takes the outermost app around it for its own, looks for its parts there and gives up. So it is told where it is.
        ('''            #[cfg(target_os = "macos")]
            keychain_service_name:''', '''            #[cfg(target_os = "macos")]
            main_bundle_path: own_bundle(""),
            #[cfg(target_os = "macos")]
            framework_dir_path: own_bundle("Contents/Frameworks/Chromium Embedded Framework.framework"),
            #[cfg(target_os = "macos")]
            keychain_service_name:'''),
    )
    path = lib.ROOT / f"{BROWSER}/cef_runtime.rs"
    lib.write(path, lib.read(path).rstrip("\n") + OWN_BUNDLE)
    for file in (f"{BROWSER}/context/prefs.rs", "crates/opencode-kit/src/client/browser_rpc/tunnel/proxy.rs"):
        edit(file, ('"OpenCode Browser Proxy"', '"jidai-code Browser Proxy"'))
    lib.sweep(files(BROWSER), r"OpenCodeCefApplication", "JidaiCefApplication", 8, "the browser's own class")


def both():
    here = files("crates/browser-pane/src", "crates/office-protocol/src", "features/office/src", "features/browser/src", BROWSER, "apps/office-engine/src")
    lib.sweep(here, r"\bco\.anomaly\.opencode(?=[\"./-])", "app.jidai.code", 10, "the folders and ports of both programs")
    # Folders a download or an upload of the agent's passes through, which it and a person are told about.
    lib.sweep(here, r"opencode-(page-downloads|page-uploads|isolated-downloads)", r"jidai-\1", 6, "the browser's folders")


def office():
    edit(
        f"{OFFICE}/installer.rs",
        ('    "OpenCode Office Engine.app"\n', '    "jidai-code Office.app"\n'),
        ('    "OpenCode Office Engine"\n', '    "jidai-code Office"\n'),
        ('    "Contents/MacOS/opencode-office-engine"\n', '    "Contents/MacOS/jidai-office"\n'),
        ('    "opencode-office-engine.exe"\n', '    "jidai-office.exe"\n'),
        ('    "opencode-office-engine"\n', '    "jidai-office"\n'),
        ("This build has no Office viewer engine download for its platform.", "The Office viewer is missing from this copy of the app. Install jidai-code again."),
    )
    path = lib.ROOT / f"{OFFICE}/installer.rs"
    text, n = re.subn(
        r"    let root = try_engines_root\(\)\?;\n    installed_versions\(&root\)\n.*?\n\}\n",
        "    beside_app().map(|bin| Installed { version: None, bin })\n}\n\n" + BESIDE.format(gate='#[cfg(not(target_arch = "wasm32"))]').rstrip("\n") + "\n",
        lib.read(path), count=1, flags=re.S,
    )
    if n != 1:
        lib.stop("hooks/companions.py: Office's program is looked for in another way")
    lib.write(path, text)
    nowhere_else(f"{OFFICE}/source.rs", "office-engine")
    edit(f"{OFFICE}/trust.rs", ('identifier \\"app.jidai.code.office-engine\\"', 'identifier \\"app.jidai.code.office\\"'))
    lib.sweep(files("apps/office-engine/src"), r'"opencode-office-engine\b', '"jidai-office', 8, "what Office's program says")


def words():
    """What is said when one of them is missing. The release speaks of a download there."""
    path = lib.ROOT / "crates/opencode-i18n/locales/rune/en.json"
    catalog = json.loads(lib.read(path))
    if "rune.browser.engine.fault.notPublished" not in catalog:
        lib.stop("hooks/companions.py: the browser's faults have other names")
    catalog["rune.browser.engine.fault.notPublished"] = "The browser is missing from this copy of the app. Install jidai-code again."
    lib.write(path, json.dumps(catalog, ensure_ascii=False, indent=2) + "\n")


def run():
    browser()
    browser_program()
    both()
    office()
    words()
