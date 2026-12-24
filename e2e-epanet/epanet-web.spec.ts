// The page at epanet-web.funengtools.com: the real engine behind the real page, with the security policy of the real site.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from '../e2e/helpers';
import { EXAMPLE } from '../src/epanet/app/example';

const FIXTURES = resolve(import.meta.dirname, '../src/epanet/model/fixtures');
const model = (name: string) => ({ name, mimeType: 'text/plain', buffer: readFileSync(resolve(FIXTURES, name)) });
const typed = (name: string, text: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
const verdict = (page: Page) => page.locator('#verdict');
const fact = (page: Page, name: string) => page.locator('#run-facts div').filter({ has: page.getByText(name, { exact: true }) }).locator('dd');
const said = (page: Page, name: string) => page.locator('#model-facts div').filter({ has: page.getByText(name, { exact: true }) }).locator('dd');

/** On a wide screen the chart, the table and the report take turns in a drawer. A narrow screen has them all on the page. */
async function tab(page: Page, pane: 'chart' | 'table' | 'report'): Promise<void> {
  const button = page.locator(`#tab-${pane}`);
  if (await button.isVisible()) await button.click();
}
/** The table of all parts, unfolded: its tab does that on a wide screen, and a button on a narrow one. */
async function openTable(page: Page): Promise<void> {
  await tab(page, 'table');
  const opener = page.locator('#sheet-open');
  if ((await opener.getAttribute('aria-expanded')) !== 'true') await opener.click();
}
async function openReport(page: Page): Promise<void> {
  await tab(page, 'report');
  if (!(await page.locator('#report-part').evaluate((part) => (part as HTMLDetailsElement).open))) await page.click('#report-part summary');
}
/** The page opens with the example, already run. */
async function open(page: Page): Promise<void> {
  await page.goto('/');
  await expect(verdict(page)).toHaveText('2 of 12 junctions drop below 28 m');
  await expect(page.locator('#chart svg')).toBeVisible();
}
/** Clicks the mark of the part that is picked, once the map is on the screen. */
async function tapChosen(page: Page, shape: string): Promise<void> {
  const box = (await page.locator('#map').boundingBox())!;
  // The ring around a node: M x y a r r, from its left.
  const [x, y] = shape.slice(1).split(/[ a]/).map(Number) as [number, number];
  await page.mouse.click(box.x + x + 14 + 1, box.y + y + 1);
}

test('opens with the example already run', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  await expect(page).toHaveTitle(/Where does that EPANET model run out of pressure\?/);
  await expect(page.locator('#more')).toContainText('The lowest pressure is 16.5 m at Ridge at 7:15.');
  await expect(page.locator('#more')).toContainText('The fastest water does 1.14 m/s, in P12 at 7:00.');
  await expect(page.locator('#warnings')).toContainText('Alder Bend is invented');
  await expect(page.locator('.private')).toContainText('Nothing is uploaded');
  await expect(page.locator('#tiles .tile')).toHaveCount(4);
  await expect(page.locator('#tiles .tile').nth(1)).toContainText('none below zero');
  await expect(page.locator('#lows .pick').first()).toHaveText('Ridge');
  await expect(page.locator('#fasts .pick').first()).toHaveText('P12');
  await expect(page.locator('#tanks .pick')).toHaveText(['Tower']);
  await expect(page.locator('#map svg')).toBeVisible();
  await expect(page.locator('#props-title')).toHaveText('The model');
});

test('counts the junctions below the pressure that the visitor sets, and keeps it', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  const limit = page.locator('#limit');
  await expect(limit).toHaveValue('28');
  await expect(page.locator('#limit-unit')).toHaveText('m');
  await limit.fill('15');
  await expect(verdict(page)).toHaveText('No junction drops below 15 m');
  await expect(page.locator('#map .lows')).toHaveAttribute('d', '');
  await limit.fill('35');
  await expect(verdict(page)).toHaveText('3 of 12 junctions drop below 35 m');
  await expect(page.locator('#low-name')).toHaveText('Below 35 m');
  await limit.fill('plenty');
  await expect(limit).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#limit-problem')).not.toBeEmpty();
  await expect(verdict(page)).toHaveText('3 of 12 junctions drop below 35 m');
  await page.reload();
  await expect(verdict(page)).toHaveText('3 of 12 junctions drop below 35 m');
  await expect(limit).toHaveValue('35');
});

