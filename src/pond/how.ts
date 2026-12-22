// "How it's worked out": what may leave, what comes in, and the room for the difference, with this site's own numbers.
import { h, unbroken } from '../shared/dom';
import type { Child } from '../shared/dom';
import { LONGEST, SHORTEST } from '../shared/lengths';
import { digits, numeral, threeDigits } from '../shared/numbers';
import { raiseFor, raised } from '../shared/runoff';
import type { Station } from '../shared/stations';
import {
  NB, depthName, flowName, hardestName, rainName, sideName,
} from '../shared/words';
import { formula, v } from '../shared/working';
import type { Answer, Held } from './answer';
import { HOLDINGS, LOT_SLOPE } from './kinds';
import { FIELD, quickVolume, roomIn } from './need';
import type { Rain, Release } from './need';
import { PLATE } from './outlet';
import { volumeOf } from './storage';
import { puddleCount, volumeName } from './words';

/** What the visitor asked, and the station's curve for any length of rain. */
export interface Working {
  answer: Answer;
  release: Release;
  hectares: number;
  /** "townhouses", or null for a site with several surfaces. */
  surface: string | null;
  /** The runoff coefficient as typed, before the extra for a rare storm. */
  coefficient: number;
  station: Station;
  rainAt: (minutes: number) => Rain;
  /** The hardest rain of the shortest length in a storm of so many years. */
  fieldRain: (years: number) => Pick<Rain, 'intensity'>;
}

const paragraph = (...parts: Child[]): HTMLElement => h('p', null, ...parts.flatMap((part) => (typeof part === 'string' ? unbroken(part) : [part])));
const sub = (letter: string, name: string): HTMLElement => h('span', { class: 'nowrap' }, v(letter), h('sub', null, name));
const step = (...parts: Child[]): HTMLElement => h('li', null, ...parts);
const squareMetres = (area: number): string => `${threeDigits(area)}${NB}m²`;

function leaveStep({
  answer: { need }, release, hectares, station, fieldRain,
}: Working): HTMLElement {
  if (release.kind === 'flow') return step(paragraph(`You set what may leave: ${flowName(need.release)}.`));
  if (release.kind === 'rate') {
    return step(
      paragraph('You set what may leave for each hectare. For the whole site that’s:'),
      formula([sub('Q', 'out'), ` = ${threeDigits(release.flow)} × ${numeral(hectares, 4)}`], [`= ${flowName(need.release)}`]),
    );
  }
  const years = release.kind === 'field2' ? 2 : need.years;
  const extra = raiseFor(years);
  const { intensity } = fieldRain(years);
  const share = raised(FIELD, years);
  return step(
    paragraph(
      `What may leave is what this land sent off as a field. A field lets ${FIELD} of the rain run off`,
      extra > 1 ? `, and ${numeral((extra - 1) * 100, 0)}% more in a storm this rare. ` : '. ',
      `At ${station.name}, the hardest ${SHORTEST} minutes in ${years} years on average fall at ${threeDigits(intensity)}${NB}mm/h. The rational method turns the share `,
      v('C'), ', the rain ', v('i'), ' and the area ', v('A'), ' in hectares into a flow:',
    ),
    formula(
      [sub('Q', 'out'), ' = 2.78 × ', v('C'), ' × ', v('i'), ' × ', v('A')],
      [`= 2.78 × ${numeral(share, 4)}`],
      [`× ${threeDigits(intensity)} × ${numeral(hectares, 4)}`],
      [`= ${flowName(need.release)}`],
    ),
  );
}

function arriveStep({ answer: { need, held }, hectares, surface, coefficient, rainAt }: Working): HTMLElement {
  const extra = raiseFor(need.years);
  const { minutes, intensity, inflow } = held?.rain ?? rainAt(SHORTEST);
  return step(
    paragraph(
      `${surface === null ? 'Mixed ground' : `Ground with ${surface}`} lets ${numeral(coefficient, 2)} of the rain run off`,
      extra > 1 ? `, and ${numeral((extra - 1) * 100, 0)}% more in a storm this rare${coefficient * extra > 1 ? ', but never more than all of it' : ''}. ` : '. ',
      `${hardestName(minutes, need.years)} ${minutes === 60 ? 'falls' : 'fall'} at ${threeDigits(intensity)}${NB}mm/h, so this comes in:`,
    ),
    formula(
      [sub('Q', 'in'), ` = 2.78 × ${threeDigits(need.coefficient)}`],
      [`× ${threeDigits(intensity)} × ${numeral(hectares, 4)}`],
      [`= ${flowName(inflow)}`],
    ),
    surface === null && paragraph('To weigh the surfaces of your site against each other, add them up in ', h('a', { href: '/how-much-water-runs-off/' }, 'How much water runs off?'), ' It passes the total on to this page.'),
  );
}

