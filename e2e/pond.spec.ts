import {
  FLOW, POND, centre, expect, open, suggestions, test, verdict,
} from './helpers';

test('opens on the example, answered', { tag: '@engines' }, async ({ page }) => {
  await open(page, POND);
  await expect(verdict(page)).toHaveText('About 1,690 cubic metres');
  await expect(page.locator('#fact-picture')).toHaveText('that fills an NHL rink to the top of its boards.');
  await expect(page.locator('#fact-leave')).toHaveText('261 L/s, as much as this land sent off as a field in a 2-year storm. With nothing to hold it back, the site would send off up to 1.93 m³/s, 7.4 times as much.');
  await expect(page.locator('#fact-land')).toHaveText('When it’s full, the water is 58 m long and 27 m wide. With a dry edge 30 cm higher all around, the pond takes 3.6% of the site.');
  await expect(page.locator('#fact-rain')).toHaveText(/^The hardest 53\sminutes in 100\syears on average, with 54\smm of rain\./);
  await expect(page.locator('#fact-hole')).toHaveText(/^One 32\scm across, at the bottom\./);
  await expect(page.locator('#fact-empty')).toHaveText(/^About 3\.1\shours after the rain stops\./);
  await expect(page.locator('#fact-deep')).toHaveText(/^By Ontario’s guide, yes:/);
  await expect(page.locator('#fact-range')).toHaveText(/^With 77 years of data, the rain alone makes it anywhere from 1,340 to 2,070\sm³\./);
  await expect(page.locator('.pond-reading')).toHaveText('Full after 53 minutes');
  await expect(page.locator('.pond-size')).toHaveText('58 m by 27 m');
  await expect(page.locator('#pond svg')).toHaveAttribute('aria-label', /^A pond cut across at its outlet, with a Canada goose in it\. The water is 1\.5\sm deep\..+: 58\sm by 27\sm\.$/);
  await expect(page.locator('#storms button')).toHaveText(['2 years 323 m³', '5 years 535 m³', '10 years 703 m³', '25 years 1,050 m³', '50 years 1,390 m³', '100 years 1,690 m³', '200 years 1,920 m³']);
  await expect(page.locator('#storms [aria-pressed="true"]')).toHaveText('100 years 1,690 m³');
  await expect(page.locator('.is-worst')).toHaveText(/^53\smin7261,4801,690$/);
});

test('is drawn to scale', async ({ page }) => {
  await open(page, POND);
  const box = async (part: string) => await page.locator(`#pond ${part}`).first().boundingBox() as NonNullable<Awaited<ReturnType<ReturnType<typeof page.locator>['boundingBox']>>>;
  // The rink is 60.96 m long and the water 58.2 m. Their lines have a width of their own.
  const [rink, water] = [await box('.rink-boards'), await box('.plan-water')];
  expect(water.width / rink.width).toBeCloseTo(58.2 / 60.96, 1);
  expect(water.height / rink.height).toBeCloseTo(27.4 / 25.91, 1);
  // The gauge stands on the bottom and ends 12 cm above the water, which is 1.5 m deep. The goose is 104 cm from tail to beak.
  const [goose, surface, gauge] = [await box('.goose'), await box('.pond-front path'), await box('.staff-board')];
  const metre = gauge.height / 1.62;
  expect((gauge.y + gauge.height - surface.y) / metre).toBeCloseTo(1.5, 1);
  expect(goose.width / metre).toBeCloseTo(1.04, 1);
  // It is afloat: most of it above the water and some of it below.
  expect((surface.y - goose.y) / metre).toBeCloseTo(0.67, 1);
  expect((goose.y + goose.height - surface.y) / metre).toBeCloseTo(0.12, 1);
});

test('follows what is typed and keeps it in the address', { tag: '@engines' }, async ({ page }) => {
  await open(page, POND);
  await page.fill('#area', '12');
  await expect(verdict(page)).toHaveText('About 4,100 cubic metres');
  await page.selectOption('#surface', 'downtown');
  await expect(page.locator('#coefficient')).toHaveValue('0.83');
  await page.fill('#coefficient', '0,5');
  await page.fill('#depth', '2');
  await page.selectOption('#years', '25');
  await expect(page.locator('#storms [aria-pressed="true"]')).toContainText('25 years');
  await expect(page).toHaveURL(/\?years=25&station=6158355&area=12&of=downtown&c=0\.5&in=pond&deep=2&out=field2$/);
  const answer = await verdict(page).textContent();
  await expect(page.locator('#announcement')).toHaveText(`${answer}, in a 25-year storm at Toronto City, ON.`);
  await page.reload();
  await expect(verdict(page)).toHaveText(answer ?? '');
  await expect(page.locator('#coefficient')).toHaveValue('0.5');
  await expect(page.locator('#surface')).toHaveValue('downtown');
});

