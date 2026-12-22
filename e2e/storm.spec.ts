import {
  STORM, centre, expect, openStorm, suggestions, test, verdict,
} from './helpers';

test('opens on the example, answered', { tag: '@engines' }, async ({ page }) => {
  await openStorm(page);
  await expect(verdict(page)).toHaveText('About a 1-in-44-year storm');
  await expect(page.locator('#fact-one-year')).toHaveText('there’s a 2.3% chance of 2-hour rain this heavy at this station.');
  await expect(page.locator('#fact-mortgage')).toHaveText('it’s 44%.');
  await expect(page.locator('#fact-record')).toHaveText('2 of 77 years had more. The most was 87 mm in 2013.');
  await expect(page.locator('#fact-range')).toHaveText('With 77 years of data, the 95% range runs from 21 to 140 years.');
  await expect(page.locator('#gauge svg')).toHaveAttribute('aria-label', /filled to 60\smm\. Marks: 2-year at 27\.9\smm.*200-year at 74\.5\smm/);
  await expect(page.locator('#how-body')).toContainText('= 43.6 years');
});

test('follows what is typed and keeps it in the address', { tag: '@engines' }, async ({ page }) => {
  await openStorm(page);
  await page.fill('#depth', '100');
  await expect(verdict(page)).toHaveText('Rarer than 1 in 200 years');
  await expect(page.locator('#fact-record')).toHaveText('it would beat all 77 years. The most so far is 87 mm in 2013.');
  await expect(page.locator('#gauge svg')).toHaveClass(/is-over/);
  await expect(page).toHaveURL(/\?mm=100&min=120&station=6158355$/);
  await page.fill('#depth', '6');
  await expect(verdict(page)).toHaveText('An ordinary storm');
  await expect(page.locator('#announcement')).toHaveText('An ordinary storm at Toronto City, ON.');
  await page.selectOption('#minutes', '5');
  await expect(page.locator('#fact-one-year')).toContainText('5-minute rain');
  await expect(page).toHaveURL(/min=5&/);
  await page.reload();
  await expect(page.locator('#depth')).toHaveValue('6');
  await expect(page.locator('#minutes')).toHaveValue('5');
});

