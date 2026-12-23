// The same tests against the published page: `npm run test:live:swmm`, after `npm run deploy:swmm`.
import local from './playwright.swmm.config';

const { webServer: _webServer, ...shared } = local;

export default { ...shared, use: { ...local.use, baseURL: 'https://swmm-web.funengtools.com' } };
