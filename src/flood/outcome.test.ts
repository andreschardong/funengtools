import { describe, expect, it } from 'vitest';
import data from '../data/stations.json';
import { curveFor } from '../shared/idf';
import { capacity } from '../shared/manning';
import type { Pipe } from '../shared/manning';
import { peaksFor } from '../shared/runoff';
import { parseStations } from '../shared/stations';
import type { Station } from '../shared/stations';
import { outcomeOf, outcomesOf } from './outcome';
import { SIZES } from './state';

const toronto = parseStations(data).find(({ id }) => id === '6158355') as Station;
const pipe: Pipe = { size: 450, roughness: 0.013, slope: 1 };
const storms = (size: number) => outcomesOf(peaksFor([{ hectares: 3, coefficient: 0.4 }], curveFor(toronto.fits, 10) as NonNullable<ReturnType<typeof curveFor>>, 10, true), { ...pipe, size });

describe('a storm on a street', () => {
  it('fills the pipe first and leaves the rest on top', () => {
    // Worked out apart from this code, from ECCC's published 10-minute depths and a cross-section cut into 2 mm strips.
    const expected = [[251, 0, 0], [329, 44, 4.0], [381, 96, 5.4], [492, 207, 7.2], [595, 310, 8.3], [680, 395, 9.1], [740, 455, 9.6]];
    storms(450).forEach(({ peak, piped, street, water }, i) => {
      const [sends, rest, depth] = expected[i] as [number, number, number];
      expect(Math.abs(peak.flow - sends), `${peak.years} years`).toBeLessThan(1);
      expect(Math.abs(street - rest), `${peak.years} years`).toBeLessThan(1);
      expect((water?.depth ?? NaN) * 100).toBeCloseTo(depth, 1);
      expect(piped + street).toBeCloseTo(peak.flow, 9);
    });
  });

  it('leaves less on the street with every bigger pipe', () => {
    const left = SIZES.map((size) => storms(size)[5]?.street ?? NaN);
    left.forEach((street, i) => expect(street).toBeLessThanOrEqual(left[i - 1] ?? Infinity));
    expect(left.at(-1)).toBe(0);
  });

  it('is dry with exactly what the pipe carries', () => {
    expect(outcomeOf(capacity(pipe), pipe)).toEqual({ piped: capacity(pipe), street: 0, water: { depth: 0, speed: 0, spread: 0 } });
    expect(outcomeOf(0, pipe).street).toBe(0);
  });

  it('leaves more on the street when catch basins are blocked', () => {
    expect(outcomeOf(300, pipe, 0.5).street).toBeCloseTo(300 - capacity(pipe) / 2, 9);
    expect(outcomeOf(300, pipe, 0).street).toBe(300);
  });

  it('gives up on water deeper than the page goes', () => {
    expect(outcomeOf(1e6, pipe).water).toBeNull();
  });
});
