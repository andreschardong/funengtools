// The page at swmm-web.funengtools.com: the real engine behind the real page, with the security policy of the real site.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../e2e/helpers';
import { EXAMPLE } from '../src/swmm/app/example';

const FIXTURES = resolve(import.meta.dirname, '../src/swmm/engine/fixtures');
const fixture = (name: string) => ({ name, mimeType: 'text/plain', buffer: readFileSync(resolve(FIXTURES, name)) });
const verdict = (page: Page) => page.locator('#verdict');
const fact = (page: Page, name: string) => page.locator('#facts div').filter({ has: page.getByText(name, { exact: true }) }).locator('dd');
const note = (page: Page) => page.locator('#map-note');
const field = (page: Page, label: string) => page.locator('#props').getByLabel(label, { exact: true });
/** The cells of the row with this name in a table of the comparison. */
const cells = (page: Page, table: string, name: string) => page.locator(`#${table} tbody tr`).filter({ has: page.getByRole('rowheader', { name, exact: true }) }).locator('td');

/** One grey dot for every picture of the street map: no test asks OpenStreetMap for anything. Gives the pictures that were asked for. */
async function streets(page: Page): Promise<string[]> {
  const asked: string[] = [];
  const dot = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mM8Ww8AAj8BXkQ+xPEAAAAASUVORK5CYII=', 'base64');
  await page.route('https://tile.openstreetmap.org/**', async (route) => {
    asked.push(new URL(route.request().url()).pathname);
    await route.fulfill({ contentType: 'image/png', body: dot });
  });
  return asked;
}
/** Whether a picture of the street map, as /zoom/column/row.png, has this place on it. */
function shows(path: string, lon: number, lat: number): boolean {
  const [z, x, y] = path.replace(/^\/|\.png$/g, '').split('/').map(Number) as [number, number, number];
  const turn = (lat * Math.PI) / 180;
  return x === Math.floor(((lon + 180) / 360) * 2 ** z) && y === Math.floor(((1 - Math.asinh(Math.tan(turn)) / Math.PI) / 2) * 2 ** z);
}
/** The example with every place on its map moved, as a model that was surveyed would have them. */
function moved(dx: number, dy: number): string {
  let section = '';
  return EXAMPLE.split('\n').map((line) => {
    const words = line.trim().split(/\s+/);
    if (line.startsWith('[')) section = line.trim().toUpperCase();
    else if (line.trim() === '' || line.startsWith(';')) return line;
    else if (['[COORDINATES]', '[VERTICES]', '[POLYGONS]', '[SYMBOLS]'].includes(section)) return `${words[0]}  ${Number(words[1]) + dx}  ${Number(words[2]) + dy}`;
    else if (section === '[MAP]' && words[0] === 'DIMENSIONS') return `DIMENSIONS  ${Number(words[1]) + dx} ${Number(words[2]) + dy} ${Number(words[3]) + dx} ${Number(words[4]) + dy}`;
    return line;
  }).join('\n');
}

/** Clicks the map at a share of its width and height. */
async function tap(page: Page, x: number, y: number): Promise<void> {
  const map = page.locator('#map');
  await map.scrollIntoViewIfNeeded();
  const box = (await map.boundingBox())!;
  await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
}

/** Types a number into a field of the panel and leaves it with Enter. */
async function type(page: Page, label: string, value: string): Promise<void> {
  await field(page, label).fill(value);
  await field(page, label).press('Enter');
}

/** A pipe run, an outfall and one subcatchment, drawn on an empty map. */
async function drawSmall(page: Page): Promise<void> {
  await page.click('#new');
  await expect(verdict(page)).toHaveText('An empty map');
  await page.click('[data-tool=conduit]');
  await tap(page, 0.2, 0.3);
  await expect(note(page)).toContainText('Junction J1 is new');
  await tap(page, 0.4, 0.4);
  await expect(note(page)).toContainText('Pipe C1 goes from J1 to J2');
  await tap(page, 0.6, 0.5);
  await expect(note(page)).toContainText('Pipe C2 goes from J2 to J3');
  await page.click('#done');
  await page.click('[data-tool=outfall]');
  await tap(page, 0.8, 0.7);
  await expect(note(page)).toContainText('Outfall Out1 is on the map');
  await page.click('[data-tool=conduit]');
  await tap(page, 0.6, 0.5);
  await tap(page, 0.8, 0.7);
  await expect(note(page)).toContainText('Pipe C3 goes from J3 to Out1');
  await page.click('[data-tool=subcatchment]');
  for (const [x, y] of [[0.1, 0.08], [0.3, 0.08], [0.3, 0.22], [0.1, 0.22], [0.1, 0.08]] as const) await tap(page, x, y);
  await expect(note(page)).toContainText('Subcatchment S1 is drawn and drains to J1');
}

type Pane = 'chart' | 'profile' | 'table' | 'data' | 'audit' | 'versions' | 'report';
/**
 * On a wide screen the chart, the pipes from the side, the table, the data, the versions and the report take turns in a drawer
 * under the map, and this opens one of them. A narrow screen has them all on the page, with nothing to open.
 */
async function tab(page: Page, pane: Pane): Promise<void> {
  const button = page.locator(`#tab-${pane}`);
  if (await button.isVisible()) await button.click();
}
/** The table of all parts, unfolded: its tab does that on a wide screen, and a button on a narrow one. */
async function openTable(page: Page): Promise<void> {
  await tab(page, 'table');
  const opener = page.locator('#sheet-open');
  if ((await opener.getAttribute('aria-expanded')) !== 'true') await opener.click();
}
/** The table out of the way again. */
async function closeTable(page: Page): Promise<void> {
  if (await page.locator('#sheet-open').isVisible()) await page.click('#sheet-open');
  else await tab(page, 'chart');
}
/**
 * "Layers", with the streets and the drawings behind the map. On a wide screen it is a button on the map, and what it
 * opens lies over the right of the map: shut it before a tap there. Under the map of a narrow screen it is open.
 */
async function layers(page: Page, open = true): Promise<void> {
  const box = page.locator('#key-box');
  if (!open && !(await page.locator('#tabs').isVisible())) return;
  if ((await box.evaluate((one) => (one as HTMLDetailsElement).open)) !== open) await box.locator('summary').click();
}
/** SWMM's report, unfolded. */
async function openReport(page: Page): Promise<void> {
  await tab(page, 'report');
  if (!(await page.locator('#report-part').evaluate((part) => (part as HTMLDetailsElement).open))) await page.click('#report-part summary');
}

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
  await expect(page.locator('#props-title')).toHaveText('Junction MH1');
  await expect(field(page, 'Invert elevation')).toHaveValue('103.00');

  await expect(page.locator('#zoom-fit')).toBeDisabled();
  const whole = await page.locator('#map .chosen').getAttribute('d');
  await page.click('#zoom-in');
  await page.click('#zoom-in');
  await expect(page.locator('#zoom-fit')).toBeEnabled();
  const before = await page.locator('#map .chosen').getAttribute('d');
  expect(before).not.toBe(whole);
  // Empty ground under the pointer: the drag moves the map and picks nothing.
  await map.scrollIntoViewIfNeeded();
  const box = (await map.boundingBox())!;
  await page.mouse.move(box.x + box.width - 30, box.y + 90);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 90, box.y + 120, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('#map .chosen')).not.toHaveAttribute('d', before!);
  await expect(page.locator('#props-title')).toHaveText('Junction MH1');
  await page.click('#zoom-fit');
  await expect(page.locator('#map .chosen')).toHaveAttribute('d', whole!);
});

test('builds a network on an empty map, runs it and saves it', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  await drawSmall(page);
  // The model had no rain, so it got some, and SWMM ran by itself.
  await expect(note(page)).toContainText('made-up storm');
  await expect(verdict(page)).toHaveText(/flood/);
  await expect(page.locator('#warnings')).toContainText('Every node sits at the same level');
  await expect(page.locator('#props-title')).toHaveText('Subcatchment S1');
  await expect(field(page, 'Rain gauge')).toHaveValue('Gauge');
  await expect(field(page, 'Drains to')).toHaveValue('J1');
  expect(Number(await field(page, 'Area').inputValue())).toBeGreaterThan(0);
  await expect(page.locator('#outfalls .pick')).toHaveText(['Out1']);

  // The levels that nobody gave yet.
  for (const [name, level] of [['J1', '3'], ['J2', '2'], ['J3', '1']] as const) {
    await page.selectOption('#find', { label: name });
    await expect(page.locator('#props-title')).toHaveText(`Junction ${name}`);
    await type(page, 'Invert elevation', level);
  }
  await expect(page.locator('#warnings')).not.toContainText('same level');
  await page.selectOption('#find', { label: 'C1' });
  await expect(page.locator('#props .facts')).toContainText('Slope');
  await expect(page.locator('#loaded')).toContainText('new-model.inp. It is kept in this browser');

  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save-model')]);
  expect(download.suggestedFilename()).toBe('new-model.inp');
  const saved = readFileSync(await download.path(), 'utf8');
  for (const part of ['[JUNCTIONS]', '[OUTFALLS]', '[CONDUITS]', '[XSECTIONS]', '[SUBCATCHMENTS]', '[SUBAREAS]', '[INFILTRATION]', '[RAINGAGES]', '[TIMESERIES]', '[COORDINATES]', '[POLYGONS]']) expect(saved).toContain(part);
  expect(saved).toMatch(/^J1\s+3\s/m);
  expect(saved).toMatch(/^C3\s+J3\s+Out1\s/m);
  // What was saved opens again as the same model.
  await page.setInputFiles('#files', { name: 'saved.inp', mimeType: 'text/plain', buffer: Buffer.from(saved) });
  await expect(page.locator('#loaded')).toHaveText('Model: saved.inp');
  await expect(page.locator('#outfalls .pick')).toHaveText(['Out1']);
  await expect(page.locator('#map .puddle, #map .nodes > *').first()).toBeVisible();
});

test('changes a number, runs again and takes it back', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  const flooding = page.locator('#tiles .tile').first();
  await expect(flooding).toContainText('29 m³');
  await page.selectOption('#find', { label: 'P1' });
  await expect(page.locator('#props-title')).toHaveText('Pipe P1');
  await expect(page.locator('#chart-title')).toHaveText('Pipe P1');
  await expect(field(page, 'Diameter')).toHaveValue('0.375');
  // A number that SWMM would refuse goes nowhere.
  await type(page, 'Diameter', 'wide');
  await expect(page.locator('#props .field-problem:not(:empty)')).toHaveCount(1);
  await expect(field(page, 'Diameter')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#undo')).toBeDisabled();
  // Larger pipes under Maple Street, and less water in it.
  await type(page, 'Diameter', '0,6');
  await expect(page.locator('#props .field-problem:not(:empty)')).toHaveCount(0);
  await expect(page.locator('#undo')).toBeEnabled();
  await expect(flooding).not.toContainText('29 m³');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(page.locator('#warnings')).not.toContainText('Maple Court is invented.');
  await expect(page.locator('#loaded')).toContainText('kept in this browser');
  await page.click('#undo');
  await expect(flooding).toContainText('29 m³');
  await expect(field(page, 'Diameter')).toHaveValue('0.375');
  await expect(page.locator('#redo')).toBeEnabled();
  await page.click('#redo');
  await expect(field(page, 'Diameter')).toHaveValue('0.6');
  await expect(flooding).not.toContainText('29 m³');

  // With the box unticked nothing runs until it is asked for.
  await page.uncheck('#auto');
  await type(page, 'Diameter', '0.375');
  await expect(verdict(page)).toHaveText('The model changed');
  await expect(page.locator('#desk')).toHaveClass(/is-stale/);
  await expect(page.locator('#map .puddle')).toHaveCount(0);
  await page.click('#run');
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await expect(flooding).toContainText('29 m³');
});

test('renames, moves and removes a part', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  await page.selectOption('#find', { label: 'MH1' });
  // A pipe may share its name with a node. Two nodes may not.
  await type(page, 'Name', 'MH2');
  await expect(page.locator('#props .field-problem:not(:empty)')).toContainText('MH2');
  await type(page, 'Name', 'Top');
  await expect(page.locator('#props-title')).toHaveText('Junction Top');
  await expect(note(page)).toContainText('MH1 is now Top');
  await expect(page.locator('#floods .pick').first()).toHaveText('Top');
  // Its pipe and its subcatchment follow.
  await page.selectOption('#find', { label: 'P1' });
  await expect(field(page, 'From')).toHaveValue('Top');
  await expect(field(page, 'Length')).toHaveValue('100');

  // Dragged a little way along the street, and the pipe is measured again.
  await page.selectOption('#find', { label: 'Top' });
  await page.locator('#map').scrollIntoViewIfNeeded();
  const mark = (await page.locator('#map .chosen').boundingBox())!;
  const [x, y] = [mark.x + mark.width / 2, mark.y + mark.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 30, y, { steps: 5 });
  await page.mouse.up();
  await expect(note(page)).toContainText('Junction Top moved');
  await page.selectOption('#find', { label: 'P1' });
  expect(Number(await field(page, 'Length').inputValue())).toBeGreaterThan(100);

  await page.selectOption('#find', { label: 'Top' });
  await page.click('#delete');
  await expect(note(page)).toContainText('Junction Top is gone, and with it P1');
  await expect(page.locator('#props-title')).toHaveText('The model');
  await expect(verdict(page)).toHaveText('Not ready to run yet');
  await expect(page.locator('#warnings')).toContainText('Maple_1');
  await page.click('#undo');
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await expect(page.locator('#floods .pick').first()).toHaveText('Top');
});

test('draws with the keyboard alone', async ({ page }) => {
  await open(page);
  await page.click('#new');
  await expect(verdict(page)).toHaveText('An empty map');
  const map = page.locator('#map');
  const walk = async (key: string, steps: number): Promise<void> => {
    for (let i = 0; i < steps; i += 1) await map.press(key);
  };
  await page.locator('[data-tool=junction]').press('Enter');
  await map.press('Enter');
  await expect(note(page)).toContainText('Junction J1 is on the map');
  await expect(page.locator('#map .cross')).toBeVisible();
  await walk('ArrowRight', 6);
  await map.press('Enter');
  await expect(note(page)).toContainText('Junction J2 is on the map');
  await page.locator('[data-tool=outfall]').press('Enter');
  await walk('ArrowRight', 6);
  await walk('ArrowDown', 3);
  await map.press('Enter');
  await expect(note(page)).toContainText('Outfall Out1 is on the map');
  // Back over the three of them with the pipe tool.
  await page.locator('[data-tool=conduit]').press('Enter');
  await walk('ArrowUp', 3);
  await walk('ArrowLeft', 12);
  await map.press('Enter');
  await walk('ArrowRight', 6);
  await map.press('Enter');
  await expect(note(page)).toContainText('Pipe C1 goes from J1 to J2');
  await walk('ArrowRight', 6);
  await walk('ArrowDown', 3);
  await map.press('Enter');
  await expect(note(page)).toContainText('Pipe C2 goes from J2 to Out1');
  await map.press('Escape');
  await expect(page.locator('[data-tool=select]')).toHaveAttribute('aria-pressed', 'true');
  // Delete takes away what is selected, and Ctrl+Z brings it back.
  await map.press('Delete');
  await expect(note(page)).toContainText('Pipe C2 is gone');
  await map.press('Control+z');
  await expect(note(page)).toContainText('Taken back');
  await page.selectOption('#find', { label: 'C2' });
  await expect(field(page, 'To')).toHaveValue('Out1');
});

test('keeps the model for the next visit', async ({ page }) => {
  await open(page);
  await expect(page.locator('#loaded')).toHaveText('Model: maple-court.inp (example)');
  await page.selectOption('#find', { label: 'MH1' });
  await expect(page.locator('#props-title')).toContainText('MH1');
  await type(page, 'Depth to the rim', '3.5');
  await expect(page.locator('#loaded')).toContainText('kept in this browser');
  await expect(verdict(page)).not.toHaveText('3 nodes flood');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('swmm-web.model')?.includes('3.5') ?? false)).toBe(true);
  await page.reload();
  await expect(page.locator('#loaded')).toContainText('kept in this browser');
  await page.selectOption('#find', { label: 'MH1' });
  await expect(field(page, 'Depth to the rim')).toHaveValue('3.5');
  // The example again, and nothing of the visit is left.
  await page.click('#example');
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('swmm-web.model'))).toBeNull();
  await page.reload();
  await expect(page.locator('#loaded')).toHaveText('Model: maple-court.inp (example)');
});

test('edits the storm, the pond and the run as a whole', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  const rain = fact(page, 'Rain');
  await expect(rain).toHaveText('52.8 mm');
  await page.selectOption('#find', { label: 'Gauge' });
  await expect(page.locator('#props-title')).toHaveText('Rain gauge Gauge');
  const readings = page.locator('#props textarea').first();
  const storm = await readings.inputValue();
  expect(storm.split('\n').length).toBeGreaterThan(5);
  // Half the storm: every second reading stays.
  await readings.fill(storm.split('\n').filter((_, i) => i % 2 === 0).join('\n'));
  await readings.blur();
  await expect(rain).not.toHaveText('52.8 mm');
  await page.click('#undo');
  await expect(rain).toHaveText('52.8 mm');

  await page.selectOption('#find', { label: 'Pond' });
  await expect(page.locator('#props-title')).toHaveText('Storage Pond');
  await type(page, 'Depth when full', '0.4');
  await expect(page.locator('#floods .pick', { hasText: 'Pond' })).toHaveCount(1);
  await page.click('#undo');

  await page.selectOption('#find', { label: 'The whole model' });
  await expect(page.locator('#props-title')).toHaveText('The model');
  // A run that ends while a field is being typed in leaves the typing alone.
  await field(page, 'Title').fill('Maple Court, sec');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(field(page, 'Title')).toHaveValue('Maple Court, sec');
  await type(page, 'Title', 'Maple Court, second try');
  await tab(page, 'report');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save-inp')]);
  expect(readFileSync(await download.path(), 'utf8')).toContain('Maple Court, second try');
});

test('keeps a version and says what a change did', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  const state = page.locator('#compare-state');
  const against = page.locator('#against');
  await tab(page, 'versions');
  await expect(state).toContainText('Keep this version first');
  await expect(page.locator('#versus')).toBeHidden();
  await page.click('#keep');
  const back = page.getByRole('button', { name: 'Open Version 1 on the map' });
  await expect(state).toHaveText('Comparing with Version 1.');
  await expect(against).toHaveText('This is Version 1. Change the model, and the page says what the change did.');
  // What is on the map is kept already, and open already.
  await expect(page.locator('#keep')).toBeDisabled();
  await expect(back).toBeDisabled();
  await expect(page.locator('#versus-lead')).toContainText('The model on the map is that version');
  await expect(page.locator('#tiles')).not.toContainText('Before:');
  await expect(page.locator('[data-versus]').first()).toBeHidden();

  // A larger pipe at the top of Maple Street: less water out of MH1, and more out of the next manhole.
  await page.selectOption('#find', { label: 'P1' });
  await expect(page.locator('#props-title')).toContainText('P1');
  await type(page, 'Diameter', '0.6');
  await expect(against).toHaveText(/^Against Version 1: \S+ less water comes out in all\.$/);
  await expect(page.locator('#keep')).toBeEnabled();
  await expect(page.locator('#changes li')).toHaveText(['Pipe P1 Height or diameter: 0.375 m → 0.6 m (+60%)']);
  await expect(page.locator('#moved .pick').first()).toHaveText('MH1');
  await expect(cells(page, 'moved', 'MH1')).toHaveText(['Flood volume', '16 m³', '1 m³', '−94%']);
  await expect(page.locator('#moved-more')).toContainText('more that changed by more than 1%.');
  await expect(page.locator('#tiles .tile').first()).toContainText('Before: 29 m³ out of 3 nodes');
  await expect(page.locator('#tiles .tile').nth(1)).toContainText('Before: 10 of 11');
  await expect(page.locator('[data-versus]').first()).toBeVisible();
  // The pipe itself, with the version before as dashes behind it.
  await tab(page, 'chart');
  await expect(page.locator('#chart-title')).toHaveText('Pipe P1');
  await expect(page.locator('#chart .line.is-before')).toHaveCount(2);
  await expect(page.locator('#chart-legend')).toContainText('Dashed: Version 1');
  await expect(page.locator('#beside-title')).toHaveText('P1 against Version 1');
  await expect(cells(page, 'beside', 'Peak depth')).toHaveText(['0.375 m', '0.6 m', '+60%']);
  await expect(cells(page, 'beside', 'Peak flow over full flow')).toHaveText(['119%', '39%', '−80 points']);

  await tab(page, 'versions');
  await page.locator('#moved .pick', { hasText: 'MH2' }).click();
  await expect(page.locator('#chart-title')).toHaveText('Node MH2');
  await expect(page.locator('#moved .pick[aria-pressed="true"]')).toHaveText('MH2');
  await tab(page, 'chart');
  await expect(cells(page, 'beside', 'Flood volume')).toHaveText(['3 m³', '17 m³', '+467%']);
  await tab(page, 'versions');
  await page.locator('#changes .pick').click();
  await expect(page.locator('#props-title')).toHaveText('Pipe P1');
  await page.selectOption('#find', { label: 'The whole model' });
  await tab(page, 'chart');
  await expect(page.locator('#beside-part')).toBeHidden();
  await expect(page.locator('#chart .line.is-before')).toHaveCount(3);

  // Back to what was kept, and forward again.
  await tab(page, 'versions');
  await back.click();
  await expect(note(page)).toHaveText('The map shows Version 1 again. Undo brings your changes back.');
  await expect(against).toContainText('This is Version 1.');
  await expect(back).toBeDisabled();
  await expect(page.locator('#tiles')).not.toContainText('Before:');
  await page.click('#undo');
  await expect(against).toContainText('less water comes out in all');
  await page.selectOption('#find', { label: 'P1' });
  await expect(field(page, 'Diameter')).toHaveValue('0.6');

  // The version stays when the comparing stops, and goes when it is removed.
  await page.click('#forget');
  await expect(page.locator('#versus')).toBeHidden();
  await expect(against).toBeHidden();
  await expect(state).toHaveText('Not comparing with any version. Pick one in the table to see what is different.');
  await expect(page.locator('#forget')).toBeHidden();
  await expect(page.locator('#tiles')).not.toContainText('Before:');
  await expect(page.locator('[data-versus]').first()).toBeHidden();
  await tab(page, 'chart');
  await expect(page.locator('#chart svg')).toBeVisible();
  await expect(page.locator('#chart .line.is-before')).toHaveCount(0);
  await expect(page.locator('#beside-part')).toBeHidden();
  await tab(page, 'versions');
  await page.getByRole('radio', { name: 'Compare with Version 1' }).check();
  await expect(against).toContainText('less water comes out in all');
  await page.getByRole('button', { name: 'Remove Version 1' }).click();
  await expect(note(page)).toHaveText('Version 1 was removed.');
  await expect(page.locator('#versions-part')).toBeHidden();
  await expect(page.locator('#versus')).toBeHidden();
  await expect(state).toContainText('Keep this version first');
});

test('keeps several versions side by side', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  const state = page.locator('#compare-state');
  const against = page.locator('#against');
  const rows = page.locator('#versions tbody tr');
  const name = (row: number) => rows.nth(row).locator('.version-name');
  const dot = (row: number) => rows.nth(row).locator('input[type="radio"]');
  const numbers = (row: number) => rows.nth(row).locator('td[data-head]');
  const existing = ['29 m³ out of 3 nodes', '10 of 11', '373 L/s', '3,380 m³'];
  const larger = ['27 m³ out of 3 nodes', '10 of 11', '374 L/s', '3,390 m³'];
  const both = ['18 m³ out of 5 nodes', '10 of 11', '377 L/s', '3,390 m³'];
  await tab(page, 'versions');
  await expect(page.locator('#versions-part')).toBeHidden();

  // The model as it is, under a name of its own.
  await page.click('#keep');
  await expect(page.locator('#versions thead th')).toHaveText(['Compare', 'Version', 'Water out of nodes', 'Pipes that ran full', 'Peak at the outfalls', 'Left at the outfalls', 'Open or remove']);
  await expect(rows).toHaveCount(1);
  await expect(name(0)).toHaveValue('Version 1');
  await expect(rows.nth(0)).toContainText('on the map');
  await expect(numbers(0)).toHaveText(existing);
  await name(0).fill('  Existing ');
  await name(0).press('Enter');
  await expect(name(0)).toHaveValue('Existing');
  await expect(name(0)).toBeFocused();
  await expect(state).toHaveText('Comparing with Existing.');
  // A name that is nothing is not a name.
  await name(0).fill(' ');
  await page.keyboard.press('Tab');
  await expect(name(0)).toHaveValue('Existing');

  // A larger pipe is the model on the map, until it is kept too.
  await page.selectOption('#find', { label: 'P1' });
  await expect(page.locator('#props-title')).toContainText('P1');
  await type(page, 'Diameter', '0.6');
  await expect(against).toHaveText(/^Against Existing: \S+ less water comes out in all\.$/);
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).not.toContainText('on the map');
  await expect(rows.nth(1).locator('th')).toHaveText('The model on the map');
  await expect(numbers(1)).toHaveText(larger);
  await page.click('#keep');
  await expect(rows).toHaveCount(2);
  await expect(name(1)).toHaveValue('Version 2');
  await name(1).fill('Larger P1');
  await page.keyboard.press('Tab');
  await expect(dot(1)).toHaveAccessibleName('Compare with Larger P1');
  // The first one stays the one to compare with.
  await expect(dot(0)).toBeChecked();
  await expect(state).toHaveText('Comparing with Existing.');

  // A third state of the model, against either of the two.
  await page.selectOption('#find', { label: 'P2' });
  await expect(page.locator('#props-title')).toContainText('P2');
  await type(page, 'Diameter', '0.6');
  await expect(against).toHaveText('Against Existing: MH3 floods now, 38% less water comes out in all and the peak at Creek is up 1.2%.');
  await expect(rows).toHaveCount(3);
  await expect(numbers(0)).toHaveText(existing);
  await expect(numbers(1)).toHaveText(larger);
  await expect(numbers(2)).toHaveText(both);
  await dot(1).check();
  await expect(state).toHaveText('Comparing with Larger P1.');
  await expect(against).toHaveText('Against Larger P1: MH3 floods now and 33% less water comes out in all.');
  await expect(page.locator('#versus-title')).toHaveText('Against Larger P1');
  await expect(page.locator('#changes li')).toHaveText([/^Pipe P2 Height or diameter: /]);
  await expect(page.locator('#tiles .tile').first()).toContainText('Before: 27 m³ out of 3 nodes');

  // One of them on the map again, and back.
  await page.getByRole('button', { name: 'Open Existing on the map' }).click();
  await expect(note(page)).toHaveText('The map shows Existing again. Undo brings your changes back.');
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('on the map');
  await expect(against).toHaveText(/^Against Larger P1: \S+ more water comes out in all\.$/);
  await page.click('#undo');
  await expect(rows).toHaveCount(3);
  await expect(numbers(2)).toHaveText(both);

  // They are there on the next visit, with their names and the one that was picked.
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('swmm-web.versions') ?? '{}').versus)).toBe(1);
  await expect.poll(() => page.evaluate(() => /P2\s+CIRCULAR\s+0\.6\s/.test(JSON.parse(localStorage.getItem('swmm-web.model') ?? '{"text":""}').text))).toBe(true);
  await page.reload();
  await expect(against).toHaveText('Against Larger P1: MH3 floods now and 33% less water comes out in all.');
  await expect(name(0)).toHaveValue('Existing');
  await expect(name(1)).toHaveValue('Larger P1');
  await expect(dot(1)).toBeChecked();
  await expect(numbers(0)).toHaveText(existing);
  await expect(numbers(1)).toHaveText(larger);
  await expect(numbers(2)).toHaveText(both);

  // Six is the most.
  await page.click('#keep');
  await expect(name(2)).toHaveValue('Version 3');
  for (const [file, diameter] of [['a.inp', '0.3'], ['b.inp', '0.35'], ['c.inp', '0.4']] as const) {
    await page.setInputFiles('#base-file', { name: file, mimeType: 'text/plain', buffer: Buffer.from(EXAMPLE.replace(/^(P6\s+CIRCULAR\s+)\S+/m, `$1${diameter}`)) });
    await expect(state).toHaveText(`Comparing with ${file}.`);
  }
  await expect(rows).toHaveCount(6);
  await expect(page.locator('#versions-note')).toContainText('6 versions is the most.');
  await expect(numbers(3).first()).toHaveText('165 m³ out of 3 nodes');
  await expect(numbers(5).first()).toHaveText(/ m³ out of \d nodes?$/);
  await page.setInputFiles('#base-file', { name: 'd.inp', mimeType: 'text/plain', buffer: Buffer.from(EXAMPLE) });
  await expect(page.locator('#compare-problem')).toHaveText('6 versions are kept, and that is the most. Remove one first.');
  await expect(rows).toHaveCount(6);
  await expect(state).toHaveText('Comparing with c.inp.');

  // The one that is compared with goes, and with it the comparison.
  await page.getByRole('button', { name: 'Remove c.inp' }).click();
  await expect(rows).toHaveCount(5);
  await expect(state).toHaveText('Not comparing with any version. Pick one in the table to see what is different.');
  await expect(page.locator('#versus')).toBeHidden();
  await expect(page.locator('#compare-problem')).toBeEmpty();
  // Another model has no versions yet.
  await page.click('#new');
  await expect(verdict(page)).toHaveText('An empty map');
  await expect(page.locator('#versions-part')).toBeHidden();
  await expect(state).toContainText('Keep this version first');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('swmm-web.versions'))).toBeNull();
});

