#!/usr/bin/env python3
"""Turns a pristine OpenCode release into jidai-code's source.

    prepare.py <pristine packages/desktop> [<packages/desktop to compile>]

1. own/        our files, laid over the release's
2. english.py  one language is left
3. hooks/      one subject each: the few lines of theirs that call ours (*.patch, *.py)
4. rewrite/    what repeats: names, corners, colours, icons
5. screens/    one screen or part of one each: how it is laid out, over what the rewrites have left
6. gui/        our panels, as a built-in plugin

With a second folder the result is copied there, touching only what differs, so that a build compiles no more than it has to.
"""
import importlib.util
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "rewrite"))
import lib  # noqa: E402

REWRITES = ["colours", "letters", "face", "shape", "names"]


def load(path):
    spec = importlib.util.spec_from_file_location(path.stem, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def prepare(desktop):
    lib.ROOT = desktop
    lib.OWN = {desktop / p.relative_to(HERE / "own") for p in (HERE / "own").rglob("*") if p.is_file()}
    shutil.copytree(HERE / "own", desktop, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".DS_Store"))
    load(HERE / "english.py").run()
    for hook in sorted((HERE / "hooks").iterdir()):
        if hook.suffix == ".patch":
            repo = desktop.parent.parent
            done = subprocess.run(["git", "-C", str(repo), "apply", "--whitespace=nowarn", str(hook)], capture_output=True, text=True)
            if done.returncode:
                lib.stop(f"hooks/{hook.name} no longer applies:\n{done.stderr}")
        elif hook.suffix == ".py":
            load(hook).run()
    for name in REWRITES:
        said = load(HERE / "rewrite" / f"{name}.py").run()
        print(f"    {name}: {said}")
    for screen in sorted((HERE / "screens").glob("*.py")):
        load(screen).run()
    shutil.copytree(HERE.parent / "gui", desktop / "plugins/jidai-code", dirs_exist_ok=True, ignore=shutil.ignore_patterns(".DS_Store"))


def sync(source, target):
    """Copies what differs and removes what is gone. Untouched files keep their dates, which is what cargo goes by."""
    ours, changed = set(), 0
    for path in source.rglob("*"):
        rel = path.relative_to(source)
        if path.is_dir() and not path.is_symlink():
            continue
        ours.add(rel)
        to = target / rel
        if path.is_symlink():
            if not (to.is_symlink() and to.readlink() == path.readlink()):
                to.parent.mkdir(parents=True, exist_ok=True)
                to.unlink(missing_ok=True)
                to.symlink_to(path.readlink())
            continue
        if not to.is_file() or to.is_symlink() or to.stat().st_size != path.stat().st_size or to.read_bytes() != path.read_bytes():
            to.parent.mkdir(parents=True, exist_ok=True)
            to.unlink(missing_ok=True)
            shutil.copy(path, to)
            changed += 1
    for path in sorted(target.rglob("*"), reverse=True):
        rel = path.relative_to(target)
        if rel.parts[0] == "target" or rel in ours:
            continue
        if path.is_symlink() or path.is_file():
            path.unlink()
            changed += 1
        elif not any(path.iterdir()):
            path.rmdir()
    return changed


if __name__ == "__main__":
    pristine = Path(sys.argv[1]).resolve()
    prepare(pristine)
    if len(sys.argv) > 2:
        print(f"    {sync(pristine, Path(sys.argv[2]).resolve())} files differ from the last build")