test('opens a file and runs it', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  await page.setInputFiles('#files', model('Net1.inp'));
  await expect(page.locator('#loaded')).toHaveText('Model: Net1.inp');
  await expect(verdict(page)).toHaveText('No junction drops below 40 psi');
  await expect(verdict(page)).toBeFocused();
  await expect(page.locator('#limit-unit')).toHaveText('psi');
  await expect(page.locator('#warnings')).not.toContainText('invented');
  // Net1 has a node 10 and a link 10. The lists tell them apart.
  await page.selectOption('#find', 'node:10');
  await expect(page.locator('#props-title')).toHaveText('Junction 10');
  await page.selectOption('#find', 'link:10');
  await expect(page.locator('#props-title')).toHaveText('Pipe 10');
  await expect(said(page, 'Diameter')).toHaveText('18 in');
  await page.selectOption('#find', 'link:9');
  await expect(page.locator('#props-title')).toHaveText('Pump 9');
  await expect(fact(page, 'In use')).toContainText('% of the time');
  await page.click('#example');
  await expect(verdict(page)).toHaveText('2 of 12 junctions drop below 28 m');
});

test('takes a file dropped anywhere on the page', async ({ page }) => {
  await open(page);
  const data = await page.evaluateHandle((text) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([text], 'dropped.inp'));
    return transfer;
  }, EXAMPLE);
  await page.dispatchEvent('footer', 'drop', { dataTransfer: data });
  await expect(page.locator('#loaded')).toHaveText('Model: dropped.inp');
  await expect(verdict(page)).toHaveText('2 of 12 junctions drop below 28 m');
});

test('picks from the map, closer and back', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  await page.locator('#lows .pick').first().click();
  await expect(page.locator('#props-title')).toHaveText('Junction Ridge');
  await expect(page.locator('#lows .pick').first()).toHaveAttribute('aria-pressed', 'true');
  const chosen = page.locator('#map .chosen');
  const whole = (await chosen.getAttribute('d'))!;
  await page.locator('#lows .pick').first().click();
  await expect(chosen).toHaveCount(0);
  await expect(page.locator('#props-title')).toHaveText('The model');
  await page.locator('#map').scrollIntoViewIfNeeded();
  await tapChosen(page, whole);
  await expect(page.locator('#props-title')).toHaveText('Junction Ridge');
  await expect(said(page, 'Elevation')).toHaveText('35 m');
  await expect(fact(page, 'Lowest pressure')).toHaveText('16.5 m at 7:15');
  await expect(page.locator('#chart-title')).toHaveText('Junction Ridge through the run');

  await expect(page.locator('#zoom-fit')).toBeDisabled();
  await page.click('#zoom-in');
  await expect(page.locator('#zoom-fit')).toBeEnabled();
  const near = (await chosen.getAttribute('d'))!;
  expect(near).not.toBe(whole);
  await page.locator('#map').scrollIntoViewIfNeeded();
  const box = (await page.locator('#map').boundingBox())!;
  await page.mouse.move(box.x + 40, box.y + box.height - 60);
  await page.mouse.down();
  await page.mouse.move(box.x + 90, box.y + box.height - 80, { steps: 4 });
  await page.mouse.up();
  await expect(chosen).not.toHaveAttribute('d', near);
  await expect(page.locator('#props-title')).toHaveText('Junction Ridge');
  await page.click('#zoom-fit');
  await expect(chosen).toHaveAttribute('d', whole);
});

test('walks the map with the keyboard alone', async ({ page }) => {
  await open(page);
  const map = page.locator('#map');
  await page.locator('#colour-box > summary').focus();
  await page.keyboard.press('Shift+Tab');
  await map.focus();
  await map.press('ArrowRight');
  await expect(page.locator('#map .cross')).toBeVisible();
  // From the middle of the map to the tank is a few steps. Whatever is nearest is picked, or nothing.
  await map.press('+');
  await expect(page.locator('#zoom-fit')).toBeEnabled();
  await map.press('0');
  await expect(page.locator('#zoom-fit')).toBeDisabled();
  await page.selectOption('#find', 'node:Tower');
  await expect(page.locator('#props-title')).toHaveText('Tank Tower');
  await map.press('Escape');
  await expect(page.locator('#props-title')).toHaveText('The model');
});