test('changes many parts in one table', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  const cell = (id: string, label: string) => page.locator('#sheet').getByLabel(`${label} of ${id}`, { exact: true });
  const tick = (id: string) => page.locator('#sheet').getByLabel(`Tick ${id}`, { exact: true });
  const names = page.locator('#sheet tbody th');
  const heads = page.locator('#sheet thead th');
  const ticked = page.locator('#sheet-ticked');
  const said = page.locator('#sheet-note');
  const wrong = page.locator('#sheet-problem');
  const flooding = page.locator('#tiles .tile').first();
  const rough = 'Roughness (Manning’s n)';
  const pipes = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10', 'P11'];

  // Folded away until it is asked for.
  await expect(page.locator('#sheet-body')).toBeHidden();
  await openTable(page);
  await expect(page.locator('#sheet-body')).toBeVisible();
  await expect(page.locator('#sheet-open')).toHaveText('Hide the table');
  await expect(page.locator('#sheet-open')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#sheet-kind option')).toHaveText(['Junctions (11)', 'Outfalls (1)', 'Storage units (1)', 'Pipes (11)', 'Orifices (1)', 'Weirs (1)', 'Subcatchments (10)', 'Rain gauges (1)']);
  await expect(page.locator('#sheet-kind')).toHaveValue('conduit');
  await expect(names).toHaveText(pipes);
  await expect(heads).toContainText(['Name', 'From', 'To', 'Length m', rough, 'Shape', 'Diameter m', 'Barrels side by side']);
  await expect(cell('P1', 'Diameter')).toHaveValue('0.375');
  await expect(cell('P1', 'Shape')).toHaveValue('CIRCULAR');
  await expect(cell('P1', 'To')).toHaveValue('MH2');
  await expect(ticked).toHaveText('No row is ticked.');
  await expect(page.locator('#sheet-set')).toBeDisabled();
  await expect(page.locator('#sheet-what')).toHaveValue('CONDUITS-3');
  await expect(page.locator('#sheet-turn')).toBeHidden();

  // One number where it stands: Enter takes it and goes down the column, and SWMM runs again.
  await cell('P1', 'Diameter').fill('0,6');
  await cell('P1', 'Diameter').press('Enter');
  await expect(cell('P2', 'Diameter')).toBeFocused();
  await expect(cell('P1', 'Diameter')).toHaveValue('0.6');
  await expect(flooding).toContainText('27 m³');
  // The name shows the part on the map, with its form beside it.
  await page.locator('#sheet').getByRole('button', { name: 'P1, show it on the map', exact: true }).click();
  await expect(page.locator('#props-title')).toHaveText('Pipe P1');
  await expect(field(page, 'Diameter')).toHaveValue('0.6');
  await expect(page.locator('#sheet tr.is-chosen th')).toHaveText(['P1']);
  // And the form changes the row.
  await type(page, 'Length', '120');
  await expect(cell('P1', 'Length')).toHaveValue('120');

  // A number that SWMM would refuse goes nowhere.
  await cell('P2', 'Length').fill('-4');
  await cell('P2', 'Length').press('Tab');
  await expect(wrong).toHaveText('P2, Length: It has to be more than 0.');
  await expect(cell('P2', 'Length')).toHaveAttribute('aria-invalid', 'true');
  await cell('P2', 'Length').fill('95');
  await cell('P2', 'Length').press('Tab');
  await expect(wrong).toBeEmpty();
  await expect(cell('P2', 'Length')).toHaveValue('95');
  await expect(cell('P2', 'Length')).not.toHaveAttribute('aria-invalid', 'true');

  // Two rows ticked, and one roughness for both.
  await tick('P3').check();
  await tick('P4').check();
  await expect(ticked).toHaveText('2 of 11 pipes ticked.');
  await expect(page.locator('#sheet-all')).toHaveJSProperty('indeterminate', true);
  await page.selectOption('#sheet-what', { label: rough });
  await page.fill('#sheet-value', '0');
  await page.click('#sheet-set');
  await expect(wrong).toHaveText('It has to be more than 0.');
  await expect(cell('P3', rough)).toHaveValue('0.013');
  await page.fill('#sheet-value', '0.015');
  await page.click('#sheet-set');
  await expect(said).toHaveText(`${rough} is now 0.015 for 2 pipes. Undo takes it back.`);
  await expect(note(page)).toHaveText(`${rough} is now 0.015 for 2 pipes. Undo takes it back.`);
  await expect(wrong).toBeEmpty();
  await expect(cell('P3', rough)).toHaveValue('0.015');
  await expect(cell('P4', rough)).toHaveValue('0.015');
  await expect(cell('P5', rough)).toHaveValue('0.013');
  await page.click('#sheet-set');
  await expect(said).toHaveText('Nothing changed: the rows had that already.');

  // All of them multiplied, as one step for Undo.
  await page.locator('#sheet-all').check();
  await expect(ticked).toHaveText('11 of 11 pipes ticked.');
  await page.selectOption('#sheet-how', 'times');
  await page.fill('#sheet-value', '1.1');
  await page.click('#sheet-set');
  await expect(said).toHaveText(`Multiplied ${rough} by 1.1 for 11 pipes. Undo takes it back.`);
  await expect(cell('P3', rough)).toHaveValue('0.0165');
  await expect(cell('P5', rough)).toHaveValue('0.0143');
  await page.click('#undo');
  await expect(cell('P3', rough)).toHaveValue('0.015');
  await expect(cell('P5', rough)).toHaveValue('0.013');
  await expect(ticked).toHaveText('11 of 11 pipes ticked.');

  // A shape is a menu and cannot be multiplied. A box needs a width, which round pipes do not have.
  await page.locator('#sheet-all').uncheck();
  await expect(ticked).toHaveText('No row is ticked.');
  await tick('P11').check();
  await page.selectOption('#sheet-what', { label: 'Shape' });
  await expect(page.locator('#sheet-how')).toHaveValue('set');
  await expect(page.locator('#sheet-how option[value=times]')).toBeDisabled();
  await page.selectOption('#sheet-value', 'RECT_CLOSED');
  await page.click('#sheet-set');
  await expect(said).toHaveText('Shape is now Box for 1 pipe. Undo takes it back.');
  await expect(heads).toContainText(['Diameter / Height m', 'Width m']);
  await expect(cell('P11', 'Width')).toHaveValue('0.600');
  await expect(cell('P1', 'Width')).toHaveCount(0);
  await page.locator('#sheet-all').check();
  await page.selectOption('#sheet-what', { label: 'Width, m' });
  await page.fill('#sheet-value', '0.9');
  await page.click('#sheet-set');
  await expect(said).toHaveText('Width is now 0.9 m for 1 pipe. 10 of the ticked rows do not have it. Undo takes it back.');
  await expect(cell('P11', 'Width')).toHaveValue('0.9');

  // A name to look for, and a column to sort by: up, down, and the order of the file again.
  await page.fill('#sheet-search', 'p1');
  await expect(names).toHaveText(['P1', 'P10', 'P11']);
  await expect(page.locator('#sheet-range')).toHaveText('Rows 1 to 3 of 3 with “p1” in the name');
  await expect(page.locator('#sheet-all')).toHaveAccessibleName('Tick the 3 pipes that the search shows');
  await page.fill('#sheet-search', 'zz');
  await expect(page.locator('#sheet-range')).toHaveText('No pipe has “zz” in its name.');
  await expect(page.locator('#sheet-scroll')).toBeHidden();
  await page.fill('#sheet-search', '');
  await expect(names).toHaveText(pipes);
  const byLength = heads.getByRole('button', { name: 'Length' });
  // By keyboard, and whoever stands on the head of a column stays there.
  await byLength.focus();
  await page.keyboard.press('Enter');
  await expect(names).toHaveText(['P10', 'P11', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P1']);
  await expect(heads.filter({ hasText: 'Length' })).toHaveAttribute('aria-sort', 'ascending');
  await expect(byLength).toBeFocused();
  await byLength.click();
  await expect(names).toHaveText(['P1', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P2', 'P11', 'P10']);
  await expect(heads.filter({ hasText: 'Length' })).toHaveAttribute('aria-sort', 'descending');
  await byLength.click();
  await expect(names).toHaveText(pipes);
  await expect(page.locator('#sheet thead [aria-sort]')).toHaveCount(0);

  // Another kind has its own columns, and no ticks left over. Every invert down by half a metre.
  await page.selectOption('#sheet-kind', 'junction');
  await expect(names.first()).toHaveText('MH1');
  await expect(names).toHaveCount(11);
  await expect(ticked).toHaveText('No row is ticked.');
  await expect(heads).toContainText(['Name', 'Invert elevation m', 'Depth to the rim m']);
  await expect(cell('MH1', 'Invert elevation')).toHaveValue('103.00');
  await page.locator('#sheet-all').check();
  await expect(page.locator('#sheet-what')).toHaveValue('JUNCTIONS-1');
  await page.selectOption('#sheet-how', 'add');
  await page.fill('#sheet-value', '-0,5');
  await page.click('#sheet-set');
  await expect(said).toHaveText('Took 0,5 m off Invert elevation for 11 junctions. Undo takes it back.');
  await expect(cell('MH1', 'Invert elevation')).toHaveValue('102.5');
  await expect(verdict(page)).toHaveText(/flood/);

  // The table is of the model that is open.
  await page.click('#new');
  await expect(verdict(page)).toHaveText('An empty map');
  await expect(page.locator('#sheet-part')).toBeHidden();
});

test('turns the pages of a long table', async ({ page }) => {
  await open(page);
  const count = 120;
  const lines = (line: (i: number) => string): string => Array.from({ length: count }, (_, i) => line(i)).join('\n');
  const long = `[OPTIONS]\nFLOW_UNITS LPS\nFLOW_ROUTING DYNWAVE\nSTART_DATE 07/01/2026\nEND_DATE 07/01/2026\nEND_TIME 01:00:00\nREPORT_STEP 00:05:00\nROUTING_STEP 30\n[JUNCTIONS]\n${lines((i) => `N${i + 1} ${(120 - i * 0.1).toFixed(1)} 2 0 0 0`)}\n[OUTFALLS]\nOut 100 FREE NO\n[CONDUITS]\n${lines((i) => `C${i + 1} N${i + 1} ${i + 1 < count ? `N${i + 2}` : 'Out'} ${40 + (i % 7)} 0.013 0 0 0 0`)}\n[XSECTIONS]\n${lines((i) => `C${i + 1} CIRCULAR 0.45 0 0 0 1`)}\n[COORDINATES]\n${lines((i) => `N${i + 1} ${i * 40} ${(i % 2) * 30}`)}\nOut ${count * 40} 0\n`;
  await page.setInputFiles('#files', { name: 'long-street.inp', mimeType: 'text/plain', buffer: Buffer.from(long) });
  await expect(verdict(page)).toHaveText('Nothing floods');
  await openTable(page);
  const names = page.locator('#sheet tbody th');
  const range = page.locator('#sheet-range');
  await expect(page.locator('#sheet-kind')).toHaveValue('conduit');
  await expect(names).toHaveCount(50);
  await expect(range).toHaveText('Rows 1 to 50 of 120');
  await expect(page.locator('#sheet-before')).toBeDisabled();
  await page.click('#sheet-after');
  await expect(range).toHaveText('Rows 51 to 100 of 120');
  await expect(names.first()).toHaveText('C51');
  await page.click('#sheet-after');
  await expect(range).toHaveText('Rows 101 to 120 of 120');
  await expect(names).toHaveCount(20);
  await expect(page.locator('#sheet-after')).toBeDisabled();

  // The tick at the top is for all the rows, on every page.
  await page.locator('#sheet-all').check();
  await expect(page.locator('#sheet-ticked')).toHaveText('120 of 120 pipes ticked.');
  await page.selectOption('#sheet-what', { label: 'Diameter, m' });
  await page.fill('#sheet-value', '0.6');
  await page.click('#sheet-set');
  await expect(page.locator('#sheet-note')).toHaveText('Diameter is now 0.6 m for 120 pipes. Undo takes it back.');
  await expect(range).toHaveText('Rows 101 to 120 of 120');
  await page.click('#sheet-before');
  await page.click('#sheet-before');
  await expect(page.locator('#sheet').getByLabel('Diameter of C1', { exact: true })).toHaveValue('0.6');
  await expect(page.locator('#sheet').getByLabel('Tick C1', { exact: true })).toBeChecked();

  // A search starts at its first page, and a sort goes through all the rows.
  await page.click('#sheet-after');
  await page.fill('#sheet-search', 'c11');
  await expect(range).toHaveText('Rows 1 to 11 of 11 with “c11” in the name');
  await expect(names.first()).toHaveText('C11');
  await page.fill('#sheet-search', '');
  await page.locator('#sheet thead').getByRole('button', { name: 'Name' }).click();
  await page.locator('#sheet thead').getByRole('button', { name: 'Name' }).click();
  await expect(names.first()).toHaveText('C120');
  await expect(range).toHaveText('Rows 1 to 50 of 120');
});

test('shows a run of pipes from the side, with the water in it', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  const lead = page.locator('#profile-lead');
  const clock = page.locator('#profile-clock');
  const reading = page.locator('#profile-reading');
  const water = () => page.locator('#profile .water').first().getAttribute('d');
  await tab(page, 'profile');
  // Through the node where the most water came out, from the top of its street down to the creek.
  await expect(lead).toHaveText(/^From MH1 to Creek: 9 links, 775 m\. Heights are drawn \d+ times larger than lengths\.$/);
  await expect(page.locator('#profile-from')).toHaveValue('MH1');
  await expect(page.locator('#profile-to')).toHaveValue('CREEK');
  await expect(page.locator('#profile-to option')).toHaveText(['MH2', 'MH3', 'MH4', 'MH7', 'MH8', 'MH10', 'Pond', 'MH11', 'Creek']);
  await expect(page.locator('#profile-least')).toHaveText('Water came out at MH1 and MH2.');
  await expect(page.locator('#profile-legend li')).toHaveText(['Water at the time shown', 'Highest in the run', 'Comes out here']);
  await expect(page.locator('#profile .stop-name').first()).toHaveText('MH1');
  await expect(page.locator('#profile .stop-name', { hasText: 'Creek' })).toHaveCount(1);
  // It opens at the time when these pipes held the most.
  await expect(clock).toHaveText('Jul 1, 00:40');
  await expect(page.locator('#profile-time')).toHaveAttribute('aria-valuetext', 'Jul 1, 00:40');
  await expect(page.locator('#profile .spill')).toHaveAttribute('d', /^M.+z$/);
  const full = await water();
  expect(full).toMatch(/^M/);

  // Another time, by hand and by itself.
  await page.locator('#profile-time').fill('3');
  await expect(clock).toHaveText('Jul 1, 00:08');
  expect(await water()).not.toBe(full);
  await expect(page.locator('#profile .spill')).toHaveAttribute('d', '');
  await page.click('#profile-play');
  await expect(page.locator('#profile-play')).toHaveText('Pause');
  await expect(clock).not.toHaveText('Jul 1, 00:08');
  await page.click('#profile-play');
  await expect(page.locator('#profile-play')).toHaveText('Play');
  await page.locator('#profile-time').fill('19');

  // With the keyboard: from node to node, and Enter for the map and the chart.
  await page.mouse.move(0, 0);
  await page.locator('#profile svg').focus();
  await page.keyboard.press('ArrowRight');
  await expect(reading).toHaveText('MH1: ground at 105.4 m, water at 105.4 m, and coming out. Highest 105.4 m.');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(reading).toHaveText(/^MH3: ground at 104\.6 m, water at 104\.3\d? m, 0\.\d+ m under it\. Highest 104\.36 m\.$/);
  await page.keyboard.press('End');
  await expect(reading).toHaveText(/^Creek: the pipe ends at 97\.9 m\. Water at 98\.\d+ m, highest 98\.3 m\.$/);
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(page.locator('#chart-title')).toHaveText('Node MH2');
  await expect(page.locator('#props-title')).toHaveText('Junction MH2');
  await expect(page.locator('#profile .stop-name.is-chosen')).toHaveText('MH2');
  await expect(page.locator('#profile svg')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(reading).toContainText('the picture to read a node');

  // A part that is not on the run offers to be.
  await expect(page.locator('#profile-other')).toBeHidden();
  await page.selectOption('#find', { label: 'MH9' });
  await expect(page.locator('#profile-through')).toHaveText('Draw it through MH9 instead');
  await page.click('#profile-through');
  await expect(lead).toContainText('From MH9 to Creek: 5 links, 375 m.');
  await expect(page.locator('#profile-least')).toHaveText('Nowhere on this run did the water reach the ground. It came closest at Pond: 0.45 m to spare.');
  await expect(page.locator('#profile-legend li')).toHaveText(['Water at the time shown', 'Highest in the run']);
  await expect(page.locator('#profile-other')).toBeHidden();
  await page.selectOption('#find', { label: 'P5' });
  await page.click('#profile-through');
  await expect(lead).toContainText('From MH5 to Creek: 8 links, 675 m.');
  // The two ends by hand.
  await page.selectOption('#profile-to', { label: 'MH10' });
  await expect(lead).toContainText('From MH5 to MH10: 5 pipes, 500 m.');
  await page.selectOption('#profile-from', { label: 'MH1' });
  await expect(lead).toContainText('From MH1 to MH10: 6 pipes, 600 m.');
  await expect(page.locator('#profile-to')).toHaveValue('MH10');
  await page.locator('#along-part summary').click();
  await expect(page.locator('#along tbody tr')).toHaveCount(7);
  await expect(cells(page, 'along', 'MH1')).toHaveText(['105.4', '105.4', 'none']);
  await expect(cells(page, 'along', 'MH3')).toHaveText(['104.6', '104.36', '0.24']);

  // The run stays while the model changes, and shows the version before beside it.
  await tab(page, 'versions');
  await page.click('#keep');
  await tab(page, 'profile');
  await page.selectOption('#find', { label: 'P1' });
  await expect(page.locator('#props-title')).toContainText('P1');
  await type(page, 'Diameter', '0.6');
  await expect(page.locator('#against')).toContainText('less water comes out in all');
  await expect(lead).toContainText('From MH1 to MH10: 6 pipes, 600 m.');
  await expect(page.locator('#profile-legend')).toContainText('Dashed: highest in Version 1');
  await expect(page.locator('#profile .line.is-before')).toHaveCount(1);
  await expect(page.locator('#along thead th')).toHaveText(['Node', 'Ground (m)', 'Highest water (m)', 'Room left (m)', 'Highest before (m)']);
  await expect(cells(page, 'along', 'MH3')).toHaveText([/^104\.6$/, /^104\.\d+$/, /^0\.\d+$/, '104.36']);
  // A model without pipes has no side to see it from.
  await page.click('#new');
  await expect(verdict(page)).toHaveText('An empty map');
  await expect(page.locator('#profile-part')).toBeHidden();
});

test('shows the water on the map at any time of the run', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  const now = page.locator('#map-now');
  const time = page.locator('#map-time');
  const legend = page.locator('#map-legend li:visible');
  const drawn = (look: string) => page.locator(`#map ${look}`).getAttribute('d');
  const whole = 'The whole run: where water came out, and the pipes that ran full.';
  // First what the whole run did.
  await expect(now).toHaveText(whole);
  await expect(page.locator('#map-whole')).toBeHidden();
  await expect(legend).toHaveText(['Flooded, larger for more water', 'Pipe that ran full', 'Storage', 'Outfall', 'Rain gauge']);
  await expect(page.locator('#map .puddle')).toHaveCount(3);
  expect(await drawn('.links.is-full')).toMatch(/^M/);
  expect(await drawn('.spill')).toBe('');

  // The worst of the storm: what comes out, and how full every pipe is.
  await time.fill('19');
  const worst = 'Jul 1, 00:40: water comes out of 3 nodes, and 9 of 11 pipes are full.';
  await expect(now).toHaveText(worst);
  await expect(time).toHaveAttribute('aria-valuetext', worst);
  await expect(page.locator('#map svg')).toHaveAttribute('aria-label', new RegExp(`subcatchments\\. At the time shown: ${worst.replaceAll('.', '\\.')}$`));
  await expect(legend).toHaveText(['Water coming out, larger for more', 'Water in a pipe, thicker for fuller', 'Full pipe', 'Storage', 'Outfall', 'Rain gauge']);
  await expect(page.locator('#map .puddle')).toHaveCount(0);
  expect(await drawn('.links.is-full')).toBe('');
  expect(await drawn('.spill')).toMatch(/^M/);
  expect(await drawn('.links.is-brim')).toMatch(/^M/);
  // The picture from the side is at the same time.
  await expect(page.locator('#profile-clock')).toHaveText('Jul 1, 00:40');
  // Before the storm got there.
  await time.fill('5');
  await expect(now).toHaveText('Jul 1, 00:12: no water comes out, and no pipe is full.');
  expect(await drawn('.spill')).toBe('');
  expect(await drawn('.links.is-brim')).toBe('');
  expect(await drawn('.links.is-wet-1')).toMatch(/^M/);
  await expect(page.locator('#profile-clock')).toHaveText('Jul 1, 00:12');
  // The other slider moves the map too.
  await tab(page, 'profile');
  await page.locator('#profile-time').fill('30');
  await expect(now).toContainText('Jul 1, 01:02:');
  await expect(time).toHaveValue('30');

  // The storm plays in both, from either button.
  await page.click('#map-play');
  await expect(page.locator('#map-play')).toHaveText('Pause');
  await expect(page.locator('#profile-play')).toHaveText('Pause');
  await expect(now).not.toContainText('Jul 1, 01:02:');
  await page.click('#profile-play');
  await expect(page.locator('#map-play')).toHaveText('Play');

  // A time picked in the chart, with the pointer and with the keys. A dotted line stays there.
  await tab(page, 'chart');
  const chart = page.locator('#chart');
  await expect(chart.locator('svg')).toBeVisible();
  await chart.scrollIntoViewIfNeeded();
  const box = (await chart.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('#profile-clock')).toHaveText(/^Jul 1, 0[23]:\d\d$/);
  await expect(now).toContainText(`${await page.locator('#profile-clock').textContent()}:`);
  await expect(page.locator('#chart .moment')).toHaveAttribute('d', /^M/);
  await page.mouse.move(0, 0);
  await expect(page.locator('#reading')).toHaveText(/^(Move over the chart to read a value\. A click|Touch the chart to read a value\. A tap) shows that time in the pictures: the dotted line\.$/);
  await chart.locator('svg').focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await expect(now).toContainText('Jul 1, 00:02:');
  await expect(page.locator('#profile-clock')).toHaveText('Jul 1, 00:02');

  // The time stays while the model changes.
  await time.fill('19');
  await page.selectOption('#find', { label: 'P1' });
  await expect(page.locator('#props-title')).toContainText('P1');
  await type(page, 'Diameter', '0.6');
  await expect(now).toHaveText('Jul 1, 00:40: water comes out of 2 nodes, and 9 of 11 pipes are full.');
  await expect(time).toBeEnabled();
  // And the whole run again.
  await page.click('#map-whole');
  await expect(now).toHaveText(whole);
  await expect(page.locator('#map-whole')).toBeHidden();
  await expect(page.locator('#map .puddle')).toHaveCount(3);
  expect(await drawn('.spill')).toBe('');
  expect(await drawn('.links.is-wet-4')).toBe('');
  await expect(legend).toHaveText(['Flooded, larger for more water', 'Pipe that ran full', 'Storage', 'Outfall', 'Rain gauge']);
  // A model without results has no time to pick.
  await page.click('#new');
  await expect(verdict(page)).toHaveText('An empty map');
  await expect(page.locator('#map-when')).toBeHidden();
  await expect(now).toBeHidden();
});

test('colours the map by a number of the run or of the model', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  const links = page.getByLabel('Colour the links by');
  const nodes = page.getByLabel('Colour the nodes by');
  const areas = page.getByLabel('Colour the subcatchments by');
  const words = (of: string) => page.locator(`#scale-${of} p`);
  const names = (of: string) => page.locator(`#scale-${of} .scale-name`);
  const counts = (of: string) => page.locator(`#scale-${of} .scale-count`);
  const total = async (of: string): Promise<number> => (await counts(of).allTextContents()).reduce((sum, text) => sum + parseInt(text, 10), 0);
  const drawn = (look: string) => page.locator(`#map ${look}`).getAttribute('d');
  const legend = page.locator('#map-legend li:visible');
  const flows = ['under 150', '150 to 300', '300 to 450', '450 to 1,000', '1,000 and over'];
  const inverts = ['2 nodes', '3 nodes', '3 nodes', '3 nodes', '2 nodes'];

  // The box is shut until somebody opens it, and the map is as it always was.
  await expect(links).toBeHidden();
  await page.click('#colour-box summary');
  await expect(links).toHaveValue('');
  await expect(links.locator('option')).toHaveText(['Whether they ran full', 'Peak flow', 'Peak velocity', 'Fullest in the run', 'Peak flow, of its full flow', 'Diameter or height', 'Slope', 'Length', 'Roughness']);
  await expect(page.locator('#colour-box .scale')).toHaveCount(0);

  // The peak flow of every link, in five classes with round edges and the number of links in each.
  await links.selectOption({ label: 'Peak flow' });
  await expect(words('link')).toHaveText('In L/s, and how many links');
  await expect(names('link')).toHaveText(flows);
  await expect(counts('link')).toHaveText(['1 link', '5 links', '3 links', '1 link', '3 links']);
  for (const step of [1, 2, 3, 4, 5]) expect(await drawn(`.links.is-tone-${step}`)).toMatch(/^M/);
  // A pipe in the colour of its flow is not also in the colour of a full pipe. The nodes still say where it flooded.
  expect(await drawn('.links.is-full')).toBe('');
  await expect(legend).toHaveText(['Flooded, larger for more water', 'Storage', 'Outfall', 'Rain gauge']);
  await expect(page.locator('#map .puddle')).toHaveCount(3);
  // The number is beside the name of a part that gets its name on the map, and the selected part always does.
  await page.selectOption('#find', { label: 'P4' });
  await expect(page.locator('#map svg text').filter({ hasText: /^P4: 845$/ })).toBeVisible();
  await expect(page.locator('#map svg')).toHaveAttribute('aria-label', /Links are coloured by peak flow\.$/);

  // A number of the model needs no run: how high the nodes lie, and how much of each subcatchment is paved.
  await nodes.selectOption({ label: 'Invert elevation' });
  await expect(words('node')).toHaveText('In m, and how many nodes');
  await expect(names('node')).toHaveText(['under 98.6', '98.6 to 100.8', '100.8 to 101.6', '101.6 to 102.6', '102.6 and over']);
  await expect(counts('node')).toHaveText(inverts);
  await expect(page.locator('#map .puddle')).toHaveCount(0);
  await expect(legend).toHaveText(['Storage', 'Outfall', 'Rain gauge']);
  await areas.selectOption({ label: 'Impervious share' });
  await expect(words('area')).toHaveText('In %, and how many subcatchments');
  await expect(names('area')).toHaveText(['under 20', '20 to 40', '40 to 60', '60 to 80', '80 and over']);
  await expect(counts('area')).toHaveText(['1 subcatchment', '0 subcatchments', '7 subcatchments', '1 subcatchment', '1 subcatchment']);
  expect(await drawn('.areas.is-tone-2')).toBe('');
  expect(await drawn('.areas.is-tone-3')).toMatch(/^M/);
  expect(await drawn('.nodes.is-tone-5')).toMatch(/^M/);

  // At one time of the run the links have the flow of then, in the same classes, and no water is drawn over the colours.
  await page.locator('#map-time').fill('19');
  await expect(words('link')).toHaveText('Flow at the time shown, in L/s, and how many links');
  await expect(names('link')).toHaveText(flows);
  await expect(counts('link')).toHaveText(['5 links', '2 links', '2 links', '1 link', '3 links']);
  await expect(words('node')).toHaveText('In m, and how many nodes');
  expect(await drawn('.links.is-brim')).toBe('');
  expect(await drawn('.links.is-wet-1')).toBe('');
  expect(await drawn('.spill')).toBe('');
  // Before the storm nothing flows: every link is in the lowest class.
  await page.locator('#map-time').fill('0');
  await expect(counts('link')).toHaveText(['13 links', '0 links', '0 links', '0 links', '0 links']);
  await page.click('#map-whole');
  await expect(words('link')).toHaveText('In L/s, and how many links');
  await expect(counts('link')).toHaveText(['1 link', '5 links', '3 links', '1 link', '3 links']);

  // A result waits for a run of the model as it is now. A number of the model does not.
  await page.uncheck('#auto');
  await page.selectOption('#find', { label: 'P1' });
  await type(page, 'Diameter', '0.6');
  await expect(words('link')).toHaveText('Comes with the next run of the model.');
  await expect(names('link')).toHaveCount(0);
  expect(await drawn('.links.is-tone-5')).toBe('');
  await expect(counts('node')).toHaveText(inverts);
  await page.click('#run');
  await expect(words('link')).toHaveText('In L/s, and how many links');
  expect(await total('link')).toBe(13);
  // The size of a link is the model's, and a pipe that was made larger is in another class at once.
  await links.selectOption({ label: 'Diameter or height' });
  await expect(words('link')).toHaveText('In m, and how many links');
  const sizes = await counts('link').allTextContents();
  await type(page, 'Diameter', '0.9');
  await expect(counts('link')).not.toHaveText(sizes);
  expect(await total('link')).toBe(13);

  // The colours are there at the next visit, with their box open. Nothing again, and the map is as it was.
  await page.reload();
  await expect(links).toHaveValue('size');
  await expect(nodes).toHaveValue('invert');
  await expect(counts('node')).toHaveText(inverts);
  for (const menu of [links, nodes, areas]) await menu.selectOption('');
  await expect(page.locator('#colour-box .scale')).toHaveCount(0);
  await expect(page.locator('#desk')).toHaveClass(/has-run/);
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  expect(await drawn('.links.is-full')).toMatch(/^M/);
  await page.click('#colour-box summary');
  await expect(links).toBeHidden();
});

test('compares with a model from a file', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  const state = page.locator('#compare-state');
  const against = page.locator('#against');
  // The same streets with a pipe under Oak Street that is too small.
  const smaller = EXAMPLE.replace(/^(P6\s+CIRCULAR\s+)\S+/m, '$10.3');
  expect(smaller).not.toBe(EXAMPLE);
  await tab(page, 'versions');
  await page.setInputFiles('#base-file', { name: 'smaller.inp', mimeType: 'text/plain', buffer: Buffer.from(smaller) });
  await expect(state).toHaveText('Comparing with smaller.inp.');
  await expect(against).toHaveText('Against smaller.inp: MH6 no longer floods, MH2 floods now, 82% less water comes out in all and the peak at Creek is up 14%.');
  await expect(page.locator('#versus-title')).toHaveText('Against smaller.inp');
  await expect(page.locator('#changes li')).toHaveText([/^Pipe P6 Height or diameter: 0\.3 m → 0\.450 m \(\+50%\)$/]);
  await expect(cells(page, 'moved', 'MH6')).toHaveText(['Flood volume', '127 m³', '0 m³', 'no longer floods']);
  await expect(page.locator('#map .puddle.is-gone')).toHaveCount(1);
  await expect(page.locator('#map .puddle.is-fresh')).toHaveCount(1);
  await expect(page.locator('#tiles .tile').first()).toContainText('Before: 165 m³ out of 3 nodes');
  await expect(page.locator('#tiles .tile').nth(2)).toContainText('Before: 327 L/s, 3,260 m³');
  // The file is a version like one that was kept, with the model on the map under it.
  await expect(page.locator('#versions tbody tr')).toHaveCount(2);
  await expect(page.locator('#versions .version-name')).toHaveValue('smaller.inp');
  await expect(page.locator('#versions tbody tr').first().locator('td[data-head]')).toHaveText(['165 m³ out of 3 nodes', '10 of 11', '327 L/s', '3,260 m³']);
  await expect(page.locator('#versions tbody tr').nth(1).locator('td[data-head]')).toHaveText(['29 m³ out of 3 nodes', '10 of 11', '373 L/s', '3,380 m³']);

  await page.setInputFiles('#base-file', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Call the city about the culvert.') });
  await expect(page.locator('#compare-problem')).toHaveText('notes.txt is not a SWMM model, so there is nothing to compare with.');
  await expect(state).toHaveText('Comparing with smaller.inp.');
  // A version that SWMM refuses is no version to compare with.
  await page.setInputFiles('#base-file', fixture('lost.inp'));
  await expect(against).toHaveText('There is nothing to compare with: lost.inp does not run.');
  await expect(page.locator('#versus-lead')).toContainText('ERROR 209');
  await expect(page.locator('#versions tbody tr').nth(1).locator('td[data-head]')).toHaveText(['does not run', '–', '–', '–']);
  await expect(page.locator('#compare-problem')).toBeEmpty();
  await expect(page.locator('#map .puddle.is-gone')).toHaveCount(0);
  await expect(verdict(page)).toHaveText('3 nodes flood');
  // A version that was kept belongs to the model it was kept from.
  await page.click('#new');
  await expect(verdict(page)).toHaveText('An empty map');
  await expect(state).toContainText('Keep this version first');
  await page.click('#example');
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await expect(page.locator('#versus')).toBeHidden();
});

test('keeps the comparison for the next visit', async ({ page }) => {
  await open(page);
  await tab(page, 'versions');
  await page.click('#keep');
  await page.selectOption('#find', { label: 'P1' });
  await expect(page.locator('#props-title')).toContainText('P1');
  await type(page, 'Diameter', '0.6');
  await expect(page.locator('#against')).toContainText('less water comes out in all');
  await expect.poll(() => page.evaluate(() => /P1\s+CIRCULAR\s+0\.6\s/.test(JSON.parse(localStorage.getItem('swmm-web.model') ?? '{"text":""}').text))).toBe(true);
  await page.reload();
  await expect(page.locator('#compare-state')).toHaveText('Comparing with Version 1.');
  await expect(page.locator('#against')).toContainText('less water comes out in all');
  await expect(page.locator('#changes li')).toHaveText(['Pipe P1 Height or diameter: 0.375 m → 0.6 m (+60%)']);
  // Not comparing is remembered too, and so is a version that was removed.
  await page.click('#forget');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('swmm-web.versions') ?? '{}').versus)).toBe(-1);
  await page.reload();
  await expect(page.locator('#compare-state')).toContainText('Not comparing with any version.');
  await expect(page.locator('#versions .version-name')).toHaveValue('Version 1');
  await expect(page.locator('#versus')).toBeHidden();
  await page.getByRole('button', { name: 'Remove Version 1' }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('swmm-web.versions'))).toBeNull();
  await page.reload();
  await expect(page.locator('#compare-state')).toContainText('Keep this version first');
  await expect(page.locator('#loaded')).toContainText('kept in this browser');
  await expect(page.locator('#versus')).toBeHidden();

  // The one version that a visit before there could be several left behind.
  await page.evaluate(() => {
    const { text } = JSON.parse(localStorage.getItem('swmm-web.model') ?? '{"text":""}') as { text: string };
    localStorage.setItem('swmm-web.base', JSON.stringify({ name: 'the version kept on Dec 1, 10:00', text: text.replace(/(P1\s+CIRCULAR\s+)0\.6/, '$10.375') }));
  });
  await page.reload();
  await expect(page.locator('#compare-state')).toHaveText('Comparing with the version kept on Dec 1, 10:00.');
  await expect(page.locator('#against')).toContainText('less water comes out in all');
  await expect.poll(() => page.evaluate(() => [localStorage.getItem('swmm-web.base'), JSON.parse(localStorage.getItem('swmm-web.versions') ?? '{}').versus])).toEqual([null, 0]);
});

test('lays a street map behind a model, and only when asked', { tag: '@engines' }, async ({ page }) => {
  const asked = await streets(page);
  await open(page);
  await layers(page);
  const pictures = page.locator('#map .streets img');
  const place = page.locator('#place-note');
  // Nothing is fetched from anybody until somebody says what the coordinates are.
  await expect(page.locator('#place-system')).toHaveValue('');
  await expect(place).toContainText('A SWMM file does not say where on Earth it is.');
  await expect(page.locator('#map-credit')).toBeHidden();
  await expect(page.locator('#place-zone')).toBeHidden();
  await expect(page.locator('#place-start')).toBeHidden();
  expect(asked).toEqual([]);

  // The example was drawn on a sheet that starts at 0: as longitude and latitude that is nowhere.
  await page.selectOption('#place-system', 'degrees');
  await expect(place).toHaveText('These coordinates are nowhere on Earth as longitude and latitude. Another zone, or another system?');
  await expect(pictures).toHaveCount(0);
  await expect(page.locator('#map-credit')).toBeHidden();
  expect(asked).toEqual([]);
  // As UTM it lies on the equator, with its edge in the other half of the world on most screens.
  await page.selectOption('#place-system', 'utm');
  await expect(page.locator('#place-zone')).toHaveValue('17');
  await expect(page.locator('#place-half')).toHaveValue('north');
  await expect(place).toHaveText(/^(These coordinates are nowhere on Earth as UTM zone 17 north\. Another zone, or another system\?|The middle of the map is at 0\.00\d\d° N, 85\.\d+° W\.)$/);

  // A model that was surveyed: the example, moved to the foot of a tower in Toronto.
  await page.setInputFiles('#files', { name: 'toronto.inp', mimeType: 'text/plain', buffer: Buffer.from(moved(629707, 4833202)) });
  await expect(page.locator('#loaded')).toContainText('toronto.inp');
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await expect(page.locator('#place-system')).toHaveValue('');
  await expect(pictures).toHaveCount(0);
  asked.length = 0;
  await page.selectOption('#place-system', 'utm');
  await expect(place).toHaveText(/^The middle of the map is at 43\.64\d\d° N, 79\.38\d\d° W\.$/);
  await expect(page.locator('#map')).toHaveClass(/has-streets/);
  await expect.poll(() => asked.some((path) => shows(path, -79.3871, 43.6426))).toBe(true);
  expect(asked.length).toBeLessThanOrEqual(40);
  // The site's own security policy lets the pictures in, and each lies where the map has that ground.
  await expect.poll(() => pictures.evaluateAll((all) => all.length > 0 && all.every((img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0))).toBe(true);
  expect(await pictures.evaluateAll((all) => all.every((img) => /^matrix\(/.test(getComputedStyle(img).transform)))).toBe(true);
  const under = await page.evaluate(() => {
    const map = document.getElementById('map')!.getBoundingClientRect();
    // Together the pictures cover the whole map.
    const boxes = [...document.querySelectorAll('#map .streets img')].map((img) => img.getBoundingClientRect());
    const covered = (x: number, y: number): boolean => boxes.some((box) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom);
    return [[0.02, 0.02], [0.98, 0.02], [0.02, 0.98], [0.98, 0.98], [0.5, 0.5]].every(([x, y]) => covered(map.left + map.width * (x as number), map.top + map.height * (y as number)));
  });
  expect(under).toBe(true);
  // Whose map it is stands on it, with the way to the licence.
  await expect(page.locator('#map-credit')).toHaveText('© OpenStreetMap contributors');
  await expect(page.locator('#map-credit a')).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
  await expect(page.locator('#map-credit a')).toBeVisible();
  // The model is still what the map is for: a part can be picked through the streets.
  await page.selectOption('#find', { label: 'MH1' });
  await expect(page.locator('#props-title')).toContainText('MH1');
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);

  // Closer: other pictures, and never more than the page allows itself.
  const before = asked.length;
  await page.click('#zoom-in');
  await page.click('#zoom-in');
  await expect.poll(() => asked.length).toBeGreaterThan(before);
  expect(await pictures.count()).toBeLessThanOrEqual(40);
  // Another zone is another place, six degrees to the west.
  await page.selectOption('#place-zone', '16');
  await expect(place).toContainText('° N, 85.38');
  await page.selectOption('#place-zone', '17');
  await page.selectOption('#place-half', 'south');
  await expect(place).toContainText('° S, ');
  await page.selectOption('#place-half', 'north');
  // MTM zone 10 is the one of Toronto, with other numbers: these are not its numbers.
  await page.selectOption('#place-system', 'mtm');
  await expect(page.locator('#place-zone')).toHaveValue('10');
  await expect(page.locator('#place-half')).toBeHidden();
  await expect(place).toContainText('The middle of the map is at ');
  await expect(place).not.toContainText('79.38');
  await page.selectOption('#place-system', 'utm');
  await expect(place).toHaveText(/^The middle of the map is at 43\.64\d\d° N, 79\.38\d\d° W\.$/);

  // What was said about a file is known the next time the file comes.
  await page.click('#example');
  await expect(page.locator('#place-system')).toHaveValue('');
  await expect(pictures).toHaveCount(0);
  await page.setInputFiles('#files', { name: 'toronto.inp', mimeType: 'text/plain', buffer: Buffer.from(moved(629707, 4833202)) });
  await expect(page.locator('#place-system')).toHaveValue('utm');
  await expect(page.locator('#place-zone')).toHaveValue('17');
  await expect(pictures).not.toHaveCount(0);
  // And it comes back with a model that was kept between visits.
  await page.selectOption('#find', { label: 'MH1' });
  await type(page, 'Depth to the rim', '3.5');
  await expect(page.locator('#loaded')).toContainText('kept in this browser');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('swmm-web.model')?.includes('"utm"') ?? false)).toBe(true);
  // The run that the change started is over before the page goes: Firefox logs a worker that is cut off.
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(page.locator('#running')).toBeHidden();
  await page.reload();
  await expect(page.locator('#loaded')).toContainText('kept in this browser');
  await layers(page);
  await expect(page.locator('#place-system')).toHaveValue('utm');
  await expect(place).toHaveText(/^The middle of the map is at 43\.64\d\d° N, 79\.38\d\d° W\.$/);
  await expect(pictures).not.toHaveCount(0);

  // Off again: the pictures go, and nothing more is asked for.
  await page.selectOption('#place-system', '');
  await expect(pictures).toHaveCount(0);
  await expect(page.locator('#map-credit')).toBeHidden();
  await expect(page.locator('#map')).not.toHaveClass(/has-streets/);
  const after = asked.length;
  await page.click('#zoom-out');
  await page.click('#zoom-fit');
  expect(asked.length).toBe(after);
});

test('starts an empty map at a place on Earth', { tag: '@engines' }, async ({ page }) => {
  const asked = await streets(page);
  await open(page);
  await page.click('#new');
  await expect(verdict(page)).toHaveText('An empty map');
  await layers(page);
  await expect(page.locator('#place-start')).toBeVisible();
  await page.fill('#place-spot', 'somewhere nice');
  await page.press('#place-spot', 'Enter');
  await expect(page.locator('#place-problem')).toHaveText('That does not read as a latitude and a longitude. Like this: 43.6426, -79.3871');
  expect(asked).toEqual([]);
  await page.fill('#place-spot', '43.6426, -79.3871');
  await page.press('#place-spot', 'Enter');
  await expect(note(page)).toHaveText('The map is at 43.6426° N, 79.3871° W now, in the metres of UTM zone 17 north.');
  await expect(page.locator('#place-problem')).toHaveText('');
  await expect(page.locator('#place-system')).toHaveValue('utm');
  await expect(page.locator('#place-zone')).toHaveValue('17');
  await expect(page.locator('#place-note')).toHaveText('The middle of the map is at 43.6426° N, 79.3871° W.');
  await expect.poll(() => asked.some((path) => shows(path, -79.3871, 43.6426))).toBe(true);
  // What is drawn there has the coordinates of the place, and its length from them.
  await layers(page, false);
  await page.click('[data-tool=conduit]');
  await tap(page, 0.3, 0.5);
  await expect(note(page)).toContainText('Junction J1 is new');
  await tap(page, 0.7, 0.5);
  await expect(note(page)).toContainText('Pipe C1 goes from J1 to J2');
  await expect(page.locator('#place-start')).toBeHidden();
  const kept = (): Promise<string> => page.evaluate(() => (JSON.parse(localStorage.getItem('swmm-web.model') ?? '{}') as { text?: string }).text ?? '');
  await expect.poll(async () => /^C1\s+J1\s+J2\s/m.test(await kept())).toBe(true);
  const text = await kept();
  const spots = [...text.matchAll(/^J\d\s+(\S+)\s+(\S+)\s*$/gm)].map(([, x, y]) => [Number(x), Number(y)] as const);
  expect(spots).toHaveLength(2);
  for (const [x, y] of spots) {
    expect(Math.abs(x - 630087)).toBeLessThan(500);
    expect(Math.abs(y - 4833442)).toBeLessThan(350);
  }
  const length = Number(/^C1\s+J1\s+J2\s+(\S+)/m.exec(text)?.[1]);
  expect(Math.abs(length - Math.abs((spots[1] as readonly number[])[0]! - (spots[0] as readonly number[])[0]!))).toBeLessThan(1);
  // One step back and the sheet is the old one again. The streets go on saying where the numbers are.
  await page.click('#undo');
  await page.click('#undo');
  await page.click('#undo');
  await expect(page.locator('#place-note')).toContainText('The middle of the map is at ');
});

