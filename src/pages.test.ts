// The pages have fixed text around the calculator. These tests keep it true when the data or the addresses change.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import data from './data/stations.json';
import { MORTGAGE_YEARS } from './storm/words';

const SITE = 'https://funengtools.com';
const file = (path: string): URL => new URL(`../${path}`, import.meta.url);
const read = (path: string): string => readFileSync(file(path), 'utf8');
const tools = ['what-changed-in-that-swmm-model', 'canadian-weather-data', 'how-rare-was-that-storm', 'how-much-water-runs-off', 'how-big-a-pipe', 'will-the-street-flood', 'how-big-a-pond', 'how-big-a-rain-garden', 'can-you-spot-a-100-year-storm'];
const pages: Record<string, string> = { '/': read('index.html'), ...Object.fromEntries(tools.map((tool) => [`/${tool}/`, read(`${tool}/index.html`)])) };
const storm = pages['/how-rare-was-that-storm/'] as string;
const sitemap = read('public/sitemap.xml');
const meta = (html: string, name: string): string | undefined => new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`).exec(html)?.[1];

describe('the numbers written in the pages', () => {
  it('count the stations in the data', () => {
    const counted = [...Object.values(pages).join('').matchAll(/(\d+) (?:rain gauges|Canadian stations)/g)].map(([, count]) => Number(count));
    expect(counted.length).toBeGreaterThanOrEqual(10);
    expect(new Set(counted)).toEqual(new Set([data.stations.length]));
  });

  it('name the release and the number of values it was checked against', () => {
    const [year, month] = data.processed.split('-');
    const monthName = new Date(Number(year), Number(month) - 1).toLocaleString('en-CA', { month: 'long' });
    for (const page of [storm, pages['/how-much-water-runs-off/'], pages['/will-the-street-flood/'], pages['/how-big-a-pond/'], pages['/how-big-a-rain-garden/'], pages['/can-you-spot-a-100-year-storm/']]) expect(page).toContain(`IDF release ${data.release} of ${monthName} ${year}`);
    expect(storm).toContain(`Its ${data.checkedValues.toLocaleString('en-CA')} rainfall depths, one for each station, duration and return period,`);
  });

  it('use the same mortgage as the calculation', () => {
    expect(storm).toContain(`Over a ${MORTGAGE_YEARS}-year mortgage,`);
  });
});

describe.each(Object.entries(pages))('what search engines and link previews read at %s', (path, html) => {
  it('names its own address, and the sitemap lists it', () => {
    expect(html).toContain(`<link rel="canonical" href="${SITE}${path}">`);
    expect(meta(html, 'og:url')).toBe(`${SITE}${path}`);
    expect(sitemap).toContain(`<loc>${SITE}${path}</loc>`);
  });

  it('has a title and a description that fit in a search result', () => {
    expect(/<title>([^<]+)<\/title>/.exec(html)?.[1]?.length).toBeLessThanOrEqual(65);
    expect(meta(html, 'description')?.length).toBeGreaterThan(80);
    expect(meta(html, 'description')?.length).toBeLessThanOrEqual(160);
  });

  it('has a preview picture of the size it promises', () => {
    const picture = file(`public${meta(html, 'og:image')?.replace(SITE, '')}`);
    expect(existsSync(picture)).toBe(true);
    // A PNG keeps its width and height in bytes 16 to 23.
    const header = readFileSync(picture);
    expect([header.readUInt32BE(16), header.readUInt32BE(20)].map(String)).toEqual([meta(html, 'og:image:width'), meta(html, 'og:image:height')]);
  });
});

it('says in the footer of every page that nothing is guaranteed', () => {
  for (const page of [...Object.values(pages), read('swmm-web/index.html'), read('epanet-web/index.html')]) expect(/<footer[\s\S]*<\/footer>/.exec(page)?.[0]).toContain('No guarantees: check the numbers before you rely on them.');
});

it('keeps the 404 page out of search results', () => {
  expect(meta(read('404.html'), 'robots')).toBe('noindex');
  expect(sitemap.match(/<loc>/g)).toHaveLength(Object.keys(pages).length);
});
