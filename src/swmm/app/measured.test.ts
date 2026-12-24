// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { parseModel } from '../../compare/model';
import { MEASURED, MOST, MeasuredError, computedAt, fitOf, measuredOf, nearest, readMeasured, startOf } from './measured';

const HOUR = 3_600_000;
const MINUTE = 60_000;
const start = Date.UTC(2026, 6, 1);

describe('the start of a run', () => {
  it('is the model’s own date and time, and 1 January 2004 when it says nothing', () => {
    expect(startOf(parseModel('[OPTIONS]\nSTART_DATE 07/01/2026\nSTART_TIME 06:30:00\n'))).toBe(start + 6.5 * HOUR);
    expect(startOf(parseModel('[OPTIONS]\nSTART_DATE 07/01/2026\n'))).toBe(start);
    expect(startOf(parseModel('[OPTIONS]\nFLOW_UNITS LPS\n'))).toBe(Date.UTC(2004, 0, 1));
  });
});

describe('a calibration file as EPA SWMM reads them', () => {
  // The excerpt of SWMM's user's manual, section 11.5, with its two conduits.
  const manual = [
    ';Flows for Selected Conduits',
    ';Conduit Days Time Flow',
    ';-----------------------------',
    '1030',
    '      0  0:15 0',
    '      0  0:30 0',
    '      0  0:45 23.88',
    '      0  1:00 94.58',
    '      0  1:15 115.37',
    '1602',
    '      0  0:15 5.76',
    '      0  0:30 38.51',
    '      0  1:00 67.93',
    '      0  1:15 68.01',
  ].join('\r\n');

  it('has a part’s name on a line of its own, and days, a time and a value under it', () => {
    const { series, elapsed } = readMeasured(manual, start);
    expect(elapsed).toBe(true);
    expect(series.map(({ name }) => name)).toEqual(['1030', '1602']);
    expect([...(series[0]?.times ?? [])]).toEqual([15, 30, 45, 60, 75].map((minutes) => start + minutes * MINUTE));
    expect([...(series[0]?.values ?? [])]).toEqual([0, 0, 23.88, 94.58, 115.37]);
    expect([...(series[1]?.times ?? [])]).toEqual([15, 30, 60, 75].map((minutes) => start + minutes * MINUTE));
    expect([...(series[1]?.values ?? [])]).toEqual([5.76, 38.51, 67.93, 68.01]);
  });

  it('counts whole days and the time after them, and reads a date as month, day and year', () => {
    const { series, elapsed } = readMeasured('P1\n 1 2:30 7\n 7/3/2026 0:10 8 ; a comment\nJUL-04-2026 12:00:30 9\n', start);
    expect(elapsed).toBe(true);
    expect([...(series[0]?.times ?? [])]).toEqual([start + 26.5 * HOUR, Date.UTC(2026, 6, 3, 0, 10), Date.UTC(2026, 6, 4, 12, 0, 30)]);
    expect([...(series[0]?.values ?? [])]).toEqual([7, 8, 9]);
    expect(readMeasured('P1\n7/3/2026 0:10 8\n', start).elapsed).toBe(false);
  });

  it('takes more values on a line than one, and keeps the first: a file of pollutants has one each', () => {
    expect([...(readMeasured('MH1\n0 0:05 1.5 99 98\n', start).series[0]?.values ?? [])]).toEqual([1.5]);
  });

  it('puts a part that comes twice into one series, in the order of time', () => {
    const { series } = readMeasured('P1\n0 2:00 3\nP2\n0 1:00 5\np1\n0 1:00 2\n0 0:30 1\n', start);
    expect(series.map(({ name }) => name)).toEqual(['P1', 'P2']);
    expect([...(series[0]?.values ?? [])]).toEqual([1, 2, 3]);
    expect([...(series[0]?.times ?? [])]).toEqual([0.5, 1, 2].map((hours) => start + hours * HOUR));
  });

  it('leaves out a part that has no measurements under its name', () => {
    expect(readMeasured('Empty\nP1\n0 0:05 1\n', start).series.map(({ name }) => name)).toEqual(['P1']);
  });
});

