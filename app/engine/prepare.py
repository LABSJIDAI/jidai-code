#!/usr/bin/env python3
"""Turns a pristine release into the source of jidai-code's engine, in place.

    prepare.py <packages of the release> <bun>

1. own/       our files, laid over the release's
2. hooks/     one subject each: who it says it is, where its folders are, what isn't in it, the page after signing in, the relay
3. names.ts   what is left of the other name in texts

The helpers are those of the client (app/rewrite/lib.py): a place that isn't where it was stops the build and is named.
"""
import importlib.util
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "rewrite"))
import lib  # noqa: E402


def load(path):
    spec = importlib.util.spec_from_file_location(path.stem, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


if __name__ == "__main__":
    lib.ROOT = Path(sys.argv[1]).resolve()
    shutil.copytree(HERE / "own", lib.ROOT, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".DS_Store"))
    for hook in sorted((HERE / "hooks").glob("*.py")):
        load(hook).run()
    subprocess.run([sys.argv[2], str(HERE / "names.ts"), str(lib.ROOT)], check=True)
