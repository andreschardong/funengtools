import { describe, expect, it } from 'vitest';
import data from '../data/stations.json';
import {
  confidenceAt, depthAt, deviationOf, meanOf, toReduced, toYears,
} from '../shared/gumbel';
import type { Fit } from '../shared/gumbel';
import { DURATIONS, PERIODS, curveFor } from '../shared/idf';
import { parseStations } from '../shared/stations';
import published from './fixtures/eccc-amounts.json';
import {
  CLASSES, OFFERED_DURATIONS, chanceWithin, classOf, periodOf, rangeOf, shownYears, spokenYears,
} from './rarity';

const stations = parseStations(data);
const byId = new Map(stations.map((station) => [station.id, station]));
const fitsOf = (id: string): readonly (Fit | null)[] => byId.get(id)?.fits ?? [];
const TORONTO_CITY = fitsOf('6158355');

/** ECCC's own table: for each station, nine durations of seven depths in mm, or 0 where ECCC has no analysis. */
const tables = published as unknown as Record<string, (number[] | 0)[]>;

describe('Gumbel arithmetic', () => {
  it.each([1.5, 2, 5, 10, 25, 50, 100, 200, 1000])('turns %d years into a reduced variate and back', (years) => {
    expect(toYears(toReduced(years))).toBeCloseTo(years, 8);
  });

  it('gives the mean and standard deviation ECCC prints for Toronto City, 2 h', () => {
    const fit = TORONTO_CITY[5] as Fit;
    expect(fit.years).toBe(77);
    expect(meanOf(fit)).toBeCloseTo(29.9, 1);
    expect(deviationOf(fit)).toBeCloseTo(12.1, 1);
  });

  it('gives the confidence limits ECCC prints for Toronto City, 5 min (mm/h)', () => {
    const fit = TORONTO_CITY[0] as Fit;
    const limits = PERIODS.map((years) => confidenceAt(fit, toReduced(years)) * 12);
    [9.1, 15.4, 20.8, 28, 33.5, 39, 44.6].forEach((value, i) => expect(limits[i]).toBeCloseTo(value, 1));
  });
});

describe("ECCC's published tables", () => {
  it('has the same 751 stations', () => {
    expect(stations).toHaveLength(751);
    expect(new Set(Object.keys(tables))).toEqual(new Set(byId.keys()));
  });

  it('are given back to 0.01 mm at every station, duration and return period', () => {
    let checked = 0;
    let worst = 0;
    for (const [id, table] of Object.entries(tables)) {
      table.forEach((row, d) => {
        const curve = curveFor(fitsOf(id), DURATIONS[d] as number);
        if (row === 0) {
          expect(curve, `${id} ${DURATIONS[d]} min`).toBeNull();
          return;
        }
        PERIODS.forEach((years, p) => {
          checked += 1;
          worst = Math.max(worst, Math.abs((curve?.depth(toReduced(years)) ?? Number.NaN) - (row[p] as number)));
        });
      });
    }
    expect(checked).toBe(45_535);
    expect(checked).toBe(data.checkedValues);
    expect(worst).toBeLessThan(0.0052);
  });

  it('give back their own return period when a published depth is typed in', () => {
    let worst = 0;
    for (const [id, table] of Object.entries(tables)) {
      table.forEach((row, d) => {
        if (row === 0) return;
        const curve = curveFor(fitsOf(id), DURATIONS[d] as number);
        PERIODS.forEach((years, p) => {
          const period = periodOf(curve as NonNullable<typeof curve>, row[p] as number);
          expect(typeof period, `${id} ${DURATIONS[d]} min ${years} years`).toBe('number');
          worst = Math.max(worst, Math.abs((period as number) / years - 1));
        });
      });
    }
    // The tables are rounded to 0.01 mm; on the flattest curve (5-minute rain in the Arctic) that is 2 % of a period.
    expect(worst).toBeLessThan(0.025);
  });
});

describe('periodOf', () => {
  const twoHours = curveFor(TORONTO_CITY, 120) as NonNullable<ReturnType<typeof curveFor>>;

  it('matches the closed form for one of ECCC\'s durations', () => {
    const fit = TORONTO_CITY[5] as Fit;
    expect(periodOf(twoHours, 60)).toBeCloseTo(toYears((60 - fit.location) / fit.scale), 6);
    expect(periodOf(twoHours, 60)).toBeCloseTo(43.6, 1);
  });

  it('gives no number past either end of the tables', () => {
    expect(periodOf(twoHours, 10)).toBe('under');
    expect(periodOf(twoHours, 27.8)).toBe('under');
    expect(periodOf(twoHours, 74.6)).toBe('over');
    expect(periodOf(twoHours, 500)).toBe('over');
  });

  it('accepts the printed values at both ends', () => {
    expect(periodOf(twoHours, 27.9)).toBeCloseTo(2, 1);
    expect(periodOf(twoHours, 74.5)).toBeCloseTo(200, 0);
  });

  it('rises with depth and falls with duration', () => {
    const periods = [30, 40, 50, 60, 70].map((depth) => periodOf(twoHours, depth) as number);
    expect([...periods].sort((a, b) => a - b)).toEqual(periods);
    const longer = [120, 180, 240, 300, 360].map((minutes) => periodOf(curveFor(TORONTO_CITY, minutes) as typeof twoHours, 62) as number);
    expect([...longer].sort((a, b) => b - a)).toEqual(longer);
  });
});

