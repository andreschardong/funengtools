import AxeBuilder from '@axe-core/playwright';
import {
  STORM, expect, openStorm, suggestions, test,
} from './helpers';

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 900 };

for (const colorScheme of ['light', 'dark'] as const) {
  for (const [device, viewport] of [['phone', PHONE], ['desktop', DESKTOP]] as const) {
    test(`has no accessibility problems, ${colorScheme}, ${device}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.setViewportSize(viewport);
      const check = async (): Promise<void> => {
        const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
        expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(', ')}`)).toEqual([]);
      };
      await page.goto('/');
      await check();
      await openStorm(page);
      await expect(page.locator('#map-summary')).not.toBeEmpty();
      await page.getByText('See the numbers by province').click();
      await check();
      await page.locator('#station').click();
      await page.keyboard.type('ott');
      await expect(suggestions(page).first()).toBeVisible();
      await check();
      await page.fill('#depth', 'x');
      await check();
    });
  }
}

test('fits every screen without sideways scrolling', { tag: '@engines' }, async ({ page }) => {
  // Six pages at eleven widths each.
  test.slow();
  const extra = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  for (const path of ['/', '/404', STORM, `${STORM}?mm=100&min=120&station=6158355`, `${STORM}?mm=45&min=180&station=8103201`, `${STORM}?mm=9&min=5&station=1012055`]) {
    await page.goto(path);
    for (const width of [320, 360, 390, 600, 740, 820, 999, 1000, 1024, 1280, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await extra(), `${path} at ${width}`).toBeLessThanOrEqual(0);
      if (!path.startsWith(STORM)) continue;
      // The suggestions hang below a field that can be anywhere on the line.
      await page.locator('#station').fill('wa');
      await expect(suggestions(page).first()).toBeVisible();
      expect(await extra(), `${path} at ${width} with suggestions`).toBeLessThanOrEqual(0);
      await page.keyboard.press('Escape');
    }
  }
});

test('shows the working whole on the smallest phones', { tag: '@engines' }, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  // Moresby Island has the deepest rain in the country, and so the longest numbers.
  for (const query of ['', '?mm=312.25&min=1440&station=10551R8']) {
    await openStorm(page, query);
    await expect(page.locator('.marks tbody tr')).toHaveCount(7);
    const cut = await page.locator('.marks-block, .formula').evaluateAll((boxes) => boxes.filter((box) => {
      const right = Math.max(...[...box.querySelectorAll('.nowrap, table')].map((part) => part.getBoundingClientRect().right));
      return right > box.getBoundingClientRect().right + 0.5;
    }).map((box) => box.textContent));
    expect(cut).toEqual([]);
  }
});

test('links the home page to both tools', { tag: '@engines' }, async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'ECCC Rainfall IDF Explorer' })).toHaveAttribute('href', 'https://eccc-idf-explorer.andreschardong.com/');
  await page.getByRole('link', { name: 'How rare was that storm?' }).click();
  // The page soon adds the storm it shows to its address.
  await expect(page).toHaveURL(new RegExp(`${STORM}(\\?|$)`));
  await page.getByRole('link', { name: 'Fun Eng Tools' }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('answers a wrong address with a real 404 and a way back', async ({ page, quiet }) => {
  const response = await page.goto('/no-such-tool/');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nothing hangs here');
  await page.getByRole('link', { name: 'See all tools' }).click();
  await expect(page).toHaveURL(/\/$/);
  // The browser logs the 404 itself.
  quiet.length = 0;
});

test('sends the security headers', async ({ request }) => {
  const headers = (await request.get(STORM)).headers();
  expect(headers['content-security-policy']).toContain("default-src 'none'");
  expect(headers['content-security-policy']).not.toContain('unsafe');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['permissions-policy']).toContain('geolocation=(self)');
});

test('talks to no other site', async ({ page }) => {
  const elsewhere: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).host !== new URL(page.url() === 'about:blank' ? request.url() : page.url()).host) elsewhere.push(request.url());
  });
  await openStorm(page);
  await page.locator('#station').click();
  await page.keyboard.type('calgary');
  await page.keyboard.press('Enter');
  await expect(page.locator('#station')).toHaveValue(/^Calgary/);
  expect(elsewhere).toEqual([]);
  expect(await page.context().cookies()).toEqual([]);
});
