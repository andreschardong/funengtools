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

## How much water runs off?

[funengtools.com/how-much-water-runs-off](https://funengtools.com/how-much-water-runs-off/)

The peak flow off a site by the rational method, `Q = CiA / 0.36`, with the rain of any ECCC station built in. A site can
have up to six surfaces. Two hectares of single-family homes at Toronto City send off about 254 L/s in a 10-year storm.

- The runoff coefficients, the typical times of concentration, the Airport and Bransby Williams formulas and the extra
  for rare storms are those of Ontario's MTO Hydrotechnical Design Charts (January 2023).
- Above 80 ha the page says the method no longer fits.

## How big a pipe does it need?

[funengtools.com/how-big-a-pipe](https://funengtools.com/how-big-a-pipe/)

The smallest standard round pipe that carries a flow on a slope, by Manning's formula, with how deep and how fast the
water runs in it. The drawing is to scale, down to the rubber duck. 254 L/s on a 1% slope needs a 450 mm pipe.

- The roughness, the smallest sizes and the limits on speed are those of Ontario's sewer design criteria (May 2023).
  The sizes are the ones made in Canada.

## Will the street flood?

[funengtools.com/will-the-street-flood](https://funengtools.com/will-the-street-flood/)

How deep a storm runs along the curbs once the pipe under the street is full. Three hectares of homes at Toronto City on a
1% slope with a 450 mm pipe: the 100-year storm runs 9 cm deep, from curb to curb. "Let it rain" plays the storm.

- The runoff is that of the tool above, over 10 minutes. The pipe takes what it carries full, by Manning's formula, and
  the rest runs along both curbs by the gutter formula of HEC-22, summed over the road and the grass beside it.
- The page compares the depth with Toronto's rule for new local streets, and the depth and speed with what a child of
  20 kg can withstand (Toronto's Design Criteria for Sewers and Watermains, July 2026).

## How big a pond does it need?

[funengtools.com/how-big-a-pond](https://funengtools.com/how-big-a-pond/)

The room that holds a storm back, in a pond, a tank or on a parking lot, so that the site lets out no more than it may. Five
hectares of townhouses at Toronto City that may let out what a field did in a 2-year storm need about 1,690 m³ for the
100-year storm: an NHL rink, filled to the top of its boards. "Let it rain" fills the pond and empties it again.

- What comes in is the runoff of the tool above, for every length of rain from 10 minutes to a day. The one that needs the
  most room counts.
- The hole at the bottom lets out less while the water is low, so the pond is a little bigger than the modified rational
  method says. On a parking lot, where the hole is far below the water, that method is used as it is.
- The release rules, the runoff of a field, the smallest hole, the slopes and the depths are those of Toronto (July 2026),
  Mississauga (2025) and Ontario's Stormwater Management Planning and Design Manual (March 2003).

## How big a rain garden does your roof need?

[funengtools.com/how-big-a-rain-garden](https://funengtools.com/how-big-a-rain-garden/)

The garden that soaks up what runs off a roof once the rain barrels are full. For a roof of 120 m² at Toronto City, one
barrel and a dip of 15 cm in loam, a 2-year storm needs about 21 m². "Let it rain" fills the barrel, then the garden, and
lets it drain. A test with a shovel, a bucket and a ruler gives the speed of your own soil.

- Every length of rain from 10 minutes to a day is tried, and the one that needs the most garden counts. The formula is
  the one in the Low Impact Development guide of the Toronto region, with the rain on the garden itself counted too.
- The soils are those of Ontario's Stormwater Management Planning and Design Manual (March 2003). The soil test, the
  depths and the distances are those of the Toronto region's guide and of the Capital Regional District in Victoria.

## Can you spot a 100-year storm?

[funengtools.com/can-you-spot-a-100-year-storm](https://funengtools.com/can-you-spot-a-100-year-storm/)

A daily quiz with five real storms. It says how much it rained, for how long and where, and what a typical year brings
there; the player guesses how rare that was. Everyone gets the same five on the same day, and `?round=1` opens a round
again. The answers stay in the player's browser.

- The storms are yearly records of ECCC's stations with at least 20 years of data. How rare each one was comes from the
  same curves as in the first tool, and every storm links to it.
- No storm is close to the line between two answers, and every round has at least one 100-year storm.

## How the numbers are checked

- `scripts/build-data.mjs` repeats ECCC's fit at every station and duration. It stops, writing nothing, unless all of
  its 45,535 depths and 45,535 confidence limits match ECCC's tables to 0.01 mm, and the tables match each station's own
  file. ECCC's tables list Ste-Clotilde (7027039) twice, with records to 2021 and to 2024. The site uses the first, as
  the station's own file does.
- `src/shared/rarity.test.ts` compares what the site ships with those tables again on every run.
- `src/shared/runoff.test.ts`, `src/shared/manning.test.ts` and `src/flood/street.test.ts` work through the examples
  printed in the U.S. Federal Highway Administration's Urban Drainage Design Manual (HEC-22, 2024), Ontario's charts and
  an Ontario drainage report.
- `src/pond/storage.test.ts` follows the water into and out of ponds, tanks and parking lots in small steps of time, and
  compares the quick rule with two Ottawa site reports and the time to empty with the formula in Ontario's manual.
  `src/pond/need.test.ts` tries every minute of rain without the shortcut that the page takes.
- `src/garden/size.test.ts` sends the rain through the barrels and into the garden in small steps of time. The garden the
  page gives is full to the brim when the rain stops, and no other length of rain fills it further.
- `src/quiz/rounds.test.ts` looks up all 1,830 storms of the quiz in the yearly records, and works out again what the page
  says about them.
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
| `how-rare-was-that-storm/`, `how-much-water-runs-off/`, `how-big-a-pipe/`, `will-the-street-flood/`, `how-big-a-pond/`, `how-big-a-rain-garden/`, `can-you-spot-a-100-year-storm/` | The page of each tool |
| `src/storm/`, `src/flow/`, `src/pipe/`, `src/flood/`, `src/pond/`, `src/garden/` | The code of each tool: every sentence (`words.ts`), the address (`state.ts`), the drawing, the working (`how.ts`) and arithmetic of its own (`street.ts`, `storage.ts`, `need.ts`, `outlet.ts`, `size.ts`) |
| `src/quiz/` | The quiz: the round of a day (`rounds.ts`), the points, what the browser remembers (`memory.ts`) and every sentence |
| `src/shared/` | What tools share: ECCC's rainfall (`idf.ts`, `gumbel.ts`), how rare a storm is (`rarity.ts`, `gauge.ts`), runoff (`runoff.ts`, `surfaces.ts`), pipes (`manning.ts`), the station search, the blanks in the sentence, numbers and units |
| `src/styles/` | `base.css` for every page, `tool.css` for every tool, and one file for each page |
| `src/data/` | Stations, towns and map outlines, built by `scripts/build-data.mjs`, and the storms of the quiz, picked by `scripts/build-quiz.mjs` |
| `public/data/years/` | The yearly record of each station, loaded when the station is opened |
| `redirects/` | A small Worker that sends `www.funengtools.com` and plain `http` to the main address |

There is no framework and no tracking. A visitor's browser talks to this site only.

## Rebuild the data

The sources are not in this repository. The comment at the top of `scripts/build-data.mjs` says what each one is.

```sh
node scripts/build-data.mjs --stations <folder> --tables <folder> --provinces <file> --towns <file>
```

`node scripts/build-quiz.mjs` picks the storms of the quiz from that data. It always picks the same ones from the same data;
after a new IDF release the rounds are new too.

`scripts/make-images.mjs` renders the icons and link previews again after a change to the look.

## Publish

```sh
npm run deploy             # funengtools.com
npm run test:live          # the browser tests again, on the published site
npm run deploy:redirects   # www and plain http, only when they change
```

## Add a tool

1. Make a folder with an `index.html`, starting from another tool's, and add it to `input` in `vite.config.ts`.
2. Hang it on the board in `index.html`.
3. Add its address to `public/sitemap.xml`, `src/pages.test.ts` and `TOOLS` in `e2e/site.spec.ts`.
4. Add its preview picture to `scripts/make-images.mjs`, and run that.

Data and font licences are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
