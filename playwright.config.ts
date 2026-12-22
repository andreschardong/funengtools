import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  // A busy computer takes more than Playwright's usual 30 seconds for the longest tests.
  timeout: 60_000,
  // Two browsers at a time keep a laptop usable.
  workers: process.env['CI'] ? 4 : 2,
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
    // The other engines run the tests where browsers are known to differ: typing, dragging, tapping and layout.
    { name: 'safari', grep: /@engines/, use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 900 } } },
    { name: 'iphone', grep: /@engines/, use: { ...devices['iPhone 15'] } },
    { name: 'firefox', grep: /@engines/, use: { ...devices['Desktop Firefox'], viewport: { width: 1280, height: 900 } } },
  ],
  // The production build behind Cloudflare's own server software, so the security headers, redirects and 404 page are the real ones.
  webServer: {
    command: `npm run build && npx wrangler dev --port ${PORT} --show-interactive-dev-session=false`,
    url: `http://localhost:${PORT}`,
    // Never reuse a running server: it could be serving an older build.
    reuseExistingServer: false,
    timeout: 180_000,
    env: { WRANGLER_SEND_METRICS: 'false' },
  },
});
