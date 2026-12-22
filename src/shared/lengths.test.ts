import { describe, expect, it } from 'vitest';
import data from '../data/stations.json';
import { curveFor } from './idf';
import {
  LONGEST, SHORTEST, gapAt, highest,
} from './lengths';
import { parseStations } from './stations';
import type { Station } from './stations';

const stations = parseStations(data);

describe('the length with the highest score', () => {
  it('is found to the minute, wherever it is', () => {
    for (const top of [SHORTEST, 11, 53, 97, 250, 719, 1001, 1439, LONGEST]) expect(highest((minutes) => -Math.abs(minutes - top))).toBe(top);
  });

  it('is the first of several that are as high', () => {
    expect(highest(() => 0)).toBe(SHORTEST);
    expect(highest((minutes) => (minutes > 200 ? Infinity : minutes))).toBeLessThanOrEqual(205);
  });
});

describe('the data it needs', () => {
  it('is every duration from 10 minutes to a day, but not 5 minutes', () => {
    const fit = [1, 1, 30] as unknown as Station['fits'][number];
    const all = Array.from({ length: 9 }, () => fit);
    const without = (missing: number): Station['fits'] => all.map((f, i) => (i === missing ? null : f)) as Station['fits'];
    expect(gapAt({ fits: all as Station['fits'] })).toBeNull();
    expect(gapAt({ fits: without(0) })).toBeNull();
    expect(gapAt({ fits: without(1) })).toBe(10);
    expect(gapAt({ fits: without(5) })).toBe(120);
    expect(gapAt({ fits: without(8) })).toBe(1440);
  });

  it('is there at most stations', () => {
    const complete = stations.filter((station) => gapAt(station) === null);
    expect(complete.length).toBe(686);
    // Every one of them has a curve for every minute that is tried.
    for (const station of complete) for (const minutes of [10, 11, 59, 61, 700, 1440]) expect(curveFor(station.fits, minutes)).not.toBeNull();
  });
});
