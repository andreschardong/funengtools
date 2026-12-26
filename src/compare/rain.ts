// The rain in a model: how much its time series hold, how fast it comes, and when.
import { MOST_WORDS, key, leavesOut, misreadNumber, numberOf, numberRead, optionOf, plainPart, rowsOf } from './model';
import type { Model, Row } from './model';

/** Hours of a day written as 6, 6.5, 6:30 or 6:30:00. A part of a second counts for nothing, as in SWMM. */
export function hoursOf(text: string): number | null {
  const number = numberOf(text);
  if (number !== null) return number;
  const match = /^(\d+):(\d{1,2})(?::(\d{1,2})(?:\.\d*)?)?$/.exec(text);
  return match ? Number(match[1]) + Number(match[2]) / 60 + Number(match[3] ?? 0) / 3600 : null;
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
/** The hours since 1970 at the start of a day written as 7/16/2024 or JUL-16-2024. */
export function dayOf(text: string): number | null {
  const match = /^(\d{1,2}|[a-z]{3})[/-](\d{1,2})[/-](\d{4})$/i.exec(text);
  if (!match) return null;
  return startOfDay(Number(match[3]), monthOf(match[1] as string), Number(match[2]));
}
const monthOf = (word: string): number => (/\d/.test(word) ? Number(word) : MONTHS.indexOf(key(word)) + 1);
/** Nothing for a day that is not there, such as 30/06/2026 with its month second, which is no date to SWMM either. */
function startOfDay(year: number, month: number, day: number): number | null {
  if (year < 1 || year > 9999) return null;
  const at = new Date(0);
  at.setUTCFullYear(year, month - 1, day);
  return at.getUTCMonth() === month - 1 && at.getUTCDate() === day ? at.getTime() / 3_600_000 : null;
}

/**
 * A date of the file as SWMM takes it (datetime_strToDate in datetime.c), which asks for less than a person does: any
 * sign can stand between the numbers once there is a stroke among them, and 7/16/24 is a day of the year 24.
 */
export function dayRead(text: string): number | null {
  if (!/[-/]/.test(text)) return null;
  const match = /^[\t-\r ]*([-+]?\d+(?!\d)|[a-z]{3})[\0-\x7f][\t-\r ]*([-+]?\d+)(?!\d)[\0-\x7f][\t-\r ]*([-+]?\d+)/i.exec(text);
  return match ? startOfDay(Number(match[3]), monthOf(match[1] as string), Number(match[2])) : null;
}
/** The hours, minutes and seconds that a word begins with. */
const CLOCK = /^[\t-\r ]*([-+]?\d+)(?::[\t-\r ]*([-+]?\d+)(?::[\t-\r ]*([-+]?\d+))?)?/;
/**
 * A time of the file in hours as SWMM takes it (datetime_strToTime in datetime.c), or nothing where it stops. What stands
 * after the numbers counts for nothing, so that 30/06/2026, which is no date to SWMM, is a time of 30 hours.
 */
export function hoursRead(text: string): number | null {
  const number = numberOf(text);
  if (number !== null) return number;
  const match = CLOCK.exec(text);
  if (!match) return null;
  const [hours, minutes, seconds] = [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)];
  return hours < 0 || minutes < 0 || seconds < 0 ? null : hours + minutes / 60 + seconds / 3600;
}

/** What SWMM takes for a day that the options do not give (project.c). */
const UNSAID = Date.UTC(2004, 0, 1) / 3_600_000;
/** The midnight before the start of a run or before its end, in hours since 1970. */
export const midnightOf = (model: Model, option: 'START_DATE' | 'END_DATE'): number => dayRead(optionOf(model, option)) ?? UNSAID;
/** The start of a run in hours since 1970, which a time of a series counts from where no date stands before it. */
export const startOf = (model: Model): number => midnightOf(model, 'START_DATE') + (hoursRead(optionOf(model, 'START_TIME')) ?? 0);