test('colours the map in classes that stay the same at every time', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  const names = page.locator('#scale-node .scale-name');
  const counts = page.locator('#scale-node .scale-count');
  const whole = await names.allTextContents();
  // Five classes at most, and a row for the parts without the number.
  expect(whole.length).toBeLessThanOrEqual(6);
  const sum = async (of: string): Promise<number> => (await page.locator(`#scale-${of} .scale-count`).allTextContents()).reduce((total, text) => total + Number.parseInt(text, 10), 0);
  expect(await sum('node')).toBe(14);
  expect(await sum('link')).toBe(15);
  await expect(page.locator('#map-now')).toContainText('The whole run');
  await page.locator('#map-time').fill('29');
  await expect(page.locator('#map-now')).toHaveText('7:15: 2 of 12 junctions are below 28 m; the lowest is Ridge with 16.5 m.');
  expect(await names.allTextContents()).toEqual(whole);
  const early = await counts.allTextContents();
  await page.locator('#map-time').fill('8');
  await expect(page.locator('#map-now')).toHaveText(/^2:00: no junction is below 28 m/);
  expect(await names.allTextContents()).toEqual(whole);
  expect(await counts.allTextContents()).not.toEqual(early);
  expect(await sum('node')).toBe(14);
  await page.selectOption('#colour-node', 'head');
  await expect(names).not.toHaveText(whole);
  await page.selectOption('#colour-link', 'flow');
  await expect(page.locator('#scale-link p')).toHaveText('At 2:00, in L/s');
  await page.click('#map-whole');
  await expect(page.locator('#map-now')).toContainText('The whole run');
  // The picks are there at the next visit.
  await page.reload();
  await expect(page.locator('#colour-node')).toHaveValue('head');
  await expect(page.locator('#colour-link')).toHaveValue('flow');
});

test('plays the run', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  await page.click('#map-play');
  await expect(page.locator('#map-play')).toHaveText('Pause');
  await expect.poll(async () => Number(await page.locator('#map-time').inputValue())).toBeGreaterThan(2);
  await page.click('#map-play');
  await expect(page.locator('#map-play')).toHaveText('Play');
  const stopped = await page.locator('#map-time').inputValue();
  await page.waitForTimeout(400);
  expect(await page.locator('#map-time').inputValue()).toBe(stopped);
  // The line of that time in the chart. On a phone it is straight and has no width, which counts as hidden.
  await expect(page.locator('#chart .moment')).toHaveAttribute('d', /^M/);
});

test('reads the chart with the pointer and with the keyboard', async ({ page }) => {
  await open(page);
  await page.selectOption('#find', 'link:P12');
  await expect(page.locator('#chart .axis-title')).toHaveText(['Flow (L/s)', 'Velocity (m/s)', 'Head loss (m/1000 m)']);
  await page.selectOption('#find', 'node:Tower');
  await expect(page.locator('#chart .axis-title').first()).toHaveText('Water level (m)');
  await page.selectOption('#find', 'node:Ridge');
  await expect(page.locator('#chart .axis-title')).toHaveText(['Pressure (m)', 'Head (m)', 'Demand (L/s)']);
  await page.locator('#chart svg').hover();
  await expect(page.locator('#reading')).toHaveText(/^\d+:\d\d: pressure \S+ m, head \S+ m, demand \S+ L\/s$/);
  await page.locator('#chart svg').press('Home');
  await expect(page.locator('#reading')).toHaveText(/^0:00: pressure/);
  await page.locator('#chart svg').press('End');
  await expect(page.locator('#reading')).toHaveText(/^24:00: pressure/);
  await page.locator('#chart svg').press('Enter');
  await expect(page.locator('#map-now')).toHaveText(/^24:00: /);
  await expect(fact(page, 'At 24:00')).toContainText('head');
});

test('lists every part, sorts and searches them', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  await openTable(page);
  const names = page.locator('#sheet tbody th');
  await expect(names).toHaveCount(14);
  await expect(names.first()).toHaveText('Ridge');
  await page.locator('#sheet thead').getByRole('button', { name: 'Node' }).click();
  await expect(names.first()).toHaveText('J1');
  await expect(page.locator('#sheet thead th').first()).toHaveAttribute('aria-sort', 'ascending');
  await page.locator('#sheet thead').getByRole('button', { name: 'Node' }).click();
  await expect(names.first()).toHaveText('Tower');
  await page.fill('#sheet-search', 'j1');
  await expect(names).toHaveText(['J11', 'J10', 'J1']);
  await page.fill('#sheet-search', 'nobody');
  await expect(page.locator('#sheet-range')).toContainText('None of the nodes');
  await page.fill('#sheet-search', '');
  await page.selectOption('#sheet-kind', 'link');
  await expect(names).toHaveCount(15);
  await expect(names.first()).toHaveText('P12');
  await names.first().getByRole('button').click();
  await expect(page.locator('#props-title')).toHaveText('Pipe P12');
  // The map is back in view on a wide screen, with the part on it.
  await expect(page.locator('#map .chosen')).toBeVisible();
  await expect(page.locator('#sheet tr.is-chosen')).toHaveCount(1);
});

