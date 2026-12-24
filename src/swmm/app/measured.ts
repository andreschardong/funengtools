// Measured values beside the computed ones: a calibration file as EPA SWMM reads them, or a plain table of times and
// values, and the numbers that say how well a run of the model fits them.
import { key, numberOf, optionOf } from '../../compare/model';
import type { Model } from '../../compare/model';
import { dayOf, hoursOf } from '../../compare/rain';
import type { Themed } from './theme';

export class MeasuredError extends Error {}

/** What a file of measurements can be of. SWMM's calibration files have one of these each. */
export interface MeasuredOf {
  id: string;
  of: Themed;
  /** In the menu: "Flow in a link". */
  name: string;
  /** In the chart and its table: "Flow". */
  short: string;
  /** The variable of the results that it is compared with. */
  variable: string;
  unit: 'flow' | 'length' | 'speed';
  /** Whether adding it up over time gives a volume. */
  volume: boolean;
  /** The sign only says which way the water goes, and the page draws such a number without it. */
  unsigned: boolean;
}
export const MEASURED: readonly MeasuredOf[] = [
  { id: 'link-flow', of: 'link', name: 'Flow in a link', short: 'Flow', variable: 'flow', unit: 'flow', volume: true, unsigned: true },
  { id: 'link-depth', of: 'link', name: 'Depth in a link', short: 'Depth', variable: 'depth', unit: 'length', volume: false, unsigned: false },
  { id: 'link-velocity', of: 'link', name: 'Velocity in a link', short: 'Velocity', variable: 'velocity', unit: 'speed', volume: false, unsigned: true },
  { id: 'node-depth', of: 'node', name: 'Depth at a node', short: 'Depth', variable: 'depth', unit: 'length', volume: false, unsigned: false },
  { id: 'node-inflow', of: 'node', name: 'Lateral inflow at a node', short: 'Lateral inflow', variable: 'lateralInflow', unit: 'flow', volume: true, unsigned: false },
  { id: 'node-flooding', of: 'node', name: 'Flooding at a node', short: 'Flooding', variable: 'flooding', unit: 'flow', volume: true, unsigned: false },
  { id: 'area-runoff', of: 'area', name: 'Runoff of a subcatchment', short: 'Runoff', variable: 'runoff', unit: 'flow', volume: true, unsigned: false },
];
export const measuredOf = (id: string): MeasuredOf | undefined => MEASURED.find((one) => one.id === id);

export interface MeasuredSeries {
  /** The part, as the file writes it. Empty for a table that names no part. */
  name: string;
  /** Milliseconds of a UTC clock that reads the model's own time, rising. */
  times: Float64Array;
  values: Float64Array;
}
export interface MeasuredRead {
  series: MeasuredSeries[];
  /** Whether any time was counted from the start of the run, and is not a date. */
  elapsed: boolean;
}

/** As many values as one file may hold. */
export const MOST = 200_000;
const HOUR = 3_600_000;

/** When the run starts on the model's clock: where the times without a date count from. SWMM starts on 1 January 2004 when a model says nothing. */
export function startOf(model: Model): number {
  const day = dayOf(optionOf(model, 'START_DATE')) ?? Date.UTC(2004, 0, 1) / HOUR;
  return Math.round((day + (hoursOf(optionOf(model, 'START_TIME')) ?? 0)) * HOUR);
}