test('says what is wrong with a depth it cannot read', async ({ page }) => {
  await openStorm(page);
  for (const [typed, expected] of [['', 'Type how much it rained'], ['lots', 'isn’t a number'], ['0', 'above 0'], ['5000', 'No place on Earth']] as const) {
    await page.fill('#depth', typed);
    await expect(verdict(page)).toContainText(expected);
    await expect(page.locator('#depth')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#facts')).toBeHidden();
    await expect(page.locator('#how')).toBeHidden();
  }
  await page.fill('#depth', '25,5');
  await expect(page.locator('#facts')).toBeVisible();
  await expect(page.locator('#depth')).toHaveAttribute('aria-invalid', 'false');
});

test('changes the depth with the arrow keys', async ({ page }) => {
  await openStorm(page);
  await page.focus('#depth');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#depth')).toHaveValue('61');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('#depth')).toHaveValue('51');
});

test('finds a station by keyboard alone', { tag: '@engines' }, async ({ page, isMobile }) => {
  await openStorm(page);
  const field = page.getByRole('combobox', { name: 'Station or town' });
  await field.focus();
  await page.keyboard.type('hamilton');
  await expect(suggestions(page).first()).toHaveAttribute('aria-selected', 'true');
  await expect(field).toHaveAttribute('aria-activedescendant', await suggestions(page).first().getAttribute('id') ?? '');
  await page.keyboard.press('ArrowDown');
  await expect(suggestions(page).nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(field).toHaveValue('Hamilton A, ON');
  // A phone puts its keyboard away, because it would cover the answer.
  if (isMobile) await expect(field).not.toBeFocused();
  else await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('aria-expanded', 'false');
  await expect(page).toHaveURL(/station=6153194/);
});

test('replaces the text of a field that is pressed and typed in', { tag: '@engines' }, async ({ page, hasTouch }) => {
  await openStorm(page);
  const press = (id: string) => (hasTouch ? page.locator(id).tap() : page.locator(id).click());
  for (const [place, depth] of [['ottawa cda', '35'], ['hal', '7'], ['regina', '120']] as const) {
    await press('#station');
    await page.keyboard.type(place);
    await expect(page.locator('#station')).toHaveValue(place);
    await page.keyboard.press('Enter');
    await press('#depth');
    await page.keyboard.type(depth);
    await expect(page.locator('#depth')).toHaveValue(depth);
  }
  await expect(page.locator('#station')).toHaveValue(/^Regina/);
});

test('puts the station back when the search is dropped', { tag: '@engines' }, async ({ page }) => {
  await openStorm(page);
  const field = page.locator('#station');
  await field.click();
  await page.keyboard.type('zzzz');
  await expect(page.locator('.option-none')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(field).toHaveValue('Toronto City, ON');
  await page.keyboard.type('hal');
  await page.locator('h1').click();
  await expect(page.locator('#station-list')).toBeHidden();
  await expect(field).toHaveValue('Toronto City, ON');
});

test('leads from a town to its closest station', { tag: '@engines' }, async ({ page }) => {
  await openStorm(page);
  await page.locator('#station').click();
  await page.keyboard.type('mississauga');
  await suggestions(page).filter({ hasText: /^Mississauga\s*Ontario/ }).click();
  await expect(page.locator('#place-note')).toHaveText(/^The closest station to Mississauga, ON, \d+\skm away\.$/);
  await expect(page.locator('#station')).not.toHaveValue('Toronto City, ON');
  await expect(page.locator('#station')).toHaveValue(/, ON$/);
});

test('opens a shared link and offers the record as the next storm', async ({ page }) => {
  await openStorm(page, '?mm=60&min=120&station=6158355');
  await page.getByRole('button', { name: '87 mm' }).click();
  await expect(page.locator('#depth')).toHaveValue('87');
  await expect(page.locator('#fact-record')).toHaveText('it ties the most in 77 years: 87 mm in 2013.');
});

test('offers the closest station when this one lacks the duration', async ({ page }) => {
  await openStorm(page, '?mm=12&min=15&station=1012055');
  await expect(verdict(page)).toHaveText('No 15-minute data at Lake Cowichan');
  await expect(page.locator('#missing')).toHaveText('ECCC’s analysis there starts at 1 hour. Use Nanaimo A, BC instead, 29 km away, or choose another duration.');
  await expect(page.locator('#minutes option:disabled')).toHaveCount(5);
  await page.getByRole('button', { name: 'Use Nanaimo A, BC' }).click();
  await expect(page.locator('#station')).toHaveValue('Nanaimo A, BC');
  await expect(page.locator('#facts')).toBeVisible();
  await expect(page.locator('#minutes option:disabled')).toHaveCount(0);
});

test('explains a duration ECCC does not publish', async ({ page }) => {
  await openStorm(page, '?mm=60&min=180&station=6158355');
  await expect(verdict(page)).toHaveText('About a 1-in-30-year storm');
  await expect(page.locator('#fact-record')).toHaveText('ECCC keeps no yearly 3-hour record, only ones for its nine durations.');
  await expect(page.locator('#how-body')).toContainText('ECCC has no 3-hour table');
  await expect(page.locator('#how-body')).toContainText('3 hours falls at 60.00 mm');
});

test('fills the gauge by dragging and by clicking', { tag: '@engines' }, async ({ page }) => {
  await openStorm(page);
  await centre(page, '#gauge');
  await page.waitForTimeout(1000);
  const tag = await page.locator('.gauge-tag').boundingBox();
  if (!tag) throw new Error('No flag');
  const [x, y] = [tag.x + tag.width / 2, tag.y + tag.height / 2 + 6];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 1);
  // Grabbing the flag off its centre must not make it jump.
  expect(Math.abs(Number(await page.locator('#depth').inputValue()) - 60)).toBeLessThanOrEqual(1);
  await page.mouse.move(x, y + 120, { steps: 6 });
  await page.mouse.up();
  const dragged = Number(await page.locator('#depth').inputValue());
  expect(dragged).toBeLessThan(45);
  expect(dragged).toBeGreaterThan(25);
  await page.mouse.move(x, y - 200);
  await expect(page.locator('#depth')).toHaveValue(String(dragged));
  const glass = await page.locator('.gauge-glass').boundingBox();
  if (!glass) throw new Error('No tube');
  await page.mouse.click(glass.x + glass.width / 2, glass.y + 70);
  expect(Number(await page.locator('#depth').inputValue())).toBeGreaterThan(70);
});

test('maps the storm at every station', { tag: '@engines' }, async ({ page, isMobile }) => {
  await openStorm(page);
  await expect(page.locator('#map-summary')).toHaveText(/^60\smm in 2\shours would be an ordinary storm at none of the 751 stations with 2-hour data, and a 100-year storm or rarer at \d+\.$/);
  const legend = (await page.locator('.legend-count').allTextContents()).map(Number);
  expect(legend.reduce((a, b) => a + b, 0)).toBe(751);
  await page.getByText('See the numbers by province').click();
  const rows = await page.locator('#map-table tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => Number(td.textContent))));
  expect(rows).toHaveLength(13);
  expect(legend.map((_, i) => rows.reduce((sum, row) => sum + (row[i] ?? 0), 0))).toEqual(legend);

  await page.selectOption('#area', 'PE');
  await centre(page, '#map svg');
  // The dot closest to the middle of the map.
  const at = await page.locator('#map svg').evaluate((svg: SVGSVGElement) => {
    const matrix = svg.getScreenCTM() as DOMMatrix;
    const box = svg.getBoundingClientRect();
    const middle = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    const dots = [...(document.querySelector('.map-rims')?.getAttribute('d') ?? '').matchAll(/M([\d.-]+) ([\d.-]+)h0/g)]
      .map(([, x, y]) => new DOMPoint(Number(x), Number(y)).matrixTransform(matrix));
    const away = ({ x, y }: DOMPoint): number => Math.hypot(x - middle.x, y - middle.y);
    const [first] = dots.sort((p, q) => away(p) - away(q));
    if (!first) throw new Error('No dots');
    return { x: first.x, y: first.y };
  });
  if (isMobile) await page.touchscreen.tap(at.x + 3, at.y + 2);
  else await page.mouse.move(at.x + 3, at.y + 2);
  await expect(page.locator('.map-tip')).toBeVisible();
  const name = await page.locator('.map-tip strong').textContent();
  if (!isMobile) await page.mouse.click(at.x + 3, at.y + 2);
  await expect(page.locator('#station')).toHaveValue(name ?? '');
});

test('moves the map to a station picked outside the area on show', async ({ page }) => {
  await openStorm(page);
  await page.selectOption('#area', 'BC');
  await page.locator('#station').click();
  await page.keyboard.type('halifax');
  await page.keyboard.press('Enter');
  await expect(page.locator('#area')).toHaveValue('NS');
});

test.describe('location', () => {
  test.use({ geolocation: { latitude: 46.81, longitude: -71.21 }, permissions: ['geolocation'] });
  test('uses the closest station', async ({ page }) => {
    await openStorm(page);
    await page.getByRole('button', { name: 'Use my location' }).click();
    await expect(page.locator('#place-note')).toHaveText(/^The closest station to you, (less than )?\d+\skm away\.$/);
    await expect(page.locator('#station')).toHaveValue(/, QC$/);
    await expect(page.locator('#facts')).toBeVisible();
  });
});

test.describe('location far from any station', () => {
  test.use({ geolocation: { latitude: 80, longitude: -86 }, permissions: ['geolocation'] });
  test('warns about the distance', async ({ page }) => {
    await openStorm(page);
    await page.getByRole('button', { name: 'Use my location' }).click();
    await expect(page.locator('#place-note')).toHaveText(/^The closest station to you is [\d,]+\skm away\. Storms can be very different that far apart\.$/);
  });
});

test('explains a refused location', async ({ page }) => {
  await openStorm(page);
  await page.getByRole('button', { name: 'Use my location' }).click();
  await expect(page.locator('#place-note')).toHaveText('Your browser is keeping your location private. Type a town or station instead.');
});

test.describe('copying', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });
  test('copies a link to the storm on the page', async ({ page }) => {
    await openStorm(page);
    await page.fill('#depth', '42');
    await page.getByRole('button', { name: 'Copy link to this storm' }).click();
    await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(new URL(copied).pathname + new URL(copied).search).toBe(`${STORM}?mm=42&min=120&station=6158355`);
    await expect(page.getByRole('button', { name: 'Copy link to this storm' })).toBeVisible();
  });
});

test('recovers when the yearly record does not load', async ({ page, quiet }) => {
  let failing = true;
  await page.route('**/data/years/*.json', (route) => (failing ? route.abort() : route.continue()));
  await openStorm(page);
  await expect(page.locator('#fact-record')).toContainText('didn’t load');
  await expect(verdict(page)).toHaveText('About a 1-in-44-year storm');
  failing = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('#fact-record')).toContainText('87 mm in 2013');
  // The failed request above is the point of this test.
  quiet.length = 0;
});
