// Writes THIRD_PARTY_NOTICES at the repository root from the licence files in node_modules:
// every third-party package whose code or font files end up in the built page (dist/).
// Rerun after changing dependencies: node src/tools/third_party_notices.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname;

// Package, and what of it is shipped in dist/.
const PACKAGES = [
  ['openseadragon', 'the image viewer (JavaScript)'],
  ['plotly.js-basic-dist-min', 'the charts (JavaScript)'],
  ['lenis', 'smooth scrolling (JavaScript)'],
  ['astro', 'the site framework (small runtime helpers in the JavaScript and HTML)'],
  ['vite', 'the bundler (module preload helper in the JavaScript)'],
  ['@fontsource-variable/roboto', 'the Roboto font files (WOFF2) and their CSS'],
];

const rule = '='.repeat(78);
const out = [
  'THIRD-PARTY NOTICES',
  '',
  'The built FadeBench explorer page includes the third-party software and fonts listed below.',
  'Each keeps its own licence, reproduced in full. The FadeBench explorer\'s own code is under',
  'the MIT licence in LICENSE. Tools used only to build the site (Python packages, puppeteer-core)',
  'are not distributed with it and are not listed.',
  '',
];

for (const [name, use] of PACKAGES) {
  const dir = join(ROOT, 'node_modules', name);
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(f));
  if (!file) throw new Error(`${name}: no licence file found`);
  const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url || pkg.homepage || '';
  out.push(rule, `${name} ${pkg.version}`, `Licence: ${pkg.license}`, `Used for: ${use}`);
  if (repo) out.push(`Source: ${repo.replace(/^git\+/, '').replace(/\.git$/, '')}`);
  let text = readFileSync(join(dir, file), 'utf8');
  // Vite's licence file also lists the dependencies bundled into Vite itself; none of them
  // reaches dist/ (only Vite's module preload helper does), so only Vite's own licence is kept.
  const cut = text.search(/^# Licenses of bundled dependencies/m);
  if (cut > 0) text = text.slice(0, cut);
  out.push(rule, '', text.trim(), '');
}

writeFileSync(join(ROOT, 'THIRD_PARTY_NOTICES'), out.join('\n') + '\n');
console.log(`THIRD_PARTY_NOTICES written: ${PACKAGES.length} packages`);