test('shrinks its marks on a crowded map, and passes over the 0 of a natural channel', async ({ page }) => {
  await open(page);
  // A long way out, the nodes of a street are dots.
  const nodes = page.locator('#map svg path.nodes').first();
  await expect(nodes).not.toHaveClass(/is-many/);
  const radius = async (): Promise<number> => Number(/a([\d.]+) /.exec((await nodes.getAttribute('d')) ?? '')?.[1]);
  expect(await radius()).toBe(4);
  for (let i = 0; i < 10; i += 1) await page.click('#zoom-out');
  await expect(nodes).toHaveClass(/is-many/);
  expect(await radius()).toBeLessThan(2.5);
  await page.click('#zoom-fit');
  await expect(nodes).not.toHaveClass(/is-many/);
  expect(await radius()).toBe(4);

  // A row with 0 where the form wants more: SWMM takes the roughness of a natural channel from its transect.
  const channel = EXAMPLE.replace(/^(P1\s+MH1\s+MH2\s+100\s+)0\.013/m, '$10    ');
  expect(channel).not.toBe(EXAMPLE);
  await page.setInputFiles('#files', { name: 'channel.inp', mimeType: 'text/plain', buffer: Buffer.from(channel) });
  await expect(page.locator('#loaded')).toContainText('channel.inp');
  await openTable(page);
  await page.selectOption('#sheet-kind', 'conduit');
  await page.locator('#sheet-all').check();
  await page.selectOption('#sheet-what', { label: 'Roughness (Manning’s n)' });
  await page.selectOption('#sheet-how', 'times');
  await page.fill('#sheet-value', '2');
  await page.click('#sheet-set');
  await expect(page.locator('#sheet-problem')).toHaveText('');
  await expect(page.locator('#sheet-note')).toHaveText('Multiplied Roughness (Manning’s n) by 2 for 10 pipes. 1 row holds 0 there, and 0 it stays. Undo takes it back.');
  await expect(page.locator('#sheet').getByLabel('Roughness (Manning’s n) of P1', { exact: true })).toHaveValue('0');
  await expect(page.locator('#sheet').getByLabel('Roughness (Manning’s n) of P2', { exact: true })).toHaveValue('0.026');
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
  await expect(page.locator('#desk')).not.toHaveClass(/has-run/);
  // The missing file alone goes to the model that is already here.
  await page.setInputFiles('#files', fixture('field.dat'));
  await expect(verdict(page)).toHaveText('Nothing floods');
  await expect(page.locator('#needs')).toBeEmpty();
  await expect(page.locator('#loaded')).toHaveText('Model: ditch.inp, field.dat');
  await expect(page.locator('#tiles .tile').first()).toContainText('every node held');
  // This model has no map: its parts are in the menu, and everything else is as ever.
  await expect(note(page)).toContainText('have no place on the map');
  await page.selectOption('#find', { label: 'Ditch_1' });
  await expect(page.locator('#props-title')).toHaveText('Pipe Ditch_1');
  await expect(page.locator('#chart svg')).toBeVisible();
});

test('says what SWMM refuses, and still hands over its report', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  await page.setInputFiles('#files', fixture('lost.inp'));
  await expect(verdict(page)).toHaveText('SWMM stopped at an error');
  // The error comes with the line of the model that it is about.
  await expect(page.locator('#warnings li.is-error')).toHaveText(/ERROR 209: undefined object J9 .*P2\s+J1\s+J9/);
  await expect(page.locator('#desk')).not.toHaveClass(/has-run/);
  await expect(page.locator('#save-results')).toBeDisabled();
  await openReport(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save-report')]);
  expect(download.suggestedFilename()).toBe('lost.rpt');
  await expect(page.locator('#report')).toContainText('ERROR 209');
});

test('gives the report and the results to take away', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  await tab(page, 'report');
  const [report] = await Promise.all([page.waitForEvent('download'), page.click('#save-report')]);
  expect(report.suggestedFilename()).toBe('maple-court.rpt');
  expect(readFileSync(await report.path(), 'utf8')).toContain('EPA STORM WATER MANAGEMENT MODEL - VERSION 5.2');
  const [results] = await Promise.all([page.waitForEvent('download'), page.click('#save-results')]);
  expect(results.suggestedFilename()).toBe('maple-court.out');
  // A SWMM results file starts and ends with the same number.
  const bytes = readFileSync(await results.path());
  expect([bytes.readInt32LE(0), bytes.readInt32LE(bytes.length - 4)]).toEqual([516114522, 516114522]);
  await openReport(page);
  await expect(page.locator('#report')).toContainText('Node Flooding Summary');
});

test('refuses what is not a model, starts over and comes back', async ({ page }) => {
  await open(page);
  await page.setInputFiles('#files', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Call the city about the culvert.') });
  await expect(page.locator('#problem')).toContainText('notes.txt is not a SWMM model');
  // The run that was there stays.
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await page.click('#new');
  await expect(verdict(page)).toHaveText('An empty map');
  await expect(page.locator('#desk')).not.toHaveClass(/has-run/);
  await expect(page.locator('#save-report')).toBeDisabled();
  await expect(page.locator('#problem')).toBeEmpty();
  await expect(page.locator('#loaded')).toHaveText('Model: new-model.inp');
  await expect(page.locator('#map svg')).toBeVisible();
  // The tools that are seldom needed are folded away until asked for.
  await expect(page.locator('[data-tool=weir]')).toBeHidden();
  await page.click('#more-tools');
  await page.click('[data-tool=weir]');
  await expect(page.locator('[data-tool=weir]')).toHaveAttribute('aria-pressed', 'true');
  await tap(page, 0.5, 0.5);
  await expect(note(page)).toContainText('Weirs go from one node to another');
  await page.click('#more-tools');
  await expect(page.locator('[data-tool=select]')).toHaveAttribute('aria-pressed', 'true');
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
  // The page names the model that is running, and not the one before it.
  await expect(page.locator('#loaded')).toHaveText('Model: long.inp');
  await page.click('#stop');
  await expect(verdict(page)).toHaveText('Stopped');
  await expect(page.locator('#running')).toBeHidden();
  await page.click('#example');
  await expect(verdict(page)).toHaveText('3 nodes flood');
});

test('forgets a run that was under way when another model takes its place, an empty one too', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  await open(page);
  // Years of one-second steps: a run that is still going when the next model comes.
  const long = EXAMPLE.replace(/END_DATE\s+\S+/, 'END_DATE 12/31/2029').replace(/ROUTING_STEP\s+\S+/, 'ROUTING_STEP 1').replace(/REPORT_STEP\s+\S+/, 'REPORT_STEP 01:00:00');
  await page.setInputFiles('#files', { name: 'long.inp', mimeType: 'text/plain', buffer: Buffer.from(long) });
  await expect(page.locator('#running')).toBeVisible();
  await expect(verdict(page)).toHaveText('Running long.inp');
  // An empty map has nothing to run, and the page says so instead of going on about the run that is gone.
  await page.click('#new');
  await expect(verdict(page)).toHaveText('An empty map');
  await expect(page.locator('#running')).toBeHidden();
  await expect(page.locator('#loaded')).not.toContainText('long.inp');
  // And the same with a model that does run.
  await page.setInputFiles('#files', { name: 'long.inp', mimeType: 'text/plain', buffer: Buffer.from(long) });
  await expect(verdict(page)).toHaveText('Running long.inp');
  await page.click('#example');
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await expect(page.locator('#running')).toBeHidden();
});

test('keeps the results of a model that Undo or Redo brings back, and ends the run of the model in between', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  const { engines, running, hold } = await countEngines(page);
  await open(page);
  const flooding = page.locator('#tiles .tile').first();
  await expect(flooding).toContainText('29 m³');
  await expect.poll(running).toBe(0);
  await runsAgain(page);
  // The run of a larger pipe gets no order from here on: it is under way for as long as the test wants.
  await hold(0);
  await page.selectOption('#find', { label: 'P1' });
  await type(page, 'Diameter', '0,6');
  await expect.poll(running).toBe(1);
  await expect(verdict(page)).toHaveText('Running maple-court.inp');
  await expect(page.locator('#running')).toBeVisible();
  // One step back by the keyboard, from the Stop button. The page has the results of this model already: they stay,
  // the run that the page began of the other one ends, and the keyboard goes from the button that is gone to what the
  // page says.
  await page.locator('#stop').focus();
  await page.keyboard.press('Control+z');
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await expect(verdict(page)).toBeFocused();
  await expect(page.locator('#running')).toBeHidden();
  await expect.poll(running).toBe(0);
  await expect(page.locator('#more')).toContainText('10 of 11 pipes ran full. SWMM took');
  await expect(flooding).toContainText('29 m³');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);

  // And forward again, to a model that was run, while the run of the one from before has only begun.
  await hold(null);
  await page.click('#redo');
  await expect(flooding).not.toContainText('29 m³', { timeout: 30_000 });
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  const larger = (await verdict(page).textContent()) ?? '';
  expect(larger).toMatch(/flood/);
  await runsAgain(page);
  await hold(0);
  await page.click('#undo');
  await expect.poll(running).toBe(1);
  // The keyboard is somewhere else than on the Stop button this time, and it is left there.
  await page.locator('#find').focus();
  await page.click('#redo');
  await expect.poll(running).toBe(0);
  await expect(verdict(page)).toHaveText(larger);
  await expect(verdict(page)).not.toBeFocused();
  await expect(flooding).not.toContainText('29 m³');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(page.locator('#running')).toBeHidden();

  // A change is another matter. The page has no results of the new model, so its run of the model before gives way to
  // a run of the new one, as it always did.
  await page.selectOption('#find', { label: 'P1' });
  await type(page, 'Diameter', '0,7');
  await expect.poll(running).toBe(1);
  const before = await engines();
  await type(page, 'Diameter', '0,8');
  await expect.poll(async () => (await engines()).filter((engine) => !before.includes(engine))).toHaveLength(1);
  expect(await running()).toBe(1);

  // With the box unticked meanwhile the page would not begin that run again, so it is left to end.
  await page.locator('#auto').uncheck();
  await page.click('#undo');
  await page.click('#undo');
  expect(await running()).toBe(1);
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
});

test('lets a run that was asked for go on when Undo or Redo brings back another model, and runs that one after it', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  const { engines, running, hold, pass } = await countEngines(page);
  await open(page);
  const flooding = page.locator('#tiles .tile').first();
  await expect(flooding).toContainText('29 m³');
  await runsAgain(page);
  await page.selectOption('#find', { label: 'P1' });
  await type(page, 'Diameter', '0,6');
  await expect(flooding).not.toContainText('29 m³', { timeout: 30_000 });
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  const larger = (await verdict(page).textContent()) ?? '';
  expect(larger).toMatch(/flood/);
  await expect.poll(running).toBe(0);
  await runsAgain(page);
  // One step back, and the page begins a run of that model. It gets no order from here on, and neither does the run
  // that is asked for by hand in its place: that one is under way for as long as the test wants.
  await hold(0);
  await page.click('#undo');
  await expect.poll(running).toBe(1);
  const own = await engines();
  await page.click('#run');
  await expect(verdict(page)).toHaveText('Running maple-court.inp');
  await expect.poll(async () => (await engines()).filter((engine) => !own.includes(engine))).toHaveLength(1);
  // Forward again, to the model that the results on the page are of. Somebody asked for the run, so it goes on, and
  // its Stop button stays.
  await page.click('#redo');
  expect(await running()).toBe(1);
  await expect(page.locator('#running')).toBeVisible();
  // It ends, and its results take the place of those of the model on the page.
  await pass();
  await expect(flooding).toContainText('29 m³', { timeout: 30_000 });
  // So the page runs the model that is on it, by itself. Had that run taken over three seconds, the box would be
  // unticked now, and ticking it runs the model as well.
  await hold(null);
  await runsAgain(page);
  await pass();
  await expect(verdict(page)).toHaveText(larger, { timeout: 30_000 });
  await expect(flooding).not.toContainText('29 m³');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(page.locator('#running')).toBeHidden();
  await expect.poll(running).toBe(0);

  // With the box unticked the page starts no run itself. The one that was asked for goes on through a step forward
  // and a step back, and its results are those of the model that it began with.
  await page.locator('#auto').uncheck();
  await hold(0);
  await page.click('#undo');
  await expect(verdict(page)).toHaveText('The model changed');
  await page.click('#run');
  await expect(verdict(page)).toHaveText('Running maple-court.inp');
  await expect.poll(running).toBe(1);
  await page.click('#redo');
  await page.click('#undo');
  expect(await running()).toBe(1);
  await hold(null);
  await pass();
  await expect(verdict(page)).toHaveText('3 nodes flood', { timeout: 30_000 });
  await expect(flooding).toContainText('29 m³');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect.poll(running).toBe(0);
});

test('runs a model with its file when Undo brings it back with results from before the file', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  const { engines, running, hold, pass } = await countEngines(page);
  await open(page);
  await page.setInputFiles('#files', fixture('ditch.inp'));
  await expect(verdict(page)).toHaveText('SWMM stopped at an error', { timeout: 30_000 });
  await expect.poll(running).toBe(0);
  await runsAgain(page);
  // The file that the model reads comes. The run with it gets no order: it is under way for as long as the test wants.
  await hold(0);
  await page.setInputFiles('#files', fixture('field.dat'));
  await expect(verdict(page)).toHaveText('Running ditch.inp');
  const withFile = await engines();
  expect(withFile).toHaveLength(1);
  // A change, and the page's own run of the changed model takes the place of the run with the file.
  await page.selectOption('#find', { label: 'Ditch_1' });
  await type(page, 'Roughness (Manning’s n)', '0.03');
  await expect.poll(async () => (await engines()).filter((engine) => !withFile.includes(engine))).toHaveLength(1);
  // One step back. The results on the page are of this model, but from before its file: they do not say what it does
  // now, so the run under way is not ended for them.
  await page.click('#undo');
  expect(await running()).toBe(1);
  // That run ends, and its results are not of the model on the page.
  await pass();
  await expect(page.locator('#desk')).toHaveClass(/is-stale/, { timeout: 30_000 });
  // So the page runs the model that is on it, with the file this time. Had that run taken over three seconds, the box
  // would be unticked now, and ticking it runs the model as well.
  await hold(null);
  await runsAgain(page);
  await pass();
  await expect(verdict(page)).toHaveText(/flood/, { timeout: 30_000 });
  await expect(page.locator('#warnings li.is-error')).toHaveCount(0);
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect.poll(running).toBe(0);
  const withIt = (await verdict(page).textContent()) ?? '';
  // Every run from here on is with the file, so a step forward and a step back are as they are for any model.
  await runsAgain(page);
  await hold(0);
  await page.click('#redo');
  await expect.poll(running).toBe(1);
  await page.click('#undo');
  await expect.poll(running).toBe(0);
  await expect(verdict(page)).toHaveText(withIt);
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
});

test('leaves the keyboard in a field when a run ends, and takes whoever waited to the result', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  await open(page);
  // Two days of one-second steps: a run long enough to start typing in.
  const slow = EXAMPLE.replace(/END_DATE\s+\S+/, 'END_DATE 07/03/2026').replace(/ROUTING_STEP\s+\S+/, 'ROUTING_STEP 1');
  await page.setInputFiles('#files', { name: 'slow.inp', mimeType: 'text/plain', buffer: Buffer.from(slow) });
  await expect(page.locator('#running')).toBeVisible();
  await page.selectOption('#find', { label: 'MH1' });
  const depth = field(page, 'Depth to the rim');
  await depth.focus();
  await depth.selectText();
  await page.keyboard.type('3.');
  // SWMM was still running when the typing began.
  await expect(page.locator('#running')).toBeVisible();
  await expect(page.locator('#running')).toBeHidden({ timeout: 90_000 });
  await expect(verdict(page)).toHaveText(/ nodes flood$/);
  // The result is on the page, and the field still has the keyboard and the half of a number.
  await expect(depth).toBeFocused();
  await page.keyboard.type('5');
  await expect(depth).toHaveValue('3.5');
  await depth.press('Enter');
  await expect(page.locator('#loaded')).toContainText('kept in this browser');
  // Somebody who asks for a run and waits is taken to what came of it.
  await page.locator('#run').focus();
  await page.keyboard.press('Enter');
  await expect(verdict(page)).toBeFocused({ timeout: 90_000 });
  await expect(page.locator('#running')).toBeHidden();
});

test('shares the room under the map between seven tabs on a wide screen', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  const dock = page.locator('#dock');
  const split = page.locator('#split');
  const selected = page.getByRole('tab', { selected: true });
  const high = (id: string): Promise<number> => page.locator(id).evaluate((box) => Math.round(box.getBoundingClientRect().height));
  // A narrow screen has no drawer: the chart, the pipes from the side and the rest are on the page, one under the other.
  if (!(await page.locator('#tabs').isVisible())) {
    await expect(page.locator('#chart svg')).toBeVisible();
    await expect(page.locator('#profile svg')).toBeVisible();
    await expect(page.locator('#sheet-open')).toBeVisible();
    await expect(split).toBeHidden();
    await expect(page.getByRole('tabpanel')).toHaveCount(0);
    await page.setViewportSize({ width: 1280, height: 900 });
    // A window that was low when the page opened has the drawer shut, and the map has the height.
    await expect(dock).toHaveAttribute('data-size', 'shut');
    await expect(page.locator('#chart svg')).toBeHidden();
    await page.getByRole('tab', { name: 'Chart' }).click();
  }
  await expect(dock).toHaveAttribute('data-size', 'half');
  // The chart first, with the map over it.
  await expect(selected).toHaveText('Chart');
  await expect(page.getByRole('tabpanel', { name: 'Chart' })).toBeVisible();
  await expect(page.locator('#chart svg')).toBeVisible();
  await expect(page.locator('#map svg')).toBeVisible();
  await expect(page.locator('#profile-part')).toBeHidden();
  await expect(split).toHaveAttribute('aria-valuenow', '42');

  // One tab at a time, by pointer and with the arrow keys.
  await page.getByRole('tab', { name: 'Profile' }).click();
  await expect(selected).toHaveText('Profile');
  await expect(page.locator('#profile svg')).toBeVisible();
  await expect(page.locator('#chart-part')).toBeHidden();
  await page.keyboard.press('ArrowRight');
  await expect(selected).toHaveText('Table');
  await expect(selected).toBeFocused();
  // The table takes the whole height, and its tab is the button that opens it.
  await expect(dock).toHaveAttribute('data-size', 'full');
  await expect(page.locator('#sheet tbody tr')).toHaveCount(11);
  await expect(page.locator('#sheet-open')).toBeHidden();
  await expect(page.locator('#map svg')).toBeHidden();
  await expect(page.locator('#dock-more')).toBeDisabled();
  // A name in it asks for the map, and the map comes back.
  await page.locator('#sheet').getByRole('button', { name: 'P1, show it on the map', exact: true }).click();
  await expect(dock).toHaveAttribute('data-size', 'half');
  await expect(page.locator('#map svg')).toBeVisible();
  await expect(page.locator('#map .chosen')).toHaveCount(1);
  await expect(page.locator('#props-title')).toHaveText('Pipe P1');

  // Shut, and open again by its tab.
  await page.click('#dock-less');
  await expect(dock).toHaveAttribute('data-size', 'shut');
  await expect(page.locator('#sheet-body')).toBeHidden();
  await expect(page.locator('#dock-less')).toBeDisabled();
  await expect(split).toHaveAttribute('aria-valuenow', '0');
  await page.getByRole('tab', { name: 'Table' }).click();
  await expect(dock).toHaveAttribute('data-size', 'full');
  await expect(page.locator('#sheet-body')).toBeVisible();

  // The bar between the map and the drawer: the arrow keys, then the pointer.
  await page.getByRole('tab', { name: 'Chart' }).click();
  await expect(split).toHaveAttribute('aria-valuenow', '42');
  const first = await high('#dock');
  await split.focus();
  await page.keyboard.press('ArrowUp');
  await expect(split).toHaveAttribute('aria-valuenow', '47');
  await expect.poll(() => high('#dock')).toBeGreaterThan(first);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(split).toHaveAttribute('aria-valuenow', '37');
  await expect.poll(() => high('#dock')).toBeLessThan(first);
  const low = await high('#dock');
  const bar = (await split.boundingBox())!;
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
  await page.mouse.down();
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2 - 80, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => Math.abs((await high('#dock')) - low - 80)).toBeLessThan(8);
  const dragged = await high('#dock');
  // Each picture is as high as the room it has.
  await expect.poll(async () => Math.abs((await high('#chart svg')) - (await high('#chart')))).toBeLessThan(3);
  await expect.poll(async () => Math.abs((await high('#map svg')) - (await high('#map')))).toBeLessThan(3);

  // The tab and its height are there on the next visit.
  await page.getByRole('tab', { name: 'Versions' }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('swmm-web.dock') ?? '{}').pane)).toBe('versions');
  await page.reload();
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await expect(selected).toHaveText('Versions');
  await expect(page.locator('#keep')).toBeVisible();
  await expect.poll(async () => Math.abs((await high('#dock')) - dragged)).toBeLessThan(3);
  // The report is read in its tab, without another button.
  await selected.focus();
  await page.keyboard.press('End');
  await expect(selected).toHaveText('Report');
  await expect(page.locator('#report')).toBeVisible();
  await expect(page.locator('#report')).toContainText('EPA STORM WATER MANAGEMENT MODEL');
  await page.keyboard.press('Home');
  await expect(selected).toHaveText('Chart');

  // A model with nothing in it has nothing in its tabs, and they say what will come.
  await page.click('#new');
  await expect(verdict(page)).toHaveText('An empty map');
  await expect(page.locator('#pane-chart .pane-empty')).toBeVisible();
  await page.getByRole('tab', { name: 'Table' }).click();
  await expect(page.locator('#pane-table .pane-empty')).toBeVisible();
  await page.click('#example');
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await expect(page.locator('#pane-table .pane-empty')).toBeHidden();
  await expect(page.locator('#sheet tbody tr')).toHaveCount(11);

  // A narrow window has it all on the page again.
  await page.setViewportSize({ width: 700, height: 900 });
  await expect(page.locator('#tabs')).toBeHidden();
  await expect(page.getByRole('tabpanel')).toHaveCount(0);
  await expect(page.locator('#chart svg')).toBeVisible();
  await expect(page.locator('#profile svg')).toBeVisible();
  await expect(page.locator('#map svg')).toBeVisible();
});

test('opens the manual as a sheet over the desk, and has it at the foot of a narrow page', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  const sheet = page.locator('#about');
  const opener = page.locator('#about-open');
  const heading = page.getByRole('heading', { name: 'How it works', exact: true });
  /** Whether the rest of the page waits: nothing of it takes the keyboard or a click. */
  const waiting = (): Promise<boolean> => page.evaluate(() => [...document.body.children].filter((part) => part.id !== 'about').every((part) => (part as HTMLElement).inert));
  if (!(await page.locator('#tabs').isVisible())) {
    // A narrow page scrolls, and the manual is its foot: nothing to open, and nothing to close.
    await expect(opener).toBeHidden();
    await expect(heading).toBeVisible();
    await expect(page.locator('#about-close')).toBeHidden();
    await expect(sheet).not.toHaveAttribute('role', 'dialog');
    expect(await waiting()).toBe(false);
    return;
  }
  // On the desk nothing scrolls under the tool, so the manual waits behind its link.
  await expect(heading).toBeHidden();
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'How it works' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toBeFocused();
  await expect(heading).toBeVisible();
  expect(await waiting()).toBe(true);
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
  // The keyboard stays in the sheet, and Escape closes it and goes back to the link.
  await page.keyboard.press('Tab');
  await expect(page.locator('#about-close')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(heading).toBeHidden();
  await expect(opener).toBeFocused();
  await expect(sheet).not.toHaveAttribute('role', 'dialog');
  expect(await waiting()).toBe(false);
  // Its button closes it too, and so does a click beside it, which the page under it does not take.
  await opener.click();
  await page.click('#about-close');
  await expect(heading).toBeHidden();
  await opener.click();
  await expect(heading).toBeVisible();
  const floods = (await page.locator('#floods .pick').first().boundingBox())!;
  await page.mouse.click(floods.x + floods.width / 2, floods.y + floods.height / 2);
  await expect(heading).toBeHidden();
  await expect(page.locator('#props-title')).toHaveText('The model');
  // A link to a heading of the manual opens it there: on the page as it is, and on a page that opens with it.
  await page.goto('/#how-title');
  await expect(heading).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'How it works' })).toBeVisible();
  await page.reload();
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await expect(heading).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'How it works' })).toBeVisible();
  // A narrower window has it at the foot of the page again, with the rest in use.
  await page.setViewportSize({ width: 700, height: 900 });
  await expect(page.locator('#tabs')).toBeHidden();
  await expect(sheet).not.toHaveAttribute('role', 'dialog');
  await expect(page.locator('#about-close')).toBeHidden();
  await expect(heading).toBeVisible();
  expect(await waiting()).toBe(false);
});

test('keeps the two boxes of the map out of its way on a wide screen', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  const colours = page.locator('#colour-box');
  const behind = page.locator('#key-box');
  const isOpen = (box: Locator): Promise<boolean> => box.evaluate((one) => (one as HTMLDetailsElement).open);
  // What the marks are stands under the map, whatever is open.
  await expect(page.locator('#map-legend li:visible').first()).toHaveText('Flooded, larger for more water');
  if (!(await page.locator('#tabs').isVisible())) {
    // Under the map of a narrow screen the streets and the drawings are open, and the colours open without shutting them.
    expect(await isOpen(behind)).toBe(true);
    await expect(page.locator('#place-system')).toBeVisible();
    await colours.locator('summary').click();
    await expect(page.locator('#colour-link')).toBeVisible();
    expect(await isOpen(behind)).toBe(true);
    return;
  }
  // On the desk they are two buttons on the corner of the map, shut until they are asked for.
  expect(await isOpen(behind)).toBe(false);
  expect(await isOpen(colours)).toBe(false);
  await expect(page.locator('#place-system')).toBeHidden();
  // The outfall is the part farthest to the right. With a box open it is still in sight, beside the box.
  await spot(page, 'Creek');
  const beside = (box: string): Promise<boolean> => page.evaluate((open) => {
    const [ring, over] = ['#map > svg .chosen', open].map((part) => document.querySelector(part)!.getBoundingClientRect()) as [DOMRect, DOMRect];
    return over.width > 0 && ring.right < over.left;
  }, box);
  await behind.locator('summary').click();
  await expect(page.locator('#place-system')).toBeVisible();
  await expect.poll(() => beside('#key-box > section')).toBe(true);
  // One at a time: they hang from the same corner.
  await colours.locator('summary').click();
  await expect(page.locator('#colour-link')).toBeVisible();
  await expect(page.locator('#place-system')).toBeHidden();
  expect(await isOpen(behind)).toBe(false);
  await expect.poll(() => beside('#colour-box > .colour-in')).toBe(true);
  // Escape shuts the box that the keyboard is in, and leaves the keyboard on its button.
  await page.locator('#colour-link').focus();
  await page.keyboard.press('Escape');
  expect(await isOpen(colours)).toBe(false);
  await expect(colours.locator('summary')).toBeFocused();
  // The page under the desk does not scroll, with a box open or not.
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0);
  // A narrow window has the streets and the drawings open under the map.
  await page.setViewportSize({ width: 700, height: 900 });
  await expect(page.locator('#tabs')).toBeHidden();
  await expect(page.locator('#place-system')).toBeVisible();
});

test('zooms the map with the wheel where the page does not scroll', async ({ page }, testInfo) => {
  // A phone has no wheel.
  test.skip(testInfo.project.name === 'iphone');
  await open(page);
  const scale = page.locator('#map svg .scale-name');
  const over = async (): Promise<void> => {
    await page.locator('#map').scrollIntoViewIfNeeded();
    const map = (await page.locator('#map').boundingBox())!;
    await page.mouse.move(map.x + map.width / 2, map.y + map.height / 2);
  };
  // On the desk nothing scrolls under the map, so the wheel looks closer, as on any map.
  const whole = (await scale.textContent())!;
  await over();
  await page.mouse.wheel(0, -480);
  await expect(scale).not.toHaveText(whole);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.click('#zoom-fit');
  await expect(scale).toHaveText(whole);
  // A narrow window scrolls, and there the wheel is for the page: the map takes it with Ctrl.
  await page.setViewportSize({ width: 700, height: 900 });
  await expect(page.locator('#tabs')).toBeHidden();
  // The map is drawn again for the width it has now.
  await expect.poll(() => page.evaluate(() => Math.abs(document.querySelector('#map svg')!.getBoundingClientRect().width - document.getElementById('map')!.clientWidth))).toBeLessThan(3);
  const narrow = (await scale.textContent())!;
  await over();
  const before = await page.evaluate(() => scrollY);
  await page.mouse.wheel(0, 240);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before);
  await expect(scale).toHaveText(narrow);
  await over();
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -480);
  await page.keyboard.up('Control');
  await expect(scale).not.toHaveText(narrow);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`has no accessibility problems: ${colorScheme}`, async ({ page }) => {
    // A dozen states of the page, each one checked whole.
    test.slow();
    await page.emulateMedia({ colorScheme });
    await streets(page);
    await open(page);
    const problems = async (): Promise<unknown[]> => (await new AxeBuilder({ page }).analyze()).violations.map(({ id, nodes }) => [id, nodes.map((node) => node.target)]);
    expect(await problems()).toEqual([]);
    await page.locator('#fulls .pick').first().click();
    // Every tab of the drawer: the report, the pipes from the side, and the chart of one part.
    await openReport(page);
    await expect(page.locator('#report')).toContainText('Node Flooding Summary');
    expect(await problems(), 'the report').toEqual([]);
    await tab(page, 'profile');
    await expect(page.locator('#profile svg')).toBeVisible();
    expect(await problems(), 'the pipes from the side').toEqual([]);
    await tab(page, 'chart');
    await expect(page.locator('#chart svg')).toBeVisible();
    expect(await problems(), 'the chart of one part').toEqual([]);
    // The map in the colours of three numbers, with the box that explains them.
    await page.click('#colour-box summary');
    await page.getByLabel('Colour the links by').selectOption({ label: 'Peak velocity' });
    await page.getByLabel('Colour the nodes by').selectOption({ label: 'Deepest water' });
    await page.getByLabel('Colour the subcatchments by').selectOption({ label: 'Runoff' });
    await expect(page.locator('#colour-box .scale')).toHaveCount(3);
    expect(await problems(), 'the map in colours').toEqual([]);
    for (const of of ['link', 'node', 'area']) await page.selectOption(`#colour-${of}`, '');
    await page.click('#colour-box summary');
    // The form of every kind of part, and a field with something wrong in it.
    for (const name of ['MH1', 'Creek', 'Pond', 'P1', 'W1', 'O1', 'School', 'Gauge']) {
      await page.selectOption('#find', { label: name });
      await expect(page.locator('#props-title')).toContainText(name);
      expect(await problems(), name).toEqual([]);
    }
    await type(page, 'Time between readings', 'often');
    await expect(page.locator('#props .field-problem:not(:empty)')).toHaveCount(1);
    expect(await problems()).toEqual([]);
    // Two versions side by side: the sentence, the lists, the marks on the map and the dashes in the chart.
    await tab(page, 'versions');
    await page.click('#keep');
    expect(await problems()).toEqual([]);
    await page.selectOption('#find', { label: 'P1' });
    await expect(page.locator('#props-title')).toContainText('P1');
    await type(page, 'Diameter', '0.6');
    await expect(page.locator('#against')).toContainText('less water comes out in all');
    await expect(page.locator('#beside tbody tr')).not.toHaveCount(0);
    expect(await problems(), 'against a version').toEqual([]);
    await tab(page, 'chart');
    await expect(page.locator('#chart .line.is-before')).not.toHaveCount(0);
    expect(await problems(), 'the dashes in the chart').toEqual([]);
    // The map at one time of the run.
    await page.locator('#map-time').fill('19');
    await expect(page.locator('#map-now')).toContainText('Jul 1, 00:40:');
    expect(await problems()).toEqual([]);
    // The table of all parts: rows ticked, a column sorted, a cell with something wrong in it, and what a change said.
    await openTable(page);
    await page.locator('#sheet').getByLabel('Tick P3', { exact: true }).check();
    await page.locator('#sheet thead').getByRole('button', { name: 'Length' }).click();
    await page.locator('#sheet').getByLabel('Length of P2', { exact: true }).fill('none');
    await page.locator('#sheet').getByLabel('Length of P2', { exact: true }).press('Tab');
    await expect(page.locator('#sheet-problem')).toHaveText('P2, Length: none is not a number.');
    expect(await problems()).toEqual([]);
    await page.fill('#sheet-value', '90');
    await page.click('#sheet-set');
    await expect(page.locator('#sheet-note')).toContainText('Length is now 90 m for 1 pipe.');
    // What SWMM made of it is dimmed until it has run again.
    await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
    for (const kind of ['junction', 'subcatchment', 'storage']) {
      await page.selectOption('#sheet-kind', kind);
      expect(await problems(), kind).toEqual([]);
    }
    await closeTable(page);
    // Streets behind the model, with the name of whose map it is.
    await page.setInputFiles('#files', { name: 'toronto.inp', mimeType: 'text/plain', buffer: Buffer.from(moved(629707, 4833202)) });
    await expect(page.locator('#loaded')).toContainText('toronto.inp');
    await expect(verdict(page)).toHaveText('3 nodes flood');
    await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
    await layers(page);
    await page.selectOption('#place-system', 'utm');
    await expect(page.locator('#map-credit')).toBeVisible();
    await expect(page.locator('#map .streets img')).not.toHaveCount(0);
    expect(await problems()).toEqual([]);
    await page.selectOption('#place-system', 'degrees');
    await expect(page.locator('#place-note')).toContainText('nowhere on Earth');
    expect(await problems()).toEqual([]);
    await page.selectOption('#place-system', '');
    await layers(page, false);
    await page.setInputFiles('#files', fixture('lost.inp'));
    await expect(verdict(page)).toHaveText('SWMM stopped at an error');
    expect(await problems()).toEqual([]);
    // Drawing: a tool in hand, the seldom-used ones unfolded, an outline half drawn.
    await page.click('#new');
    await page.click('#more-tools');
    await page.click('[data-tool=subcatchment]');
    await tap(page, 0.3, 0.3);
    await tap(page, 0.6, 0.3);
    await expect(note(page)).toContainText('2 corners');
    expect(await problems()).toEqual([]);
  });
}

