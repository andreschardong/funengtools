// Every sentence of the pond tool that depends on the numbers.
import { POND_SITE } from '../shared/links';
import {
  numeral, problem, readNumber, threeDigits,
} from '../shared/numbers';
import type { Reading } from '../shared/numbers';
import { UNITS } from '../shared/surfaces';
import type { Unit } from '../shared/surfaces';
import {
  NB, flowName, millimetres, percent, sizeName,
} from '../shared/words';
import type { Answer, Held } from './answer';
import { HOLDINGS, LOT_SLOPE } from './kinds';
import type { Kind } from './kinds';
import { LONGEST, SHORTEST } from './need';
import type { Release } from './need';
import { SMALLEST_HOLE, throughHole } from './outlet';
import { RINK, RINK_AREA } from './rink';

// ---------------------------------------------------------------- amounts
/** "1,690 m³" */
export const volumeName = (volume: number): string => `${threeDigits(volume)}${NB}m³`;

/** A depth: "34 cm", "1.25 m" */
export const depthName = (metres: number): string => (metres < 0.995 ? `${numeral(metres * 100, 0)}${NB}cm` : `${numeral(metres, 2)}${NB}m`);

/** The side of something on the ground: "7.2 m", "58 m" */
export const sideName = (metres: number): string => `${numeral(metres, metres < 9.95 ? 1 : 0)}${NB}m`;

/** Across a hole: "52 mm", "32 cm", "1.4 m" */
export const holeName = (mm: number): string => (mm < 99.5 ? sizeName(Math.round(mm)) : depthName(Number((mm / 1000).toPrecision(2))));

/** "2.4 times", "31 times" */
const times = (ratio: number): string => `${ratio < 9.95 ? numeral(ratio) : threeDigits(Math.round(ratio))}${NB}times`;

/** How long it rains: "53 minutes", "1 hour", "79 minutes", "2 hours", "12.5 hours" */
export function rainName(minutes: number): string {
  if (minutes === 60) return `1${NB}hour`;
  return minutes < 120 ? `${minutes}${NB}minutes` : `${numeral(minutes / 60)}${NB}hours`;
}

/** The most rain of one length in so many years: "The hardest 53 minutes in 100 years on average" */
export const hardestName = (minutes: number, years: number): string => `The hardest ${minutes === 60 ? 'hour' : rainName(minutes)} in ${years}${NB}years on average`;

/** How long the water stays: "1 minute", "52 minutes", "3.5 hours", "2.6 days" */
export function waitName(minutes: number): string {
  if (minutes < 89.5) {
    const whole = Math.max(1, Math.round(minutes));
    if (whole === 60) return `1${NB}hour`;
    return `${whole}${NB}minute${whole === 1 ? '' : 's'}`;
  }
  const hours = minutes / 60;
  if (hours < 47.5) return `${numeral(hours, hours < 9.95 ? 1 : 0)}${NB}hours`;
  const days = hours / 24;
  return `${numeral(days, days < 9.95 ? 1 : 0)}${NB}days`;
}

/** The time since the first drop: "53 min", "2 h 10 min", "1 d 4 h" */
export function clockName(minutes: number): string {
  const whole = Math.floor(minutes);
  if (whole < 60) return `${whole}${NB}min`;
  const [hours, rest] = [Math.floor(whole / 60), whole % 60];
  if (hours < 24) return `${hours}${NB}h${NB}${rest}${NB}min`;
  return `${numeral(Math.floor(hours / 24), 0)}${NB}d${NB}${hours % 24}${NB}h`;
}

// ---------------------------------------------------------------- the answer
/** The answer in one line. */
export function headline({ kind, held }: Answer): string {
  if (!held) return kind === 'lot' ? 'Nothing to hold back' : `No ${HOLDINGS[kind].name} needed`;
  const amount = threeDigits(held.room.volume);
  return `${held.rain.minutes === LONGEST ? 'At least' : 'About'} ${amount}${NB}cubic metre${amount === '1' ? '' : 's'}`;
}

const BATHTUB = 150;

/** Something to picture: how deep the water would stand in a hockey rink, or how many rinks or bathtubs it fills. */
export function pictureSentence({ room: { volume } }: Held): string {
  const depth = volume / RINK_AREA;
  // Less than a centimetre on the ice is no picture.
  if (depth < 0.01) {
    const tubs = (volume * 1000) / BATHTUB;
    if (tubs < 0.95) return `that fills less than one bathtub of ${BATHTUB}${NB}litres.`;
    const count = numeral(tubs, tubs < 9.95 ? 1 : 0);
    return `that fills ${count} bathtub${count === '1' ? '' : 's'} of ${BATHTUB}${NB}litres.`;
  }
  const rinks = depth / RINK.boards;
  if (rinks < 0.95) return `poured into an NHL rink, it would stand ${depthName(depth)} deep.`;
  if (rinks <= 1.05) return 'that fills an NHL rink to the top of its boards.';
  return `that fills ${numeral(rinks, rinks < 9.95 ? 1 : 0)} NHL rinks to the top of their boards.`;
}

