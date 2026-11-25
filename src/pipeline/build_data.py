"""The site's data files: img/data/rois.json, results.json and site.json.

Every number comes from the paper's output tables in the analysis repository, read-only;
the title, authors, affiliations and figure titles come from manuscript/main.tex.
Slide codes and ROI coordinates are replaced by neutral identifiers.

Usage: python -m src.pipeline.build_data
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import math
import re
import subprocess

import numpy as np
import pandas as pd

from . import config as C
from .build_overlays import load_contours

T = {
    "de_roi": C.OUT / "analysis/delta_e_registered/delta_e_recovery_roi.csv",
    "cv_roi": C.OUT / "evaluation_registered/cellvit_agreement_roi.csv",
    "shift": C.OUT / "analysis/registration_residual/residual_shift.csv",
    "fig2a": C.OUT / "analysis/delta_e_registered/fig2a_panel_labels.csv",
    "matrix": C.OUT / "analysis/cross_endpoint/cross_endpoint_matrix.csv",
    "strata": C.OUT / "analysis/cross_endpoint/cross_endpoint_severity_strata.csv",
    "de_wsi": C.OUT / "analysis/delta_e_registered/delta_e_recovery_by_slide.csv",
    "stain_wsi": C.OUT / "analysis/stain_vectors/stain_geometry_recovery_by_slide.csv",
    "pq_wsi": C.OUT / "evaluation_registered/cellvit_pq_recovery_by_slide.csv",
    "fm_wsi": C.OUT / "analysis/embeddings/fm_recovery_by_slide.csv",
    "fm_overall": C.OUT / "analysis/embeddings/fm_recovery_overall_summary.csv",
    "fm_quartile": C.OUT / "analysis/embeddings/fm_recovery_quartile_summary.csv",
}

# Our measure name -> (name in cross_endpoint tables, level, label, axis title, unit)
MEASURES = {
    "colour": ("colour", "colour", "Pixel colour", "Colour recovery (ΔE00)", "ΔE00"),
    "stain_H": ("stain_H", "stain", "H-like vector", "H-like vector recovery (degrees)", "°"),
    "stain_E": ("stain_E", "stain", "E-like vector", "E-like vector recovery (degrees)", "°"),
    "stain_sep": ("stain_sep", "stain", "Separation", "Separation recovery (degrees)", "°"),
    "pq": ("cellvit", "nuclei", "Nucleus-segmentation agreement (PQ)", "PQ recovery", "PQ"),
    "representation": ("representation", "representation", "Mean of five encoders",
                       "Representation recovery (log2 distance ratio)", "log2"),
}
for enc, enc_label in C.ENCODERS:
    MEASURES[f"fm_{enc}"] = (None, "representation", enc_label,
                             f"{enc_label} recovery (log2 distance ratio)", "log2")

STAIN_ENDPOINT = {"stain_H": "H_recovery", "stain_E": "E_recovery", "stain_sep": "separation_magnitude_recovery"}
VERDICT = {"improvement": "closer", "degradation": "farther", "inconclusive": "inconclusive"}


def ci_verdict(lo: float, hi: float) -> str:
    return "closer" if lo > 0 else "farther" if hi < 0 else "inconclusive"


def num(v) -> float | None:
    v = float(v)
    if not math.isfinite(v):
        raise ValueError(f"non-finite value {v}")
    return v


def natural_key(s: str):
    return [int(t) if t.isdigit() else t for t in re.split(r"(\d+)", s)]


# ---------------------------------------------------------------- rois.json
def build_rois() -> dict:
    de = pd.read_csv(T["de_roi"])
    cv = pd.read_csv(T["cv_roi"])
    sh = pd.read_csv(T["shift"])
    fig2a = pd.read_csv(T["fig2a"])
    paper = {(r.case_id, int(r.x_coord), int(r.y_coord)) for r in fig2a.itertuples()}
    rois = []
    for roi in C.ROIS:
        key = (roi.slide, roi.x, roi.y)
        if (roi.group == "paper") != (key in paper):
            raise ValueError(f"{roi.id}: group does not match fig2a_panel_labels.csv")
        d = de[(de.case_id == roi.slide) & (de.x_coord == roi.x) & (de.y_coord == roi.y)]
        k = cv[(cv.case_id == roi.slide) & (cv.x_coord == roi.x) & (cv.y_coord == roi.y)]
        s = sh[(sh.case_id == roi.slide) & (sh.x_coord == roi.x) & (sh.y_coord == roi.y)]
        if sorted(d.method) != sorted(C.METHODS):
            raise ValueError(f"{roi.id}: colour rows {sorted(d.method)}")
        if sorted(k.method) != sorted(["original"] + C.METHODS) or set(k.status) != {"ok"}:
            raise ValueError(f"{roi.id}: CellViT rows {sorted(k.method)} {set(k.status)}")
        if len(s) != 1 or s.iloc[0].shift_status != "accepted":
            raise ValueError(f"{roi.id}: residual shift row")
        if d.baseline_delta_e.nunique() != 1 or d.severity_quartile.nunique() != 1 or d.cohort.nunique() != 1:
            raise ValueError(f"{roi.id}: inconsistent per-method rows")
        pq = k.set_index("method")
        metrics = {"original": {"de": num(d.baseline_delta_e.iloc[0]), "pq": num(pq.loc["original", "PQ"])}}
        for m in C.METHODS:
            row = d[d.method == m].iloc[0]
            metrics[m] = {"de": num(row.method_delta_e), "pq": num(pq.loc[m, "PQ"]),
                          "rde": num(row.recovery_delta_e), "rpq": num(pq.loc[m, "recovery_PQ"])}
        metrics["desres"] = {}
        for c in C.CONDITIONS:
            metrics[c]["nuclei"] = len(load_contours(c, roi))
        rois.append({
            "id": roi.id, "label": roi.label, "group": roi.group,
            "cohort": int(str(d.cohort.iloc[0]).replace("cohort", "")),
            "quartile": str(d.severity_quartile.iloc[0]),
            "shift": {"dx": num(s.iloc[0].shift_dx), "dy": num(s.iloc[0].shift_dy)},
            "metrics": {c: metrics[c] for c in C.CONDITIONS},
        })
    return {
        "conditions": [{"id": c, "label": C.LABELS[c], "color": C.COLORS[c]} for c in C.CONDITIONS],
        "size": C.ROI_SIZE, "mpp": C.MPP,
        "rois": rois,
    }


# ---------------------------------------------------------------- results.json
def build_results() -> dict:
    de = pd.read_csv(T["de_wsi"])
    st = pd.read_csv(T["stain_wsi"])
    st = st[st.population == "primary"]
    pq = pd.read_csv(T["pq_wsi"])
    fm = pd.read_csv(T["fm_wsi"])
    matrix = pd.read_csv(T["matrix"])
    strata = pd.read_csv(T["strata"])
    fm_o = pd.read_csv(T["fm_overall"])
    fm_q = pd.read_csv(T["fm_quartile"])

    slides = de.drop_duplicates("case_id")[["case_id", "cohort"]].copy()
    slides["cohort"] = slides.cohort.str.replace("cohort", "").astype(int)
    slides = sorted(slides.itertuples(index=False), key=lambda r: (r.cohort, natural_key(r.case_id)))
    if len(slides) != 32:
        raise ValueError(f"expected 32 WSIs, found {len(slides)}")
    order = [r.case_id for r in slides]
    roi_of = {}
    for roi in C.ROIS:
        roi_of.setdefault(roi.slide, roi.id)
    wsis = [{"id": f"W{i:02d}", "cohort": r.cohort, "roi": roi_of.get(r.case_id)} for i, r in enumerate(slides, 1)]

    def per_wsi(frame: pd.DataFrame, value: str) -> dict:
        out = {}
        for m in C.METHODS:
            series = frame[frame.method == m].set_index("case_id")[value]
            if series.index.duplicated().any() or set(series.index) != set(order):
                raise ValueError(f"per-WSI table for {m} does not cover the 32 WSIs once each")
            out[m] = [num(series[c]) for c in order]
        return out

    fm_mean = fm.groupby(["method", "case_id"], as_index=False).estimate.mean()
    per = {
        "colour": per_wsi(de, "recovery_median"),
        "pq": per_wsi(pq, "estimate"),
        "representation": per_wsi(fm_mean, "estimate"),
    }
    for name, endpoint in STAIN_ENDPOINT.items():
        per[name] = per_wsi(st[st.endpoint == endpoint], "wsi_median_deg")
    for enc, _ in C.ENCODERS:
        per[f"fm_{enc}"] = per_wsi(fm[fm.encoder == enc], "estimate")

    measures = {}
    for name, (src, level, label, axis, unit) in MEASURES.items():
        overall, quartiles = {}, {}
        if src is not None:
            for m in C.METHODS:
                r = matrix[(matrix.endpoint == src) & (matrix.method == m)].iloc[0]
                v = ci_verdict(r.ci_lower, r.ci_upper)
                if VERDICT[r.verdict] != v:
                    raise ValueError(f"{name} {m}: table verdict {r.verdict} disagrees with its CI")
                overall[m] = {"est": num(r.effect), "lo": num(r.ci_lower), "hi": num(r.ci_upper), "verdict": v}
            for q in ["Q1", "Q2", "Q3", "Q4"]:
                quartiles[q] = {}
                for m in C.METHODS:
                    r = strata[(strata.endpoint == src) & (strata.severity_quartile == q) & (strata.method == m)].iloc[0]
                    v = ci_verdict(r.ci_lower, r.ci_upper)
                    if VERDICT[r.verdict] != v:
                        raise ValueError(f"{name} {q} {m}: table verdict {r.verdict} disagrees with its CI")
                    quartiles[q][m] = {"est": num(r.effect), "lo": num(r.ci_lower), "hi": num(r.ci_upper),
                                       "verdict": v, "nWsi": int(r.n_slides)}
        else:
            enc = name[3:]
            for m in C.METHODS:
                r = fm_o[(fm_o.encoder == enc) & (fm_o.method == m)].iloc[0]
                v = ci_verdict(r.wsi_ci_lower, r.wsi_ci_upper)
                if bool(r.significant) != (v != "inconclusive"):
                    raise ValueError(f"{name} {m}: 'significant' disagrees with the CI")
                overall[m] = {"est": num(r.wsi_mean), "lo": num(r.wsi_ci_lower), "hi": num(r.wsi_ci_upper), "verdict": v}
            for q in ["Q1", "Q2", "Q3", "Q4"]:
                quartiles[q] = {}
                for m in C.METHODS:
                    r = fm_q[(fm_q.encoder == enc) & (fm_q.severity_quartile == q) & (fm_q.method == m)].iloc[0]
                    v = ci_verdict(r.wsi_ci_lower, r.wsi_ci_upper)
                    if bool(r.significant) != (v != "inconclusive"):
                        raise ValueError(f"{name} {q} {m}: 'significant' disagrees with the CI")
                    quartiles[q][m] = {"est": num(r.wsi_mean), "lo": num(r.wsi_ci_lower), "hi": num(r.wsi_ci_upper),
                                       "verdict": v, "nWsi": int(r.n_slides)}
        measures[name] = {"label": label, "axis": axis, "unit": unit, "level": level,
                          "perWsi": per[name], "overall": overall, "quartiles": quartiles}
    return {"methods": C.METHODS,
            "methodLabels": {m: C.LABELS[m] for m in C.METHODS},
            "methodColors": {m: C.COLORS[m] for m in C.METHODS},
            "wsis": wsis, "measures": measures}


# ---------------------------------------------------------------- site.json
def latex_text(s: str) -> str:
    s = s.replace("\\&", "&").replace("~", " ").replace("--", "–")
    s = re.sub(r"\$\\Delta E_\{00\}\$", "ΔE00", s)
    s = re.sub(r"\\textbf\{([^{}]*)\}", r"\1", s)
    s = re.sub(r"\\[a-zA-Z]+\{([^{}]*)\}", r"\1", s)
    if "\\" in s or "$" in s:
        raise ValueError(f"unconverted LaTeX in {s!r}")
    return re.sub(r"\s+", " ", s).strip()


def braced(text: str, start: int) -> tuple[str, int]:
    """Content of the brace group opening at text[start] == '{'."""
    if text[start] != "{":
        raise ValueError("expected '{'")
    depth = 0
    for i in range(start, len(text)):
        depth += {"{": 1, "}": -1}.get(text[i], 0)
        if depth == 0:
            return text[start + 1:i], i + 1
    raise ValueError("unbalanced braces")


FIGURES = [  # (file stem, label, display name)
    ("fig1", "fig:design", "Fig. 1"),
    ("fig2", "fig:colour", "Fig. 2"),
    ("fig3", "fig:stain", "Fig. 3"),
    ("fig4", "fig:cellvit", "Fig. 4"),
    ("fig5", "fig:fm", "Fig. 5"),
    ("fig6", "fig:synthesis", "Fig. 6"),
    ("suppl_fig1", "fig:B-cellvit-cohort", "Supplementary Fig. 1"),
    ("suppl_fig2", "fig:B-fm-cohort", "Supplementary Fig. 2"),
]


def figure_title(tex: str, label: str) -> str:
    m = re.search(r"\\textbf\{(?:Supplementary )?Fig\.~\\ref\{" + re.escape(label) + r"\} ", tex)
    if m:
        body, _ = braced(tex, m.start() + len("\\textbf"))
        return latex_text(re.sub(r"^(Supplementary )?Fig\.~\\ref\{[^}]*\} ", "", body))
    lab = tex.index("\\label{" + label + "}")
    cap = tex.rindex("\\caption{", 0, lab)
    body, _ = braced(tex, cap + len("\\caption"))
    if not body.startswith("\\textbf{"):
        raise ValueError(f"no bold title for {label}")
    title, _ = braced(body, len("\\textbf"))
    return latex_text(title)


def build_site() -> dict:
    raw = C.MAIN_TEX.read_bytes()
    tex = raw.decode("utf8")
    m = re.search(r"\\title\[([^\]]*)\]\{", tex)
    title, _ = braced(tex, m.end() - 1)
    authors = []
    for a in re.finditer(r"\\author(\*?)\[([\d,]+)\]\{\\fnm\{([^}]*)\}\s*\\sur\{([^}]*)\}\}", tex):
        if tex[tex.rfind("\n", 0, a.start()) + 1:a.start()].lstrip().startswith("%"):
            continue
        given, family = latex_text(a.group(3)), latex_text(a.group(4))
        authors.append({"name": f"{given} {family}", "given": given, "family": family,
                        "affil": [int(x) for x in a.group(2).split(",")], "corresponding": a.group(1) == "*"})
    affils = {}
    for a in re.finditer(r"^\\affil\[(\d+)\]\{(.*)\}\s*$", tex, re.M):
        parts = []
        for field in ["orgdiv", "orgname", "city", "country"]:
            f = re.search(r"\\" + field + r"\{([^}]*)\}", a.group(2))
            if f:
                parts.append(latex_text(f.group(1)))
        affils[int(a.group(1))] = ", ".join(parts)
    if not authors or not affils:
        raise ValueError("no authors or affiliations parsed from main.tex")
    commit = subprocess.run(["git", "-C", str(C.LAZ), "rev-parse", "--short", "HEAD"],
                            capture_output=True, text=True, check=True).stdout.strip()
    return {
        "title": latex_text(title), "shortTitle": latex_text(m.group(1)),
        "authors": authors, "affiliations": [{"n": k, "text": v} for k, v in sorted(affils.items())],
        "figures": [{"id": stem, "name": name, "title": figure_title(tex, label)} for stem, label, name in FIGURES],
        "mainTexMd5": hashlib.md5(raw).hexdigest(), "analysisCommit": commit,
        "built": dt.date.today().isoformat(),
    }


def main() -> None:
    C.require(list(T.values()) + [C.MAIN_TEX])
    out = {"rois.json": build_rois(), "results.json": build_results(), "site.json": build_site()}
    d = C.IMG / "data"
    d.mkdir(parents=True, exist_ok=True)
    for name, obj in out.items():
        text = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
        (d / name).write_text(text, encoding="utf8")
        print(f"{name}: {len(text) / 1024:.1f} KB")


if __name__ == "__main__":
    main()