const isoDay = (text: string): number | null => {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / HOUR : null;
};
/** "2024-07-16T06:30:00Z" as a day and a time. The zone is left out: the clock is the model's. */
const STAMP = /^(\d{4}-\d{1,2}-\d{1,2})T(\d{1,2}:\d{2}(?::\d{2})?)(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/i;
const clock = (text: string): number | null => {
  const hours = hoursOf(text.replace(/(:\d{2})\.\d+$/, '$1'));
  return hours !== null && hours >= 0 ? hours : null;
};

/** One line as a time and a value, or null when it is neither. */
function rowOf(words: readonly string[], start: number): { time: number; value: number; elapsed: boolean } | null {
  if (words.length < 2) return null;
  const [first, second, third] = words as [string, string, string | undefined];
  const day = dayOf(first) ?? isoDay(first);
  if (third !== undefined) {
    // A date and a time on it, or whole days since the start of the run and a time after them.
    const [time, value] = [clock(second), numberOf(third)];
    if (time === null || value === null) return null;
    if (day !== null) return { time: Math.round((day + time) * HOUR), value, elapsed: false };
    const days = numberOf(first);
    return days === null || days < 0 ? null : { time: start + Math.round((days * 24 + time) * HOUR), value, elapsed: true };
  }
  const value = numberOf(second);
  if (value === null) return null;
  // A day without a time is its midnight; a time without a day counts from the start of the run.
  if (day !== null) return { time: Math.round(day * HOUR), value, elapsed: false };
  const time = clock(first);
  return time === null ? null : { time: start + Math.round(time * HOUR), value, elapsed: true };
}

/**
 * Reads measurements. The calibration files of EPA SWMM have a part's name on a line of its own, and under it a line
 * for each measurement: the date (month/day/year) or the whole days since the start of the run, the time, and the
 * value. A semicolon starts a comment. A table that names no part is read too, as one series without a name; so are
 * commas between the columns, dates as 2024-07-16, and a line of headings at the top.
 */
export function readMeasured(text: string, start: number): MeasuredRead {
  const series: { name: string; rows: { time: number; value: number }[] }[] = [];
  let [elapsed, count, headings] = [false, 0, 0];
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  lines.forEach((raw, at) => {
    const line = (raw.split(';')[0] as string).replace(/"/g, '').trim();
    if (!line) return;
    const words = line.split(/[\s,]+/).filter(Boolean).flatMap((word) => {
      const stamp = STAMP.exec(word);
      return stamp ? [stamp[1] as string, stamp[2] as string] : [word];
    });
    if (words.length === 1) {
      series.push({ name: words[0] as string, rows: [] });
      return;
    }
    const row = rowOf(words, start);
    if (!row) {
      // Headings over the columns, before the first measurement.
      if (count === 0 && headings < 3 && !(series.at(-1)?.rows.length)) {
        headings += 1;
        return;
      }
      throw new MeasuredError(`Line ${at + 1} is not a time and a value: “${line.length > 60 ? `${line.slice(0, 60)}…` : line}”.`);
    }
    if (!Number.isFinite(row.time) || !Number.isFinite(row.value)) throw new MeasuredError(`Line ${at + 1} has a number that is too large to be one.`);
    if (series.length === 0) series.push({ name: '', rows: [] });
    (series.at(-1) as { rows: { time: number; value: number }[] }).rows.push(row);
    elapsed ||= row.elapsed;
    count += 1;
    if (count > MOST) throw new MeasuredError(`More than ${MOST.toLocaleString('en-CA')} values: that is more than the page takes from one file.`);
  });
  if (count === 0) throw new MeasuredError('No measurements in it that the page can read. It wants a date, a time and a value on each line, with a part’s name on a line of its own over them.');
  // The same part twice in a file is one series.
  const merged = new Map<string, { name: string; rows: { time: number; value: number }[] }>();
  for (const one of series) {
    if (one.rows.length === 0) continue;
    const kept = merged.get(key(one.name));
    if (kept) kept.rows.push(...one.rows);
    else merged.set(key(one.name), one);
  }
  return {
    elapsed,
    series: [...merged.values()].map(({ name, rows }) => {
      // In the order of time, whatever the order of the file.
      const sorted = rows.map((row, i) => ({ ...row, i })).sort((a, b) => a.time - b.time || a.i - b.i);
      return { name, times: Float64Array.from(sorted, ({ time }) => time), values: Float64Array.from(sorted, ({ value }) => value) };
    }),
  };
}

/** A run through time, as the results have it: equal steps, and a value at the end of each. */
export interface Computed {
  periods: number;
  time: (period: number) => number;
  values: ArrayLike<number>;
}

/** The computed value at a time between two report times, on the straight line between them. NaN outside the run. */
export function computedAt({ periods, time, values }: Computed, at: number): number {
  if (periods < 1) return NaN;
  const [first, last] = [time(0), time(periods - 1)];
  if (at < first || at > last) return NaN;
  if (periods === 1 || last === first) return values[0] as number;
  const place = ((at - first) / (last - first)) * (periods - 1);
  const before = Math.min(Math.floor(place), periods - 2);
  const share = place - before;
  const [low, high] = [values[before] as number, values[before + 1] as number];
  return share === 0 ? low : low + (high - low) * share;
}

export interface Fit {
  /** The measured values that lie in the run and were compared, and those that do not. */
  count: number;
  outside: number;
  /** The span that was compared. */
  from: number;
  to: number;
  measured: { peak: number; at: number; sum: number | null };
  computed: { peak: number; at: number; sum: number | null };
  /** Nash–Sutcliffe: 1 is a perfect fit, 0 is no better than the mean of the measurements. Null when they are all the same. */
  nse: number | null;
  /** The root of the mean of the squared differences, in the units of the values. */
  rmse: number;
}

/**
 * How a run fits a series of measurements. The run is read at the times of the measurements. Its peak is the highest
 * that it has between the first and the last of them, at a report time too, so that a peak between two measurements
 * is not lost. `sum` is the area under each line over the compared times, in units of the values times milliseconds:
 * a volume for a flow. Null when no measurement lies in the run.
 */
export function fitOf(times: ArrayLike<number>, values: ArrayLike<number>, computed: Computed, unsigned = false): Fit | null {
  const pairs: { at: number; measured: number; computed: number }[] = [];
  for (let i = 0; i < times.length; i += 1) {
    const at = times[i] as number;
    const model = computedAt(computed, at);
    if (!Number.isNaN(model)) pairs.push({ at, measured: unsigned ? Math.abs(values[i] as number) : values[i] as number, computed: model });
  }
  if (pairs.length === 0) return null;
  const [from, to] = [(pairs[0] as { at: number }).at, (pairs.at(-1) as { at: number }).at];
  const highest = (own: (pair: { measured: number; computed: number }) => number): { peak: number; at: number } => pairs.reduce((best, pair) => (own(pair) > best.peak ? { peak: own(pair), at: pair.at } : best), { peak: -Infinity, at: from });
  const measured = highest((pair) => pair.measured);
  let model = highest((pair) => pair.computed);
  for (let period = 0; period < computed.periods; period += 1) {
    const [at, value] = [computed.time(period), computed.values[period] as number];
    if (at >= from && at <= to && value > model.peak) model = { peak: value, at };
  }
  const area = (own: (pair: { measured: number; computed: number }) => number): number | null => (pairs.length < 2 ? null
    : pairs.slice(1).reduce((sum, pair, i) => sum + ((own(pair) + own(pairs[i] as { measured: number; computed: number })) / 2) * (pair.at - (pairs[i] as { at: number }).at), 0));
  const mean = pairs.reduce((sum, pair) => sum + pair.measured, 0) / pairs.length;
  const [apart, spread] = [pairs.reduce((sum, pair) => sum + (pair.measured - pair.computed) ** 2, 0), pairs.reduce((sum, pair) => sum + (pair.measured - mean) ** 2, 0)];
  return {
    count: pairs.length,
    outside: times.length - pairs.length,
    from,
    to,
    measured: { ...measured, sum: area((pair) => pair.measured) },
    computed: { ...model, sum: area((pair) => pair.computed) },
    nse: spread > 0 ? 1 - apart / spread : null,
    rmse: Math.sqrt(apart / pairs.length),
  };
}

/** The measurement nearest to a time, when one lies within `reach` of it. */
export function nearest(times: ArrayLike<number>, at: number, reach: number): number {
  let [low, high] = [0, times.length - 1];
  if (high < 0) return -1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if ((times[middle] as number) <= at) low = middle;
    else high = middle;
  }
  const best = Math.abs((times[low] as number) - at) <= Math.abs((times[high] as number) - at) ? low : high;
  return Math.abs((times[best] as number) - at) <= reach ? best : -1;
}
