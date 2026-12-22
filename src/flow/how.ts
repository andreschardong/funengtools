// "How it's worked out": the rational method with this site's own numbers in it.
import { h, unbroken } from '../shared/dom';
import type { Child } from '../shared/dom';
import type { DepthCurve } from '../shared/idf';
import { digits, numeral, threeDigits } from '../shared/numbers';
import type { Station } from '../shared/stations';
import {
  NB, durationAdjective, durationName, flowName,
} from '../shared/words';
import { formula, v } from '../shared/working';
import { raiseFor, raised } from '../shared/runoff';
import type { Part, Peak } from '../shared/runoff';
import { intensityName } from './words';

const paragraph = (...parts: Child[]): HTMLElement => h('p', null, ...parts.flatMap((part) => (typeof part === 'string' ? unbroken(part) : [part])));
/** One digit more than the answer shows, so that multiplying the numbers on the page gives the answer on the page. */
const four = (value: number): string => digits(value, 4);

function coefficientStep(parts: readonly Part[], { coefficient, years }: Peak, raise: boolean): HTMLElement {
  const extra = raise && raiseFor(years) > 1;
  const used = extra ? parts.map((part) => ({ ...part, coefficient: raised(part.coefficient, years) })) : parts;
  const hectares = parts.reduce((sum, part) => sum + part.hectares, 0);
  const [only] = parts;
  const why = `A ${years}-year storm gets ${numeral((raiseFor(years) - 1) * 100, 0)}% more, because the ground is soaked by then. ${years === 200 ? 'Ontario’s ministry of transportation gives that for 100 years and nothing beyond.' : 'That is the increase Ontario’s ministry of transportation gives.'} No coefficient goes above 1.`;
  if (parts.length === 1 && only) {
    const product = only.coefficient * raiseFor(years);
    return h(
      'li',
      null,
      paragraph('The runoff coefficient ', v('C'), ' is the share of the rain that reaches the outlet at the peak.', extra ? ` ${why}` : ''),
      extra
        ? formula([v('C'), ` = ${four(only.coefficient)} × ${numeral(raiseFor(years), 2)}`], [`= ${four(product)}${product > 1 ? ', so 1' : ''}`])
        : formula([v('C'), ` = ${four(coefficient)}`]),
    );
  }
  return h(
    'li',
    null,
    paragraph('The runoff coefficient ', v('C'), ' is the share of the rain that reaches the outlet at the peak. Each surface counts by its area.', extra ? ` ${why}` : ''),
    formula(
      [v('C'), ' ='],
      ...used.map((part, i): Child[] => [`${i > 0 ? '+ ' : '('}${four(part.hectares)} × ${four(part.coefficient)}${i === used.length - 1 ? ')' : ''}`]),
      [`÷ ${four(hectares)}`],
      [`= ${four(coefficient)}`],
    ),
  );
}

function rainStep(station: Station, minutes: number, curve: DepthCurve, { depth, intensity, years }: Peak): HTMLElement {
  const time = durationName(minutes);
  const source = curve.between
    ? `ECCC has no ${durationAdjective(minutes)} table for ${station.name}, so this is read between its ${durationName(curve.between[0])} and ${durationName(curve.between[1])}, on a straight line with logarithmic scales, as on a printed IDF chart.`
    : `ECCC’s table for ${station.name} has the rain that falls in that time once in ${years} years.`;
  return h(
    'li',
    null,
    paragraph(`The storm that counts lasts as long as the far corner takes to drain, ${time}. A shorter one ends before the whole site is draining, and a longer one rains less hard. ${source}`),
    formula([v('i'), ` = ${numeral(depth, 2)}${NB}mm`], [`÷ ${numeral(minutes, 0)}${NB}minutes × 60`], [`= ${four(intensity)}${NB}mm/h`]),
  );
}

const flowStep = ({ hectares }: { hectares: number }, { coefficient, intensity, flow }: Peak): HTMLElement => h(
  'li',
  null,
  paragraph('The peak flow ', v('Q'), ' is that share of that rain over the area ', v('A'), '. Dividing by 0.36 turns millimetres an hour over hectares into litres a second. It’s the same as the usual 2.78 ', h('span', { class: 'nowrap' }, v('C'), v('i'), v('A')), '.'),
  formula([v('Q'), ' = ', v('C'), ' × ', v('i'), ' × ', v('A')], ['÷ 0.36'], [`= ${four(coefficient)} × ${four(intensity)} × ${four(hectares)}`], ['÷ 0.36'], [`= ${flowName(flow)}`]),
);

function stormsTable(station: Station, minutes: number, peaks: readonly Peak[]): HTMLElement {
  const cubic = flowName(peaks.at(-1)?.flow ?? 0).endsWith('m³/s');
  return h(
    'table',
    { class: 'marks' },
    h('caption', null, ...unbroken(`This site in each storm, from ${durationAdjective(minutes)} rain at ${station.name}`)),
    h('thead', null, h('tr', null, ...['Return period', 'C', 'Rain, mm/h', cubic ? 'Flow, m³/s' : 'Flow, L/s'].map((title) => h('th', { scope: 'col' }, title)))),
    h('tbody', null, ...peaks.map(({
      years, coefficient, intensity, flow,
    }) => h('tr', null, h('th', { scope: 'row' }, `${years} years`), h('td', null, numeral(coefficient, 2)), h('td', null, intensityName(intensity).split(NB)[0]), h('td', null, threeDigits(cubic ? flow / 1000 : flow))))),
  );
}

export function explain(container: HTMLElement, {
  station, parts, minutes, curve, peaks, peak, raise,
}: {
  station: Station; parts: readonly Part[]; minutes: number; curve: DepthCurve; peaks: readonly Peak[]; peak: Peak; raise: boolean;
}): void {
  const hectares = parts.reduce((sum, part) => sum + part.hectares, 0);
  container.replaceChildren(
    h('ol', { class: 'steps' }, coefficientStep(parts, peak, raise), rainStep(station, minutes, curve, peak), flowStep({ hectares }, peak)),
    h('div', { class: 'marks-block' }, stormsTable(station, minutes, peaks)),
  );
}
