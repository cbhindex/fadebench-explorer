"""Checks every derived asset against its source; exits non-zero on any failure.

1. inputs exist; page 0 of every ROI TIFF is 3000 x 3000 RGB; every tile pyramid is complete
2. rois.json numbers equal the per-ROI tables (and info.json of the 10 examples within 5e-5)
3. nucleus counts equal the CellViT JSON and the decoded contour files
4. results.json: per-WSI values re-aggregate to every overall estimate within 1e-8; verdicts follow the CIs
5. image quality of every tile pyramid against its source (8 x 8 block ΔE00, mean-colour shift)
6. no slide code or ROI coordinate in any shipped text file (img/, and dist/ when it exists)
7. size of img/

Usage: python -m src.pipeline.verify [--skip-images] [--workers N]
A JSON report is written to env/tmp/verify_report.json.
"""
from __future__ import annotations

import argparse
import json
import math
import re
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
import tifffile

from . import config as C
from .build_data import STAIN_ENDPOINT, T
from .build_overlays import decode, load_contours
from .build_tiles import level_sizes, read_roi
from .quality import fidelity

FAILS: list[str] = []
REPORT: dict = {}


def check(ok: bool, msg: str) -> None:
    if not ok:
        FAILS.append(msg)
        print("FAIL:", msg, flush=True)


def load(name: str):
    return json.loads((C.IMG / "data" / name).read_text(encoding="utf8"))


# 1 -----------------------------------------------------------------
def check_inputs_and_tiles() -> None:
    for roi in C.ROIS:
        for c in C.CONDITIONS:
            tif = C.roi_tiff(c, roi)
            check(tif.exists(), f"missing {tif}")
            check(C.cellvit_json(c, roi).exists(), f"missing CellViT JSON {roi.id} {c}")
            if tif.exists():
                with tifffile.TiffFile(tif) as t:
                    check(t.pages[0].shape == (C.ROI_SIZE, C.ROI_SIZE, 3), f"{roi.id} {c}: page 0 shape {t.pages[0].shape}")
            base = C.IMG / "tiles" / roi.id
            check((base / f"{c}.dzi").exists(), f"missing {roi.id}/{c}.dzi")
            for level, size in enumerate(level_sizes(C.ROI_SIZE)):
                n = math.ceil(size / C.TILE_SIZE)
                have = len(list((base / f"{c}_files" / str(level)).glob("*.webp")))
                check(have == n * n, f"{roi.id} {c} level {level}: {have} tiles, expected {n * n}")
        check((C.IMG / "thumbs" / f"{roi.id}.webp").exists(), f"missing thumbnail {roi.id}")
    print("1 inputs and tile pyramids checked", flush=True)


# 2, 3 --------------------------------------------------------------
def check_rois() -> None:
    data = {r["id"]: r for r in load("rois.json")["rois"]}
    de = pd.read_csv(T["de_roi"])
    cv = pd.read_csv(T["cv_roi"])
    info = {}
    for f in (C.DATA / "manual_review").glob("*/info.json"):
        j = json.loads(f.read_text())
        info[(j["case_id"], j["x_coord"], j["y_coord"])] = j
    check(len(info) == 10, f"{len(info)} info.json files in manual_review")
    for roi in C.ROIS:
        r = data[roi.id]
        d = de[(de.case_id == roi.slide) & (de.x_coord == roi.x) & (de.y_coord == roi.y)].set_index("method")
        k = cv[(cv.case_id == roi.slide) & (cv.x_coord == roi.x) & (cv.y_coord == roi.y)].set_index("method")
        m = r["metrics"]
        check(m["original"]["de"] == float(d.baseline_delta_e.iloc[0]), f"{roi.id} original de")
        check(m["original"]["pq"] == float(k.loc["original", "PQ"]), f"{roi.id} original pq")
        for meth in C.METHODS:
            check(m[meth]["de"] == float(d.loc[meth, "method_delta_e"]), f"{roi.id} {meth} de")
            check(m[meth]["rde"] == float(d.loc[meth, "recovery_delta_e"]), f"{roi.id} {meth} rde")
            check(m[meth]["pq"] == float(k.loc[meth, "PQ"]), f"{roi.id} {meth} pq")
            check(m[meth]["rpq"] == float(k.loc[meth, "recovery_PQ"]), f"{roi.id} {meth} rpq")
        check(set(m["desres"]) == {"nuclei"}, f"{roi.id} desres has metrics other than nuclei")
        if roi.group == "example":
            j = info.get((roi.slide, roi.x, roi.y))
            check(j is not None, f"{roi.id}: no info.json")
            if j:
                for c in ["original"] + C.METHODS:
                    check(abs(m[c]["de"] - j["conditions"][c]["delta_e00_vs_desres"]) <= 5e-5, f"{roi.id} {c} de vs info.json")
                    check(abs(m[c]["pq"] - j["conditions"][c]["PQ"]) <= 5e-5, f"{roi.id} {c} pq vs info.json")
                for c in C.CONDITIONS:
                    check(m[c]["nuclei"] == j["conditions"][c]["cellvit_nuclei"], f"{roi.id} {c} nuclei vs info.json")
        for c in C.CONDITIONS:
            n_json = len(load_contours(c, roi))
            n_bin = len(decode((C.IMG / "overlay" / roi.id / f"{c}.bin").read_bytes()))
            check(m[c]["nuclei"] == n_json == n_bin, f"{roi.id} {c}: nuclei {m[c]['nuclei']} / json {n_json} / bin {n_bin}")
    print("2-3 ROI numbers and nucleus counts checked", flush=True)


