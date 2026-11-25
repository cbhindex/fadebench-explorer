"""Colour fidelity of a tile pyramid against its source image (shared by build_tiles and verify)."""
from __future__ import annotations

import math
from pathlib import Path

import numpy as np
from PIL import Image
from skimage.color import deltaE_ciede2000, rgb2lab

from . import config as C


def stitch_full_level(files_dir: Path, size: int = C.ROI_SIZE) -> np.ndarray:
    """Rebuild the full-resolution image from the tiles of the deepest level."""
    level = math.ceil(math.log2(size))
    out = np.zeros((size, size, 3), dtype=np.uint8)
    n = math.ceil(size / C.TILE_SIZE)
    for col in range(n):
        for row in range(n):
            tile = np.asarray(Image.open(files_dir / str(level) / f"{col}_{row}.webp").convert("RGB"))
            ox = C.TILE_OVERLAP if col else 0
            oy = C.TILE_OVERLAP if row else 0
            x0, y0 = col * C.TILE_SIZE, row * C.TILE_SIZE
            w = min(C.TILE_SIZE, size - x0)
            h = min(C.TILE_SIZE, size - y0)
            out[y0:y0 + h, x0:x0 + w] = tile[oy:oy + h, ox:ox + w]
    return out


def block_mean(lab: np.ndarray, k: int = 8) -> np.ndarray:
    h, w, _ = lab.shape
    h -= h % k
    w -= w % k
    return lab[:h, :w].reshape(h // k, k, w // k, k, 3).mean(axis=(1, 3))


def fidelity(src_rgb: np.ndarray, files_dir: Path) -> dict:
    """block_de: mean ΔE00 of 8 x 8-pixel block means; mean_shift: ΔE00 between the image means;
    pixel_de: mean per-pixel ΔE00 on every second pixel in each direction."""
    src = rgb2lab(src_rgb)
    web = rgb2lab(stitch_full_level(files_dir))
    return {
        "block_de": float(deltaE_ciede2000(block_mean(src), block_mean(web)).mean()),
        "mean_shift": float(deltaE_ciede2000(src.reshape(-1, 3).mean(0)[None], web.reshape(-1, 3).mean(0)[None])[0]),
        "pixel_de": float(deltaE_ciede2000(src[::2, ::2], web[::2, ::2]).mean()),
    }
