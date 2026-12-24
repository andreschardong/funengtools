import AxeBuilder from '@axe-core/playwright';
import {
  FLOOD, FLOW, GARDEN, PIPE, POND, QUIZ, STORM, SWMM, WEATHER, expect, open, openStorm, suggestions, test,
} from './helpers';

const TOOLS = [SWMM, WEATHER, STORM, FLOW, PIPE, FLOOD, POND, GARDEN, QUIZ];
/** The tools whose question names a place. */
const PLACES = [WEATHER, STORM, FLOW, FLOOD, POND, GARDEN];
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

    test(`has no accessibility problems in the newer tools, ${colorScheme}, ${device}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.setViewportSize(viewport);
      const check = async (path: string): Promise<void> => {
        if (path) await open(page, path);
        const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
        expect(violations.map(({ id, nodes }) => `${path} ${id}: ${nodes.map(({ target }) => target.join(' ')).join(', ')}`)).toEqual([]);
      };
      // A site of several surfaces in a rare storm, one without data, a pipe that fits, one that does not, a wet and a dry street,
      // a pond, a parking lot with a flow of its own, and a site that needs neither, and a rain garden, none, and one that no roof fits.
      await check(`${FLOW}?s=1200_roof_0.9&s=800_clay-flat_0.15&unit=m2&years=100&min=7&station=6158355`);
      await check(`${FLOW}?s=2_homes_0.4&min=5&station=1012055`);
      await check(PIPE);
      await check(`${PIPE}?flow=254&mm=375`);
      await check(FLOOD);
      await check(`${FLOOD}?years=2&mm=900`);
      await check(POND);
      await check(`${POND}?area=0.5&of=mix&c=0.8&in=lot&deep=25&out=flow&flow=20`);
      await check(`${POND}?years=2&of=park&c=0.18`);
      await check(GARDEN);
      await check(`${GARDEN}?roof=10&barrels=5&soil=tested&soak=24`);
      await check(`${GARDEN}?years=200&station=10551R8&unit=ft2&roof=1300&barrels=0&deep=5&soil=clay&soak=3.3`);
      // The quiz asked, answered, and at its end.
      await check(`${QUIZ}?round=1`);
      await page.locator('.choice').nth(2).click();
      await check('');
      for (let storm = 2; storm <= 5; storm += 1) {
        await page.locator('#next').click();
        await page.locator('.choice').nth(1).click();
      }
      await page.locator('#next').click();
      await check('');
    });
  }
}

const WIDTHS = [320, 360, 390, 600, 740, 820, 999, 1000, 1024, 1280, 1920];
// A test for each page, so that they can run side by side.
for (const path of ['/', '/404', STORM, `${STORM}?mm=100&min=120&station=6158355`, `${STORM}?mm=45&min=180&station=8103201`, `${STORM}?mm=9&min=5&station=1012055`,
  `${FLOW}?s=2_homes_0.4&years=10&min=10&station=6158355`, `${FLOW}?s=12345678_field-rolling_0.45&s=450_pavement_0.88&unit=m2&years=200&min=1440&station=6158355`, `${FLOW}?s=2_duplexes_0.5&min=5&station=1012055`,
  `${PIPE}?flow=254`, `${PIPE}?flow=254&mm=375`, `${PIPE}?flow=12345.67&unit=m3&pipe=paved&n=0.0225&slope=12.25`,
  FLOOD, `${FLOOD}?years=200&station=10551R8&ha=9.75&of=duplexes&mm=250&slope=0.125`, `${FLOOD}?station=1012055`, `${QUIZ}?round=1`,
  POND, `${POND}?years=200&station=10551R8&area=98.5&unit=ac&of=duplexes&c=0.68&in=lot&deep=22.5&out=rate&flow=123.45`, `${POND}?area=350000&unit=m2&of=downtown&c=0.83&in=tank&deep=1.25&out=flow&flow=1234.5`, `${POND}?station=1012055`,
  GARDEN, `${GARDEN}?years=200&station=10551R8&roof=85999.5&unit=ft2&barrels=10&deep=22.5&soil=loamy-sand&soak=12.75`, `${GARDEN}?station=1012055`, SWMM, WEATHER]) {
  test(`fits every screen without sideways scrolling: ${path}`, { tag: '@engines' }, async ({ page }) => {
    const extra = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await page.goto(path);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      expect(await extra(), `at ${width}`).toBeLessThanOrEqual(0);
      if (!PLACES.some((tool) => path.startsWith(tool))) continue;
      // The suggestions hang below a field that can be anywhere on the line.
      await page.locator('#station').fill('wa');
      await expect(suggestions(page).first()).toBeVisible();
      expect(await extra(), `at ${width} with suggestions`).toBeLessThanOrEqual(0);
      await page.keyboard.press('Escape');
    }
  });
}

test('shows the working whole on the smallest phones', { tag: '@engines' }, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  // Moresby Island has the deepest rain in the country, and so the longest numbers.
  for (const path of [STORM, `${STORM}?mm=312.25&min=1440&station=10551R8`, FLOW, `${FLOW}?s=1234_plants_0.75&s=2345_field-hilly_0.65&years=100&min=1440&station=10551R8`, PIPE, `${PIPE}?flow=12.34&unit=m3&pipe=steel&n=0.0225&slope=0.125`,
    FLOOD, `${FLOOD}?years=200&station=10551R8&ha=9.75&of=downtown&mm=250&slope=12.25`,
    POND, `${POND}?years=200&station=10551R8&area=350000&unit=m2&of=downtown&c=0.83&deep=2.25`, `${POND}?years=200&station=10551R8&area=39.75&in=tank&deep=1.25&out=rate&flow=1.25`, `${POND}?area=98.5&unit=ac&in=lot&deep=22.5`,
    GARDEN, `${GARDEN}?years=200&station=10551R8&roof=85999.5&unit=ft2&barrels=10&deep=22.5&soil=loamy-sand&soak=12.75`, `${GARDEN}?years=200&station=10551R8&roof=7999.5&barrels=0&deep=5&soil=clay&soak=3.3`]) {
    await open(page, path);
    await expect(page.locator('.marks tbody tr').nth(6)).toBeVisible();
    const cut = await page.locator('.marks-block, .formula').evaluateAll((boxes) => boxes.filter((box) => {
      const right = Math.max(...[...box.querySelectorAll('.nowrap, table')].map((part) => part.getBoundingClientRect().right));
      return right > box.getBoundingClientRect().right + 0.5;
    }).map((box) => box.textContent));
    expect(cut).toEqual([]);
  }
});

test('links the home page to every tool', { tag: '@engines' }, async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'ECCC Rainfall IDF Explorer' })).toHaveAttribute('href', 'https://eccc-idf-explorer.andreschardong.com/');
  await expect(page.getByRole('link', { name: 'SMAP: from rain to river' })).toHaveAttribute('href', 'https://smap.funengtools.com/en/');
  await expect(page.getByRole('link', { name: 'Where does that SWMM model flood?' })).toHaveAttribute('href', 'https://swmm-web.funengtools.com/');
  await expect(page.getByRole('link', { name: 'Where does that EPANET model run out of pressure?' })).toHaveAttribute('href', 'https://epanet-web.funengtools.com/');
  await page.getByRole('link', { name: 'How rare was that storm?' }).click();
  // The page soon adds the storm it shows to its address.
  await expect(page).toHaveURL(new RegExp(`${STORM}(\\?|$)`));
  // Firefox complains about files that are still on their way when the page is left.
  await expect(page.locator('body')).toHaveClass(/has-map/);
  await page.getByRole('link', { name: 'Fun Eng Tools' }).click();
  await expect(page).toHaveURL(/\/$/);
  for (const [name, path] of [['What changed in that SWMM model?', SWMM], ['Canadian weather data, ready to use', WEATHER]] as const) {
    await page.getByRole('link', { name }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
    // Firefox reports a script that is still loading when the page is left.
    await page.waitForLoadState('load');
    await page.getByRole('link', { name: 'All tools' }).click();
  }
  for (const [name, path] of [['How much water runs off?', FLOW], ['How big a pipe does it need?', PIPE], ['Will the street flood?', FLOOD], ['How big a pond does it need?', POND], ['How big a rain garden does your roof need?', GARDEN], ['Can you spot a 100-year storm?', QUIZ]] as const) {
    await page.getByRole('link', { name }).click();
    await expect(page).toHaveURL(new RegExp(`${path}(\\?|$)`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
    await expect(page.locator('.plate svg')).toBeVisible();
    // Firefox reports a script that is still loading when the page is left.
    await page.waitForLoadState('load');
    await page.getByRole('link', { name: 'All tools' }).click();
    await expect(page).toHaveURL(/\/$/);
  }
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

test('moves nothing while a page loads', async ({ page }) => {
  // The worst order: the page shows first, then the script fills it in, and the font comes last.
  const late = (pattern: string, wait: number) => page.route(pattern, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, wait));
    await route.continue();
  });
  await late('**/assets/*.js', 300);
  await late('**/assets/*.woff2', 900);
  for (const [width, height] of [[412, 839], [1280, 800]] as const) {
    await page.setViewportSize({ width, height });
    for (const path of ['/', ...TOOLS]) {
      await page.goto(path);
      if (path === STORM) await expect(page.locator('body')).toHaveClass(/has-map/);
      const moved = await page.evaluate(async () => {
        await document.fonts.ready;
        let total = 0;
        // The type for these entries is missing from TypeScript's own list.
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) total += (entry as PerformanceEntry & { value: number }).value;
        }).observe({ type: 'layout-shift', buffered: true });
        await new Promise((resolve) => setTimeout(resolve, 300));
        return total;
      });
      // Google calls less than 0.1 good. Without the measures in base.css and tool.css this is up to 0.8.
      expect(moved, `${path} at ${width} pixels`).toBeLessThan(0.02);
    }
  }
});

test('downloads its font once, from the address it preloads', async ({ page }) => {
  for (const path of ['/', ...TOOLS]) {
    await page.goto(path, { waitUntil: 'networkidle' });
    const { preloaded, downloaded, showing } = await page.evaluate(async () => {
      await document.fonts.ready;
      return {
        preloaded: document.querySelector<HTMLLinkElement>('link[rel="preload"][as="font"]')?.href,
        downloaded: performance.getEntriesByType('resource').map(({ name }) => name).filter((name) => name.endsWith('.woff2')),
        showing: document.fonts.check('700 1rem "National Park Variable"'),
      };
    });
    expect(downloaded, path).toEqual([preloaded]);
    expect(showing, path).toBe(true);
  }
});

test('sends the security headers', async ({ request }) => {
  for (const path of ['/', ...TOOLS]) {
    const headers = (await request.get(path)).headers();
    expect(headers['content-security-policy'], path).toContain("default-src 'none'");
    expect(headers['content-security-policy'], path).not.toContain('unsafe');
    // Only the weather page may read from another site, and only from ECCC.
    expect(/connect-src ([^;]*)/.exec(headers['content-security-policy'] ?? '')?.[1], path).toBe(path === WEATHER ? "'self' https://api.weather.gc.ca" : "'self'");
    expect(headers['x-content-type-options'], path).toBe('nosniff');
    expect(headers['permissions-policy'], path).toContain('geolocation=(self)');
  }
});

test('lets nothing be added to its pages on the way', async ({ page, request }) => {
  const caching = async (path: string) => (await request.get(path)).headers()['cache-control'];
  for (const path of ['/', ...TOOLS, '/no-such-tool']) expect(await caching(path), path).toBe('public, max-age=0, must-revalidate, no-transform');
  // Scripts and data have nothing to add to, and need to be compressed.
  expect(await caching('/data/years/6158355.json')).toBe('public, max-age=0, must-revalidate');
  await openStorm(page);
  const script = await page.locator('script[src^="/assets/"]').first().getAttribute('src');
  expect(await caching(script ?? '')).toBe('public, max-age=31536000, immutable');
});

test('talks to no other site', async ({ page }) => {
  const elsewhere: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).host !== new URL(page.url() === 'about:blank' ? request.url() : page.url()).host) elsewhere.push(request.url());
  });
  for (const tool of PLACES) {
    await open(page, tool);
    await page.locator('#station').click();
    await page.keyboard.type('calgary');
    await expect(suggestions(page).first()).toContainText('Calgary');
    await page.keyboard.press('Enter');
    await expect(page.locator('#station')).toHaveValue(/^Calgary/);
  }
  await open(page, PIPE);
  await expect(page.locator('#how-body')).not.toBeEmpty();
  await open(page, SWMM);
  await page.locator('#example').click();
  await expect(page.locator('.kind').first()).toBeVisible();
  await open(page, QUIZ);
  await page.locator('.choice').first().click();
  expect(elsewhere).toEqual([]);
  expect(await page.context().cookies()).toEqual([]);
});
