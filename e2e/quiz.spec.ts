import type { Page } from '@playwright/test';
import {
  QUIZ, expect, open, test, verdict,
} from './helpers';

/** The answers of round 1: about 1 in 2, 58, 12, 76 and 200 years. */
const RIGHT = ['2 to 10', '50 to 100', '10 to 25', '50 to 100', '100 or more'] as const;

const choice = (page: Page, years: string) => page.getByRole('button', { name: `${years} years`, exact: true });
const next = (page: Page) => page.getByRole('button', { name: /^(Next storm|See your score)$/ });
/** Answers the storms from the one on the page. */
async function play(page: Page, answers: readonly string[]): Promise<void> {
  for (const answer of answers) {
    await choice(page, answer).click();
    await next(page).click();
  }
}

test('asks for five storms and counts the points', { tag: '@engines' }, async ({ page }) => {
  await open(page, QUIZ, '?round=1');
  await expect(verdict(page)).toHaveText('Storm 1 of 5');
  await expect(page.locator('#storm')).toHaveText('In 1998, 35 mm of rain fell in 6 hours at La Tuque, QC.');
  await expect(page.locator('#clue')).toHaveText('In a typical year, the heaviest 6 hours there bring 31.1 mm.');
  await expect(page.getByRole('group', { name: 'That comes once in' }).getByRole('button')).toHaveText(['2 to 10', '10 to 25', '25 to 50', '50 to 100', '100 or more']);
  // Nothing on the gauge gives the answer away.
  await expect(page.locator('.gauge-marks')).toHaveText(/^Typical year31\.1\smm$/);
  await expect(page.locator('#gauge svg rect[class^="rarity"]')).toHaveCount(0);
  await expect(page.locator('#facts')).toBeHidden();

  await choice(page, '2 to 10').click();
  await expect(verdict(page)).toHaveText('Right! About once every 2 to 3 years');
  await expect(page.locator('#note')).toHaveText('2 points.');
  await expect(page.locator('.gauge-years')).toHaveCount(7);
  await expect(page.locator('#gauge svg')).toHaveAttribute('aria-label', /^Rain gauge filled to 35\smm\. Marks: 2-year at 31\.1\smm, .+200-year at 89\.5\smm\.$/);
  await expect(page.locator('#fact-hundred')).toHaveText('81.3 mm in 6 hours, 2.6 times what a typical year brings.');
  await expect(page.locator('#fact-range')).toHaveText('With 26 years of data, the 95% range runs from under 2 to 5 years.');
  await expect(page.locator('#fact-map')).toHaveAttribute('href', /^\/how-rare-was-that-storm\/\?mm=35&min=360&station=\w+$/);
  for (const button of await page.locator('.choice').all()) await expect(button).toBeDisabled();
  await next(page).click();

  await expect(verdict(page)).toHaveText('Storm 2 of 5');
  await expect(page.locator('.gauge-years')).toHaveText(['Typical year']);
  await choice(page, '25 to 50').click();
  await expect(verdict(page)).toHaveText('Close! About a 1-in-58-year storm');
  await expect(page.locator('#note')).toHaveText('1 point, for the answer next to it.');
  await next(page).click();
  await choice(page, '100 or more').click();
  await expect(verdict(page)).toHaveText('No. About a 1-in-12-year storm');
  await expect(page.locator('#note')).toHaveText('No points for this one.');
  await expect(page.locator('#points li')).toHaveText(['Storm 1: 2', 'Storm 2: 1', 'Storm 3: 0', 'Storm 4: no answer yet', 'Storm 5: no answer yet']);
  await next(page).click();
  await play(page, RIGHT.slice(3));

  await expect(page.locator('#storm')).toHaveText('You scored 7 out of 10.');
  await expect(page.locator('#clue')).toHaveText('Better than blind guessing, which gets 3.5 on average.');
  await expect(page.locator('#choices')).toBeHidden();
  const rows = page.locator('#gauge li');
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(1)).toHaveText(/^1 pointParry Sound CCG, ON, 201867\.4\smm in 6\shours, 1\sin\s58\syears You said 25 to 50\.$/);
  await expect(rows.nth(4)).toHaveText(/^2 pointsHaines Junction, YT, 20139\.2\smm in 5\sminutes, 1\sin\s200\syears$/);
  // Every storm can be looked at in the storm tool, which has to agree.
  await rows.nth(1).getByRole('link').click();
  await expect(verdict(page)).toHaveText('About a 1-in-58-year storm');
});

