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

test('shows the depth it calculated with', async ({ page }) => {
  await openStorm(page);
  const flag = page.locator('.gauge-flag text');
  for (const [typed, shown, address] of [['1,000', /^1,000\smm$/, 'mm=1000&'], ['1 234.5 mm', /^1,234\.5\smm$/, 'mm=1234.5&'], ['60,25', /^60\.25\smm$/, 'mm=60.25&'], ['0.04', /^0\.04\smm$/, 'mm=0.04&']] as const) {
    await page.fill('#depth', typed);
    await expect(flag).toHaveText(shown);
    await expect(page).toHaveURL(new RegExp(address.replace('.', '\\.')));
    // The number stays inside its flag.
    const [text, tag] = [await flag.boundingBox(), await page.locator('.gauge-tag').boundingBox()];
    if (!text || !tag) throw new Error('No flag');
    expect(text.x).toBeGreaterThan(tag.x);
    expect(text.x + text.width).toBeLessThan(tag.x + tag.width);
  }
});

test('changes the depth with the arrow keys', async ({ page }) => {
  await openStorm(page);
  await page.focus('#depth');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#depth')).toHaveValue('61');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('#depth')).toHaveValue('51');
  // The keys stop where the page does, and come back.
  await page.fill('#depth', '1820');
  await page.keyboard.press('Shift+ArrowUp');
  await expect(page.locator('#depth')).toHaveValue('1825');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#depth')).toHaveValue('1824');
  await page.fill('#depth', '0.5');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#depth')).toHaveValue('0.1');
});

test('keeps its lines in place on a phone while a longer number is typed', { tag: '@engines' }, async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 839 });
  await openStorm(page);
  const tops = () => Promise.all(['#minutes', '#station', '#verdict'].map(async (field) => (await page.locator(field).boundingBox())?.y));
  const before = await tops();
  await page.locator('#depth').fill('101.6');
  await page.locator('#minutes').selectOption('30');
  await expect(verdict(page)).toContainText('200');
  expect(await tops()).toEqual(before);
});