# 4 -----------------------------------------------------------------
def check_results() -> None:
    res = load("results.json")
    check(len(res["wsis"]) == 32, "results.json does not have 32 WSIs")
    agg = {"colour": np.median, "stain_H": np.median, "stain_E": np.median, "stain_sep": np.median,
           "pq": np.mean, "representation": np.mean}
    worst = 0.0
    for name, meas in res["measures"].items():
        fn = agg.get(name, np.mean)
        for m in C.METHODS:
            vals = np.asarray(meas["perWsi"][m], dtype=float)
            check(len(vals) == 32 and np.isfinite(vals).all(), f"{name} {m}: per-WSI values")
            o = meas["overall"][m]
            diff = abs(fn(vals) - o["est"])
            worst = max(worst, diff)
            check(diff <= 1e-8, f"{name} {m}: re-aggregated {fn(vals)} vs {o['est']}")
            for est in [o] + [meas["quartiles"][q][m] for q in ["Q1", "Q2", "Q3", "Q4"]]:
                v = "closer" if est["lo"] > 0 else "farther" if est["hi"] < 0 else "inconclusive"
                check(est["verdict"] == v and est["lo"] <= est["est"] <= est["hi"], f"{name} {m}: verdict or CI order")
    # representation per WSI is the mean of the five encoders
    enc = np.mean([res["measures"][f"fm_{e}"]["perWsi"]["reinhard"] for e, _ in C.ENCODERS], axis=0)
    check(np.allclose(enc, res["measures"]["representation"]["perWsi"]["reinhard"], atol=1e-12),
          "representation per-WSI is not the mean of the encoders")
    # stain per-WSI values come from the primary population
    st = pd.read_csv(T["stain_wsi"])
    check(set(STAIN_ENDPOINT.values()) <= set(st.endpoint), "stain endpoints missing")
    REPORT["max_reaggregation_difference"] = worst
    print(f"4 results checked (largest re-aggregation difference {worst:.1e})", flush=True)


# 5 -----------------------------------------------------------------
def image_quality(task: tuple[str, str]) -> dict:
    roi_id, c = task
    roi = next(r for r in C.ROIS if r.id == roi_id)
    return {"roi": roi_id, "condition": c,
            **fidelity(read_roi(C.roi_tiff(c, roi)), C.IMG / "tiles" / roi_id / f"{c}_files")}


def check_images(workers: int) -> None:
    tasks = [(r.id, c) for r in C.ROIS for c in C.CONDITIONS]
    with ProcessPoolExecutor(max_workers=workers) as pool:
        rows = list(pool.map(image_quality, tasks))
    for r in rows:
        check(r["block_de"] <= 0.5, f"{r['roi']} {r['condition']}: block ΔE00 {r['block_de']:.3f}")
        check(r["mean_shift"] <= 0.2, f"{r['roi']} {r['condition']}: mean-colour shift {r['mean_shift']:.3f}")
    df = pd.DataFrame(rows)
    REPORT["image_quality"] = rows
    print("5 image quality: block ΔE00 max {:.3f} (median {:.3f}); mean shift max {:.3f}; pixel ΔE00 median {:.2f} (range {:.2f}–{:.2f})".format(
        df.block_de.max(), df.block_de.median(), df.mean_shift.max(), df.pixel_de.median(), df.pixel_de.min(), df.pixel_de.max()), flush=True)


