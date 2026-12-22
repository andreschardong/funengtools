// Tools that try every length of rain, from the shortest that matters to the longest that ECCC has data for.
import { DURATIONS } from './idf';
import type { Station } from './stations';

/** Minutes that rain takes to reach the catch basins, so shorter rain is not worth a look. It is what Toronto counts with. */
export const SHORTEST = 10;
/** ECCC's data stop at a day. */
export const LONGEST = 24 * 60;

/** The lengths of rain that are tried first, in minutes: 2 % apart, or a minute where that is more. */
const LENGTHS: readonly number[] = (() => {
  const lengths: number[] = [];
  for (let minutes = SHORTEST; minutes < LONGEST; minutes += Math.max(1, Math.round(minutes * 0.02))) lengths.push(minutes);
  return [...lengths, LONGEST];
})();

/** The length of rain with the highest score, to the minute. */
export function highest(score: (minutes: number) => number): number {
  let best = 0;
  let most = -Infinity;
  LENGTHS.forEach((minutes, i) => {
    const value = score(minutes);
    if (value > most) [best, most] = [i, value];
  });
  let length = LENGTHS[best] as number;
  const end = LENGTHS[Math.min(best + 1, LENGTHS.length - 1)] as number;
  for (let minutes = LENGTHS[Math.max(best - 1, 0)] as number; minutes <= end; minutes += 1) {
    const value = score(minutes);
    if (value > most) [length, most] = [minutes, value];
  }
  return length;
}

/** The first of ECCC's durations from 10 minutes to a day that a station has no data for, or null when it has them all. */
export const gapAt = ({ fits }: Pick<Station, 'fits'>): number | null => DURATIONS.find((minutes, i) => minutes >= SHORTEST && !fits[i]) ?? null;