describe('a plain table of times and values', () => {
  it('is one series without a name, with commas, quotes, headings and dates of any of the usual kinds', () => {
    const text = '\uFEFFDate,Time,Flow (L/s)\n"2026-07-01","00:10",4.5\n07/01/2026,00:20:00,6\n2026-07-01T00:30:00Z,7.25\n2026-07-01T00:40:00.000+02:00,8\n';
    const { series, elapsed } = readMeasured(text, 0);
    expect(elapsed).toBe(false);
    expect(series).toHaveLength(1);
    expect(series[0]?.name).toBe('');
    expect([...(series[0]?.times ?? [])]).toEqual([10, 20, 30, 40].map((minutes) => start + minutes * MINUTE));
    expect([...(series[0]?.values ?? [])]).toEqual([4.5, 6, 7.25, 8]);
  });

  it('reads a time without a day from the start of the run, as hours or as a clock, and a day without a time as its midnight', () => {
    const { series, elapsed } = readMeasured('hours value\n0.25 1\n1:30 2\n', start);
    expect(elapsed).toBe(true);
    expect([...(series[0]?.times ?? [])]).toEqual([start + 15 * MINUTE, start + 90 * MINUTE]);
    expect([...(readMeasured('7/2/2026 5\n2026-07-03 6\n', start).series[0]?.times ?? [])]).toEqual([Date.UTC(2026, 6, 2), Date.UTC(2026, 6, 3)]);
  });
});

describe('a file that is not measurements', () => {
  const problem = (text: string): string => {
    try {
      readMeasured(text, start);
    } catch (error) {
      if (error instanceof MeasuredError) return error.message;
      throw error;
    }
    return 'read';
  };

  it('is told so, with the line', () => {
    expect(problem('')).toMatch(/^No measurements in it/);
    expect(problem('; only a comment\nP1\nP2\n')).toMatch(/^No measurements in it/);
    expect(problem('P1\n0 0:15 1\n0 soon 2\n')).toBe('Line 3 is not a time and a value: “0 soon 2”.');
    expect(problem('P1\n0 0:15 1\n-1 0:15 2\n')).toBe('Line 3 is not a time and a value: “-1 0:15 2”.');
    expect(problem('0 0:15 1\n13/45/2026 0:15 nothing\n')).toMatch(/^Line 2 is not a time and a value/);
    // Headings are let through at the top only, and only a few of them.
    expect(problem('a b\nc d\ne f\ng h\n0 0:15 1\n')).toMatch(/^Line 4 is not a time and a value/);
    expect(problem(`P1\n0 0:15 1\n${'x'.repeat(80)} y z\n`)).toContain(`“${'x'.repeat(60)}…”`);
  });

  it('is not read past the most that the page takes', () => {
    const many = Array.from({ length: MOST + 1 }, (_, i) => `${i} 1`).join('\n');
    expect(problem(many)).toMatch(/^More than 200,000 values/);
  });
});

describe('what a file can be of', () => {
  it('is what SWMM compares in its plots, less the water quality, the snow and the groundwater', () => {
    expect(MEASURED.map(({ id }) => id)).toEqual(['link-flow', 'link-depth', 'link-velocity', 'node-depth', 'node-inflow', 'node-flooding', 'area-runoff']);
    expect(measuredOf('node-depth')?.variable).toBe('depth');
    expect(measuredOf('nothing')).toBeUndefined();
    // Only a flow adds up to a volume.
    expect(MEASURED.filter(({ volume }) => volume).every(({ unit }) => unit === 'flow')).toBe(true);
  });
});

