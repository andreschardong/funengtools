// "How it's worked out": what comes off the roof, what a square metre of garden can take, and how many of them that makes, with this
// roof's own numbers.
import { h, unbroken } from '../shared/dom';
import type { Child } from '../shared/dom';
import { LONGEST, SHORTEST } from '../shared/lengths';
import { digits, numeral, threeDigits } from '../shared/numbers';
import type { Station } from '../shared/stations';
import {
  NB, hardestName, rainName, waitName,
} from '../shared/words';
import { formula } from '../shared/working';
import { BARREL_LITRES, EDGE_SLOPE, sidesOf } from './garden';
import { hoursToSoak } from './size';
import type { Size } from './size';
import {
  UNITS, areaName, lengthName, litresName,
} from './words';
import type { Answer, Unit } from './words';

export interface Working {
  answer: Answer;
  unit: Unit;
  station: Station;
  /** The garden for rain of one length. */
  sizeAt: (minutes: number) => Size;
}

const paragraph = (...parts: Child[]): HTMLElement => h('p', null, ...parts.flatMap((part) => (typeof part === 'string' ? unbroken(part) : [part])));
const step = (...parts: Child[]): HTMLElement => h('li', null, ...parts);
/** "161.8", or "−0.6" with a real minus sign */
const signed = (value: number): string => (value <= -0.05 ? `−${numeral(-value)}` : numeral(Math.max(0, value)));

function roofStep({ answer: { years, roof, size: { rain, shed } }, unit, station }: Working): HTMLElement {
  return step(
    unit === 'ft2' && paragraph(`${areaName(roof.area, 'ft2')} of roof is ${numeral(roof.area)}${NB}m². `),
    paragraph(`Each millimetre of rain puts a litre on each square metre of roof, as seen from above. At ${station.name}, the ${hardestName(rain.minutes, years).slice('The '.length)} ${rain.minutes === 60 ? 'brings' : 'bring'} ${numeral(rain.depth, 2)}${NB}mm, so this comes off the roof:`),
    formula([`${numeral(roof.area)} × ${numeral(rain.depth, 2)}`], [`= ${litresName(shed)}`]),
  );
}

function barrelStep({ answer: { roof, size: { shed, kept, full } } }: Working): HTMLElement {
  const count = Math.round(roof.barrels / BARREL_LITRES);
  if (shed <= kept) return step(paragraph(`${count === 1 ? 'The barrel holds' : `The ${count} barrels hold`} ${litresName(roof.barrels)}, so nothing is left for a garden. Shorter rain brings less.`));
  return step(
    paragraph(`${count === 1 ? 'The barrel takes' : `The ${count} barrels take`} the first ${litresName(kept)}. ${count === 1 ? 'It’s' : 'They’re'} full after ${waitName(full)}, and this is left for the garden:`),
    formula([`${threeDigits(shed)} − ${threeDigits(kept)}`], [`= ${litresName(shed - kept)}`]),
  );
}

function takesStep({ answer: { roof, dip, size: { rain, soaked, takes, full } } }: Working): HTMLElement {
  // Soil that is faster than the rain waits for water until the barrels are full.
  const idle = (dip.soak * rain.minutes) / 60 - soaked > 0.05;
  return step(
    paragraph(`Now one square metre of garden. The dip holds ${numeral(dip.depth, 0)}${NB}mm, and the soil soaks up more in the ${numeral(rain.minutes, 0)} minutes that it rains:`),
    formula([`${digits(dip.soak, 3)} × ${numeral(rain.minutes, 0)} ÷ 60`], [`= ${numeral((dip.soak * rain.minutes) / 60)}${NB}mm`]),
    idle && paragraph(`But for the first ${waitName(full)}, until the ${roof.barrels > BARREL_LITRES ? 'barrels are' : 'barrel is'} full, there’s only the garden’s own rain to soak up. That leaves ${numeral(soaked)}${NB}mm.`),
    paragraph(`The garden’s own rain takes some of that room, so each square metre can take this much from the roof:`),
    formula([`${numeral(dip.depth, 0)} + ${numeral(soaked)}`], [`− ${numeral(rain.depth)}`], [`= ${signed(takes)}${NB}mm`]),
    takes > 0
      ? paragraph(`On one square metre that’s ${numeral(takes)}${NB}litres.`)
      : paragraph('That’s nothing at all. The garden is full of its own rain, however big it is.'),
  );
}

