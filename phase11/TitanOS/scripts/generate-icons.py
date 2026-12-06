#!/usr/bin/env python3
"""Generate the TitanOS application icons (src-tauri/icons).

Deterministic, stdlib-only PNG writer - identical output on every run,
so the checked-in source of truth is this script. Run once after cloning:

    python3 scripts/generate-icons.py
"""
import os
import struct
import zlib

ROOT = os.path.join(os.path.dirname(__file__), "..", "src-tauri", "icons")


def write_png(path: str, size: int) -> None:
    """Solid Titan-indigo application icon with a dark border and weave."""
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            edge = 2 if size <= 32 else max(2, size // 24)
            if x < edge or y < edge or x >= size - edge or y >= size - edge:
                row += bytes((37, 33, 97, 255))
            elif (x + y) % max(7, size // 8) < max(2, size // 16):
                row += bytes((99, 102, 241, 255))
            else:
                row += bytes((79, 70, 229, 255))
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as fh:
        fh.write(png)
    print(f"wrote {path} ({len(png)} bytes)")


if __name__ == "__main__":
    write_png(os.path.join(ROOT, "32x32.png"), 32)
    write_png(os.path.join(ROOT, "128x128.png"), 128)
    write_png(os.path.join(ROOT, "128x128@2x.png"), 256)
