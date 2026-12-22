// Every sentence of the rain garden tool that depends on the numbers.
import { LONGEST, SHORTEST } from '../shared/lengths';
import {
  digits, numeral, problem, readNumber, threeDigits,
} from '../shared/numbers';
import type { Reading } from '../shared/numbers';
import {
  NB, hardestName, millimetres, percent, sideName, waitName,
} from '../shared/words';
import { BARREL_LITRES, sidesOf } from './garden';
import { hoursToSoak } from './size';
import type { Dip, Roof, Size } from './size';
import { SLOW, SOAK } from './soils';

/** What the page says about one storm. */
export interface Answer {
  years: number;
  roof: Roof;
  dip: Dip;
  size: Size;
}

/** Square metres in one of each unit, and metres in the length that goes with it. */
export const UNITS = {
  m2: { label: 'm²', metres: 1, length: 1 },
  ft2: { label: 'ft²', metres: 0.092_903_04, length: 0.3048 },
} as const;
export type Unit = keyof typeof UNITS;

// ---------------------------------------------------------------- amounts
/** An area given in m²: "8.3 m²", "21 m²", "226 ft²", "5,630 m²" */
export function areaName(area: number, unit: Unit): string {
  const { metres, label } = UNITS[unit];
  const value = area / metres;
  let count = 3;
  if (value < 99.5) count = value < 0.95 ? 1 : 2;
  return `${digits(value, count)}${NB}${label}`;
}

/** A length on the ground given in metres: "4.6 m", "15 ft" */
export function lengthName(metres: number, unit: Unit): string {
  if (unit === 'm2') return sideName(metres);
  const feet = metres / UNITS.ft2.length;
  return `${numeral(feet, feet < 9.95 ? 1 : 0)}${NB}ft`;
}

/** "3,590 litres" */
export const litresName = (litres: number): string => `${threeDigits(litres)}${NB}litres`;

/** "15 mm an hour" */
export const soakName = (soak: number): string => `${digits(soak, 3)}${NB}mm an hour`;

const barrelsIn = ({ barrels }: Roof): number => Math.round(barrels / BARREL_LITRES);

// ---------------------------------------------------------------- the answer
/** The answer in one line. */
export function headline({ size: { area, rain } }: Answer, unit: Unit): string {
  if (area === 0) return 'No garden needed';
  if (area === Infinity) return 'No garden is big enough';
  return `${rain.minutes === LONGEST ? 'At least' : 'About'} ${areaName(area, unit)} of rain garden`;
}

/** A parking spot in Toronto, in m². */
const SPOT = 5.6 * 2.6;
const PARTS: readonly (readonly [number, string])[] = [
  [0.1, 'a tenth of a parking spot'], [0.2, 'a fifth of a parking spot'], [1 / 3, 'a third of a parking spot'], [0.5, 'half a parking spot'],
  [2 / 3, 'two thirds of a parking spot'], [0.8, 'most of a parking spot'], [1, 'one parking spot'],
];

/** Something to picture, and how long its sides are. */
export function pictureSentence({ size: { area }, dip }: Answer, unit: Unit): string {
  const spots = area / SPOT;
  let picture = 'a small corner of a parking spot';
  if (spots > 1.1) picture = `about ${numeral(spots, spots < 9.95 ? 1 : 0)} parking spots`;
  else if (spots > 0.07) {
    const [, part] = PARTS.reduce((best, each) => (Math.abs(Math.log(each[0] / spots)) < Math.abs(Math.log(best[0] / spots)) ? each : best));
    picture = `about ${part}`;
  }
  const { bottom, rim } = sidesOf(area, dip);
  return `that’s ${picture}. If it’s square, its bottom is ${lengthName(bottom, unit)} on each side, and with the sloping edges it’s ${lengthName(rim, unit)}.`;
}

/** The rain that needs the most garden. */
export function rainSentence({ years, dip, size: { rain: { minutes, depth }, soaked, area } }: Answer): string {
  const hardest = hardestName(minutes, years);
  if (area === Infinity) {
    return `${hardest} ${minutes === 60 ? 'brings' : 'bring'} ${millimetres(depth, 0)} of rain to the garden itself. It holds ${millimetres(dip.depth, 0)} and soaks up ${millimetres(soaked, soaked < 0.95 ? 1 : 0)} in that time, so it’s full before the roof adds a drop. Make it deeper, or pick a smaller storm.`;
  }
  const what = `${hardest}, with ${millimetres(depth, 0)} of rain.`;
  if (minutes === SHORTEST) return `${what} Longer rain is gentler, and the soil keeps up with it better.`;
  if (minutes === LONGEST) return `${what} This soil is so slow that longer rain would need even more garden, but ECCC’s data stops there. Take the answer as the least it needs.`;
  return `${what} Shorter rain is harder but brings less. Longer rain brings more, but more of it soaks in while it falls.`;
}

/** "5%", "less than 1%" */
const wholePercent = (share: number): string => (share < 0.01 ? 'less than 1%' : `${numeral(share * 100, 0)}%`);

/** What comes off the roof, and what the barrels do about it. `bare` is the garden without them, in m². */
export function waterSentence({ years, roof, size: { shed, full, area } }: Answer, bare: number): string {
  const count = barrelsIn(roof);
  if (area === 0) return `${hardestName(LONGEST, years)} bring ${litresName(shed)} off the roof. ${count === 1 ? 'A barrel that starts empty holds' : 'Barrels that start empty hold'} ${litresName(roof.barrels)}.`;
  const off = `The roof sheds ${litresName(shed)} of it`;
  if (count === 0) {
    const barrels = shed / BARREL_LITRES;
    if (barrels < 0.95) return `${off}, less than one rain barrel holds.`;
    const held = numeral(barrels, barrels < 9.95 ? 1 : 0);
    return `${off}, about as much as ${held === '1' ? 'one rain barrel holds' : `${held} rain barrels hold`}.`;
  }
  const smaller = 1 - area / bare;
  return `${off}. ${count === 1 ? 'A barrel that starts empty is' : 'Barrels that start empty are'} full after ${waitName(full)}, and ${count === 1 ? 'makes' : 'make'} the garden ${smaller < 0.1 && smaller >= 0.01 ? 'only ' : ''}${wholePercent(smaller)} smaller.`;
}

