import { describe, expect, it } from 'vitest';
import data from '../data/stations.json';
import { PERIODS, curveFor } from '../shared/idf';
import type { DepthCurve } from '../shared/idf';
import { parseStations } from '../shared/stations';
import {
  airport, bransbyWilliams, flowOf, intensityOf, peakFor, peaksFor, raiseFor, raised, siteOf,
} from './runoff';
import { SURFACES, SURFACE_GROUPS, UNITS } from './surfaces';

const INCH = 25.4;
const ACRE = UNITS.ac.hectares;
const CUBIC_FOOT = 28.316_846_592;
const torontoCity = parseStations(data).find(({ id }) => id === '6158355');
const tenMinutes = curveFor(torontoCity?.fits ?? [], 10) as DepthCurve;

describe('the rational method', () => {
  // FHWA, HEC-22, 4th edition (2024). The examples are in feet, and one acre at one inch an hour is one cubic foot a second.
  it('weighs the coefficients of example 4.1 by area', () => {
    const before = siteOf([{ hectares: 22.1, coefficient: 0.25 }, { hectares: 21.2, coefficient: 0.22 }]);
    expect(before.coefficient).toBeCloseTo(0.235, 3);
    const after = siteOf([{ hectares: 5.4, coefficient: 0.9 }, { hectares: 1.6, coefficient: 0.15 }, { hectares: 18.6, coefficient: 0.25 }, { hectares: 17.7, coefficient: 0.22 }]);
    expect(after.coefficient).toBeCloseTo(0.315, 3);
    expect(after.hectares).toBeCloseTo(43.3, 10);
  });

  it.each([
    // Example 4.3, before and after building; then three inlets of example 7.4 and one pipe run of chapter 9.
    [0.235, 1.9, 43.3, 19.3], [0.315, 2.3, 43.3, 31.4], [0.73, 7.1, 0.64, 3.3], [0.73, 7.1, 0.35, 1.8], [0.73, 7.1, 0.99, 5.1], [0.73, 7.1, 1.31, 6.8],
  ])('gives the flow of HEC-22 for C = %d, %d in/h and %d acres', (coefficient, inches, acres, cubicFeet) => {
    // The guide rounds the constant 1.008 to 1.
    expect(flowOf(coefficient, inches * INCH, acres * ACRE) / CUBIC_FOOT / 1.008).toBeCloseTo(cubicFeet, 1);
  });

  it('is the 2.78 CiA of Ontario’s design criteria', () => {
    expect(flowOf(1, 1, 1)).toBeCloseTo(2.78, 2);
  });

  it('works out a site at Toronto City from the depth ECCC prints', () => {
    // ECCC's table: 19.07 mm in 10 minutes once in 10 years, so 114.42 mm/h, and 0.4 x 114.42 x 2 / 0.36 = 254.3 L/s.
    const peak = peakFor([{ hectares: 2, coefficient: 0.4 }], tenMinutes, 10, 10, true);
    expect(peak.depth).toBeCloseTo(19.07, 2);
    expect(peak.intensity).toBeCloseTo(114.42, 1);
    expect(peak.flow).toBeCloseTo(254.3, 0);
    expect(peak.range[0]).toBeLessThan(peak.flow);
    expect(peak.range[1]).toBeGreaterThan(peak.flow);
  });

  it('rises with the return period at every station and duration', () => {
    for (const { id, fits } of parseStations(data)) {
      for (const minutes of [5, 7, 10, 12, 20, 60, 90, 400, 1440]) {
        const curve = curveFor(fits, minutes);
        if (!curve) continue;
        for (const raise of [true, false]) {
          const flows = peaksFor([{ hectares: 1, coefficient: 0.9 }, { hectares: 3, coefficient: 0.2 }], curve, minutes, raise).map(({ flow }) => flow);
          expect(flows).toHaveLength(PERIODS.length);
          expect(flows.every((flow, i) => Number.isFinite(flow) && flow > (flows[i - 1] ?? 0)), `${id} ${minutes}`).toBe(true);
        }
      }
    }
  });
});

describe('rare storms', () => {
  it('raise the coefficient as Design Chart 1.07 says', () => {
    expect(PERIODS.map(raiseFor)).toEqual([1, 1, 1, 1.1, 1.2, 1.25, 1.25]);
    expect(raised(0.4, 100)).toBe(0.5);
  });

  it('never make more water run off than falls', () => {
    expect(raised(0.95, 100)).toBe(1);
    // Each part has its own limit: the roof stops at 1, the lawn does not.
    const parts = [{ hectares: 1, coefficient: 0.95 }, { hectares: 1, coefficient: 0.2 }];
    expect(peakFor(parts, tenMinutes, 10, 100, true).coefficient).toBeCloseTo((1 + 0.25) / 2, 10);
    expect(peakFor(parts, tenMinutes, 10, 100, false).coefficient).toBeCloseTo((0.95 + 0.2) / 2, 10);
  });
});

describe('minutes until the far corner drains', () => {
  it('match the example printed on Design Chart 1.11', () => {
    // Read off a nomograph: 216 minutes for 3,100 m at 0.015 % and 620 ha.
    expect(bransbyWilliams(620, 3100, 0.015) / 216).toBeCloseTo(1, 2);
  });

  it('match hours worked out by an Ontario consultant with both formulas', () => {
    for (const [hectares, metres, slope, byAirport, byBransbyWilliams] of [[4.32, 184.5, 1.08, 0.54, 0.15], [13.33, 552.64, 1.09, 0.93, 0.4], [2.66, 133.35, 3.75, 0.3, 0.09], [1.93, 107.85, 3.71, 0.27, 0.07]] as const) {
      expect(airport(0.35, metres, slope) / 60).toBeCloseTo(byAirport, 2);
      expect(bransbyWilliams(hectares, metres, slope) / 60).toBeCloseTo(byBransbyWilliams, 2);
    }
  });
});

describe('surfaces', () => {
  it('have their own ids and coefficients in order', () => {
    expect(SURFACES.size).toBe(SURFACE_GROUPS.flatMap(({ surfaces }) => surfaces).length);
    for (const { id, low, typical, high } of SURFACES.values()) {
      expect(id).toMatch(/^[a-z-]+$/);
      expect(low, id).toBeLessThanOrEqual(typical);
      expect(typical, id).toBeLessThanOrEqual(high);
      expect(high, id).toBeLessThanOrEqual(0.95);
    }
  });

  it('start in the middle of their range, and on loam in the countryside', () => {
    expect(SURFACES.get('homes')?.typical).toBe(0.4);
    expect(SURFACES.get('pavement')?.typical).toBe(0.88);
    expect(SURFACES.get('suburb')?.typical).toBe(0.33);
    expect(SURFACES.get('clay-steep')?.typical).toBe(0.3);
    expect(SURFACES.get('field-flat')?.typical).toBe(0.35);
  });

  it('come in units that agree with each other', () => {
    expect(UNITS.m2.hectares * 10_000).toBe(1);
    // An acre is 43,560 square feet.
    expect(UNITS.ac.hectares).toBeCloseTo((43_560 * 0.3048 ** 2) / 10_000, 12);
  });
});

it('turns a depth into an hourly rate', () => {
  expect(intensityOf(20, 10)).toBe(120);
  expect(intensityOf(48, 1440)).toBe(2);
});
