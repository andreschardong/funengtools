# Fun Eng Tools

Small engineering calculators at [funengtools.com](https://funengtools.com). They open instantly, need no login and
show their formulas.

## How rare was that storm?

[funengtools.com/how-rare-was-that-storm](https://funengtools.com/how-rare-was-that-storm/)

Type how much it rained, for how long and where. The page answers with a return period: 60 mm in 2 hours at Toronto
City is about a 1-in-44-year storm. It then gives the odds for one year and for a 25-year mortgage, the station's own
record, the 95% range, the same storm at 751 stations across Canada, and the working with the station's numbers in it.

- The curves are those of Environment and Climate Change Canada (ECCC): a Gumbel distribution fitted by the method of
  moments to the heaviest rain of each year, IDF release 3.40.
- ECCC publishes nine durations. The others are read between the two neighbours on logarithmic scales, as on a printed
  IDF chart, and the page says so.
- ECCC's tables run from 2 to 200 years, so the page says "an ordinary storm" below that and "rarer than 1 in 200
  years" above it instead of inventing a number.

### How the numbers are checked

- `scripts/build-data.mjs` repeats ECCC's fit at every station and duration. It stops, writing nothing, unless all of
  its 45,535 depths and 45,535 confidence limits match ECCC's tables to 0.01 mm, and the tables match each station's own
  file. ECCC's tables list Ste-Clotilde (7027039) twice, with records to 2021 and to 2024. The site uses the first, as
  the station's own file does.
- `src/storm/rarity.test.ts` compares what the site ships with those tables again on every run.
- `src/pages.test.ts` keeps the numbers written in the pages in step with the data.

## Run it

```sh
npm install
npm run dev                                      # http://localhost:5173
npm test                                         # unit tests

npx playwright install chromium webkit firefox   # once
npm run test:e2e                                 # the production build in Chrome, Safari, iPhone and Firefox engines
```

The browser tests run the production build in `wrangler dev`, so the security headers, redirects and 404 page are the
real ones.

## Where things are

| Path | What it holds |
|---|---|
| `index.html`, `404.html` | The home page and the page for wrong addresses |
| `how-rare-was-that-storm/` | The storm tool's page |
| `src/storm/` | Its code: the arithmetic (`gumbel.ts`, `rarity.ts`), every sentence (`words.ts`), search, gauge, map and working |
| `src/data/` | Stations, towns and map outlines, built by `scripts/build-data.mjs` |
| `public/data/years/` | The yearly record of each station, loaded when the station is opened |
| `redirects/` | A small Worker that sends `www.funengtools.com` and plain `http` to the main address |

There is no framework and no tracking. A visitor's browser talks to this site only.

## Rebuild the data

The sources are not in this repository. The comment at the top of `scripts/build-data.mjs` says what each one is.

```sh
node scripts/build-data.mjs --stations <folder> --tables <folder> --provinces <file> --towns <file>
```

`scripts/make-images.mjs` renders the icons and link previews again after a change to the look.

## Publish

```sh
npm run deploy             # funengtools.com
npm run test:live          # the browser tests again, on the published site
npm run deploy:redirects   # www and plain http, only when they change
```

## Add a tool

1. Make a folder with an `index.html`, and add it to `input` in `vite.config.ts`.
2. Hang it on the board in `index.html`.
3. Add its address to `public/sitemap.xml` and to `src/pages.test.ts`.

Data and font licences are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