/** What the outlet may let out, and what the site would send off without it. */
export function leaveSentence({ need: { release: most, peak }, held }: Answer, release: Release): string {
  const why = {
    field2: ', as much as this land sent off as a field in a 2-year storm.',
    field: ', as much as this land sent off as a field in the same storm.',
    flow: ', as you set it.',
    rate: release.kind === 'rate' ? `, or ${threeDigits(release.flow)}${NB}L/s for each hectare.` : '',
  }[release.kind];
  const may = `${flowName(most)}${why}`;
  return held
    ? `${may} With nothing to hold it back, the site would send off up to ${flowName(peak)}, ${times(peak / most)} as much.`
    : `${may} The site sends off no more than ${flowName(peak)}, so nothing has to wait.`;
}

/** A share of the site: "3.6%", "more than all" */
const shareOfSite = (area: number, hectares: number): string => (area > hectares * 10_000 ? 'more than the whole site' : `${percent(area / (hectares * 10_000))} of the site`);

/** How many puddles hold the water. A last one with less than a twentieth of the others' is not worth counting. */
export const puddleCount = (count: number): number => Math.max(1, Math.ceil(count - 0.05));

/** The ground it takes. */
export function landSentence({ kind, shape, held }: Answer & { held: Held }, hectares: number): string {
  const { room, footprint: { width, length, count, area } } = held;
  const share = shareOfSite(area, hectares);
  if (kind === 'tank') return `If it’s square, it’s ${sideName(width)} by ${sideName(length)} inside. It can lie under a lawn or a parking lot, so it takes none.`;
  if (kind === 'lot') {
    const puddles = puddleCount(count);
    const asphalt = `on asphalt with a ${numeral(LOT_SLOPE * 100)}% slope`;
    const covered = puddles === 1
      ? `One puddle ${sideName(width)} across, ${asphalt}. ${room.depth < shape.depth * 0.98 ? `So little water gets only ${depthName(room.depth)} deep. ` : ''}It covers ${share}`
      : `${numeral(puddles, 0)} puddles up to ${sideName(width)} across, each over its own catch basin, ${asphalt}. They cover ${share}`;
    return area > hectares * 10_000 ? `${covered}, so a parking lot can’t hold it all.` : `${covered}.`;
  }
  const size = `the water is ${sideName(length)} long and ${sideName(width)} wide`;
  const edge = `With a dry edge 30${NB}cm higher all around, the pond takes ${share}.`;
  if (room.bottom === 0 && room.depth < shape.depth) return `So little water comes to a point before it’s ${depthName(shape.depth)} deep. At its deepest, ${depthName(room.depth)}, ${size}. ${edge}`;
  return `When it’s full, ${size}. ${edge}`;
}

/** The rain that needs the most room. */
export function rainSentence({ need: { years } }: Answer, { rain: { minutes, depth } }: Held): string {
  const what = `${hardestName(minutes, years)}, with ${millimetres(depth, 0)} of rain.`;
  if (minutes === SHORTEST) return `${what} Longer rain is gentler, and the outlet keeps up with it better.`;
  if (minutes === LONGEST) return `${what} So little may leave that longer rain would need even more room, but ECCC’s data stops there. Take the answer as the least it needs.`;
  return `${what} Shorter rain is harder but brings less. Longer rain brings more, but more of it gets away while it falls.`;
}

/** A catch basin is about this wide inside, in mm. */
const CATCH_BASIN = 600;

/** The hole that holds the water back. */
export function holeSentence({ kind, need: { release } }: Answer, { hole, head, room }: Held): string {
  if (hole < SMALLEST_HOLE - 0.5) {
    const least = throughHole(SMALLEST_HOLE, head);
    return `One only ${holeName(hole)} across, and holes that small clog. Most cities in Ontario take none under ${sizeName(SMALLEST_HOLE)}. That one lets out ${flowName(least)}, ${times(least / release)} what may leave.`;
  }
  if (kind === 'lot') {
    return hole > CATCH_BASIN
      ? `It would have to be ${holeName(hole)} across, too big for one catch basin. Several would have to share the work.`
      : `One ${holeName(hole)} across, ${depthName(HOLDINGS.lot.below)} under the asphalt. That deep, it lets out nearly its full ${flowName(release)} as soon as there’s a puddle.`;
  }
  if (hole / 1000 > room.depth) return `No round one. It would have to be ${holeName(hole)} across, more than the water is deep. This takes a wide opening, such as a weir.`;
  return `One ${holeName(hole)} across, at the bottom. It lets out ${flowName(release)} when the water is ${depthName(room.depth)} deep, and less when it’s lower.`;
}

