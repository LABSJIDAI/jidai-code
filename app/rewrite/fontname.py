"""Gives a TrueType or OpenType file another family name: a new name table at the end, everything else untouched."""
import struct


def tables(data):
    n = struct.unpack(">H", data[4:6])[0]
    return {data[12 + i * 16 : 16 + i * 16]: struct.unpack(">III", data[16 + i * 16 : 28 + i * 16]) for i in range(n)}


def names(data):
    offset = tables(data)[b"name"][1]
    count, strings = struct.unpack(">HH", data[offset + 2 : offset + 6])
    for i in range(count):
        platform, _, _, name, length, at = struct.unpack(">6H", data[offset + 6 + i * 12 : offset + 18 + i * 12])
        if platform == 3:
            yield name, data[offset + strings + at : offset + strings + at + length].decode("utf-16-be")


def total(chunk):
    chunk += b"\0" * (-len(chunk) % 4)
    return sum(struct.unpack(f">{len(chunk) // 4}I", chunk)) & 0xFFFFFFFF


def rename(data, family, style):
    ascii_name = f"{family.replace(' ', '')}-{style.replace(' ', '')}"
    keep = {k: v for k, v in names(data) if k in (0, 5, 7, 8, 9, 10, 11, 12, 13, 14)}
    new = {**keep, 1: family, 2: style, 3: f"{ascii_name};jidai-code", 4: f"{family} {style}", 6: ascii_name}
    records, strings = b"", b""
    for key in sorted(new):
        text = new[key].encode("utf-16-be")
        records += struct.pack(">6H", 3, 1, 0x409, key, len(text), len(strings))
        strings += text
    table = struct.pack(">HHH", 0, len(new), 6 + len(records)) + records + strings
    out = bytearray(data + b"\0" * (-len(data) % 4))
    at = len(out)
    out += table + b"\0" * (-len(table) % 4)
    for i in range(struct.unpack(">H", data[4:6])[0]):
        entry = 12 + i * 16
        if data[entry : entry + 4] == b"name":
            out[entry + 4 : entry + 16] = struct.pack(">III", total(table), at, len(table))
    head = tables(data)[b"head"][1]
    out[head + 8 : head + 12] = b"\0\0\0\0"
    out[head + 8 : head + 12] = struct.pack(">I", (0xB1B0AFBA - total(bytes(out))) & 0xFFFFFFFF)
    return bytes(out)