test('holds the water in a tank and on a parking lot', { tag: '@engines' }, async ({ page }) => {
  await open(page, POND);
  await page.selectOption('#kind', 'tank');
  // The depth stays what it was.
  await expect(page.locator('#depth')).toHaveValue('1.5');
  await expect(verdict(page)).toHaveText('About 1,740 cubic metres');
  await expect(page.locator('#fact-land')).toHaveText(/^If it’s square, it’s 34\sm by 34\sm inside\./);
  await expect(page.locator('.car')).toBeVisible();
  await page.selectOption('#kind', 'lot');
  await expect(page.locator('#depth')).toHaveValue('25');
  await expect(page.locator('#depth-unit')).toHaveText('cm');
  await expect(page.locator('#depth')).toHaveAttribute('aria-label', 'Depth of the water in centimetres');
  await expect(verdict(page)).toHaveText('About 1,510 cubic metres');
  await expect(page.locator('#fact-land')).toHaveText(/^29 puddles up to 25\sm across, .+ They cover 36% of the site\.$/);
  await expect(page.locator('#fact-empty')).toHaveText(/Ontario’s guide says it’s usually kept under an hour\.$/);
  await expect(page.locator('.pond-size')).toHaveText('29 puddles, each up to 25 m wide');
  await expect(page.locator('#pond .plan-water')).toHaveCount(29);
  // The quick rule is all there is on a parking lot.
  await expect(page.locator('.is-worst')).toHaveText(/^36\smin9621,510$/);
  await page.selectOption('#kind', 'pond');
  await expect(page.locator('#depth')).toHaveValue('1.5');
  await expect(page.locator('#depth-unit')).toHaveText('m');
  await expect(verdict(page)).toHaveText('About 1,690 cubic metres');
});

test('starts a flow of your own from the one it had', { tag: '@engines' }, async ({ page }) => {
  await open(page, POND);
  await expect(page.locator('#flow')).toBeHidden();
  await page.selectOption('#release', 'flow');
  await expect(page.locator('#flow')).toHaveValue('261');
  await expect(verdict(page)).toHaveText(/^About 1,(690|700)\scubic metres$/);
  await expect(page.locator('#fact-leave')).toHaveText(/^261\sL\/s, as you set it\./);
  await page.selectOption('#release', 'rate');
  await expect(page.locator('#flow')).toHaveValue('52.2');
  await page.fill('#flow', '2');
  await expect(verdict(page)).toHaveText(/^About 3,\d\d0\scubic metres$/);
  await expect(page.locator('#fact-leave')).toHaveText(/^10\sL\/s, or 2\sL\/s for each hectare\./);
  await expect(page.locator('#fact-hole')).toHaveText(/holes that small clog\. Most cities in Ontario take none under 75\smm\./);
  await expect(page).toHaveURL(/&out=rate&flow=2$/);
  // Almost no way out: longer rain than ECCC has would need more.
  await page.fill('#flow', '0.1');
  await expect(verdict(page)).toHaveText(/^At least [\d,]+\scubic metres$/);
  await page.selectOption('#release', 'field2');
  await expect(page.locator('#flow')).toBeHidden();
  await expect(verdict(page)).toHaveText('About 1,690 cubic metres');
});

test('says when nothing has to wait', { tag: '@engines' }, async ({ page }) => {
  await open(page, POND, '?years=2&area=5&of=park&c=0.18');
  await expect(verdict(page)).toHaveText('No pond needed');
  await expect(page.locator('#fact-leave')).toHaveText(/The site sends off no more than 188\sL\/s, so nothing has to wait\.$/);
  for (const fact of ['#fact-picture', '#fact-land', '#fact-rain', '#fact-hole', '#fact-empty', '#fact-deep', '#fact-range', '#pipe']) await expect(page.locator(fact)).toBeHidden();
  await expect(page.locator('.pond-reading')).toHaveText('Nothing has to wait');
  await expect(page.getByRole('button', { name: 'Let it rain' })).toBeDisabled();
  await expect(page.locator('#storms button').first()).toHaveText('2 years none');
  await expect(page.locator('#how-body')).toContainText('All of it may leave, so nothing has to wait.');
  await page.getByRole('button', { name: '100 years' }).click();
  await expect(verdict(page)).toHaveText(/^About 20\d\scubic metres$/);
  await expect(page.locator('#years')).toHaveValue('100');
  await expect(page.locator('#fact-land')).toBeVisible();
});

test('lets it rain', { tag: '@engines' }, async ({ page }) => {
  await open(page, POND);
  const [reading, amount] = [page.locator('.pond-reading'), page.locator('#pond svg > text').nth(1)];
  const drawing = page.locator('#pond svg');
  await centre(page, '#pond');
  await page.getByRole('button', { name: 'Let it rain' }).click();
  await expect(reading).toHaveText(/^\d\d?\smin: \d\d?\scm deep$/);
  await expect(amount).toHaveText(/^726\sL\/s in, \d+(\.\d)?\sL\/s out$/);
  await expect(drawing).toHaveClass(/is-raining/);
  await expect(amount).toHaveText(/^The rain is over, 2\d\d\sL\/s out$/, { timeout: 10_000 });
  await expect(drawing).not.toHaveClass(/is-raining/);
  await expect(reading).toHaveText('Full after 53 minutes', { timeout: 15_000 });
  await expect(drawing).not.toHaveClass(/is-playing/);
  // It can be stopped, and stops by itself when the question changes.
  await page.getByRole('button', { name: 'Let it rain' }).click();
  await expect(reading).toHaveText(/\smin:/);
  await page.getByRole('button', { name: 'Stop the storm' }).click();
  await expect(reading).toHaveText('Full after 53 minutes');
  await page.getByRole('button', { name: 'Let it rain' }).click();
  await expect(reading).toHaveText(/\smin:/);
  await page.selectOption('#kind', 'lot');
  await expect(reading).toHaveText('Full after 36 minutes');
  await expect(page.getByRole('button', { name: 'Let it rain' })).toBeVisible();
  await expect(drawing).not.toHaveClass(/is-raining|is-playing/);
});

