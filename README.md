# FadeBench webapp

An interactive, static web page for FadeBench, a dataset of faded archival H&E sections scanned before and after chemical destaining and restaining. Visitors compare the same region before and after restaining, with five colour normalisation methods and the CellViT nucleus outlines, and explore the paper's results at four levels.

The paper's analysis code is in the [FadeBench repository](https://github.com/cbhindex/fadebench).

## Layout

| Path | Content |
|---|---|
| `src/pages`, `src/layouts`, `src/components`, `src/styles`, `src/scripts`, `src/content` | the page (Astro, TypeScript) |
| `src/pipeline/` | Python scripts that derive every file in `img/` from the paper's data |
| `src/qa/` | headless browser checks |
| `img/` | derived assets, served as static files: Deep Zoom tiles, thumbnails, nucleus contours, JSON data, figure images |
| `environment.yml`, `package.json` | the build environment |

## Build

Requirements: conda, and read access to the FadeBench data and the analysis repository. Copy `src/pipeline/local_config.example.json` to `src/pipeline/local_config.json` (git-ignored) and fill in the two paths and the source slide and coordinates of each region of interest; `FADEBENCH_DATA_ROOT` and `FADEBENCH_ANALYSIS_ROOT` override the paths. `pdftoppm` (poppler) renders the figures. Building the page alone (`npx astro build`) needs neither: it uses the committed files in `img/`.

```bash
conda env create -p env/fadebench_webapp -f environment.yml
conda activate ./env/fadebench_webapp
npm ci
python -m src.pipeline.build_all  # writes img/ and verifies it against the sources
npx astro build                   # writes dist/
npx astro preview                 # serves dist/ at http://localhost:4321/
```

`python -m src.pipeline.verify` re-runs the checks alone: every number against the source tables, nucleus counts against the CellViT output, tile colour fidelity against the source images, and a scan for slide identifiers in shipped files.

For a GitHub Pages project site, build with `BASE_PATH=/<repository>/`.

## Citation

If you use this code or FadeBench, please cite:

```bibtex
@article{chai2026limits,
  title={Limits of colour normalisation for naturally faded archival slides revealed by restaining the same sections},
  author={Chai, Binghao and Mistry, Talisa and Oukrif, Dahmane and Baruch, Daniella and Oumlil, Fatine and Flanagan, Adrienne M. and Rodriguez-Justo, Manuel and Glastonbury, Craig A. and Levine, Adam P.},
  journal={bioRxiv},
  pages={2026--12},
  year={2026},
  publisher={Cold Spring Harbor Laboratory}
}
```

## Licence

- **Code:** MIT ([LICENSE](LICENSE)). It covers the source code in `src/` and the configuration files.
- **Images, figures, data and text:** all rights reserved. This covers the images and tiles of the regions of interest, the nucleus contours and the JSON data in `img/`, the figures from the paper, and the text of the page. They are shown for viewing only until the preprint and the FadeBench dataset are released, and will then be available under the licences of those releases.
- **Third-party software and fonts** in the built page keep their own licences: see [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES), regenerated with `node src/tools/third_party_notices.mjs`. The page publishes the same file at `third-party-notices.txt`.

## Contours file format

`img/overlay/<roi>/<condition>.bin`, little-endian: `FBC1`, number of nuclei (uint32), number of points (uint32), polygon offsets (uint32 × (n + 1)), then x, y pairs (int16) in ROI pixels.
