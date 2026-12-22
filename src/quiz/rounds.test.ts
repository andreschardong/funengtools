import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import rounds from '../data/quiz.json';
import data from '../data/stations.json';
import { toReduced } from '../shared/gumbel';
import { DURATIONS } from '../shared/idf';
import { CLASSES } from '../shared/rarity';
import { parseStations } from '../shared/stations';
import { pointsFor } from './points';
import { anotherRound, readRound, roundOn, stormsOf } from './rounds';
import type { StormRow } from './rounds';
import { BLIND, SHARP } from './words';

const stations = new Map(parseStations(data).map((station) => [station.id, station]));
const all = (rounds as unknown as StormRow[][]).map((rows) => stormsOf(rows, stations));
const storms = all.flat();
const page = readFileSync(new URL('../../can-you-spot-a-100-year-storm/index.html', import.meta.url), 'utf8');
const record = (id: string): { years: number[]; maxima: ((number | null)[] | null)[] } => JSON.parse(readFileSync(new URL(`../../public/data/years/${id}.json`, import.meta.url), 'utf8'));
const typicalOf = ({ curve }: { curve: { depth: (y: number) => number } }): number => curve.depth(toReduced(2));

describe('the storms of the quiz', () => {
  it('are enough for every day of a leap year', () => {
    expect(all).toHaveLength(366);
    for (const round of all) expect(round).toHaveLength(5);
  });

  it('are in ECCC’s yearly records, at stations with at least 20 years of data', () => {
    for (const { station, year, minutes, depth, curve } of storms) {
      const { years, maxima } = record(station.id);
      expect(maxima[DURATIONS.indexOf(minutes as 5)]?.[years.indexOf(year)], `${station.name} ${year}`).toBe(depth);
      expect(curve.years).toBeGreaterThanOrEqual(20);
    }
  });

  it('never come back, and never twice from one station in a round', () => {
    expect(new Set(storms.map(({ station, year }) => `${station.id} ${year}`)).size).toBe(storms.length);
    for (const round of all) expect(new Set(round.map(({ station }) => station.id)).size).toBe(5);
  });

  it('have at least one 100-year storm in every round, and never an ordinary one', () => {
    for (const round of all) {
      const hundreds = round.filter(({ rarity }) => rarity === CLASSES.length - 1).length;
      expect(hundreds).toBeGreaterThanOrEqual(1);
      expect(hundreds).toBeLessThanOrEqual(2);
      for (const { rarity } of round) expect(rarity).toBeGreaterThanOrEqual(1);
    }
  });

  it('are not too close to the line between two answers', () => {
    for (const { curve, depth, rarity } of storms) {
      const { from } = CLASSES[rarity] as { from: number };
      expect(depth).toBeGreaterThan(curve.depth(toReduced(from * 1.09)));
      const next = CLASSES[rarity + 1]?.from;
      if (next) expect(depth).toBeLessThan(curve.depth(toReduced(next / 1.09)));
    }
  });
});