test('finds a place, and offers the closest one that has all the data', async ({ page }) => {
  await open(page, POND);
  await page.locator('#station').click();
  await page.keyboard.type('moncton');
  await expect(suggestions(page).first()).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('#station')).toHaveValue(/^Moncton/);
  await expect(page.locator('#how-body')).toContainText('At Moncton');
  // Lake Cowichan has hourly data only.
  await open(page, POND, '?station=1012055');
  await expect(verdict(page)).toHaveText('No 10-minute data at Lake Cowichan');
  await expect(page.locator('#missing')).toHaveText(/^The page tries every length of rain up to a day\. ECCC’s analysis there starts at 1\shour\. Use .+ instead, \d+\skm away\.$/);
  for (const part of ['#facts', '#how', '#others']) await expect(page.locator(part)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Let it rain' })).toBeDisabled();
  await page.locator('#missing button').click();
  await expect(page.locator('#facts')).toBeVisible();
  await expect(verdict(page)).toBeFocused();
  await expect(verdict(page)).toHaveText(/^About [\d,]+\scubic metres$/);
});

test('says what is wrong with a number', async ({ page }) => {
  for (const [field, text, message] of [
    ['#area', '', 'Type how big the site is.'], ['#area', '41', 'That’s too big for this method. Above 40 ha, Toronto accepts only computer models for storage.'],
    ['#coefficient', '2', /^A runoff coefficient|^Type/], ['#depth', '9', 'Type a depth from 0.3 to 5 m.'],
  ] as const) {
    await open(page, POND);
    await page.fill(field, text);
    await expect(verdict(page)).toHaveText(message);
    await expect(page.locator(field)).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#facts')).toBeHidden();
    await expect(page.locator('#pond svg')).toHaveClass(/is-empty/);
  }
  // Arrow keys stop where the page does.
  await open(page, POND, '?deep=4.95&area=39.9');
  for (let i = 0; i < 3; i += 1) await page.locator('#depth').press('ArrowUp');
  await expect(page.locator('#depth')).toHaveValue('5');
  for (let i = 0; i < 3; i += 1) await page.locator('#area').press('ArrowUp');
  await expect(page.locator('#area')).toHaveValue('40');
  await expect(page.locator('#facts')).toBeVisible();
  await page.selectOption('#kind', 'lot');
  await page.fill('#depth', '6');
  for (let i = 0; i < 3; i += 1) await page.locator('#depth').press('ArrowDown');
  await expect(page.locator('#depth')).toHaveValue('5');
});

test('takes a site from the runoff tool and sends what leaves to the pipe tool', { tag: '@engines' }, async ({ page }) => {
  await open(page, FLOW, '?s=1200_roof_0.9&s=800_clay-flat_0.15&unit=m2&years=100&min=7&station=6158355');
  await page.getByRole('link', { name: 'Find a pond for it' }).click();
  await expect(verdict(page)).toHaveText('About 53.8 cubic metres');
  await expect(page.locator('#surface')).toHaveValue('mix');
  await expect(page.locator('#area')).toHaveValue('0.2');
  await expect(page.locator('#coefficient')).toHaveValue('0.6');
  await expect(page.locator('#how-body')).toContainText('Mixed ground lets 0.6 of the rain run off');
  await expect(page.locator('#how-body').getByRole('link', { name: 'How much water runs off?' })).toHaveAttribute('href', FLOW);
  await page.getByRole('link', { name: 'Find a pipe for what leaves' }).click();
  await expect(page.locator('#flow')).toHaveValue('10.5');
  await expect(verdict(page)).toHaveText(/^It needs a/);
  // A site too big for the pond tool has no link to it.
  await open(page, FLOW, '?s=60_homes_0.4&years=10&min=30&station=6158355');
  await expect(page.locator('#pipe')).toBeVisible();
  await expect(page.locator('#pond')).toBeHidden();
});

test('keeps its lines in place on a phone while numbers are typed', { tag: '@engines' }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, POND);
  await page.evaluate(() => document.fonts.ready);
  const tops = () => page.locator('#question .phrase').evaluateAll((phrases) => phrases.map((phrase) => Math.round(phrase.getBoundingClientRect().top)));
  const before = await tops();
  await page.fill('#area', '12.75');
  expect(await tops()).toEqual(before);
  await page.fill('#depth', '1.75');
  expect(await tops()).toEqual(before);
});
