// "How it's worked out": the storm's flow, the pipe's share of it and the depth of the rest, with this street's own numbers.
import { h, unbroken } from '../shared/dom';
import type { Child } from '../shared/dom';
import { capacity } from '../shared/manning';
import type { Pipe } from '../shared/manning';
import { digits, numeral, threeDigits } from '../shared/numbers';
import { raiseFor } from '../shared/runoff';
import type { Station } from '../shared/stations';
import type { Surface } from '../shared/surfaces';
import {
  CUBIC, NB, flowName, sizeName, slopeName, speedName,
} from '../shared/words';
import { formula, v } from '../shared/working';
import type { StormOutcome } from './outcome';
import { INLET_MINUTES } from './outcome';
import { CROWN, DEEPEST, STREET } from './street';
import { depthName } from './words';

const paragraph = (...parts: Child[]): HTMLElement => h('p', null, ...parts.flatMap((part) => (typeof part === 'string' ? unbroken(part) : [part])));
const raised = (exponent: string): HTMLElement => h('sup', null, exponent);
const sub = (letter: string, name: string): HTMLElement => h('span', { class: 'nowrap' }, v(letter), h('sub', null, name));

function flowStep({ peak }: StormOutcome, hectares: number, surface: Surface, station: Station): HTMLElement {
  const extra = raiseFor(peak.years);
  return h(
    'li',
    null,
    paragraph(
      `At ${station.name}, the hardest ${INLET_MINUTES} minutes of rain in ${peak.years} years on average fall at ${threeDigits(peak.intensity)}${NB}mm/h. Ground with ${surface.name} lets ${numeral(surface.typical, 2)} of it run off`,
      extra > 1 ? `, and ${numeral((extra - 1) * 100, 0)}% more in a storm this rare.` : '.',
      ' The rational method turns that into a flow, from the share ', v('C'), ', the rain ', v('i'), ' and the area ', v('A'), ' in hectares:',
    ),
    formula(
      [v('Q'), ' = 2.78 × ', v('C'), ' × ', v('i'), ' × ', v('A')],
      [`= 2.78 × ${threeDigits(peak.coefficient)} × ${threeDigits(peak.intensity)} × ${numeral(hectares, 3)}`],
      [`= ${flowName(peak.flow)}`],
    ),
  );
}

const pipeStep = (pipe: Pipe): HTMLElement => h(
  'li',
  null,
  paragraph('The pipe has the street’s slope ', v('S'), '. By Manning’s formula it carries this when it’s just full, from its inside diameter ', v('D'), ' in metres and its roughness ', v('n'), ', in cubic metres a second:'),
  formula(
    [sub('Q', 'pipe'), ' = 0.3117 ÷ ', v('n')],
    ['× ', v('D'), raised('8/3'), ' × √', v('S')],
    [`= 0.3117 ÷ ${pipe.roughness} × ${pipe.size / 1000}`, raised('8/3')],
    [`× √${numeral(pipe.slope / 100, 6)}`],
    [`= ${digits(capacity(pipe) / 1000, 3)}${NB}m³/s`],
  ),
);

function streetSteps({ street, water }: StormOutcome): HTMLElement[] {
  if (street === 0) return [h('li', null, paragraph('That’s at least as much as the storm sends, so the street stays dry.'))];
  const rest = paragraph(
    `The other ${flowName(street)} runs down the street, half of it along each curb. Water that’s `, v('d'), ' metres deep at the curb gets shallower towards the middle. On each side it carries this, with ',
    v('n'), ` = 0.016 for asphalt and the road’s ${STREET.crossSlope * 100}% slope towards the curb:`,
  );
  const general = [[sub('Q', 'side'), ' = 0.375'], ['÷ (0.016 × 0.02)'], ['× √', v('S')]];
  if (!water) return [h('li', null, rest, formula(...general, ['× ', v('d'), raised('8/3')]), paragraph(`Even ${DEEPEST * 100}${NB}cm of water can’t carry that much, so the page stops there.`))];
  const { depth, speed } = water;
  const overCrown = depth > CROWN;
  const steps = [h(
    'li',
    null,
    rest,
    formula(
      ...general,
      ...(overCrown ? [['× [', v('d'), raised('8/3')], ['− (', v('d'), ` − ${CROWN})`, raised('8/3'), ']']] : [['× ', v('d'), raised('8/3')]]),
    ),
    ...(overCrown ? [paragraph(`The part that’s taken off is there because the road’s crown, ${numeral(CROWN * 100)}${NB}cm up, is as far as each side goes.`)] : []),
    ...(depth > STREET.curb ? [paragraph(`Over the ${STREET.curb * 100}${NB}cm curb, the water on the grass is added the same way, with `, v('n'), ' = 0.05.')] : []),
    paragraph('The page tries depths until this carries ', `${flowName(street / 2)}:`),
    formula([v('d'), ` = ${threeDigits(depth)}${NB}m,`], [`or ${depthName(depth)}`]),
  )];
  const wet = (depth ** 2 - Math.max(0, depth - CROWN) ** 2) / (2 * STREET.crossSlope);
  steps.push(h(
    'li',
    null,
    paragraph('The speed on the road is its flow divided by the part of the cross-section that’s under water, ', `${threeDigits(wet)}${NB}m² on each side:`),
    formula([v('V'), ` = ${threeDigits((speed * wet))} ÷ ${threeDigits(wet)}`], [`= ${speedName(speed)}`]),
  ));
  return steps;
}

function stormsTable(outcomes: readonly StormOutcome[], pipe: Pipe): HTMLElement {
  // One unit for all the storms, or the numbers could not be compared.
  const cubic = outcomes.some(({ peak }) => peak.flow >= 10 * CUBIC);
  const inUnit = (flow: number): string => threeDigits(cubic ? flow / 1000 : flow);
  const unit = cubic ? 'm³/s' : 'L/s';
  return h(
    'table',
    { class: 'marks' },
    h('caption', null, ...unbroken(`Each storm on this street. The ${sizeName(pipe.size)} pipe takes up to ${flowName(capacity(pipe))} on a ${slopeName(pipe.slope)} slope.`)),
    h('thead', null, h('tr', null, ...['Storm, years', `Sends, ${unit}`, `On the street, ${unit}`, 'Depth, cm'].map((title) => h('th', { scope: 'col' }, title)))),
    h('tbody', null, ...outcomes.map(({ peak, street, water }) => h(
      'tr',
      null,
      h('th', { scope: 'row' }, String(peak.years)),
      h('td', null, inUnit(peak.flow)),
      h('td', null, street === 0 ? '0' : inUnit(street)),
      h('td', null, street === 0 ? '0' : water ? numeral(water.depth * 100) : `over ${DEEPEST * 100}`),
    ))),
  );
}

export function explain(container: HTMLElement, {
  outcome, outcomes, pipe, hectares, surface, station,
}: {
  outcome: StormOutcome;
  outcomes: readonly StormOutcome[];
  pipe: Pipe;
  hectares: number;
  surface: Surface;
  station: Station;
}): void {
  container.replaceChildren(
    h('ol', { class: 'steps' }, flowStep(outcome, hectares, surface, station), pipeStep(pipe), ...streetSteps(outcome)),
    h('div', { class: 'marks-block' }, stormsTable(outcomes, pipe)),
  );
}
