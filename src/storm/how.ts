// "How it's worked out": ECCC's method with this station's own numbers in it.
import { h, unbroken } from '../dom';
import type { Child } from '../dom';
import {
  LONGEST_PERIOD, SHORTEST_PERIOD, deviationOf, meanOf, toReduced,
} from './gumbel';
import type { Fit } from './gumbel';
import {
  DURATIONS, PERIODS, curveFor,
} from './rarity';
import type { DepthCurve, Period } from './rarity';
import type { Station } from './stations';
import {
  durationAdjective, durationName, numeral, typedDepth,
} from './words';

/** The explorer has every duration, chart and file for the station. */
export const explorerLink = (station: Station): string => `https://eccc-idf-explorer.andreschardong.com/#/station/${encodeURIComponent(station.id)}`;

const two = (value: number): string => value.toFixed(2);
const mm = (value: number): string => `${two(value)}\u00a0mm`;
const v = (name: string): HTMLElement => h('var', null, name);
const paragraph = (text: string): HTMLElement => h('p', null, ...unbroken(text));
/** A formula in pieces that each start with an operator, so that a narrow screen breaks the line there and nowhere else. */
const formula = (...pieces: Child[][]): HTMLElement => h('p', { class: 'formula' }, ...pieces.flatMap((piece) => [h('span', { class: 'nowrap' }, ...piece), ' ']));

function fitSteps(station: Station, minutes: number, fit: Fit): HTMLElement[] {
  return [
    h('li', null, paragraph(`ECCC takes the heaviest ${durationAdjective(minutes)} rain of each year. ${station.name} has ${fit.years} such years between ${station.firstYear} and ${station.lastYear}. Their average is ${mm(meanOf(fit))} and their standard deviation is ${mm(deviationOf(fit))}.`)),
    h(
      'li',
      null,
      h('p', null, 'Two numbers place a Gumbel curve, the usual shape for yearly extremes, over those years: its scale ', v('α'), ' and its location ', v('u'), '.'),
      formula([v('α'), ' = standard deviation'], ['× √6 ÷ π'], [`= ${two(deviationOf(fit))} × 0.7797`], [`= ${mm(fit.scale)}`]),
      formula([v('u'), ' = average − 0.5772 × ', v('α')], [`= ${two(meanOf(fit))} − 0.5772 × ${two(fit.scale)}`], [`= ${mm(fit.location)}`]),
    ),
  ];
}

/** e to a power, with the power raised. */
const exp = (...power: Child[]): HTMLElement => h('span', { class: 'exp' }, 'e', h('sup', null, ...power));

function outcome(period: Period, depth: number): string {
  if (period === 'under') return `For ${typedDepth(depth)} that is under ${SHORTEST_PERIOD} years, where ECCC’s tables start, so the page gives no number.`;
  if (period === 'over') return `For ${typedDepth(depth)} that is over ${LONGEST_PERIOD} years, where ECCC’s tables stop, so the page gives no number.`;
  return '';
}

function answerStep(fit: Fit, depth: number, period: Period): HTMLElement {
  const reduced = (depth - fit.location) / fit.scale;
  return h(
    'li',
    null,
    h('p', null, 'Turned around, the curve gives the average number of years ', v('T'), ' between years with a rain of ', v('x'), ' or more.'),
    formula([v('y'), ' = (', v('x'), ' − ', v('u'), ') ÷ ', v('α')], [`= (${numeral(depth, 2)} − ${two(fit.location)}) ÷ ${two(fit.scale)}`], [`= ${two(reduced)}`]),
    formula([v('T'), ' = 1 ÷ (1 − ', exp('−', exp('−', v('y'))), ')'], typeof period === 'number' ? [`= ${numeral(period)} years`] : []),
    typeof period === 'number' ? null : paragraph(outcome(period, depth)),
  );
}

function betweenSteps(station: Station, minutes: number, [from, to]: readonly [number, number], curve: DepthCurve, depth: number, period: Period): HTMLElement[] {
  const share = Math.log(minutes / from) / Math.log(to / from);
  const steps = [
    h('li', null, paragraph(`ECCC has no ${durationAdjective(minutes)} table. It publishes nine durations, and the closest are ${durationName(from)} and ${durationName(to)}. Each has a Gumbel curve fitted to the heaviest rain of each year at ${station.name}.`)),
    h('li', null, paragraph(`The depth for ${durationName(minutes)} is read between those two on a straight line with logarithmic scales, as you would on a printed IDF chart. ${durationName(minutes)} is ${numeral(share * 100, 0)}% of the way along.`)),
  ];
  if (typeof period === 'number') {
    const y = toReduced(period);
    const [shorter, longer] = [curveFor(station.fits, from), curveFor(station.fits, to)];
    if (shorter && longer) {
      steps.push(h('li', null, paragraph(`The answer is the number of years where that depth is ${typedDepth(depth)}. At ${numeral(period)} years, ${durationName(from)} gives ${mm(shorter.depth(y))}, ${durationName(to)} gives ${mm(longer.depth(y))}, and ${durationName(minutes)} falls at ${mm(curve.depth(y))}.`)));
    }
  } else {
    steps.push(h('li', null, paragraph(outcome(period, depth))));
  }
  return steps;
}

function marksTable(station: Station, minutes: number, curve: DepthCurve): HTMLElement {
  return h(
    'table',
    { class: 'marks' },
    h('caption', null, ...unbroken(`${durationAdjective(minutes)} rain at ${station.name}${curve.between ? ', read between ECCC’s durations' : ', as ECCC publishes it'}`)),
    h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Return period'), h('th', { scope: 'col' }, 'Depth, mm'), h('th', { scope: 'col' }, '95% range, mm'))),
    h('tbody', null, ...PERIODS.map((years) => {
      const y = toReduced(years);
      const one = (value: number): string => value.toFixed(1);
      return h('tr', null, h('th', { scope: 'row' }, `${years} years`), h('td', null, one(curve.depth(y))), h('td', null, `${one(curve.lower(y))} to ${one(curve.upper(y))}`));
    })),
  );
}

export function explain(container: HTMLElement, station: Station, minutes: number, curve: DepthCurve, depth: number, period: Period): void {
  const fit = station.fits[(DURATIONS as readonly number[]).indexOf(minutes)];
  const steps = curve.between || !fit
    ? betweenSteps(station, minutes, curve.between ?? [minutes, minutes], curve, depth, period)
    : [...fitSteps(station, minutes, fit), answerStep(fit, depth, period)];
  container.replaceChildren(
    h('ol', { class: 'steps' }, ...steps),
    h('div', { class: 'marks-block' }, marksTable(station, minutes, curve), h('p', null, h('a', { href: explorerLink(station) }, `Every duration for ${station.name} in the IDF explorer`))),
  );
}
