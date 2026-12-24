// The browser tests of the page at epanet-web.funengtools.com: `npm run test:e2e:epanet`.
import { defineConfig } from '@playwright/test';
import site from './playwright.config';

const PORT = 4176;

export default defineConfig({
  ...site,
  testDir: 'e2e-epanet',
  use: { ...site.use, baseURL: `http://localhost:${PORT}` },
  // The production build behind Cloudflare's own server software, so the security headers and the 404 page are the real ones.
  webServer: {
    command: `npm run build:epanet && npx wrangler dev --config epanet-web/wrangler.jsonc --port ${PORT} --show-interactive-dev-session=false`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: { WRANGLER_SEND_METRICS: 'false' },
  },
});
