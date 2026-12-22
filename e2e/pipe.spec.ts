import {
  PIPE, centre, expect, open, test, verdict,
} from './helpers';

test('opens on the example, answered', { tag: '@engines' }, async ({ page }) => {
  await open(page, PIPE);
  await expect(verdict(page)).toHaveText('It needs a 450 mm pipe');
  await expect(page.locator('#fact-full')).toHaveText('The water is 331 mm deep, 74% of the pipe’s height.');
  await expect(page.locator('#fact-speed')).toHaveText('2 m/s, about as fast as a jog.');
  await expect(page.locator('#fact-limit')).toHaveText('Full, it runs at 1.8 m/s, within the 0.75 to 6 m/s that Ontario asks for.');
  await expect(page.locator('#fact-room')).toHaveText('Full, the pipe carries 285 L/s, which leaves room for 12% more water.');
  await expect(page.locator('#fact-other')).toHaveText('A 375 mm pipe would do on a 2.1% slope.');
  await expect(page.locator('#fact-street')).toBeHidden();
  await expect(page.locator('#pipe svg')).toHaveAttribute('aria-label', /^A 450\smm pipe cut across, 74% full of water, with a rubber duck for scale\.$/);
  await expect(page.locator('#how-body')).toContainText('= 0.285 m³/s');
  await expect(page.locator('.other[aria-pressed="true"]')).toHaveText('450 mm 74% full');
});

test('follows what is typed and keeps it in the address', { tag: '@engines' }, async ({ page }) => {
  await open(page, PIPE);
  await page.fill('#flow', '1000');
  await expect(verdict(page)).toHaveText('It needs a 750 mm pipe');
  await page.fill('#slope', '0,5');
  await expect(verdict(page)).toHaveText('It needs a 825 mm pipe');
  await page.selectOption('#material', 'steel');
  await expect(page.locator('#roughness')).toHaveValue('0.024');
  await expect(verdict(page)).toHaveText('It needs a 1200 mm pipe');
  await page.selectOption('#unit', 'm3');
  await expect(page.locator('#flow')).toHaveValue('1');
  await expect(verdict(page)).toHaveText('It needs a 1200 mm pipe');
  await page.fill('#roughness', '0.022');
  await expect(verdict(page)).toHaveText('It needs a 1000 mm pipe');
  await expect(page).toHaveURL(/\?flow=1&unit=m3&pipe=steel&n=0\.022&slope=0\.5$/);
  await expect(page.locator('#announcement')).toHaveText('It needs a 1000 mm pipe.');
  await page.reload();
  await expect(verdict(page)).toHaveText('It needs a 1000 mm pipe');
  await expect(page.locator('#material')).toHaveValue('steel');
});

