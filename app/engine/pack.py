"""Packs programs into one file, so that what they have in common is in it once.

    pack.py OUT PROGRAM...        each stands in it under its file's name without the ending
"""
import lzma
import sys
import tarfile
from pathlib import Path

# Far enough back to see the same place in the program before. Whoever takes one out needs as much memory for a few seconds.
WINDOW = 256 << 20


def main(out, *programs):
    sizes = [Path(p).stat().st_size for p in programs]
    if max(sizes) > WINDOW:
        sys.exit("app/engine/pack.py: the programs have outgrown WINDOW and would no longer be packed together")
    filters = [{"id": lzma.FILTER_LZMA2, "preset": 6, "dict_size": WINDOW}]
    part = Path(out + ".part")
    with lzma.open(part, "wb", format=lzma.FORMAT_XZ, filters=filters) as packed, tarfile.open(fileobj=packed, mode="w|") as archive:
        for path, size in zip(map(Path, programs), sizes):
            entry = tarfile.TarInfo(path.stem)
            entry.size, entry.mode = size, 0o755
            with open(path, "rb") as program:
                archive.addfile(entry, program)
    part.rename(out)
    print(f"{sum(sizes) >> 20} MB in {part.with_name(Path(out).name).stat().st_size >> 20} MB")


main(*sys.argv[1:])
