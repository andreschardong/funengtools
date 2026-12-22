// How much rain falls at a station, for any duration and return period: ECCC's intensity-duration-frequency data.
import { confidenceAt, depthAt } from './gumbel';
import type { Fit } from './gumbel';

/** ECCC's durations in minutes, in the order of `Station.fits`. */
export const DURATIONS = [5, 10, 15, 30, 60, 120, 360, 720, 1440] as const;

/** The return periods in ECCC's tables, in years. */
export const PERIODS = [2, 5, 10, 25, 50, 100, 200] as const;

/** Depth in mm for one duration at one station, as a function of the reduced variate. */
export interface DepthCurve {
  depth: (reduced: number) => number;
  /** The 95 % confidence band around `depth`. */
  lower: (reduced: number) => number;
  upper: (reduced: number) => number;
  /** Years of data behind the curve; for a duration between two of ECCC's, the shorter of the two records. */
  years: number;
  /** ECCC's durations the curve was read between, or null when the duration is one of ECCC's own. */
  between: readonly [number, number] | null;
}

type Fits = readonly (Fit | null)[];

/** A straight line between two points on logarithmic scales, which is how a value is read off a printed IDF chart. */
const readBetween = (a: number, b: number, share: number): number => Math.exp((1 - share) * Math.log(a) + share * Math.log(b));

/** The curve for a duration in minutes, or null when ECCC has no data for it at this station. */
export function curveFor(fits: Fits, minutes: number): DepthCurve | null {
  const exact = DURATIONS.indexOf(minutes as (typeof DURATIONS)[number]);
  if (exact >= 0) {
    const fit = fits[exact];
    if (!fit) return null;
    return {
      depth: (y) => depthAt(fit, y),
      lower: (y) => depthAt(fit, y) - confidenceAt(fit, y),
      upper: (y) => depthAt(fit, y) + confidenceAt(fit, y),
      years: fit.years,
      between: null,
    };
  }
  const after = DURATIONS.findIndex((duration) => duration > minutes);
  if (after <= 0) return null;
  const shorter = curveFor(fits, DURATIONS[after - 1] as number);
  const longer = curveFor(fits, DURATIONS[after] as number);
  if (!shorter || !longer) return null;
  const from = DURATIONS[after - 1] as number;
  const to = DURATIONS[after] as number;
  const share = Math.log(minutes / from) / Math.log(to / from);
  return {
    depth: (y) => readBetween(shorter.depth(y), longer.depth(y), share),
    lower: (y) => readBetween(shorter.lower(y), longer.lower(y), share),
    upper: (y) => readBetween(shorter.upper(y), longer.upper(y), share),
    years: Math.min(shorter.years, longer.years),
    between: [from, to],
  };
}
