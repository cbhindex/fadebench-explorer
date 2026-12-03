// Link-preview image of the FadeBench Explorer: a screenshot of the curtain viewer on Example 1
// (Original on the left, the destained-restained Reference on the right, divider in the middle),
// cropped to the viewer, without its zoom buttons.
// Uses the system Chrome through puppeteer-core (as src/qa/qa.mjs), against a running preview of the built site.
// Usage: node src/tools/og_image.mjs <url> <output.jpg> [width] [height]
//   1200 x 630 (default): img/og-image.jpg, the page's Open Graph image
//   1280 x 640: the repository's social preview on GitHub (uploaded by hand in Settings; not part of the site)
import puppeteer from 'puppeteer-core';

const [url = 'http://localhost:4321/', out = 'img/og-image.jpg', w = '1200', h = '630'] = process.argv.slice(2);
const W = Number(w);
const H = Number(h);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars'],
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.setViewport({ width: W + 160, height: H + 160, deviceScaleFactor: 1 });
// No intro animation of the divider.
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
// Pin the viewer to the top-left corner at the output size before the page's scripts run
// (readyState "interactive" comes before the module scripts), so that its home view is computed for that size.
await page.evaluateOnNewDocument(
  (W, H) => {
    document.addEventListener('readystatechange', () => {
      if (document.readyState !== 'interactive') return;
      const s = document.createElement('style');
      s.textContent =
        `#stage{position:fixed!important;left:0!important;top:0!important;width:${W}px!important;height:${H}px!important;` +
        'max-width:none!important;margin:0!important;border:0!important;border-radius:0!important;box-shadow:none!important;' +
        'opacity:1!important;transform:none!important;z-index:2147483000!important}' +
        '#stage .zoom,#stage .toast,#stage .loading{display:none!important}';
      document.head.appendChild(s);
    });
  },
  W,
  H,
);

await page.goto(`${url.replace(/#.*$/, '')}#roi=example-01&l=original&r=desres&n=0`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__fadebenchReady === true, { timeout: 60000 });
await page.waitForNetworkIdle({ idleTime: 1000, timeout: 60000 });

// The home view fits the square region to the height of the card. Zoom about the centre with the
// page's own key "+" (x1.6 per press; two presses = x2.56), so that the region fills the card.
for (let i = 0; i < 2; i++) {
  await page.$eval('#stage', (el) => el.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true })));
  await sleep(1500);
}
await page.waitForNetworkIdle({ idleTime: 1500, timeout: 60000 });
await sleep(800);
// Width of the field of view, from the scale bar (text in µm, bar in CSS pixels).
const field = await page.evaluate((W) => {
  const um = parseFloat(document.getElementById('scale-text').textContent);
  const px = document.getElementById('scale-bar').getBoundingClientRect().width;
  return Math.round((W * um) / px);
}, W);

await page.screenshot({ path: out, type: 'jpeg', quality: 85, clip: { x: 0, y: 0, width: W, height: H } });
await browser.close();
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`${out}: ${W} x ${H} px, field of view ${field} µm wide`);
