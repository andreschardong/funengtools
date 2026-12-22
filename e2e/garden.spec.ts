import {
  GARDEN, centre, expect, open, suggestions, test, verdict,
} from './helpers';

test('opens on the example, answered', { tag: '@engines' }, async ({ page }) => {
  await open(page, GARDEN);
  await expect(verdict(page)).toHaveText(/^About 21\sm² of rain garden$/);
  await expect(page.locator('#fact-picture')).toHaveText('that’s about 1.4 parking spots. If it’s square, its bottom is 4.6 m on each side, and with the sloping edges it’s 5.5 m.');
  await expect(page.locator('#fact-rain')).toHaveText(/^The hardest 2\.8\shours in 2\syears on average, with 30\smm of rain\./);
  await expect(page.locator('#fact-water')).toHaveText(/^The roof sheds 3,600\slitres of it\. A barrel that starts empty is full after 9\sminutes, and makes the garden only 5% smaller\.$/);
  await expect(page.locator('#fact-dry')).toHaveText(/^About 10\shours after the rain stops\./);
  await expect(page.locator('#fact-soil')).toHaveText(/^Yes\./);
  await expect(page.locator('#fact-overflow')).toHaveText(/^In a 100-year storm, about 6,100 of the roof’s 9,500\slitres run over the edge\./);
  await expect(page.locator('#fact-thumb')).toHaveText(/This garden is 17%\.$/);
  await expect(page.locator('#fact-range')).toHaveText(/^With 76 years of data, the rain alone makes it anywhere from 19 to 23\sm²\. .+ it has to be 25\sm²\.$/);
  await expect(page.locator('.garden-reading')).toHaveText(/^Full after 2\.8\shours$/);
  await expect(page.locator('.garden-size')).toHaveText(/^5\.5\sm by 5\.5\sm, edges and all$/);
  await expect(page.locator('#garden svg')).toHaveAttribute('aria-label', /^A house with a rain barrel under its downspout, and a rain garden cut across, .+ is 15\scm deep\..+: 5\.5\sm by 5\.5\sm, edges and all\.$/);
  await expect(page.locator('#storms button')).toHaveText(['2 years 21 m²', '5 years 31 m²', '10 years 39 m²', '25 years 51 m²', '50 years 60 m²', '100 years 71 m²', '200 years 83 m²']);
  await expect(page.locator('#storms [aria-pressed="true"]')).toHaveText('2 years 21 m²');
  await expect(page.locator('.is-worst')).toHaveText(/^2\.8\sh303,40021$/);
});

test('is drawn to scale', async ({ page }) => {
  await open(page, GARDEN);
  const box = async (part: string) => await page.locator(`#garden ${part}`).first().boundingBox() as NonNullable<Awaited<ReturnType<ReturnType<typeof page.locator>['boundingBox']>>>;
  // From above: a roof of 120 m² that is 1.4 times as long as wide, 4 m of lawn, and a garden with a bottom of 4.58 m.
  const [roof, bed, edge] = [await box('.plan-roof'), await box('.plan-bed'), await box('.plan-edge')];
  const metre = roof.width / Math.sqrt(120 * 1.4);
  expect(roof.height / metre).toBeCloseTo(9.26, 0);
  expect(bed.width / metre).toBeCloseTo(4.58, 0);
  expect(edge.width / metre).toBeCloseTo(5.48, 0);
  expect((edge.x - roof.x - roof.width) / metre).toBeCloseTo(4, 0);
  // Cut across: the gnome is 40 cm tall and stands 15 cm below the lawn. The barrel, with its lid, is 92 cm.
  const [gnome, barrel, grass] = [await box('.gnome'), await box('.barrel-edge'), await box('.grass')];
  const cm = gnome.height / 40.8;
  expect(barrel.height / cm / 88).toBeCloseTo(1, 1);
  expect((gnome.y + gnome.height - grass.y - grass.height) / cm / 15).toBeCloseTo(1, 0);
});

test('follows what is typed and keeps it in the address', { tag: '@engines' }, async ({ page }) => {
  await open(page, GARDEN);
  await page.fill('#roof', '95.5');
  await page.selectOption('#barrels', '3');
  await page.fill('#deep', '20');
  // A soil brings its own number, and a number of your own stays.
  await page.selectOption('#soil', 'sandy-loam');
  await expect(page.locator('#soak')).toHaveValue('25');
  await page.fill('#soak', '18,5');
  await page.selectOption('#years', '10');
  await expect(page.locator('#storms [aria-pressed="true"]')).toContainText('10 years');
  await expect(page).toHaveURL(/\?years=10&station=6158355&roof=95\.5&barrels=3&deep=20&soil=sandy-loam&soak=18\.5$/);
  const answer = await verdict(page).textContent();
  expect(answer).toMatch(/^About \d\d\sm² of rain garden$/);
  await expect(page.locator('#announcement')).toHaveText(`${answer}, in a 10-year storm at Toronto City, ON.`);
  await page.reload();
  await expect(verdict(page)).toHaveText(answer ?? '');
  await expect(page.locator('#soil')).toHaveValue('sandy-loam');
  await expect(page.locator('#soak')).toHaveValue('18.5');
  await expect(page.locator('#barrels')).toHaveValue('3');
  await expect(page.locator('.barrel-count')).toHaveText('× 3');
  // The same number in other units is another roof.
  await page.selectOption('#unit', 'ft2');
  await page.fill('#roof', '1300');
  await expect(verdict(page)).toHaveText(/^About \d+\sft² of rain garden$/);
  await expect(page.locator('#garden svg > text').first()).toHaveText('13 ft or more');
  await expect(page.locator('#how-body')).toContainText('1,300 ft² of roof is 120.8 m².');
  await expect(page).toHaveURL(/&roof=1300&unit=ft2&/);
});

