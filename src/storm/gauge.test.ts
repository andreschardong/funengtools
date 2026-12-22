import { describe, expect, it } from 'vitest';
import data from '../data/stations.json';
import { dragStep, spread, tickStep } from './gauge';
import { toReduced } from './gumbel';
import { OFFERED_DURATIONS, PERIODS, curveFor } from './rarity';
import { parseStations } from './stations';

describe('spread', () => {
  it('leaves labels alone when they already fit', () => {
    expect(spread([400, 350, 300], 20)).toEqual([400, 350, 300]);
  });

  it('moves two close labels the same distance apart', () => {
    expect(spread([110, 100], 20)).toEqual([115, 95]);
  });

  it('keeps the order and the gap for any station and duration', () => {
    for (const { id, fits } of parseStations(data)) {
      for (const minutes of OFFERED_DURATIONS) {
        const curve = curveFor(fits, minutes);
        if (!curve) continue;
        const depths = PERIODS.map((years) => curve.depth(toReduced(years)));
        const top = (depths[6] as number) * 1.08;
        const wanted = depths.map((depth) => 508 - (depth / top) * 434);
        const placed = spread(wanted, 19);
        placed.forEach((y, i) => {
          if (i > 0) expect((placed[i - 1] as number) - y, `${id} ${minutes}`).toBeGreaterThanOrEqual(19 - 1e-9);
          expect(Math.abs(y - (wanted[i] as number)), `${id} ${minutes}`).toBeLessThan(40);
        });
        expect(Math.min(...placed), `${id} ${minutes}`).toBeGreaterThan(20);
      }
    }
  });
});

describe('the scale', () => {
  it.each([[8, 1], [16, 2], [44, 5], [80, 10], [175, 20], [210, 25], [430, 50]])('a top of %d mm has a label every %d mm', (top, step) => {
    expect(tickStep(top)).toBe(step);
  });

  it('drags in finer steps on a shorter scale', () => {
    expect([12, 50, 80, 300].map(dragStep)).toEqual([0.1, 0.5, 1, 1]);
  });
});
