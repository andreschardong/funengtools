// The same browser tests against the published site: `npm run test:live`, after `npm run deploy`. Cloudflare can add
// scripts and headers of its own there, which a local copy never shows.
import local from './playwright.config';

const { webServer: _webServer, ...shared } = local;

export default { ...shared, use: { ...local.use, baseURL: 'https://funengtools.com' } };