test('has new storms every day', { tag: '@engines' }, async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 22, 9));
  await open(page, QUIZ);
  await expect(page.locator('#storm')).toHaveText(/^In 1998, 35\smm/);
  await expect(page.locator('#note')).toHaveText('At least one of today’s five was a 100-year storm.');
  await play(page, RIGHT);
  await expect(page.locator('#storm')).toHaveText('You scored 10 out of 10.');
  await expect(verdict(page)).toHaveText('Five new storms tomorrow');
  await page.clock.setFixedTime(new Date(2026, 11, 22, 23, 59));
  await page.reload();
  await expect(page.locator('#storm')).toHaveText('You scored 10 out of 10.');
  await page.clock.setFixedTime(new Date(2026, 11, 23, 0, 1));
  await page.reload();
  await expect(verdict(page)).toHaveText('Storm 1 of 5');
  await expect(page.locator('#storm')).toHaveText(/^In 2018, 55\smm of rain fell in 1\shour at /);
});

test('goes on where it was left', { tag: '@engines' }, async ({ page }) => {
  await open(page, QUIZ, '?round=1');
  await play(page, ['10 to 25', '100 or more']);
  await page.reload();
  await expect(verdict(page)).toHaveText('Storm 3 of 5');
  await expect(page.locator('#points li')).toHaveText(['Storm 1: 1', 'Storm 2: 1', 'Storm 3: no answer yet', 'Storm 4: no answer yet', 'Storm 5: no answer yet']);
  // An answer counts as soon as it is given.
  await choice(page, '10 to 25').click();
  await page.reload();
  await expect(verdict(page)).toHaveText('Storm 4 of 5');
});

test('offers another round, and then today’s', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 23, 9));
  await open(page, QUIZ, '?round=1');
  await expect(page.locator('#note')).toHaveText('At least one of these five was a 100-year storm.');
  await play(page, RIGHT);
  await expect(verdict(page)).toHaveText('That was round 1');
  await page.getByRole('link', { name: 'Play five more' }).click();
  await expect(verdict(page)).toHaveText('Storm 1 of 5');
  const round = Number(new URL(page.url()).searchParams.get('round'));
  expect(round).toBeGreaterThan(2);
  await page.goBack();
  await page.getByRole('link', { name: 'today’s five storms' }).click();
  await expect(page).toHaveURL(new RegExp(`${QUIZ}$`));
  await expect(page.locator('#storm')).toHaveText(/^In 2018, 55\smm/);
});

test('can be played with the keyboard', { tag: '@engines' }, async ({ page, isMobile }) => {
  test.skip(isMobile, 'A phone has no keyboard to tab with.');
  await open(page, QUIZ, '?round=1');
  await choice(page, '2 to 10').focus();
  await page.keyboard.press('Enter');
  await expect(next(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(verdict(page)).toHaveText('Storm 2 of 5');
  await expect(page.locator('#question')).toBeFocused();
});

test('keeps the next step in view on a phone', { tag: '@engines' }, async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await open(page, QUIZ, '?round=1');
  for (const answer of RIGHT) {
    await choice(page, answer).click();
    await expect(next(page)).toBeInViewport({ ratio: 1 });
    await expect(verdict(page)).toBeInViewport({ ratio: 1 });
    await next(page).click();
    await expect(page.locator('#storm')).toBeInViewport({ ratio: 1 });
  }
});

test('fits every screen from the first storm to the score', { tag: '@engines' }, async ({ page }) => {
  // Round 43 has the longest name of all, "Moncton Greater Moncton Romeo LeBlanc Intl A".
  await open(page, QUIZ, '?round=43');
  const fits = async (state: string): Promise<void> => {
    for (const width of [320, 360, 390, 740, 999, 1000, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${state} at ${width}`).toBeLessThanOrEqual(0);
    }
  };
  for (let storm = 1; storm <= 5; storm += 1) {
    await fits(`storm ${storm}`);
    await page.locator('.choice').nth(4).click();
    await fits(`storm ${storm}, answered`);
    await next(page).click();
  }
  await fits('the score');
});

test('works where the browser keeps nothing', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get: () => { throw new Error('blocked'); } }));
  await open(page, QUIZ, '?round=1');
  await play(page, RIGHT);
  await expect(page.locator('#storm')).toHaveText('You scored 10 out of 10.');
});

test.describe('copying', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });
  test('copies a result that opens the same five storms', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 11, 22, 9));
    await open(page, QUIZ);
    await play(page, ['2 to 10', '25 to 50', '100 or more', '50 to 100', '100 or more']);
    await page.getByRole('button', { name: 'Copy your result' }).click();
    await expect(page.getByRole('button', { name: 'Result copied' })).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied.replaceAll('\r', '').split('\n')).toEqual(['Can you spot a 100-year storm? 7 out of 10', '🟦🟨⬜🟦🟦', new URL(`${QUIZ}?round=1`, page.url()).href]);
  });
});