test('tries other sizes', { tag: '@engines' }, async ({ page }) => {
  await open(page, PIPE);
  const size = (name: string) => page.getByRole('button', { name });
  await size('375 mm').click();
  await expect(verdict(page)).toHaveText('A 375 mm pipe is too small');
  await expect(size('375 mm')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#fact-full-title')).toHaveText('What happens?');
  await expect(page.locator('#fact-full')).toHaveText('Full, the pipe carries 175 L/s. The other 78.7 L/s backs up.');
  await expect(page.locator('#fact-speed')).toBeHidden();
  await expect(page.locator('#fact-other')).toHaveText('This pipe on a 2.1% slope, or a 450 mm pipe on this one. Use 450 mm');
  await expect(page.locator('.pipe-needed')).toBeVisible();
  await expect(page).toHaveURL(/&mm=375$/);
  await size('Use 450 mm').click();
  await expect(verdict(page)).toHaveText('It needs a 450 mm pipe');
  await expect(verdict(page)).toBeFocused();
  await expect(page).not.toHaveURL(/mm=/);
  await size('750 mm').click();
  await expect(verdict(page)).toHaveText('A 750 mm pipe has room to spare');
  await expect(page.locator('#fact-other')).toHaveText('The smallest that fits is 450 mm. Use 450 mm');
  // A size that steel pipe is not made in goes back to the smallest that fits.
  await page.goto(`${PIPE}?flow=254&mm=525`);
  await expect(verdict(page)).toHaveText('A 525 mm pipe has room to spare');
  await page.selectOption('#material', 'steel');
  await expect(verdict(page)).toHaveText('It needs a 600 mm pipe');
});

test('sends more or less water through when the level is moved', { tag: '@engines' }, async ({ page }) => {
  await open(page, PIPE);
  await centre(page, '#pipe svg');
  const box = async (selector: string) => {
    const found = await page.locator(selector).boundingBox();
    if (!found) throw new Error(`No ${selector}`);
    return found;
  };
  const tag = await box('.pipe-tag');
  const [x, y] = [tag.x + tag.width / 2, tag.y + tag.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 60, { steps: 6 });
  await page.mouse.up();
  const lower = Number(await page.locator('#flow').inputValue());
  expect(lower).toBeGreaterThan(60);
  expect(lower).toBeLessThan(200);
  // The size stays, although a smaller one would do now.
  await expect(verdict(page)).toHaveText('A 450 mm pipe has room to spare');
  await page.mouse.move(x, y - 200);
  await expect(page.locator('#flow')).toHaveValue(String(lower));
  // A press inside the pipe moves the water there, and never past what it carries.
  const air = await box('.pipe-air');
  await page.mouse.click(air.x + air.width / 2, air.y + air.height / 2);
  await expect(page.locator('#fact-full')).toContainText('50% of the pipe’s height');
  await page.mouse.click(air.x + air.width / 2, air.y + 6);
  await expect(page.locator('#fact-full')).toContainText('82% of the pipe’s height');
  await expect(page.locator('#flow')).toHaveValue('285');
  await expect(verdict(page)).toHaveText('It needs a 450 mm pipe');
});

test('works out the slope from a drop and a length', async ({ page }) => {
  await open(page, PIPE);
  await expect(page.locator('#slope-answer')).toHaveText('That’s a 0.625% slope.');
  await expect(page.locator('#slope-clean')).toHaveText('A full 450 mm pipe stays clean, at 0.75 m/s, from a slope of 0.175%.');
  await page.getByRole('button', { name: 'Use 0.625%' }).click();
  await expect(page.locator('#slope')).toHaveValue('0.625');
  await expect(verdict(page)).toHaveText('It needs a 525 mm pipe');
  await expect(page.getByRole('button', { name: 'Using 0.625%' })).toBeDisabled();
  await page.getByLabel('Drop in metres').fill('200');
  await expect(page.locator('#slope-answer')).toHaveText('That’s 250%. Type a slope up to 100%, which is 45°.');
  await page.getByLabel('Length in metres').fill('0');
  await expect(page.locator('#slope-answer')).toHaveText('Type a drop and a length in metres above 0.');
  await expect(page.locator('#slope-use')).toBeHidden();
});

test('says what is wrong with a pipe it cannot read', async ({ page }) => {
  await open(page, PIPE);
  for (const [id, typed, expected, good] of [
    ['#flow', '', 'Type how much water', '254'], ['#flow', 'lots', 'isn’t a flow', '254'], ['#roughness', '1', 'from 0.005 to 0.1', '0.013'], ['#slope', '0', 'at least 0.01%', '1'],
  ] as const) {
    await page.fill(id, typed);
    await expect(verdict(page)).toContainText(expected);
    await expect(page.locator(id)).toHaveAttribute('aria-invalid', 'true');
    for (const part of ['#facts', '#how', '#others']) await expect(page.locator(part)).toBeHidden();
    await expect(page.locator('.pipe')).toHaveClass(/is-empty/);
    await page.fill(id, good);
    await expect(verdict(page)).toHaveText('It needs a 450 mm pipe');
  }
});

test('says so when no single pipe is big enough', async ({ page }) => {
  await open(page, PIPE, '?flow=80&unit=m3&pipe=paved&slope=0.4');
  await expect(verdict(page)).toHaveText('Too much for one pipe');
  await expect(page.locator('#more')).toHaveText('The largest standard size, 3600 mm, carries 30 m³/s on this slope.');
  await expect(page.locator('#fact-other')).toHaveText('This pipe on a 2.84% slope, or 3 of these pipes side by side.');
  await expect(page.locator('.pipe-needed')).toBeHidden();
  await expect(page.locator('.other[aria-pressed="true"]')).toHaveText('3600 mm too small');
});

test('mentions the smallest pipe allowed under a street', async ({ page }) => {
  await open(page, PIPE, '?flow=9&slope=0.4');
  await expect(verdict(page)).toHaveText('It needs a 150 mm pipe');
  await expect(page.locator('#fact-street')).toBeVisible();
  // There is no smaller size to offer.
  await expect(page.locator('#fact-other')).toBeHidden();
});

test('changes its numbers with the arrow keys', async ({ page }) => {
  await open(page, PIPE);
  const press = async (id: string, key: string): Promise<string> => {
    await page.focus(id);
    await page.keyboard.press(key);
    return page.locator(id).inputValue();
  };
  expect(await press('#flow', 'ArrowUp')).toBe('264');
  expect(await press('#roughness', 'ArrowUp')).toBe('0.014');
  expect(await press('#slope', 'ArrowDown')).toBe('0.9');
  expect(await press('#slope', 'ArrowUp')).toBe('0.91');
});

test('keeps its lines in place on a phone while numbers are typed', { tag: '@engines' }, async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 839 });
  await open(page, PIPE);
  const tops = () => Promise.all(['#material', '#roughness', '#slope', '#verdict'].map(async (field) => (await page.locator(field).boundingBox())?.y));
  const before = await tops();
  await page.fill('#flow', '1234.5');
  await page.fill('#slope', '12.25');
  await page.selectOption('#material', 'steel');
  await expect(verdict(page)).toContainText('mm pipe');
  expect(await tops()).toEqual(before);
});
