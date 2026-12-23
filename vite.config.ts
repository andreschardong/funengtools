import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

const page = (path: string): string => resolve(import.meta.dirname, path);

export default defineConfig({
  appType: 'mpa',
  input: {
    home: page('index.html'),
    storm: page('how-rare-was-that-storm/index.html'),
    flow: page('how-much-water-runs-off/index.html'),
    pipe: page('how-big-a-pipe/index.html'),
    flood: page('will-the-street-flood/index.html'),
    pond: page('how-big-a-pond/index.html'),
    garden: page('how-big-a-rain-garden/index.html'),
    swmm: page('what-changed-in-that-swmm-model/index.html'),
    weather: page('canadian-weather-data/index.html'),
    quiz: page('can-you-spot-a-100-year-storm/index.html'),
    notFound: page('404.html'),
  },
  build: {
    target: 'es2023',
    // The content security policy allows files from this site only, so nothing may be inlined as a data: address.
    assetsInlineLimit: 0,
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    // Some tests go through every station and duration, which takes a busy computer a while.
    testTimeout: 20_000,
  },
});
