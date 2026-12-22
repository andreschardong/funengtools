// How rare a storm is at a station: from a depth and a duration to a return period.
import {
  LONGEST_PERIOD, SHORTEST_PERIOD, confidenceAt, depthAt, toReduced, toYears,
} from './gumbel';
import type { Fit } from './gumbel';

/** ECCC's durations in minutes, in the order of `Station.fits`. */
export const DURATIONS = [5, 10, 15, 30, 60, 120, 360, 720, 1440] as const;

/** Every duration the page offers. Those that are not ECCC's are read between the two neighbours. */
export const OFFERED_DURATIONS = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 300, 360, 480, 600, 720, 1080, 1440] as const;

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

/** A return period in years, or which end of ECCC's tables the storm falls off. */
export type Period = number | 'under' | 'over';

const Y_SHORTEST = toReduced(SHORTEST_PERIOD);
const Y_LONGEST = toReduced(LONGEST_PERIOD);

/** ECCC prints depths to 0.1 mm, so a storm within half of that of a table's end is at the end, not past it. */
const HALF_STEP = 0.05;

/** Where a rising curve reaches `depth`. */
function periodOn(curve: (reduced: number) => number, depth: number): Period {
  const shortest = curve(Y_SHORTEST);
  const longest = curve(Y_LONGEST);
  if (depth < shortest - HALF_STEP) return 'under';
  if (depth > longest + HALF_STEP) return 'over';
  if (depth <= shortest) return SHORTEST_PERIOD;
  if (depth >= longest) return LONGEST_PERIOD;
  let low = Y_SHORTEST;
  let high = Y_LONGEST;
  for (let i = 0; i < 40; i += 1) {
    const middle = (low + high) / 2;
    if (curve(middle) < depth) low = middle;
    else high = middle;
  }
  return toYears((low + high) / 2);
}

/** How often, on average, `depth` mm is reached or passed. */
export const periodOf = (curve: DepthCurve, depth: number): Period => periodOn(curve.depth, depth);

/** The return periods that the 95 % confidence band leaves open for this depth, from common to rare. */
export const rangeOf = (curve: DepthCurve, depth: number): [Period, Period] => [
  periodOn(curve.upper, depth), periodOn(curve.lower, depth),
];

/** Under 5 years a whole number of years is too coarse: 2.4 is neither 2 nor 3. */
export const isFrequent = (years: number): boolean => years < 4.9;

/** The return period as the page shows it: whole years, and tens of years from 100 up, where more digits would be false precision. */
export const shownYears = (years: number): number => (Math.round(years) >= 100
  ? Math.min(LONGEST_PERIOD, Math.round(years / 10) * 10)
  : Math.round(years));

/**
 * The number behind everything the page says about a storm. The headline, the odds and the colour on the map all use it,
 * so that they agree when the reader checks: 99.9 years is "1 in 100" in all three.
 */
export const spokenYears = (years: number): number => (isFrequent(years) ? years : shownYears(years));

/** The rarity classes the gauge and the map share. The first is an ordinary storm. */
export const CLASSES = [
  { from: 0, label: 'Under 2 years' },
  { from: 2, label: '2 to 10 years' },
  { from: 10, label: '10 to 25 years' },
  { from: 25, label: '25 to 50 years' },
  { from: 50, label: '50 to 100 years' },
  { from: 100, label: '100 years or more' },
] as const;

export function classOf(period: Period): number {
  if (period === 'under') return 0;
  if (period === 'over') return CLASSES.length - 1;
  const years = spokenYears(period);
  return CLASSES.findLastIndex(({ from }) => years >= from);
}

/** The chance, from 0 to 1, of at least one such storm in a number of years. */
export const chanceWithin = (period: number, years: number): number => 1 - (1 - 1 / period) ** years;
