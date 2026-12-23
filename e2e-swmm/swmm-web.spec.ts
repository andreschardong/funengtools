// The page at swmm-web.funengtools.com: the real engine behind the real page, with the security policy of the real site.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from '../e2e/helpers';
import { EXAMPLE } from '../src/swmm/app/example';

const FIXTURES = resolve(import.meta.dirname, '../src/swmm/engine/fixtures');
const fixture = (name: string) => ({ name, mimeType: 'text/plain', buffer: readFileSync(resolve(FIXTURES, name)) });
const verdict = (page: Page) => page.locator('#verdict');
const fact = (page: Page, name: string) => page.locator('#facts div').filter({ has: page.getByText(name, { exact: true }) }).locator('dd');

/** The page opens with the example, already run. */
async function open(page: Page): Promise<void> {
  await page.goto('/');
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await expect(page.locator('#chart svg')).toBeVisible();
}

test('opens with the example already run', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  await expect(page.locator('#more')).toContainText('10 of 11 pipes ran full. SWMM took');
  await expect(page.locator('#warnings')).toContainText('Maple Court is invented');
  await expect(page.locator('#tiles .tile')).toHaveCount(4);
  await expect(page.locator('#tiles .tile').first()).toContainText('29 m³');
  await expect(page.locator('#tiles .tile').nth(2)).toContainText('L/s');
  await expect(page.locator('#floods .pick')).toHaveText(['MH1', 'MH5', 'MH2']);
  await expect(page.locator('#fulls .pick')).toHaveCount(10);
  await expect(page.locator('#outfalls .pick')).toHaveText(['Creek']);
  await expect(page.locator('#map .puddle')).toHaveCount(3);
  await expect(page.locator('#map svg')).toBeVisible();
  await expect(page.locator('#chart-title')).toHaveText('The whole model through the run');
  // The totals beside the chart are those of the tiles.
  await expect(fact(page, 'Came out of nodes')).toHaveText('29 m³');
  await expect(fact(page, 'Rain')).toHaveText('52.8 mm');
});

test('shows one part of the model through the run', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  await page.locator('#floods .pick', { hasText: 'MH1' }).click();
  await expect(page.locator('#chart-title')).toHaveText('Node MH1');
  await expect(fact(page, 'Deepest')).toHaveText('2.4 of 2.4 m');
  await expect(fact(page, 'Flooded for')).toHaveText('6 min');
  await expect(page.locator('#pick option:checked')).toHaveText('MH1');
  await expect(page.locator('#map .chosen')).toHaveCount(1);
  await expect(page.locator('#chart .level-name')).toHaveText('rim');
  // A second press lets go of it.
  await page.locator('#floods .pick', { hasText: 'MH1' }).click();
  await expect(page.locator('#chart-title')).toHaveText('The whole model through the run');
  await expect(page.locator('#map .chosen')).toHaveCount(0);

  await page.selectOption('#pick', { label: 'P6' });
  await expect(page.locator('#chart-title')).toHaveText('Pipe P6');
  await expect(fact(page, 'Full for')).toHaveText('20 min');
  await expect(page.locator('#fulls .pick[aria-pressed="true"]')).toHaveText('P6');
  await page.selectOption('#pick', { label: 'School' });
  await expect(page.locator('#chart-title')).toHaveText('Subcatchment School');
  await expect(fact(page, 'Rain')).toHaveText('52.8 mm');
  await page.selectOption('#pick', { label: 'W1' });
  await expect(page.locator('#chart-title')).toHaveText('Weir W1');
});

test('picks from the map, closer and back', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  const map = page.locator('#map');
  await map.scrollIntoViewIfNeeded();
  // The largest puddle is drawn last.
  const puddle = (await page.locator('#map .puddle').last().boundingBox())!;
  await page.mouse.click(puddle.x + puddle.width / 2, puddle.y + puddle.height / 2);
  await expect(page.locator('#chart-title')).toHaveText('Node MH1');

  await expect(page.locator('#zoom-out')).toBeDisabled();
  const whole = await page.locator('#map .chosen').getAttribute('d');
  await page.click('#zoom-in');
  await page.click('#zoom-in');
  await expect(map).toHaveClass(/is-close/);
  await expect(page.locator('#map-note')).toContainText('Drag to move the map');
  const before = await page.locator('#map .chosen').getAttribute('d');
  const box = (await map.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 30, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('#map .chosen')).not.toHaveAttribute('d', before!);
  // Dragging the map picks nothing.
  await expect(page.locator('#chart-title')).toHaveText('Node MH1');
  await page.click('#zoom-fit');
  await expect(map).not.toHaveClass(/is-close/);
  await expect(page.locator('#map .chosen')).toHaveAttribute('d', whole!);
});

test('reads the chart with the pointer and with the keyboard', async ({ page }) => {
  await open(page);
  const chart = page.locator('#chart');
  await chart.scrollIntoViewIfNeeded();
  const box = (await chart.boundingBox())!;
  await page.mouse.move(box.x + box.width / 4, box.y + box.height / 2);
  await expect(page.locator('#reading')).toContainText('runoff');
  await expect(page.locator('#reading')).toContainText('L/s');
  await chart.locator('svg').focus();
  await page.keyboard.press('Home');
  await expect(page.locator('#reading')).toContainText('Jul 1, 00:02');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#reading')).toContainText('Jul 1, 00:04');
  await page.keyboard.press('End');
  await expect(page.locator('#reading')).toContainText('06:00');
  await page.keyboard.press('Escape');
  await expect(page.locator('#reading')).toContainText('the chart to read a value');
});