test('fits every screen', { tag: '@engines' }, async ({ page }) => {
  await streets(page);
  await open(page);
  // The example where a surveyor would have put it, so that streets can lie behind it.
  await page.setInputFiles('#files', { name: 'toronto.inp', mimeType: 'text/plain', buffer: Buffer.from(moved(629707, 4833202)) });
  await expect(page.locator('#loaded')).toContainText('toronto.inp');
  await expect(verdict(page)).toHaveText('3 nodes flood');
  // With the most on it: a version to compare with, a part picked and every tool unfolded.
  await tab(page, 'versions');
  await page.click('#keep');
  await page.selectOption('#find', { label: 'P1' });
  await expect(page.locator('#props-title')).toContainText('P1');
  await type(page, 'Diameter', '0.6');
  await expect(page.locator('#against')).toContainText('less water comes out in all');
  await page.locator('#floods .pick').first().click();
  await expect(page.locator('#beside tbody tr')).not.toHaveCount(0);
  await page.click('#more-tools');
  await page.locator('#map-time').fill('19');
  await expect(page.locator('#map-whole')).toBeVisible();
  await layers(page);
  await page.selectOption('#place-system', 'utm');
  await expect(page.locator('#place-half')).toBeVisible();
  await openTable(page);
  await page.locator('#sheet-all').check();
  await expect(page.locator('#sheet tbody tr')).toHaveCount(11);
  /** Every column of a table of the comparison shows, and no name is squeezed into a letter a line. */
  const fits = async (id: string, width: number): Promise<void> => {
    const fit = await page.evaluate((table) => {
      const rows = document.getElementById(table)!;
      const box = rows.parentElement!;
      return { over: box.scrollWidth - box.clientWidth, name: Math.min(...[...rows.querySelectorAll('tbody th')].map((head) => head.getBoundingClientRect().width)) };
    }, id);
    expect(fit.over, `${id} at ${width} px`).toBeLessThanOrEqual(0);
    expect(fit.name, `the names of ${id} at ${width} px`).toBeGreaterThan(30);
  };
  for (const width of [320, 390, 700, 768, 1024, 1140, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), { message: `${width} px` }).toBeLessThanOrEqual(0);
    // A wide screen shows one tab of the drawer at a time, and a narrow one has them all on the page.
    await expect(page.locator('#tabs')).toBeVisible({ visible: width >= 1100 });
    // The desk is as high as the window, and the page under it does not scroll: each of its parts does that for itself.
    if (width >= 1100) expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), `the height at ${width} px`).toBeLessThanOrEqual(0);
    await tab(page, 'chart');
    await expect(page.locator('#map svg')).toBeVisible();
    await expect(page.locator('#map-credit')).toBeVisible();
    await expect(page.locator('#chart svg')).toBeVisible();
    // The name of whose street map it is stays on the map.
    expect(await page.evaluate(() => { const [map, credit] = ['map', 'map-credit'].map((id) => document.getElementById(id)!.getBoundingClientRect()) as [DOMRect, DOMRect]; return credit.left >= map.left && credit.right <= map.right && credit.top >= map.top && credit.bottom <= map.bottom; }), `the credit at ${width} px`).toBe(true);
    expect(await page.evaluate(() => { const [scale, credit] = [document.querySelector('#map svg .scale-name')!, document.getElementById('map-credit')!].map((part) => part.getBoundingClientRect()) as [DOMRect, DOMRect]; return scale.right < credit.left || scale.left > credit.right || scale.bottom < credit.top || scale.top > credit.bottom; }), `the scale beside the credit at ${width} px`).toBe(true);
    await fits('beside', width);
    // The table of all parts scrolls in its own box, and what is around it stays on the screen.
    await openTable(page);
    await expect(page.locator('#sheet-set')).toBeVisible();
    expect(await page.evaluate(() => Math.max(...[...document.querySelectorAll('#sheet-part :is(.sheet-bar, .sheet-many, .sheet-scroll)')].map((box) => box.getBoundingClientRect().right)) - innerWidth), `the table of parts at ${width} px`).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => document.querySelector('#sheet tbody th')!.getBoundingClientRect().width), `the names of the table at ${width} px`).toBeLessThan(width / 2);
    await tab(page, 'versions');
    await expect(page.locator('#versions .version-name')).toBeVisible();
    expect(await page.evaluate(() => { const box = document.querySelector('#versions-part .scroll')!; return box.scrollWidth - box.clientWidth; }), `the versions at ${width} px`).toBeLessThanOrEqual(0);
    await fits('moved', width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `with every tab seen at ${width} px`).toBeLessThanOrEqual(0);
  }
});

const data = (name: string, text: string, mimeType = 'text/plain') => ({ name, mimeType, buffer: Buffer.from(text) });
/** A picture of four pixels by three. */
const PHOTO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAGUlEQVR42mOYtqoCjhimbamAI4Zp+yrgCACY4hUZOPNNBwAAAABJRU5ErkJggg==', 'base64');
/** A lot, a road edge and a survey point that lies on MH1 of the example. */
const LOTS = JSON.stringify({ type: 'FeatureCollection', features: [
  { type: 'Feature', properties: { lot: 12 }, geometry: { type: 'Polygon', coordinates: [[[60, 410], [106, 410], [106, 470], [60, 470], [60, 410]]] } },
  { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[40, 392], [420, 392]] } },
  { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [100, 400] } },
] });
/** A road edge, the circle of a turnaround and a street name, as a CAD program writes them. */
const ROADS = ['0', 'SECTION', '2', 'ENTITIES', '0', 'LINE', '8', 'ROAD', '10', '40', '20', '408', '11', '420', '21', '408',
  '0', 'CIRCLE', '8', 'ROAD', '10', '60', '20', '300', '40', '22', '0', 'TEXT', '8', 'NAMES', '10', '200', '20', '420', '40', '5', '1', 'Maple Court', '0', 'ENDSEC', '0', 'EOF'].join('\r\n');
/** Where a part of the drawings behind the map and a part of the map are on the screen, and how far apart their middles. */
const apart = (page: Page, behind: string, onMap: string) => page.evaluate(([first, second]) => {
  const middle = (part: Element): [number, number] => {
    const box = part.getBoundingClientRect();
    return [box.left + box.width / 2, box.top + box.height / 2];
  };
  const [a, b] = [middle(document.querySelector(first as string)!), middle(document.querySelector(second as string)!)];
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}, [behind, onMap]);

test('puts drawings and a picture behind the map', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  await layers(page);
  const rows = page.locator('#layers li');
  const drawn = page.locator('#map .under g');
  await expect(page.locator('#layers')).toBeHidden();
  await expect(page.locator('#map .under')).toHaveCount(0);
  await page.setInputFiles('#layer-files', [data('lots.geojson', LOTS, 'application/geo+json'), data('roads.dxf', ROADS)]);
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('lots.geojson');
  await expect(rows.nth(1)).toContainText('roads.dxf');
  // What a drawing has and the page does not draw is said, and not passed over.
  await expect(rows.nth(1)).toContainText('Left out: 1 text.');
  await expect(drawn).toHaveCount(2);
  // A drawing is not a model: the one on the page stays, and nothing is called a mistake.
  await expect(page.locator('#loaded')).toContainText('maple-court.inp');
  await expect(page.locator('#problem')).toBeEmpty();
  await expect(page.locator('#layer-problem')).toBeEmpty();
  await expect(verdict(page)).toHaveText('3 nodes flood');

  // The survey point has the coordinates of MH1, and lies on it: as the map opens, and closer.
  await page.locator('#floods .pick').first().click();
  await expect(page.locator('#map > svg .chosen')).toHaveCount(1);
  expect(await apart(page, '#map .under .layer-dots', '#map > svg .chosen')).toBeLessThan(1.5);
  const placed = await drawn.first().getAttribute('transform');
  await page.click('#zoom-in');
  await expect.poll(() => drawn.first().getAttribute('transform')).not.toBe(placed);
  expect(await apart(page, '#map .under .layer-dots', '#map > svg .chosen')).toBeLessThan(1.5);

  // Out of sight and back, with the keyboard still on the box that was ticked.
  const tick = rows.nth(0).getByRole('checkbox');
  await tick.focus();
  await page.keyboard.press('Space');
  await expect(drawn.nth(0)).toBeHidden();
  await expect(drawn.nth(1)).toBeVisible();
  await expect(tick).toBeFocused();
  await page.keyboard.press('Space');
  await expect(drawn.nth(0)).toBeVisible();

  // A picture with its world file. It comes from the visitor's own computer, which the security policy lets through.
  await page.setInputFiles('#layer-files', [{ name: 'air.png', mimeType: 'image/png', buffer: PHOTO }, data('air.pgw', '100\n0\n0\n-100\n100\n450\n')]);
  const pictures = page.locator('#map .under image');
  await expect(pictures).toHaveCount(1);
  await expect(pictures).toHaveAttribute('href', /^blob:/);
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(2)).toHaveText(/^air\.png\s*Remove$/);
  await expect(page.locator('#layer-problem')).toBeEmpty();
  // Pixels of 100 m, with the middle of the first at 100, 450: that is the ground from 50 to 450 and from 200 to 500.
  expect(await page.evaluate(() => document.querySelector('#map .under image')!.getBoundingClientRect().width)).toBeGreaterThan(100);

  // A picture alone lies over what the map shows, and says so. Its world file, when it comes, puts it in its place.
  await page.setInputFiles('#layer-files', [{ name: 'photo.png', mimeType: 'image/png', buffer: PHOTO }]);
  await expect(rows.nth(3)).toContainText('Laid over what the map showed.');
  await page.setInputFiles('#layer-files', [data('photo.pgw', '100\n0\n0\n-100\n100\n450\n')]);
  await expect(rows.nth(3)).toHaveText(/^photo\.png\s*Remove$/);
  await expect(pictures).toHaveCount(2);

  // A file that cannot be read is named, with what is wrong with it. The others stay.
  await page.setInputFiles('#layer-files', [data('broken.geojson', '{ "type": '), data('lost.pgw', '1\n0\n0\n-1\n0\n0\n'), data('roads.dbf', 'x')]);
  await expect(page.locator('#layer-problem')).toHaveText('broken.geojson is not JSON that can be read. lost.pgw says where a picture is. Add the picture with it. roads.dbf goes with a .shp file, which has the shapes. Add them together.');
  await expect(rows).toHaveCount(4);

  // Removed one by one. With the last, nothing is left behind the map.
  await rows.nth(1).getByRole('button', { name: 'Remove roads.dxf' }).click();
  await expect(rows).toHaveCount(3);
  await expect(drawn).toHaveCount(1);
  for (const name of ['lots.geojson', 'air.png', 'photo.png']) await page.getByRole('button', { name: `Remove ${name}` }).click();
  await expect(page.locator('#layers')).toBeHidden();
  await expect(page.locator('#map .under')).toHaveCount(0);
  await expect(verdict(page)).toHaveText('3 nodes flood');
  expect((await new AxeBuilder({ page }).include('.map-key').analyze()).violations.map(({ id }) => id)).toEqual([]);
});

test('carries a drawing in longitude and latitude to where the model is', { tag: '@engines' }, async ({ page }) => {
  const asked = await streets(page);
  await page.goto('/');
  await page.setInputFiles('#files', data('toronto.inp', moved(629707, 4833202)));
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await layers(page);
  // A block at the foot of the tower, as a web map gives it. The model is in metres, and says nothing of where.
  const block = [[-79.388, 43.642], [-79.3862, 43.642], [-79.3862, 43.6432], [-79.388, 43.6432], [-79.388, 43.642]];
  await page.setInputFiles('#layer-files', [data('block.geojson', JSON.stringify({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [block] } }))]);
  const row = page.locator('#layers li');
  await expect(row).toContainText('In longitude and latitude.');
  await expect(page.locator('#map .under g')).toBeHidden();
  expect(asked).toEqual([]);

  await page.selectOption('#place-system', 'utm');
  await expect(page.locator('#place-zone')).toHaveValue('17');
  await expect(row).toHaveText(/^block\.geojson\s*Remove$/);
  await expect(page.locator('#map .under g')).toBeVisible();
  // The block lies in the model now: about 145 m wide, inside the 620 m of the example.
  await expect.poll(() => page.evaluate(() => {
    const [map, block] = ['#map', '#map .under .layer-lines'].map((part) => document.querySelector(part)!.getBoundingClientRect()) as [DOMRect, DOMRect];
    return block.width > 30 && block.left > map.left && block.right < map.right && block.top > map.top && block.bottom < map.bottom;
  })).toBe(true);
  // And it waits again when the page is told that nobody knows where the model is.
  await page.selectOption('#place-system', '');
  await expect(row).toContainText('In longitude and latitude.');
});

test('fits an empty map to a drawing, and saves the map for a GIS', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  await layers(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save-map')]);
  expect(download.suggestedFilename()).toBe('maple-court.geojson');
  const saved = JSON.parse(readFileSync((await download.path())!, 'utf8')) as { features: { geometry: { type: string; coordinates: unknown }; properties: Record<string, string | number> }[] };
  const named = (name: string) => saved.features.find(({ properties }) => properties['name'] === name)!;
  expect(named('MH1').geometry).toEqual({ type: 'Point', coordinates: [100, 400] });
  expect(named('MH1').properties['kind']).toBe('junction');
  expect(named('P4').geometry.type).toBe('LineString');
  // The numbers are those of the map: the label of P4 there says 845.
  expect(Math.round(named('P4').properties['Peak flow (L/s)'] as number)).toBe(845);
  expect(named('P4').properties['Diameter or height (m)']).toBeGreaterThan(0);
  expect(saved.features.filter(({ properties }) => properties['kind'] === 'subcatchment').every(({ geometry }) => geometry.type === 'Polygon')).toBe(true);
  expect(saved.features.filter(({ properties }) => properties['kind'] === 'subcatchment').length).toBeGreaterThan(0);
  await expect(page.locator('#save-map-note')).toHaveText(new RegExp(`^Saved ${saved.features.length} parts, with the results of the run\\. The file has the coordinates of the model as they are`));

  // An empty map with a drawing behind it shows the drawing, to draw the network over.
  await page.click('#new');
  await page.setInputFiles('#layer-files', [data('lots.geojson', LOTS, 'application/geo+json')]);
  await expect(page.locator('#layers li')).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => {
    const [map, lines] = ['#map', '#map .under .layer-lines'].map((part) => document.querySelector(part)!.getBoundingClientRect()) as [DOMRect, DOMRect];
    return lines.width > map.width * 0.5 && lines.left >= map.left && lines.right <= map.right && lines.top >= map.top && lines.bottom <= map.bottom;
  })).toBe(true);
  // Nothing to save on an empty map, and the page says so in place of an empty file.
  await page.click('#save-map');
  await expect(page.locator('#save-map-note')).toHaveText('Nothing was saved: the map is empty.');
});

/** Where a part is on the map, counted from the corner of the map: the middle of the ring around it when it is picked. */
async function spot(page: Page, name: string): Promise<{ x: number; y: number }> {
  await page.locator('#find').selectOption({ label: name });
  await expect(page.locator('#props-title')).toContainText(name);
  return page.evaluate(() => {
    const [map, ring] = ['#map', '#map > svg .chosen'].map((part) => document.querySelector(part)!.getBoundingClientRect()) as [DOMRect, DOMRect];
    return { x: ring.left + ring.width / 2 - map.left, y: ring.top + ring.height / 2 - map.top };
  });
}
/** That place on the screen, with the map in sight. */
async function onScreen(page: Page, { x, y }: { x: number; y: number }): Promise<[number, number]> {
  const map = page.locator('#map');
  await map.scrollIntoViewIfNeeded();
  const box = (await map.boundingBox())!;
  return [box.x + x, box.y + y];
}

test('takes several parts together: on the map, into the table, and away', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  const title = page.locator('#props-title');
  const counts = page.locator('#group-counts');
  const rings = page.locator('#map > svg .chosen.is-many');
  const names = page.locator('#sheet tbody th');
  const several = page.locator('.draw-tool[data-tool="several"]');
  const [first, second] = [await spot(page, 'MH1'), await spot(page, 'MH2')];
  await page.locator('#find').selectOption('');
  await expect(title).toHaveText('The model');

  // With the tool, one part after the other. The first is simply picked; from the second on they are a handful.
  await several.click();
  await expect(several).toHaveAttribute('aria-pressed', 'true');
  await expect(note(page)).toContainText('the parts to take together');
  await page.mouse.click(...(await onScreen(page, first)));
  await expect(title).toHaveText('Junction MH1');
  await page.mouse.click(...(await onScreen(page, second)));
  await expect(title).toHaveText('2 parts together');
  await expect(counts).toHaveText('2 junctions.');
  await expect(rings).toHaveCount(1);
  await expect(page.locator('#map > svg')).toHaveAttribute('aria-label', /2 junctions are taken together\.$/);
  // Empty ground lets nothing go, and a part that is tapped again leaves the handful.
  await tap(page, 0.03, 0.6);
  await expect(title).toHaveText('2 parts together');
  await page.mouse.click(...(await onScreen(page, first)));
  await expect(title).toHaveText('Junction MH2');

  // A box takes the nodes in it and the pipe that has both its ends in it: MH1, MH2 and P1 between them.
  const [fromX, fromY] = await onScreen(page, { x: first.x - 12, y: first.y - 12 });
  const [toX, toY] = await onScreen(page, { x: second.x + 12, y: second.y + 12 });
  await page.mouse.move(fromX, fromY);
  await page.mouse.down();
  await page.mouse.move((fromX + toX) / 2, toY, { steps: 3 });
  await expect(page.locator('#map .band')).toBeVisible();
  await page.mouse.move(toX, toY, { steps: 3 });
  await page.mouse.up();
  await expect(page.locator('#map .band')).toHaveCount(0);
  await expect(title).toHaveText('3 parts together');
  await expect(counts).toHaveText('2 junctions and 1 pipe.');
  await expect(rings).toHaveCount(2);
  expect((await new AxeBuilder({ page }).include('#props').analyze()).violations.map(({ id }) => id)).toEqual([]);

  // Into the table: the rows of the handful, ticked, and no others.
  await page.locator('#props [data-table="conduit"]').click();
  await expect(page.locator('#sheet-kind')).toHaveValue('conduit');
  await expect(names).toHaveText(['P1']);
  await expect(page.locator('#sheet-only')).toBeChecked();
  await expect(page.locator('#sheet-ticked')).toHaveText('1 of 11 pipes ticked.');
  await expect(page.locator('#sheet').getByLabel('Tick P1', { exact: true })).toBeChecked();
  // All the rows again, with the tick still on the one.
  await page.locator('#sheet-only').uncheck();
  await expect(names).toHaveCount(11);
  await expect(page.locator('#sheet-ticked')).toHaveText('1 of 11 pipes ticked.');

  // And the other way: rows that are ticked in the table become the handful on the map.
  await expect(page.locator('#sheet-on-map')).toBeEnabled();
  await page.locator('#sheet').getByLabel('Tick P2', { exact: true }).check();
  await page.locator('#sheet').getByLabel('Tick P5', { exact: true }).check();
  await page.locator('#sheet-on-map').click();
  await expect(title).toHaveText('3 parts together');
  await expect(counts).toHaveText('3 pipes.');
  await expect(rings).toHaveCount(1);

  // Deleted in one step, and back in one step. SWMM is not asked what it makes of the hole: this is about the model.
  await page.locator('#auto').uncheck();
  await page.locator('#delete-group').click();
  await expect(note(page)).toHaveText('3 pipes are gone. Undo brings them back.');
  await expect(title).toHaveText('The model');
  await expect(page.locator('#props .counts')).toContainText('8 pipes');
  await expect(names).toHaveCount(8);
  await page.click('#undo');
  await expect(page.locator('#props .counts')).toContainText('11 pipes');
  await expect(names).toHaveCount(11);

  // Without the tool: Shift and a click add a part to the one that is picked, and Escape lets go of them all.
  // The map moved to the three pipes, so the manholes are somewhere else on the screen now.
  await page.locator('.draw-tool[data-tool="select"]').click();
  const [here, there] = [await spot(page, 'MH1'), await spot(page, 'MH2')];
  expect(Math.hypot(here.x - first.x, here.y - first.y)).toBeGreaterThan(5);
  await page.locator('#find').selectOption('');
  await page.mouse.click(...(await onScreen(page, here)));
  await expect(title).toHaveText('Junction MH1');
  await page.keyboard.down('Shift');
  await page.mouse.click(...(await onScreen(page, there)));
  await page.keyboard.up('Shift');
  await expect(title).toHaveText('2 parts together');
  await page.locator('#map').press('Escape');
  await expect(title).toHaveText('The model');
  await expect(rings).toHaveCount(0);
});

test('draws several parts in one chart: a line and a colour for each, and its number beside its name', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  const title = page.locator('#chart-title');
  const lines = page.locator('#chart svg path.line');
  const strips = page.locator('#chart svg .axis-title');
  const ofLinks = page.locator('#shared-link-lines li');
  const ofNodes = page.locator('#shared-node-lines li');
  const [first, second] = [await spot(page, 'MH1'), await spot(page, 'MH2')];
  await page.locator('#find').selectOption('');
  await expect(page.locator('#shared')).toBeHidden();

  // A box around MH1 and MH2 takes them and the pipe between them. Their chart has a strip for each kind.
  await page.locator('.draw-tool[data-tool="several"]').click();
  const [fromX, fromY] = await onScreen(page, { x: first.x - 12, y: first.y - 12 });
  const [toX, toY] = await onScreen(page, { x: second.x + 12, y: second.y + 12 });
  await page.mouse.move(fromX, fromY);
  await page.mouse.down();
  await page.mouse.move(toX, toY, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('#group-counts')).toHaveText('2 junctions and 1 pipe.');
  await page.locator('#group-chart').click();
  await expect(page.locator('#pick')).toBeFocused();
  await expect(page.locator('#pick')).toHaveValue('group');
  await expect(title).toHaveText('3 parts together');
  await expect(strips).toHaveText(['Flow (L/s)', 'Depth of water (m)']);
  await expect(lines).toHaveCount(3);
  // Each name has SWMM's number of the whole run beside it, and the colour of its line before it.
  await expect(ofLinks).toHaveText(['Peak flow:', /^P1 147 L\/s$/]);
  await expect(ofNodes).toHaveText(['Deepest water:', /^MH1 2\.4 m$/, /^MH2 2\.5 m$/]);
  await expect(ofNodes.nth(1)).toHaveClass('is-s1');
  await expect(ofNodes.nth(2)).toHaveClass('is-s2');
  await expect(page.locator('#chart svg path.line.is-s1')).toHaveCount(2);
  await expect(page.locator('#chart svg path.line.is-s2')).toHaveCount(1);
  await expect(page.locator('#shared-area-box')).toBeHidden();
  await expect(page.locator('#shared-note')).toBeHidden();
  await expect(page.locator('#facts')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect((await new AxeBuilder({ page }).include('#chart-part').analyze()).violations.map(({ id }) => id)).toEqual([]);

  // Something else of the nodes: the strip and the numbers follow, and the menu is still where the keyboard is.
  await page.locator('#shared-node').focus();
  await page.locator('#shared-node').selectOption('head');
  await expect(page.locator('#shared-node')).toBeFocused();
  await expect(strips).toHaveText(['Flow (L/s)', 'Water level (m)']);
  await expect(ofNodes.first()).toHaveText('Highest water level:');
  await expect(ofNodes.nth(1)).toHaveText(/^MH1 [\d.]+ m$/);

  // A time of the run: the numbers beside the names are those of that time, and the words over them say what they are.
  const peak = await ofLinks.nth(1).textContent();
  await page.locator('#chart svg').focus();
  await page.keyboard.press('Home');
  await expect(page.locator('#reading')).toHaveText('Jul 1, 00:02: the numbers beside the names are of this time.');
  await expect(ofLinks).toHaveText(['Flow:', /^P1 [\d.]+ L\/s$/]);
  await expect(ofLinks.nth(1)).not.toHaveText(peak!);
  await expect(ofNodes.first()).toHaveText('Water level:');
  await page.keyboard.press('Escape');
  await expect(ofLinks).toHaveText(['Peak flow:', peak!]);
  await expect(page.locator('#reading')).toContainText('the chart to read a value');

  // A name makes its line stand out, for eyes that cannot go by the colour. Once more puts it back.
  const name = page.locator('#shared-node-lines .line-pick', { hasText: 'MH2' });
  await name.click();
  await expect(name).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#chart svg path.line.is-up')).toHaveCount(1);
  await expect(page.locator('#chart svg path.line.is-up')).toHaveClass(/is-s2/);
  await expect(page.locator('#chart svg path.line.is-down')).toHaveCount(2);
  // It still does after the chart is drawn again.
  await page.locator('#shared-node').selectOption('depth');
  await expect(strips).toHaveText(['Flow (L/s)', 'Depth of water (m)']);
  await expect(page.locator('#chart svg path.line.is-up')).toHaveClass(/is-s2/);
  await page.locator('#shared-node-lines .line-pick', { hasText: 'MH2' }).click();
  await expect(page.locator('#chart svg path.line.is-up, #chart svg path.line.is-down')).toHaveCount(0);

  // A colour stays with its part: MH2 keeps the second when MH1 leaves, and MH1 has the first again when it is back.
  await page.mouse.click(...(await onScreen(page, first)));
  await expect(title).toHaveText('2 parts together');
  await expect(ofNodes).toHaveText(['Deepest water:', /^MH2 /]);
  await expect(ofNodes.nth(1)).toHaveClass('is-s2');
  await page.mouse.click(...(await onScreen(page, first)));
  await expect(ofNodes).toHaveText(['Deepest water:', /^MH2 /, /^MH1 /]);
  await expect(ofNodes.nth(1)).toHaveClass('is-s2');
  await expect(ofNodes.nth(2)).toHaveClass('is-s1');

  // More parts than can be told apart: eight have a line, and the page names the others.
  await page.locator('#props [data-table="conduit"]').click();
  await page.locator('#sheet-only').uncheck();
  await page.locator('#sheet-all').check();
  await expect(page.locator('#sheet-ticked')).toHaveText('11 of 11 pipes ticked.');
  await page.locator('#sheet-on-map').click();
  await expect(page.locator('#group-counts')).toHaveText('11 pipes.');
  await page.locator('#group-chart').click();
  await expect(title).toHaveText('11 parts together');
  await expect(strips).toHaveText(['Flow (L/s)']);
  await expect(lines).toHaveCount(8);
  await expect(page.locator('#shared-note')).toHaveText('P9, P10 and P11 have no line: eight links are as many as one chart keeps apart.');
  await expect(page.locator('#shared-node-box')).toBeHidden();
  // How full a pipe is has its line at 100%.
  await page.locator('#shared-link').selectOption('filled');
  await expect(strips).toHaveText(['How full (%)']);
  await expect(page.locator('#chart svg .level-name')).toHaveText('full');
  await expect(ofLinks.first()).toHaveText('Fullest in the run:');

  // One part alone has its own chart again.
  await page.locator('#find').selectOption({ label: 'MH1' });
  await expect(title).toHaveText('Node MH1');
  await expect(page.locator('#shared')).toBeHidden();
  await expect(page.locator('#pick option[value="group"]')).toHaveCount(0);
  await expect(page.locator('#facts')).toBeVisible();
});

test('puts measured values beside the computed ones, and says how the run fits them', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  const file = (name: string, text: string): { name: string; mimeType: string; buffer: Buffer } => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
  const rows = page.locator('#measured-files li');
  const dots = page.locator('#chart svg path.measured');
  const strips = page.locator('#chart svg .axis-title');
  const fit = page.locator('#fit tbody tr');
  await expect(page.locator('#measured-part')).toBeHidden();
  await expect(page.locator('#fit-part')).toBeHidden();

  // A calibration file as EPA SWMM reads them: flows of two pipes and of one that this model does not have, at times
  // counted from the start of the run.
  const flows = [';Flows for selected conduits', ';Conduit Days Time Flow', 'P1', '   0  0:10  20', '   0  0:20  90', '   0  0:30  140', '   0  0:40  60', '   0  1:00  10', 'Nowhere', '   0  0:10  1', 'P3', '   0  0:30  400'].join('\r\n');
  await page.setInputFiles('#measured-file', file('flows.dat', flows));
  await expect(rows).toHaveCount(1);
  await expect(rows.locator('.layer-name')).toHaveText('flows.dat');
  await expect(rows.locator('select')).toHaveValue('link-flow');
  await expect(rows.locator('.layer-note')).toHaveText('7 values for P1, P3. Not a link of this model: Nowhere. Its times count from the start of the run.');
  await expect(page.locator('#measured-problem')).toBeHidden();
  // The chart shows the whole model, and that has no measurements.
  await expect(dots).toHaveCount(0);
  await expect(page.locator('#fit-part')).toBeHidden();

  // A name in the row shows its part: dots on the line of the flow, and under the chart how the two agree.
  await rows.getByRole('button', { name: 'P1', exact: true }).click();
  await expect(page.locator('#chart-title')).toHaveText('Pipe P1');
  await expect(strips).toHaveText(['Flow (L/s)', 'How full (%)']);
  await expect(dots).toHaveCount(2);
  await expect(page.locator('#chart-legend li')).toHaveText(['Flow', 'How full', 'Measured flow: flows.dat']);
  await expect(page.locator('#fit-title')).toHaveText('P1: the run against the measurements');
  await expect(fit.locator('th')).toHaveText(['Peak flow', 'Time of the peak', 'Volume']);
  await expect(fit.nth(0).locator('td')).toHaveText(['140 L/s', /^\d+ L\/s$/, /^(\d+(\.\d)?% (more|less)|the same)$/]);
  await expect(fit.nth(1).locator('td')).toHaveText(['Jul 1, 00:30', /^Jul 1, 00:\d\d$/, /^(\d+ min (later|sooner)|the same)$/]);
  // Trapezoids under the five measurements: 55, 115 and 100 L/s over ten minutes each, and 35 L/s over twenty. That is 204 m³.
  await expect(fit.nth(2).locator('td')).toHaveText(['204 m³', /^[\d,.]+ m³$/, /^(\d+(\.\d)?% (more|less)|the same)$/]);
  await expect(page.locator('#fit-note')).toHaveText(/^5 values compared\. Nash–Sutcliffe −?[\d.]+, where 1 is a perfect fit and 0 is no better than the mean of the measurements\. The root mean square error is [\d.]+ L\/s\.$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect((await new AxeBuilder({ page }).include('#chart-part').analyze()).violations.map(({ id }) => id)).toEqual([]);

  // Under the pointer: the run at that report time, and the measurement of it where there is one. The mouse is put
  // aside first: where the page moved under it, a browser can say that it moved over the chart.
  await page.mouse.move(0, 0);
  await page.locator('#chart svg').focus();
  await page.keyboard.press('Home');
  await expect(page.locator('#reading')).toContainText('Jul 1, 00:02');
  await expect(page.locator('#reading')).not.toContainText('measured');
  for (let step = 0; step < 4; step += 1) await page.keyboard.press('ArrowRight');
  await expect(page.locator('#reading')).toContainText('Jul 1, 00:10');
  await expect(page.locator('#reading')).toContainText('measured flow 20 L/s');
  await page.keyboard.press('Escape');

  // The file is of something else after all: the velocity. The chart gets a strip for it, and a speed adds up to no volume.
  await rows.locator('select').focus();
  await rows.locator('select').selectOption('link-velocity');
  await expect(rows.locator('select')).toBeFocused();
  await expect(strips).toHaveText(['Flow (L/s)', 'How full (%)', 'Velocity (m/s)']);
  await expect(page.locator('#chart-part')).toHaveClass(/is-tall/);
  await expect(fit.locator('th')).toHaveText(['Peak velocity', 'Time of the peak']);
  await expect(page.locator('#chart-legend li').last()).toHaveText('Measured velocity: flows.dat');
  await rows.locator('select').selectOption('link-flow');
  await expect(strips).toHaveText(['Flow (L/s)', 'How full (%)']);
  await expect(page.locator('#chart-part')).not.toHaveClass(/is-tall/);

  // A plain table that names no part goes to the part in the chart, and is of what that kind of part has first.
  await page.locator('#find').selectOption({ label: 'MH1' });
  await expect(page.locator('#chart-title')).toHaveText('Node MH1');
  await expect(dots).toHaveCount(0);
  await page.setInputFiles('#measured-file', file('mh1.csv', 'Date,Time,Depth (m)\n2026-07-01,00:10,0.5\n07/01/2026,00:20,1.2\n2026-07-01T00:30:00,2.0\n'));
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1).locator('select')).toHaveValue('node-depth');
  await expect(rows.nth(1).locator('.layer-note')).toHaveText('3 values for MH1.');
  await expect(dots).toHaveCount(2);
  await expect(page.locator('#fit-title')).toHaveText('MH1: the run against the measurements');
  await expect(fit.locator('th')).toHaveText(['Peak depth', 'Time of the peak']);
  await expect(fit.nth(0).locator('td').first()).toHaveText('2 m');

  // A logger's worth of values, one a minute for five hours, is too many for dots: a thin line of the same colour.
  const logged = Array.from({ length: 300 }, (_, i) => `2026-07-01 ${String(Math.floor((i + 5) / 60)).padStart(2, '0')}:${String((i + 5) % 60).padStart(2, '0')} ${(1 + Math.sin(i / 20)).toFixed(3)}`).join('\n');
  await page.setInputFiles('#measured-file', file('mh1.csv', logged));
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1).locator('.layer-note')).toHaveText('300 values for MH1.');
  await expect(page.locator('#chart svg path.measured.is-many')).toHaveCount(1);
  await expect(dots).toHaveCount(1);
  await expect(page.locator('#fit-note')).toContainText('300 values compared.');

  // Measurements of another year lie outside the run, and the page says where both are.
  await page.setInputFiles('#measured-file', file('mh1.csv', '2019-07-01,00:10,0.5\n'));
  await expect(rows).toHaveCount(2);
  await expect(dots).toHaveCount(0);
  await expect(page.locator('#fit-scroll')).toBeHidden();
  await expect(page.locator('#fit-note')).toHaveText('mh1.csv: none of its 1 value for MH1 lies in the run, which goes from 2026-07-01 00:02 to 2026-07-01 06:00. It is of 2019-07-01 00:10.');

  // A file that is no measurements is told so with its line, and a table without a name needs a part in the chart.
  await page.setInputFiles('#measured-file', file('notes.txt', 'one two\nthree four\nfive six\nseven eight\n'));
  await expect(page.locator('#measured-problem')).toHaveText('notes.txt: Line 4 is not a time and a value: “seven eight”.');
  await expect(rows).toHaveCount(2);
  await page.locator('#find').selectOption('');
  await expect(page.locator('#chart-title')).toHaveText('The whole model through the run');
  await page.setInputFiles('#measured-file', file('bare.csv', '0:10 5\n'));
  await expect(page.locator('#measured-problem')).toHaveText('bare.csv: It names no part. Show the part in the chart first and add the file then: its values go to that part.');

  // Removed, one after the other: the keyboard goes to where a file is added.
  await rows.first().getByRole('button', { name: 'Remove flows.dat' }).click();
  await expect(rows).toHaveCount(1);
  await expect(page.locator('#measured-file')).toBeFocused();
  await rows.first().getByRole('button', { name: 'Remove mh1.csv' }).click();
  await expect(rows).toHaveCount(0);
  await expect(page.locator('#measured-files')).toBeHidden();
});

test('lets only its scripts run the engine, and has a page for lost visitors', async ({ page, request }) => {
  const home = await request.get('/');
  expect(home.headers()['content-security-policy']).toContain("script-src 'self';");
  // Pictures from this site, from the visitor's own computer (blob:), and street tiles from OpenStreetMap: from nowhere else.
  expect(home.headers()['content-security-policy']).toContain("img-src 'self' blob: https://tile.openstreetmap.org;");
  expect(home.headers()['content-security-policy']).not.toContain('wasm-unsafe-eval');
  const script = /src="(\/assets\/[^"]+\.js)"/.exec(await home.text())?.[1];
  expect((await request.get(script!)).headers()['content-security-policy']).toContain("script-src 'self' 'wasm-unsafe-eval'");
  expect((await request.get('/nothing')).status()).toBe(404);
  await page.goto('/404.html');
  await expect(page.locator('h1')).toHaveText('404');
  await page.click('a.button');
  await expect(verdict(page)).toHaveText('3 nodes flood');
});