test('picks a storm from the row', { tag: '@engines' }, async ({ page }) => {
  await open(page, GARDEN);
  await page.locator('#storms button').nth(5).click();
  await expect(page.locator('#years')).toHaveValue('100');
  await expect(verdict(page)).toHaveText(/^About 71\sm² of rain garden$/);
  await expect(page.locator('#storms [aria-pressed="true"]')).toHaveText('100 years 71 m²');
  await expect(page.locator('#fact-overflow')).toHaveText(/^In a 200-year storm,/);
});

test('says when no garden is needed, and when none is big enough', { tag: '@engines' }, async ({ page }) => {
  await open(page, GARDEN, '?roof=10&barrels=5');
  await expect(verdict(page)).toHaveText('No garden needed');
  await expect(page.locator('#fact-water')).toHaveText(/ bring 471\slitres off the roof\. Barrels that start empty hold 1,000\slitres\.$/);
  for (const fact of ['picture', 'rain', 'dry', 'soil', 'overflow', 'thumb', 'range']) await expect(page.locator(`#fact-${fact}`)).toBeHidden();
  await expect(page.locator('.garden-reading')).toHaveText('The barrels hold it all');
  await expect(page.locator('.plan-bed')).toHaveCount(0);
  await expect(page.locator('#storms button').first()).toHaveText('2 years none');
  await expect(page.locator('#how-body')).toContainText('so nothing is left for a garden.');

  await open(page, GARDEN, '?years=200&barrels=0&deep=5&soil=clay');
  await expect(verdict(page)).toHaveText('No garden is big enough');
  await expect(page.locator('#fact-rain')).toHaveText(/ so it’s full before the roof adds a drop\. Make it deeper, or pick a smaller storm\.$/);
  await expect(page.locator('#fact-soil')).toHaveText(/^Not on its own\./);
  for (const fact of ['picture', 'water', 'overflow', 'thumb', 'range']) await expect(page.locator(`#fact-${fact}`)).toBeHidden();
  await expect(page.locator('.garden-reading')).toHaveText('It runs over');
  await expect(page.locator('#storms button').last()).toHaveText('200 years too much');
  await expect(page.locator('#how-body')).toContainText('= −0.1 mm');
  await page.fill('#deep', '30');
  await expect(verdict(page)).toHaveText(/^About 47\sm² of rain garden$/);
  await expect(page.locator('#fact-picture')).toBeVisible();
});

test('lets it rain', { tag: '@engines' }, async ({ page }) => {
  await open(page, GARDEN, '?barrels=5');
  const [reading, amount] = [page.locator('.garden-reading'), page.locator('#garden svg > text').nth(2)];
  const drawing = page.locator('#garden svg');
  await expect(amount).toHaveText(/^The barrels are full after \d+\sminutes$/);
  const full = await reading.textContent() ?? '';
  expect(full).toMatch(/^Full after /);
  await centre(page, '#garden');
  await page.getByRole('button', { name: 'Let it rain' }).click();
  await expect(amount).toHaveText(/^[\d.]+\slitres in the barrels$/);
  await expect(drawing).toHaveClass(/is-raining/);
  await expect(amount).toHaveText('The barrels are full');
  await expect(drawing).toHaveClass(/is-running/);
  await expect(reading).toHaveText(/^(\d\sh\s)?\d\d?\smin: \d\d?(\.\d)?\scm deep$/);
  await expect(amount).toHaveText('The rain is over', { timeout: 10_000 });
  await expect(drawing).not.toHaveClass(/is-raining|is-running/);
  await expect(reading).toHaveText(full, { timeout: 15_000 });
  await expect(drawing).not.toHaveClass(/is-playing/);
  // It can be stopped, and stops by itself when the question changes.
  await page.getByRole('button', { name: 'Let it rain' }).click();
  await expect(reading).toHaveText(/\smin: /);
  await page.getByRole('button', { name: 'Stop the storm' }).click();
  await expect(reading).toHaveText(full);
  await page.getByRole('button', { name: 'Let it rain' }).click();
  await expect(reading).toHaveText(/\smin: /);
  await page.selectOption('#barrels', '0');
  await expect(amount).toHaveText(/^3,\d\d0\slitres off the roof$/);
  await expect(page.getByRole('button', { name: 'Let it rain' })).toBeVisible();
  await expect(drawing).not.toHaveClass(/is-raining|is-playing/);
});

