// "How it's worked out": Manning's formula with this pipe's own numbers in it.
import { h, unbroken } from '../shared/dom';
import type { Child } from '../shared/dom';
import { digits, numeral, threeDigits } from '../shared/numbers';
import { NB, flowName, percent } from '../shared/words';
import { formula, v } from '../shared/working';
import type { Fill, Pipe } from './manning';
import { capacity, fullSpeed } from './manning';
import { sizeName, slopeName, speedName } from './words';

const paragraph = (...parts: Child[]): HTMLElement => h('p', null, ...parts.flatMap((part) => (typeof part === 'string' ? unbroken(part) : [part])));
const four = (value: number): string => digits(value, 4);
const raised = (exponent: string): HTMLElement => h('sup', null, exponent);
const full = (): HTMLElement => h('span', { class: 'nowrap' }, v('Q'), h('sub', null, 'full'));
const theta = (): HTMLElement => v('θ');

const capacityStep = (pipe: Pipe): HTMLElement => h(
  'li',
  null,
  paragraph('Manning’s formula gives what a pipe carries when it’s just full, from its inside diameter ', v('D'), ' in metres, its slope ', v('S'), ' and the roughness ', v('n'), ' of its wall. For a round pipe it comes down to this, in cubic metres a second:'),
  formula(
    [full(), ' = 0.3117 ÷ ', v('n'), ' × ', v('D'), raised('8/3'), ' × √', v('S')],
    [`= 0.3117 ÷ ${pipe.roughness} × ${pipe.size / 1000}`, raised('8/3')],
    [`× √${numeral(pipe.slope / 100, 6)}`],
    [`= ${digits(capacity(pipe) / 1000, 3)}${NB}m³/s`],
  ),
);

function sizeStep(pipe: Pipe, flow: number, smallest: number | null, below: number | null): HTMLElement {
  if (smallest === null) return h('li', null, paragraph(`No standard size in the list carries ${flowName(flow)} on this slope.`));
  const parts: string[] = [];
  if (pipe.size !== smallest) parts.push(`The smallest standard size that carries ${flowName(flow)} is ${sizeName(smallest)}.`);
  else {
    parts.push(`That’s at least the ${flowName(flow)} that has to go through.`);
    parts.push(below === null ? 'There is no smaller size in the list.' : `The next size down, ${sizeName(below)}, carries only ${flowName(capacity({ ...pipe, size: below }))}.`);
  }
  return h('li', null, paragraph(parts.join(' ')));
}

function levelSteps(pipe: Pipe, flow: number, water: Fill): HTMLElement[] {
  const { angle, depth, speed } = water;
  const share = flow / capacity(pipe);
  const diameter = pipe.size / 1000;
  const wet = (diameter ** 2 / 8) * (angle - Math.sin(angle));
  return [
    h(
      'li',
      null,
      paragraph(`This flow is ${percent(share).replace('over 99%', 'nearly all')} of what the full pipe carries. In a round pipe, that share depends only on how much of the wall is wet. As an angle at the centre, it’s the `, theta(), ' that solves this:'),
      formula(
        [v('Q'), ' ÷ ', full(), ' = (', theta(), ' − sin ', theta(), ')', raised('5/3')],
        ['÷ (2π ', theta(), raised('2/3'), ')'],
        [`= ${threeDigits(share)}`],
      ),
      formula([theta(), ` = ${four(angle)} radians, or ${numeral((angle * 180) / Math.PI, 0)}°`]),
    ),
    h(
      'li',
      null,
      paragraph('That angle gives the depth ', v('d'), ' of the water, and the speed ', v('V'), ' from the part of the opening ', v('A'), ' that it fills.'),
      formula([v('d'), ' = ', v('D'), ' ÷ 2 × (1 − cos(', theta(), ' ÷ 2))'], [`= ${numeral(depth, 0)}${NB}mm`]),
      formula([v('A'), ' = ', v('D'), raised('2'), ' ÷ 8 × (', theta(), ' − sin ', theta(), ')'], [`= ${threeDigits(wet)}${NB}m²`]),
      formula([v('V'), ' = ', v('Q'), ' ÷ ', v('A')], [`= ${speedName(speed)}`]),
      paragraph('A round pipe carries its full flow when it’s 82% deep. Above that, the extra wall slows the water more than the extra room helps.'),
    ),
  ];
}

function sizesTable(pipes: readonly { pipe: Pipe; water: Fill | null }[]): HTMLElement {
  const [first] = pipes;
  // One unit for all the sizes, or the numbers could not be compared.
  const cubic = pipes.some(({ pipe }) => capacity(pipe) >= 9999.5);
  return h(
    'table',
    { class: 'marks' },
    h('caption', null, ...unbroken(first ? `Each size on a ${slopeName(first.pipe.slope)} slope with n = ${first.pipe.roughness}` : '')),
    h('thead', null, h('tr', null, ...['Size, mm', cubic ? 'Carries full, m³/s' : 'Carries full, L/s', 'Speed full, m/s', 'This flow fills'].map((title) => h('th', { scope: 'col' }, title)))),
    h('tbody', null, ...pipes.map(({ pipe, water }) => h(
      'tr',
      null,
      h('th', { scope: 'row' }, String(pipe.size)),
      h('td', null, threeDigits(capacity(pipe) / (cubic ? 1000 : 1))),
      h('td', null, fullSpeed(pipe).toFixed(fullSpeed(pipe) < 0.995 ? 2 : 1)),
      h('td', null, water ? percent(water.level) : 'too small'),
    ))),
  );
}

export function explain(container: HTMLElement, {
  pipe, flow, water, smallest, below, around,
}: {
  pipe: Pipe;
  flow: number;
  water: Fill | null;
  smallest: number | null;
  /** The next size down from the smallest that fits. */
  below: number | null;
  around: readonly { pipe: Pipe; water: Fill | null }[];
}): void {
  container.replaceChildren(
    h('ol', { class: 'steps' }, capacityStep(pipe), sizeStep(pipe, flow, smallest, below), ...(water ? levelSteps(pipe, flow, water) : [])),
    h('div', { class: 'marks-block' }, sizesTable(around)),
  );
}