/** Flows in the working are in litres a second, whatever their size, because the volume is worked out from them. */
const litres = (flow: number): string => digits(flow, 4);

function roomSteps({ answer: { kind, need, shape } }: Working, { rain, room }: Held): HTMLElement[] {
  const quick = quickVolume(rain.inflow, need.release, rain.minutes);
  const rule = formula(
    [v('V'), ' = (', sub('Q', 'in'), ' − ', sub('Q', 'out'), ')'],
    ['× ', v('t'), ' × 60 ÷ 1,000'],
    [`= (${litres(rain.inflow)} − ${litres(need.release)})`],
    [`× ${numeral(rain.minutes, 0)} × 60 ÷ 1,000`],
    [`= ${volumeName(quick)}`],
  );
  const lead = paragraph(`If the outlet let out all it may from the first minute, the rest would have to wait. That’s the quick rule, for the ${numeral(rain.minutes, 0)} minutes `, v('t'), ' that it rains:');
  if (shape.steady) {
    return [step(
      lead,
      rule,
      paragraph(`On a parking lot that’s close to the truth. The hole is ${depthName(HOLDINGS.lot.below)} under the asphalt, so the first shallow puddle already pushes it to nearly its full flow.`),
    )];
  }
  const { name } = HOLDINGS[kind];
  return [
    step(lead, rule),
    step(
      paragraph(`But a hole lets out less while the water over it is low. At a quarter of the depth it’s only half as much. With `, v('h'), ` for the depth so far, in metres:`),
      formula([v('q'), ' = ', sub('Q', 'out'), ` × √(`, v('h'), ` ÷ ${numeral(room.depth, 2)})`]),
      paragraph(`So the ${name} fills faster than the quick rule says. The page adds up the time that the water takes for every slice of depth, and finds the ${name} that’s just full when the rain stops:`),
      formula([v('V'), ` = ${volumeName(room.volume)}`]),
    ),
  ];
}

function sizeStep({ answer: { kind, shape } }: Working, { room, footprint }: Held): HTMLElement {
  const deep = numeral(room.depth, 2);
  if (kind === 'lot') {
    const side = footprint.width;
    const each = (side ** 2 * room.depth) / 3;
    const puddles = puddleCount(footprint.count);
    return step(
      paragraph(`Around each catch basin the asphalt drops ${numeral(LOT_SLOPE * 100)} cm for each metre, from all four sides. ${depthName(room.depth)} of water there reaches ${sideName(side / 2)} out each way, and a puddle holds a third of its width times its length times its depth:`),
      formula([`${numeral(side)} × ${numeral(side)} × ${deep} ÷ 3`], [`= ${volumeName(each)}`]),
      paragraph(`${volumeName(room.volume)} ÷ ${volumeName(each)} is ${numeral(footprint.count)}, so ${puddles === 1 ? 'one puddle holds it' : `it takes ${numeral(puddles, 0)} puddles`}.`),
    );
  }
  if (kind === 'tank') {
    return step(paragraph('The walls are straight, so the floor is the volume divided by the depth:'), formula([`${threeDigits(room.volume)} ÷ ${deep}`], [`= ${squareMetres(room.volume / room.depth)}`], [`or ${numeral(room.bottom)} × ${numeral(room.bottom)}${NB}m`]));
  }
  const { slope, length } = shape;
  const at = (height: number): readonly [number, number] => [length * room.bottom + 2 * slope * height, room.bottom + 2 * slope * height];
  const [low, middle, high] = [at(0), at(room.depth / 2), at(room.depth)];
  const area = ([long, wide]: readonly [number, number]): number => long * wide;
  return step(
    paragraph(
      `The sides go out ${slope} m for each metre up`,
      room.bottom > 0
        ? `, and the bottom is ${length === 3 ? 'three' : length} times as long as it’s wide. The bottom that fits is ${numeral(low[0])} by ${numeral(low[1])}${NB}m, and the water’s surface is ${numeral(high[0])} by ${numeral(high[1])}${NB}m.`
        : `. They meet in a point ${depthName(room.depth)} down, because this pond holds so little. The water’s surface is ${numeral(high[0])} by ${numeral(high[1])}${NB}m.`,
      ' To check that, take the areas at the bottom, halfway up and at the top:',
    ),
    formula(
      [v('V'), ` = ${deep} ÷ 6`],
      [`× (${threeDigits(area(low))} + 4 × ${threeDigits(area(middle))}`],
      [`+ ${threeDigits(area(high))})`],
      [`= ${volumeName(volumeOf({ depth: room.depth, slope, length }, room.bottom))}`],
    ),
  );
}

