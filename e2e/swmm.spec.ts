import AxeBuilder from '@axe-core/playwright';
import { SWMM, expect, open, test, verdict } from './helpers';

const model = (roughness: string, area: string): string => `[OPTIONS]
FLOW_UNITS LPS
[SUBCATCHMENTS]
East * J1 ${area} 50 100 1 0
[SUBAREAS]
East 0.013 0.2 1 5 25 OUTLET
[JUNCTIONS]
J1 100 2
[OUTFALLS]
O1 99 FREE NO
[CONDUITS]
P1 J1 O1 80 ${roughness} 0 0
[XSECTIONS]
P1 CIRCULAR 0.45 0 0 0 1
`;
const upload = (name: string, text: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });

test('compares two files and gives them to Excel', { tag: '@engines' }, async ({ page }) => {
  await open(page, SWMM);
  await page.setInputFiles('#file-before', upload('old.inp', model('0.013', '2')));
  await page.setInputFiles('#file-after', upload('new.inp', model('0.13', '3')));
  await expect(verdict(page)).toHaveText('2 things changed.');
  await expect(page.locator('.kind')).toHaveCount(2);
  await expect(page.locator('.kind').filter({ hasText: 'Conduits' })).toContainText('0.13');
  await expect(page.locator('body')).toContainText('odd roughness');
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download for Excel' }).click()]);
  expect(file.suggestedFilename()).toMatch(/\.xlsx$/);
});

test('says so when nothing changed', async ({ page }) => {
  await open(page, SWMM);
  await page.setInputFiles('#file-before', upload('old.inp', model('0.013', '2')));
  await page.setInputFiles('#file-after', upload('new.inp', `; tidied\n${model('.0130', '2.0')}`));
  await expect(page.locator('.kind')).toHaveCount(0);
  await expect(verdict(page)).toContainText(/nothing/i);
});

test('turns away a file that is no model', async ({ page }) => {
  await open(page, SWMM);
  await page.setInputFiles('#file-after', upload('lunch.txt', 'two sandwiches'));
  await expect(page.locator('.kind')).toHaveCount(0);
  await expect(page.locator('body')).toContainText(/lunch\.txt/);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`has no accessibility problems with an answer, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await open(page, SWMM);
    await page.locator('#example').click();
    await expect(page.locator('.kind').first()).toBeVisible();
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(', ')}`)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    }
  });
}
