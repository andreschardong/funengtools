// Every sentence of the peak-flow tool that depends on the numbers.
import { numeral, readNumber, threeDigits } from '../shared/numbers';
import {
  CUBIC, NB, durationAdjective, flowName, percent,
} from '../shared/words';
import { LARGEST_SITE, raiseFor } from './runoff';
import type { Peak } from './runoff';
import type { Surface } from './surfaces';

/** The answer in one line. */
export function headline(flow: number): string {
  const [amount, unit] = flow < CUBIC ? [threeDigits(flow), 'litre'] : [threeDigits(flow / 1000), 'cubic metre'];
  return `About ${amount}${NB}${unit}${amount === '1' ? '' : 's'} a${NB}second`;
}

/** "0.7 seconds", "12 seconds", "3 minutes" */
function timeName(seconds: number): string {
  if (seconds < 9.95) return Number(seconds.toFixed(1)) === 1 ? 'second' : `${numeral(seconds)}${NB}seconds`;
  if (seconds < 89.5) return `${numeral(seconds, 0)}${NB}seconds`;
  const minutes = seconds / 60;
  return minutes < 89.5 ? `${numeral(minutes, 0)}${NB}minutes` : `${numeral(minutes / 60)}${NB}hours`;
}

const BUCKET = 10;
const BATHTUB = 150;
/** 50 m by 25 m and 2 m deep. */
const OLYMPIC_POOL = 2_500_000;

/** Something to picture: how fast the flow fills a bucket, a bathtub or a pool. */
export function picture(flow: number): string {
  if (flow < 4) return `that fills a ${BUCKET}-litre bucket every ${timeName(BUCKET / flow)}.`;
  if (flow < BATHTUB) return `that fills a ${BATHTUB}-litre bathtub every ${timeName(BATHTUB / flow)}.`;
  if (flow < 20 * BATHTUB) {
    const tubs = Number((flow / BATHTUB).toFixed(1));
    return tubs === 1 ? `that fills a ${BATHTUB}-litre bathtub every second.` : `that fills ${numeral(tubs)} bathtubs of ${BATHTUB}${NB}litres every second.`;
  }
  return `that fills an Olympic pool every ${timeName(OLYMPIC_POOL / flow)}.`;
}

/** "114 mm/h" */
export const intensityName = (intensity: number): string => `${threeDigits(intensity)}${NB}mm/h`;

/** The rain behind the answer. */
export const rainSentence = ({ intensity, years }: Peak, minutes: number, station: string): string => `falls at ${intensityName(intensity)}, the hardest`
  + ` ${durationAdjective(minutes)} rain in ${years}${NB}years on average at ${station}.`;

/** What a surface's coefficient usually is: "0.3 to 0.5", or by soil in the countryside. */
export function usualCoefficient({
  low, high, typical, loam,
}: Surface): string {
  if (loam) return `${low} on sand, ${typical} on loam and ${high} on clay`;
  return low === high ? `${low}` : `${low} to ${high}`;
}

/** The share of the rain that runs off, and what decides it. */
export function shareSentence(coefficient: number, surfaces: readonly Surface[]): string {
  const share = coefficient >= 0.995 ? 'all of it' : percent(coefficient);
  const [only] = surfaces;
  const reason = surfaces.length === 1 && only
    ? `usually ${usualCoefficient(only)} for ${only.name}`
    : `averaged over the ${surfaces.length} surfaces by their area`;
  return `${share} runs off at the peak. That share is the runoff coefficient C, ${reason}.`;
}

/** Why a rare storm gets more. */
export const raiseSentence = (years: number): string => `That includes ${numeral((raiseFor(years) - 1) * 100, 0)}% extra, because the ground is soaked by the time a storm this rare peaks.`;

/** How far off the answer may be, from the rain alone. */
export function rangeSentence({ range: [low, high] }: Peak, years: number): string {
  const same = (low < CUBIC) === (high < CUBIC);
  const from = same ? flowName(low).split(NB)[0] : flowName(low);
  return `With ${years} years of data, the rain alone leaves room for ${from} to ${flowName(high)}. The coefficients and the minutes are estimates on top of that.`;
}

export type Reading = { ok: true; value: number } | { ok: false; problem: string };
const problem = (text: string): Reading => ({ ok: false, problem: text });

/** Reads an area. `largest` is in the unit it is typed in. */
export function readArea(text: string, largest: number, unit: string): Reading {
  const typed = readNumber(text, /\s*(ha|hectares?|m2|m²|acres?)\.?$/i);
  if (!typed.ok) return problem(typed.empty ? 'Type the area that drains to one point.' : 'That isn’t an area. Try something like 2.');
  if (typed.value <= 0) return problem('Type an area above 0.');
  if (typed.value > largest) return problem(`That’s far too big for this method. It’s meant for sites under ${LARGEST_SITE}${NB}ha, and the page stops at ${numeral(largest, 0)}${NB}${unit}.`);
  return typed;
}

export function readCoefficient(text: string): Reading {
  const typed = readNumber(text);
  if (!typed.ok) return problem(typed.empty ? 'Type a runoff coefficient from 0.01 to 1.' : 'That isn’t a runoff coefficient. Try something like 0.4.');
  if (typed.value > 1) return problem('A runoff coefficient can’t be more than 1: no more water runs off than falls.');
  if (typed.value < 0.01) return problem('Type a runoff coefficient from 0.01 to 1.');
  return typed;
}

export function readMinutes(text: string): Reading {
  const typed = readNumber(text, /\s*min(utes?)?\.?$/i);
  if (!typed.ok) return problem(typed.empty ? 'Type how many minutes the far corner takes to drain.' : 'That isn’t a number of minutes. Try something like 10.');
  // The page works in whole minutes, so that 7.3 does not end up in a sentence.
  const minutes = Math.round(typed.value);
  if (minutes < 5) return problem('ECCC’s rainfall data starts at 5 minutes. Use 5 for a site that drains faster.');
  if (minutes > 1440) return problem('ECCC’s rainfall data stops at 24 hours, which is 1,440 minutes.');
  return { ok: true, value: minutes };
}

/** Reads the length of the longest path the water takes. */
export function readMetres(text: string): number | null {
  const typed = readNumber(text, /\s*m\.?$/i);
  return typed.ok && typed.value > 0 && typed.value <= 100_000 ? typed.value : null;
}

/** Reads a slope in %. */
export function readSlope(text: string): number | null {
  const typed = readNumber(text, /\s*%$/);
  return typed.ok && typed.value > 0 && typed.value <= 100 ? typed.value : null;
}
