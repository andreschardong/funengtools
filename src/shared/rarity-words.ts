// How a storm's rarity is said.
import { LONGEST_PERIOD, SHORTEST_PERIOD } from './gumbel';
import { isFrequent, shownYears } from './rarity';
import type { Period } from './rarity';
import { NB } from './words';

/** The one or two whole numbers of years around a frequent storm: "3", "2 to 3" */
function aroundYears(years: number): string {
  const nearest = Math.round(years);
  return Math.abs(years - nearest) < 0.1 ? `${nearest}` : `${Math.floor(years)} to ${Math.ceil(years)}`;
}

/** The return period as a bare number of years: "2 to 3", "43", "150" */
export const inYears = (years: number): string => (isFrequent(years) ? aroundYears(years) : `${shownYears(years)}`);

/** The return period in a few words: "under 2 years", "1 in 43 years", "over 200 years" */
export function oddsName(period: Period): string {
  if (period === 'under') return `under ${SHORTEST_PERIOD}${NB}years`;
  if (period === 'over') return `over ${LONGEST_PERIOD}${NB}years`;
  return `1 in ${inYears(period)} years`.replaceAll(' ', NB);
}

/** The answer in one line. */
export function headline(period: Period): string {
  if (period === 'under') return 'An ordinary storm';
  if (period === 'over') return `Rarer than 1${NB}in${NB}${LONGEST_PERIOD}${NB}years`;
  if (isFrequent(period)) return `About once every ${inYears(period).replaceAll(' ', NB)}${NB}years`;
  return `About a 1-in-${shownYears(period)}-year storm`;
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
