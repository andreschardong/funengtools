import { describe, expect, it } from 'vitest';
import { addressOf, piecesOf } from './eccc';
import type { Raw } from './eccc';
import {
  csvOf, hecRain, swmmClimate, swmmRain,
} from './files';
import {
  compareWithDaily, doubtsOf, gapsOf, monthsOf, recordOf, summaryOf,
} from './record';
import { TORONTO, hasRain } from './stations';

const pad = (n: number): string => String(n).padStart(2, '0');
/** The storm of 16 July 2024 as ECCC's gauge in Toronto City has it, by the hour that ends. */
const STORM: Record<number, number> = {
  9: 17.1, 10: 13.7, 11: 45, 12: 7.8,
};
const hour = (day: number, at: number, amount: number | null, flag: string | null = null): Raw => ({
  LOCAL_DATE: `2024-07-${pad(day)} ${pad(at)}:00:00`, UTC_DATE: `2024-07-${pad(at + 5 > 23 ? day + 1 : day)}T${pad((at + 5) % 24)}:00:00`, PRECIP_AMOUNT: amount, PRECIP_AMOUNT_FLAG: flag, TEMP: 20,
});
/** Two days, from the hour that ends at 01:00 on the 16th to the one that ends at 00:00 on the 18th. */
const rows: Raw[] = [
  ...Array.from({ length: 23 }, (_, i) => hour(16, i + 1, STORM[i + 1] ?? 0)),
  ...Array.from({ length: 24 }, (_, i) => hour(17, i, 0)),
  hour(18, 0, 0),
];
const period = { from: '2024-07-16', to: '2024-07-17' };
const whole = recordOf(rows, 'hour', period);
const holed = recordOf(rows.filter((row) => !/16 (03|04|05|20)/.test(row['LOCAL_DATE'] as string)), 'hour', period);

describe('asking ECCC', () => {
  it('asks for an hourly year at a time', () => {
    expect(piecesOf({ from: '2019-11-05', to: '2021-02-01' }, 'hour')).toEqual([
      { from: '2019-11-05', to: '2019-12-31' }, { from: '2020-01-01', to: '2020-12-31' }, { from: '2021-01-01', to: '2021-02-01' },
    ]);
    expect(piecesOf({ from: '1990-01-01', to: '2013-12-31' }, 'day')).toHaveLength(2);
  });

  it('asks for the hours that began in the period', () => {
    expect(new URL(addressOf('6158355', 'hour', { from: '2024-12-31', to: '2024-12-31' })).searchParams.get('datetime')).toBe('2024-12-31 01:00:00/2025-01-01 00:00:00');
  });
});

describe('a record', () => {
  it('has a place for every hour', () => {
    expect(whole.rows).toHaveLength(48);
    expect(summaryOf(whole)).toMatchObject({ slots: 48, known: 48, gaps: [], most: { amount: 45 } });
    expect(summaryOf(whole).total).toBeCloseTo(83.6);
    expect(summaryOf(whole).mostInDay?.amount).toBeCloseTo(83.6);
    expect(whole.utcAhead).toBe(5);
  });

  it('counts leap years and whole years', () => {
    expect(recordOf([], 'hour', { from: '2024-01-01', to: '2024-12-31' }).rows).toHaveLength(8784);
    expect(recordOf([], 'day', { from: '2023-01-01', to: '2023-12-31' }).rows).toHaveLength(365);
  });

  it('finds what is missing, whether the row or only its value is', () => {
    expect(gapsOf(holed, 'PRECIP_AMOUNT').map(({ count }) => count)).toEqual([3, 1]);
    const blank = recordOf([...rows.slice(0, 5), hour(16, 6, null, 'M'), ...rows.slice(6)], 'hour', period);
    expect(gapsOf(blank, 'PRECIP_AMOUNT')).toHaveLength(1);
    expect(doubtsOf(blank).size).toBe(0);
  });

  it('takes an hour as part of the month in which it began', () => {
    const july = recordOf([{ LOCAL_DATE: '2024-08-01 00:00:00', PRECIP_AMOUNT: 5 }], 'hour', { from: '2024-07-31', to: '2024-07-31' });
    expect(monthsOf(july)).toEqual([{ year: 2024, month: 6, total: 5, slots: 24, missing: 23 }]);
  });

  it('agrees with the daily record when the hours are those of ECCC’s day', () => {
    const daily = recordOf([{ LOCAL_DATE: '2024-07-16 00:00:00', TOTAL_PRECIPITATION: 83.6 }, { LOCAL_DATE: '2024-07-17 00:00:00', TOTAL_PRECIPITATION: 0 }], 'day', period);
    // The last hour of the 17th ends at 01:00 on the 18th, which is not in the period, so only the 16th is whole.
    const check = compareWithDaily(whole, daily);
    expect(check).toMatchObject({ days: 1, daily: 83.6, apart: [] });
    expect(check.hourly).toBeCloseTo(83.6);
  });
});

describe('the files', () => {
  it('give SWMM the start of each hour', () => {
    const lines = swmmRain(TORONTO, whole).split('\r\n');
    expect(lines).toContain('6158355 2024 07 16 10 00 45');
    expect(lines).toContain('6158355 2024 07 16 00 00 0');
    expect(lines).toContain('6158355 2024 07 17 23 00 0');
    expect(swmmRain(TORONTO, holed).split('\r\n')).toHaveLength(lines.length - 4);
  });

  it('give HEC the end of each hour, midnight as 24:00, and its own number for what is missing', () => {
    const lines = hecRain(holed).split('\r\n');
    expect(lines).toContain('16Jul2024,11:00,45');
    expect(lines).toContain('16Jul2024,24:00,0');
    expect(lines).toContain('16Jul2024,03:00,-901');
  });

  it('keep an empty cell for what is missing', () => {
    const lines = csvOf(holed).split('\r\n');
    expect(lines[0]).toBe('\ufeffHour ending (standard time),Precipitation (mm),Temperature (°C),ECCC’s flags');
    expect(lines).toContain('2024-07-16 03:00,,,');
    expect(lines).toContain('2024-07-16 11:00,45,20,');
  });

  it('give SWMM a star for a temperature that is missing', () => {
    const day = recordOf([{ LOCAL_DATE: '2024-07-16 00:00:00', MAX_TEMPERATURE: 27.7, MIN_TEMPERATURE: null }], 'day', { from: '2024-07-16', to: '2024-07-16' });
    expect(swmmClimate(TORONTO, day)).toBe('6158355 2024 07 16 27.7 * * *\r\n');
  });
});

it('knows which stations have hourly rain', () => {
  expect(hasRain(TORONTO, 'hour', 2010, 2020)).toBe(true);
  expect(hasRain({ ...TORONTO, rainSeen: 0 }, 'hour', 2010, 2020)).toBe(false);
  expect(hasRain(TORONTO, 'hour', 1990, 2020)).toBe(false);
});
