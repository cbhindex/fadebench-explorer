"""Nucleus contours of the 12 ROIs in 7 conditions, as compact binary files.

Reads the CellViT JSON of each ROI and condition on the data drive, read-only. Every cell with a
non-empty contour is one nucleus; its contour ((x, y) points in ROI pixels) is simplified with the
Douglas-Peucker algorithm and written to img/overlay/<roi>/<condition>.bin:

    magic  b"FBC1"
    n      uint32           number of nuclei
    m      uint32           total number of points
    offsets uint32 * (n+1)  start index of each polygon's points; offsets[n] == m
    xy     int16 * 2m       x, y of each point (polygons are implicitly closed)

All little-endian.

Usage: python -m src.pipeline.build_overlays
"""
from __future__ import annotations

import json
import struct

import numpy as np

from . import config as C

MAGIC = b"FBC1"


def douglas_peucker(points: np.ndarray, tol: float) -> np.ndarray:
    """Simplify an open polyline; keeps the first and last point."""
    if len(points) < 3:
        return points
    keep = np.zeros(len(points), dtype=bool)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        i, j = stack.pop()
        if j <= i + 1:
            continue
        a, b = points[i], points[j]
        seg = b - a
        seg_len = np.hypot(*seg)
        mid = points[i + 1:j]
        if seg_len == 0:
            d = np.hypot(*(mid - a).T)
        else:
            d = np.abs(seg[0] * (mid[:, 1] - a[1]) - seg[1] * (mid[:, 0] - a[0])) / seg_len
        k = int(np.argmax(d))
        if d[k] > tol:
            keep[i + 1 + k] = True
            stack.append((i, i + 1 + k))
            stack.append((i + 1 + k, j))
    return points[keep]


def simplify_closed(contour: np.ndarray, tol: float) -> np.ndarray:
    """Simplify a closed polygon given without a repeated first point."""
    if len(contour) <= 4:
        return contour
    ring = np.vstack([contour, contour[:1]])
    out = douglas_peucker(ring, tol)[:-1]
    return out if len(out) >= 3 else contour


def load_contours(condition: str, roi: C.Roi) -> list[np.ndarray]:
    path = C.cellvit_json(condition, roi)
    with path.open() as f:
        data = json.load(f)
    if "cells" not in data:
        raise ValueError(f"{path}: no 'cells' key")
    return [np.asarray(c["contour"], dtype=np.float64) for c in data["cells"] if c.get("contour")]


def encode(polys: list[np.ndarray]) -> bytes:
    lengths = [len(p) for p in polys]
    offsets = np.concatenate([[0], np.cumsum(lengths)]).astype("<u4")
    xy = np.vstack(polys).round() if polys else np.zeros((0, 2))
    if xy.size and (xy.min() < -32768 or xy.max() > 32767):
        raise ValueError("contour coordinates outside int16")
    return MAGIC + struct.pack("<II", len(polys), int(offsets[-1])) + offsets.tobytes() + xy.astype("<i2").tobytes()


def decode(buf: bytes) -> list[np.ndarray]:
    if buf[:4] != MAGIC:
        raise ValueError("not an FBC1 contour file")
    n, m = struct.unpack_from("<II", buf, 4)
    offsets = np.frombuffer(buf, dtype="<u4", count=n + 1, offset=12)
    xy = np.frombuffer(buf, dtype="<i2", count=2 * m, offset=12 + 4 * (n + 1)).reshape(-1, 2)
    return [xy[offsets[i]:offsets[i + 1]] for i in range(n)]


def main() -> None:
    tasks = [(r, c) for r in C.ROIS for c in C.CONDITIONS]
    C.require(C.cellvit_json(c, r) for r, c in tasks)
    total_in = total_out = 0
    for roi, condition in tasks:
        contours = load_contours(condition, roi)
        polys = [simplify_closed(p, C.CONTOUR_TOLERANCE) for p in contours]
        total_in += sum(len(p) for p in contours)
        total_out += sum(len(p) for p in polys)
        buf = encode(polys)
        if len(decode(buf)) != len(contours):
            raise RuntimeError(f"{roi.id} {condition}: round trip lost nuclei")
        out = C.IMG / "overlay" / roi.id / f"{condition}.bin"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(buf)
        print(f"{roi.id:11s} {condition:9s} {len(polys):5d} nuclei  {len(buf) / 1024:7.1f} KB", flush=True)
    print(f"done: {len(tasks)} files; points {total_in} -> {total_out}")


if __name__ == "__main__":
    main()
