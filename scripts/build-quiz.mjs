#!/usr/bin/env node
// Picks the storms of the quiz from the yearly records that ship with the storm tool:
//
//   node scripts/build-quiz.mjs
//
// Each round has five storms, with at least one 100-year storm among them. How rare a storm was comes from ECCC's fit
// for its station and duration, as everywhere else on the site. The same seed gives the same rounds again.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** One round for every day of a leap year. */
const ROUNDS = 366;
const STORMS = 5;
/** This many rounds have a second 100-year storm, so that nobody can count on there being only one. */
const WITH_SECOND = 110;

/** Fewer years than this say too little about a storm that comes once in a hundred. */
const LEAST_YEARS = 20;
/** The classes that are asked for start at these return periods, in years. */
const EDGES = [2, 10, 25, 50, 100];
/** A storm this close to the edge of its class would be a coin toss: 10% of the return period. */
const MARGIN = 1.1;
/** No station more often than this in all the rounds together. */
const PER_STATION = 6;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));

/** Mulberry32: a small generator of random numbers from 0 to 1 that starts from a seed. */
function randomFrom(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = randomFrom(20261222);
const below = (count) => Math.floor(random() * count);
function shuffle(items) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = below(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

const { durations, stations } = readJson('src/data/stations.json');

/** Every storm that could be asked, by class. */
const classes = EDGES.map(() => []);
for (const [id, , province, , , , , , , fits] of stations) {
  const { years, maxima } = readJson(`public/data/years/${id}.json`);
  fits.forEach((fit, k) => {
    if (!fit || fit[2] < LEAST_YEARS) return;
    const [location, scale] = fit;
    years.forEach((year, i) => {
      const depth = maxima[k][i];
      if (depth === null) return;
      const period = -1 / Math.expm1(-Math.exp(-(depth - location) / scale));
      if (EDGES.some((edge) => period > edge / MARGIN && period < edge * MARGIN)) return;
      const rarity = EDGES.findLastIndex((edge) => period >= edge);
      if (rarity >= 0) classes[rarity].push({ id, province, year, k, depth, rarity });
    });
  });
}
classes.forEach(shuffle);
const LAST = EDGES.length - 1;

const taken = new Set();
const perStation = new Map();
const most = (round, key, storm) => round.filter((other) => other[key] === storm[key]).length;

/** The next storm of a class that goes with the ones a round has. A year at a station is used once, whatever the duration. */
function draw(rarity, round) {
  const at = classes[rarity].findIndex((storm) => !taken.has(`${storm.id} ${storm.year}`)
    && (perStation.get(storm.id) ?? 0) < PER_STATION
    && most(round, 'id', storm) === 0 && most(round, 'province', storm) < 2 && most(round, 'k', storm) < 2);
  if (at < 0) throw new Error(`No storm left of class ${rarity}. Relax a rule.`);
  const [storm] = classes[rarity].splice(at, 1);
  taken.add(`${storm.id} ${storm.year}`);
  perStation.set(storm.id, (perStation.get(storm.id) ?? 0) + 1);
  round.push(storm);
}

// The 100-year storms go first, because there are the fewest of them.
const rounds = Array.from({ length: ROUNDS }, () => []);
for (const round of rounds) draw(LAST, round);
for (const i of shuffle([...rounds.keys()]).slice(0, WITH_SECOND)) draw(LAST, rounds[i]);
for (const round of rounds) {
  while (round.length < STORMS) {
    const rarity = below(LAST);
    if (round.filter((storm) => storm.rarity === rarity).length < 2) draw(rarity, round);
  }
  shuffle(round);
}

const rows = rounds.map((round) => `  ${JSON.stringify(round.map(({ id, year, k, depth }) => [id, year, durations[k], depth]))}`);
writeFileSync(join(root, 'src/data/quiz.json'), `[\n${rows.join(',\n')}\n]\n`);

const all = rounds.flat();
const count = (key) => Object.entries(Object.groupBy(all, (storm) => storm[key])).map(([value, storms]) => `${value} ${storms.length}`).join(', ');
console.log(`${ROUNDS} rounds of ${STORMS} storms from ${perStation.size} stations.\nClasses: ${count('rarity')}\nDurations: ${count('k')}\nProvinces: ${count('province')}`);
