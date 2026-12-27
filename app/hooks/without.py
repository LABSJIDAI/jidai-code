"""Texts that nobody meets any more go: about the services of OpenCode's makers (services.py), the release's sounds and
tips, and its old About page. Runs after the hooks that take away what showed them. Where code that is never reached any more still names
such a text, it names nothing; a text that is still used elsewhere stops the compiler."""
import json
import re

import lib

GONE = re.compile(
    r"^(command\.usage\.|dialog\.(model\.unpaid|usageExceeded|provider\.opencode)|model\.presets\.account\.|"
    r"provider\.connect\.(console\.(?!modelsLoading$)|opencode\.)|session\.(go[A-Z]|freeLimit)|settings\.extensions\.console\.|"
    r"settings\.providers\.(console\.|disconnect\.consoleDescription)|ui\.sessionTurn\.(go[A-Z]|freeLimit|budgetLimit|error\.freeUsageExceeded|error\.addCredits)|usage\.)"
)
GONE_TOO = re.compile(
    # Settings brought over from an installed OpenCode: jidai-code has a profile of its own and reads nobody else's.
    r"^rune\.storage\.seed(DroppedDrafts|Failed)\.|"
    # The release's forty-five sounds, and its tips.
    r"^sound\.option\.(?!none$)|^(rune\.)?tips\.(browse|hex|mobile)\.|^settings\.general\.sounds\.interface\.|"
    # What the old About page said.
    r"^settings\.about\.(copyVersionFailed|copyright|description|devVersion|first[A-Z]|illustratedByNames|otherContributor|tagline|trademark|typeset|website|writtenByNames|"
    r"notices\.(crates|eigenpal|fonts|nerdFonts|openMono|title$))|"
    # Three that name the settings file, of which one is shown; `rune.settings.file` says it without the name.
    r"^(error\.chain\.checkConfig|settings\.extensions\.manageConfig|settings\.plugins\.parts\.note)$"
)
MACRO = re.compile(r"\b(?:opencode_i18n::)?(t|key|plural)!\(\s*\"([\w.]+)\"")


def gone(key):
    return bool(GONE.match(key) or GONE_TOO.match(key))


def without(node, path=""):
    out = {}
    for k, v in node.items():
        key = f"{path}.{k}" if path else k
        if isinstance(v, dict):
            v = without(v, key)
            if v:
                out[k] = v
        elif not gone(key):
            out[k] = v
    return out


def texts():
    n = 0
    for file in sorted((lib.ROOT / "crates/opencode-i18n/locales").rglob("*.json")):
        before = lib.read(file)
        data = json.loads(before)
        if not isinstance(data, dict):
            continue
        after = without(data)
        if after != data:
            indent = re.search(r"\n( +|\t)\"", before)
            lib.write(file, json.dumps(after, ensure_ascii=False, indent=indent[1] if indent else None) + ("\n" if before.endswith("\n") else ""))
            n += 1
    if n < 2:
        lib.stop(f"hooks/without.py: {n} catalogs held texts about the services, at least 2 expected")


def closing(text, at):
    """Where the bracket that opens at `at` closes, past strings."""
    depth, i = 0, at
    while i < len(text):
        c = text[i]
        if c == '"':
            i += 1
            while text[i] != '"':
                i += 2 if text[i] == "\\" else 1
        elif c in "([{":
            depth += 1
        elif c in ")]}":
            depth -= 1
            if not depth:
                return i
        i += 1
    lib.stop("hooks/without.py: a text's macro doesn't close")


def unnamed():
    """`t!("…")` of a text that is gone becomes an empty one."""
    n = 0
    for file in lib.rust():
        text, out, at = lib.read(file), [], 0
        for m in MACRO.finditer(text):
            if m.start() < at or not gone(m[2]):
                continue
            open_ = text.index("(", m.start())
            end = closing(text, open_)
            bare = not text[m.end() : end].strip(" ,\n")
            if m[1] == "key":
                lib.stop(f"hooks/without.py: {file.name} keeps the key of {m[2]}")
            out += [text[at : m.start()], '""' if bare and m[1] == "t" else "String::new()"]
            at = end + 1
            n += 1
        if out:
            lib.write(file, "".join(out) + text[at:])
    if n < 80:
        lib.stop(f"hooks/without.py: {n} places named texts of the services, at least 80 expected")


def run():
    unnamed()
    texts()
