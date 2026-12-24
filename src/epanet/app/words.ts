// How the page says counts, times and values.
import { digits, numeral } from '../../shared/numbers';
import { matches, numberOf, rowsOf } from '../model/model';
import type { Model } from '../model/model';

export const count = (number: number, one: string, many = `${one}s`): string => `${numeral(number, 0)} ${number === 1 ? one : many}`;

/** A flow or a velocity smaller than this is what the solver leaves over, and not water that moves. */
export const STILL = 1e-4;

/** Three digits, and four decimals at most: the solver leaves 0.00000111 m/s in a pipe that stands still. */
export const short = (value: number): string => (Math.abs(value) < 0.1 ? numeral(Math.round(value * 1e4) / 1e4 || 0, 4) : digits(value, 3)).replace('-', '−');

/** "16.8 m" */
export const amount = (value: number, unit: string): string => `${short(value)}${unit && ` ${unit}`}`;

/** Hours and minutes from the start of the run, as EPANET's report has them: "7:00", "31:15". Seconds only when there are some. */
export function timeText(seconds: number): string {
  const whole = Math.round(seconds);
  const two = (value: number): string => String(value).padStart(2, '0');
  const [hours, minutes, rest] = [Math.floor(whole / 3600), Math.floor((whole % 3600) / 60), whole % 60];
  return `${hours}:${two(minutes)}${rest ? `:${two(rest)}` : ''}`;
}

/** The seconds that a time of [TIMES] stands for, such as "6", "6:30", "90 MIN" or "6 AM". Null for what is none. */
export function secondsOf(value: string | undefined, unit = ''): number | null {
  const parts = (value ?? '').split(':').map(numberOf);
  if (value === undefined || parts.length > 3 || parts.some((part) => part === null)) return null;
  const [hours, minutes = 0, seconds = 0] = parts as number[];
  const total = (hours as number) * 3600 + minutes * 60 + seconds;
  if (unit === '') return total;
  if (parts.length === 1) {
    const size = ([['SEC', 1], ['MIN', 60], ['HOU', 3600], ['DAY', 86400]] as const).find(([word]) => matches(unit, word));
    if (size) return (hours as number) * size[1];
  }
  const noon = 12 * 3600;
  if (matches(unit, 'AM')) return total >= noon ? total - noon : total;
  if (matches(unit, 'PM')) return total >= noon ? total : total + noon;
  return null;
}

/** The time of day at which the run starts, in seconds after midnight: "Start ClockTime" of [TIMES]. */
export function startClock(model: Model): number {
  const row = rowsOf(model, 'TIMES').findLast(([first]) => matches(first, 'STAR'));
  if (!row) return 0;
  const [value, unit] = numberOf(row.at(-1)?.split(':')[0]) === null ? [row.at(-2), row.at(-1)] : [row.at(-1), ''];
  return (secondsOf(value, unit) ?? 0) % 86400;
}

/** A time of the run, and the time of day too when the run does not start at midnight. */
export const momentText = (seconds: number, start: number): string => (start === 0 ? timeText(seconds) : `${timeText(seconds)} (${timeText((seconds + start) % 86400)} on the clock)`);
