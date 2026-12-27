#!/usr/bin/env python3
"""Writes the icons of our own panels (gui/icons) from face/icons.txt. The app's other icons are made when it is built."""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "rewrite"))
import face  # noqa: E402

for name, rows in face.drawings().items():
    if name.startswith("jidai-"):
        (HERE.parent / "gui/icons" / f"{name}.svg").write_text(face.svg(rows), encoding="utf-8")