describe('a run read at the time of a measurement', () => {
  // Report times every 10 minutes from 00:10: 0, 10, 30, 20, 0.
  const run = { periods: 5, time: (period: number): number => start + (period + 1) * 10 * MINUTE, values: [0, 10, 30, 20, 0] };

  it('is on the straight line between two report times, and nothing outside the run', () => {
    expect(computedAt(run, start + 10 * MINUTE)).toBe(0);
    expect(computedAt(run, start + 15 * MINUTE)).toBe(5);
    expect(computedAt(run, start + 27 * MINUTE)).toBeCloseTo(24, 12);
    expect(computedAt(run, start + 50 * MINUTE)).toBe(0);
    expect(computedAt(run, start + 9 * MINUTE)).toBeNaN();
    expect(computedAt(run, start + 51 * MINUTE)).toBeNaN();
    expect(computedAt({ periods: 1, time: () => start, values: [4] }, start)).toBe(4);
    expect(computedAt({ periods: 0, time: () => start, values: [] }, start)).toBeNaN();
  });

  it('fits measurements that are the run itself perfectly', () => {
    const times = [10, 20, 30, 40, 50].map((minutes) => start + minutes * MINUTE);
    const fit = fitOf(times, run.values, run);
    expect(fit).toMatchObject({ count: 5, outside: 0, from: times[0], to: times[4], nse: 1, rmse: 0 });
    expect(fit?.measured).toEqual({ peak: 30, at: times[2], sum: 60 * 10 * MINUTE });
    expect(fit?.computed).toEqual(fit?.measured);
  });

  it('gives the peaks, the areas under the lines, Nash–Sutcliffe and the root mean square, by hand', () => {
    // Measured at 00:15, 00:25, 00:35 and 00:45, where the run has 5, 20, 25 and 10. One more lies after the run.
    const times = [15, 25, 35, 45, 70].map((minutes) => start + minutes * MINUTE);
    const fit = fitOf(times, [4, 26, 20, 10, 99], run);
    expect(fit?.count).toBe(4);
    expect(fit?.outside).toBe(1);
    expect([fit?.from, fit?.to]).toEqual([times[0], times[3]]);
    expect(fit?.measured.peak).toBe(26);
    expect(fit?.measured.at).toBe(times[1]);
    // The run's own peak of 30 at 00:30 lies between two measurements, and still counts.
    expect(fit?.computed.peak).toBe(30);
    expect(fit?.computed.at).toBe(start + 30 * MINUTE);
    // Trapezoids over the measured times: (4+26)/2 + (26+20)/2 + (20+10)/2 = 53, and (5+20)/2 + (20+25)/2 + (25+10)/2 = 52.5, times 10 minutes.
    expect(fit?.measured.sum).toBeCloseTo(53 * 10 * MINUTE, 6);
    expect(fit?.computed.sum).toBeCloseTo(52.5 * 10 * MINUTE, 6);
    // Differences 1, -6, 5 and 0: 62 in squares. The measured mean is 15, and their squares about it are 121 + 121 + 25 + 25 = 292.
    expect(fit?.nse).toBeCloseTo(1 - 62 / 292, 12);
    expect(fit?.rmse).toBeCloseTo(Math.sqrt(62 / 4), 12);
  });

  it('has no Nash–Sutcliffe for measurements that are all the same, no area for one alone, and nothing for none in the run', () => {
    const times = [15, 25].map((minutes) => start + minutes * MINUTE);
    expect(fitOf(times, [7, 7], run)?.nse).toBeNull();
    const one = fitOf(times.slice(0, 1), [7], run);
    expect(one?.measured.sum).toBeNull();
    expect(one?.computed.sum).toBeNull();
    expect(one?.count).toBe(1);
    expect(fitOf([start, start + 5 * HOUR], [1, 2], run)).toBeNull();
    expect(fitOf([], [], run)).toBeNull();
  });

  it('takes a flow without its sign where the page draws it so', () => {
    const times = [20, 30].map((minutes) => start + minutes * MINUTE);
    expect(fitOf(times, [-10, -30], run, true)).toMatchObject({ rmse: 0, measured: { peak: 30 } });
    expect(fitOf(times, [-10, -30], run)?.measured.peak).toBe(-10);
  });
});

describe('the measurement nearest to a time', () => {
  const times = [10, 20, 40].map((minutes) => start + minutes * MINUTE);

  it('is found when it is within reach, and not otherwise', () => {
    expect(nearest(times, start + 11 * MINUTE, 2 * MINUTE)).toBe(0);
    expect(nearest(times, start + 19 * MINUTE, 2 * MINUTE)).toBe(1);
    expect(nearest(times, start + 30 * MINUTE, 2 * MINUTE)).toBe(-1);
    expect(nearest(times, start + 31 * MINUTE, 10 * MINUTE)).toBe(2);
    expect(nearest(times, start, 10 * MINUTE)).toBe(0);
    expect(nearest(times, start + 60 * MINUTE, 30 * MINUTE)).toBe(2);
    expect(nearest([], start, HOUR)).toBe(-1);
    expect(nearest(times.slice(0, 1), start + 10 * MINUTE, 0)).toBe(0);
  });
});
