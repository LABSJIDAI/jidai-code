"""Gives the app's texts the product's name, and adds our own texts (words.json)."""
import json
import re
from pathlib import Path

import lib

NAME = "jidai-code"
WORDS = Path(__file__).resolve().parent.parent / "words.json"
CATALOGS = "crates/opencode-i18n/locales"
# In the code: texts a person can meet. The rest are names of files, headers, and other programs.
CODE = [
    "apps/desktop/src/dialogs/settings/updater_fallback.rs", "apps/desktop/src/plugin_host/aux_windows/host.rs", "apps/desktop/src/plugin_host/native/browser/github_pr.rs",
    "crates/net-trust/src/sidecar/mod.rs", "crates/win-install/src/product.rs", "apps/desktop/src/plugin_host/native/app_control.rs",
    "apps/desktop/src/plugin_host/services/diag/heap.rs", "apps/desktop/src/plugin_host/services/session_peer.rs", "apps/desktop/src/session/pages/mod.rs",
    "apps/desktop/src/session/timeline/genui/skill.rs", "apps/desktop/src/shell/perf/panel.rs", "apps/desktop/src/shell/view/settings_window.rs",
    "apps/desktop/src/surfaces/updater.rs", "apps/desktop/src/surfaces/updater_progress.rs", "apps/desktop/src/workspace/lifecycle/keep_awake.rs",
    "apps/desktop/src/workspace/lifecycle/launch/boot.rs", "apps/desktop/src/workspace/servers/sidecar/cli.rs", "apps/desktop/src/workspace/servers/sidecar/service.rs", "apps/desktop/src/workspace/servers/sidecar/version_notice.rs",
    "crates/browser-pane/src/find.rs", "crates/opencode-kit/src/plain_error.rs", "crates/opencode-plugin-runtime/src/capabilities.rs",
    "crates/opencode-runtime/src/machines/send_reason.rs", "crates/opencode-storage/src/lib.rs", "crates/opencode-ui/build_themes.rs", "crates/opencode-ui/src/themes/bundle.rs",
    "crates/opencode-ui/src/themes/web.rs", "crates/terminal/src/persistent_pty.rs", "features/dictation/src/lib.rs", "features/mcp-apps/src/bridge.rs",
    "features/settings/src/pages/appearance.rs", "features/updater/src/lib.rs", "features/workspace-tools/src/rune_mcp/mod.rs",
]


def rename(text):
    text = re.sub(r"(?<![A-Za-z])OpenCode(?: \(Rune\))?(?: Desktop\b)?", NAME, text)
    # A page of theirs that explains a crash.
    text = re.sub(r"[:：]?\s*https://opencode\.ai/docs/troubleshooting\S*", "", text)
    return re.sub(r"\b([Aa])n " + NAME, r"\1 " + NAME, text)


def everywhere(text):
    """What a text in the catalogs calls by name besides the product: the program, its settings file and its variables."""
    text = rename(text)
    text = re.sub(r"(?<![A-Za-z0-9_/@])\.?opencode(?=\.jsonc?\b|/)", lambda m: m[0].replace("opencode", NAME), text)
    text = re.sub(r"(?<![A-Za-z0-9_./$@])(?<![A-Za-z0-9]-)opencode2?(?![A-Za-z0-9_-]|\.(?:json|ai|d)\b)", "jidai-engine", text)
    return re.sub(r"\bOPENCODE_(?=[A-Z])", "JIDAI_CODE_", text)


def walk(node, path, change):
    if isinstance(node, dict):
        return {k: walk(v, f"{path}.{k}" if path else k, change) for k, v in node.items()}
    if isinstance(node, list):
        return [walk(v, path, change) for v in node]
    return change(path, node) if isinstance(node, str) else node


def rewrite(file, change):
    before = lib.read(file)
    data = json.loads(before)
    after = walk(data, "", change)
    if after == data:
        return 0
    indent = re.search(r"\n( +|\t)\"", before)
    text = json.dumps(after, ensure_ascii=False, indent=indent[1] if indent else None)
    lib.write(file, text + ("\n" if before.endswith("\n") else ""))
    return 1


def catalogs(folders):
    return sum(rewrite(file, lambda path, text: everywhere(text)) for folder in folders for file in sorted(folder.glob("*.json")))


def join():
    """Our own texts join the release's."""
    texts = json.loads(lib.read(WORDS))
    path = lib.ROOT / CATALOGS / "rune/en.json"
    catalog = json.loads(lib.read(path))
    if taken := set(texts) & set(catalog):
        lib.stop(f"words.json: the release has {', '.join(sorted(taken))} already")
    lib.write(path, json.dumps({**catalog, **texts}, ensure_ascii=False, indent=2) + "\n")


def run():
    root = lib.ROOT / CATALOGS
    changed = catalogs([root / "official", root / "rune", root / "fill"])
    for plugin in sorted((lib.ROOT / "plugins").iterdir()):
        if (plugin / "locales").is_dir():
            changed += catalogs([plugin / "locales", plugin / "locales/fill"])
    # The sample data, which the app carries for its own pictures.
    for data in ("fixture.json", "web-plugin-records-en.json"):
        path = lib.ROOT / "apps/desktop/assets" / data
        lib.write(path, re.sub(r"https://opencode\.ai[^\"\s\\\\]*", "", rename(lib.read(path))))
    lib.edit("plugins/plugin.schema.json", ('"title": "OpenCode plugin manifest', f'"title": "{NAME} plugin manifest'))
    if changed < 8:
        lib.stop(f"names: {changed} catalogs renamed, at least 8 expected. Have they moved?")
    join()
    literal = re.compile(r'"(?:[^"\\]|\\.)*"')
    scripts = [*(lib.ROOT / "plugins").glob("*/*.js"), *(lib.ROOT / "plugins").glob("*/plugin.toml")]
    lib.sweep(scripts, r"(?m)^(?!\s*(?://|#)).*(?<![A-Za-z-])OpenCode(?![A-Za-z]).*$", lambda m: rename(m[0]), 15, "texts in the plugins")
    lib.sweep([lib.ROOT / f for f in CODE], literal, lambda m: rename(m[0]), 1, "texts in the code")
    lib.edit(
        "features/office/src/engine/installer.rs",
        ("Update OpenCode to use the Office viewer", f"Update {NAME} to use the Office viewer"),
        ("Another OpenCode window is installing", f"Another {NAME} window is installing"),
    )
    # What the app writes into its log begins with its name.
    lib.sweep(lib.rust(), r'"opencode-rune:', '"jidai-code:', 30, "the log")
    lib.edit("crates/opencode-kit/src/wire_error.rs", ("not OpenCode's answer", "not the engine's answer"))
    lib.edit("crates/win-install/src/product.rs", ('HOMEPAGE: &str = "https://opencode.ai"', 'HOMEPAGE: &str = "https://openjidai.com"'))
    # A page of theirs is never opened, whatever an error says.
    lib.edit("crates/opencode-kit/src/model/go_refusal.rs", ('    if host == "opencode.ai" {', "    if host.is_empty() {"), ('host.strip_suffix(".opencode.ai")', 'host.strip_suffix(".jidai.invalid")'))
    left = [f for f in CODE if re.search(r"(?<![A-Za-z])OpenCode", "".join(literal.findall("\n".join(l for l in lib.read(lib.ROOT / f).splitlines() if not l.lstrip().startswith("//")))))]
    if left:
        lib.stop(f"names: OpenCode is left in {', '.join(left)}")
    return f"{changed} catalogs and {len(CODE)} files of code"
