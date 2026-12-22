import {
  FLOW, PIPE, centre, expect, open, test, verdict,
} from './helpers';

const EXAMPLE = '?s=2_homes_0.4&years=10&min=10&station=6158355';

test('opens on the example, answered', { tag: '@engines' }, async ({ page }) => {
  await open(page, FLOW);
  await expect(verdict(page)).toHaveText('About 254 litres a second');
  await expect(page.locator('#fact-picture')).toHaveText('that fills 1.7 bathtubs of 150 litres every second.');
  await expect(page.locator('#fact-rain')).toHaveText('falls at 114 mm/h, the hardest 10-minute rain in 10 years on average at Toronto City.');
  await expect(page.locator('#fact-share')).toHaveText('40% runs off at the peak. That share is the runoff coefficient C, usually 0.3 to 0.5 for single-family homes.');
  await expect(page.locator('#fact-range')).toContainText('With 77 years of data, the rain alone leaves room for 227 to 282 L/s.');
  await expect(page.locator('#rack svg')).toHaveAttribute('aria-label', /^Test tubes filled to the flow of each storm: 167\sL\/s in a 2-year storm, .*494\sL\/s in a 200-year storm\.$/);
  await expect(page.locator('#how-body')).toContainText('= 0.4 × 114.4 × 2');
  await expect(page.locator('#fact-big')).toBeHidden();
  await expect(page.locator('#raise')).toBeHidden();
});

test('follows what is typed and keeps it in the address', { tag: '@engines' }, async ({ page }) => {
  await open(page, FLOW);
  await page.getByLabel('Area', { exact: true }).fill('3.5');
  await expect(verdict(page)).toHaveText('About 445 litres a second');
  await page.getByLabel('Runoff coefficient').fill('0,8');
  await expect(verdict(page)).toHaveText('About 890 litres a second');
  await page.getByLabel('Minutes for the far corner to drain').fill('5');
  await expect(verdict(page)).toHaveText('About 1.34 cubic metres a second');
  await expect(page.locator('#fact-rain')).toContainText('5-minute rain');
  await expect(page).toHaveURL(/\?s=3\.5_homes_0\.8&years=10&min=5&station=6158355$/);
  await expect(page.locator('#announcement')).toHaveText('About 1.34 cubic metres a second in a 10-year storm at Toronto City, ON.');
  await page.reload();
  await expect(verdict(page)).toHaveText('About 1.34 cubic metres a second');
  await expect(page.getByLabel('Area', { exact: true })).toHaveValue('3.5');
});

test('adds up several surfaces, in any unit', { tag: '@engines' }, async ({ page }) => {
  await open(page, FLOW);
  await page.getByRole('button', { name: 'Add a surface' }).click();
  const second = page.getByLabel('Area of surface 2');
  await expect(second).toBeFocused();
  await expect(page.getByLabel('Surface 2', { exact: true })).toHaveValue('pavement');
  await second.fill('1');
  // (2 × 0.4 + 1 × 0.88) ÷ 3 = 0.56 of 114.4 mm/h on 3 ha.
  await expect(verdict(page)).toHaveText('About 534 litres a second');
  await expect(page.locator('#fact-share')).toHaveText('56% runs off at the peak. That share is the runoff coefficient C, averaged over the 2 surfaces by their area.');
  await expect(page.locator('#how-body')).toContainText('(2 × 0.4');
  await page.getByLabel('Surface 2', { exact: true }).selectOption('park');
  await expect(page.getByLabel('Runoff coefficient of surface 2')).toHaveValue('0.18');
  await page.getByLabel('Unit of area').selectOption('ac');
  await expect(page.getByLabel('Unit of area')).toBeFocused();
  await expect(page).toHaveURL(/\?s=2_homes_0\.4&s=1_park_0\.18&unit=ac&/);
  await page.getByRole('button', { name: 'Remove surface 1' }).click();
  await expect(page.getByLabel('Surface', { exact: true })).toHaveValue('park');
  await expect(page.getByRole('button', { name: /^Remove/ })).toHaveCount(0);
  await expect(page).toHaveURL(/\?s=1_park_0\.18&unit=ac&/);
  // Six surfaces are the most.
  const add = page.getByRole('button', { name: 'Add a surface' });
  for (let i = 0; i < 5; i += 1) await add.click();
  await expect(add).toBeHidden();
  await expect(page.locator('.patch')).toHaveCount(6);
});

test('gives rare storms the usual extra, unless it is left out', async ({ page }) => {
  await open(page, FLOW, '?s=2_homes_0.4&years=100&min=10&station=6158355');
  await expect(verdict(page)).toHaveText('About 453 litres a second');
  await expect(page.locator('#fact-share')).toContainText('50% runs off');
  await expect(page.locator('#fact-raise')).toHaveText('That includes 25% extra, because the ground is soaked by the time a storm this rare peaks.');
  await page.getByRole('button', { name: 'Leave that out' }).click();
  await expect(verdict(page)).toHaveText('About 363 litres a second');
  await expect(page.locator('#fact-raise')).toBeHidden();
  await expect(page).toHaveURL(/&raise=0$/);
  await page.reload();
  await expect(verdict(page)).toHaveText('About 363 litres a second');
  await page.getByRole('button', { name: 'Add the usual extra for a storm this rare' }).click();
  await expect(verdict(page)).toHaveText('About 453 litres a second');
});