/** When the room is free for the next storm. */
export function emptySentence({ kind }: Answer, { empty, rain }: Held): string {
  const after = `About ${waitName(empty)} after the rain stops.`;
  if (kind !== 'lot') return `${after} If the next storm comes sooner, part of the room is still taken.`;
  const all = rain.minutes + empty;
  return `${after} That’s ${waitName(all)} of water on the asphalt in all. ${all > 60 ? 'Ontario’s guide says it’s usually kept under an hour.' : 'By Ontario’s guide it’s usually kept under an hour, and this is.'}`;
}

/** Ontario's Stormwater Management Planning and Design Manual, and Mississauga's rules for parking lots. */
export function deepSentence(kind: Kind, depth: number): string {
  if (kind === 'tank') return 'Yes, if the pipe it drains into lies deeper still. If not, the last of the water has to be pumped out.';
  if (kind === 'lot') {
    const ask = 'Ask first, because the guide says that few places allow this on new sites.';
    if (depth <= 0.25) return `Mississauga allows up to 25${NB}cm on parking lots, and Ontario’s guide 30${NB}cm. ${ask}`;
    if (depth <= 0.3) return `Not in Mississauga, which stops at 25${NB}cm. Ontario’s guide allows 30${NB}cm. ${ask}`;
    return `Ontario’s guide stops at 30${NB}cm for parking lots, and Mississauga at 25${NB}cm.`;
  }
  if (depth <= 2) return `By Ontario’s guide, yes: up to 2${NB}m of storm water on top of a pond that’s always wet, and up to 3${NB}m in one that’s dry between storms.`;
  if (depth <= 3) return `Only in a pond that’s dry between storms. Ontario’s guide allows up to 3${NB}m there, and 2${NB}m on top of a pond that’s always wet.`;
  return `Not by Ontario’s guide. It stops at 3${NB}m in a pond that’s dry between storms, and at 2${NB}m on top of one that’s always wet.`;
}

/** How far off the answer may be, from the rain alone. */
export function rangeSentence([low, high]: readonly [number, number], years: number): string {
  const from = low === 0 ? 'nothing' : volumeName(low).replace(`${NB}m³`, '');
  return `With ${years} years of data, the rain alone makes it anywhere from ${from} to ${volumeName(high)}. How much of it runs off is an estimate on top of that.`;
}

// ---------------------------------------------------------------- what is typed
export function readArea(text: string, unit: Unit): Reading {
  const typed = readNumber(text, /\s*(ha|hectares?|m2|m²|acres?)\.?$/i);
  if (!typed.ok) return problem(typed.empty ? 'Type how big the site is.' : 'That isn’t an area. Try something like 5.');
  const hectares = typed.value * UNITS[unit].hectares;
  if (hectares < POND_SITE.least * 0.999) return problem(`Type an area of at least 10${NB}m².`);
  if (hectares > POND_SITE.most * 1.001) return problem(`That’s too big for this method. Above ${POND_SITE.most}${NB}ha, Toronto accepts only computer models for storage.`);
  return typed;
}

export function readDepth(text: string, kind: Kind): Reading {
  const {
    unit, least, most, usual,
  } = HOLDINGS[kind];
  const typed = readNumber(text, unit === 'cm' ? /\s*cm\.?$/i : /\s*m\.?$/i);
  if (!typed.ok) return problem(typed.empty ? 'Type how deep the water may get.' : `That isn’t a depth. Try something like ${usual}.`);
  if (typed.value < least || typed.value > most) return problem(`Type a depth from ${least} to ${most}${NB}${unit}.`);
  return typed;
}

/** Litres a second. */
export const LARGEST_FLOW = 100_000;

export function readFlow(text: string): Reading {
  const typed = readNumber(text, /\s*l\/s(\/ha)?\.?$/i);
  if (!typed.ok) return problem(typed.empty ? 'Type how many litres a second may leave.' : 'That isn’t a flow. Try something like 100.');
  if (typed.value < 0.1) return problem(`Type a flow of at least 0.1${NB}L/s. With no way out, the water would stay.`);
  if (typed.value > LARGEST_FLOW) return problem(`Type a flow up to ${numeral(LARGEST_FLOW, 0)}${NB}L/s.`);
  return typed;
}
