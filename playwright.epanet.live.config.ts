// The same tests against the published page: `npm run test:live:epanet`, after `npm run deploy:epanet`.
import local from './playwright.epanet.config';

const { webServer: _webServer, ...shared } = local;

export default { ...shared, use: { ...local.use, baseURL: 'https://epanet-web.funengtools.com' } };
