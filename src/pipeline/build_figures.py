"""Web copies of the paper's figures for the lightbox: img/fig/<figure>.webp.

Renders each figure PDF of the manuscript (read-only) with poppler's pdftoppm into a temporary
folder under env/tmp, then saves a WebP of at most FIG_MAX_WIDTH pixels.

Usage: python -m src.pipeline.build_figures
"""
from __future__ import annotations

import subprocess
import tempfile

from PIL import Image

from . import config as C
from .build_data import FIGURES


def pdf_path(stem: str):
    return C.FIG_DIR / stem / f"{stem}.pdf"


def main() -> None:
    C.require(pdf_path(stem) for stem, _, _ in FIGURES)
    out_dir = C.IMG / "fig"
    out_dir.mkdir(parents=True, exist_ok=True)
    C.TMP.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=C.TMP) as tmp:
        for stem, _, name in FIGURES:
            prefix = f"{tmp}/{stem}"
            subprocess.run(["pdftoppm", "-r", str(C.FIG_DPI), "-png", "-singlefile", str(pdf_path(stem)), prefix],
                           check=True)
            img = Image.open(prefix + ".png").convert("RGB")
            if img.width > C.FIG_MAX_WIDTH:
                img = img.resize((C.FIG_MAX_WIDTH, round(img.height * C.FIG_MAX_WIDTH / img.width)), Image.LANCZOS)
            out = out_dir / f"{stem}.webp"
            img.save(out, "WEBP", quality=C.FIG_QUALITY, method=6)
            print(f"{name:22s} {img.width}x{img.height}  {out.stat().st_size / 1024:.0f} KB", flush=True)


if __name__ == "__main__":
    main()
