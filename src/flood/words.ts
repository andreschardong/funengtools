// Every sentence of the street tool that depends on the numbers.
import { numeral, problem, readNumber } from '../shared/numbers';
import type { Reading } from '../shared/numbers';
import {
  NB, flowName, percent, sizeName, speedName,
} from '../shared/words';
import type { Outcome, StormOutcome } from './outcome';
import {
  CROWN, DEEPEST, HOUSES, STREET, YARDS, standingDepth,
} from './street';
import type { Water } from './street';

/** Depths are estimates, so the page gives them in whole centimetres and compares them that way too. */
const centimetres = (metres: number): number => Math.round(metres * 100);
const isOver = (depth: number, height: number): boolean => centimetres(depth) > height * 100;

/** "9 cm", "less than 1 cm" */
export const depthName = (depth: number): string => (centimetres(depth) < 1 ? `less than 1${NB}cm` : `${centimetres(depth)}${NB}cm`);
const DEEPER = `more than ${DEEPEST * 100}${NB}cm`;

/** The answer in one line. */
export function headline({ street, water }: Outcome): string {
  if (street === 0) return 'No, the pipe takes it all';
  if (!water) return `Yes, ${DEEPER} deep`;
  const { depth } = water;
  if (centimetres(depth) < 1) return 'Only a trickle along the curbs';
  const deep = `${depthName(depth)} deep`;
  if (!isOver(depth, CROWN)) return `Only along the curbs, ${deep}`;
  if (!isOver(depth, STREET.curb)) return `Yes, ${deep} from curb to curb`;
  if (!isOver(depth, YARDS)) return `Yes, ${deep} and over the curbs`;
  return isOver(depth, HOUSES) ? `Yes, ${deep}, up to the houses` : `Yes, ${deep}, into the front yards`;
}

/** Where the water goes. `level` is how full the pipe is when it takes everything. */
export function splitSentence({ peak, piped, street }: StormOutcome, level: number | null): string {
  const sends = `The storm sends ${flowName(peak.flow)} to this street`;
  if (street === 0) return `${sends}, and the pipe takes all of it.${level === null ? '' : ` It runs ${percent(level)} full.`}`;
  return `${sends}. The pipe takes ${flowName(piped)}, and the other ${flowName(street)} runs along the curbs.`;
}

/** Toronto's rule for the water on new local streets, tables 16 and 17 of its Design Criteria for Sewers and Watermains. */
export function ruleSentence(water: Water | null, years: number): string {
  const rule = `On new local streets it wants the water no higher than the crown, the high line in the middle, in storms of up to 100${NB}years. Here that’s ${numeral(CROWN * 100)}${NB}cm at the curb.`;
  if (years > 100) return `Toronto sets no limit for a storm this rare. ${rule}`;
  if (years <= 2) return 'Not Toronto. On new local streets it wants the pipe to take all of a 2-year storm.';
  return `${water && !isOver(water.depth, CROWN) ? 'Toronto would.' : 'Not Toronto.'} ${rule}`;
}

/** Whether the water on the road could sweep a child away: table 18 of the same document. */
export function childSentence(water: Water | null): string {
  // On every slope the page takes, half a metre of water runs too fast for the table.
  if (!water) return `Yes. It’s far deeper than a 20${NB}kg child can withstand at the speed it runs.`;
  const { depth, speed } = water;
  const most = standingDepth(speed);
  if (most === null) return `Yes. It runs at ${speedName(speed)}, faster than anything in Toronto’s table of what a 20${NB}kg child can withstand.`;
  const limit = `${Math.floor(most * 100 + 1e-9)}${NB}cm`;
  if (centimetres(depth) > Math.floor(most * 100 + 1e-9)) return `Yes. At this speed, ${speedName(speed)}, a 20${NB}kg child can withstand only ${limit}. Toronto takes that as its limit.`;
  return `It’s within Toronto’s limit, which is what a 20${NB}kg child can withstand: ${limit} at this speed, ${speedName(speed)}. Keep children out anyway. Moving water hides holes and open drains.`;
}

/** Which storms leave the street dry. */
export function aloneSentence(outcomes: readonly StormOutcome[]): string {
  const taken = outcomes.filter(({ street }) => street === 0).at(-1)?.peak.years;
  const first = outcomes.find(({ street }) => street > 0)?.peak.years;
  let answer = `The ${taken}-year storm, but not the ${first}-year one.`;
  if (taken === undefined) answer = `Not even the ${first}-year storm.`;
  else if (first === undefined) answer = `Every storm up to the ${taken}-year one.`;
  return `${answer} Toronto builds the pipes under local streets for the 2-year storm, and Mississauga for the 10-year one.`;
}

/** What half-blocked catch basins would do. `half` is the same storm with half of what the pipe can take. */
export function leavesSentence({ street, water }: Outcome): string {
  if (street === 0) return 'With half of them blocked, the pipe would still get all of it.';
  return `With half of them blocked, the pipe gets only half as much as it can take, and the water on the street gets ${water ? depthName(water.depth) : DEEPER} deep.`;
}

/** `size` is the smallest standard pipe that takes the whole storm, or null when none does. */
export const dryName = (size: number | null): string => (size === null ? 'No single pipe here would.' : `A ${sizeName(size)} pipe. It would take the whole storm.`);

/** The page is about one street, and rain from a bigger area takes longer than 10 minutes to reach it. */
export const LARGEST_AREA = 10;

export function readArea(text: string): Reading {
  const typed = readNumber(text, /\s*(ha|hectares?)\.?$/i);
  if (!typed.ok) return problem(typed.empty ? 'Type how many hectares drain to the street.' : 'That isn’t an area. Try something like 3.');
  if (typed.value <= 0) return problem('Type an area above 0.');
  if (typed.value > LARGEST_AREA) return problem(`That’s too much for one street. Type an area up to ${LARGEST_AREA}${NB}ha.`);
  return typed;
}

export function readSlope(text: string): Reading {
  const typed = readNumber(text, /\s*%$/);
  if (!typed.ok) return problem(typed.empty ? 'Type the street’s slope in %.' : 'That isn’t a slope. Try something like 1.');
  if (typed.value < 0.1) return problem('Type a slope of at least 0.1%. On a flatter street the water just stands.');
  if (typed.value > 20) return problem('Type a slope up to 20%. Hardly any street is steeper.');
  return typed;
}
