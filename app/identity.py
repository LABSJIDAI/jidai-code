#!/usr/bin/env python3
"""Looks for the other name in the finished app.

    identity.py [<jidai-code.app>]                                                     (npm run identity)
    identity.py <prepared packages/desktop> [<jidai-code.app> [<the phone's page>]]    (the build)
    identity.py --profile <folder>                                                     the names of what the app has written there

Reads every text of the app, every text and address in the program itself, in its engine and in the browser and Office programs, the data and
documents beside them, every file name in the app, and the page a paired phone opens, which is packed inside the engine. What is found has to be explained by a line of identity-allowed.txt, else this exits with 1. A line there that explains nothing any
more is said as well: then a trace is gone, and so should the line be. The engine is explained by nothing: a line for it is refused.

The name in small letters stands in thousands of places where the program's parts know each other by it (`@opencode/plugin`, `opencode.tool.read`), and plugins depend on
them. Looked for are those that leave the computer or that a person comes across (SMALL).
"""
import json
import os
import re
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
PATTERN = r"(?<![A-Za-z])Open ?Code|\bopencode\.ai|\banoma\.ly|\banomalyco/|\bAnomaly\b"
# Headers to a model's provider and to a tool server, addresses, also as a pattern that lets them in, a command, where a company lays down its
# rules, and names of files that people get to see.
SMALL = r"x-opencode-(?:session|parent|project|client|org)|ai\.opencode/|models\.opencode|/bin/opencode\b|opencode-(?:debug|perf|capture)-|opencode-rune [\d{]|opencode\.gitconfig|co\.anomaly\.opencode/|AI_AGENT\W{1,8}opencode|serviceName:\s?\"opencode\"|opencode\\\.ai|ai\.opencode\.managed|Policies\\{1,2}opencode|update opencode-worker|opencode auth login|\"opencode\", ?\"auth\.json\"|opencode\.(?:export|debug\.manifest)\."
NAME, BYTES = re.compile(PATTERN), re.compile(f"{PATTERN}|{SMALL}".encode())


def allowed():
    out = []
    for line in (HERE / "identity-allowed.txt").read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.startswith("#"):
            where, pattern = line.split("  #")[0].split(None, 1)
            if where == "engine":
                sys.exit(f"identity-allowed.txt: nothing in the engine is excused, so this line can't stay: {line}")
            out.append((where, re.compile(pattern.strip()), line))
    return out


def texts(tree):
    def walk(node, path):
        if isinstance(node, dict):
            for k, v in node.items():
                yield from walk(v, f"{path}.{k}" if path else k)
        elif isinstance(node, str):
            yield path, node

    for folder in [tree / "crates/opencode-i18n/locales", *(tree / "plugins").glob("*/locales")]:
        plugin = "" if folder.parent.name == "opencode-i18n" else f"plugin.{folder.parent.name}."
        for file in folder.rglob("*.json"):
            for key, text in walk(json.loads(file.read_text(encoding="utf-8")), ""):
                if NAME.search(text):
                    yield "text", f"{plugin}{key}: {text}"
    # What the program calls itself when it asks somebody. Rust packs its texts without a gap, so this can't be seen in the finished program.
    for file in [*(tree / "crates").rglob("*.rs"), *(tree / "apps").rglob("*.rs")]:
        for line in file.read_text(encoding="utf-8").splitlines():
            if re.search(r"user[-_]agent", line, re.I) and NAME.search(line) and not line.lstrip().startswith("//"):
                yield "text", f"{file.relative_to(tree)}: {line.strip()[:200]}"
            # The name by itself is a text too. Left out: an OpenCode somebody has beside this one, other systems, and what is never shown.
            elif re.search(r'"OpenCode["\s.(]', line) and not line.lstrip().startswith("//") and not re.search(r"/cookies/|stor(?:y|ies)|tests?[/.]|/win/|desktop-thin|/codegen/", str(file)):
                yield "text", f"{file.relative_to(tree)}: {line.strip()[:200]}"
    for file in [*(tree / "plugins").glob("*/*.js"), *(tree / "plugins").glob("*/plugin.toml")]:
        for line in file.read_text(encoding="utf-8").splitlines():
            if NAME.search(line) and not line.lstrip().startswith(("//", "#", "*")):
                yield "plugin", f"{file.parent.name}/{file.name}: {line.strip()[:200]}"