test('builds a control rule by its fields, and SWMM runs by it', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  await open(page);
  await tab(page, 'data');
  await page.selectOption('#data-show', 'rules');
  const rules = page.locator('#rules .rule');
  const status = page.locator('#rules-note');
  const text = page.locator('#rules-text');
  const said = (part: string) => rules.locator(`.clause[data-part="${part}"]`);
  const of = (part: string, field: string, nth = 0) => said(part).nth(nth).locator(`[data-field="${field}"]`);
  /** Types into a field of a rule and leaves it with Enter. */
  const typed = async (part: string, field: string, value: string, nth = 0): Promise<void> => {
    await of(part, field, nth).fill(value);
    await of(part, field, nth).press('Enter');
  };
  await expect(status).toContainText('The model has no rules');
  const peak = page.locator('#tiles .tile').nth(2);
  await expect(peak).toContainText('373 L/s');

  // A new rule is one that SWMM takes as it stands: from the start of the run, the gate of the pond is open.
  await page.click('#rule-add');
  await expect(rules).toHaveCount(1);
  await expect(status).toHaveText('1 rule. SWMM takes it as it stands.');
  await expect(rules.locator('[data-field="name"]')).toBeFocused();
  await expect(rules.locator('[data-field="name"]')).toHaveValue('R1');
  await expect(text).toHaveValue('RULE R1\nIF SIMULATION TIME > 0\nTHEN ORIFICE O1 SETTING = 1');
  await expect(note(page)).toContainText('The rule R1 is added');
  // A rule needs a condition and something to do, so neither can be taken out.
  await expect(rules.locator('.clause-out')).toHaveCount(0);

  // Another kind of thing takes the rest of the condition along: a node, the pond first, and its depth in metres.
  await of('if', 'subject').selectOption('NODE');
  await expect(of('if', 'id')).toHaveValue('Pond');
  await expect(of('if', 'ask')).toHaveValue('DEPTH');
  await expect(of('if', 'ask').locator('option')).toHaveText(['depth', 'head', 'volume', 'lateral inflow', 'full depth']);
  await of('if', 'relation').selectOption('<');
  await typed('if', 'value', '5');
  await expect(said('if').first().locator('.unit')).toHaveText('m');
  // The pond is never 5 m deep, so the gate stays shut and the water leaves over the weir: SWMM runs by the rule.
  await typed('then', 'value', '0');
  await expect(text).toHaveValue('RULE R1\nIF NODE Pond DEPTH < 5\nTHEN ORIFICE O1 SETTING = 0');
  await expect(peak).not.toContainText('373 L/s');
  await expect(verdict(page)).toContainText('flood');

  // What SWMM would stop at is said under the clause, and the file keeps what it had.
  await typed('then', 'value', '7');
  await expect(said('then').first().locator('.field-problem')).toHaveText('The setting of an orifice goes from 0, shut, to 1, fully open. “7” is outside that.');
  await expect(of('then', 'value')).toHaveAttribute('aria-invalid', 'true');
  await expect(text).toHaveValue(/SETTING = 0$/);
  await typed('then', 'value', '0.5');
  await expect(said('then').first().locator('.field-problem')).toHaveText('');
  await typed('if', 'value', 'deep');
  await expect(said('if').first().locator('.field-problem')).toHaveText('“deep” is not a number.');
  await typed('if', 'value', '1.5');

  // One more condition, with "or" before it, and what the rule does otherwise: the opposite, to start from.
  await rules.getByRole('button', { name: 'Add a condition' }).click();
  await expect(said('if')).toHaveCount(2);
  await expect(of('if', 'subject', 1)).toBeFocused();
  await of('if', 'join', 1).selectOption('OR');
  await of('if', 'ask', 1).selectOption('CLOCKTIME');
  // A value that the new thing can be compared with stays: 0 is midnight.
  await expect(of('if', 'value', 1)).toHaveValue('0');
  await typed('if', 'value', 'noon', 1);
  await expect(said('if').nth(1).locator('.field-problem')).toContainText('“noon” is not a time.');
  await typed('if', 'value', '12:00', 1);
  await rules.getByRole('button', { name: 'Add what it does otherwise' }).click();
  await expect(of('else', 'value')).toHaveValue('1');
  await rules.locator('[data-field="priority"]').fill('2');
  await rules.locator('[data-field="priority"]').press('Enter');
  await rules.locator('[data-field="name"]').fill('Gate');
  await rules.locator('[data-field="name"]').press('Enter');
  await expect(text).toHaveValue('RULE Gate\nIF NODE Pond DEPTH < 1.5\nOR SIMULATION CLOCKTIME > 12:00\nTHEN ORIFICE O1 SETTING = 0.5\nELSE ORIFICE O1 SETTING = 1\nPRIORITY 2');
  await expect(status).toHaveText('1 rule. SWMM takes it as it stands.');
  await rules.locator('[data-field="priority"]').fill('first');
  await rules.locator('[data-field="priority"]').press('Enter');
  await expect(rules.locator('.rule-problem')).toHaveText('“first” is not a number. A rule with a higher number wins.');
  await rules.locator('[data-field="priority"]').fill('2');
  await rules.locator('[data-field="priority"]').press('Enter');
  await expect(rules.locator('.rule-problem')).toHaveText('');
  // A condition goes with its button, and the keyboard goes to the one that adds another.
  await said('if').nth(1).locator('.clause-out').click();
  await expect(said('if')).toHaveCount(1);
  await expect(rules.getByRole('button', { name: 'Add a condition' })).toBeFocused();
  expect((await new AxeBuilder({ page }).include('#rules-part').analyze()).violations.map(({ id }) => id)).toEqual([]);

  // The text of the rules takes what the form has no fields for, and says where SWMM would stop.
  await page.locator('#rules-text-part summary').click();
  await text.fill('VARIABLE Deep = NODE Pond DEPTH\n; the gate\nRULE Gate\nIF Deep < 1.5\nAND NODE Nowhere DEPTH > 1\nTHEN ORIFICE O1 SETTING = 0.5\n');
  await page.click('#rules-take');
  await expect(status).toHaveText('1 rule. SWMM would stop at 1 place, marked below, and not run.');
  await expect(page.locator('.rules-aside code')).toHaveText('VARIABLE Deep = NODE Pond DEPTH');
  await expect(of('if', 'text', 0)).toHaveValue('Deep < 1.5');
  await expect(said('if').nth(1).locator('.field-problem')).toHaveText('The model has no node “Nowhere”.');
  // The rest of the condition has its fields, and nothing goes into the file until the name is one that the model has.
  await expect(of('if', 'id', 1).locator('option:checked')).toHaveText('Nowhere (not in the model)');
  await typed('if', 'value', '2', 1);
  await expect(said('if').nth(1).locator('.field-problem')).toHaveText('The model has no node “Nowhere”.');
  await typed('if', 'value', '1', 1);
  await of('if', 'id', 1).selectOption('MH1');
  await expect(status).toHaveText('1 rule. SWMM takes it as it stands.');
  await expect(of('if', 'id', 1)).toHaveValue('MH1');
  await expect(text).toHaveValue('VARIABLE Deep = NODE Pond DEPTH\n; the gate\nRULE Gate\nIF Deep < 1.5\nAND NODE MH1 DEPTH > 1\nTHEN ORIFICE O1 SETTING = 0.5');
  await page.locator('#rules-text-part').evaluate((part) => { (part as HTMLDetailsElement).open = false; });
  // Undo and Redo go through the rules as through any other change.
  await page.click('#undo');
  await expect(said('if').nth(1).locator('.field-problem')).toHaveText('The model has no node “Nowhere”.');
  await page.click('#redo');
  await expect(status).toHaveText('1 rule. SWMM takes it as it stands.');

  // The rule goes with its button, and Undo brings it back.
  await rules.getByRole('button', { name: 'Remove the rule Gate' }).click();
  await expect(rules).toHaveCount(0);
  await expect(note(page)).toContainText('The rule Gate is out. Undo brings it back.');
  await expect(page.locator('#rule-add')).toBeFocused();
  await page.click('#undo');
  await expect(rules).toHaveCount(1);

  // A rule moves a link, and an empty map has none.
  await page.click('#new');
  await expect(verdict(page)).toHaveText('An empty map');
  await tab(page, 'data');
  await page.click('#rule-add');
  await expect(page.locator('#rules-problem')).toHaveText('A rule acts on a link: a pump, an orifice, a weir, an outlet or a conduit. The model has none yet.');
});

test('says which control rules still name a part that is removed, and lets them name another', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  await open(page);
  // A gate that is held by the depth in MH10 and by the rain of a gauge that no subcatchment has, and let go by a named value.
  const ruled = EXAMPLE.replace(/^Gauge .*$/m, '$&\nSecond  INTENSITY  0:10  1.0  TIMESERIES  Other').replace('[TIMESERIES]', '[TIMESERIES]\nOther  0:00  5\nOther  1:00  0')
    .replace('\n[CURVES]\n', '\n[CONTROLS]\nVARIABLE Level = NODE MH11 DEPTH\n; the gate\nRULE Hold\nIF NODE MH10 DEPTH > 1\nAND GAGE Second INTENSITY > 2\nTHEN ORIFICE O1 SETTING = 0.5\n\nRULE Free\nIF Level < 1\nTHEN ORIFICE O1 SETTING = 1\n\n[CURVES]\n');
  await page.setInputFiles('#files', { name: 'ruled.inp', mimeType: 'text/plain', buffer: Buffer.from(ruled) });
  await expect(page.locator('#loaded')).toContainText('ruled.inp');
  await expect(verdict(page)).toHaveText('3 nodes flood');
  const lines = (kind: string): Locator => page.locator(`#audit .audit-kind[data-kind="${kind}"] li > span`);
  const status = page.locator('#rules-note');
  const rain = page.locator('#rules .rule').first().locator('.clause[data-part="if"]').nth(1);
  const showRules = async (): Promise<void> => {
    await tab(page, 'data');
    await page.selectOption('#data-show', 'rules');
  };

  // SWMM runs it, and has no rain at that gauge for the rule.
  await tab(page, 'audit');
  await expect(lines('stops')).toHaveCount(0);
  await expect(lines('wrong')).toHaveText(['Control rule Hold: No subcatchment takes its rain from Second, and for a rule SWMM takes the rain of such a gauge for 0, all through the run.']);
  await showRules();
  await expect(status).toHaveText('2 rules. SWMM runs, and does not take 1 place, marked below, as it stands.');
  await expect(rain.locator('.field-problem')).toContainText('No subcatchment takes its rain from Second');

  // Without the gauge SWMM stops: the note says so at once, with the rule, and so do the audit and the rule itself.
  await page.selectOption('#find', { label: 'Second' });
  await page.click('#delete');
  await expect(note(page)).toHaveText('Rain gauge Second is gone. The control rule Hold still names Second, so SWMM would stop: change it in the Data tab. Undo brings it back.');
  await expect(verdict(page)).toHaveText('SWMM stopped at an error');
  await tab(page, 'audit');
  await expect(lines('stops')).toHaveText(['Control rule Hold: The model has no rain gauge “Second”.']);
  await showRules();
  await expect(status).toHaveText('2 rules. SWMM would stop at 1 place, marked below, and not run.');
  await expect(rain.locator('.field-problem')).toHaveText('The model has no rain gauge “Second”.');
  const name = rain.locator('[data-field="id"]');
  await expect(name.locator('option')).toHaveText(['Gauge', 'Second (not in the model)']);
  expect((await new AxeBuilder({ page }).include('#rules-part').analyze()).violations.map(({ id }) => id)).toEqual([]);
  await name.selectOption('Gauge');
  await expect(status).toHaveText('2 rules. SWMM takes them as they stand.');
  await expect(verdict(page)).toHaveText('3 nodes flood');

  // Two nodes at once, with their links: the rules and the named value that are left behind.
  await openTable(page);
  await page.selectOption('#sheet-kind', 'junction');
  for (const id of ['MH10', 'MH11']) await page.locator('#sheet').getByLabel(`Tick ${id}`, { exact: true }).check();
  await page.click('#sheet-on-map');
  await page.click('#delete-group');
  await expect(note(page)).toHaveText('2 junctions are gone, and 5 links that ended at their nodes. The control rules Hold and Free and the named value Level still name MH11, MH10 and O1, so SWMM would stop: change them in the Data tab. Undo brings them back.');
  await tab(page, 'audit');
  await expect(lines('stops')).toContainText([
    'Named value Level: The model has no node “MH11”.', 'Control rule Hold: The model has no node “MH10”.', 'Control rule Hold: The model has no link “O1”.', 'Control rule Free: The model has no link “O1”.',
  ]);
  await page.click('#undo');
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await expect(lines('stops')).toHaveCount(0);
});

test('takes what was asked of a part that is gone once the rule names another one', async ({ page, quiet: _quiet }) => {
  await open(page);
  const ruled = EXAMPLE.replace('\n[CURVES]\n', '\n[CONTROLS]\nVARIABLE Lvl = NODE MH1 DEPTH\nRULE Hold\nIF LINK Gone STATUS = OPEN\nAND NODE Pond DEPTH > Lvl\nTHEN ORIFICE O1 SETTING = 0.5\n\n[CURVES]\n');
  await page.setInputFiles('#files', { name: 'gone.inp', mimeType: 'text/plain', buffer: Buffer.from(ruled) });
  await expect(verdict(page)).toHaveText('SWMM stopped at an error');
  await tab(page, 'data');
  await page.selectOption('#data-show', 'rules');
  const clause = page.locator('#rules .clause').first();
  const [name, ask, wrong] = [clause.locator('[data-field="id"]'), clause.locator('[data-field="ask"]'), clause.locator('.field-problem')];
  const text = page.locator('#rules-text');
  await expect(name.locator('option:checked')).toHaveText('Gone (not in the model)');

  // The flow of a link that is not there goes nowhere. With a name that is there it is asked for, with a number beside it and not OPEN.
  await ask.selectOption('FLOW');
  await expect(wrong).toHaveText('The model has no link “Gone”.');
  await name.selectOption('P1');
  await expect(text).toHaveValue(/^IF LINK P1 FLOW = 0$/m);
  await expect(page.locator('#rules-note')).toHaveText('1 rule. SWMM takes it as it stands.');
  await expect(verdict(page)).toHaveText('3 nodes flood');

  // A refusal is gone when the field has again what the rule has.
  await ask.selectOption('VELOCITY');
  await expect(text).toHaveValue(/^IF LINK P1 VELOCITY = 0$/m);
  await name.selectOption('O1');
  await expect(wrong).toHaveText('SWMM has no VELOCITY for an orifice, so a condition on it never holds.');
  await name.selectOption('P1');
  await expect(wrong).toHaveText('');
  await expect(text).toHaveValue(/^IF LINK P1 VELOCITY = 0$/m);

  // Something else asked of the pond is compared with the same named value.
  await page.locator('#rules .clause').nth(1).locator('[data-field="ask"]').selectOption('HEAD');
  await expect(text).toHaveValue(/^AND NODE Pond HEAD > Lvl$/m);
});

test('takes the value of a condition along to another kind of thing, and goes back where that one is refused', async ({ page, quiet: _quiet }) => {
  await open(page);
  const load = async (name: string, rules: string, model = EXAMPLE): Promise<void> => {
    await page.setInputFiles('#files', { name, mimeType: 'text/plain', buffer: Buffer.from(model.replace('\n[CURVES]\n', `\n[CONTROLS]\n${rules}\n\n[CURVES]\n`)) });
    await expect(page.locator('#loaded')).toContainText(name);
    await tab(page, 'data');
    await page.selectOption('#data-show', 'rules');
  };
  const clause = page.locator('#rules .clause').first();
  const [subject, wrong] = [clause.locator('[data-field="subject"]'), clause.locator('.field-problem')];
  const text = page.locator('#rules-text');

  // Ten millimetres of rain in an hour are not ten of anything in a pond, so the number goes along and its unit does not.
  await load('rain.inp', 'RULE Hold\nIF GAGE Gauge INTENSITY > 10 mm/h\nTHEN ORIFICE O1 SETTING = 0.5');
  await expect(page.locator('#rules-note')).toHaveText('1 rule. SWMM takes it as it stands.');
  await subject.selectOption('NODE');
  await expect(text).toHaveValue(/^IF NODE Pond DEPTH > 10$/m);
  await expect(page.locator('#rules-note')).toHaveText('1 rule. SWMM takes it as it stands.');

  // Half a metre in millimetres is as wrong in a pipe as in a pond, so the unit stays there with what the page says of it.
  await load('depth.inp', 'RULE Hold\nIF NODE Pond DEPTH > 500 mm\nTHEN ORIFICE O1 SETTING = 0.5');
  const misread = 'SWMM takes “500 mm” for 500 m: it leaves out what stands behind a number, and reads that in the units of the model.';
  await expect(wrong).toHaveText(misread);
  await subject.selectOption('LINK');
  await expect(text).toHaveValue(/^IF LINK P1 DEPTH > 500 mm$/m);
  await expect(wrong).toHaveText(misread);

  // SWMM has no rain for a rule in a sewer without a subcatchment, so there is no gauge to pick, and the keyboard goes past it.
  await load('sewer.inp', 'RULE Hold\nIF WEIR W1 FLOW > 1\nTHEN ORIFICE O1 SETTING = 0.5', EXAMPLE.replace(/^\[(SUBCATCHMENTS|SUBAREAS|INFILTRATION|POLYGONS)\][^[]*/gm, ''));
  await expect(subject.locator('option')).toHaveText(['Node', 'Link', 'Orifice', 'Weir', 'The run']);

  // LINK begins with the name of a value here, so SWMM would take the word for that value: the condition stays with the node.
  await load('short.inp', 'VARIABLE L = NODE Pond DEPTH\nRULE Hold\nIF NODE Pond DEPTH > 1\nTHEN ORIFICE O1 SETTING = 0.5');
  await subject.selectOption('LINK');
  await expect(wrong).toHaveText('SWMM takes “LINK” for the named value L, because the word begins with that name. Give L another name. The clause is left as it was.');
  await expect(subject).toHaveValue('NODE');
  await expect(subject).not.toHaveAttribute('aria-invalid', 'true');
  await expect(text).toHaveValue(/^IF NODE Pond DEPTH > 1$/m);
  await subject.selectOption('WEIR');
  await expect(wrong).toHaveText('');
  await expect(text).toHaveValue(/^IF WEIR W1 SETTING > 1$/m);
});

test('changes the rule whose card it is, where two have one name', async ({ page, quiet: _quiet }) => {
  await open(page);
  const rule = (name: string, hours: number): string => `RULE ${name}\nIF SIMULATION TIME > ${hours}\nTHEN ORIFICE O1 SETTING = 0.${hours}`;
  await page.setInputFiles('#files', { name: 'twins.inp', mimeType: 'text/plain', buffer: Buffer.from(EXAMPLE.replace('\n[CURVES]\n', `\n[CONTROLS]\n${rule('A', 1)}\n\n${rule('A', 2)}\n\n${rule('A', 3)}\n\n[CURVES]\n`)) });
  await expect(page.locator('#loaded')).toContainText('twins.inp');
  await tab(page, 'data');
  await page.selectOption('#data-show', 'rules');
  const [cards, text] = [page.locator('#rules .rule'), page.locator('#rules-text')];
  await expect(cards.nth(1).locator('.rule-problem')).toHaveText('Another rule is called A already.');
  await cards.nth(2).getByRole('button', { name: 'Remove the rule A' }).click();
  await expect(text).toHaveValue(`${rule('A', 1)}\n\n${rule('A', 2)}`);
  await cards.nth(1).locator('[data-field="priority"]').fill('5');
  await cards.nth(1).locator('[data-field="priority"]').press('Enter');
  await expect(text).toHaveValue(`${rule('A', 1)}\n\n${rule('A', 2)}\nPRIORITY 5`);
  await cards.nth(1).locator('[data-field="name"]').fill('B');
  await cards.nth(1).locator('[data-field="name"]').press('Enter');
  await expect(text).toHaveValue(`${rule('A', 1)}\n\n${rule('B', 2)}\nPRIORITY 5`);
  await expect(page.locator('#rules-note')).toHaveText('2 rules. SWMM takes them as they stand.');
});

test('says on a phone what is wrong with a rule, with names of any length', async ({ page, quiet: _quiet }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await open(page);
  const long = 'Manhole_at_the_corner_of_'.repeat(4);
  await page.setInputFiles('#files', {
    name: 'long.inp', mimeType: 'text/plain',
    buffer: Buffer.from(EXAMPLE.replace('\n[CURVES]\n', `\n[CONTROLS]\nVARIABLE Deep = NODE ${long} DEPTH\n${long}\nRULE Hold\nIF NODE ${long} DEPTH > 1\nAND ${long} > 2\nTHEN ORIFICE O1 SETTING = 0.5\nPRIORITY ${long}\n\n[CURVES]\n`)),
  });
  await expect(page.locator('#loaded')).toContainText('long.inp');
  const wider = (): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  await tab(page, 'data');
  await page.selectOption('#data-show', 'rules');
  await expect(page.locator('#rules .is-wrong')).toHaveCount(4);
  await expect(page.locator('#rules .rule-problem')).toHaveText(`The priority “${long}” is not a number.`);
  expect(await wider()).toBeLessThanOrEqual(0);
  // Nothing sticks out of the box of the rule either.
  expect(await page.locator('#rules .rule').evaluate((card) => Math.max(...[...card.querySelectorAll('*')].map((one) => one.getBoundingClientRect().right)) - card.getBoundingClientRect().right)).toBeLessThanOrEqual(0);
  await tab(page, 'audit');
  await expect(page.locator('#audit .audit-kind[data-kind="stops"] li')).toHaveCount(5);
  expect(await wider()).toBeLessThanOrEqual(0);
});

test('edits the time series, the curves and the patterns of a model in one place', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  await open(page);
  await tab(page, 'data');
  const menu = page.locator('#data-show');
  const pick = page.locator('#table-pick');
  const name = page.locator('#tables [data-field="name"]');
  const kind = page.locator('#tables [data-field="type"]');
  const numbers = page.locator('#table-numbers');
  const wrong = page.locator('#tables .table-problem');
  const caption = page.locator('.table-figure figcaption');
  const peak = page.locator('#tiles .tile').nth(2);

  // The storm first: the one series of the example, what it is of and what uses it.
  await expect(menu).toHaveValue('series');
  await expect(menu.locator('option')).toHaveText(['Time series (1)', 'Curves (1)', 'Patterns (0)', 'Transects (0)', 'Control rules (0)', 'LID controls (0)', 'Pollutants (0)', 'Land uses (0)', 'Aquifers (0)', 'Snow packs (0)', 'Unit hydrographs (0)']);
  await expect(pick).toHaveValue('Storm');
  await expect(page.locator('.table-uses')).toHaveText('It is the rain of Gauge.');
  await expect(caption).toHaveText('Rain in mm/h by time');
  await expect(page.locator('.tc-dot')).toHaveCount(9);
  await expect(page.locator('#rules-part')).toBeHidden();
  await expect(peak).toContainText('373 L/s');
  // Half the storm, as a spreadsheet gives it when it is pasted, and SWMM runs with it.
  await numbers.fill('0:00\t5\n0:10\t10\n0:20\t26\n0:30\t54\n0:40\t32\n0:50\t17\n1:00\t9\n1:10\t5\n1:20\t0');
  await name.focus();
  await expect(page.locator('.table-chart')).toHaveAttribute('aria-label', 'Rain in mm/h by time: 9 points, from 0 to 54.');
  await expect(peak).not.toContainText('373 L/s');
  // A time that goes back is what SWMM stops at: it is said, and the file keeps what it had.
  await numbers.fill('0:00 5\n0:20 10\n0:10 26');
  await name.focus();
  await expect(wrong).toContainText('Reading 3 is not later than reading 2.');
  await expect(numbers).toHaveAttribute('aria-invalid', 'true');
  await page.click('#undo');
  await expect(peak).toContainText('373 L/s');
  await expect(numbers).toHaveValue(/0:30 {2}108/);
  await expect(wrong).toHaveText('');

  // Another name goes to the rain gauge that uses it, so the model runs as before.
  await name.fill('Design_storm');
  await name.press('Enter');
  await expect(pick).toHaveValue('Design_storm');
  await expect(note(page)).toContainText('Storm is now Design_storm, and what uses it has the new name.');
  await expect(verdict(page)).toHaveText('3 nodes flood');
  // A table that is used stays, and the page says what uses it.
  await page.getByRole('button', { name: 'Remove the time series Design_storm' }).click();
  await expect(wrong).toHaveText('Design_storm is the rain of Gauge. Give that another time series first.');

  // The curves: the pond's, with what its two numbers are.
  await menu.selectOption('curve');
  await expect(pick).toHaveValue('Pond_area');
  await expect(kind).toHaveValue('STORAGE');
  await expect(page.locator('#table-hint')).toContainText('the depth in m, then the area in m²');
  await expect(page.locator('.table-uses')).toHaveText('It is the area of Pond.');
  // A new one is a curve that SWMM takes as it stands, and the keyboard is in its name.
  await page.click('#table-add');
  await expect(name).toBeFocused();
  await expect(name).toHaveValue('Curve2');
  await expect(menu.locator('option').nth(1)).toHaveText('Curves (2)');
  await expect(pick.locator('option')).toHaveText(['Pond_area', 'Curve2']);
  await kind.selectOption('PUMP2');
  await expect(caption).toHaveText('Flow in L/s by depth in m');
  // Decimal commas are read as a spreadsheet in Europe writes them.
  await numbers.fill('0 0\n0,5 20\n1 20\n1,5 45');
  await name.focus();
  await expect(numbers).toHaveValue('0  0\n0.5  20\n1  20\n1.5  45');
  await expect(page.locator('.tc-dot')).toHaveCount(4);
  await numbers.fill('0 0\n2 20\n1 20');
  await name.focus();
  await expect(wrong).toHaveText('Line 3 begins with 1, after 2. The first numbers of a curve go up.');
  expect((await new AxeBuilder({ page }).include('#data-part').analyze()).violations.map(({ id }) => id)).toEqual([]);
  // One that nothing uses goes with its button, and the one beside it is shown.
  await page.getByRole('button', { name: 'Remove the curve Curve2' }).click();
  await expect(pick).toHaveValue('Pond_area');
  await expect(note(page)).toContainText('The curve Curve2 is out. Undo brings it back.');
  await expect(menu.locator('option').nth(1)).toHaveText('Curves (1)');

  // The example has no pattern. A new one is a day of ones, and another kind has the multipliers of that kind.
  await menu.selectOption('pattern');
  await expect(page.locator('#tables-note')).toHaveText('The model has no patterns yet.');
  await expect(pick).toHaveCount(0);
  await page.click('#table-add');
  await expect(name).toHaveValue('Pattern1');
  await expect(page.locator('.tc-bar')).toHaveCount(24);
  await kind.selectOption('DAILY');
  await expect(page.locator('.tc-bar')).toHaveCount(7);
  await expect(page.locator('#table-hint')).toHaveText('Seven multipliers, one a line, Sunday first.');
  await numbers.fill('0.8\n1\n1\n1');
  await name.focus();
  await expect(wrong).toHaveText('This kind of pattern has 7 multipliers, one for each day of the week, Sunday first. Here are 4.');
  await numbers.fill('0.7 1 1 1 1 1 0.8');
  await name.focus();
  await expect(page.locator('.table-chart')).toHaveAttribute('aria-label', 'Multiplier by day of the week: 7 multipliers, from 0.7 to 1.');
  await expect(verdict(page)).toHaveText('3 nodes flood');

  // What the tab shows is there on the next visit, with the model.
  await page.reload();
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await tab(page, 'data');
  await expect(menu).toHaveValue('pattern');
  await expect(name).toHaveValue('Pattern1');
  // The rules are one more thing that the menu shows.
  await menu.selectOption('rules');
  await expect(page.locator('#rules-part')).toBeVisible();
  await expect(page.locator('#tables-part')).toBeHidden();
  await expect(page.locator('#rule-add')).toBeVisible();
  await expect(page.locator('#table-add')).toBeHidden();
});

test('brings water in at a node: a flow that follows a time series, and a steady flow with a pattern', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  await open(page);
  const out = page.locator('#tiles .tile').nth(2);
  const series = field(page, 'Inflow that changes');
  const name = page.locator('#tables [data-field="name"]');
  const uses = page.locator('.table-uses');
  await expect(out).toContainText('3,380 m³ left in all');
  await page.selectOption('#find', { label: 'MH1' });
  await expect(page.locator('#props-title')).toHaveText('Junction MH1');
  // The example has the series of its rain gauge and no other, and SWMM keeps rain apart: there is nothing to pick yet.
  await expect(series).toHaveValue('');
  await expect(series.locator('option')).toHaveText(['None']);
  await expect(page.locator('#props')).toContainText('The series of a rain gauge or of the evaporation cannot.');

  // A series of flow is made in the Data tab: twenty litres a second, all through the run.
  await tab(page, 'data');
  await page.click('#table-add');
  await name.fill('Sewage');
  await name.press('Enter');
  await page.locator('#table-numbers').fill('0:00 20\n6:00 20');
  await name.focus();
  await expect(uses).toContainText('Nothing in the model uses it yet');
  // The node takes it by its name, and more water leaves at the outfall.
  await expect(series.locator('option')).toHaveText(['None', 'Sewage']);
  await series.selectOption('Sewage');
  await expect(out).not.toContainText('3,380 m³ left in all');
  await expect(uses).toHaveText('It is the inflow at MH1.');
  await expect(page.locator('.table-figure figcaption')).toHaveText('Inflow in L/s by time');
  const once = await out.textContent();
  await expect(field(page, 'Multiplied by')).toHaveValue('1.0');
  await type(page, 'Multiplied by', '2');
  await expect(out).not.toHaveText(once ?? '');
  // A series that is used stays, and the page says what uses it.
  await page.getByRole('button', { name: 'Remove the time series Sewage' }).click();
  await expect(page.locator('#tables .table-problem')).toHaveText('Sewage is the inflow at MH1. Give that another time series first.');
  // The rain gauge is not offered the series of an inflow, and the inflow not the storm.
  await expect(series.locator('option')).toHaveText(['None', 'Sewage']);

  // A steady inflow can follow a pattern, once the model has one.
  await type(page, 'Steady inflow', '5');
  await expect(field(page, 'Its pattern by the hour')).toHaveCount(0);
  await page.selectOption('#data-show', 'pattern');
  await page.click('#table-add');
  await expect(name).toHaveValue('Pattern1');
  await expect(field(page, 'Its pattern by the hour').locator('option')).toHaveText(['None', 'Pattern1']);
  await field(page, 'Its pattern by the hour').selectOption('Pattern1');
  await expect(uses).toHaveText('It is the dry-weather flow at MH1.');
  await expect(field(page, 'Its pattern by the hour')).toHaveValue('Pattern1');
  // SWMM runs with all of it.
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(verdict(page)).toContainText('flood');
  // None again takes the line of the inflow out of the file, and the series is free to go.
  await series.selectOption('');
  await expect(field(page, 'Multiplied by')).toHaveCount(0);
  await page.selectOption('#data-show', 'series');
  await page.selectOption('#table-pick', 'Sewage');
  await expect(uses).toContainText('Nothing in the model uses it yet');
});

test('makes a pipe an open channel by a transect, and edits its ground and its roughness', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  await open(page);
  const menu = page.locator('#data-show');
  const name = page.locator('#tables [data-field="name"]');
  const ground = page.locator('#table-numbers');
  const wrong = page.locator('#tables .table-problem');
  const chart = page.locator('.table-chart');
  const uses = page.locator('.table-uses');
  const box = (label: string) => page.locator('#tables').getByLabel(label, { exact: true });
  // How fast the water of the pipe gets, which its shape and its roughness change.
  const out = fact(page, 'Fastest');

  // The pipe from the pond's manhole to the creek becomes a ditch: the shape makes a transect where the model has none.
  await page.selectOption('#find', { label: 'P11' });
  await expect(page.locator('#chart-title')).toHaveText('Pipe P11');
  const pipe = await out.textContent();
  expect(pipe).toMatch(/m\/s$/);
  await field(page, 'Shape').selectOption('IRREGULAR');
  await expect(field(page, 'Transect')).toHaveValue('Transect1');
  await expect(field(page, 'Transect').locator('option')).toHaveText(['Transect1']);
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(verdict(page)).toContainText('flood');
  await expect(out).not.toHaveText(pipe ?? '');
  const ditch = await out.textContent();

  // The transect is in the Data tab, with a picture of its ground.
  await tab(page, 'data');
  await menu.selectOption('transect');
  await expect(menu.locator('option:checked')).toHaveText('Transects (1)');
  await expect(page.locator('#table-pick')).toHaveValue('Transect1');
  await expect(uses).toHaveText('It is the shape of P11.');
  await expect(page.locator('.table-figure figcaption')).toHaveText('Elevation in m by station in m');
  await expect(chart).toHaveAttribute('aria-label', /^Elevation in m by station in m: 4 points, from 0 to 1\.5\./);
  await expect(ground).toHaveValue('0  1.5\n3  0\n5  0\n8  1.5');
  await expect(page.getByRole('group', { name: 'Roughness, as Manning’s n' }).getByRole('textbox')).toHaveCount(3);
  await expect(box('Channel')).toHaveValue('0.03');
  await expect(page.locator('.tc-bank')).toHaveCount(0);

  // A wider and deeper ditch, pasted as a spreadsheet gives it, with decimal commas: SWMM runs with it.
  await ground.fill('0\t2,5\n4\t0,5\n4,5\t0\n7,5\t0\n8\t0,5\n12\t2,5');
  await name.focus();
  await expect(chart).toHaveAttribute('aria-label', /6 points, from 0 to 2\.5\./);
  await expect(out).not.toHaveText(ditch ?? '');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  // Ground that goes back is what SWMM stops at: it is said, and the file keeps what it had.
  await ground.fill('0 2\n4 0\n3 0\n8 2');
  await name.focus();
  await expect(wrong).toContainText('Station 3 is at 3, before the 4 of the one at its left.');
  await expect(ground).toHaveAttribute('aria-invalid', 'true');
  await ground.fill('0\t2,5\n4\t0,5\n4,5\t0\n7,5\t0\n8\t0,5\n12\t2,5');
  await name.focus();
  await expect(wrong).toBeEmpty();

  // Its banks and how rough it is. The banks are drawn where they are not the ends of the ground.
  await box('The left bank ends at station').fill('4');
  await box('The left bank ends at station').press('Enter');
  await box('The right bank begins at station').fill('8');
  await box('The right bank begins at station').press('Enter');
  await expect(page.locator('.tc-bank')).toHaveCount(2);
  await expect(chart).toHaveAttribute('aria-label', /The left bank ends at 4 m\. The right bank begins at 8 m\.$/);
  const smooth = await out.textContent();
  await box('Channel').fill('0');
  await box('Channel').press('Enter');
  await expect(wrong).toHaveText('Manning\'s n is more than 0.');
  await box('Channel').fill('0,08');
  await box('Channel').press('Enter');
  await expect(box('Channel')).toHaveValue('0.08');
  await expect(wrong).toBeEmpty();
  await expect(out).not.toHaveText(smooth ?? '');
  await box('The left bank ends at station').fill('9');
  await box('The left bank ends at station').press('Enter');
  await expect(wrong).toHaveText('The left bank ends at 9, after the right bank begins at 8.');
  expect((await new AxeBuilder({ page }).include('#data-part').analyze()).violations.map(({ id }) => id)).toEqual([]);

  // Its name is the pipe's too, and it stays while the pipe has it.
  await name.fill('Outlet_ditch');
  await name.press('Enter');
  await expect(field(page, 'Transect')).toHaveValue('Outlet_ditch');
  await expect(uses).toHaveText('It is the shape of P11.');
  await page.getByRole('button', { name: 'Remove the transect Outlet_ditch' }).click();
  await expect(wrong).toHaveText('Outlet_ditch is the shape of P11. Give that another transect first.');
  // A second one is a ditch of its own, and the pipe can take it.
  await page.click('#table-add');
  await expect(name).toHaveValue('Transect2');
  await expect(uses).toContainText('Nothing in the model uses it yet');
  await expect(field(page, 'Transect').locator('option')).toHaveText(['Outlet_ditch', 'Transect2']);
  await field(page, 'Transect').selectOption('Transect2');
  await expect(uses).toHaveText('It is the shape of P11.');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(verdict(page)).toContainText('flood');
  // Round again, and the ditches are free to go.
  await field(page, 'Shape').selectOption('CIRCULAR');
  await expect(field(page, 'Diameter')).toHaveValue('1');
  await expect(uses).toContainText('Nothing in the model uses it yet');
  await page.getByRole('button', { name: 'Remove the transect Transect2' }).click();
  await expect(menu.locator('option:checked')).toHaveText('Transects (1)');
});

