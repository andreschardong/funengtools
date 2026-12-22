// Every sentence that depends on the numbers. Kept apart from the page so the wording can be tested on its own.
import { LONGEST_PERIOD, SHORTEST_PERIOD } from '../shared/gumbel';
import { numeral, readNumber } from '../shared/numbers';
import {
  NB, durationAdjective, durationName, millimetres, percent,
} from '../shared/words';
import {
  chanceWithin, isFrequent, shownYears, spokenYears,
} from './rarity';
import type { Period } from './rarity';

/** The reader's own depth, with every digit the page calculates with: "60.25 mm" */
export const typedDepth = (mm: number): string => millimetres(mm, 2);

/** The one or two whole numbers of years around a frequent storm: "3", "2 to 3" */
function aroundYears(years: number): string {
  const nearest = Math.round(years);
  return Math.abs(years - nearest) < 0.1 ? `${nearest}` : `${Math.floor(years)} to ${Math.ceil(years)}`;
}

/** The answer in one line. */
export function headline(period: Period): string {
  if (period === 'under') return 'An ordinary storm';
  if (period === 'over') return `Rarer than 1${NB}in${NB}${LONGEST_PERIOD}${NB}years`;
  if (isFrequent(period)) return `About once every ${aroundYears(period).replaceAll(' ', NB)}${NB}years`;
  return `About a 1-in-${shownYears(period)}-year storm`;
}

/** The answer in a few words, for the map and the gauge. */
export function shortAnswer(period: Period): string {
  if (period === 'under') return `Under ${SHORTEST_PERIOD} years`;
  if (period === 'over') return `Over ${LONGEST_PERIOD} years`;
  return `About 1 in ${isFrequent(period) ? aroundYears(period) : shownYears(period)} years`;
}

/** What the answer means in one year. */
export function oneYear(period: Period, minutes: number): string {
  const rain = `${durationAdjective(minutes)} rain`;
  if (period === 'under') return `there’s more than a 50% chance of ${rain} this heavy at this station.`;
  if (period === 'over') return `there’s less than a ${percent(1 / LONGEST_PERIOD)} chance of ${rain} this heavy at this station.`;
  return `there’s a ${percent(1 / spokenYears(period))} chance of ${rain} this heavy at this station.`;
}

/** Years in the example of a longer stay, the usual length of a Canadian mortgage. */
export const MORTGAGE_YEARS = 25;

/** What the answer means over a mortgage. */
export function overMortgage(period: Period): string {
  if (period === 'under') return 'it’s all but certain.';
  if (period === 'over') return `it’s less than ${percent(chanceWithin(LONGEST_PERIOD, MORTGAGE_YEARS))}.`;
  return `it’s ${percent(chanceWithin(spokenYears(period), MORTGAGE_YEARS))}.`;
}

/** How far off the answer may be, from ECCC's 95 % confidence limits. */
export function rangeSentence([low, high]: readonly [Period, Period], years: number): string {
  const basis = `With ${years} years of data, the 95% range`;
  if (low === 'over') return `${basis} is entirely over ${LONGEST_PERIOD}${NB}years.`;
  if (high === 'under') return `${basis} is entirely under ${SHORTEST_PERIOD}${NB}years.`;
  const from = low === 'under' ? `under ${SHORTEST_PERIOD}` : shownYears(low);
  const to = high === 'over' ? `over ${LONGEST_PERIOD}` : shownYears(high);
  return `${basis} runs from ${from} to ${to}${NB}years.`;
}

/** Where a storm stands among a station's yearly maxima. */
export interface Rank {
  /** Years whose heaviest rain was more than this. */
  higher: number;
  total: number;
  most: number;
  mostYear: number;
}

export function rankIn(record: { years: readonly number[]; maxima: readonly (number | null)[] }, depth: number): Rank | null {
  let rank: Rank | null = null;
  record.maxima.forEach((value, i) => {
    if (value === null) return;
    rank ??= {
      higher: 0, total: 0, most: -1, mostYear: 0,
    };
    rank.total += 1;
    if (value > depth) rank.higher += 1;
    if (value > rank.most) {
      rank.most = value;
      rank.mostYear = record.years[i] as number;
    }
  });
  return rank;
}

/** The part of the record sentence that comes before the station's highest value. */
export function rankSentence({ higher, total, most }: Rank, depth: number): string {
  if (higher === 0) return depth > most ? `it would beat all ${total} years. The most so far is` : `it ties the most in ${total} years:`;
  if (higher === total) return `all ${total} years had more. The most was`;
  if (higher === 1) return `only 1 of ${total} years had more:`;
  return `${higher} of ${total} years had more. The most was`;
}

/** What the map shows, in a sentence. `counts` has the stations in each rarity class. */
export function mapSummary(depth: number, minutes: number, counts: readonly number[]): string {
  const total = counts.reduce((sum, count) => sum + count, 0);
  const some = (count: number | undefined): string => (count ? numeral(count, 0) : 'none');
  return `${typedDepth(depth)} in ${durationName(minutes)} would be an ordinary storm at ${some(counts[0])} of the ${total} stations`
    + ` with ${durationAdjective(minutes)} data, and a 100-year storm or rarer at ${some(counts[counts.length - 1])}.`;
}

export type Depth = { ok: true; mm: number } | { ok: false; problem: string };

/** The most rain ever measured in 24 hours, anywhere (Réunion, January 1966, World Meteorological Organization). */
export const WORLD_RECORD_MM = 1825;

/** Reads what was typed as a depth, the English or the French way. A trailing "mm" is fine. */
export function readDepth(text: string): Depth {
  const typed = readNumber(text, /\s*mm\.?$/i);
  if (!typed.ok) return { ok: false, problem: typed.empty ? 'Type how much it rained, in millimetres.' : 'That isn’t a number of millimetres. Try something like 60.' };
  // Rain gauges read to 0.1 or 0.2 mm, so a hundredth is fine enough, and it is what the page can show.
  const mm = Math.round(typed.value * 100) / 100;
  if (mm <= 0) return { ok: false, problem: 'Type a number of millimetres above 0.' };
  if (mm > WORLD_RECORD_MM) {
    return { ok: false, problem: `No place on Earth has measured that much rain in 24 hours. The record is ${millimetres(WORLD_RECORD_MM)}.` };
  }
  return { ok: true, mm };
}