test('takes the storm of the test tube that is pressed', { tag: '@engines' }, async ({ page, isMobile }) => {
  await open(page, FLOW);
  await centre(page, '#rack svg');
  const tube = await page.locator('.rack-touch').nth(5).boundingBox();
  if (!tube) throw new Error('No test tube');
  const at = [tube.x + tube.width / 2, tube.y + tube.height / 2] as const;
  if (isMobile) await page.touchscreen.tap(...at);
  else await page.mouse.click(...at);
  await expect(page.locator('#years')).toHaveValue('100');
  await expect(verdict(page)).toHaveText('About 453 litres a second');
  await expect(page.locator('.rack-tube').nth(5)).toHaveClass(/is-chosen/);
});

test('works out how long the far corner takes', async ({ page }) => {
  await open(page, FLOW, EXAMPLE);
  const pressed = page.locator('.choice[aria-pressed="true"]');
  await expect(pressed).toHaveText(['10 min', '10 min']);
  await page.getByRole('button', { name: '20 min' }).click();
  await expect(page.locator('#minutes')).toHaveValue('20');
  await expect(pressed).toHaveText(['20 min']);
  // 0.057 × 150 ÷ (2^0.2 × 2^0.1) is 6.9, and the Airport formula gives 3.26 × 0.7 × √150 ÷ 2^0.33 = 22.2.
  const answer = page.locator('#time-answer');
  await expect(answer).toHaveText('About 7 minutes by the Bransby Williams formula, the usual one for C from 0.4 up. The Airport formula gives 22 minutes.');
  await page.getByRole('button', { name: 'Use 7 minutes' }).click();
  await expect(page.locator('#minutes')).toHaveValue('7');
  await expect(page.getByRole('button', { name: 'Using 7 minutes' })).toBeDisabled();
  // Softer ground turns the formulas around.
  await page.getByLabel('Runoff coefficient').fill('0.2');
  await expect(answer).toContainText('About 29 minutes by the Airport formula');
  await page.getByLabel('Longest path in metres').fill('10');
  await expect(answer).toContainText('About 7 minutes');
  await page.getByLabel('Longest path in metres').fill('2');
  await expect(answer).toContainText('ECCC’s data starts at 5 minutes, so use that.');
  await page.getByLabel('Slope in percent').fill('');
  await expect(answer).toHaveText('Type a distance in metres and a slope in % above 0.');
  await expect(page.locator('#time-use')).toBeHidden();
});

test('says what is wrong with a site it cannot read', async ({ page }) => {
  await open(page, FLOW);
  for (const [label, typed, expected, good] of [
    ['Area', '', 'Type the area', '2'], ['Area', '99999', 'far too big', '2'], ['Runoff coefficient', '40', 'can’t be more than 1', '0.4'], ['Runoff coefficient', '0', 'from 0.01 to 1', '0.4'],
    ['Minutes for the far corner to drain', '2', 'starts at 5 minutes', '10'], ['Minutes for the far corner to drain', 'x', 'isn’t a number of minutes', '10'],
  ] as const) {
    const field = page.getByLabel(label, { exact: true });
    await field.fill(typed);
    await expect(verdict(page)).toContainText(expected);
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#facts')).toBeHidden();
    await expect(page.locator('#how')).toBeHidden();
    await expect(page.locator('.rack')).toHaveClass(/is-empty/);
    await field.fill(good);
    await expect(verdict(page)).toHaveText('About 254 litres a second');
    await expect(field).toHaveAttribute('aria-invalid', 'false');
  }
});

test('offers the closest station when this one lacks the duration', async ({ page }) => {
  await open(page, FLOW, '?s=2_homes_0.4&years=10&min=10&station=1012055');
  await expect(verdict(page)).toHaveText('No 10-minute data at Lake Cowichan');
  await expect(page.locator('#missing')).toHaveText(/^ECCC’s analysis there starts at 1\shour\. Use .+, BC instead, \d+\skm away, or type a longer time\.$/);
  await page.locator('#missing button').click();
  await expect(verdict(page)).toContainText('litres a second');
  await expect(verdict(page)).toBeFocused();
  await expect(page.locator('#station')).toHaveValue(/, BC$/);
});

test('warns about a site that is too big for the method', async ({ page }) => {
  await open(page, FLOW, '?s=80_homes_0.4&years=10&min=30&station=6158355');
  await expect(page.locator('#fact-big')).toBeHidden();
  await page.getByLabel('Area', { exact: true }).fill('81');
  await expect(page.locator('#fact-big')).toBeVisible();
});

test('takes its flow to the pipe', { tag: '@engines' }, async ({ page }) => {
  await open(page, FLOW, '?s=2_homes_0.4&years=100&min=10&station=6158355');
  await page.getByRole('link', { name: 'Find a pipe for it' }).click();
  await expect(page).toHaveURL(new RegExp(`${PIPE}\\?flow=453`));
  await expect(page.locator('#flow')).toHaveValue('453');
  await expect(verdict(page)).toHaveText('It needs a 600 mm pipe');
  await page.goBack();
  await expect(verdict(page)).toHaveText('About 453 litres a second');
  await page.getByLabel('Area', { exact: true }).fill('20');
  await page.getByRole('link', { name: 'Find a pipe for it' }).click();
  await expect(page.locator('#flow')).toHaveValue('4.53');
  await expect(page.locator('#unit')).toHaveValue('m3');
});

test('keeps its lines in place on a phone while numbers are typed', { tag: '@engines' }, async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 839 });
  await open(page, FLOW);
  const tops = () => Promise.all(['#station', '#years', '#minutes', '#verdict'].map(async (field) => (await page.locator(field).boundingBox())?.y));
  const before = await tops();
  await page.getByLabel('Area', { exact: true }).fill('12.5');
  await page.locator('#minutes').fill('1440');
  await page.locator('#years').selectOption('200');
  await expect(verdict(page)).toContainText('76');
  expect(await tops()).toEqual(before);
});