test('adds an LID control, changes its layers and puts it into a subcatchment', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  await open(page);
  const menu = page.locator('#data-show');
  const lids = page.locator('#lids');
  const name = lids.locator('[data-field="name"]');
  const kind = page.locator('#lid-kind');
  const wrong = lids.locator('.table-problem');
  const uses = lids.locator('.table-uses');
  const chart = page.locator('.lid-chart');
  const cover = lids.locator('.lid-cover');
  const layers = lids.locator('.lid-layer h3');
  const layer = (words: string) => lids.getByRole('group', { name: words, exact: true });
  const box = (label: string) => lids.getByLabel(label, { exact: true });
  const typed = async (control: Locator, value: string): Promise<void> => {
    await control.fill(value);
    await control.press('Enter');
  };
  // How much of the rain on one subcatchment runs off, which a control in it changes.
  await page.selectOption('#find', { label: 'Maple_1' });
  const ran = fact(page, 'Ran off');
  const before = await ran.textContent();
  expect(before).toMatch(/\d/);

  // A new control is a bio-retention cell, which SWMM does nothing with until a subcatchment has it.
  await tab(page, 'data');
  await menu.selectOption('lid');
  await expect(menu.locator('option:checked')).toHaveText('LID controls (0)');
  await expect(page.locator('#lids-note')).toHaveText('The model has no LID controls yet.');
  await page.click('#lid-add');
  await expect(name).toHaveValue('LID1');
  await expect(name).toBeFocused();
  await expect(kind).toHaveValue('BC');
  await expect(menu.locator('option:checked')).toHaveText('LID controls (1)');
  await expect(uses).toHaveText('No subcatchment has it yet, so SWMM does nothing with it.');
  await expect(layers).toHaveText(['Surface', 'Soil', 'Storage', 'Drain']);
  await expect(chart).toHaveAttribute('aria-label', 'Bio-retention cell, from the top down: room for water 150 mm, soil 300 mm and storage 300 mm.');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await expect(ran).toHaveText(before ?? '');

  // Into the first subcatchment: one unit, and less of its rain runs off.
  await page.getByRole('button', { name: 'Put it into a subcatchment' }).click();
  await expect(box('Subcatchment')).toHaveValue('Maple_1');
  await expect(box('Subcatchment')).toBeFocused();
  await expect(uses).toHaveText('It is in Maple_1.');
  await expect(cover).toHaveText('1 unit of 50 m² is 50 m², 0.45% of Maple_1.');
  await expect(ran).not.toHaveText(before ?? '');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  const one = await ran.textContent();
  // Four larger ones, typed in two fields in a row and with a decimal comma.
  await box('Units').fill('4');
  await box('Units').press('Tab');
  await typed(box('Area of each'), '62,5');
  await expect(cover).toHaveText('4 units of 62.5 m² are 250 m², 2.3% of Maple_1.');
  await expect(box('Area of each')).toHaveValue('62.5');
  await expect(ran).not.toHaveText(one ?? '');
  // More control than ground is what SWMM stops at: it is said under that subcatchment, and the file keeps what it had.
  await typed(box('Area of each'), '3000');
  await expect(lids.locator('.lid-spot-problem')).toHaveText('The LID controls of Maple_1 cover 12,000 m², and it has 11,000 m² of ground.');
  await expect(box('Area of each')).toHaveAttribute('aria-invalid', 'true');
  await typed(box('Area of each'), '62,5');
  await expect(lids.locator('.lid-spot-problem')).toBeEmpty();
  await typed(box('Its drain goes to'), 'Nowhere');
  await expect(lids.locator('.lid-spot-problem')).toHaveText('The drain of LID1 in Maple_1 goes to Nowhere, which is no node and no subcatchment.');
  await typed(box('Its drain goes to'), 'MH2');
  await expect(lids.locator('.lid-spot-problem')).toBeEmpty();
  await expect(box('Its drain goes to')).toHaveValue('MH2');
  // The form is drawn again a moment after a change. Typing that has gone on in the next field by then is kept, and it
  // is taken when the keyboard leaves, though no browser reports a change for a field that script has filled.
  await page.evaluate(() => {
    const units = document.querySelector<HTMLInputElement>('#lid-spot-0-units') as HTMLInputElement;
    units.value = '3';
    units.dispatchEvent(new Event('change', { bubbles: true }));
    const area = document.querySelector<HTMLInputElement>('#lid-spot-0-area') as HTMLInputElement;
    area.focus();
    area.value = '70,5';
  });
  await expect(cover).toHaveText('3 units of 62.5 m² are 187.5 m², 1.7% of Maple_1.');
  await expect(box('Area of each')).toHaveValue('70,5');
  await expect(box('Area of each')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(cover).toHaveText('3 units of 70.5 m² are 211.5 m², 1.9% of Maple_1.');
  await expect(box('Area of each')).toHaveValue('70.5');

  // Its layers: deeper soil is drawn deeper, and soil that holds more water than it has pores is refused.
  const soil = layer('Soil');
  await typed(soil.getByLabel('Thickness', { exact: true }), '600');
  await expect(chart).toHaveAttribute('aria-label', /soil 600 mm and storage 300 mm\.$/);
  await typed(soil.getByLabel('Field capacity', { exact: true }), '0,6');
  await expect(wrong).toHaveText('The field capacity of its soil, 0.6, is not below its porosity, 0.5.');
  await expect(soil.getByLabel('Field capacity', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await typed(soil.getByLabel('Field capacity', { exact: true }), '0,25');
  await expect(wrong).toBeEmpty();
  await expect(soil.getByLabel('Field capacity', { exact: true })).toHaveValue('0.25');
  // The file leaves the drain of a cell out: its first number puts it in, and the picture has it.
  await expect(page.locator('.lp-drain')).toHaveCount(0);
  await typed(layer('Drain').getByLabel('Flow coefficient', { exact: true }), '1,5');
  await expect(page.locator('.lp-drain')).toHaveCount(1);
  await expect(chart).toHaveAttribute('aria-label', /, with a drain\.$/);
  await expect(layer('Drain').getByLabel('Flow exponent', { exact: true })).toHaveValue('0.5');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(verdict(page)).toContainText('flood');
  expect((await new AxeBuilder({ page }).include('#data-part').analyze()).violations.map(({ id }) => id)).toEqual([]);

  // Another kind has other layers: the ones it shares stay, and SWMM runs with each.
  await kind.selectOption('PP');
  await expect(layers).toHaveText(['Surface', 'Pavement', 'Soil', 'Storage', 'Drain']);
  await expect(chart).toHaveAttribute('aria-label', /^Permeable pavement, from the top down: room for water 150 mm, pavement 150 mm, soil 600 mm and storage 300 mm, with a drain\.$/);
  await expect(wrong).toBeEmpty();
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(verdict(page)).toContainText('flood');
  await kind.selectOption('RB');
  await expect(layers).toHaveText(['Storage', 'Drain']);
  await expect(box('Height of the barrel')).toHaveValue('300');
  await expect(box('Covered')).toHaveValue('YES');
  await kind.selectOption('VS');
  await expect(layers).toHaveText(['Surface']);
  await expect(box('Depth of the swale')).toHaveValue('150');
  await expect(box('Side slope, run to rise')).toHaveValue('5');
  await expect(wrong).toBeEmpty();
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(verdict(page)).toContainText('flood');
  // A swale without a slope is none.
  await typed(box('Slope of the surface'), '0');
  await expect(wrong).toHaveText('A swale needs a depth, a roughness and a slope, each more than 0.');
  await typed(box('Slope of the surface'), '2');
  await expect(wrong).toBeEmpty();

  // Its name is the subcatchment's too, and it stays while a subcatchment has it.
  await typed(name, 'Garden');
  await expect(page.locator('#lid-pick')).toHaveValue('Garden');
  await expect(uses).toHaveText('It is in Maple_1.');
  await page.getByRole('button', { name: 'Remove the LID control Garden' }).click();
  await expect(wrong).toHaveText('Garden is in Maple_1. Take it out of that first.');
  await page.getByRole('button', { name: 'Take it out of Maple_1' }).click();
  await expect(uses).toHaveText('No subcatchment has it yet, so SWMM does nothing with it.');
  await expect(page.getByRole('button', { name: 'Put it into a subcatchment' })).toBeFocused();
  await expect(ran).toHaveText(before ?? '');
  await page.getByRole('button', { name: 'Remove the LID control Garden' }).click();
  await expect(menu.locator('option:checked')).toHaveText('LID controls (0)');
  await expect(page.locator('#lids-note')).toHaveText('The model has no LID controls yet.');
});

test('keeps what is typed in the next field of a part while its form is drawn again', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  await open(page);
  await page.selectOption('#find', { label: 'P11' });
  const length = field(page, 'Length');
  const rough = field(page, 'Roughness (Manning’s n)');
  await expect(rough).toHaveValue('0.013');
  // A length is taken, and the roughness is typed before the form is drawn again a frame later: by script, which is as
  // fast as fingers get. No browser reports a change for a field that script has filled, so the form has to.
  await page.evaluate(() => {
    const of = (label: string): HTMLInputElement => ([...document.querySelectorAll<HTMLLabelElement>('#props label')].find((one) => one.textContent === label) as HTMLLabelElement).control as HTMLInputElement;
    of('Length').value = '77';
    of('Length').dispatchEvent(new Event('change', { bubbles: true }));
    of('Roughness (Manning’s n)').focus();
    of('Roughness (Manning’s n)').value = '0,02';
  });
  await page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(() => done(null))); }));
  await expect(length).toHaveValue('77');
  await expect(rough).toHaveValue('0,02');
  await expect(rough).toBeFocused();
  await page.keyboard.press('Tab');
  // The file's own spelling of it says that it was taken.
  await expect(rough).toHaveValue('0.02');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(verdict(page)).toContainText('flood');
  // Enter takes a number where the keyboard is, and the field shows it as the file has it.
  await rough.fill('0,03');
  await rough.press('Enter');
  await expect(rough).toHaveValue('0.03');
  await expect(rough).toBeFocused();
});

test('adds a pollutant and a land use, gives a subcatchment the land use, and finds the pollutant at the outfall', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  await open(page);
  const menu = page.locator('#data-show');
  const quality = page.locator('#quality');
  const name = quality.locator('[data-field="name"]');
  const wrong = quality.locator('.table-problem');
  const uses = quality.locator('.table-uses');
  const box = (label: string) => quality.getByLabel(label, { exact: true });
  const typed = async (control: Locator, value: string): Promise<void> => {
    await control.fill(value);
    await control.press('Enter');
  };

  // A pollutant, which nothing brings into the water yet.
  await tab(page, 'data');
  await menu.selectOption('pollutant');
  await expect(menu.locator('option:checked')).toHaveText('Pollutants (0)');
  await expect(page.locator('#quality-note')).toHaveText('The model has no pollutants yet.');
  await page.click('#pollutant-add');
  await expect(name).toHaveValue('TSS');
  await expect(name).toBeFocused();
  await expect(page.locator('#pollutant-units')).toHaveValue('MG/L');
  await expect(menu.locator('option:checked')).toHaveText('Pollutants (1)');
  await expect(uses).toHaveText('No land use washes it off: the model has none yet.');
  await typed(box('The rain'), '-1');
  await expect(wrong).toHaveText('It cannot be below 0.');
  await expect(box('The rain')).toHaveAttribute('aria-invalid', 'true');
  await typed(box('The rain'), '0,5');
  await expect(wrong).toBeEmpty();
  await expect(box('The rain')).toHaveValue('0.5');
  // A second one that comes with the first, as a metal does with the solids.
  await page.click('#pollutant-add');
  await expect(name).toHaveValue('Pollutant2');
  await typed(name, 'Lead');
  await expect(page.locator('#pollutant-pick')).toHaveValue('Lead');
  await page.locator('#pollutant-units').selectOption('UG/L');
  await page.locator('#pollutant-with').selectOption('TSS');
  await typed(box('For each unit of TSS'), '0,2');
  await expect(box('For each unit of TSS')).toHaveValue('0.2');
  // The first stays while the second comes with it.
  await page.locator('#pollutant-pick').selectOption('TSS');
  await expect(uses).toContainText('Lead comes with it.');
  await page.getByRole('button', { name: 'Remove the pollutant TSS' }).click();
  await expect(wrong).toHaveText('TSS stays: Lead comes with it.');
  expect((await new AxeBuilder({ page }).include('#data-part').analyze()).violations.map(({ id }) => id)).toEqual([]);

  // A land use, with how the solids build up on it and wash off.
  await menu.selectOption('landuse');
  await expect(menu.locator('option:checked')).toHaveText('Land uses (0)');
  await page.click('#landuse-add');
  await expect(name).toHaveValue('LandUse1');
  await typed(name, 'Homes');
  await expect(page.locator('#landuse-pick')).toHaveValue('Homes');
  await expect(uses).toContainText('No subcatchment is of it yet');
  const solids = quality.getByRole('group', { name: 'TSS', exact: true });
  const said = solids.locator('.pair-problem');
  await solids.getByLabel('The runoff washes it off', { exact: true }).selectOption('EMC');
  await typed(solids.getByLabel('Concentration of the runoff', { exact: true }), '120');
  await expect(solids.getByLabel('Concentration of the runoff', { exact: true })).toHaveValue('120');
  await solids.getByLabel('Builds up between rains', { exact: true }).selectOption('POW');
  await typed(solids.getByLabel('The most that builds up', { exact: true }), '50');
  await typed(solids.getByLabel('In the first dry day', { exact: true }), '10');
  await typed(solids.getByLabel('Power of the days', { exact: true }), '20');
  await expect(said).toContainText('The power of its build-up is 20');
  await typed(solids.getByLabel('Power of the days', { exact: true }), '1');
  await expect(said).toBeEmpty();
  // The only time series of the example is the rain gauge's, and SWMM stops when anything else uses that.
  await solids.getByLabel('Builds up between rains', { exact: true }).selectOption('EXT');
  await expect(said).toContainText('the model has none that is free for it');
  await expect(solids.getByLabel('Builds up between rains', { exact: true })).toHaveValue('POW');
  await typed(box('Swept every'), '7');
  await typed(box('Part that a sweeping can reach'), '1,5');
  await expect(wrong).toHaveText('The part that sweeping can pick up is from 0 to 1.');
  await typed(box('Part that a sweeping can reach'), '0,5');
  await expect(wrong).toBeEmpty();
  expect((await new AxeBuilder({ page }).include('#data-part').analyze()).violations.map(({ id }) => id)).toEqual([]);
  await menu.selectOption('pollutant');
  await expect(uses).toContainText('The runoff washes it off Homes.');

  // All of one subcatchment is of the land use, and the run carries the pollutants to the outfall.
  await page.selectOption('#find', { label: 'Maple_1' });
  await type(page, 'Homes', '120');
  await expect(page.locator('#f-cover-0-problem')).toHaveText('A share is from 0 to 100 percent.');
  await type(page, 'Homes', '100');
  await expect(page.locator('#f-cover-0-problem')).toBeEmpty();
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await tab(page, 'data');
  await menu.selectOption('landuse');
  await expect(uses).toHaveText('All of Maple_1 is of it.');
  // The ground is clean at the start of the run, and a pollutant that builds up is washed off no more than has built up.
  await expect(page.locator('#quality')).toContainText('The model has no dry days before its run');
  await openReport(page);
  const washed = async (): Promise<number[]> => (/Runoff Quality Continuity[\s\S]*?Surface Runoff \.+\s+([\d.]+)\s+([\d.]+)/.exec(await page.locator('#report').textContent() ?? '') ?? []).slice(1).map(Number);
  // All that the runoff carries so far is what came down with the rain: 0.5 mg in each litre.
  const [rained, none] = await washed();
  expect(rained).toBeGreaterThan(0);
  expect(rained).toBeLessThan(5);
  expect(none).toBe(0);
  await page.locator('#find').selectOption('');
  await type(page, 'Dry days before the run', '-1');
  await expect(page.locator('#f-DRY_DAYS-problem')).toHaveText('It cannot be below 0.');
  await type(page, 'Dry days before the run', '3');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await tab(page, 'data');
  await expect(page.locator('#quality')).not.toContainText('The model has no dry days before its run');
  await page.selectOption('#find', { label: 'Creek' });
  await tab(page, 'chart');
  await expect(page.locator('#chart svg')).toHaveAttribute('aria-label', /^Outfall Creek: .* and TSS \(mg\/L\) and Lead \(µg\/L\) at every report time/);
  await openReport(page);
  // Three days at 10 kg a hectare on the 1.1 ha of Maple_1, and the lead that comes with a fifth of it.
  const [solids3, lead3] = await washed();
  expect((solids3 as number) - (rained as number)).toBeGreaterThan(32);
  expect((solids3 as number) - (rained as number)).toBeLessThan(34);
  expect(lead3).toBeGreaterThan(0);

  // Without the land use no subcatchment has a share of it, and without the lead the solids are free to go.
  await tab(page, 'data');
  await page.getByRole('button', { name: 'Remove the land use Homes' }).click();
  await expect(menu.locator('option:checked')).toHaveText('Land uses (0)');
  await page.selectOption('#find', { label: 'Maple_1' });
  await expect(field(page, 'Homes')).toHaveCount(0);
  await menu.selectOption('pollutant');
  await page.locator('#pollutant-pick').selectOption('Lead');
  await page.getByRole('button', { name: 'Remove the pollutant Lead' }).click();
  await page.getByRole('button', { name: 'Remove the pollutant TSS' }).click();
  await expect(menu.locator('option:checked')).toHaveText('Pollutants (0)');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(verdict(page)).toHaveText('3 nodes flood');
});

test('adds an aquifer, puts a subcatchment on it, and sees the ground give water to its node', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  await open(page);
  const menu = page.locator('#data-show');
  const frame = page.locator('#aquifers');
  const name = frame.locator('[data-field="name"]');
  const wrong = frame.locator('.table-problem');
  const uses = frame.locator('.table-uses');
  const box = (label: string) => frame.getByLabel(label, { exact: true });
  const typed = async (control: Locator, value: string): Promise<void> => {
    await control.fill(value);
    await control.press('Enter');
  };

  // Without an aquifer the form of a subcatchment says nothing of groundwater.
  await page.selectOption('#find', { label: 'Maple_1' });
  await expect(field(page, 'Area')).toHaveValue('1.10');
  await expect(field(page, 'Sits on the aquifer')).toHaveCount(0);

  await tab(page, 'data');
  await menu.selectOption('aquifer');
  await expect(menu.locator('option:checked')).toHaveText('Aquifers (0)');
  await expect(page.locator('#aquifers-note')).toHaveText('The model has no aquifers yet.');
  await page.click('#aquifer-add');
  await expect(name).toHaveValue('Aquifer1');
  await expect(name).toBeFocused();
  await expect(menu.locator('option:checked')).toHaveText('Aquifers (1)');
  await expect(uses).toContainText('No subcatchment sits on it yet');
  // It lies under the lowest node of the model, the outfall at 97.9.
  await expect(box('Bottom')).toHaveValue('94.9');
  await expect(box('Water table')).toHaveValue('96.4');
  await typed(box('Field capacity'), '0,6');
  await expect(wrong).toHaveText('Its field capacity, 0.6, is not below its porosity, 0.46.');
  await expect(box('Field capacity')).toHaveAttribute('aria-invalid', 'true');
  await typed(box('Field capacity'), '0,25');
  await expect(wrong).toBeEmpty();
  await expect(box('Field capacity')).toHaveValue('0.25');
  await typed(name, 'Sand');
  await expect(page.locator('#aquifer-pick')).toHaveValue('Sand');
  // The water table above the invert of MH1, which is at 103.
  await typed(box('Water table'), '104');
  await expect(box('Water table')).toHaveValue('104');
  expect((await new AxeBuilder({ page }).include('#data-part').analyze()).violations.map(({ id }) => id)).toEqual([]);

  // Maple_1 on it: its water goes where its runoff goes, and its ground is the rim of that node.
  await page.selectOption('#find', { label: 'Maple_1' });
  await field(page, 'Sits on the aquifer').selectOption('Sand');
  await expect(field(page, 'Its groundwater goes to')).toHaveValue('MH1');
  await expect(field(page, 'Level of its ground')).toHaveValue('105.4');
  await type(page, 'Level of its ground', '103,5');
  await expect(page.locator('#f-gw-ground-problem')).toHaveText('Its ground, at 103.5, is below the water table of Sand, at 104.');
  await type(page, 'Level of its ground', '105,4');
  await expect(page.locator('#f-gw-ground-problem')).toBeEmpty();
  await type(page, 'From the ground: coefficient (A1)', '0,001');
  await type(page, 'From the ground: power (B1)', '1');
  await expect(field(page, 'From the ground: power (B1)')).toHaveValue('1');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(verdict(page)).toHaveText('3 nodes flood');
  expect((await new AxeBuilder({ page }).include('#props').analyze()).violations.map(({ id }) => id)).toEqual([]);
  await tab(page, 'chart');
  await expect(page.locator('#chart svg')).toHaveAttribute('aria-label', /^Subcatchment Maple_1: .* and From the ground to its node \(L\/s\) and Water table \(m\) at every report time/);
  await openReport(page);
  const given = /Groundwater Continuity[\s\S]*?Groundwater Flow \.+\s+[\d.]+\s+([\d.]+)/.exec(await page.locator('#report').textContent() ?? '');
  expect(Number(given?.[1])).toBeGreaterThan(0);

  // The aquifer stays while a subcatchment sits on it, and its water table stays under the ground of that one.
  await tab(page, 'data');
  await expect(uses).toHaveText('Maple_1 sits on it.');
  await page.getByRole('button', { name: 'Remove the aquifer Sand' }).click();
  await expect(wrong).toHaveText('Sand is under Maple_1. Take it off it first, in the form of the subcatchment.');
  await typed(box('Water table'), '106');
  await expect(wrong).toHaveText('That puts the water table above the ground of Maple_1, which is at 105.4.');
  await typed(box('Water table'), '104');
  await expect(wrong).toBeEmpty();

  // Off it again, and the aquifer can go.
  await page.selectOption('#find', { label: 'Maple_1' });
  await field(page, 'Sits on the aquifer').selectOption('');
  await expect(field(page, 'Its groundwater goes to')).toHaveCount(0);
  await tab(page, 'data');
  await expect(uses).toContainText('No subcatchment sits on it yet');
  await page.getByRole('button', { name: 'Remove the aquifer Sand' }).click();
  await expect(menu.locator('option:checked')).toHaveText('Aquifers (0)');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(verdict(page)).toHaveText('3 nodes flood');
});

test('adds a snow pack, gives it to a subcatchment, and sees the rain lie as snow in the frost', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  await open(page);
  const menu = page.locator('#data-show');
  const frame = page.locator('#snow');
  const card = frame.locator('.table-card[data-name]');
  const name = card.locator('[data-field="name"]');
  const wrong = card.locator('.table-problem');
  const uses = card.locator('.table-uses');
  const air = frame.locator('.snow-air');
  // A card this long says why a number goes nowhere under the field that it was typed in.
  const refused = frame.locator('.snow-refusal');
  const typed = async (control: Locator, value: string): Promise<void> => {
    await control.fill(value);
    await control.press('Enter');
  };

  // Without a snow pack the form of a subcatchment says nothing of snow.
  await page.selectOption('#find', { label: 'Maple_1' });
  await expect(field(page, 'Area')).toHaveValue('1.10');
  await expect(field(page, 'Snow pack')).toHaveCount(0);

  // A series of temperatures: five degrees of frost all through.
  await tab(page, 'data');
  const series = page.locator('#tables [data-field="name"]');
  await page.click('#table-add');
  await series.fill('Frost');
  await series.press('Enter');
  await page.locator('#table-numbers').fill('0:00 -5\n24:00 -5');
  await series.focus();
  await expect(page.locator('#tables .table-uses')).toContainText('Nothing in the model uses it yet');

  await menu.selectOption('snowpack');
  await expect(menu.locator('option:checked')).toHaveText('Snow packs (0)');
  await expect(page.locator('#snow-note')).toHaveText('The model has no snow packs yet.');
  await page.click('#snowpack-add');
  await expect(name).toHaveValue('Snow1');
  await expect(name).toBeFocused();
  await expect(menu.locator('option:checked')).toHaveText('Snow packs (1)');
  await expect(uses).toContainText('No subcatchment has it yet');
  await expect(page.locator('#snow-note')).toHaveText('The air follows no temperature, so nothing falls as snow yet.');
  // A least melt above the most would stop SWMM, and the page says which of the things it is.
  const least = frame.locator('#snow-pervious-least');
  await typed(least, '0,5');
  await expect(refused).toHaveText('On the open ground its least melt, 0.5, is above its most, 0.1.');
  await expect(least).toHaveAttribute('aria-invalid', 'true');
  await typed(least, '0,05');
  await expect(refused).toHaveCount(0);
  await expect(least).toHaveValue('0.05');
  // SWMM would read memory that is no subcatchment: the page has the subcatchment named first.
  await typed(frame.locator('#plow-toOther'), '0,2');
  await expect(refused).toHaveText('Say first which subcatchment gets it.');
  await typed(frame.locator('#plow-toOther'), '0');
  await expect(refused).toHaveCount(0);
  await typed(name, 'Drift');
  await expect(page.locator('#snowpack-pick')).toHaveValue('Drift');

  // The air follows the frost. The series of the rain gauge is the rain, and is not offered.
  await expect(air.locator('#air-series option')).toHaveText(['Nothing: 21 °C all through', 'Frost']);
  await air.locator('#air-series').selectOption('Frost');
  await expect(page.locator('#snow-note')).toBeEmpty();
  await expect(air.locator('#air-divide')).toHaveValue('1.11');
  await typed(air.locator('#air-weight'), '1,5');
  await expect(refused).toHaveText('How much the cold of the days before counts is 1.5, and it is from 0 to 1.');
  await typed(air.locator('#air-weight'), '0,5');
  await expect(refused).toHaveCount(0);
  expect((await new AxeBuilder({ page }).include('#data-part').analyze()).violations.map(({ id }) => id)).toEqual([]);

  // Maple_1 gets the pack, and what falls on it lies there.
  await page.selectOption('#find', { label: 'Maple_1' });
  await field(page, 'Snow pack').selectOption('Drift');
  await expect(field(page, 'Snow pack')).toHaveValue('Drift');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  expect((await new AxeBuilder({ page }).include('#props').analyze()).violations.map(({ id }) => id)).toEqual([]);
  await tab(page, 'chart');
  await expect(page.locator('#chart svg')).toHaveAttribute('aria-label', /^Subcatchment Maple_1: .* and Snow on it \(mm\) at every report time/);
  await openReport(page);
  const lying = /Final Snow Cover \.+\s+[\d.]+\s+([\d.]+)/.exec(await page.locator('#report').textContent() ?? '');
  expect(Number(lying?.[1])).toBeGreaterThan(0);

  // The pack stays while a subcatchment has it.
  await tab(page, 'data');
  await expect(uses).toHaveText('Maple_1 has it.');
  await page.getByRole('button', { name: 'Remove the snow pack Drift' }).click();
  await expect(wrong).toHaveText('Drift lies on Maple_1. Take it off that first, in the form of the subcatchment.');

  // Off it again, and the pack can go. With no pack left the frost is of no account to SWMM.
  await page.selectOption('#find', { label: 'Maple_1' });
  await field(page, 'Snow pack').selectOption('');
  await tab(page, 'data');
  await expect(uses).toContainText('No subcatchment has it yet');
  await page.getByRole('button', { name: 'Remove the snow pack Drift' }).click();
  await expect(menu.locator('option:checked')).toHaveText('Snow packs (0)');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(verdict(page)).toHaveText('3 nodes flood');
});

test('splits a pipe at a distance, makes the two one again, and takes lengths from the map', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  await open(page);
  const title = page.locator('#props-title');
  const refused = page.locator('#tool-problem');
  const at = page.locator('#split-at');
  const out = page.locator('#tiles .tile').nth(2);
  const whole = await out.textContent() ?? '';
  expect(whole).toContain('left in all');
  await page.selectOption('#find', { label: 'P3' });
  await expect(title).toHaveText('Pipe P3');
  // The middle is offered. A place past the end is not on the pipe.
  await expect(at).toHaveValue('50');
  await at.fill('120');
  await page.click('#split-pipe');
  await expect(refused).toHaveText('Between 0 and 100: the junction goes between the two ends.');
  await expect(title).toHaveText('Pipe P3');

  // Thirty metres from MH3: the junction is on the line of the pipe, which falls 0.6 m in its 100 m.
  await at.fill('30');
  await at.press('Enter');
  await expect(title).toHaveText('Junction MH12');
  await expect(note(page)).toHaveText('P3 is two pipes now, P3 and P12, with the junction MH12 between them on the line of the pipe.');
  await expect(field(page, 'Invert elevation')).toHaveValue('101.82');
  // Its ground is between the ground of MH3, at 104.6, and of MH4, at 104.2.
  await expect(field(page, 'Depth to the rim')).toHaveValue('2.66');
  await page.selectOption('#find', { label: 'P3' });
  await expect(field(page, 'Length')).toHaveValue('30');
  await page.selectOption('#find', { label: 'P12' });
  await expect(field(page, 'Length')).toHaveValue('70');
  await expect(field(page, 'Diameter')).toHaveValue('0.525');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  expect((await new AxeBuilder({ page }).include('#props').analyze()).violations.map(({ id }) => id)).toEqual([]);

  // The junction goes again, and SWMM gives what it gave for the one pipe.
  await page.selectOption('#find', { label: 'MH12' });
  await page.click('#join-pipes');
  await expect(title).toHaveText('Pipe P3');
  await expect(note(page)).toHaveText('P3 and P12 are one pipe now, P3, and MH12 is a bend of it.');
  await expect(field(page, 'Length')).toHaveValue('100');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await expect(out).toHaveText(whole);

  // A junction that a subcatchment drains to stays, and the page says why. One with three pipes is not asked.
  await page.selectOption('#find', { label: 'MH2' });
  await page.click('#join-pipes');
  await expect(refused).toHaveText('Maple_2 drains to MH2. Give it another outlet first.');
  await expect(title).toHaveText('Junction MH2');
  await page.selectOption('#find', { label: 'MH4' });
  await expect(title).toHaveText('Junction MH4');
  await expect(page.locator('#join-pipes')).toHaveCount(0);

  // The lengths of all the pipes from the map, along their bends.
  await openTable(page);
  await page.selectOption('#sheet-kind', 'conduit');
  await page.locator('#sheet-only').uncheck();
  await page.locator('#sheet-all').check();
  await page.locator('#sheet-on-map').click();
  await expect(page.locator('#group-counts')).toHaveText('11 pipes.');
  await page.locator('#group-lengths').click();
  await expect(note(page)).toContainText('from the map now');
  await page.locator('#group-lengths').click();
  await expect(note(page)).toHaveText('Their lengths are those of the map already.');
});

test('gives a pipe a slope, by its end or by the node at its end, and says what else moved', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  await open(page);
  const want = page.locator('#slope-to');
  const said = page.locator('#slope-problem');
  await page.selectOption('#find', { label: 'P3' });
  await expect(page.locator('#props-title')).toHaveText('Pipe P3');
  // P3 falls 0.6 m in 100 m, and its end sits on the bottom of MH4: it cannot go lower by itself.
  await expect(want).toHaveValue('0.6');
  await want.fill('1');
  await page.click('#slope-end');
  await expect(said).toHaveText('At 1% P3 would end 0.4 m below the bottom of MH4. Move MH4 with it, or ask for less.');
  await want.fill('minus one');
  await page.click('#slope-end');
  await expect(said).toHaveText('It needs a number.');

  // Less slope: the end goes up in MH4, and nothing else changes.
  await want.fill('0.3');
  await page.click('#slope-end');
  await expect(note(page)).toHaveText('P3 falls 0.3% now. It ends at 101.7, 0.3 m over the bottom of MH4.');
  await expect(field(page, 'Above the node at the end')).toHaveValue('0.3');
  await expect(page.locator('#props .facts')).toContainText('0.3%');
  await expect(want).toHaveValue('0.3');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);

  // More slope by the node: MH4 goes down, keeps its rim, and the pipe that leaves it now runs uphill.
  await want.fill('1');
  await page.click('#slope-node');
  await expect(note(page)).toHaveText('P3 falls 1% now: MH4 went down 0.7 m, to 100.7, and its rim stayed where it was. P4 runs uphill now, by 0.1%, P6 falls 1.3% now.');
  await expect(page.locator('#props .facts')).toContainText('1%');
  await expect(page.locator('#tab-audit')).toHaveText('Audit (1)');
  await page.selectOption('#find', { label: 'MH4' });
  await expect(field(page, 'Invert elevation')).toHaveValue('100.7');
  await expect(field(page, 'Depth to the rim')).toHaveValue('3.5');
  await expect(page.locator('#props .facts')).toContainText('104.2 m');
  await expect(page.locator('#slope-problem')).toHaveCount(0);
  // SWMM runs it, and the audit's uphill pipe is the one that the note named.
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await tab(page, 'audit');
  await expect(page.locator('#audit section[data-kind="uphill"] li span')).toHaveText(['P4 starts at 100.7 and ends at 100.8, 0.1 m higher.']);
  // Undo gives the file its own words back, the zero at the end too.
  await page.click('#undo');
  await page.selectOption('#find', { label: 'MH4' });
  await expect(field(page, 'Invert elevation')).toHaveValue('101.40');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

/**
 * Where the handles of the selected link or outline are on the screen, from the paths that draw them: its bends or
 * corners, the places for new ones, and the middle of an outline.
 */
async function handlesOn(page: Page, kind: 'point' | 'fresh' | 'whole'): Promise<{ x: number; y: number }[]> {
  await page.locator('#map').scrollIntoViewIfNeeded();
  return page.evaluate((wanted) => {
    const svg = document.querySelector<SVGSVGElement>('#map > svg')!;
    // Each handle starts with a move to its left edge. The middle of an outline has the two strokes of a cross besides.
    const [look, dx, dy, every] = wanted === 'fresh' ? ['.corners.is-fresh', 3.5, 0, 1] as const : wanted === 'whole' ? ['.corners.is-whole', 9, 0, 3] as const : ['.corners:not(.is-fresh):not(.is-whole)', 5, 5, 1] as const;
    const frame = svg.getBoundingClientRect();
    const box = svg.viewBox.baseVal;
    return [...(svg.querySelector(look)?.getAttribute('d') ?? '').matchAll(/M(-?[\d.]+) (-?[\d.]+)/g)].filter((_, i) => i % every === 0)
      .map(([, x, y]) => ({ x: frame.left + ((Number(x) + dx - box.x) / box.width) * frame.width, y: frame.top + ((Number(y) + dy - box.y) / box.height) * frame.height }));
  }, kind);
}
/** Takes hold of a place on the screen and lets go of it somewhere else. */
async function pull(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 3 });
  await page.mouse.up();
}
/** The rows of a part in a section of the model that the browser keeps, as numbers. */
async function keptRows(page: Page, section: string, id: string): Promise<number[][]> {
  const text = await page.evaluate(() => (JSON.parse(localStorage.getItem('swmm-web.model') ?? '{}') as { text?: string }).text ?? '');
  return (new RegExp(`\\[${section}\\]([\\s\\S]*?)(?:\\n\\[|$)`).exec(text)?.[1] ?? '').split('\n').map((line) => line.trim().split(/\s+/)).filter(([name]) => name === id).map((row) => row.slice(1).map(Number));
}

