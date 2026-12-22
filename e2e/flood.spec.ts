import {
  FLOOD, centre, expect, open, suggestions, test, verdict,
} from './helpers';

test('opens on the example, answered', { tag: '@engines' }, async ({ page }) => {
  await open(page, FLOOD);
  await expect(verdict(page)).toHaveText('Yes, 9 cm deep from curb to curb');
  await expect(page.locator('#fact-split')).toHaveText('The storm sends 680 L/s to this street. The pipe takes 285 L/s, and the other 395 L/s runs along the curbs.');
  await expect(page.locator('#fact-rule')).toHaveText(/^Not Toronto\./);
  await expect(page.locator('#fact-child')).toHaveText(/^It’s within Toronto’s limit, which is what a 20\skg child can withstand: 36\scm at this speed, 0\.95\sm\/s\./);
  await expect(page.locator('#fact-alone')).toHaveText(/^The 2-year storm, but not the 5-year one\./);
  await expect(page.locator('#fact-dry')).toHaveText('A 675 mm pipe. It would take the whole storm. Try 675 mm');
  await expect(page.locator('#fact-leaves')).toHaveText('With half of them blocked, the pipe gets only half as much as it can take, and the water on the street gets 10 cm deep.');
  await expect(page.locator('#street svg')).toHaveAttribute('aria-label', /^A street cut across at the curb, next to rubber boots and a duck for scale\. The water is 9\scm deep at the curb, and the 450\smm pipe under it is full\.$/);
  await expect(page.locator('#how-body')).toContainText('d = 0.0912 m, or 9 cm');
  await expect(page.locator('#storms [aria-pressed="true"]')).toHaveText('100 years 9 cm');
});

test('follows what is typed and keeps it in the address', { tag: '@engines' }, async ({ page }) => {
  await open(page, FLOOD);
  await page.selectOption('#size', '300');
  await expect(verdict(page)).toHaveText('Yes, 11 cm deep from curb to curb');
  await page.fill('#area', '9');
  await expect(verdict(page)).toHaveText('Yes, 18 cm deep and over the curbs');
  await page.fill('#slope', '0,2');
  await expect(verdict(page)).toHaveText('Yes, 26 cm deep and over the curbs');
  await page.selectOption('#surface', 'downtown');
  await expect(verdict(page)).toHaveText('Yes, 36 cm deep, into the front yards');
  await page.selectOption('#years', '25');
  await expect(verdict(page)).toHaveText('Yes, 32 cm deep, into the front yards');
  await expect(page.locator('#storms [aria-pressed="true"]')).toContainText('25 years');
  await expect(page).toHaveURL(/\?years=25&station=6158355&ha=9&of=downtown&mm=300&slope=0\.2$/);
  const answer = await verdict(page).textContent();
  await expect(page.locator('#announcement')).toHaveText(`${answer}, in a 25-year storm at Toronto City, ON.`);
  await page.reload();
  await expect(verdict(page)).toHaveText(answer ?? '');
  await expect(page.locator('#surface')).toHaveValue('downtown');
  await expect(page.locator('#size')).toHaveValue('300');
});

test('puts another storm on the street', { tag: '@engines' }, async ({ page }) => {
  await open(page, FLOOD);
  const storm = (years: number) => page.getByRole('button', { name: `${years} years` });
  await expect(page.locator('#storms button')).toHaveText(['2 years dry', '5 years 4 cm', '10 years 5 cm', '25 years 7 cm', '50 years 8 cm', '100 years 9 cm', '200 years 10 cm']);
  await storm(2).first().click();
  await expect(verdict(page)).toHaveText('No, the pipe takes it all');
  await expect(page.locator('#years')).toHaveValue('2');
  await expect(page.locator('#fact-split')).toHaveText('The storm sends 251 L/s to this street, and the pipe takes all of it. It runs 73% full.');
  for (const fact of ['#fact-rule', '#fact-child', '#fact-dry']) await expect(page.locator(fact)).toBeHidden();
  await expect(page.locator('.street-reading')).toHaveText('The street is dry');
  await expect(page.locator('#how-body')).toContainText('so the street stays dry');
  await storm(200).click();
  await expect(verdict(page)).toHaveText('Yes, 10 cm deep from curb to curb');
  await expect(page.locator('#fact-rule')).toHaveText(/^Toronto sets no limit for a storm this rare\./);
});

