"""Paths, the 12 regions of interest (ROIs), conditions and asset settings.

The data root and the analysis repository are read in place and never written. Their locations,
and the source slide and coordinates of each ROI, are kept out of the repository in the git-ignored
file src/pipeline/local_config.json (format: local_config.example.json; another location can be
given with FADEBENCH_LOCAL_CONFIG). FADEBENCH_DATA_ROOT and FADEBENCH_ANALYSIS_ROOT override the paths.
"""
from __future__ import annotations

import json
import os
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
IMG = ROOT / "img"
TMP = ROOT / "env" / "tmp"

LOCAL_CONFIG = Path(os.environ.get("FADEBENCH_LOCAL_CONFIG", Path(__file__).with_name("local_config.json")))
if not LOCAL_CONFIG.exists():
    raise FileNotFoundError(f"{LOCAL_CONFIG} is missing: copy local_config.example.json and fill it in")
_LOCAL = json.loads(LOCAL_CONFIG.read_text(encoding="utf8"))

DATA = Path(os.environ.get("FADEBENCH_DATA_ROOT", _LOCAL["data_root"]))
LAZ = Path(os.environ.get("FADEBENCH_ANALYSIS_ROOT", _LOCAL["analysis_root"]))
OUT = LAZ / "output"
MAIN_TEX = LAZ / "manuscript" / "main.tex"
FIG_DIR = LAZ / "manuscript" / "fig"

ROI_SIZE = 3000          # pixels; 0.25 µm per pixel
MPP = 0.25

# Order and colours follow METHOD_ORDER and seaborn tab10 in analysis/_plot_style.py of the analysis repository.
CONDITIONS = ["original", "desres", "reinhard", "macenko", "vahadane", "pix2pix", "stainnet"]
METHODS = ["reinhard", "macenko", "vahadane", "pix2pix", "stainnet"]
LABELS = {
    "original": "Original",
    "desres": "Reference",
    "reinhard": "Reinhard",
    "macenko": "Macenko",
    "vahadane": "Vahadane",
    "pix2pix": "Pix2Pix",
    "stainnet": "StainNet",
}
COLORS = {
    "original": "#1f77b4",
    "desres": "#ff7f0e",
    "reinhard": "#2ca02c",
    "macenko": "#d62728",
    "vahadane": "#9467bd",
    "pix2pix": "#8c564b",
    "stainnet": "#e377c2",
}
ENCODERS = [  # (column value in the tables, display label)
    ("uni_v2", "UNI-v2"),
    ("virchow", "Virchow"),
    ("conch_v15", "CONCH-v1.5"),
    ("phikon_v2", "Phikon-v2"),
    ("resnet50", "ResNet50"),
]

# Deep Zoom tiles
TILE_SIZE = 512
TILE_OVERLAP = 1
WEBP_METHOD = 6          # the WebP quality is chosen per pyramid in build_tiles.py
THUMB_SIZE = 192
FIG_DPI = 200
FIG_MAX_WIDTH = 2000
FIG_QUALITY = 90
CONTOUR_TOLERANCE = 0.5  # pixels, Douglas-Peucker


@dataclass(frozen=True)
class Roi:
    id: str        # neutral identifier used in every shipped file
    label: str
    group: str     # "paper" (Fig. 2a) or "example" (manual-review set)
    slide: str     # from the local config; never shipped or tracked
    x: int         # from the local config; never shipped or tracked
    y: int         # from the local config; never shipped or tracked

    @property
    def stem(self) -> str:
        return f"{self.slide}_{self.x}_{self.y}"


# Neutral identifiers, labels and groups, in display order.
_ROI_LABELS = [
    ("sample-a", "Sample A", "paper"),
    ("sample-b", "Sample B", "paper"),
    ("sample-c", "Sample C", "paper"),
]
# Manual-review examples shown on the page, labelled 1-9 in this order; example-06 is left out (its nuclei are out of
# focus), and the identifiers stay, so links to the others keep working.
_EXAMPLES_KEPT = ["example-01", "example-02", "example-03", "example-04", "example-05",
                  "example-07", "example-08", "example-09", "example-10"]
_ROI_LABELS += [(rid, f"Example {i}", "example") for i, rid in enumerate(_EXAMPLES_KEPT, start=1)]


def _rois() -> list[Roi]:
    found = _LOCAL.get("rois", {})
    missing = [rid for rid, _, _ in _ROI_LABELS if rid not in found]
    if missing:
        raise KeyError(f"{LOCAL_CONFIG}: no source given for {missing}")
    return [Roi(rid, label, group, found[rid]["slide"], int(found[rid]["x"]), int(found[rid]["y"]))
            for rid, label, group in _ROI_LABELS]


ROIS = _rois()


def roi_tiff(condition: str, roi: Roi) -> Path:
    return DATA / "roi" / f"roi_3000_{condition}" / f"{roi.stem}.tif"


def cellvit_json(condition: str, roi: Roi) -> Path:
    return DATA / "cellvit_outputs" / condition / f"{roi.stem}_cells.json"


def require(paths) -> None:
    """Fail fast: raise if any input is missing."""
    missing = [str(p) for p in paths if not Path(p).exists()]
    if missing:
        raise FileNotFoundError(f"{len(missing)} input(s) missing, first: {missing[:3]}")
