#!/usr/bin/env node
// Renders the icons and the preview pictures that links show on social media, from the running site itself:
//   npm run build && npx wrangler dev --port 4180        (in one terminal)
//   node scripts/make-images.mjs http://localhost:4180   (in another)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const base = process.argv[2];
if (!base) throw new Error('Give the address of the running site, such as http://localhost:4180');
const output = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const browser = await chromium.launch();

// The policy that protects visitors would also refuse the extra styles used here.
const pictures = await browser.newContext({
  viewport: { width: 1200, height: 630 }, colorScheme: 'light', reducedMotion: 'reduce', bypassCSP: true,
});
async function picture(path, file, css, act = () => undefined) {
  const page = await pictures.newPage();
  await page.goto(`${base}${path}`, { waitUntil: 'networkidle' });
  await act(page);
  await page.addStyleTag({ content: css });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(output, file) });
  await page.close();
}
// A tool shows its question, its drawing and its answer. The drawing may run off the bottom.
const question = (h1, sentence, answer = 46) => `
  .wrap { width: 1064px; }
  .place, .facts, .band, .reading, .foot { display: none !important; }
  .ask { height: 546px; }
  .ask h1 { font-size: ${h1}px !important; }
  .sentence { font-size: ${sentence}px !important; margin-top: 30px; }
  .verdict { position: absolute; left: 68px; bottom: 50px; }
  .verdict h2 { font-size: ${answer}px; max-width: none; }
  .plate { margin-top: -48px !important; }
  .drawing * { transition: none !important; }
`;
await picture('/how-rare-was-that-storm/', 'og-storm.png', question(88, 36));
await picture('/how-much-water-runs-off/', 'og-flow.png', question(80, 28));
await picture('/how-big-a-pipe/', 'og-pipe.png', question(84, 31));
await picture('/will-the-street-flood/', 'og-flood.png', question(76, 23, 42));
await picture('/how-big-a-pond/', 'og-pond.png', question(72, 21, 42));
await picture('/how-big-a-rain-garden/', 'og-garden.png', `${question(60, 22, 42)}
  .sentence :is(.is-joined, .piece) { flex: 0 0 auto !important; }
`);
await picture('/can-you-spot-a-100-year-storm/?round=216', 'og-quiz.png', `${question(84, 31)}
  .storm { font-size: 35px !important; margin-top: 28px; }
  .clue, .verdict { display: none; }
  .choices { margin-top: 20px; }
  #lead-in { font-size: 27px; }
  .choice-row { font-size: 19px !important; }
`);
// The tools for work show their question and the answer below it.
const work = (h1) => `
  .wrap { width: 1080px !important; }
  .ask h1 { font-size: ${h1}px !important; }
  .verdict h2 { font-size: 50px !important; outline: none !important; }
  .verdict p { font-size: 26px !important; max-width: none !important; }
  .buttons, .result > :not(.verdict), .reading, .foot { display: none !important; }
`;
await picture('/what-changed-in-that-swmm-model/', 'og-swmm.png', work(84), (page) => page.click('#example'));
await picture('/canadian-weather-data/', 'og-weather.png', work(84), async (page) => {
  await page.click('#get');
  await page.locator('#files button').first().waitFor();
});
await picture('/', 'og-home.png', `
  .home { padding-top: 58px; gap: 44px; }
  .intro h1 { font-size: 158px; }
  .intro p { max-width: none; font-size: 27px; }
`);

const icons = await browser.newContext({ deviceScaleFactor: 1 });
const svg = readFileSync(join(output, 'favicon.svg'), 'utf8');
for (const [file, size, square] of [['favicon-48.png', 48, false], ['apple-touch-icon.png', 180, true]]) {
  const page = await icons.newPage();
  await page.setViewportSize({ width: size, height: size });
  // Apple rounds the corners itself, so its icon is a full square.
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${square ? svg.replace(' rx="14"', '') : svg}`);
  await page.screenshot({ path: join(output, file), omitBackground: true });
  await page.close();
}
await browser.close();