test('finds the pipe that keeps the street dry', async ({ page }) => {
  await open(page, FLOOD);
  await page.getByRole('button', { name: 'Try 675 mm' }).click();
  await expect(verdict(page)).toHaveText('No, the pipe takes it all');
  await expect(verdict(page)).toBeFocused();
  await expect(page.locator('#size')).toHaveValue('675');
  // Bigger ones than the page draws are for the pipe tool, on the same slope.
  await open(page, FLOOD, '?ha=8&slope=0.5');
  await expect(page.locator('#fact-dry')).toHaveText('No single pipe here would. Find a pipe for it');
  await page.getByRole('link', { name: 'Find a pipe for it' }).click();
  await expect(verdict(page)).toHaveText('It needs a 1050 mm pipe');
  await expect(page.locator('#flow')).toHaveValue('1.81');
  await expect(page.locator('#slope')).toHaveValue('0.5');
});

test('lets it rain', { tag: '@engines' }, async ({ page }) => {
  await open(page, FLOOD);
  const reading = page.locator('.street-reading');
  await centre(page, '#street');
  await page.getByRole('button', { name: 'Let it rain' }).click();
  await expect(reading).toHaveText(/^Minute \d: dry$/);
  await expect(page.locator('.street-amount')).toBeEmpty();
  await expect(reading).toHaveText(/^Minute [4-9]: \d\scm$/);
  await expect(reading).toHaveText('9 cm deep', { timeout: 15_000 });
  await expect(page.locator('.street-amount')).toHaveText('395 L/s on the street');
  // It can be stopped, and stops by itself when the question changes.
  await page.getByRole('button', { name: 'Let it rain' }).click();
  await expect(reading).toHaveText(/^Minute/);
  await page.getByRole('button', { name: 'Stop the storm' }).click();
  await expect(reading).toHaveText('9 cm deep');
  await page.getByRole('button', { name: 'Let it rain' }).click();
  await expect(reading).toHaveText(/^Minute/);
  await page.selectOption('#years', '2');
  await expect(reading).toHaveText('The street is dry');
  await expect(page.getByRole('button', { name: 'Let it rain' })).toBeVisible();
  await expect(page.locator('.street')).not.toHaveClass(/is-raining/);
});

test('finds a place, and offers the closest one that has the data', async ({ page }) => {
  await open(page, FLOOD);
  await page.locator('#station').click();
  await page.keyboard.type('moncton');
  await expect(suggestions(page).first()).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('#station')).toHaveValue(/^Moncton/);
  await expect(page.locator('#how-body')).toContainText('At Moncton');
  // Cowichan Lake Forestry has hourly data only.
  await open(page, FLOOD, '?station=1012055');
  await expect(verdict(page)).toHaveText(/^No 10-minute data at /);
  await expect(page.locator('#missing')).toHaveText(/^ECCC’s analysis there starts at 1\shour\. Use .+ instead, \d+\skm away\.$/);
  for (const part of ['#facts', '#how', '#others']) await expect(page.locator(part)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Let it rain' })).toBeDisabled();
  await page.locator('#missing button').click();
  await expect(page.locator('#facts')).toBeVisible();
  await expect(verdict(page)).toBeFocused();
  await expect(page.getByRole('button', { name: 'Let it rain' })).toBeEnabled();
});

test('says what is wrong with a number', async ({ page }) => {
  await open(page, FLOOD);
  for (const [field, text, message] of [['#area', '', 'Type how many hectares drain to the street.'], ['#area', '40', 'That’s too much for one street. Type an area up to 10 ha.'], ['#slope', '0', 'Type a slope of at least 0.1%. On a flatter street the water just stands.']] as const) {
    await open(page, FLOOD);
    await page.fill(field, text);
    await expect(verdict(page)).toHaveText(message);
    await expect(page.locator(field)).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#facts')).toBeHidden();
    await expect(page.locator('.street')).toHaveClass(/is-empty/);
    // The duck stands on the dry road.
    const [duck, boots] = await Promise.all(['.duck', '.boot'].map((part) => page.locator(part).first().boundingBox()));
    expect(Math.abs((duck?.y ?? 0) + (duck?.height ?? 0) - (boots?.y ?? 0) - (boots?.height ?? 0))).toBeLessThan(12);
  }
  // Arrow keys go from tenth to tenth.
  await page.fill('#slope', '1');
  await page.locator('#slope').press('ArrowUp');
  await expect(page.locator('#slope')).toHaveValue('1.1');
  await page.locator('#area').press('ArrowDown');
  await expect(page.locator('#area')).toHaveValue('2.9');
});

test('keeps its lines in place on a phone while numbers are typed', { tag: '@engines' }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, FLOOD);
  await page.evaluate(() => document.fonts.ready);
  const tops = () => page.locator('#question .phrase').evaluateAll((phrases) => phrases.map((phrase) => Math.round(phrase.getBoundingClientRect().top)));
  const before = await tops();
  await page.fill('#area', '9.75');
  expect(await tops()).toEqual(before);
  await page.fill('#slope', '12.25');
  expect(await tops()).toEqual(before);
});
