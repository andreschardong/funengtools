// The rain in a model: how much its time series hold, how fast it comes, and when.
import { key, numberOf, rowsOf } from './model';
import type { Model } from './model';

/** Hours of a day written as 6, 6.5, 6:30 or 6:30:00. */
export function hoursOf(text: string): number | null {
  const number = numberOf(text);
  if (number !== null) return number;
  const match = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(text);
  return match ? Number(match[1]) + Number(match[2]) / 60 + Number(match[3] ?? 0) / 3600 : null;
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
/** The hours since 1970 at the start of a day written as 7/16/2024 or JUL-16-2024. */
export function dayOf(text: string): number | null {
  const match = /^(\d{1,2}|[a-z]{3})[/-](\d{1,2})[/-](\d{4})$/i.exec(text);
  if (!match) return null;
  const month = /^\d/.test(match[1] as string) ? Number(match[1]) : MONTHS.indexOf(key(match[1] as string)) + 1;
  return month ? Date.UTC(Number(match[3]), month - 1, Number(match[2])) / 3_600_000 : null;
}

/** "2024-07-16 06:30", or "6:30" where the series has no dates. */
export function momentOf(hour: number, dated: boolean): string {
  const minutes = Math.round(hour * 60);
  const minute = String(minutes % 60).padStart(2, '0');
  return dated ? new Date(minutes * 60_000).toISOString().slice(0, 16).replace('T', ' ') : `${Math.floor(minutes / 60)}:${minute}`;
}

export interface Series {
  /** Hours since 1970 where the series has dates, and since the start of the run where it does not. */
  points: readonly (readonly [hour: number, value: number])[];
  dated: boolean;
  file: string | null;
}

export function seriesOf(model: Model): Map<string, Series> {
  const found = new Map<string, { points: [number, number][]; dated: boolean; file: string | null; day: number }>();
  for (const row of rowsOf(model, 'TIMESERIES')) {
    const name = key(row[0] as string);
    const series = found.get(name) ?? { points: [], dated: false, file: null, day: 0 };
    found.set(name, series);
    if (key(row[1] ?? '') === 'FILE') {
      series.file = row[2] ?? '';
      continue;
    }
    for (let i = 1; i < row.length;) {
      const day = dayOf(row[i] as string);
      if (day !== null) {
        series.day = day;
        series.dated = true;
        i += 1;
      }
      const [hour, value] = [hoursOf(row[i] ?? ''), numberOf(row[i + 1])];
      if (hour !== null && value !== null) series.points.push([series.day + hour, value]);
      i += 2;
    }
  }
  return found;
}

export interface Gauge {
  name: string;
  form: string;
  /** Hours. */
  interval: number | null;
  /** The time series it reads, or null when it reads a file. */
  series: string | null;
  file: string | null;
}

export const gaugesOf = (model: Model): Gauge[] => rowsOf(model, 'RAINGAGES').map(([name = '', form = '', interval = '', , source = '', from = '']) => ({
  name,
  form: key(form),
  interval: hoursOf(interval),
  series: key(source) === 'TIMESERIES' ? from : null,
  file: key(source) === 'FILE' ? from : null,
}));

export interface Fall {
  /** Millimetres or inches, whatever the model uses. */
  depth: number;
  /** The most in one hour's rate. */
  peak: number;
  /** Hours from the first wet interval to the end of the last. */
  hours: number;
}

/** The rain a gauge gives, or null when the file does not hold it. */
export function fallOf(gauge: Gauge, series: ReadonlyMap<string, Series>): Fall | null {
  const points = gauge.series === null ? undefined : series.get(key(gauge.series))?.points;
  const { interval } = gauge;
  if (!points?.length || !interval) return null;
  let before = 0;
  const depths = points.map(([, value]) => {
    if (gauge.form.startsWith('INTEN')) return value * interval;
    if (gauge.form.startsWith('VOL')) return value;
    // A cumulative record that drops has started again from zero.
    const depth = value >= before ? value - before : value;
    before = value;
    return depth;
  });
  const wet = points.filter((_, i) => (depths[i] as number) > 0).map(([hour]) => hour);
  return {
    depth: depths.reduce((sum, depth) => sum + depth, 0),
    peak: Math.max(...depths) / interval,
    hours: wet.length ? (wet.at(-1) as number) - (wet[0] as number) + interval : 0,
  };
}
