import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { WEATHER, expect, open, suggestions, test, verdict } from './helpers';

const HOUR = 3_600_000;
const STORM: Record<string, number> = {
  '2024-07-16 09': 17.1, '2024-07-16 10': 13.7, '2024-07-16 11': 45, '2024-07-16 12': 7.8,
};
/** Answers in ECCC's place, so that the tests need neither its server nor its patience. Hours 03 to 05 of the 16th are missing. */
async function pretend(page: Page, { rain = true, status = 200 } = {}): Promise<void> {
  await page.route('https://api.weather.gc.ca/**', async (route) => {
    const url = new URL(route.request().url());
    const headers = { 'access-control-allow-origin': '*' };
    if (status !== 200) return route.fulfill({ status, headers, body: 'busy' });
    const [from, to] = (url.searchParams.get('datetime') as string).split('/').map((text) => Date.parse(`${text.replace(' ', 'T')}${text.length > 10 ? '' : 'T00:00:00'}Z`)) as [number, number];
    const hourly = url.pathname.includes('hourly');
    const features = [];
    for (let time = from; time <= to; time += hourly ? HOUR : 24 * HOUR) {
      const stamp = new Date(time).toISOString().slice(0, 19).replace('T', ' ');
      if (hourly && /07-16 0[345]/.test(stamp)) continue;
      features.push({ properties: hourly
        ? { LOCAL_DATE: stamp, UTC_DATE: new Date(time + 5 * HOUR).toISOString().slice(0, 19), PRECIP_AMOUNT: rain ? STORM[stamp.slice(0, 13)] ?? 0 : null, TEMP: 21 }
        : { LOCAL_DATE: stamp, TOTAL_PRECIPITATION: stamp.startsWith('2024-07-16') ? 83.6 : 0, MAX_TEMPERATURE: 27.7, MIN_TEMPERATURE: 19 } });
    }
    return route.fulfill({ headers, json: { numberMatched: features.length, features } });
  });
}

const DAYS = '?station=6158355&every=hour&from=2024-07-15&to=2024-07-18';

test('gets the hours, lists the gap and writes the file for SWMM', { tag: '@engines' }, async ({ page }) => {
  await pretend(page);
  await open(page, WEATHER, DAYS);
  await expect(verdict(page)).toHaveText('3 hours missing of 96, in 1 gap.');
  await expect(page.locator('#more')).toContainText('45\u00a0mm, 10:00 to 11:00');
  await expect(page.locator('#gaps tbody')).toContainText('2024-07-16 03:00');
  await expect(page.locator('#check-lead')).toContainText('add up to');
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'SWMM rain file' }).click()]);
  expect(readFileSync(await file.path(), 'utf8')).toContain('6158355 2024 07 16 10 00 45\r\n');
});

test('finds a station and asks for its days', { tag: '@engines' }, async ({ page }) => {
  await pretend(page);
  await open(page, WEATHER);
  await page.locator('#step').selectOption('day');
  await page.locator('#station').fill('halifax');
  await suggestions(page).first().click();
  await expect(page.locator('#station')).toHaveValue(/, NS$/);
  await page.locator('#from').fill('2024-07-01');
  await page.getByRole('button', { name: 'Get the data' }).click();
  await expect(verdict(page)).toHaveText('All 31 days, nothing missing.');
  await expect(page).toHaveURL(/every=day/);
  await expect(page.getByRole('button', { name: 'SWMM climate file' })).toBeVisible();
});

test('offers a station with rain when an airport has none', async ({ page }) => {
  await pretend(page, { rain: false });
  await open(page, WEATHER, DAYS);
  await expect(verdict(page)).toHaveText('No hourly rain here.');
  await expect(page.locator('#others button')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'SWMM rain file' })).toHaveCount(0);
});

test('refuses dates that make no sense', async ({ page }) => {
  await open(page, WEATHER);
  await page.locator('#from').fill('2024-08-10');
  await page.getByRole('button', { name: 'Get the data' }).click();
  await expect(page.locator('#problem')).toHaveText('The first date is after the last one.');
});

test('says so when ECCC does not answer', async ({ page, quiet }) => {
  test.setTimeout(90_000);
  await pretend(page, { status: 503 });
  await open(page, WEATHER, DAYS);
  await expect(verdict(page)).toHaveText('ECCC isn’t answering.', { timeout: 40_000 });
  // The browser logs each 503 itself.
  quiet.length = 0;
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`has no accessibility problems with an answer, ${colorScheme}`, async ({ page }) => {
    await pretend(page);
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await open(page, WEATHER, '?station=6158355&every=hour&from=2023-01-01&to=2024-12-31');
    await expect(page.locator('#check-lead')).not.toBeEmpty();
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(', ')}`)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    }
  });
}
