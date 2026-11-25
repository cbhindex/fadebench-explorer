// Headless QA of the built site: screenshots, first-load transfer, console errors and a few interactions.
// Uses the system Chrome through puppeteer-core (no browser download).
// Usage: node src/qa/qa.mjs <url> <output folder for screenshots>
import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [url = 'http://localhost:4321/', out = 'qa-out'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = { url, errors: [], steps: [] };

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars'],
});

async function openPage(width, height, dpr = 1) {
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: dpr });
  page.on('console', (m) => m.type() === 'error' && report.errors.push(`console: ${m.text()}`));
  page.on('pageerror', (e) => report.errors.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) => report.errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));
  const cdp = await page.createCDPSession();
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  const bytes = { total: 0, byType: {} };
  const types = new Map();
  cdp.on('Network.responseReceived', (e) => types.set(e.requestId, e.type));
  cdp.on('Network.loadingFinished', (e) => {
    const t = types.get(e.requestId) || 'Other';
    bytes.total += e.encodedDataLength;
    bytes.byType[t] = (bytes.byType[t] || 0) + e.encodedDataLength;
  });
  return { page, bytes };
}

const shot = (page, name) => page.screenshot({ path: join(out, `${name}.png`) });

// Desktop, 1440 x 800 viewport
{
  const { page, bytes } = await openPage(1440, 800, 1);
  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__fadebenchReady === true, { timeout: 60000 });
  report.steps.push({ step: 'desktop first view ready', ms: Date.now() - t0, kb: Math.round(bytes.total / 1024), byType: Object.fromEntries(Object.entries(bytes.byType).map(([k, v]) => [k, Math.round(v / 1024)])) });
  await page.waitForNetworkIdle({ idleTime: 1500, timeout: 60000 });
  report.steps.push({ step: 'desktop after idle loading (Results code, prefetch)', ms: Date.now() - t0, kb: Math.round(bytes.total / 1024), byType: Object.fromEntries(Object.entries(bytes.byType).map(([k, v]) => [k, Math.round(v / 1024)])) });
  await sleep(1500);
  await shot(page, '01-desktop-first-screen');
  await page.click('.cite');
  await sleep(500);
  await shot(page, '01b-cite');
  report.steps.push({ step: 'bibtex', text: await page.evaluate(() => document.getElementById('bibtex')?.textContent) });
  await page.keyboard.press('Escape');
  await sleep(300);
  report.steps.push({ step: 'hash', hash: await page.evaluate(() => location.hash) });
  report.steps.push({
    step: 'fonts',
    loaded: await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.family} ${f.unicodeRange.slice(0, 14)}`);
    }),
    roboto: await page.evaluate(() => document.fonts.check('15px "Roboto Variable"')),
  });
  report.steps.push({ step: 'panel', text: await page.evaluate(() => document.querySelector('.nums')?.innerText) });

  await page.click('[data-left="reinhard"]');
  await sleep(1500);
  await shot(page, '02-reinhard');
  await page.click('[data-roi="sample-b"]');
  await sleep(2000);
  await page.click('.switch');
  await sleep(2000);
  await shot(page, '03-sample-b-reinhard-nuclei');
  report.steps.push({ step: 'sample B Reinhard panel', text: await page.evaluate(() => document.querySelector('.nums')?.innerText + ' | ' + document.getElementById('compare')?.innerText) });
  await page.click('#zoom-in');
  await sleep(900);
  await page.click('#zoom-in');
  await sleep(900);
  await page.click('#zoom-in');
  await sleep(2000);
  await shot(page, '04-zoomed-nuclei');
  await page.click('#zoom-home');
  await sleep(1000);
  // move the curtain with the keyboard on the handle
  await page.focus('#handle');
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowLeft');
  await sleep(400);
  await shot(page, '05-curtain-left');
  await page.click('[data-roi="sample-c"]');
  await sleep(2500);
  await page.click('[data-left="pix2pix"]');
  await sleep(2000);
  await shot(page, '06-sample-c-pix2pix');

  // Results, reached through the button in the panel
  const before = bytes.total;
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(500);
  await page.click('.cta');
  await sleep(2500);
  report.steps.push({ step: 'cta scrolls to results', resultsTop: await page.evaluate(() => Math.round(document.getElementById('results').getBoundingClientRect().top)) });
  await shot(page, '06b-after-cta');
  report.steps.push({ step: 'results load', kb: Math.round((bytes.total - before) / 1024) });
  for (const level of ['colour', 'stain', 'pq', 'representation', 'synthesis']) {
    await page.evaluate((l) => document.getElementById(`step-${l}`).scrollIntoView({ block: 'center' }), level);
    await sleep(1500);
    await shot(page, `07-results-${level}`);
    report.steps.push({ step: `level ${level}`, active: await page.evaluate(() => document.querySelector('[data-level][aria-selected="true"]')?.dataset.level) });
  }
  await page.evaluate(() => document.getElementById('step-colour').scrollIntoView({ block: 'center' }));
  await sleep(1200);
  await shot(page, '07b-results-colour-buttons');
  await page.click('[data-view="quartile"]');
  await sleep(1200);
  await shot(page, '08-results-quartile');
  await page.click('#toggle-table');
  await sleep(400);
  await shot(page, '09-results-table');
  await page.evaluate(() => document.querySelector('footer').scrollIntoView());
  await sleep(800);
  await shot(page, '10-footer');
  await page.close();
}

// Desktop at DPR 2 (first-load transfer on a high-density screen)
{
  const { page, bytes } = await openPage(1440, 800, 2);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__fadebenchReady === true, { timeout: 60000 });
  report.steps.push({ step: 'desktop dpr2 first view ready', kb: Math.round(bytes.total / 1024), byType: Object.fromEntries(Object.entries(bytes.byType).map(([k, v]) => [k, Math.round(v / 1024)])) });
  await page.waitForNetworkIdle({ idleTime: 1500, timeout: 60000 });
  report.steps.push({ step: 'desktop dpr2 after idle loading', kb: Math.round(bytes.total / 1024) });
  await page.close();
}

// Phone, 390 x 844
{
  const { page, bytes } = await openPage(390, 844, 2);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__fadebenchReady === true, { timeout: 60000 });
  report.steps.push({ step: 'phone first view ready', kb: Math.round(bytes.total / 1024) });
  await page.waitForNetworkIdle({ idleTime: 1500, timeout: 60000 });
  await sleep(500);
  await shot(page, '11-phone-first-screen');
  await page.evaluate(() => window.scrollBy(0, 700));
  await sleep(800);
  await shot(page, '12-phone-panel');
  await page.evaluate(() => document.getElementById('results').scrollIntoView());
  await sleep(3500);
  await shot(page, '13-phone-results');
  await page.close();
}

await browser.close();
writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
