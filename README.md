# FadeBench Explorer

[![FadeBench Explorer](https://img.shields.io/badge/FadeBench-Explorer-3B3F8F)](https://cbhindex.github.io/fadebench-explorer/)
[![GitHub](https://img.shields.io/badge/GitHub-FadeBench-181717?logo=github)](https://github.com/cbhindex/fadebench)

An interactive, static web page for FadeBench, a dataset of faded archival H&E sections scanned before and after chemical destaining and restaining. Visitors compare the same region before and after restaining, with five colour normalisation methods and the CellViT nucleus outlines, and explore the paper's results at four levels.

The page is at <https://cbhindex.github.io/fadebench-explorer/>.

The paper's analysis code is in the [FadeBench repository](https://github.com/cbhindex/fadebench).

## Citation

If you use this code or FadeBench, please cite:

```bibtex
@article{chai2026limits,
  title={Limits of colour normalisation for naturally faded archival slides revealed by restaining the same sections},
  author={Chai, Binghao and Mistry, Talisa and Oukrif, Dahmane and Baruch, Daniella and Oumlil, Fatine and Chen, Jianan and Flanagan, Adrienne M. and Rodriguez-Justo, Manuel and Glastonbury, Craig A. and Levine, Adam P.},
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
