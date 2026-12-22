import { test as base, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

export const STORM = '/how-rare-was-that-storm/';
export const FLOW = '/how-much-water-runs-off/';
export const PIPE = '/how-big-a-pipe/';

/** Every test fails if the page logs an error, throws, or trips its own security policy. */
export const test = base.extend<{ quiet: string[] }>({
  quiet: [async ({ page }, use) => {
    const problems: string[] = [];
    page.on('console', (message) => {
      // Firefox also warns about the scripts Playwright itself runs in the page.
      if (['error', 'warning'].includes(message.type()) && !message.text().includes('debugger eval code')) problems.push(message.text());
    });
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('response', (response) => {
      if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
    });
    await use(problems);
    expect(problems).toEqual([]);
  }, { auto: true }],
});

export { expect };

export const verdict = (page: Page) => page.locator('#verdict');

/** Puts an element in the middle of the screen, where the mouse can reach it. */
export const centre = (page: Page, selector: string): Promise<void> => page.locator(selector).evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));

/** The stations and towns on offer while the station field is being typed in. */
export const suggestions = (page: Page) => page.getByRole('listbox', { name: 'Stations and towns' }).getByRole('option');

/** Opens a tool and waits for its answer. */
export async function open(page: Page, tool: string, query = ''): Promise<void> {
  await page.goto(`${tool}${query}`);
  await expect(verdict(page)).not.toBeEmpty();
}
export const openStorm = (page: Page, query = ''): Promise<void> => open(page, STORM, query);