describe('what the page says about them', () => {
  const average = (pick: (ratio: number) => readonly number[]): number => storms.reduce((sum, storm) => {
    const picks = pick(storm.depth / typicalOf(storm));
    return sum + picks.reduce((points, answer) => points + pointsFor(answer, storm.rarity), 0) / picks.length;
  }, 0) / all.length;

  it('is right about blind guessing', () => {
    expect(average(() => [1, 2, 3, 4, 5]).toFixed(1)).toBe(String(BLIND));
  });

  it('has a rule for the clue that gets as many points as it says', () => {
    const rows = [...page.matchAll(/<tr><th scope="row">([^<]+)<\/th><td>([^<]+)<\/td><\/tr>/g)].map(([, ratio, answer]) => [ratio, answer] as const);
    expect(rows.map(([, answer]) => answer)).toEqual(CLASSES.slice(1).map(({ label }) => label));
    const limits = rows.slice(1).map(([ratio]) => Number(/[\d.]+/.exec(ratio as string)?.[0]));
    expect(rows.map(([ratio]) => ratio)).toEqual(['under 1.5', '1.5 to 1.75', '1.75 to 2', '2 to 2.4', 'over 2.4']);
    const by = (edges: readonly number[]): number => average((ratio) => [1 + edges.filter((edge) => ratio >= edge).length]);
    expect(Math.round(by(limits))).toBe(SHARP);
    expect(page).toContain(`That gets about ${SHARP} points out of 10.`);
    // Moving any of the limits gains next to nothing, so it is about the best rule there is.
    for (const i of limits.keys()) {
      for (const step of [-0.2, -0.15, -0.1, -0.05, 0.05, 0.1, 0.15, 0.2]) expect(by(limits.with(i, (limits[i] as number) + step))).toBeLessThan(by(limits) + 0.1);
    }
  });

  const long = [...stations.values()].flatMap((station) => station.fits.map((fit) => ({ station, fit }))).flatMap(({ station, fit }) => (fit && fit.years >= 20 ? [{ station, fit, ratio: (fit.location + fit.scale * toReduced(100)) / (fit.location + fit.scale * toReduced(2)) }] : []));
  const middle = (values: number[]): number => values.sort((a, b) => a - b)[Math.floor(values.length / 2)] as number;

  it('counts the stations with enough data', () => {
    expect(page).toContain(`But ${new Set(long.map(({ station }) => station.id)).size} stations in Canada have at least 20 years of data.`);
  });

  it('knows how much more a 100-year storm brings than a typical year', () => {
    expect(long.filter(({ ratio }) => ratio >= 2 && ratio <= 3).length / long.length).toBeGreaterThan(0.75);
    const of = (provinces: string[]): string => middle(long.filter(({ station }) => provinces.includes(station.province)).map(({ ratio }) => ratio)).toFixed(1);
    expect(page).toContain(`On the Prairies it takes about ${of(['AB', 'SK', 'MB'])} times a typical year to make a 100-year storm, and in the Maritimes about ${of(['NB', 'NS', 'PE'])} times.`);
  });

  it('knows how often there is a 100-year storm somewhere', () => {
    const hit = new Map<number, Set<string>>();
    for (const station of stations.values()) {
      const { years, maxima } = record(station.id);
      station.fits.forEach((fit, k) => {
        if (!fit || fit.years < 20) return;
        const hundred = fit.location + fit.scale * toReduced(100);
        maxima[k]?.forEach((depth, i) => {
          const year = years[i] as number;
          if (depth !== null && depth >= hundred) hit.set(year, (hit.get(year) ?? new Set()).add(station.id));
        });
      });
    }
    const [, first, last] = /From (\d{4}) to (\d{4}), not a year went by without/.exec(page) as unknown as [string, string, string];
    for (let year = Number(first); year <= Number(last); year += 1) expect(hit.get(year)?.size ?? 0, String(year)).toBeGreaterThan(0);
    expect(hit.has(Number(first) - 1) && hit.has(Number(last) + 1)).toBe(false);
    const [, busiest, count] = /In (\d{4}), (\d+) of them had one\./.exec(page) as unknown as [string, string, string];
    expect(hit.get(Number(busiest))?.size).toBe(Number(count));
    expect(Math.max(...[...hit.values()].map((ids) => ids.size))).toBe(Number(count));
  });
});

describe('the round of a day', () => {
  it('goes by the visitor’s own calendar', () => {
    expect(roundOn(new Date(2026, 11, 22, 0, 0, 1), 366)).toBe(1);
    expect(roundOn(new Date(2026, 11, 22, 23, 59, 59), 366)).toBe(1);
    expect(roundOn(new Date(2026, 11, 23), 366)).toBe(2);
    expect(roundOn(new Date(2027, 0, 1), 366)).toBe(11);
  });

  it('is another one every day, also when the clocks change, and starts again after the last', () => {
    const days = Array.from({ length: 366 }, (_, i) => roundOn(new Date(2026, 11, 22 + i, 12), 366));
    expect(days).toEqual(Array.from({ length: 366 }, (_, i) => i + 1));
    expect(roundOn(new Date(2026, 11, 22 + 366), 366)).toBe(1);
    // A computer whose clock is behind still gets a round.
    expect(roundOn(new Date(2026, 11, 21), 366)).toBe(366);
  });

  it('can be another one by its address', () => {
    expect(readRound('?round=57', 366)).toBe(57);
    for (const search of ['', '?round=', '?round=0', '?round=367', '?round=1.5', '?round=-3', '?round=x']) expect(readRound(search, 366), search).toBeNull();
  });

  it('goes on with one that is not done', () => {
    expect(anotherRound(new Set([1, 2, 4]), 2, 5, () => 0)).toBe(3);
    expect(anotherRound(new Set([1, 2, 4]), 2, 5, () => 0.999)).toBe(5);
    expect(anotherRound(new Set([1, 2, 3]), 2, 3, () => 0)).toBe(1);
  });
});
