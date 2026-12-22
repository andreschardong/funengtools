// How every tool writes places, units and durations.
import { numeral, threeDigits } from './numbers';

export const PROVINCES: Readonly<Record<string, string>> = {
  AB: 'Alberta',
  BC: 'British Columbia',
  MB: 'Manitoba',
  NB: 'New Brunswick',
  NL: 'Newfoundland and Labrador',
  NS: 'Nova Scotia',
  NT: 'Northwest Territories',
  NU: 'Nunavut',
  ON: 'Ontario',
  PE: 'Prince Edward Island',
  QC: 'Quebec',
  SK: 'Saskatchewan',
  YT: 'Yukon',
};

/** A space that does not break across lines, between a number and its unit. */
export const NB = '\u00a0';

/** "61.3 mm" */
export const millimetres = (value: number, digits = 1): string => `${numeral(value, digits)}${NB}mm`;

/** The reader's own depth, with every digit the page calculates with: "60.25 mm" */
export const typedDepth = (mm: number): string => millimetres(mm, 2);

/** A distance as people say it: "3 km", "120 km" */
export const kilometres = (km: number): string => `${km < 1 ? 'less than 1' : numeral(km, 0)}${NB}km`;

const inHours = (minutes: number): string => String(Math.round((minutes / 60) * 100) / 100);

/** "15 minutes", "1 hour", "1.5 hours" */
export function durationName(minutes: number): string {
  if (minutes < 60) return `${minutes}${NB}minutes`;
  return minutes === 60 ? `1${NB}hour` : `${inHours(minutes)}${NB}hours`;
}

/** "15-minute", "1-hour", "1.5-hour" */
export const durationAdjective = (minutes: number): string => (minutes < 60 ? `${minutes}-minute` : `${inHours(minutes)}-hour`);

/** From here up a flow in L/s reads better in cubic metres. It is where "1,000 L/s" would first be written. */
export const CUBIC = 999.5;

/** A flow given in L/s: "352 L/s", "1.24 m³/s" */
export const flowName = (flow: number): string => (flow < CUBIC ? `${threeDigits(flow)}${NB}L/s` : `${threeDigits(flow / 1000)}${NB}m³/s`);

/** "1050 mm". Pipe sizes are names more than numbers, so they get no comma. */
export const sizeName = (size: number): string => `${size}${NB}mm`;

/** "0.62 m/s", "2.1 m/s" */
export const speedName = (speed: number): string => `${numeral(speed, speed < 0.995 ? 2 : 1)}${NB}m/s`;

/** "1%", "0.175%" */
export const slopeName = (slope: number): string => `${threeDigits(slope)}%`;

/** A share from 0 to 1 as a percentage, with a decimal only below 10 %. */
export function percent(share: number): string {
  const value = share * 100;
  if (value > 99) return 'over 99%';
  return `${numeral(value, value < 9.95 ? 1 : 0)}%`;
}

/** A depth: "34 cm", "1.25 m" */
export const depthName = (metres: number): string => (metres < 0.995 ? `${numeral(metres * 100, 0)}${NB}cm` : `${numeral(metres, 2)}${NB}m`);

/** The side of something on the ground: "7.2 m", "58 m" */
export const sideName = (metres: number): string => `${numeral(metres, metres < 9.95 ? 1 : 0)}${NB}m`;

/** How long it rains: "53 minutes", "1 hour", "79 minutes", "2 hours", "12.5 hours" */
export function rainName(minutes: number): string {
  if (minutes === 60) return `1${NB}hour`;
  return minutes < 120 ? `${minutes}${NB}minutes` : `${numeral(minutes / 60)}${NB}hours`;
}

/** The most rain of one length in so many years: "The hardest 53 minutes in 100 years on average" */
export const hardestName = (minutes: number, years: number): string => `The hardest ${minutes === 60 ? 'hour' : rainName(minutes)} in ${years}${NB}years on average`;

/** How long the water stays: "1 minute", "52 minutes", "3.5 hours", "2.6 days" */
export function waitName(minutes: number): string {
  if (minutes < 89.5) {
    const whole = Math.max(1, Math.round(minutes));
    if (whole === 60) return `1${NB}hour`;
    return `${whole}${NB}minute${whole === 1 ? '' : 's'}`;
  }
  const hours = minutes / 60;
  if (hours < 47.5) return `${numeral(hours, hours < 9.95 ? 1 : 0)}${NB}hours`;
  const days = hours / 24;
  return `${numeral(days, days < 9.95 ? 1 : 0)}${NB}days`;
}

/** The time since the first drop: "53 min", "2 h 10 min", "1 d 4 h" */
export function clockName(minutes: number): string {
  const whole = Math.floor(minutes);
  if (whole < 60) return `${whole}${NB}min`;
  const [hours, rest] = [Math.floor(whole / 60), whole % 60];
  if (hours < 24) return `${hours}${NB}h${NB}${rest}${NB}min`;
  return `${numeral(Math.floor(hours / 24), 0)}${NB}d${NB}${hours % 24}${NB}h`;
}