/** "2024-07-16 06:30", or "6:30" where the series has no dates. With the seconds where there are any. */
export function momentOf(hour: number, dated: boolean): string {
  const seconds = Math.round(hour * 3600);
  const day = new Date(seconds * 1000);
  // A time that is far too large for a calendar is given in hours.
  if (dated && !Number.isNaN(day.getTime())) return day.toISOString().replace(/(?::00)?\.\d+Z$/, '').replace('T', ' ');
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${Math.floor(seconds / 3600)}:${two(Math.floor(seconds / 60) % 60)}${seconds % 60 === 0 ? '' : `:${two(seconds % 60)}`}`;
}

/** A time that SWMM takes for something else than was meant: what to say of it, and which way that moves the reading, as far as the word tells. */
export interface Misread { readonly says: string; readonly moves: 'earlier' | 'later' | null }
/** One reading of a time series: the start of its day in hours since 1970, or nothing where no date stands before it, the hours after that, and the value. */
export interface Reading { readonly day: number | null; readonly hour: number; readonly value: number; readonly misread?: Misread }
/** The lines of one time series as SWMM reads them. */
export interface SeriesRead {
  readonly readings: readonly Reading[];
  /** The file that its readings stand in, or nothing. SWMM passes over readings that the model has as well. */
  readonly file: string | null;
  /** The lines that SWMM stops at, and what it stops at in the first of them. */
  readonly unread: readonly Row[];
  readonly problem: string | null;
  /** What to say of the first word that SWMM takes for something else than was meant: a date, a time or a value. */
  readonly misread: string | null;
  /** The word that a line ends with where a value should follow it, and the date before it. It is a time to SWMM, and counts for nothing. */
  readonly loose: { readonly date: string | null; readonly time: string } | null;
}
/** The first day whose year has four digits. Nobody has readings of an earlier one. */
export const FOUR_DIGITS = startOfDay(1000, 1, 1) as number;
/** Why a word that looks like a date is none to SWMM, by the date that stands right before it, where one does. */
function whyNoDate(word: string, before: string | null): string {
  const [month = '', day = '', year = ''] = word.split(/[-/]/);
  if (before !== null) return `what comes after the date ${before} is a time`;
  if (Number(month) > 12 || !/^\d+$/.test(day)) return 'the month comes first, as in 07/01/2026';
  if (year === '') return 'a date has a month, a day and a year, as in 07/01/2026';
  // SWMM has the years from 1 to 9999.
  return Number.parseInt(year, 10) >= 1 && Number.parseInt(year, 10) <= 9999 ? 'there is no such day' : 'a year has four digits, as in 07/01/2026';
}
/** What to say of a date with fewer than four digits in its year, which is a day of that year to SWMM. */
export const yearSays = (word: string, day: number): string => `SWMM takes ${word} for a day of the year ${new Date(day * 3_600_000).getUTCFullYear()}. Write all four digits of a year.`;
const looksLikeDate = (word: string): boolean => /^\d+[-/]\w/.test(word);
/** What SWMM takes the word of a time for, where that is not what stands there: a date that is none to it, 1:00PM or 2,5. What it leaves out of 6h, 5:00AM or 12:30PM changes nothing. */
export function misreadTime(word: string, hour: number, before: string | null): Misread | null {
  if (looksLikeDate(word)) return { says: `SWMM takes ${word} for a time of ${hour.toLocaleString('en-CA')} ${hour === 1 ? 'hour' : 'hours'}. It is no date there: ${whyNoDate(word, before)}.`, moves: null };
  if (word === '' || hoursOf(word) !== null) return null;
  const own = plainPart(word);
  const rest = numberRead(word) === null ? word.replace(CLOCK, '') : word.slice(own.length);
  if (own !== '' && /^\s*(h(rs?|ours?)?\.?|[^\0-\x7f]*)$/i.test(rest)) return null;
  if ((hour < 12 ? /^\s*a\.?m\.?$/i : /^\s*p\.?m\.?$/i).test(rest)) return null;
  const isMore = own === '' ? /^\s/.test(rest) : /^\s*p|\d/i.test(rest);
  return { says: leavesOut(word, momentOf(hour, false), rest), moves: isMore ? 'earlier' : /^\s*a/i.test(rest) ? 'later' : null };
}

/** Reads the lines of one time series word for word as SWMM does (table_readTimeseries in table.c): a date goes for all the times after it, until the next one. */
export function readSeries(rows: readonly Row[]): SeriesRead {
  const readings: Reading[] = [];
  const unread: Row[] = [];
  let file: string | null = null;
  let problem: string | null = null;
  let misread: SeriesRead['misread'] = null;
  let loose: SeriesRead['loose'] = null;
  let day: number | null = null;
  for (const line of rows) {
    const row = line.length > MOST_WORDS ? line.slice(0, MOST_WORDS) : line;
    const stop = (words: string): void => {
      unread.push(line);
      problem ??= words;
    };
    if (row.length < 3) {
      stop(`One of its lines has ${row.length === 1 ? '1 word' : '2 words'}, and SWMM needs 3.`);
      continue;
    }
    if (key(row[1] as string) === 'FILE') {
      file = row[2] as string;
      continue;
    }
    for (let i = 1; i < row.length; i += 2) {
      const date = dayRead(row[i] as string);
      if (date !== null) {
        day = date;
        if (date < FOUR_DIGITS) misread ??= yearSays(row[i] as string, date);
        i += 1;
      }
      // A date that a line ends with goes for the next line, and a time that it ends with for nothing.
      const [time, amount] = [row[i], row[i + 1]];
      const before = date === null ? null : row[i - 1] as string;
      if (time === undefined) break;
      const hour = numberRead(time) ?? hoursRead(time);
      if (hour === null) {
        stop(`One of its lines has ${time} where a time goes.`);
        break;
      }
      if (amount === undefined) {
        // Of a line that is cut short after so many words the last one tells nothing.
        if (row === line) loose ??= { date: before, time };
        break;
      }
      const value = numberRead(amount);
      if (value === null) {
        stop(looksLikeDate(time) ? `${time} is not a date to SWMM: ${whyNoDate(time, before)}.` : `One of its lines has ${amount} where a number goes.`);
        break;
      }
      const other = misreadTime(time, hour, before);
      misread ??= other?.says ?? misreadNumber(amount);
      readings.push(other === null ? { day, hour, value } : { day, hour, value, misread: other });
    }
  }
  return { readings, file, unread, problem, misread, loose };
}

export interface Series {
  /** Hours since 1970 where the series has dates, and since the start of the run where it does not. */
  points: readonly (readonly [hour: number, value: number])[];
  dated: boolean;
  readings: readonly Reading[];
  file: string | null;
  /** The lines that SWMM stops at. */
  unread: readonly Row[];
}

export function seriesOf(model: Model): Map<string, Series> {
  const lines = new Map<string, Row[]>();
  for (const row of rowsOf(model, 'TIMESERIES')) {
    const own = lines.get(key(row[0] as string));
    if (own) own.push(row);
    else lines.set(key(row[0] as string), [row]);
  }
  const start = startOf(model);
  return new Map([...lines].map(([name, rows]) => {
    const { readings, file, unread } = readSeries(rows);
    const dated = readings.some(({ day }) => day !== null);
    return [name, { points: readings.map(({ day, hour, value }) => [(day ?? (dated ? start : 0)) + hour, value] as const), dated, readings, file, unread }];
  }));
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
    peak: depths.reduce((most, depth) => Math.max(most, depth)) / interval,
    hours: wet.length ? (wet.at(-1) as number) - (wet[0] as number) + interval : 0,
  };
}
