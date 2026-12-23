// A station's rows on an unbroken line of hours or days, so that what is missing has a place too.
import type { Period, Raw } from './eccc';
import { dayAfter } from './eccc';
import type { Step } from './stations';

export interface Column {
  field: string;
  title: string;
  /** The field that says how sure ECCC is, where there is one. */
  flag?: string;
}
export const COLUMNS: Record<Step, readonly Column[]> = {
  hour: [
    { field: 'PRECIP_AMOUNT', title: 'Precipitation (mm)', flag: 'PRECIP_AMOUNT_FLAG' },
    { field: 'TEMP', title: 'Temperature (°C)', flag: 'TEMP_FLAG' },
    { field: 'DEW_POINT_TEMP', title: 'Dew point (°C)' },
    { field: 'RELATIVE_HUMIDITY', title: 'Relative humidity (%)' },
    { field: 'WIND_SPEED', title: 'Wind speed (km/h)' },
    { field: 'WIND_DIRECTION', title: 'Wind direction (tens of degrees)' },
    { field: 'STATION_PRESSURE', title: 'Pressure (kPa)' },
  ],
  day: [
    { field: 'TOTAL_PRECIPITATION', title: 'Precipitation (mm)', flag: 'TOTAL_PRECIPITATION_FLAG' },
    { field: 'TOTAL_RAIN', title: 'Rain (mm)', flag: 'TOTAL_RAIN_FLAG' },
    { field: 'TOTAL_SNOW', title: 'Snow (cm)', flag: 'TOTAL_SNOW_FLAG' },
    { field: 'SNOW_ON_GROUND', title: 'Snow on the ground (cm)' },
    { field: 'MAX_TEMPERATURE', title: 'Maximum temperature (°C)', flag: 'MAX_TEMPERATURE_FLAG' },
    { field: 'MIN_TEMPERATURE', title: 'Minimum temperature (°C)', flag: 'MIN_TEMPERATURE_FLAG' },
    { field: 'MEAN_TEMPERATURE', title: 'Mean temperature (°C)' },
  ],
};

/** All times are hours since 1970 on the station's own clock, which is standard time all year. */
export interface WeatherRecord {
  step: Step;
  period: Period;
  /** The stamp of the first slot: the end of the first hour, or the first day. */
  start: number;
  /** Hours between two slots: 1 or 24. */
  every: number;
  /** One for each slot. Null where ECCC has no row at all. */
  rows: readonly (Raw | null)[];
  /** How far UTC is ahead of the station's clock, in hours. */
  utcAhead: number;
}

export const hoursOf = (text: string): number => Date.parse(`${text.slice(0, 10)}T${text.slice(11, 16) || '00:00'}Z`) / 3_600_000;

export function recordOf(raw: readonly Raw[], step: Step, period: Period): WeatherRecord {
  const every = step === 'hour' ? 1 : 24;
  const start = hoursOf(period.from) + (step === 'hour' ? 1 : 0);
  const count = (hoursOf(dayAfter(period.to)) - hoursOf(period.from)) / every;
  const rows: (Raw | null)[] = Array.from({ length: count }, () => null);
  for (const row of raw) {
    const slot = (hoursOf(row['LOCAL_DATE'] as string) - start) / every;
    // One row an hour. Anything that ECCC adds in between would count an hour twice.
    if (Number.isInteger(slot) && slot >= 0 && slot < count) rows[slot] = row;
  }
  const timed = raw.find((row) => typeof row['UTC_DATE'] === 'string');
  return {
    step, period, start, every, rows, utcAhead: timed ? hoursOf(timed['UTC_DATE'] as string) - hoursOf(timed['LOCAL_DATE'] as string) : 0,
  };
}

export const valueAt = (row: Raw | null | undefined, field: string): number | null => (typeof row?.[field] === 'number' ? row[field] : null);
/** The field with the rain, melted snow included. */
export const rainField = (step: Step): string => (COLUMNS[step][0] as Column).field;

export interface Gap {
  /** The first and the last missing stamp. */
  first: number;
  last: number;
  count: number;
}

export function gapsOf({ rows, start, every }: WeatherRecord, field: string): Gap[] {
  const gaps: Gap[] = [];
  let open: Gap | null = null;
  rows.forEach((row, i) => {
    const stamp = start + i * every;
    if (valueAt(row, field) !== null) open = null;
    else if (open) {
      open.last = stamp;
      open.count += 1;
    } else {
      open = { first: stamp, last: stamp, count: 1 };
      gaps.push(open);
    }
  });
  return gaps;
}