function areaSteps({ answer: { dip, size: { shed, kept, takes, area } }, unit }: Working): HTMLElement[] {
  const { bottom, edge, rim } = sidesOf(area, dip);
  return [
    step(
      paragraph('Divide the two, and that’s the level bottom of the garden:'),
      formula([`${threeDigits(shed - kept)} ÷ ${numeral(takes)}`], [`= ${threeDigits(area)}${NB}m²`], ...(unit === 'ft2' ? [[`or ${areaName(area, 'ft2')}`]] : [])),
    ),
    step(paragraph(`The edges go down gently, ${EDGE_SLOPE}${NB}cm along for each cm down. That adds ${numeral(edge * 100, 0)}${NB}cm on every side, so a square garden of ${lengthName(bottom, unit)} gets ${lengthName(rim, unit)} wide. The water over the edges and in the loose soil isn’t counted. It’s a bit to spare.`)),
    step(
      paragraph('After the rain the soil goes on soaking up what’s left in the dip:'),
      formula([`${numeral(dip.depth, 0)} ÷ ${digits(dip.soak, 3)}`], [`= ${numeral(hoursToSoak(dip))}${NB}hours`]),
    ),
  ];
}

/** ECCC's own durations from the shortest rain that the page tries. The one that needs the most garden joins them. */
const LENGTHS = [10, 15, 30, 60, 120, 360, 720, 1440];

function rainTable({ answer: { years, size: worst }, unit, sizeAt }: Working): HTMLElement {
  const lengths = [...new Set([...LENGTHS, worst.rain.minutes])].sort((a, b) => a - b);
  const garden = (area: number): string => {
    if (area === 0) return '0';
    return area === Infinity ? 'none' : threeDigits(area / UNITS[unit].metres);
  };
  return h(
    'table',
    { class: 'marks' },
    h('caption', null, ...unbroken(`The ${years}-year storm, for rain of different lengths. The one that needs the most garden counts.`)),
    h('thead', null, h('tr', null, ...['Rain', 'Falls, mm', 'To the garden, L', `Garden, ${UNITS[unit].label}`].map((title) => h('th', { scope: 'col' }, title)))),
    h('tbody', null, ...lengths.map((minutes) => {
      const size = minutes === worst.rain.minutes ? worst : sizeAt(minutes);
      const left = size.shed - size.kept;
      return h(
        'tr',
        minutes === worst.rain.minutes ? { class: 'is-worst' } : null,
        h('th', { scope: 'row' }, rainName(minutes).replace('minutes', 'min').replace(/hours?/, 'h')),
        h('td', null, numeral(size.rain.depth)),
        h('td', null, left === 0 ? '0' : threeDigits(left)),
        h('td', null, garden(size.area)),
      );
    })),
  );
}

export function explain(container: HTMLElement, working: Working): void {
  const { roof, size: { area, rain } } = working.answer;
  const steps = [roofStep(working)];
  if (roof.barrels > 0) steps.push(barrelStep(working));
  if (area > 0) {
    steps.push(takesStep(working));
    if (area < Infinity) {
      steps.push(...areaSteps(working));
      steps.push(step(paragraph(rain.minutes === LONGEST
        ? `The page tries every length of rain from ${SHORTEST} minutes to a day, and the longest needs the most garden. The table shows some of the others.`
        : `The page tries every length of rain from ${SHORTEST} minutes to a day. This one needs the most garden, as the table shows.`)));
    }
  }
  container.replaceChildren(h('ol', { class: 'steps' }, ...steps), h('div', { class: 'marks-block' }, rainTable(working)));
}