def program(app):
    for file in app.rglob("*"):
        if NAME.search(file.name) or re.search(r"opencode", file.name, re.I):
            yield "file", str(file.relative_to(app))
    resources = app / "Contents/Resources"
    for file in resources.rglob("*"):
        if file.is_file() and file.suffix in (".json", ".md", ".css", ".html") and "node_modules" not in file.parts:
            for line in file.read_text(encoding="utf-8", errors="replace").splitlines():
                for m in NAME.finditer(line):
                    yield "data", f"{file.relative_to(resources)}: {line[max(0, m.start() - 60) : m.end() + 60].strip()}"
    for kind, file in (("program", "Contents/MacOS/jidai-code"), ("program", "Contents/Info.plist"), ("engine", "Contents/Resources/jidai-engine")):
        yield from inside(kind, app / file)
    for file in sorted((app / "Contents/Helpers").rglob("*")):
        if file.is_file() and not file.is_symlink() and file.suffix not in (".pak", ".html"):
            yield from inside("helper", file)


def inside(kind, file):
    """What can be read in a file that isn't text."""
    data = file.read_bytes()
    for m in BYTES.finditer(data):
        around = data[max(0, m.start() - 60) : m.end() + 60]
        yield kind, re.sub(rb"[^\x20-\x7e]+", b"~", around).decode("ascii").strip()


def page(folder):
    for file in sorted(folder.rglob("*")):
        if file.is_file() and file.suffix != ".br" and file.name != "THIRD_PARTY_NOTICES.md":
            if NAME.search(file.name) or re.search(r"opencode", file.name, re.I):
                yield "file", f"page/{file.relative_to(folder)}"
            for _, what in inside("page", file):
                yield "page", f"{re.sub(r'[.][0-9a-f]{12}[.]', '.', file.name)}: {what}"


def profile(folder):
    """What the app has written with the other name in a file's or folder's name. A link by the old name is for earlier builds and leads to ours. What a person's own
    projects and packages are called is theirs."""
    if not folder or not os.path.isdir(folder):
        sys.exit(f"identity.py --profile: there is no folder {folder}")
    bad, read = [], 0
    for at, folders, files in os.walk(folder):
        folders[:] = [f for f in folders if f not in ("node_modules", "objects") and not os.path.islink(os.path.join(at, f))]
        read += len(folders) + len(files)
        bad += [os.path.relpath(os.path.join(at, name), folder) for name in [*folders, *files] if re.search("opencode", name, re.I) and not os.path.islink(os.path.join(at, name))]
    for name in sorted(bad):
        print(f"     {name}")
    print(f"{read} names read, {len(bad)} are not ours")
    return 1 if bad else 0


def last_build():
    """Where the build works, and the app it made last."""
    work = Path(os.environ.get("JIDAI_BUILD_DIR") or Path.home() / "Library/Caches/jidai-code-build")
    release = (HERE / "OPENCODE_VERSION").read_text().strip()
    apps = sorted((HERE.parent / "dist").glob("**/jidai-code.app"), key=lambda p: p.stat().st_mtime)
    return work / f"opencode-{release}/packages/desktop", apps[-1] if apps else None, work / "page"


def main(tree=None, app=None, phone=None):
    if tree == "--profile":
        return profile(app)
    if tree is None or tree.endswith(".app"):
        source, last, folder = last_build()
        tree, app, phone = source, tree or last, folder
        if not app or not Path(app).is_dir():
            sys.exit(f"identity.py: there is no app to read ({app or 'nothing in dist/'}). app/build.sh makes one.")
        print(f"Reading {app}")
    rules, used, bad = allowed(), Counter(), Counter()
    found = list(texts(Path(tree))) + (list(program(Path(app))) if app else []) + (list(page(Path(phone))) if phone else [])
    for where, what in found:
        rule = next((r for r in rules if r[0] == where and r[1].search(what)), None)
        if rule:
            used[rule[2]] += 1
        else:
            bad[f"{where}  {what}"] += 1
    for what, n in bad.most_common():
        print(f"{n:4} {what}")
    looked = {"text", "plugin"} | ({"file", "data", "program", "helper"} if app else set()) | ({"page"} if phone else set())
    idle = [r[2] for r in rules if not used[r[2]] and r[0] in looked]
    for line in idle:
        print(f"     no longer needed: {line}")
    print(f"{sum(used.values())} places are explained, {sum(bad.values())} are not")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:]))