test('bends a pipe on the map and straightens it, and gives an outline a corner more, a corner less and another place', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  await open(page);
  await page.selectOption('#find', { label: 'P9' });
  await expect(page.locator('#props-title')).toHaveText('Pipe P9');
  await expect(note(page)).toContainText('Drag a square to move a bend, a small ring to make one. A bend left on the straight line goes.');
  // A straight pipe has no bend, and one place for one: its middle.
  expect(await handlesOn(page, 'point')).toHaveLength(0);
  const [middle] = await handlesOn(page, 'fresh') as [{ x: number; y: number }];
  expect(await handlesOn(page, 'fresh')).toHaveLength(1);
  await expect(page.locator('#straighten')).toHaveCount(0);
  expect(await keptRows(page, 'VERTICES', 'P9')).toEqual([]);

  // Pulled out of the line, the middle is a bend. The file has it, and the pipe is longer than the 100 m between its ends.
  await pull(page, middle, { x: middle.x + 60, y: middle.y - 10 });
  await expect(note(page)).toHaveText('P9 has a bend more. Its length was measured again.');
  expect(await handlesOn(page, 'point')).toHaveLength(1);
  expect(await handlesOn(page, 'fresh')).toHaveLength(2);
  await expect.poll(async () => (await keptRows(page, 'VERTICES', 'P9')).length).toBe(1);
  const bent = Number(await field(page, 'Length').inputValue());
  expect(bent).toBeGreaterThan(100);

  // A bend that is pulled elsewhere is still a bend.
  const [bend] = await handlesOn(page, 'point') as [{ x: number; y: number }];
  await pull(page, bend, { x: bend.x + 20, y: bend.y });
  await expect(note(page)).toHaveText('A bend of P9 moved. Its length was measured again.');
  expect(Number(await field(page, 'Length').inputValue())).toBeGreaterThan(bent);
  // Left on the straight line between the two manholes, it bends nothing, and goes.
  const [again] = await handlesOn(page, 'point') as [{ x: number; y: number }];
  await pull(page, again, { x: middle.x + 2, y: middle.y + 1 });
  await expect(note(page)).toHaveText('P9 has a bend less: it lay on the straight line between its neighbours. Its length was measured again.');
  expect(await handlesOn(page, 'point')).toHaveLength(0);
  await expect(field(page, 'Length')).toHaveValue('100');
  await expect.poll(async () => (await keptRows(page, 'VERTICES', 'P9')).length).toBe(0);
  // A place for a bend that is let go on the line makes nothing, and the model is as it was.
  await pull(page, middle, { x: middle.x, y: middle.y + 12 });
  expect(await handlesOn(page, 'point')).toHaveLength(0);
  await expect(note(page)).toHaveText('P9 has a bend less: it lay on the straight line between its neighbours. Its length was measured again.');

  // Two bends, and the button that takes them both: the way without a mouse.
  await pull(page, middle, { x: middle.x + 50, y: middle.y });
  const [upper] = await handlesOn(page, 'fresh') as [{ x: number; y: number }];
  await pull(page, upper, { x: upper.x + 40, y: upper.y - 20 });
  expect(await handlesOn(page, 'point')).toHaveLength(2);
  await page.locator('#straighten').focus();
  await page.keyboard.press('Enter');
  await expect(note(page)).toHaveText('Pipe P9 is straight now: 2 bends gone. Its length was measured again.');
  await expect(page.locator('#straighten')).toHaveCount(0);
  await expect(field(page, 'Length')).toHaveValue('100');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(verdict(page)).toHaveText('3 nodes flood');

  // An outline: its four corners, a place for a new one on its long sides, and its middle.
  await page.selectOption('#find', { label: 'Shops' });
  await expect(page.locator('#props-title')).toHaveText('Subcatchment Shops');
  await expect(note(page)).toContainText('Drag a square to move a corner, a small ring to make one, the ring in the middle to move all of it.');
  expect(await handlesOn(page, 'point')).toHaveLength(4);
  expect(await handlesOn(page, 'whole')).toHaveLength(1);
  const [side] = await handlesOn(page, 'fresh') as [{ x: number; y: number }];
  const [centre] = await handlesOn(page, 'whole') as [{ x: number; y: number }];
  // Pulled away from the middle of the outline, the side has a corner more, and the ground is larger.
  const out = { x: side.x + Math.sign(side.x - centre.x) * 24, y: side.y + Math.sign(side.y - centre.y) * 24 };
  await pull(page, side, out);
  await expect(note(page)).toHaveText('Shops has a corner more. Its area was measured again.');
  expect(await handlesOn(page, 'point')).toHaveLength(5);
  await expect.poll(async () => (await keptRows(page, 'POLYGONS', 'Shops')).length).toBe(5);
  const larger = Number(await field(page, 'Area').inputValue());
  // Back on the line between its neighbours, the corner is none, and the ground is what four corners make it.
  const corners = await handlesOn(page, 'point');
  const made = corners.reduce((best, corner) => (Math.hypot(corner.x - out.x, corner.y - out.y) < Math.hypot(best.x - out.x, best.y - out.y) ? corner : best));
  await pull(page, made, side);
  await expect(note(page)).toHaveText('Shops has a corner less: it lay on the line between its neighbours. Its area was measured again.');
  expect(await handlesOn(page, 'point')).toHaveLength(4);
  const four = Number(await field(page, 'Area').inputValue());
  expect(four).toBeLessThan(larger);

  // The ring in its middle takes all of it along: every corner by as much, and the ground stays as large.
  // The browser keeps the model a moment after a change: wait for the four corners before taking them as the start.
  await expect.poll(async () => (await keptRows(page, 'POLYGONS', 'Shops')).length).toBe(4);
  const before = await keptRows(page, 'POLYGONS', 'Shops');
  const [hold] = await handlesOn(page, 'whole') as [{ x: number; y: number }];
  await pull(page, hold, { x: hold.x - 40, y: hold.y + 20 });
  await expect(note(page)).toHaveText('Shops moved, every corner by as much.');
  await expect.poll(async () => (await keptRows(page, 'POLYGONS', 'Shops'))[0]?.[0]).not.toBe(before[0]?.[0]);
  const after = await keptRows(page, 'POLYGONS', 'Shops');
  const shifts = after.map(([x, y], i) => [(x as number) - (before[i]?.[0] as number), (y as number) - (before[i]?.[1] as number)]);
  expect(shifts).toHaveLength(4);
  // West on the map and south: less X, less Y. The same for every corner, to the rounding of a place on the map.
  for (const [dx, dy] of shifts) {
    expect(dx).toBeLessThan(0);
    expect(dy).toBeLessThan(0);
    expect(Math.abs((dx as number) - (shifts[0]?.[0] as number))).toBeLessThan(0.02);
    expect(Math.abs((dy as number) - (shifts[0]?.[1] as number))).toBeLessThan(0.02);
  }
  await expect(field(page, 'Area')).toHaveValue(String(four));
  // Undo puts it back where it was.
  await page.click('#undo');
  await expect.poll(async () => keptRows(page, 'POLYGONS', 'Shops')).toEqual(before);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('audits the model: what SWMM will warn of before it runs, the part on the map, what stops it and what a run adds', { tag: '@engines' }, async ({ page }) => {
  await open(page);
  await tab(page, 'audit');
  const lead = page.locator('#audit-lead');
  const heads = page.locator('#audit .audit-kind h3');
  const lines = (kind: string): Locator => page.locator(`#audit .audit-kind[data-kind="${kind}"] li > span`);
  const wide = await page.locator('#tabs').isVisible();
  // The example gives no reason to say anything.
  await expect(lead).toHaveText('Nothing to remark. This is a list that came up empty, not a certificate.');
  await expect(heads).toHaveCount(0);
  if (wide) await expect(page.locator('#tab-audit')).toHaveText('Audit');

  // One mistake, two findings: P3 turned around runs uphill, and MH3 has pipes that end at it and none that leaves.
  await page.selectOption('#find', { label: 'P3' });
  await page.getByRole('button', { name: 'Turn it around' }).click();
  await expect(heads).toHaveText(['Pipes that run uphill 1', 'Nodes with no way out 1']);
  await expect(lines('uphill')).toHaveText(['P3 starts at 101.4 and ends at 102, 0.6 m higher.']);
  await expect(lines('deadend')).toHaveText(['2 links end at MH3 and none starts there. Water that gets there can go back up a pipe or out at the top, and nowhere else.']);
  await expect(page.locator('#audit .audit-kind[data-kind="uphill"] .hint')).toContainText('has a minus in the results');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(lead).toHaveText('2 remarks. SWMM runs the model with all of them.');
  if (wide) await expect(page.locator('#tab-audit')).toHaveText('Audit (2)');
  expect((await new AxeBuilder({ page }).include('#audit-part').analyze()).violations.map(({ id }) => id)).toEqual([]);

  // A line shows its part on the map, with its form.
  await page.getByRole('button', { name: 'MH3, show it on the map' }).click();
  await expect(page.locator('#props-title')).toHaveText('Junction MH3');
  await expect(page.locator('#map .chosen')).toHaveCount(1);

  // A flat pipe is said before SWMM has run, and not a second time when its report says the same.
  await page.selectOption('#find', { label: 'P1' });
  await type(page, 'Above the node at the end', '0.5');
  await expect(lines('flat')).toHaveText(['P1 is flat: both ends at 103.']);
  await expect(page.locator('#audit .audit-kind[data-kind="flat"] .hint')).toContainText('warning 04');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await openReport(page);
  await expect(page.locator('#report')).toContainText('WARNING 04: minimum elevation drop used for Conduit P1');
  await tab(page, 'audit');
  await expect(heads).toHaveText(['Pipes that run uphill 1', 'Pipes with no fall 1', 'Nodes with no way out 1']);

  // What the file does not give away comes from the run: a rain gauge that asks for shorter steps than its series has.
  await page.setInputFiles('#files', { name: 'steps.inp', mimeType: 'text/plain', buffer: Buffer.from(EXAMPLE.replace(/^(Gauge\s+INTENSITY\s+)0:10/m, '$10:05')) });
  await expect(page.locator('#loaded')).toContainText('steps.inp');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await tab(page, 'audit');
  await expect(heads).toHaveText(['From the last run 1']);
  await expect(lines('run')).toHaveText(['The series of the rain gauge Gauge has longer intervals than the gauge says.']);
  await page.getByRole('button', { name: 'Gauge, show it on the map' }).click();
  await expect(page.locator('#props-title')).toHaveText('Rain gauge Gauge');

  // What SWMM would stop at comes first: a pipe that runs uphill under a wave that only runs downhill.
  const slow = EXAMPLE.replace(/^(FLOW_ROUTING\s+)DYNWAVE/m, '$1KINWAVE').replace(/^(P1\s+MH1\s+MH2\s+100\s+0\.013\s+0\s+)0/m, '$11');
  expect(slow).not.toBe(EXAMPLE);
  await page.setInputFiles('#files', { name: 'slow.inp', mimeType: 'text/plain', buffer: Buffer.from(slow) });
  await expect(page.locator('#loaded')).toContainText('slow.inp');
  await tab(page, 'audit');
  await expect(heads.first()).toHaveText('SWMM would stop here 1');
  await expect(lines('stops')).toHaveText(['P1 runs uphill, from 103 to 103.5. SWMM runs that only with its dynamic wave.']);
  await expect(lead).toContainText('1 thing that SWMM would stop at');

  // A model with nothing in it has nothing to audit.
  await page.click('#new');
  await expect(verdict(page)).toHaveText('An empty map');
  await expect(page.locator('#audit-part')).toBeHidden();
  if (wide) await expect(page.locator('#pane-audit .pane-empty')).toBeVisible();
});

test('sizes round pipes from SWMM’s own peak flows: one pipe, several, a refusal, and one step back', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  await open(page);
  await expect(verdict(page)).toHaveText('3 nodes flood');
  const status = page.locator('#size-status');
  const go = page.locator('#size-pipes');

  // One pipe: its form offers a size for it, with the limit and the list that the tool starts from.
  await page.selectOption('#find', { label: 'P1' });
  await expect(page.locator('#props-title')).toHaveText('Pipe P1');
  await expect(page.locator('.size-tool legend')).toHaveText('A size for it');
  await expect(page.locator('#size-fullest')).toHaveValue('80');
  await expect(page.locator('#size-list')).toHaveValue(/^150, 200, 250, 300, 375, 450, .*3000$/);
  await expect(page.locator('#size-downstream')).toBeChecked();
  await expect(page.locator('#size-shrink')).not.toBeChecked();
  await expect(go).toHaveText('Size it');
  await expect(field(page, 'Diameter')).toHaveValue('0.375');

  // A limit that is none, and a list that is none: each field says so under itself, the button sends the keyboard
  // there, and SWMM is left alone.
  await page.locator('#size-fullest').fill('5');
  await page.locator('#size-fullest').press('Enter');
  await expect(page.locator('#size-fullest-problem')).toHaveText('Between 10 and 100 percent.');
  await go.click();
  await expect(page.locator('#size-fullest')).toBeFocused();
  await expect(go).toHaveText('Size it');
  await page.locator('#size-fullest').fill('80');
  await page.locator('#size-fullest').press('Enter');
  await expect(page.locator('#size-fullest-problem')).toBeEmpty();
  await page.locator('#size-list').fill('big, bigger');
  await page.locator('#size-list').blur();
  await expect(page.locator('#size-list-problem')).toHaveText('Numbers over 0, with commas between them.');
  await go.click();
  await expect(page.locator('#size-list')).toBeFocused();
  await expect(field(page, 'Diameter')).toHaveValue('0.375');
  await page.locator('#size-list').fill('300, 375, 450, 525, 600, 750, 900, 1050, 1200');
  await page.locator('#size-list').blur();
  await expect(page.locator('#size-list-problem')).toBeEmpty();

  // P1 alone gets the next size that carries its peak. The note names it as the list does, in millimetres.
  await go.click();
  await expect(note(page)).toHaveText(/^1 pipe of 1 has another size after \d+ runs? of SWMM, in mm: P1 375 to (450|525|600)\.$/);
  await expect(field(page, 'Diameter')).not.toHaveValue('0.375');
  // The form says it too, and the button is ready again.
  await expect(status).toHaveText(/^1 pipe of 1 has another size/);
  await expect(go).toHaveText('Size it');
  // A second time there is nothing left to do, and the page says that instead of changing something.
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await go.click();
  await expect(note(page)).toHaveText('No size changed: at its peak the pipe carries 80% of its full flow or less.');
  await expect(go).toHaveText('Size it');
  // One step back, and the pipe is what it was.
  await page.click('#undo');
  await expect(field(page, 'Diameter')).toHaveValue('0.375');
  await expect(verdict(page)).toHaveText('3 nodes flood');

  // All the pipes of the example, from the table to the map.
  const diameters = async (): Promise<Record<string, number>> => page.evaluate(() => {
    const text = (JSON.parse(localStorage.getItem('swmm-web.model') ?? '{}') as { text?: string }).text ?? '';
    const part = /\[XSECTIONS\]([\s\S]*?)(?:\n\[|$)/.exec(text)?.[1] ?? '';
    return Object.fromEntries(part.split('\n').map((line) => line.trim().split(/\s+/)).filter(([name, shape]) => /^P\d+$/.test(name ?? '') && shape === 'CIRCULAR').map(([name, , size]) => [name as string, Number(size)]));
  });
  await expect.poll(async () => (await diameters()).P1).toBe(0.375);
  const before = await diameters();
  expect(Object.keys(before)).toHaveLength(11);
  await openTable(page);
  await page.selectOption('#sheet-kind', 'conduit');
  await page.locator('#sheet-all').check();
  await page.locator('#sheet-on-map').click();
  await expect(page.locator('#props-title')).toHaveText('11 parts together');
  await expect(page.locator('.size-tool legend')).toHaveText('Sizes for the 11 round pipes');
  // What was typed into the list is still there, and the whole list comes back when it is typed in.
  await expect(page.locator('#size-list')).toHaveValue('300, 375, 450, 525, 600, 750, 900, 1050, 1200');
  await expect(go).toHaveText('Size them');
  await go.click();
  await expect(note(page)).toHaveText(/^\d+ pipes of 11 have another size after \d+ runs of SWMM, in mm: P\d+ \d+ to \d+, /, { timeout: 60_000 });
  // The storm that flooded three manholes fits into the pipes now.
  await expect(verdict(page)).toHaveText('Nothing floods', { timeout: 30_000 });
  // Every pipe has a size of the list that was typed in, and none got smaller.
  await expect.poll(async () => Object.values(await diameters()).some((size, i) => size !== Object.values(before)[i])).toBe(true);
  const after = await diameters();
  expect(Object.keys(after)).toEqual(Object.keys(before));
  for (const [id, size] of Object.entries(after)) {
    expect([id, size >= (before[id] as number)]).toEqual([id, true]);
    expect([id, [0.3, 0.375, 0.45, 0.525, 0.6, 0.75, 0.9, 1.05, 1.2].includes(size)]).toEqual([id, true]);
  }
  // One step back for all of them.
  await page.click('#undo');
  await expect(verdict(page)).toHaveText('3 nodes flood', { timeout: 30_000 });
  await page.selectOption('#find', { label: 'P1' });
  await expect(field(page, 'Diameter')).toHaveValue('0.375');
});

test('stops a sizing when asked, and changes nothing', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  await open(page);
  // Two days of one-second steps: a run long enough to be stopped.
  const slow = EXAMPLE.replace(/END_DATE\s+\S+/, 'END_DATE 07/03/2026').replace(/ROUTING_STEP\s+\S+/, 'ROUTING_STEP 1');
  await page.setInputFiles('#files', { name: 'slow.inp', mimeType: 'text/plain', buffer: Buffer.from(slow) });
  await expect(page.locator('#running')).toBeVisible();
  await page.selectOption('#find', { label: 'P1' });
  const go = page.locator('#size-pipes');
  await go.click();
  await expect(go).toHaveText('Stop');
  await expect(page.locator('#size-status')).toHaveText(/^SWMM is running, for the first time(…|: \d+%)$/);
  await go.click();
  await expect(note(page)).toHaveText('The sizing was stopped, and no size was changed.');
  await expect(go).toHaveText('Size it');
  await expect(field(page, 'Diameter')).toHaveValue('0.375');
  // The page's own run of the model goes on to its end.
  await expect(page.locator('#running')).toBeHidden({ timeout: 90_000 });
});

/**
 * A run of more than three seconds turns the runs after a change off, and a busy computer takes that long. A test that
 * waits for such a run ticks the box again first: that runs the model where the page had left it as it was.
 */
async function runsAgain(page: Page): Promise<void> {
  await page.locator('#auto').check();
}

test('finds the cheapest fix for the flooding: answers with a price, one of them in the model, and one step back', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  // Three searches, each with its engines to load: more than a test usually takes, and in Safari on a busy computer
  // more than the three minutes of a slow test.
  test.setTimeout(300_000);
  await open(page);
  await expect(verdict(page)).toHaveText('3 nodes flood');
  const go = page.locator('#find-fix');
  const status = page.locator('#fix-status');
  // The button under the nodes that flood goes to the tool, from the form of a pipe too.
  await page.selectOption('#find', { label: 'P1' });
  await expect(page.locator('.fix-tool')).toHaveCount(0);
  await page.locator('#to-fix').click();
  await expect(page.locator('.fix-tool legend')).toHaveText('The cheapest way to stop the flooding');
  await expect(go).toBeFocused();
  await expect(page.locator('.fix-tool legend')).toBeInViewport();
  // On a wide screen the form scrolls to it, and the page stays where it is. On a narrow one the form is down the
  // page.
  if (await page.locator('#tabs').isVisible()) expect(await page.evaluate(() => scrollY)).toBe(0);
  await expect(page.locator('#fix-margin')).toHaveValue('20');
  await expect(page.locator('#fix-tanks')).toBeChecked();
  // The peak at an outfall may rise as it will until a limit is typed, and a limit that is none is said to be none.
  const outfall = page.locator('#fix-outfall');
  await expect(outfall).toHaveValue('');
  await outfall.fill('a lot');
  await outfall.blur();
  await expect(page.locator('#fix-outfall-problem')).toHaveText('Between 0 and 500 percent, or empty for no limit.');
  await go.click();
  await expect(outfall).toBeFocused();
  await expect(go).toHaveText('Find the cheapest fix');
  await outfall.fill('');
  await outfall.blur();
  await expect(page.locator('#fix-outfall-problem')).toBeEmpty();

  // A price list that is none: the button opens the prices, sends the keyboard there, and SWMM is left alone.
  await page.locator('#fix-more summary').click();
  await expect(page.locator('#fix-prices')).toHaveValue(/^150 \d+\n200 \d+\n/);
  await page.locator('#fix-prices').fill('300 cheap');
  await page.locator('#fix-prices').blur();
  await expect(page.locator('#fix-prices-problem')).toHaveText('On each line a size and its price, such as 300 580.');
  await go.click();
  await expect(page.locator('#fix-prices')).toBeFocused();
  await expect(go).toHaveText('Find the cheapest fix');
  // The user's own prices stay in this browser, and only their sizes are used.
  await page.locator('#fix-prices').fill('450 800\n600 1100\n750 1400\n900 1700\n1200 2300');
  await page.locator('#fix-prices').blur();
  await expect(page.locator('#fix-prices-problem')).toBeEmpty();
  // A price is read as money is written, with a comma between its thousands, and words are no price.
  const tank = page.locator('#fix-tank');
  await tank.fill('a lot');
  await tank.blur();
  await expect(page.locator('#fix-tank-problem')).toHaveText('A price of 0 or more.');
  await tank.fill('$100,000');
  await tank.blur();
  await expect(page.locator('#fix-tank-problem')).toBeEmpty();
  await page.reload();
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await expect(page.locator('#fix-prices')).toHaveValue('450 800\n600 1100\n750 1400\n900 1700\n1200 2300');
  await expect(tank).toHaveValue('$100,000');

  // The search says how far it is, and the model stays as it is meanwhile. Stopped, it shows what it has.
  await go.click();
  await expect(go).toHaveText('Stop, and show what it has');
  await expect(page.locator('#fix-far')).toHaveText(/^[\d,]+ runs?, \d:\d\d left$/);
  await expect(status).toHaveText(/^The cheapest so far: \$[\d.,]+( million)?, .*(pipe|tank)s?\.$/, { timeout: 60_000 });
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await go.click();
  // It says whether more searching is worth the while, and the button goes on from what it has.
  const HELD = /^With 20% more rain, \d+ nodes flood as the model is, [\d,.]+ m³ in all\. (?:This|These) held, the cheapest of ([\d,]+) runs? of SWMM\. (?:It was still finding cheaper ones when it stopped: search on, and the answer may get cheaper\.|The last [\d,]+ runs? found nothing cheaper\.|The [\d,]+ runs? of this search found nothing cheaper\.|The search came to its end: it found nothing more to try\.)/;
  await expect(go).toHaveText('Search on for a cheaper one');
  await expect(status).toHaveText(HELD);
  const fix = page.locator('.fix').first();
  await expect(fix.locator('.fix-cost')).toHaveText(/^\$[\d.,]+( million)? \d+ (larger pipe|tank)/);
  // Searching on begins with the answers that are there: it ends no dearer, and its runs count on.
  const priceOf = async (): Promise<number> => {
    const [, amount = '', million] = /^\$([\d.,]+)( million)?/.exec(await fix.locator('.fix-cost').innerText()) ?? [];
    return Number(amount.replace(/,/g, '')) * (million ? 1e6 : 1);
  };
  const runsOf = async (): Promise<number> => Number((HELD.exec(await status.innerText())?.[1] ?? '').replace(/,/g, ''));
  const [price, ran] = [await priceOf(), await runsOf()];
  expect(price).toBeGreaterThan(0);
  expect(ran).toBeGreaterThan(0);
  await go.click();
  await expect(go).toHaveText('Stop, and show what it has');
  await expect(status).toHaveText(/^The cheapest so far: /, { timeout: 60_000 });
  // A press that is held for a second and more stops it too. The page says every second how far the search is, and
  // the button keeps its words meanwhile: Safari drops a press whose button was written anew under it.
  await go.scrollIntoViewIfNeeded();
  const under = (await go.boundingBox())!;
  await page.mouse.move(under.x + under.width / 2, under.y + under.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1500);
  await page.mouse.up();
  await expect(go).toHaveText('Search on for a cheaper one');
  await expect(status).toHaveText(HELD);
  expect(await priceOf()).toBeLessThanOrEqual(price);
  expect(await runsOf()).toBeGreaterThan(ran);
  await expect(fix).toContainText(/Holds with 20% more rain\. With 40% more rain, (it still holds|\d+ nodes? floods?, [\d,.]+ m³ in all)\./, { timeout: 30_000 });
  await expect(fix).toContainText('The peak at the outfalls');

  // One of them in the model: SWMM runs it, and nothing floods. The form says which one it is.
  await fix.getByRole('button', { name: 'Use this one' }).click();
  await expect(note(page)).toHaveText(/in the model now, for about \$[\d.,]+( million)?\. Undo takes (it|them) out again\.$/);
  await runsAgain(page);
  await expect(verdict(page)).toHaveText('Nothing floods', { timeout: 30_000 });
  await expect(page.locator('.fix').first()).toContainText('This one is in the model.');
  await expect(page.locator('#to-fix')).toBeHidden();
  await expect(go).toHaveText('Find the cheapest fix');
  // One step back for all of it, and the answers are still there.
  await page.click('#undo');
  await runsAgain(page);
  await expect(verdict(page)).toHaveText('3 nodes flood', { timeout: 30_000 });
  await expect(page.locator('.fix').first().getByRole('button', { name: 'Use this one' })).toBeVisible();
  await expect(go).toHaveText('Search on for a cheaper one');

  // With no room at the outfall and no tank to hold the water, no design holds: what no longer comes out of the nodes
  // gets to the creek. The page says how near the best one came, and the answers from before stay away.
  await page.locator('#fix-tanks').uncheck();
  await outfall.fill('0');
  await outfall.blur();
  await page.locator('#fix-minutes').fill('0.5');
  await page.locator('#fix-minutes').blur();
  await go.click();
  await expect(status).toHaveText(/No design held in [\d,]+ runs of SWMM\. Some kept every node from flooding, but in the best of them the peak at Creek rises by [\d.]+%, more than you allow/, { timeout: 60_000 });
  await expect(page.locator('.fix')).toHaveCount(0);
  await expect(go).toHaveText('Find the cheapest fix');
  // Another model is another question.
  await page.click('#new');
  await expect(page.locator('.fix')).toHaveCount(0);
});

/** What a page that counts its engines has more than another: see `countEngines`. */
type Counting = Window & { enginesNow: () => number[]; holdRuns: (after: number | null) => void; passRuns: () => void };

/**
 * SWMM runs in threads of its own. The page counts them where it makes one and where it ends one, each by a number
 * of its own, so a test knows at once which are left. It can also keep the orders for a run back, after so many more
 * of them: an engine that has none of its order never comes back with a result, unless the test passes on what was
 * kept back. Called before the page is opened.
 */
async function countEngines(page: Page): Promise<{ engines: () => Promise<number[]>; running: () => Promise<number>; hold: (after: number | null) => Promise<void>; pass: () => Promise<void> }> {
  await page.addInitScript(() => {
    const live = new Map<Worker, number>();
    const kept: (() => void)[] = [];
    let [made, left] = [0, Number.POSITIVE_INFINITY];
    class Counted extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        made += 1;
        live.set(this, made);
      }

      override terminate(): void {
        live.delete(this);
        super.terminate();
      }

      override postMessage(message: unknown, options?: Transferable[] | StructuredSerializeOptions): void {
        const post = (): void => super.postMessage(message, options as StructuredSerializeOptions);
        if (left <= 0) {
          kept.push(post);
          return;
        }
        left -= 1;
        post();
      }
    }
    const counting: Pick<Counting, 'enginesNow' | 'holdRuns' | 'passRuns'> = {
      enginesNow: () => [...live.values()],
      holdRuns: (after) => { left = after ?? Number.POSITIVE_INFINITY; },
      // An engine that was ended meanwhile takes no order any more.
      passRuns: () => { for (const post of kept.splice(0)) post(); },
    };
    Object.assign(window, { Worker: Counted }, counting);
  });
  const engines = (): Promise<number[]> => page.evaluate(() => (window as unknown as Counting).enginesNow());
  return {
    engines,
    running: async () => (await engines()).length,
    hold: (after) => page.evaluate((so) => (window as unknown as Counting).holdRuns(so), after),
    pass: () => page.evaluate(() => (window as unknown as Counting).passRuns()),
  };
}

/** Three pipes ticked in the table and taken together: another question for the search than the whole model. */
async function threeTogether(page: Page): Promise<void> {
  await openTable(page);
  // The table takes a kind that is chosen for a new one, and starts without ticks: the kind is chosen once.
  if (await page.locator('#sheet-kind').inputValue() !== 'conduit') await page.selectOption('#sheet-kind', 'conduit');
  for (const id of ['P1', 'P2', 'P3']) await page.locator('#sheet').getByLabel(`Tick ${id}`, { exact: true }).check();
  await page.locator('#sheet-on-map').click();
  await expect(page.locator('#props-title')).toHaveText('3 parts together');
  await expect(page.locator('.fix-tool')).toContainText('for the 3 round pipes taken together');
}

test('ends a search for the cheapest fix when the model changes, and shows what it found to the pipes that it was asked of', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  // Several searches and a model that changes under them: as long as the test above.
  test.setTimeout(300_000);
  const { engines, running, hold } = await countEngines(page);
  await open(page);
  const [go, status, fixes] = [page.locator('#find-fix'), page.locator('#fix-status'), page.locator('.fix')];
  // The page has no engine while nothing runs.
  await expect.poll(running).toBe(0);
  await page.locator('#to-fix').click();
  await expect(go).toBeFocused();
  await go.click();
  await expect(status).toHaveText(/^The cheapest so far: /, { timeout: 60_000 });
  expect(await running()).toBeGreaterThan(0);
  // A pipe gets another roughness while SWMM searches. The search was of the model as it was, so it ends by itself
  // while the form of the pipe is on the page and none of the search: its engines are gone before the form of the
  // model is looked at again, and that form says why.
  await page.selectOption('#find', { label: 'P1' });
  await type(page, 'Roughness (Manning’s n)', '0.014');
  await expect.poll(running, { timeout: 30_000 }).toBe(0);
  await page.selectOption('#find', '');
  await expect(status).toHaveText('The model changed while SWMM was searching, so the search stopped. What it had found is shown again when Undo or Redo takes the model back to what it was.', { timeout: 30_000 });
  await expect(go).toHaveText('Find the cheapest fix');
  await expect(page.locator('#fix-far')).toBeEmpty();
  await expect(fixes).toHaveCount(0);
  // Undone, the model is the one that was searched, and its answers are there to go on from.
  await page.click('#undo');
  await expect(go).toHaveText('Search on for a cheaper one');
  await expect(status).toHaveText(/held, the cheapest of [\d,]+ runs? of SWMM\./);
  await expect(fixes.first().getByRole('button', { name: 'Use this one' })).toBeVisible();

  // Whoever is on the button of an answer stays there while SWMM looks what more rain does to it.
  await go.click();
  await expect(status).toHaveText(/^The cheapest so far: /, { timeout: 60_000 });
  await go.click();
  const use = fixes.first().getByRole('button', { name: 'Use this one' });
  await use.focus();
  await expect(fixes.first()).toContainText(/With 40% more rain, (it still holds|\d+ nodes? floods?)/, { timeout: 60_000 });
  await expect(use).toBeFocused();

  // Three pipes taken together are another question: their form has none of the answers for all the pipes, and says
  // where those are.
  const ELSEWHERE = 'The last search was of the whole model, and what it came to is shown in the form of the model.';
  await threeTogether(page);
  await expect(go).toHaveText('Find the cheapest fix');
  await expect(status).toHaveText(ELSEWHERE);
  await expect(fixes).toHaveCount(0);
  // Back at the whole model, what was found for it is there again.
  await page.selectOption('#find', '');
  await expect(page.locator('#props-title')).toHaveText('The model');
  await expect(go).toHaveText('Search on for a cheaper one');
  await expect(fixes.first()).toBeVisible();
  // While SWMM searches the whole model, the form of the three pipes says whose search it is, and can stop it. What
  // the search has is shown where it was asked for.
  await go.click();
  await expect(go).toHaveText('Stop, and show what it has');
  await threeTogether(page);
  await expect(go).toHaveText('Stop the search');
  await expect(status).toHaveText(/^A search of the whole model is under way\. /);
  await go.click();
  await expect(go).toHaveText('Find the cheapest fix');
  await expect(status).toHaveText(ELSEWHERE);
  await expect(fixes).toHaveCount(0);
  await page.selectOption('#find', '');
  await expect(go).toHaveText('Search on for a cheaper one');
  await expect(fixes.first()).toBeVisible();

  // The pipe gets its other roughness again, and that model is searched. Stopped, it has an answer that SWMM looks at
  // under more rain, with engines of their own, and those have none of their orders here: they are still at it when
  // the search goes on, with its own engines.
  await page.click('#redo');
  await expect(go).toHaveText('Find the cheapest fix');
  await runsAgain(page);
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/, { timeout: 30_000 });
  await expect.poll(running, { timeout: 30_000 }).toBe(0);
  await go.click();
  await expect(status).toHaveText(/^The cheapest so far: /, { timeout: 60_000 });
  await hold(0);
  await go.click();
  await expect(go).toHaveText('Search on for a cheaper one');
  await expect(fixes.first()).toContainText('SWMM is looking what more rain does…');
  await expect.poll(running).toBeGreaterThan(0);
  const looking = await engines();
  await go.click();
  await expect(go).toHaveText('Stop, and show what it has');
  await expect.poll(running).toBeGreaterThan(looking.length);
  const searching = (await engines()).filter((one) => !looking.includes(one));
  // An empty model takes the place of this one. The search goes with its model, and so does the look at its answers:
  // none of their engines is left when the press is over, and nothing runs for a model that is empty.
  const left = await page.evaluate(() => {
    document.getElementById('new')?.click();
    return (window as unknown as Counting).enginesNow();
  });
  expect(left.filter((one) => searching.includes(one))).toEqual([]);
  expect(left.filter((one) => looking.includes(one))).toEqual([]);
  expect(left).toEqual([]);
  await expect(page.locator('.fix-tool')).toHaveCount(0);
});

test('keeps the answers of the cheapest fix when a search after them comes to nothing, or the model changes under it', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  test.slow();
  const { running, hold } = await countEngines(page);
  await open(page);
  const [go, status, fixes] = [page.locator('#find-fix'), page.locator('#fix-status'), page.locator('.fix')];
  // A search that is stopped as soon as it has a design that holds: the searches after it go on from its answers.
  await page.locator('#to-fix').click();
  await go.click();
  await expect(status).toHaveText(/^The cheapest so far: /, { timeout: 60_000 });
  await go.click();
  await expect(go).toHaveText('Search on for a cheaper one');

  // A search that goes on is stopped when SWMM has run the model as it is and nothing after it. It has not run the
  // answers again, and they are answers still: they stay as they are, and the one run counts on.
  const HELD = /held, the cheapest of ([\d,]+) runs? of SWMM\./;
  const cost = fixes.first().locator('.fix-cost');
  await expect(fixes.first()).toContainText(/With 40% more rain, (it still holds|\d+ nodes? floods?)/, { timeout: 60_000 });
  await expect.poll(running, { timeout: 30_000 }).toBe(0);
  const ran = Number((HELD.exec(await status.innerText())?.[1] ?? '').replace(/,/g, ''));
  const [shown, price] = [await fixes.count(), await cost.innerText()];
  expect(ran).toBeGreaterThan(0);
  await hold(1);
  await go.click();
  await expect(page.locator('#fix-far')).toHaveText(/^1 run, /, { timeout: 30_000 });
  await go.click();
  await expect(go).toHaveText('Search on for a cheaper one');
  await expect(status).toHaveText(new RegExp(`held, the cheapest of ${(ran + 1).toLocaleString('en-US')} runs of SWMM\\. The 1 run of this search found nothing cheaper\\.`));
  await expect(fixes).toHaveCount(shown);
  await expect(cost).toHaveText(price);
  await expect(fixes.first()).toContainText(/With 40% more rain, (it still holds|\d+ nodes? floods?)/);
  // The model changes under a search that has run so much and no more: the orders after those are lost with the
  // engines that they are given to, so the search has not said what it came to when a pipe gets another roughness.
  // The form of the changed model says why the search stopped, and that the answers from before come back: the
  // search has none of its own. After Undo they stand as they stood, with nothing said beside them. The page runs
  // the changed model by itself, and the one that Undo brings back, while its box for that is ticked: the test sees
  // to the box and waits for each of those runs, so that neither loses its order to a hold that comes after.
  const [desk, margin] = [page.locator('#desk'), page.locator('#fix-margin')];
  const changedUnder = async (orders: number, runs: number): Promise<void> => {
    await hold(orders);
    await go.click();
    await expect(page.locator('#fix-far')).toHaveText(new RegExp(`^${orders} runs?, `), { timeout: 30_000 });
    await hold(null);
    await page.selectOption('#find', { label: 'P1' });
    await type(page, 'Roughness (Manning’s n)', '0.014');
    await runsAgain(page);
    await expect(desk).not.toHaveClass(/is-stale/, { timeout: 30_000 });
    await expect.poll(running, { timeout: 30_000 }).toBe(0);
    await page.selectOption('#find', '');
    await expect(status).toHaveText('The model changed while SWMM was searching, so the search stopped. The answers from before are shown again when Undo or Redo takes the model back to what it was.', { timeout: 30_000 });
    await page.click('#undo');
    await expect(go).toHaveText('Search on for a cheaper one');
    await expect(status).toHaveText(new RegExp(`held, the cheapest of ${runs.toLocaleString('en-US')} runs of SWMM\\. The 1 run of this search found nothing cheaper\\.`));
    await expect(status).not.toContainText('A search after that');
    await expect(fixes).toHaveCount(shown);
    await expect(cost).toHaveText(price);
    await runsAgain(page);
    await expect(desk).not.toHaveClass(/is-stale/, { timeout: 30_000 });
    await expect.poll(running, { timeout: 30_000 }).toBe(0);
  };
  // The same question once more, with the model as it is run and nothing after it. That run found nothing cheaper,
  // and it counts on with the answers.
  await changedUnder(1, ran + 2);
  // And another question, which leaves them too. 150% more rain is more than any of the answers holds: SWMM runs the
  // model as it is and each of the answers again, so the search has its verdict on them when the model changes. With
  // no answer of its own by then, it takes none away.
  await margin.fill('150');
  await margin.blur();
  await changedUnder(1 + shown, ran + 2);
  await margin.fill('20');
  await margin.blur();
  // One that SWMM does not get through a single run of leaves them as well, and the page says what became of it.
  await hold(0);
  await go.click();
  await expect(go).toHaveText('Stop, and show what it has');
  await go.click();
  await expect(go).toHaveText('Search on for a cheaper one');
  await expect(status).toHaveText(/ runs of SWMM\. .* A search after that came to nothing\. SWMM did not get through one run of the model in that time\. Give it more minutes\.$/);
  await expect(fixes).toHaveCount(shown);
  // So does a search of other pipes that comes to nothing: it says so in its own form, and the answers for the whole
  // model are still in the form of the model.
  await threeTogether(page);
  await go.click();
  await expect(go).toHaveText('Stop, and show what it has');
  await go.click();
  await expect(go).toHaveText('Find the cheapest fix');
  await expect(status).toHaveText('SWMM did not get through one run of the model in that time. Give it more minutes.');
  await page.selectOption('#find', '');
  await expect(go).toHaveText('Search on for a cheaper one');
  await expect(fixes).toHaveCount(shown);
  await expect(cost).toHaveText(price);
  await hold(null);
  // Nothing of all those searches is left running.
  await expect.poll(running, { timeout: 30_000 }).toBe(0);
});

