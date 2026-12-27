"""What every hook and rewrite uses: change a text exactly where it is expected, or stop and say what is missing."""
import re
import sys
from pathlib import Path

ROOT = Path()  # packages/desktop of the tree being prepared, set by prepare.py
OWN = set()  # the files in it that are ours, which no table changes
APP = Path(__file__).resolve().parent.parent
HOLE = re.compile(r"\{\{(\w+)\}\}")  # where a text is filled in


def read(path):
    """As it is: Python would turn every kind of line end into one."""
    with open(path, encoding="utf-8", newline="") as f:
        return f.read()


def write(path, text):
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write(text)


def stop(why):
    sys.exit(f"app/prepare.py: {why}")


def edit(file, *pairs):
    """Replaces each old text, which has to be there exactly once."""
    path = ROOT / file
    if not path.is_file():
        stop(f"{file} is gone")
    text = read(path)
    for old, new in pairs:
        n = text.count(old)
        if n != 1:
            stop(f"{file}: expected once, found {n} times:\n{old}")
        text = text.replace(old, new)
    write(path, text)


def sweep(files, pattern, new, least, what):
    """Replaces a pattern everywhere, and stops when there is clearly less of it than there used to be."""
    pattern, n = re.compile(pattern), 0
    for path in files:
        text = read(path)
        after, k = pattern.subn(new, text)
        if after != text:
            write(path, after)
        n += k
    if n < least:
        stop(f"{what}: {n} places, at least {least} expected")
    return n


def cut(file, start, end, new=""):
    """Replaces from the one place `start` stands to where `end` begins after it."""
    path = ROOT / file
    text = read(path)
    if text.count(start) != 1:
        stop(f"{file}: expected once, found {text.count(start)} times:\n{start}")
    a = text.index(start)
    b = text.find(end, a + len(start))
    if b < 0:
        stop(f"{file}: nothing like this after the place to cut:\n{end}")
    write(path, text[:a] + new + text[b:])


def rust(*folders):
    found = (p for f in (folders or ("apps/desktop/src", "crates", "features")) for p in (ROOT / f).rglob("*.rs"))
    return sorted(p for p in found if p not in OWN)
