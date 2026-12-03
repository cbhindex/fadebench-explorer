// All visible text of the page. Manuscript quotes are verbatim from manuscript/main.tex
// (md5 07dbf524b9607af56bb57707629a2e99; line numbers in memory/content.md).

export const meta = {
  title: 'FadeBench Explorer: colour normalisation on faded H&E slides',
  description:
    'FadeBench: 97 faded archival H&E sections scanned before and after chemical destaining and restaining. See what colour normalisation does to the same cells.',
  // Open Graph and X cards (link previews); the image is img/og-image.jpg, made by src/tools/og_image.mjs.
  siteName: 'FadeBench Explorer',
  imageAlt: 'The same region of a faded archival H&E slide: the original scan on the left, the destained-restained reference on the right.',
};

export const hero = {
  h1: 'What does colour normalisation recover on faded H&E slides?',
  sub: '97 archival sections were destained, restained and scanned again. Drag to compare.',
  cta: 'How did the five methods do?',
};

export type Step = {
  id: 'colour' | 'stain' | 'pq' | 'representation' | 'synthesis';
  tab: string;
  question: string;
  measured: string;
  quotes: string[];
  section: string;
  figure: string;
  extraFigure?: { id: string; label: string };
};

export const results = {
  intro: 'Four levels, one question: did normalisation bring the faded image closer to its restained reference?',
  how: ['Faded slide', 'Scan', 'Destain & restain', 'Rescan', 'Register', 'Compare at four levels'],
  noRanking: 'This page ranks no method.',
  steps: [
    {
      id: 'colour',
      tab: 'Colour',
      question: 'Is the colour closer to the reference?',
      measured:
        'Colour recovery: the CIEDE2000 colour difference (ΔE00) between the faded Original and the reference, minus that between the normalised image and the reference. Above zero means closer.',
      quotes: [
        'Four of the five methods left tissue colour conclusively farther from the paired reference than the faded Original, overall and in every quartile. Only StainNet came conclusively closer, and only where the baseline colour difference was largest.',
      ],
      section: 'Results, section 2.2',
      figure: 'fig2',
    },
    {
      id: 'stain',
      tab: 'Stain vectors',
      question: 'Are the stain vectors closer to the reference?',
      measured:
        "The angle between each estimated stain vector (H-like, E-like) and the reference's, before minus after normalisation; separation is the angle between an image's own two vectors, compared with the reference's. Degrees; above zero means closer.",
      quotes: [
        'Summarised across the 32 WSIs, only StainNet brought the H-like vector conclusively closer to the reference and only Pix2Pix the E-like vector, which the other four methods moved conclusively farther away. No method brought both stain vectors conclusively closer to the paired reference, whether overall, in any quartile of the baseline colour difference or in any cohort.',
      ],
      section: 'Results, section 2.3',
      figure: 'fig3',
    },
    {
      id: 'pq',
      tab: 'Nuclei',
      question: 'Does CellViT find the same nuclei as on the reference?',
      measured:
        "PQ recovery: the panoptic quality (PQ) of CellViT's nuclei on the normalised image against its nuclei on the reference, minus that of the faded Original. Agreement between two CellViT outputs, not accuracy against manual annotation.",
      quotes: [
        "Three of the five methods therefore brought CellViT's output conclusively closer to its output on the reference, and Pix2Pix moved it conclusively farther away.",
      ],
      section: 'Results, section 2.4',
      figure: 'fig4',
      extraFigure: { id: 'suppl_fig1', label: 'By cohort:' },
    },
    {
      id: 'representation',
      tab: 'Representation',
      question: 'Do foundation models see the same image?',
      measured:
        "Representation recovery: log2 of the cosine distance between the Original's embedding and the reference's over that between the normalised image's embedding and the reference's; +1 means the distance halved, −1 that it doubled. Four pathology foundation models (UNI-v2, Virchow, CONCH-v1.5, Phikon-v2) and an ImageNet-pretrained ResNet50.",
      quotes: [
        "Colour normalisation thus moved the encoders' representation of the faded Original conclusively farther from that of the paired reference in at least 24 of the 25 combinations of method and encoder, overall, in every quartile and in both external cohorts.",
      ],
      section: 'Results, section 2.5',
      figure: 'fig5',
      extraFigure: { id: 'suppl_fig2', label: 'By cohort:' },
    },
    {
      id: 'synthesis',
      tab: 'All four levels',
      question: 'Does a closer image mean better nucleus agreement?',
      measured:
        "Each method's overall recovery on one measure of the image (horizontal) against its PQ recovery (vertical), with 95% confidence intervals.",
      quotes: [
        'Measured against the same tissue freshly stained, colour normalisation rarely brought the image of a faded slide conclusively closer (3 of the 45 overall estimates for colour, stain geometry and representation), whereas three of the five methods raised nucleus segmentation performance conclusively.',
        'For nucleus segmentation, coming conclusively closer to the reference on a measure of the image was therefore neither necessary nor sufficient for a colour normalisation method to raise agreement: Reinhard raised it without coming closer on any measure, and Pix2Pix came closer on the E-like vector yet lowered it.',
      ],
      section: 'Results, section 2.6',
      figure: 'fig6',
    },
  ] as Step[],
};

// The paper's analysis code (the FadeBench repository), linked from the navigation and the footer.
export const codeRepo = {
  url: 'https://github.com/cbhindex/fadebench',
  label: 'github.com/cbhindex/fadebench',
};

export const footer = {
  about: 'FadeBench is a dataset of 97 faded archival H&E sections, each scanned before and after chemical destaining and restaining.',
  ruo: 'Research use only. Not for diagnostic use.',
  reference: 'The reference is a restained section: an experimental reference rather than ground truth.',
  // [term, text, optional link]
  rows: [
    ['Preprint', '[available on publication]'],
    ['Data', '[available on publication]'],
    ['Code', codeRepo.label, codeRepo.url],
    ['Licence', 'Code: MIT. Images, figures and data: all rights reserved until the preprint and the dataset are released.'],
  ] as [string, string, string?][],
  contact: 'b.chai@ucl.ac.uk',
};

// BibTeX in the bioRxiv style of Google Scholar. Title and authors come from main.tex (site.json);
// "pages" is the year and month of posting: 2026--12 expected (submission in early December 2026); check against the DOI date once posted.
export const cite = {
  year: '2026',
  pages: '2026--12',
  journal: 'bioRxiv',
  publisher: 'Cold Spring Harbor Laboratory',
};

export function bibtex(site: { title: string; authors: { given: string; family: string }[] }): string {
  const key = `${site.authors[0].family.toLowerCase()}${cite.year}${site.title.split(' ')[0].toLowerCase()}`;
  const authors = site.authors.map((a) => `${a.family}, ${a.given}`).join(' and ');
  return [
    `@article{${key},`,
    `  title={${site.title}},`,
    `  author={${authors}},`,
    `  journal={${cite.journal}},`,
    `  pages={${cite.pages}},`,
    `  year={${cite.year}},`,
    `  publisher={${cite.publisher}}`,
    `}`,
  ].join('\n');
}