test('looks closer at a stretch of the run in the chart: by the keyboard, by its buttons, by a pull of the mouse, and back', { tag: '@engines' }, async ({ page }, testInfo) => {
  await open(page);
  await tab(page, 'chart');
  const chart = page.locator('#chart');
  await chart.scrollIntoViewIfNeeded();
  const reading = page.locator('#reading');
  const [closer, wider, earlier, later, whole] = ['closer', 'wider', 'earlier', 'later', 'whole'].map((id) => page.locator(`#chart-${id}`)) as [Locator, Locator, Locator, Locator, Locator];
  const alone = async (): Promise<void> => {
    await expect(closer).toBeEnabled();
    for (const button of [wider, earlier, later, whole]) await expect(button).toBeDisabled();
    await expect(reading).not.toContainText('The chart shows');
  };
  // The pointer at a share of the chart's width, or off the chart. The page may have scrolled since the last time.
  const over = async (share: number): Promise<void> => {
    const box = (await chart.boundingBox())!;
    await page.mouse.move(box.x + 2 + (box.width - 4) * share, box.y + box.height / 2);
  };
  const off = async (): Promise<void> => {
    const box = (await chart.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y - 30);
  };
  // The whole run at first: there is nothing wider and nowhere to go.
  await alone();

  // The example reports every two minutes, from 00:02 to 06:00. Plus looks closer about the time that is read: the
  // last one here, so the second half of the run is left.
  await chart.locator('svg').focus();
  await page.keyboard.press('End');
  await expect(reading).toContainText('06:00');
  await page.keyboard.press('+');
  await page.keyboard.press('Escape');
  await expect(reading).toContainText('The chart shows Jul 1, 03:00 to 06:00.');
  await expect(later).toBeDisabled();
  for (const button of [closer, wider, earlier, whole]) await expect(button).toBeEnabled();
  // The picture is of that stretch: the pointer reads its first time at the left edge and its last at the right one,
  // and the middle of the stretch between them.
  await over(0);
  await expect(reading).toContainText('Jul 1, 03:00');
  await over(1);
  await expect(reading).toContainText('Jul 1, 06:00');
  await over(0.56);
  await expect(reading).toHaveText(/^Jul 1, 04:[2-5]\d:/);
  await off();

  // Earlier by half of it, and later again. A button that can do no more hands the keyboard on.
  await earlier.click();
  await off();
  await expect(reading).toContainText('The chart shows Jul 1, 01:30 to 04:30.');
  await expect(later).toBeEnabled();
  await later.focus();
  await page.keyboard.press('Enter');
  await expect(reading).toContainText('The chart shows Jul 1, 03:00 to 06:00.');
  await expect(later).toBeDisabled();
  await expect(earlier).toBeFocused();
  // Twice as much is the whole run again.
  await wider.focus();
  await page.keyboard.press('Enter');
  await alone();
  await expect(closer).toBeFocused();

  // From the first time, twice closer; the stretch follows the time that the arrows read; 0 is all of it.
  await chart.locator('svg').focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('+');
  await page.keyboard.press('+');
  await page.keyboard.press('ArrowRight');
  await expect(reading).toContainText('Jul 1, 00:04');
  await page.keyboard.press('Escape');
  await expect(reading).toContainText('The chart shows Jul 1, 00:02 to 01:32.');
  await page.keyboard.press('End');
  await expect(reading).toContainText('Jul 1, 06:00');
  await page.keyboard.press('Escape');
  await expect(reading).toContainText('The chart shows Jul 1, 04:30 to 06:00.');
  // Another run of the same model keeps the closer look: that is what it is for.
  await page.selectOption('#find', { label: 'MH1' });
  await type(page, 'Depth to the rim', '2.6');
  await expect(page.locator('#loaded')).toContainText('kept in this browser');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await tab(page, 'chart');
  await expect(reading).toContainText('The chart shows Jul 1, 04:30 to 06:00.');
  await chart.locator('svg').focus();
  await page.keyboard.press('0');
  await alone();

  // A pull of the mouse across the chart takes the stretch under it, and is no click on a time.
  await chart.scrollIntoViewIfNeeded();
  const at = (await chart.boundingBox())!;
  await page.mouse.move(at.x + at.width * 0.3, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(at.x + at.width * 0.45, at.y + at.height / 2, { steps: 4 });
  await expect(chart.locator('svg .band')).not.toHaveAttribute('width', '0');
  await page.mouse.move(at.x + at.width * 0.6, at.y + at.height / 2, { steps: 4 });
  await page.mouse.up();
  await page.mouse.move(at.x + at.width / 2, at.y - 30);
  await expect(reading).toHaveText(/The chart shows Jul 1, 0[12]:\d\d to 0[34]:\d\d\./);
  await expect(whole).toBeEnabled();
  await expect(chart.locator('svg .band')).toHaveAttribute('width', '0');
  // Twice the mouse button is the whole run.
  await chart.dblclick();
  await page.mouse.move(at.x + at.width / 2, at.y - 30);
  await alone();
  // Ctrl and the wheel look closer about the time under the pointer. A phone has no wheel.
  if (testInfo.project.name !== 'iphone') {
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -120);
    await page.keyboard.up('Control');
    await expect(whole).toBeEnabled();
    await page.mouse.move(at.x + at.width / 2, at.y - 30);
    await expect(reading).toHaveText(/The chart shows Jul 1, 01:\d\d to 04:\d\d\./);
    await whole.click();
    await alone();
  }
  // Nothing runs off the page with the buttons there.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('adds a unit hydrograph, has a node take water by it, and sees the rain leak into the sewer', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  await open(page);
  const menu = page.locator('#data-show');
  const frame = page.locator('#hydrographs');
  const name = frame.locator('[data-field="name"]');
  const wrong = frame.locator('.table-problem');
  const uses = frame.locator('.table-uses');
  const sum = frame.locator('.uh-sum');
  const month = frame.locator('#hydrograph-month');
  const said = frame.locator('#hydrograph-month-hint');
  const box = (which: string) => frame.locator(`#uh-${which}`);
  const typed = async (control: Locator, value: string): Promise<void> => {
    await control.fill(value);
    await control.press('Enter');
  };

  // Without a unit hydrograph the form of a node says nothing of rain that leaks in.
  await page.selectOption('#find', { label: 'MH1' });
  await expect(field(page, 'Invert elevation')).toHaveValue('103.00');
  await expect(field(page, 'By the unit hydrograph')).toHaveCount(0);

  await tab(page, 'data');
  await menu.selectOption('hydrograph');
  await expect(menu.locator('option:checked')).toHaveText('Unit hydrographs (0)');
  await expect(page.locator('#hydrographs-note')).toHaveText('The model has no unit hydrographs yet.');
  await page.click('#hydrograph-add');
  await expect(name).toHaveValue('UH1');
  await expect(name).toBeFocused();
  await expect(menu.locator('option:checked')).toHaveText('Unit hydrographs (1)');
  await expect(uses).toContainText('No node takes water by it yet');
  await expect(frame.locator('#hydrograph-gauge')).toHaveValue('Gauge');
  // Three responses of a hundredth of the rain each, and each says when it ends: T × (1 + K).
  await expect(sum).toHaveText('Between them the responses bring 3% of the rain on the area into the sewer.');
  await expect(box('short-r')).toHaveValue('0.01');
  await expect(page.locator('#uh-short-k-hint')).toHaveText('It ends 3 h after its rain.');
  await expect(page.locator('#uh-long-k-hint')).toHaveText('It ends 48 h after its rain.');
  // More than all of the rain is what SWMM stops at, so the page does not take it.
  await typed(box('short-r'), '1,2');
  await expect(wrong).toHaveText('Its responses bring 1.22 of the rain between them, and SWMM stops above 1.01.');
  await expect(box('short-r')).toHaveAttribute('aria-invalid', 'true');
  await typed(box('short-r'), '0,05');
  await expect(wrong).toBeEmpty();
  await expect(box('short-r')).toHaveValue('0.05');
  await expect(sum).toContainText('bring 7% of the rain');
  // An empty share takes a response out.
  await typed(box('long-r'), '');
  await expect(box('long-t')).toHaveValue('');
  await expect(sum).toContainText('bring 6% of the rain');
  await typed(name, 'Joints');
  await expect(page.locator('#hydrograph-pick')).toHaveValue('Joints');
  await expect(note(page)).toHaveText('UH1 is now Joints, at the nodes that take water by it too.');

  // July, the month of the storm, gets numbers of its own with the first one typed.
  await month.selectOption('6');
  await expect(said).toHaveText('July has the numbers of all months. A number typed here gives it its own.');
  await expect(box('short-r')).toHaveValue('0.05');
  await typed(box('short-r'), '0,1');
  await expect(said).toHaveText('July has numbers of its own.');
  await expect(box('short-r')).toHaveValue('0.1');
  await expect(sum).toHaveText('Between them the responses bring 11% of the rain on the area into the sewer in July.');
  await month.selectOption('');
  await expect(box('short-r')).toHaveValue('0.05');
  await expect(said).toHaveText('July has numbers of its own.');
  expect((await new AxeBuilder({ page }).include('#data-part').analyze()).violations.map(({ id }) => id)).toEqual([]);
  // Nothing takes water by it yet, and the audit says so.
  await tab(page, 'audit');
  await expect(page.locator('#audit .audit-kind[data-kind="unused"]')).toContainText('No node takes water by the unit hydrograph Joints.');

  // MH1 takes water by it, from the rain on twenty hectares.
  await page.selectOption('#find', { label: 'MH1' });
  await field(page, 'By the unit hydrograph').selectOption('Joints');
  await expect(field(page, 'From the rain on')).toHaveValue('0');
  await type(page, 'From the rain on', '-2');
  await expect(page.locator('#f-leak-area-problem')).toHaveText('An area is not below 0.');
  await type(page, 'From the rain on', '20');
  await expect(page.locator('#f-leak-area-problem')).toBeEmpty();
  await expect(field(page, 'From the rain on')).toHaveValue('20');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(verdict(page)).toHaveText(/flood/);
  expect((await new AxeBuilder({ page }).include('#props').analyze()).violations.map(({ id }) => id)).toEqual([]);
  // The whole model says what leaked in, and SWMM's report has the same share: the short answer of July, all of it
  // within the run, and what the medium one brought before the run ended.
  await page.selectOption('#find', { label: 'The whole model' });
  await tab(page, 'chart');
  await expect(fact(page, 'Leaked into the sewers')).toHaveText(/^[\d,.]+ m³, (9\.9|1\d(\.\d)?)% of the rain there$/);
  await openReport(page);
  const share = Number(/RDII Ratio \.+\s+([\d.]+)/.exec(await page.locator('#report').textContent() ?? '')?.[1]);
  expect(share).toBeGreaterThan(0.099);
  expect(share).toBeLessThan(0.111);

  // The unit hydrograph stays while a node takes water by it.
  await tab(page, 'data');
  await expect(uses).toHaveText('MH1 takes water by it, from the rain on 20 ha.');
  await page.getByRole('button', { name: 'Remove the unit hydrograph Joints' }).click();
  await expect(wrong).toHaveText('MH1 takes water by Joints. Take it off it first, in the form of the node.');
  // July like the other months again.
  await month.selectOption('6');
  await frame.getByRole('button', { name: 'Give July the numbers of all months' }).click();
  await expect(said).toHaveText('July has the numbers of all months. A number typed here gives it its own.');
  await expect(month).toBeFocused();
  await expect(box('short-r')).toHaveValue('0.05');

  // Off it again, and it can go.
  await page.selectOption('#find', { label: 'MH1' });
  await field(page, 'By the unit hydrograph').selectOption('');
  await expect(field(page, 'From the rain on')).toHaveCount(0);
  await tab(page, 'data');
  await expect(uses).toContainText('No node takes water by it yet');
  await page.getByRole('button', { name: 'Remove the unit hydrograph Joints' }).click();
  await expect(menu.locator('option:checked')).toHaveText('Unit hydrographs (0)');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await expect(page.locator('#chart-part')).not.toContainText('Leaked into the sewers');
});

test('keeps the lines of a loose file, and says of its unit hydrographs what SWMM does without a word', async ({ page, quiet: _quiet }) => {
  await open(page);
  const frame = page.locator('#hydrographs');
  const button = (name: string) => frame.getByRole('button', { name, exact: true });
  const [wrong, sum, month, gauge, share] = [frame.locator('.table-problem'), frame.locator('.uh-sum'), frame.locator('#hydrograph-month'), frame.locator('#hydrograph-gauge'), frame.locator('#uh-short-r')];
  // Unit hydrographs above the rain gauges, one on a gauge that nothing else uses, with numbers for July alone and a line
  // that is short of a word. The outfall takes water by it.
  const loose = EXAMPLE.replace('[RAINGAGES]\n', `[HYDROGRAPHS]
Leaky  Second  ; by the school
; after the wet spring
Leaky  JUL  SHORT  0.004  0.5  1  2  0  0  ; metered in 2019
Leaky  FEB  LONG   0.01  5
Lone   JUL  SHORT  0.01  0.5  1

[RDII]
Creek  Leaky  100  ; hectares

[RAINGAGES]
`).replace(/\n(Gauge +INTENSITY.*)\n/, '\n$1\nSecond  INTENSITY  0:10  1.0  TIMESERIES  Twos\n').replace(/\n(Storm +0:00)/, '\nTwos 0:00 0\nTwos 0:10 40\nTwos 0:20 20\nTwos 0:30 0\n$1');
  await page.setInputFiles('#files', { name: 'loose.inp', mimeType: 'text/plain', buffer: Buffer.from(loose) });
  await tab(page, 'data');
  await page.locator('#data-show').selectOption('hydrograph');
  await expect(frame.locator('.table-uses')).toHaveText('Creek takes water by it, from the rain on 100 ha.');
  await expect(wrong).toHaveText('One of its lines has 5 words, and SWMM needs 6.');

  // SWMM would have the rain of that gauge stand still. The page moves the section, and the short line stays where it is.
  const hint = frame.locator('#hydrograph-gauge-hint');
  await expect(hint).toHaveText('The file has the unit hydrographs above the rain gauges, and SWMM forgets at the line of Second that one of them uses it: with nothing else that uses Second, its rain stands still all through the run.');
  await button('Have SWMM follow the rain of Second').click();
  await expect(note(page)).toHaveText('SWMM follows the rain of Second now.');
  await expect(hint).toHaveCount(0);
  await expect(button('Have SWMM follow the rain of Second')).toHaveCount(0);
  await expect(gauge).toBeFocused();
  await expect(wrong).toHaveText('One of its lines has 5 words, and SWMM needs 6.');
  await button('Take out the line that SWMM cannot read').click();
  await expect(wrong).toBeEmpty();
  await expect(button('Take out the line that SWMM cannot read')).toHaveCount(0);

  // The numbers are for July alone, and the share is of what is left after the first two millimetres.
  await expect(sum).toHaveText('No response brings any rain in outside July.');
  await month.selectOption('6');
  await expect(sum).toHaveText('Between them the responses bring 0.4% of the rain on the area into the sewer in July, counted after the rain that is lost first.');
  await frame.locator('#uh-short-k').fill('-1');
  await frame.locator('#uh-short-k').press('Enter');
  await expect(wrong).toHaveText('A response does not fall for less than no time: K is not below 0.');
  await share.fill('0.005');
  await share.press('Enter');
  await expect(sum).toContainText('bring 0.5% of the rain');
  expect((await new AxeBuilder({ page }).include('#data-part').analyze()).violations.map(({ id }) => id)).toEqual([]);
  // Less than one percent is not none: ten millimetres of rain, two of them lost, and a two hundredth of the rest.
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await page.selectOption('#find', { label: 'The whole model' });
  await tab(page, 'chart');
  await expect(fact(page, 'Leaked into the sewers')).toHaveText(/^40 m³, 0\.4% of the rain there$/);

  // What is refused leaves the keyboard where it is, and does not send it off at the next change.
  await tab(page, 'data');
  await frame.locator('#hydrograph-pick').selectOption('Lone');
  await month.selectOption('6');
  await button('Give July the numbers of all months').click();
  await expect(wrong).toHaveText('That would leave nothing of it. Remove it instead.');
  await share.fill('0.02');
  await share.press('Enter');
  await expect(sum).toHaveText('Between them the responses bring 2% of the rain on the area into the sewer in July.');
  await expect(month).not.toBeFocused();
  // One that is as short as the steps of the run brings something else than its R.
  const hours = frame.locator('#uh-short-t');
  await hours.fill('0.02');
  await hours.press('Enter');
  await expect(sum).toHaveText('Between them the responses bring 1.94% of the rain on the area into the sewer in July. Their R says 2%, but SWMM adds the responses up in steps of 0:01 (hours and minutes), which is rough for one this short.');
  await hours.fill('0.5');
  await hours.press('Enter');
  await expect(sum).toHaveText('Between them the responses bring 2% of the rain on the area into the sewer in July.');

  // The file has every other line as it was, with its comments.
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save-model')]);
  const saved = readFileSync(await download.path(), 'utf8');
  const [before, after] = [loose.split('\n'), saved.split('\n')];
  expect(before.filter((line) => !after.includes(line))).toEqual(['Leaky  JUL  SHORT  0.004  0.5  1  2  0  0  ; metered in 2019', 'Leaky  FEB  LONG   0.01  5', 'Lone   JUL  SHORT  0.01  0.5  1']);
  expect(after.filter((line) => !before.includes(line)).map((line) => line.replace(/ +/g, ' '))).toEqual(['Leaky JUL SHORT 0.005 0.5 1 2 0 0 ; metered in 2019', 'Lone JUL SHORT 0.02 0.5 1']);
  expect(saved.indexOf('[HYDROGRAPHS]')).toBeGreaterThan(saved.indexOf('[RAINGAGES]'));

  // The gauge goes, and the page says who answered to its rain. The outfall has the way off the unit hydrograph.
  await page.selectOption('#find', { label: 'Second' });
  await page.click('#delete');
  await expect(note(page)).toHaveText('Rain gauge Second is gone. The unit hydrograph Leaky answered to that rain and needs another gauge, from the Data tab. Undo brings it back.');
  await page.selectOption('#find', { label: 'Creek' });
  await expect(field(page, 'By the unit hydrograph')).toHaveValue('Leaky');
  await expect(field(page, 'From the rain on')).toHaveValue('100');
  await field(page, 'By the unit hydrograph').selectOption('');
  await expect(field(page, 'From the rain on')).toHaveCount(0);
});

test('says of the series and the gauges of a loose file how SWMM reads them, and what it stops at', async ({ page, quiet: _quiet }) => {
  await open(page);
  // The first gauge has a series with the day before the month. The second has a longer time between its readings than the
  // storm has, and the air follows that storm as well. The unit hydrograph names no gauge.
  const loose = EXAMPLE.replace(/\n(Gauge +INTENSITY +)0:10(.*)\n/, '\nOld  INTENSITY  1:00  1.0  TIMESERIES  Spring\n$10:20$2\n').replace(/\n(Storm +0:00)/, '\nSpring  13/07/2026  5\nSpring  20/07/2026  8\n$1')
    .replace('\n[JUNCTIONS]\n', '\n[TEMPERATURE]\nTIMESERIES  Storm\n\n[HYDROGRAPHS]\nLeaky  All  Short  0.01  1  2\n\n[RDII]\nCreek  Leaky  100\n\n[JUNCTIONS]\n');
  await page.setInputFiles('#files', { name: 'loose.inp', mimeType: 'text/plain', buffer: Buffer.from(loose) });
  await expect(verdict(page)).toHaveText('SWMM stopped at an error');
  await tab(page, 'audit');
  const lines = (kind: string): Locator => page.locator(`#audit .audit-kind[data-kind="${kind}"] li > span`);
  await expect(lines('stops')).toHaveText([
    'The time series Storm is the rain of Gauge, and the air temperature as well. SWMM stops when the series of a rain gauge in use is anything else.',
    'Gauge has 0:20 between its readings, and those of Storm come 0:10 apart. SWMM stops when the time of the gauge is the longer one.',
  ]);
  await expect(lines('wrong')).toHaveText([
    'Time series Spring: SWMM takes 13/07/2026 for a time of 13 hours. It is no date there: the month comes first, as in 07/01/2026.',
    'Unit hydrograph Leaky: No line says which rain gauge it answers to. SWMM takes Old then, the first of the model, and does not count that as a use of it: with nothing else that uses Old, its rain stands still all through the run. The Data tab has a button for it.',
  ]);

  // The form of the gauge says it too, until the time is that of its series.
  await page.getByRole('button', { name: 'Gauge, show it on the map' }).first().click();
  const interval = page.locator('#f-gage-interval-hint');
  await expect(interval).toContainText('Gauge has 0:20 between its readings');
  await type(page, 'Time between readings', '0:10');
  await expect(interval).toHaveText('Hours and minutes, such as 0:10.');
  // The air lets go of the storm, and SWMM runs.
  await tab(page, 'data');
  await page.locator('#data-show').selectOption('snowpack');
  const air = page.locator('#air-series');
  await expect(air.locator('option')).toHaveText(['Nothing: 21 °C all through', 'Storm, which is the rain of Gauge as well']);
  await expect(page.locator('#air-series-hint')).toContainText('SWMM stops when the series of a rain gauge in use is anything else as well. Pick another, or make one under Time series in the menu above.');
  await air.selectOption('');
  await expect(verdict(page)).toHaveText('3 nodes flood');
  await page.locator('#data-show').selectOption('series');
  await page.locator('#table-pick').selectOption('Spring');
  await expect(page.locator('#tables .table-problem')).toHaveText('SWMM takes 13/07/2026 for a time of 13 hours. It is no date there: the month comes first, as in 07/01/2026.');
  expect((await new AxeBuilder({ page }).include('#data-part').analyze()).violations.map(({ id }) => id)).toEqual([]);

  // Without its first gauge the model has another first one, and that is what the unit hydrograph answers to.
  await page.selectOption('#find', { label: 'Old' });
  await page.click('#delete');
  await expect(note(page)).toHaveText('Rain gauge Old is gone. The unit hydrograph Leaky names no gauge, so SWMM takes the rain of Gauge now, which is the first. Undo brings it back.');

  // Rain from a file every five minutes, under a wet step of fifteen: SWMM sees one reading in three for this. A step of five has them all.
  const filed = EXAMPLE.replace(/\n(Gauge +)INTENSITY.*\n/, '\n$1VOLUME  0:05  1.0  FILE  "rain.dat"  STA  MM\nRoof  INTENSITY  1:00  1.0  TIMESERIES  Storm\n').replace(/\nWET_STEP.*\n/, '\nWET_STEP  00:15:00\n')
    .replace('\n[JUNCTIONS]\n', '\n[HYDROGRAPHS]\nLeaky  Gauge\nLeaky  All  Short  0.01  1  2\n\n[RDII]\nCreek  Leaky  100\n\n[JUNCTIONS]\n');
  await page.setInputFiles('#files', [
    { name: 'filed.inp', mimeType: 'text/plain', buffer: Buffer.from(filed) },
    { name: 'rain.dat', mimeType: 'text/plain', buffer: Buffer.from('STA 2026 7 1 0 5 6\nSTA 2026 7 1 0 10 3\nSTA 2026 7 1 0 15 0\n') },
  ]);
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  const looks = 'For a unit hydrograph SWMM looks at the rain of Gauge once in every 0:15 (hours and minutes), which is the runoff step in rain. By the line of Gauge its readings are 0:05 apart, so a reading is passed over or counts for longer than it lasts, by when it falls. A step of 0:05 would fit.';
  await tab(page, 'audit');
  await expect(lines('wrong')).toHaveText([looks]);
  await page.getByRole('button', { name: 'Gauge, show it on the map' }).click();
  await expect(page.locator('#props-title')).toHaveText('Rain gauge Gauge');
  await tab(page, 'data');
  await page.locator('#data-show').selectOption('hydrograph');
  const sum = page.locator('#hydrographs .uh-sum');
  await expect(sum).toHaveText(`Between them the responses bring about 1% of the rain on the area into the sewer. ${looks}`);
  // The gauge says something else, and so does the card beside it.
  await type(page, 'Time between readings', '0:15');
  await expect(sum).toHaveText('Between them the responses bring 1% of the rain on the area into the sewer.');
  await type(page, 'Time between readings', '0:05');
  await expect(sum).toContainText(looks);
  await page.selectOption('#find', { label: 'The whole model' });
  await type(page, 'Runoff step in rain', '0:05');
  await expect(sum).toHaveText('Between them the responses bring 1% of the rain on the area into the sewer.');
  // Why another gauge is refused is on the card until that gauge is mended. Then the card takes it.
  const heard = page.locator('#hydrograph-gauge');
  const refused = page.locator('#hydrographs .table-problem');
  await heard.selectOption('Roof');
  await expect(refused).toHaveText('SWMM would stop then. Roof has 1:00 between its readings, and those of Storm come 0:10 apart. SWMM stops when the time of the gauge is the longer one.');
  await expect(heard).toHaveValue('Gauge');
  await page.selectOption('#find', { label: 'Roof' });
  await type(page, 'Time between readings', '0:10');
  await expect(refused).toHaveText('');
  await heard.selectOption('Roof');
  await expect(heard).toHaveValue('Roof');
  await expect(refused).toHaveText('');
});

test('has the water evaporate at a steady rate, by the month and as a time series says', { tag: '@engines' }, async ({ page, quiet: _quiet }) => {
  await open(page);
  const way = () => field(page, 'Water evaporates');
  const fact = page.locator('#facts div').filter({ has: page.locator('dt', { hasText: 'Evaporated from the surface' }) }).locator('dd');
  const ran = async (): Promise<void> => {
    await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  };
  // A field of several lines takes what was typed when it is left.
  const lines = async (label: string, value: string): Promise<void> => {
    await field(page, label).fill(value);
    await field(page, label).blur();
  };
  const twelve = (july: string): string => Array.from({ length: 12 }, (_, month) => (month === 6 ? july : '10')).join('\n');

  await page.selectOption('#find', { label: 'The whole model' });
  await expect(page.locator('#props-title')).toHaveText('The model');
  await tab(page, 'chart');
  await expect(way()).toHaveValue('CONSTANT');
  await expect(field(page, 'Steady rate')).toHaveValue('0');
  await expect(field(page, 'While it rains')).toHaveValue('NO');
  await expect(fact).toHaveCount(0);

  // A steady ten millimetres a day, and the run says what the ground lost by it.
  await type(page, 'Steady rate', '10');
  await ran();
  await expect(fact).toHaveText(/^\d+(\.\d+)? mm$/);
  const steady = await fact.textContent() ?? '';

  // By the month: the twelve months start from the steady rate, so nothing changes yet.
  await way().selectOption('MONTHLY');
  await expect(field(page, 'Steady rate')).toHaveCount(0);
  await expect(field(page, 'Rate of each month')).toHaveValue(twelve('10'));
  await ran();
  await expect(fact).toHaveText(steady);
  await lines('Rate of each month', '1 2 3');
  await expect(page.locator('#f-evaporation-months-problem')).toHaveText('Twelve numbers, one for each month: there are 3.');
  // The storm of the model is on the first of July, and a July with none loses nothing.
  await lines('Rate of each month', '10 10 10 10 10 10 0 10 10 10 10 10');
  await expect(page.locator('#f-evaporation-months-problem')).toBeEmpty();
  await expect(field(page, 'Rate of each month')).toHaveValue(twelve('0'));
  await ran();
  await expect(fact).toHaveCount(0);

  // As a time series says. The only series of the model is its rain, so the evaporation gets one of its own.
  await way().selectOption('TIMESERIES');
  await expect(field(page, 'The time series')).toHaveValue('Evaporation');
  await expect(field(page, 'Readings of Evaporation')).toHaveValue('0:00  0');
  const hint = page.locator('#f-evaporation-table-hint');
  await expect(hint).toHaveText(/^One reading a line: the time and the rate in mm\/day, which holds until the next reading\..* or with none above counts from the start of the run\.$/);
  await lines('Readings of Evaporation', '0:00 10');
  await ran();
  await expect(fact).toHaveText(steady);
  // A time without a date counts from the start of the run: nothing evaporates for three hours, and then it does.
  await lines('Readings of Evaporation', '0:00 0\n3:00 10');
  await expect(field(page, 'Readings of Evaporation')).toHaveValue('0:00  0\n3:00  10');
  await ran();
  await expect(fact).toHaveText(/^\d+(\.\d+)? mm$/);
  await expect(fact).not.toHaveText(steady);
  const late = await fact.textContent() ?? '';
  // With the date of the run before each time the readings say the same.
  await lines('Readings of Evaporation', '07/01/2026 0:00 0\n07/01/2026 3:00 10');
  await expect(field(page, 'Readings of Evaporation')).toHaveValue('07/01/2026  0:00  0\n07/01/2026  3:00  10');
  await ran();
  await expect(fact).toHaveText(late);
  // The audit has nothing to say of readings without dates.
  await tab(page, 'audit');
  await expect(page.locator('#audit-lead')).toHaveText('Nothing to remark. This is a list that came up empty, not a certificate.');
  // The Data tab knows what the series is for, and takes no rate below 0 for it, which SWMM would make water of.
  await tab(page, 'data');
  await page.locator('#data-show').selectOption('series');
  await page.locator('#table-pick').selectOption('Evaporation');
  await expect(page.locator('#tables .table-uses')).toHaveText('It is the evaporation.');
  await page.locator('#table-numbers').fill('0:00 0\n3:00 -10');
  await page.locator('#table-numbers').blur();
  await expect(page.locator('#tables .table-problem')).toHaveText('Reading 2 is below 0, and SWMM would make water of that.');
  await lines('Readings of Evaporation', '0:00 0\n3:00 -10');
  await expect(page.locator('#f-evaporation-table-problem')).toHaveText('Reading 2 is below 0, and SWMM would make water of that.');

  // Without a reading for the start SWMM takes the first one for it, whenever that is. The form and the audit say so.
  const early = 'The first reading of Evaporation, 10 mm/day, is for 07/01/2026 3:00, and SWMM has that rate from the start of the run on. Let the series begin with a reading for 07/01/2026 0:00.';
  await lines('Readings of Evaporation', '3:00 10');
  await expect(hint).toContainText(early);
  await ran();
  await tab(page, 'audit');
  await expect(page.locator('#audit .audit-kind[data-kind="wrong"]')).toContainText(early);
  await tab(page, 'chart');
  await expect(fact).toHaveText(steady);
  await lines('Readings of Evaporation', '0:00 0\n3:00 10');
  await expect(hint).not.toContainText('SWMM has that rate');
  await ran();
  await expect(fact).toHaveText(late);

  // Back to a steady rate, which is the mean of what the run had. With nothing evaporating while it rains, less is lost.
  await way().selectOption('CONSTANT');
  await expect(field(page, 'Steady rate')).toHaveValue('5');
  await type(page, 'Steady rate', '10');
  await ran();
  await tab(page, 'chart');
  await expect(fact).toHaveText(steady);
  await field(page, 'While it rains').selectOption('YES');
  await ran();
  await expect(fact).toHaveText(/^\d+(\.\d+)? mm$/);
  await expect(fact).not.toHaveText(steady);
  expect((await new AxeBuilder({ page }).include('#props').analyze()).violations.map(({ id }) => id)).toEqual([]);
  await openReport(page);
  await expect(page.locator('#report')).toContainText('Evaporation Loss');
});

test('says what else the series of the air and of a build-up is, also after that has another name', async ({ page, quiet: _quiet }) => {
  await open(page);
  const text = EXAMPLE.replace('\n[SUBAREAS]\n', '\n[TEMPERATURE]\nTIMESERIES Storm\n\n[POLLUTANTS]\nTSS MG/L 0 0 0 0 NO * 0 0 0\n\n[LANDUSES]\nHomes 0 0 0\n\n[BUILDUP]\nHomes TSS EXT 50 1 Storm AREA\n\n[SUBAREAS]\n');
  expect(text).not.toBe(EXAMPLE);
  await page.setInputFiles('#files', { name: 'shared.inp', mimeType: 'text/plain', buffer: Buffer.from(text) });
  const rename = async (from: string, to: string): Promise<void> => {
    await page.selectOption('#find', { label: from });
    await expect(page.locator('#props-title')).toHaveText(`Rain gauge ${from}`);
    await type(page, 'Name', to);
    await expect(page.locator('#props-title')).toHaveText(`Rain gauge ${to}`);
  };
  await tab(page, 'data');
  const menu = page.locator('#data-show');
  await menu.selectOption('snowpack');
  const air = page.locator('#air-series option:checked');
  await expect(air).toHaveText('Storm, which is the rain of Gauge as well');
  await rename('Gauge', 'Roof');
  await expect(air).toHaveText('Storm, which is the rain of Roof as well');
  await menu.selectOption('landuse');
  const daily = page.locator('#quality').getByLabel('Time series', { exact: true }).locator('option:checked');
  await expect(daily).toHaveText('Storm, which is the rain of Roof as well');
  await rename('Roof', 'Yard');
  await expect(daily).toHaveText('Storm, which is the rain of Yard as well');
});

test('says what evaporated from where, and gives the first gauge no series that the evaporation follows', async ({ page, quiet: _quiet }) => {
  await open(page);
  const load = (name: string, text: string): Promise<void> => page.setInputFiles('#files', { name, mimeType: 'text/plain', buffer: Buffer.from(text) });
  const swap = (text: string, from: string | RegExp, to: string): string => {
    const next = text.replace(from, to);
    expect(next).not.toBe(text);
    return next;
  };
  // The example under a dry sky, with an aquifer under one subcatchment and a pond that the sun reaches. An inflow has the series of the evaporation too.
  const sunny = swap(swap(EXAMPLE, 'TABULAR  Pond_area  0       0', 'TABULAR  Pond_area  0       1'), '\n[SUBAREAS]\n',
    '\n[EVAPORATION]\nTIMESERIES Sun\n\n[AQUIFERS]\nSand 0.46 0.13 0.23 30 10 4.5 0.35 4 0.05 94 104 0.3\n\n[GROUNDWATER]\nMaple_1 Sand MH1 106 0.001 1.5 0 0 0 0 *\n\n[INFLOWS]\nMH1 FLOW Sun FLOW 1.0 0.001\n\n[SUBAREAS]\n')
    .replace('\n[TIMESERIES]\n', '\n[TIMESERIES]\nSun 0:00 10\nSun 5:00 12\n');
  await load('sunny.inp', sunny);
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await page.selectOption('#find', { label: 'The whole model' });
  await tab(page, 'chart');
  await expect(fact(page, 'Evaporated from the surface')).toHaveText(/^[\d.]+ mm$/);
  await expect(fact(page, 'Evaporated from the aquifers')).toHaveText(/^[\d.]+ mm over them$/);
  await expect(fact(page, 'Evaporated from ponds and open channels')).toHaveText(/^[\d.]+ m³$/);
  // The series is not the evaporation's alone, so its readings are not in this form, and the audit says what comes of that.
  await expect(field(page, 'The time series').locator('option:checked')).toHaveText('Sun, which is the inflow at MH1 as well');
  await expect(field(page, 'Readings of Sun')).toHaveCount(0);
  await expect(page.locator('#f-evaporation-series-hint')).toContainText('SWMM keeps one place in a series');
  await tab(page, 'audit');
  await expect(page.locator('#audit .audit-kind[data-kind="wrong"]')).toContainText('The evaporation follows the time series Sun, which is the inflow at MH1 as well.');

  // A pipe without rain, whose only series is the evaporation. SWMM stops when a gauge reads that.
  await load('dry.inp', `[OPTIONS]
FLOW_UNITS LPS
INFILTRATION HORTON
FLOW_ROUTING KINWAVE
START_DATE 07/01/2026
END_DATE 07/01/2026
END_TIME 03:00:00
[EVAPORATION]
TIMESERIES Sun
[JUNCTIONS]
J1 10 2
[OUTFALLS]
Out1 9 FREE NO
[CONDUITS]
C1 J1 Out1 100 0.013 0 0
[XSECTIONS]
C1 CIRCULAR 0.5 0 0 0 1
[TIMESERIES]
Sun 0:00 3
[COORDINATES]
J1 0 0
Out1 100 0
`);
  await expect(page.locator('#find option')).toContainText(['J1']);
  await page.click('[data-tool=subcatchment]');
  // Under the buttons on the corner of the map, and over the pipe.
  for (const [x, y] of [[0.4, 0.2], [0.6, 0.2], [0.6, 0.4], [0.4, 0.4], [0.4, 0.2]] as const) await tap(page, x, y);
  await expect(note(page)).toContainText('The model had no rain, so it got the gauge Gauge with a made-up storm: put in your own.');
  await expect(page.locator('#desk')).not.toHaveClass(/is-stale/);
  await openReport(page);
  await expect(page.locator('#report')).toContainText('Runoff Quantity Continuity');
  await expect(page.locator('#report')).not.toContainText('ERROR');
});