# 6, 7 --------------------------------------------------------------
def check_shipped_text() -> None:
    slides = sorted({r.slide for r in C.ROIS})
    pats = [re.compile(r"SDR_\d+"), re.compile(r"\bA_\d+\b"), re.compile(r"case\d\d")]
    coords = [f"{r.x}_{r.y}" for r in C.ROIS] + [f"{r.x},{r.y}" for r in C.ROIS] + [f"{r.x}, {r.y}" for r in C.ROIS]
    roots = [C.IMG] + ([C.ROOT / "dist"] if (C.ROOT / "dist").exists() else [])
    n = 0
    for root in roots:
        for f in root.rglob("*"):
            if f.is_dir() or f.suffix.lower() not in {".json", ".dzi", ".html", ".js", ".css", ".txt", ".xml", ".svg", ".map"}:
                continue
            text = f.read_text(encoding="utf8", errors="ignore")
            n += 1
            for p in pats:
                hit = p.search(text)
                check(hit is None, f"{f}: slide-code pattern {hit.group(0) if hit else ''}")
            for s in slides:
                check(s not in text, f"{f}: slide code {s}")
            for xy in coords:
                check(xy not in text, f"{f}: ROI coordinate {xy}")
    # Tracked files (the public repository): no slide codes, ROI coordinates or local paths,
    # and the local config with the ROI identities must stay untracked and ignored.
    tracked = subprocess.run(["git", "-C", str(C.ROOT), "ls-files"], capture_output=True, text=True, check=True).stdout.split()
    local_rel = str(C.LOCAL_CONFIG.relative_to(C.ROOT)) if C.LOCAL_CONFIG.is_relative_to(C.ROOT) else None
    check(local_rel not in tracked, f"{local_rel} is tracked by git")
    if local_rel:
        ignored = subprocess.run(["git", "-C", str(C.ROOT), "check-ignore", "-q", local_rel]).returncode == 0
        check(ignored, f"{local_rel} is not git-ignored")
    local_paths = [str(C.DATA), str(C.LAZ)]
    n_tracked = 0
    for rel in tracked:
        f = C.ROOT / rel
        if f.suffix.lower() in {".webp", ".png", ".jpg", ".woff2", ".bin"} or not f.is_file():
            continue
        data = f.read_bytes()
        if b"\0" in data:
            continue
        text = data.decode("utf8", errors="ignore")
        n_tracked += 1
        for p in pats:
            hit = p.search(text)
            check(hit is None, f"tracked {rel}: slide-code pattern {hit.group(0) if hit else ''}")
        for s in slides:
            check(s not in text, f"tracked {rel}: slide code {s}")
        for xy in coords:
            check(xy not in text, f"tracked {rel}: ROI coordinate {xy}")
        for lp in local_paths:
            check(lp not in text, f"tracked {rel}: local path {lp}")
    print(f"6b {n_tracked} tracked text files scanned", flush=True)

    size = sum(f.stat().st_size for f in C.IMG.rglob("*") if f.is_file())
    REPORT["img_bytes"] = size
    check(size <= 1e9, f"img/ is {size / 1e6:.0f} MB, over 1 GB")
    print(f"6-7 {n} shipped text files scanned; img/ {size / 1e6:.1f} MB", flush=True)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--skip-images", action="store_true")
    ap.add_argument("--workers", type=int, default=8)
    args = ap.parse_args()
    check_inputs_and_tiles()
    check_rois()
    check_results()
    if not args.skip_images:
        check_images(args.workers)
    check_shipped_text()
    C.TMP.mkdir(parents=True, exist_ok=True)
    REPORT["failures"] = FAILS
    (C.TMP / "verify_report.json").write_text(json.dumps(REPORT, indent=1))
    print(f"{'ALL CHECKS PASSED' if not FAILS else f'{len(FAILS)} CHECK(S) FAILED'}")
    sys.exit(1 if FAILS else 0)


if __name__ == "__main__":
    main()