test('finds a station by keyboard alone', { tag: '@engines' }, async ({ page, isMobile }) => {
  await openStorm(page);
  const field = page.getByRole('combobox', { name: 'Station or town' });
  await field.focus();
  await page.keyboard.type('hamilton');
  await expect(suggestions(page).first()).toHaveAttribute('aria-selected', 'true');
  // Read together, because the options get new ids when the towns arrive.
  await expect.poll(() => page.evaluate(() => document.querySelector('#station')?.getAttribute('aria-activedescendant') === document.querySelector('#station-list [role="option"]')?.id)).toBe(true);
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
  await expect(suggestions(page).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#station-list')).toBeHidden();
  await expect(field).toHaveValue('Toronto City, ON');
  // Nothing to choose, so leaving puts the station back as well.
  await page.keyboard.type('zzzz');
  await page.locator('h1').click();
  await expect(page.locator('#station-list')).toBeHidden();
  await expect(field).toHaveValue('Toronto City, ON');
});

test('takes the highlighted place when the field is left', { tag: '@engines' }, async ({ page }) => {
  await openStorm(page);
  const field = page.locator('#station');
  await field.click();
  await page.keyboard.type('hamilton');
  await page.keyboard.press('ArrowDown');
  await expect(suggestions(page).nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Tab');
  await expect(field).not.toBeFocused();
  await expect(field).toHaveValue('Hamilton A, ON');
  await field.click();
  await page.keyboard.type('regina');
  await expect(suggestions(page).first()).toBeVisible();
  await page.locator('h1').click();
  await expect(page.locator('#station-list')).toBeHidden();
  await expect(field).toHaveValue(/^Regina.*, SK$/);
  await expect(page).toHaveURL(/station=4016/);
});

test('keeps half-typed text while another window is in front', async ({ page }) => {
  await openStorm(page);
  const field = page.locator('#station');
  await field.click();
  await page.keyboard.type('nana');
  // A browser that loses its window tells the field, but keeps it active.
  await field.evaluate((input) => {
    input.dispatchEvent(new FocusEvent('blur'));
    input.dispatchEvent(new FocusEvent('focus'));
  });
  await page.keyboard.type('imo c');
  await expect(field).toHaveValue('nanaimo c');
  await page.keyboard.press('Enter');
  await expect(field).toHaveValue(/^Nanaimo C.*, BC$/);
});

test('finds Québec City by its English name', async ({ page }) => {
  await openStorm(page);
  await page.locator('#station').click();
  await page.keyboard.type('quebec city');
  await expect(suggestions(page).first()).toContainText('Québec City');
  await page.keyboard.press('Enter');
  await expect(page.locator('#station')).toHaveValue('Quebec, QC');
  await expect(page.locator('#place-note')).toHaveText(/^The closest station to Québec City, QC, \d+\skm away\.$/);
});

test('keeps the chosen suggestion when the towns arrive', async ({ page }) => {
  let deliver = (): void => {};
  const held = new Promise<void>((resolve) => { deliver = resolve; });
  await page.route('**/assets/towns-*.js', async (route) => {
    await held;
    await route.continue();
  });
  await openStorm(page);
  await page.locator('#station').click();
  await page.keyboard.type('win');
  const before = await suggestions(page).count();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const chosen = suggestions(page).nth(2);
  const text = await chosen.textContent();
  await expect(chosen).toHaveAttribute('aria-selected', 'true');
  deliver();
  await expect.poll(() => suggestions(page).count()).toBeGreaterThan(before);
  const kept = page.locator('#station-list [aria-selected="true"]');
  await expect(kept).toHaveCount(1);
  await expect(kept).toHaveText(text ?? '');
  await expect(page.locator('#station')).toHaveAttribute('aria-activedescendant', await kept.getAttribute('id') ?? '');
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
  await page.getByRole('button', { name: '87 mm' }).press('Enter');
  await expect(page.locator('#depth')).toHaveValue('87');
  await expect(page.locator('#fact-record')).toHaveText('it ties the most in 77 years: 87 mm in 2013.');
  // The button is gone, so the keyboard continues from the answer.
  await expect(verdict(page)).toBeFocused();
});

test('offers the closest station when this one lacks the duration', async ({ page }) => {
  await openStorm(page, '?mm=12&min=15&station=1012055');
  await expect(verdict(page)).toHaveText('No 15-minute data at Lake Cowichan');
  await expect(page.locator('#missing')).toHaveText('ECCC’s analysis there starts at 1 hour. Use Nanaimo A, BC instead, 29 km away, or choose another duration.');
  await expect(page.locator('#minutes option:disabled')).toHaveCount(5);
  // One problem at a time: a depth it cannot read is not marked while there is nothing to answer with.
  await page.fill('#depth', 'lots');
  await expect(verdict(page)).toHaveText('No 15-minute data at Lake Cowichan');
  await expect(page.locator('#depth')).toHaveAttribute('aria-invalid', 'false');
  await page.fill('#depth', '12');
  await page.getByRole('button', { name: 'Use Nanaimo A, BC' }).press('Enter');
  await expect(verdict(page)).toBeFocused();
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
  // The table is filled a moment after it opens.
  await expect(page.locator('#map-table tbody tr')).toHaveCount(13);
  const rows = await page.locator('#map-table tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => Number(td.textContent))));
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

test('keeps the label on the map when the yearly record arrives', { tag: '@engines' }, async ({ page, isMobile }) => {
  await openStorm(page);
  await expect(page.locator('#fact-record')).toContainText('87');
  let deliver = (): void => {};
  const held = new Promise<void>((resolve) => { deliver = resolve; });
  await page.route('**/data/years/*.json', async (route) => {
    await held;
    await route.continue();
  });
  await page.selectOption('#area', 'MB');
  await centre(page, '#map svg');
  const at = await page.locator('#map svg').evaluate((svg: SVGSVGElement) => {
    const box = svg.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  });
  // Any station near the middle will do.
  const reach = [[0, 0], [30, 0], [-30, 0], [0, 30], [0, -30], [60, 30], [-60, 30], [60, -30], [-60, -30], [0, 70], [0, -70], [0, 110]] as const;
  for (const [dx, dy] of reach) {
    if (isMobile) await page.touchscreen.tap(at.x + dx, at.y + dy);
    else await page.mouse.click(at.x + dx, at.y + dy);
    if (await page.locator('.map-tip').isVisible()) break;
  }
  await expect(page.locator('.map-tip')).toBeVisible();
  await expect(page.locator('#fact-record')).toContainText('looking up');
  deliver();
  await expect(page.locator('#fact-record')).not.toContainText('looking up');
  await expect(page.locator('.map-tip')).toBeVisible();
  // Nothing covers the colour of the station just chosen.
  await expect(page.locator('.map-pointed')).toHaveAttribute('d', '');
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

test('drops a location that arrives after another place was chosen', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (found, refused) => {
      const at = { coords: { latitude: 46.81, longitude: -71.21 } } as GeolocationPosition;
      const problem = { code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError;
      Object.assign(window, { answer: () => found(at), refuse: () => refused?.(problem) });
    };
  });
  const reply = (name: 'answer' | 'refuse') => page.evaluate((key) => (window as unknown as Record<string, () => void>)[key]?.(), name);
  await openStorm(page);
  const [locate, field, note] = [page.getByRole('button', { name: 'Use my location' }), page.locator('#station'), page.locator('#place-note')];
  for (const late of ['answer', 'refuse'] as const) {
    await locate.click();
    await expect(note).toHaveText('Finding the closest station…');
    await field.click();
    await page.keyboard.type('regina');
    await expect(note).toBeEmpty();
    await reply(late);
    await expect(field).toHaveValue('regina');
    await page.keyboard.press('Enter');
    await expect(field).toHaveValue(/^Regina/);
    await reply(late);
    await expect(field).toHaveValue(/^Regina/);
    await expect(note).toBeEmpty();
  }
  // Asked again, it still works.
  await locate.click();
  await reply('answer');
  await expect(field).toHaveValue(/, QC$/);
  await expect(note).toHaveText(/^The closest station to you, /);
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
  await page.getByRole('button', { name: 'Try again' }).press('Enter');
  await expect(verdict(page)).toBeFocused();
  await expect(page.locator('#fact-record')).toContainText('87 mm in 2013');
  // The failed request above is the point of this test.
  quiet.length = 0;
});

test('says so when the map does not load, and brings it back', async ({ page, quiet }) => {
  let failing = true;
  await page.route('**/assets/canada-*.js', (route) => (failing ? route.abort() : route.continue()));
  await openStorm(page, '?mm=87&min=60&station=6158355');
  await expect(page.locator('#map-summary')).toHaveText('The map didn’t load. Reload the page to try again.');
  for (const part of ['#map', '.area', '.key', '.by-province']) await expect(page.locator(part)).toBeHidden();
  await expect(page.locator('#facts')).toBeVisible();
  failing = false;
  await page.getByRole('button', { name: 'Reload the page' }).click();
  await expect(page.locator('#map svg')).toBeVisible();
  await expect(page.locator('#map-summary')).toContainText('87');
  await expect(page.locator('#depth')).toHaveValue('87');
  // The failed request above is the point of this test.
  quiet.length = 0;
});