test('runs a model with its rain file, and asks for the file when it is missing', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  await open(page);
  await page.setInputFiles('#files', fixture('ditch.inp'));
  await expect(verdict(page)).toHaveText('SWMM stopped at an error');
  await expect(page.locator('#needs')).toHaveText('This model reads FIELD.DAT, which is not here. Drop it in as well.');
  await expect(page.locator('#warnings li.is-error')).toContainText('ERROR 317');
  await expect(page.locator('#work')).toBeHidden();
  // The missing file alone goes to the model that is already here.
  await page.setInputFiles('#files', fixture('field.dat'));
  await expect(verdict(page)).toHaveText('Nothing floods');
  await expect(page.locator('#needs')).toBeEmpty();
  await expect(page.locator('#loaded')).toHaveText('Model: ditch.inp, field.dat');
  await expect(page.locator('#tiles .tile').first()).toContainText('every node held');
  // This model has no map, and still everything else.
  await expect(page.locator('#map-part')).toBeHidden();
  await expect(page.locator('#chart svg')).toBeVisible();
});

test('says what SWMM refuses, and still hands over its report', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  await page.setInputFiles('#files', fixture('lost.inp'));
  await expect(verdict(page)).toHaveText('SWMM stopped at an error');
  // The error comes with the line of the model that it is about.
  await expect(page.locator('#warnings li.is-error')).toHaveText(/ERROR 209: undefined object J9 .*P2\s+J1\s+J9/);
  await expect(page.locator('#work')).toBeHidden();
  await expect(page.locator('#save-results')).toBeDisabled();
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save-report')]);
  expect(download.suggestedFilename()).toBe('lost.rpt');
  await page.click('#report-part summary');
  await expect(page.locator('#report')).toContainText('ERROR 209');
});

test('gives the report and the results to take away', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  const [report] = await Promise.all([page.waitForEvent('download'), page.click('#save-report')]);
  expect(report.suggestedFilename()).toBe('maple-court.rpt');
  expect(readFileSync(await report.path(), 'utf8')).toContain('EPA STORM WATER MANAGEMENT MODEL - VERSION 5.2');
  const [results] = await Promise.all([page.waitForEvent('download'), page.click('#save-results')]);
  expect(results.suggestedFilename()).toBe('maple-court.out');
  // A SWMM results file starts and ends with the same number.
  const bytes = readFileSync(await results.path());
  expect([bytes.readInt32LE(0), bytes.readInt32LE(bytes.length - 4)]).toEqual([516114522, 516114522]);
  await page.click('#report-part summary');
  await expect(page.locator('#report')).toContainText('Node Flooding Summary');
});

test('refuses what is not a model, starts over and comes back', async ({ page }) => {
  await open(page);
  await page.setInputFiles('#files', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Call the city about the culvert.') });
  await expect(page.locator('#problem')).toContainText('notes.txt is not a SWMM model');
  // The run that was there stays.
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await page.click('#clear');
  await expect(verdict(page)).toHaveText('No model yet');
  await expect(page.locator('#work')).toBeHidden();
  await expect(page.locator('#save')).toBeHidden();
  await expect(page.locator('#problem')).toBeEmpty();
  await page.click('#example');
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await expect(page.locator('#map svg')).toBeVisible();
});

test('stops a long run when asked', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  // Years of one-second steps: long enough to be stopped.
  const long = EXAMPLE.replace(/END_DATE\s+\S+/, 'END_DATE 12/31/2029').replace(/ROUTING_STEP\s+\S+/, 'ROUTING_STEP 1').replace(/REPORT_STEP\s+\S+/, 'REPORT_STEP 01:00:00');
  await page.setInputFiles('#files', { name: 'long.inp', mimeType: 'text/plain', buffer: Buffer.from(long) });
  await expect(page.locator('#running')).toBeVisible();
  await expect(verdict(page)).toHaveText('Running long.inp');
  await page.click('#stop');
  await expect(verdict(page)).toHaveText('Stopped');
  await expect(page.locator('#running')).toBeHidden();
  await page.click('#example');
  await expect(verdict(page)).toHaveText('3 nodes flood');
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`has no accessibility problems: ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await open(page);
    const problems = async (): Promise<unknown[]> => (await new AxeBuilder({ page }).analyze()).violations.map(({ id, nodes }) => [id, nodes.map((node) => node.target)]);
    expect(await problems()).toEqual([]);
    await page.locator('#fulls .pick').first().click();
    await page.click('#report-part summary');
    expect(await problems()).toEqual([]);
    await page.setInputFiles('#files', fixture('lost.inp'));
    await expect(verdict(page)).toHaveText('SWMM stopped at an error');
    expect(await problems()).toEqual([]);
  });
}

test('fits every screen', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  await page.locator('#floods .pick').first().click();
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), { message: `${width} px` }).toBeLessThanOrEqual(0);
    await expect(page.locator('#map svg')).toBeVisible();
  }
});

test('lets only its scripts run the engine, and has a page for lost visitors', async ({ page, request }) => {
  const home = await request.get('/');
  expect(home.headers()['content-security-policy']).toContain("script-src 'self';");
  expect(home.headers()['content-security-policy']).not.toContain('wasm-unsafe-eval');
  const script = /src="(\/assets\/[^"]+\.js)"/.exec(await home.text())?.[1];
  expect((await request.get(script!)).headers()['content-security-policy']).toContain("script-src 'self' 'wasm-unsafe-eval'");
  expect((await request.get('/nothing')).status()).toBe(404);
  await page.goto('/404.html');
  await expect(page.locator('h1')).toHaveText('404');
  await page.click('a.button');
  await expect(verdict(page)).toHaveText('3 nodes flood');
});