export interface Summary {
  slots: number;
  known: number;
  total: number;
  /** The wettest hour or day. */
  most: { stamp: number; amount: number } | null;
  /** The wettest 24 hours in a row without a gap, for hourly rows. */
  mostInDay: { stamp: number; amount: number } | null;
  gaps: Gap[];
}

export function summaryOf(record: WeatherRecord): Summary {
  const { rows, start, every, step } = record;
  const field = rainField(step);
  let [known, total] = [0, 0];
  let most: Summary['most'] = null;
  let mostInDay: Summary['mostInDay'] = null;
  let [run, inDay] = [0, 0];
  rows.forEach((row, i) => {
    const amount = valueAt(row, field);
    const stamp = start + i * every;
    if (amount === null) {
      [run, inDay] = [0, 0];
      return;
    }
    known += 1;
    total += amount;
    if (amount > (most?.amount ?? 0)) most = { stamp, amount };
    run += 1;
    inDay += amount - (run > 24 ? valueAt(rows[i - 24], field) ?? 0 : 0);
    if (step === 'hour' && run >= 24 && inDay > (mostInDay?.amount ?? 0) + 1e-9) mostInDay = { stamp, amount: inDay };
  });
  return {
    slots: rows.length, known, total, most, mostInDay, gaps: gapsOf(record, field),
  };
}

export interface Month {
  year: number;
  month: number;
  total: number;
  slots: number;
  missing: number;
}

/** An hour belongs to the month in which it began. */
export function monthsOf({ rows, start, every, step }: WeatherRecord): Month[] {
  const months = new Map<string, Month>();
  const field = rainField(step);
  rows.forEach((row, i) => {
    const began = new Date((start + i * every - (step === 'hour' ? 1 : 0)) * 3_600_000);
    const [year, month] = [began.getUTCFullYear(), began.getUTCMonth()];
    const id = `${year}-${month}`;
    const found = months.get(id) ?? { year, month, total: 0, slots: 0, missing: 0 };
    months.set(id, found);
    const amount = valueAt(row, field);
    found.slots += 1;
    if (amount === null) found.missing += 1;
    else found.total += amount;
  });
  return [...months.values()];
}

/** What ECCC's letters mean, from its technical documentation. */
export const FLAGS: Readonly<Record<string, string>> = {
  A: 'Accumulated amount of several days', B: 'More than one occurrence, and estimated', C: 'Precipitation occurred, amount uncertain; the value is 0', E: 'Estimated', F: 'Accumulated and estimated',
  L: 'Precipitation may or may not have occurred; the value is 0', M: 'Missing', N: 'Temperature missing, but known to be above freezing', S: 'More than one occurrence', T: 'Trace; the value is 0', Y: 'Temperature missing, but known to be below freezing',
};

/** How many slots have each of the letters that make a rain amount doubtful. */
export function doubtsOf({ rows, step }: WeatherRecord): Map<string, number> {
  const { flag } = COLUMNS[step][0] as Column;
  const counts = new Map<string, number>();
  for (const row of rows) {
    const letter = row?.[flag as string];
    if (typeof letter === 'string' && letter !== 'M' && letter !== 'T') counts.set(letter, (counts.get(letter) ?? 0) + 1);
  }
  return counts;
}

export interface Check {
  /** Days for which both records are complete. */
  days: number;
  hourly: number;
  daily: number;
  /** The days that differ by more than 5 mm, the worst first. */
  apart: { day: number; hourly: number; daily: number }[];
}
/** ECCC's day runs from 06:00 to 06:00 UTC, so its first hour is the one stamped 07:00 UTC. */
const FIRST_UTC_HOUR = 7;
const APART_MM = 5;

/** The hours against ECCC's own daily totals, which are often measured with another gauge or corrected later. */
export function compareWithDaily(hours: WeatherRecord, days: WeatherRecord): Check {
  const check: Check = { days: 0, hourly: 0, daily: 0, apart: [] };
  days.rows.forEach((row, i) => {
    const daily = valueAt(row, rainField('day'));
    if (daily === null) return;
    const day = days.start + i * 24;
    const first = day + FIRST_UTC_HOUR - hours.utcAhead - hours.start;
    let hourly = 0;
    for (let hour = first; hour < first + 24; hour += 1) {
      const amount = valueAt(hours.rows[hour], rainField('hour'));
      if (amount === null) return;
      hourly += amount;
    }
    check.days += 1;
    check.hourly += hourly;
    check.daily += daily;
    if (Math.abs(hourly - daily) > APART_MM) check.apart.push({ day, hourly, daily });
  });
  check.apart.sort((a, b) => Math.abs(b.hourly - b.daily) - Math.abs(a.hourly - a.daily));
  return check;
}