describe('durations between ECCC\'s', () => {
  it('reads a straight line on log scales', () => {
    const y = toReduced(100);
    const at = (minutes: number): number => (curveFor(TORONTO_CITY, minutes) as NonNullable<ReturnType<typeof curveFor>>).depth(y);
    const share = Math.log(180 / 120) / Math.log(360 / 120);
    expect(at(180)).toBeCloseTo(at(120) ** (1 - share) * at(360) ** share, 8);
    expect(at(180)).toBeCloseTo(72.2, 1);
    expect(curveFor(TORONTO_CITY, 180)?.between).toEqual([120, 360]);
    expect(curveFor(TORONTO_CITY, 180)?.years).toBe(76);
  });

  it('stays between its neighbours at every station', () => {
    for (const { id, fits } of stations) {
      for (const minutes of OFFERED_DURATIONS) {
        const curve = curveFor(fits, minutes);
        if (!curve?.between) continue;
        const [a, b] = curve.between.map((m) => (curveFor(fits, m) as typeof curve).depth(toReduced(25))) as [number, number];
        const value = curve.depth(toReduced(25));
        expect(value, `${id} ${minutes}`).toBeGreaterThanOrEqual(Math.min(a, b) - 1e-9);
        expect(value, `${id} ${minutes}`).toBeLessThanOrEqual(Math.max(a, b) + 1e-9);
      }
    }
  });

  it('gives nothing where a neighbour is missing', () => {
    // Lake Cowichan has hourly data only; Williams Lake has no 6 h or 12 h analysis.
    const lakeCowichan = fitsOf('1012055');
    expect([5, 30, 45].map((m) => curveFor(lakeCowichan, m))).toEqual([null, null, null]);
    expect(curveFor(lakeCowichan, 90)).not.toBeNull();
    const williamsLake = fitsOf('1098940');
    expect([180, 360, 480, 720, 1080].map((m) => curveFor(williamsLake, m))).toEqual([null, null, null, null, null]);
    expect(curveFor(williamsLake, 1440)).not.toBeNull();
  });

  it('refuses durations outside 5 minutes to 24 hours', () => {
    expect(curveFor(TORONTO_CITY, 4)).toBeNull();
    expect(curveFor(TORONTO_CITY, 1441)).toBeNull();
  });
});

describe('rangeOf', () => {
  it('surrounds the answer at every station and offered duration', () => {
    const order = (period: ReturnType<typeof periodOf>): number => (period === 'under' ? 0 : period === 'over' ? Infinity : period);
    for (const { id, fits } of stations) {
      for (const minutes of OFFERED_DURATIONS) {
        const curve = curveFor(fits, minutes);
        if (!curve) continue;
        for (const years of [3, 20, 90]) {
          const depth = curve.depth(toReduced(years));
          const [low, high] = rangeOf(curve, depth).map(order) as [number, number];
          expect(low, `${id} ${minutes} ${years}`).toBeLessThan(years);
          expect(high, `${id} ${minutes} ${years}`).toBeGreaterThan(years);
        }
      }
    }
  });

  it('has a band that rises with the return period at every station, so the answer is unique', () => {
    const steps = Array.from({ length: 40 }, (_, i) => toReduced(2) + (i / 39) * (toReduced(200) - toReduced(2)));
    for (const { id, fits } of stations) {
      for (const minutes of OFFERED_DURATIONS) {
        const curve = curveFor(fits, minutes);
        if (!curve) continue;
        for (const band of [curve.depth, curve.lower, curve.upper]) {
          const values = steps.map(band);
          expect(values.every((v, i) => Number.isFinite(v) && (i === 0 || v > (values[i - 1] as number))), `${id} ${minutes}`).toBe(true);
        }
      }
    }
  });
});

describe('classOf', () => {
  it.each([
    ['under', 0], [2, 1], [9.4, 1], [9.6, 2], [10, 2], [24.4, 2], [24.6, 3], [25, 3], [49.4, 3], [49.6, 4], [50, 4],
    [99.4, 4], [99.6, 5], [100, 5], [200, 5], ['over', 5],
  ] as const)('puts %s in class %d', (period, expected) => {
    expect(classOf(period)).toBe(expected);
  });

  it('never disagrees with the number of years in the headline', () => {
    for (let period = 2; period <= 200; period += 0.01) {
      const index = classOf(period);
      expect(spokenYears(period), String(period)).toBeGreaterThanOrEqual((CLASSES[index] as { from: number }).from);
      expect(spokenYears(period), String(period)).toBeLessThan(CLASSES[index + 1]?.from ?? Infinity);
      if (period >= 5) expect(spokenYears(period)).toBe(shownYears(period));
    }
  });

  it('has one class per colour, starting at an ordinary storm', () => {
    expect(CLASSES).toHaveLength(6);
    expect(CLASSES[0].from).toBe(0);
  });
});

describe('chanceWithin', () => {
  it('is 1 in T for one year and compounds over more', () => {
    expect(chanceWithin(100, 1)).toBeCloseTo(0.01, 10);
    expect(chanceWithin(100, 25)).toBeCloseTo(0.2222, 4);
    expect(chanceWithin(2, 25)).toBeGreaterThan(0.9999);
  });
});

// Depth at a published return period, worked out here a second way, straight from the definition of the distribution.
it('agrees with the Gumbel distribution function itself', () => {
  const fit = TORONTO_CITY[8] as Fit;
  for (const years of PERIODS) {
    const depth = depthAt(fit, toReduced(years));
    const notExceeded = Math.exp(-Math.exp(-(depth - fit.location) / fit.scale));
    expect(1 - notExceeded).toBeCloseTo(1 / years, 10);
  }
});