test('gives the report and the results to take away', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  await openReport(page);
  await expect(page.locator('#report')).toContainText('E P A N E T');
  const [report] = await Promise.all([page.waitForEvent('download'), page.click('#save-report')]);
  expect(report.suggestedFilename()).toBe('alder-bend.rpt');
  expect(readFileSync(await report.path(), 'utf8')).toContain('Version 2.2');
  const [results] = await Promise.all([page.waitForEvent('download'), page.click('#save-results')]);
  expect(results.suggestedFilename()).toBe('alder-bend.out');
  // EPANET starts and ends its results file with the same number.
  expect(readFileSync(await results.path()).readInt32LE(0)).toBe(516114521);
});

test('says what EPANET refuses, and still hands over its report', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  await page.setInputFiles('#files', model('refused.inp'));
  await expect(verdict(page)).toHaveText('EPANET stopped at an error');
  await expect(page.locator('#warnings .is-error').first()).toContainText('Error');
  await expect(page.locator('#tiles')).toBeHidden();
  await expect(page.locator('#save-results')).toBeDisabled();
  await openReport(page);
  await expect(page.locator('#report')).toContainText('Error');
  await page.click('#example');
  await expect(verdict(page)).toHaveText('2 of 12 junctions drop below 28 m');
  await expect(page.locator('#warnings .is-error')).toHaveCount(0);
});

test('refuses what is not a model, and leaves the model on the page alone', async ({ page }) => {
  await open(page);
  await page.setInputFiles('#files', typed('notes.txt', 'Call the plant about the pump.'));
  await expect(page.locator('#problem')).toContainText('notes.txt is not an EPANET model');
  await page.setInputFiles('#files', typed('town.net', 'binary'));
  await expect(page.locator('#problem')).toContainText('File, Export, Network');
  await page.setInputFiles('#files', typed('sewer.inp', '[SUBCATCHMENTS]\nS1 G J1 1 50 100 1 0\n\n[JUNCTIONS]\nJ1 10 2\n\n[CONDUITS]\nC1 J1 O1 100 0.013\n'));
  await expect(page.locator('#problem')).toContainText('swmm-web.funengtools.com');
  await expect(page.locator('#loaded')).toHaveText('Model: alder-bend.inp (example)');
  await expect(verdict(page)).toHaveText('2 of 12 junctions drop below 28 m');
});