/** Hours that water may stand in a garden after the rain, by the Toronto region's guide. */
const LONGEST_WET = 24;

export function drySentence({ depth, soak }: Dip): string {
  const hours = hoursToSoak({ depth, soak });
  const when = waitName(hours * 60);
  if (hours <= LONGEST_WET) return `About ${when} after the rain stops. The Toronto region’s guide allows up to a day, because mosquitoes take longer than that to breed.`;
  const deepest = Math.floor(soak * LONGEST_WET) / 10;
  return `Not until about ${when} after the rain stops. The Toronto region’s guide allows a day at most, because mosquitoes take longer than that to breed. In this soil that means a dip of ${numeral(deepest)}${NB}cm or less.`;
}

export const soilSentence = ({ soak }: Dip): string => (soak >= SLOW
  ? `Yes. From ${SLOW}${NB}mm an hour up, the Toronto region’s guide lets a rain garden drain through its bottom alone.`
  : `Not on its own. Below ${SLOW}${NB}mm an hour, the Toronto region’s guide wants a drain pipe under the garden. Better soil on top doesn’t change that: once it’s soaked, the ground below sets the pace.`);

/** The next storm to think about: a 100-year storm, or 200 years for a garden that takes that one. Null when ECCC has none rarer. */
export const biggerThan = (years: number): number | null => {
  if (years < 100) return 100;
  return years < 200 ? 200 : null;
};

/** What runs over the edge in a rarer storm. */
export function overflowSentence(years: number | null, { spill, shed }: { spill: number; shed: number } = { spill: 0, shed: 0 }): string {
  const path = 'Lay a path of stones for it, away from every house.';
  if (years === null) return `This is the rarest storm in ECCC’s tables. A rarer one can still come, and part of its water will run over the edge. ${path}`;
  const [over, all] = [digits(spill, 2), digits(Math.max(spill, shed), 2)];
  return `In a ${years}-year storm, about ${over} of the roof’s ${all}${NB}litres run over the edge. ${path}`;
}

/** Victoria's rule, for a check. */
export function thumbSentence({ roof, size: { area } }: Answer): string {
  const share = area / roof.area;
  return `Victoria’s is at least 20% of the roof, depending on the soil. This garden is ${share > 1 ? 'bigger than the roof itself' : percent(share)}.`;
}

/** How far off the answer may be: from the rain alone, and with soil that soaks up half as much. */
export function rangeSentence([low, high]: readonly [number, number], years: number, slow: number, unit: Unit): string {
  const from = low === 0 ? 'nothing' : areaName(low, unit);
  const range = high === Infinity
    ? `from ${from} to more than any garden can take`
    : `anywhere from ${low === 0 ? from : from.replace(`${NB}${UNITS[unit].label}`, '')} to ${areaName(high, unit)}`;
  const soil = slow === Infinity ? 'no garden is big enough' : `it has to be ${areaName(slow, unit)}`;
  return `With ${years} years of data, the rain alone makes it ${range}. And if your soil soaks up only half as much, ${soil}.`;
}

// ---------------------------------------------------------------- what is typed
/** m² of roof that one garden takes: from a shed to the most that the Toronto region's guide sends to one. */
export const ROOF = { least: 2, most: 8000 } as const;

export function readRoof(text: string, unit: Unit): Reading {
  const typed = readNumber(text, /\s*(m2|m²|square metres|ft2|ft²|sq\.? ?ft|square feet)\.?$/i);
  if (!typed.ok) return problem(typed.empty ? 'Type how big the roof is.' : 'That isn’t an area. Try something like 120.');
  const { metres, label } = UNITS[unit];
  const area = typed.value * metres;
  if (area < ROOF.least * 0.999) return problem(`Type a roof of at least ${numeral(Math.ceil(ROOF.least / metres), 0)}${NB}${label}.`);
  if (area > ROOF.most * 1.001) return problem(`That’s too much roof for one garden. The Toronto region’s guide stops at ${digits(ROOF.most / metres, 2)}${NB}${label}.`);
  return typed;
}

/** cm that the garden may be deep. The guide advises against more, for safety. */
export const DEEP = { least: 5, most: 45 } as const;

export function readDeep(text: string): Reading {
  const typed = readNumber(text, /\s*cm\.?$/i);
  if (!typed.ok) return problem(typed.empty ? 'Type how deep the garden is.' : 'That isn’t a depth. Try something like 15.');
  if (typed.value < DEEP.least || typed.value > DEEP.most) return problem(`Type a depth from ${DEEP.least} to ${DEEP.most}${NB}cm.`);
  return typed;
}

export function readSoak(text: string): Reading {
  const typed = readNumber(text, /\s*mm(\/h| an hour)?\.?$/i);
  if (!typed.ok) return problem(typed.empty ? 'Type how fast the soil soaks up water.' : 'That isn’t a number of millimetres. Try something like 15.');
  if (typed.value < SOAK.least || typed.value > SOAK.most) return problem(`Type from ${SOAK.least} to ${SOAK.most}${NB}mm an hour.`);
  return typed;
}