function holeStep({ answer: { need, kind } }: Working, { head, hole }: Held): HTMLElement {
  const area = (Math.PI / 4) * (hole / 1000) ** 2;
  return step(
    paragraph(
      'A hole cut in a plate lets out this much, from its area ', sub('A', '0'), ' and the water ', v('H'),
      ` over its middle${kind === 'lot' ? `, here ${numeral(head, 2)}${NB}m,` : ''} when it’s full:`,
    ),
    formula([sub('Q', 'out'), ` = ${PLATE} × `, sub('A', '0')], ['× √(2 × 9.81 × ', v('H'), ')']),
    paragraph('Turned around, with the flow in m³/s, that gives the area:'),
    formula(
      [sub('A', '0'), ` = ${threeDigits(need.release / 1000)}`],
      [`÷ (${PLATE} × √(2 × 9.81 × ${numeral(head, 2)}))`],
      [`= ${digits(area, 3)}${NB}m²`],
    ),
    paragraph(`A round hole of ${digits(hole, 3)}${NB}mm has that area.`),
  );
}

/** ECCC's own durations from the shortest rain that the page tries, and the one that needs the most room. */
const LENGTHS = [10, 15, 30, 60, 120, 360, 720, 1440];

function rainTable({ answer: { need, shape, kind }, rainAt }: Working, { rain: worst }: Held): HTMLElement {
  const lengths = [...new Set([...LENGTHS, worst.minutes])].sort((a, b) => a - b);
  const rows = lengths.map((minutes) => {
    const rain = minutes === worst.minutes ? worst : rainAt(minutes);
    return { rain, room: roomIn(rain, need.release, shape), quick: quickVolume(rain.inflow, need.release, minutes) };
  });
  const amount = (volume: number): string => (volume === 0 ? '0' : threeDigits(volume));
  const titles = ['Rain', 'Comes in, L/s', 'Quick rule, m³', ...(shape.steady ? [] : [`This ${HOLDINGS[kind].name}, m³`])];
  return h(
    'table',
    { class: 'marks' },
    h('caption', null, ...unbroken(`The ${need.years}-year storm, for rain of different lengths. The one that needs the most room counts.`)),
    h('thead', null, h('tr', null, ...titles.map((title) => h('th', { scope: 'col' }, title)))),
    h('tbody', null, ...rows.map(({ rain, room, quick }) => h(
      'tr',
      rain.minutes === worst.minutes ? { class: 'is-worst' } : null,
      h('th', { scope: 'row' }, rainName(rain.minutes).replace('minutes', 'min').replace(/hours?/, 'h')),
      h('td', null, threeDigits(rain.inflow)),
      h('td', null, amount(quick)),
      !shape.steady && h('td', null, amount(room?.volume ?? 0)),
    ))),
  );
}

export function explain(container: HTMLElement, working: Working): void {
  const { held } = working.answer;
  const steps = [leaveStep(working), arriveStep(working)];
  if (!held) {
    container.replaceChildren(h('ol', { class: 'steps' }, ...steps, step(paragraph(`That’s the most it ever sends, because rain of more than ${SHORTEST} minutes is gentler. All of it may leave, so nothing has to wait.`))));
    return;
  }
  steps.push(...roomSteps(working, held));
  steps.push(step(paragraph(held.rain.minutes === LONGEST
    ? `The page tries every length of rain from ${SHORTEST} minutes to a day, and the longest needs the most room. The table shows some of the others.`
    : `The page tries every length of rain from ${SHORTEST} minutes to a day. This one needs the most room, as the table shows.`)));
  steps.push(sizeStep(working, held), holeStep(working, held));
  container.replaceChildren(h('ol', { class: 'steps' }, ...steps), h('div', { class: 'marks-block' }, rainTable(working, held)));
}