test('shows a run of one moment, and a model without coordinates', async ({ page }) => {
  await open(page);
  await page.setInputFiles('#files', typed('once.inp', EXAMPLE.replace(/^(\s*Duration\s+).*$/im, '$10:00').replace(/\[COORDINATES\][^[]*/i, '').replace(/\[VERTICES\][^[]*/i, '')));
  await expect(page.locator('#loaded')).toHaveText('Model: once.inp');
  await expect(verdict(page)).toHaveText(/junction/);
  await expect(page.locator('#map-note')).toContainText('no coordinates');
  await expect(page.locator('#map-when')).toBeHidden();
  await expect(page.locator('#map-now')).toContainText('one moment');
  await expect(page.locator('#chart')).toContainText('nothing to draw through time');
  await page.selectOption('#find', 'node:Ridge');
  await expect(fact(page, 'Pressure')).toContainText(' m');
});

test('stops a long run when asked', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  // Years of one-minute steps.
  const long = readFileSync(resolve(FIXTURES, 'Net3.inp'), 'utf8').replace(/^(\s*Duration\s+).*$/im, '$190000:00').replace(/^(\s*Hydraulic Timestep\s+).*$/im, '$10:01').replace(/^(\s*Report Timestep\s+).*$/im, '$124:00');
  await page.setInputFiles('#files', typed('years.inp', long));
  await expect(verdict(page)).toHaveText('Running years.inp');
  await expect(page.locator('#running')).toBeVisible();
  await page.click('#stop');
  await expect(verdict(page)).toHaveText('Stopped');
  await expect(page.locator('#running')).toBeHidden();
  await page.click('#example');
  await expect(verdict(page)).toHaveText('2 of 12 junctions drop below 28 m');
});

test('shares the room under the map between three tabs on a wide screen', async ({ page }) => {
  await open(page);
  const map = page.locator('#map');
  await expect(page.locator('#tab-chart')).toHaveAttribute('aria-selected', 'true');
  await page.locator('#tab-chart').press('ArrowRight');
  await expect(page.locator('#tab-table')).toBeFocused();
  await expect(page.locator('#sheet')).toBeVisible();
  await expect(map).toBeHidden();
  await page.click('#dock-less');
  await expect(map).toBeVisible();
  const before = (await map.boundingBox())!.height;
  await page.locator('#split').press('ArrowDown');
  await expect.poll(async () => (await map.boundingBox())!.height).toBeGreaterThan(before);
  await page.click('#dock-less');
  await expect(page.locator('#sheet')).toBeHidden();
  await page.reload();
  await expect(verdict(page)).toHaveText('2 of 12 junctions drop below 28 m');
  await expect(page.locator('#tab-table')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#sheet')).toBeHidden();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`has no accessibility problems in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await open(page);
    const problems = async () => (await new AxeBuilder({ page }).analyze()).violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(', ')}`);
    expect(await problems(), 'the example').toEqual([]);
    for (const part of ['node:Ridge', 'node:Tower', 'node:Lake', 'link:P12', 'link:PU1']) {
      await page.selectOption('#find', part);
      expect(await problems(), part).toEqual([]);
    }
    await page.locator('#map-time').fill('29');
    await page.fill('#limit', 'plenty');
    expect(await problems(), 'one time, and a limit that is no number').toEqual([]);
    await openTable(page);
    expect(await problems(), 'the table').toEqual([]);
    await openReport(page);
    expect(await problems(), 'the report').toEqual([]);
    await page.setInputFiles('#files', model('refused.inp'));
    await expect(verdict(page)).toHaveText('EPANET stopped at an error');
    expect(await problems(), 'an error').toEqual([]);
    await page.setViewportSize({ width: 393, height: 800 });
    await page.click('#example');
    await expect(verdict(page)).toHaveText('2 of 12 junctions drop below 28 m');
    expect(await problems(), 'a phone').toEqual([]);
  });
}

test('fits every screen', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  await page.locator('#lows .pick').first().click();
  await page.locator('#map-time').fill('29');
  await openTable(page);
  await openReport(page);
  for (const width of [320, 393, 768, 1024, 1100, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    const over = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    await expect.poll(over, { message: `${width} px` }).toBeLessThanOrEqual(0);
    await expect(page.locator('#tabs')).toBeVisible({ visible: width >= 1100 });
    await tab(page, 'chart');
    await expect(page.locator('#map svg')).toBeVisible();
    await expect(page.locator('#chart svg')).toBeVisible();
    await openTable(page);
    expect(await page.evaluate(() => document.querySelector('.sheet-scroll')!.getBoundingClientRect().right - innerWidth), `the table at ${width} px`).toBeLessThanOrEqual(0);
    await openReport(page);
    expect(await over(), `with every tab seen at ${width} px`).toBeLessThanOrEqual(0);
  }
});

test('lets only its scripts run the engine, asks nobody else, and has a page for lost visitors', async ({ page, request, baseURL }) => {
  const asked: string[] = [];
  page.on('request', (one) => asked.push(one.url()));
  const home = await request.get('/');
  const policy = home.headers()['content-security-policy'];
  expect(policy).toContain("script-src 'self';");
  expect(policy).not.toContain('wasm-unsafe-eval');
  expect(policy).not.toContain('https:');
  const script = /src="(\/assets\/[^"]+\.js)"/.exec(await home.text())?.[1];
  expect((await request.get(script!)).headers()['content-security-policy']).toContain("script-src 'self' 'wasm-unsafe-eval'");
  expect((await request.get('/nothing')).status()).toBe(404);
  await page.goto('/404.html');
  await expect(page.locator('h1')).toHaveText('404');
  await page.click('a.button');
  await expect(verdict(page)).toHaveText('2 of 12 junctions drop below 28 m');
  expect(asked.filter((url) => !url.startsWith(baseURL!) && !/^(blob|data):/.test(url))).toEqual([]);
});
