"""Deep Zoom (DZI) tile pyramids of the 13 ROIs in 7 conditions, and one thumbnail per ROI.

Reads page 0 (3000 x 3000 RGB) of each ROI TIFF on the data drive, read-only, and writes
img/tiles/<roi>/<condition>.dzi with img/tiles/<roi>/<condition>_files/<level>/<col>_<row>.webp,
img/thumbs/<roi>.webp (from the faded Original) and img/tiles/manifest.json.

Each pyramid is encoded at the first WebP setting in WEBP_QUALITIES whose full-resolution level
meets the build targets (8 x 8 block ΔE00 <= BUILD_BLOCK_DE, mean-colour shift <= BUILD_SHIFT),
which are stricter than the limits that verify.py enforces. Lossy WebP halves the chroma resolution,
which can shift the mean colour of strongly saturated images; lossless WebP is the last resort.

Usage: python -m src.pipeline.build_tiles [--workers N]
"""
from __future__ import annotations

import argparse
import json
import math
import shutil
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import tifffile
from PIL import Image

from . import config as C
from .quality import fidelity

WEBP_QUALITIES: list[int | str] = [90, 93, 96, "lossless"]
BUILD_BLOCK_DE = 0.45
BUILD_SHIFT = 0.15

DZI_XML = (
    '<?xml version="1.0" encoding="UTF-8"?>\n'
    '<Image xmlns="http://schemas.microsoft.com/deepzoom/2008" Format="webp" '
    'Overlap="{overlap}" TileSize="{tile}"><Size Width="{w}" Height="{h}"/></Image>\n'
)


def read_roi(path: Path) -> np.ndarray:
    img = tifffile.imread(path, key=0)
    if img.shape != (C.ROI_SIZE, C.ROI_SIZE, 3) or img.dtype != np.uint8:
        raise ValueError(f"{path}: expected {C.ROI_SIZE}x{C.ROI_SIZE}x3 uint8, got {img.shape} {img.dtype}")
    return img


def level_sizes(size: int) -> list[int]:
    """Edge length of every DZI level, from level 0 (1 pixel) to the full image."""
    max_level = math.ceil(math.log2(size))
    return [math.ceil(size / 2 ** (max_level - level)) for level in range(max_level + 1)]


def write_pyramid(img: np.ndarray, files_dir: Path, quality: int | str) -> int:
    """Write every level's tiles into files_dir; return the number of tiles."""
    sizes = level_sizes(img.shape[0])
    current = Image.fromarray(img)
    n = 0
    for level in range(len(sizes) - 1, -1, -1):
        size = sizes[level]
        if current.size != (size, size):
            current = current.resize((size, size), Image.LANCZOS)
        level_dir = files_dir / str(level)
        level_dir.mkdir(parents=True)
        cols = math.ceil(size / C.TILE_SIZE)
        for col in range(cols):
            for row in range(cols):
                x0 = col * C.TILE_SIZE - (C.TILE_OVERLAP if col else 0)
                y0 = row * C.TILE_SIZE - (C.TILE_OVERLAP if row else 0)
                x1 = min(size, (col + 1) * C.TILE_SIZE + C.TILE_OVERLAP)
                y1 = min(size, (row + 1) * C.TILE_SIZE + C.TILE_OVERLAP)
                options = ({"lossless": True, "quality": 100, "method": 4} if quality == "lossless"
                           else {"quality": quality, "method": C.WEBP_METHOD})
                current.crop((x0, y0, x1, y1)).save(level_dir / f"{col}_{row}.webp", "WEBP", **options)
                n += 1
    return n


def build_one(task: tuple[str, str]) -> dict:
    roi_id, condition = task
    roi = next(r for r in C.ROIS if r.id == roi_id)
    img = read_roi(C.roi_tiff(condition, roi))
    out_dir = C.IMG / "tiles" / roi.id
    out_dir.mkdir(parents=True, exist_ok=True)
    final = out_dir / f"{condition}_files"
    staging = out_dir / f".{condition}_files.partial"
    for quality in WEBP_QUALITIES:
        if staging.exists():
            shutil.rmtree(staging)
        n = write_pyramid(img, staging, quality)
        fid = fidelity(img, staging)
        if fid["block_de"] <= BUILD_BLOCK_DE and fid["mean_shift"] <= BUILD_SHIFT:
            break
    else:
        shutil.rmtree(staging)
        raise RuntimeError(f"{roi_id} {condition}: no WebP quality meets the targets ({fid})")
    if final.exists():
        shutil.rmtree(final)
    staging.rename(final)
    (out_dir / f"{condition}.dzi").write_text(
        DZI_XML.format(overlap=C.TILE_OVERLAP, tile=C.TILE_SIZE, w=img.shape[1], h=img.shape[0]))
    if condition == "original":
        thumbs = C.IMG / "thumbs"
        thumbs.mkdir(parents=True, exist_ok=True)
        Image.fromarray(img).resize((C.THUMB_SIZE, C.THUMB_SIZE), Image.LANCZOS).save(
            thumbs / f"{roi.id}.webp", "WEBP", quality=85, method=6)
    return {"roi": roi_id, "condition": condition, "tiles": n, "quality": quality,
            **{k: round(v, 4) for k, v in fid.items()}}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--workers", type=int, default=12)
    args = ap.parse_args()
    tasks = [(r.id, c) for r in C.ROIS for c in C.CONDITIONS]
    C.require(C.roi_tiff(c, next(r for r in C.ROIS if r.id == rid)) for rid, c in tasks)
    rows = []
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        for row in pool.map(build_one, tasks):
            rows.append(row)
            print(f"{row['roi']:11s} {row['condition']:9s} {row['quality']} block ΔE00 {row['block_de']:.3f} "
                  f"shift {row['mean_shift']:.3f}", flush=True)
    (C.IMG / "tiles" / "manifest.json").write_text(json.dumps(
        {"tileSize": C.TILE_SIZE, "overlap": C.TILE_OVERLAP, "format": "webp", "pyramids": rows}, indent=1))
    qs = [r["quality"] for r in rows]
    print(f"done: {len(rows)} pyramids, {sum(r['tiles'] for r in rows)} tiles; "
          f"settings {', '.join(f'{q}: {qs.count(q)}' for q in WEBP_QUALITIES)}")


if __name__ == "__main__":
    main()
