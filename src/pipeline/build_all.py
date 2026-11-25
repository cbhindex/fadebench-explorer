"""Build every derived asset in img/, then verify it. Stops at the first failing step.

Usage: python -m src.pipeline.build_all [--skip-tiles]
"""
from __future__ import annotations

import argparse
import subprocess
import sys

STEPS = ["build_tiles", "build_overlays", "build_data", "build_figures", "verify"]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--skip-tiles", action="store_true", help="keep the existing tile pyramids")
    args = ap.parse_args()
    for step in STEPS:
        if step == "build_tiles" and args.skip_tiles:
            continue
        print(f"== {step}", flush=True)
        if subprocess.run([sys.executable, "-m", f"src.pipeline.{step}"]).returncode != 0:
            sys.exit(f"{step} failed")


if __name__ == "__main__":
    main()