test('turns a soil test into the number to use', { tag: '@engines' }, async ({ page }) => {
  await open(page, GARDEN);
  await page.getByRole('link', { name: 'Test your soil' }).click();
  await expect(page.locator('#hole-title')).toBeInViewport();
  await expect(page.locator('#hole-answer')).toHaveText(/^That’s 60\smm an hour\. .+ So count on 24\smm an hour\.$/);
  await page.fill('#drop', '35');
  await expect(page.getByRole('link', { name: 'See the garden it needs' })).toBeHidden();
  await page.getByRole('button', { name: 'Use 14 mm an hour' }).click();
  await expect(page.locator('#soil')).toHaveValue('tested');
  await expect(page.locator('#soak')).toHaveValue('14');
  await expect(page.getByRole('button', { name: 'Using 14 mm an hour' })).toBeDisabled();
  await expect(page.locator('#fact-soil')).toHaveText(/^Not on its own\./);
  await expect(page).toHaveURL(/&soil=tested&soak=14$/);
  await page.getByRole('link', { name: 'See the garden it needs' }).click();
  await expect(verdict(page)).toBeInViewport();
  // A number that no soil has, and soil that hardly drinks at all.
  await page.fill('#drop', '0');
  await expect(page.locator('#hole-answer')).toHaveText(/^Type how far the water dropped, from 1 to 1,000\smm\.$/);
  await expect(page.locator('#drop')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#hole-use')).toBeHidden();
  await page.fill('#drop', '1');
  await page.fill('#minutes', '600');
  await expect(page.locator('#hole-answer')).toHaveText(/ the water would stand in a garden for days\.$/);
  await expect(page.locator('#hole-use')).toBeHidden();
});

test('finds a place, and offers the closest one that has all the data', async ({ page }) => {
  await open(page, GARDEN);
  await page.locator('#station').click();
  await page.keyboard.type('halifax');
  await expect(suggestions(page).first()).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('#station')).toHaveValue(/^Halifax/);
  await expect(page.locator('#how-body')).toContainText('At Halifax');
  // Lake Cowichan has hourly data only.
  await open(page, GARDEN, '?station=1012055');
  await expect(verdict(page)).toHaveText('No 10-minute data at Lake Cowichan');
  await expect(page.locator('#missing')).toHaveText(/^The page tries every length of rain up to a day\. ECCC’s analysis there starts at 1\shour\. Use .+ instead, \d+\skm away\.$/);
  for (const part of ['#facts', '#how', '#others']) await expect(page.locator(part)).toBeHidden();
  await expect(page.locator('#hole')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Let it rain' })).toBeDisabled();
  await page.locator('#missing button').click();
  await expect(page.locator('#facts')).toBeVisible();
  await expect(verdict(page)).toBeFocused();
  await expect(verdict(page)).toHaveText(/^About \d+\sm² of rain garden$/);
});

test('says what is wrong with a number', async ({ page }) => {
  for (const [field, text, message] of [
    ['#roof', '', 'Type how big the roof is.'], ['#roof', '9000', 'That’s too much roof for one garden. The Toronto region’s guide stops at 8,000 m².'],
    ['#deep', '60', 'Type a depth from 5 to 45 cm.'], ['#soak', '0', 'Type from 0.5 to 500 mm an hour.'],
  ] as const) {
    await open(page, GARDEN);
    await page.fill(field, text);
    await expect(verdict(page)).toHaveText(message);
    await expect(page.locator(field)).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#facts')).toBeHidden();
    await expect(page.locator('#garden svg')).toHaveClass(/is-empty/);
  }
  // Arrow keys stop where the page does.
  await open(page, GARDEN, '?deep=43.5&roof=7950');
  for (let i = 0; i < 3; i += 1) await page.locator('#deep').press('ArrowUp');
  await expect(page.locator('#deep')).toHaveValue('45');
  for (let i = 0; i < 3; i += 1) await page.locator('#roof').press('ArrowUp');
  await expect(page.locator('#roof')).toHaveValue(/^8,?000$/);
  await expect(page.locator('#facts')).toBeVisible();
});

test('keeps its lines in place on a phone while numbers are typed', { tag: '@engines' }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, GARDEN);
  await page.evaluate(() => document.fonts.ready);
  const tops = () => page.locator('#question .phrase').evaluateAll((phrases) => phrases.map((phrase) => Math.round(phrase.getBoundingClientRect().top)));
  const before = await tops();
  await page.fill('#roof', '1234.5');
  expect(await tops()).toEqual(before);
  await page.fill('#deep', '22.5');
  await page.fill('#soak', '18.75');
  expect(await tops()).toEqual(before);
});
