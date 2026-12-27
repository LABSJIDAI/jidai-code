#!/usr/bin/env python3
"""The licences of the Rust packages inside the browser and Office programs, for the Licences page, written as engine/licences.ts writes the engine's:
packages by licence, then every licence text once.

    crates.py <target> <folder of a program>…
"""
import json
import re
import subprocess
import sys
from pathlib import Path


def packages(target, folder):
    """What ends up in the program: neither what only builds or tests it, nor what is for other systems."""
    data = json.loads(subprocess.run(
        ["cargo", "metadata", "--format-version", "1", "--locked", "--offline", "--filter-platform", target], cwd=folder, capture_output=True, text=True, check=True
    ).stdout)
    nodes = {n["id"]: n for n in data["resolve"]["nodes"]}
    seen, todo = set(), [data["resolve"]["root"]]
    while todo:
        node = todo.pop()
        if node not in seen:
            seen.add(node)
            todo += [d["pkg"] for d in nodes[node]["deps"] if any(k["kind"] is None for k in d["dep_kinds"])]
    return [p for p in data["packages"] if p["id"] in seen and p["source"]]


def texts(package):
    folder = Path(package["manifest_path"]).parent
    found = [f for f in sorted(folder.iterdir()) if f.is_file() and re.match(r"(licen[cs]e|copying|notice|unlicense)", f.name, re.I) and f.suffix not in (".rs", ".toml")]
    # A package that is one of many in a repository keeps its licence at the top of it.
    if not found and "/git/checkouts/" in str(folder):
        while folder.parent.parent.name != "checkouts":
            folder = folder.parent
            found = [f for f in sorted(folder.iterdir()) if f.is_file() and re.match(r"(licen[cs]e|copying|notice)", f.name, re.I)]
            if found:
                break
    return [f.read_text(encoding="utf-8", errors="replace").replace("\r\n", "\n").strip() for f in found]


def main(target, *folders):
    found = {}
    for folder in folders:
        for p in packages(target, folder):
            found[p["name"], p["version"]] = p
    if len(found) < 120:
        sys.exit(f"app/crates.py: only {len(found)} packages found, at least 120 expected")
    said, bare = {}, 0
    rows = []
    for (name, version), p in sorted(found.items()):
        mine = texts(p)
        bare += not mine
        for text in mine:
            said.setdefault(text, []).append(name)
        rows.append(f"| `{name}` | `{version}` | {p['license'] or 'see its source'} | {'`' + p['repository'] + '`' if p['repository'] else ''} |")
    print("## 9. The Browser's and the Office Preview's Packages\n")
    print("The browser contains Chromium and the Chromium Embedded Framework (section 5). Their notices are in the app, in `Contents/Helpers/jidai-code Browser.app/Contents/Resources`.")
    print(f"Both programs contain the following {len(rows)} Rust packages.\n")
    print("| Package | Version | Licence | Source |\n| --- | --- | --- | --- |")
    print("\n".join(rows) + "\n")
    for text, names in said.items():
        names = sorted(set(names))
        print("### " + (f"{', '.join(names[:4])} and {len(names) - 4} more" if len(names) > 4 else ", ".join(names)) + "\n")
        print("```text\n" + text.replace("```", "'''") + "\n```\n")
    print(f"    licences: {len(rows)} packages, {len(said)} texts, {bare} packages without a text of their own", file=sys.stderr)


if __name__ == "__main__":
    main(*sys.argv[1:])
