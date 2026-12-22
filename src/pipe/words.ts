// Every sentence of the pipe tool that depends on the numbers.
import { numeral, readNumber, threeDigits } from '../shared/numbers';
import { NB, flowName, percent } from '../shared/words';
import { capacity, fullSpeed, slopeFor } from './manning';
import type { Fill, Pipe } from './manning';

/** "1050 mm". Pipe sizes are names more than numbers, so they get no comma. */
export const sizeName = (size: number): string => `${size}${NB}mm`;

/** "0.62 m/s", "2.1 m/s" */
export const speedName = (speed: number): string => `${numeral(speed, speed < 0.995 ? 2 : 1)}${NB}m/s`;

/** "1%", "0.175%" */
export const slopeName = (slope: number): string => `${threeDigits(slope)}%`;

/** The answer in one line. `smallest` is null when no size is big enough, `chosen` when the page picks the size. */
export function headline(smallest: number | null, chosen: number | null): string {
  if (chosen === null && smallest === null) return 'Too much for one pipe';
  if (chosen === null || chosen === smallest) return `It needs a ${sizeName(smallest as number)} pipe`;
  return smallest === null || chosen < smallest ? `A ${sizeName(chosen)} pipe is too small` : `A ${sizeName(chosen)} pipe has room to spare`;
}

/** How deep the water runs. */
export const depthSentence = ({ level, depth }: Fill): string => `The water is ${sizeName(Math.round(depth))} deep, ${percent(level)} of the pipe’s height.`;

/** What a pipe does with more water than it can carry. */
export function overflowSentence(pipe: Pipe, flow: number): string {
  const full = capacity(pipe);
  return `Full, the pipe carries ${flowName(full)}. The other ${flowName(flow - full)} backs up.`;
}

/** Up to how many m/s people move that way. The fastest sprinters reach a little over 12. */
const PACES = [[1, 'a stroll'], [1.7, 'a walk'], [3, 'a jog'], [5.5, 'a run'], [12.5, 'a sprint']] as const;

export function speedSentence({ speed }: Fill): string {
  const pace = PACES.find(([most]) => speed < most);
  return `${speedName(speed)}, ${pace ? `about as fast as ${pace[1]}` : 'faster than any sprinter'}.`;
}

/** Storm sewers in Ontario, in m/s: Design Criteria for Sewers, version 2.0 (May 2023), 5.5. */
export const SLOWEST = 0.75;
const PROTECTED = 4.5;
const FASTEST = 6;

/** Whether the full pipe runs too slowly to stay clean, or so fast that it wears. */
export function limitSentence(pipe: Pipe): string {
  const speed = fullSpeed(pipe);
  const full = `Full, it runs at ${speedName(speed)}`;
  if (speed < SLOWEST) return `${full}. Ontario asks for at least ${SLOWEST}${NB}m/s, so that sand doesn’t settle.`;
  if (speed <= PROTECTED) return `${full}, within the ${SLOWEST} to ${FASTEST}${NB}m/s that Ontario asks for.`;
  if (speed <= FASTEST) return `${full}. Above ${PROTECTED}${NB}m/s, Ontario asks for protection against erosion.`;
  return `${full}, over Ontario’s limit of ${FASTEST}${NB}m/s.`;
}

/** How much more water the pipe could take. */
export function roomSentence(pipe: Pipe, flow: number): string {
  const full = capacity(pipe);
  const more = full / flow - 1;
  const room = more < 0.995 ? `leaves room for ${more < 0.005 ? 'hardly any' : `${numeral(more * 100, 0)}%`} more water` : `is ${threeDigits(more + 1)} times this flow`;
  return `Full, the pipe carries ${flowName(full)}, which ${room}.`;
}

/** The steepest slope that a sentence suggests, in %. Pipes from 20 % up have to be anchored in Ontario. */
const STEEPEST = 20;

/**
 * What else would do: the next size down on a steeper slope for the smallest pipe that fits, the smallest one for a
 * bigger pipe, and a steeper slope, a bigger pipe or more of them for one that is too small. Null when nothing would.
 */
export function otherWays(pipe: Pipe, flow: number, smallest: number | null, below: number | null): { title: string; text: string } | null {
  const slopeOf = (size: number): string | null => {
    const slope = slopeFor(flow, size, pipe.roughness);
    return slope <= STEEPEST ? slopeName(slope) : null;
  };
  if (pipe.size === smallest) {
    const slope = below === null ? null : slopeOf(below);
    return below === null || slope === null ? null : { title: 'One size smaller?', text: `A ${sizeName(below)} pipe would do on a ${slope} slope.` };
  }
  if (smallest !== null && pipe.size > smallest) return { title: 'Something smaller?', text: `The smallest that fits is ${sizeName(smallest)}.` };
  const slope = slopeOf(pipe.size);
  const ways = [
    ...(slope === null ? [] : [`this pipe on a ${slope} slope`]),
    smallest === null ? `${Math.ceil(flow / capacity(pipe) - 1e-9).toLocaleString('en-CA')} of these pipes side by side` : `a ${sizeName(smallest)} pipe on this one`,
  ];
  const text = ways.length > 1 ? ways.join(', or ') : (ways[0] as string).replace('on this one', 'on this slope');
  return { title: 'What would work?', text: `${text.charAt(0).toUpperCase()}${text.slice(1)}.` };
}

export type Reading = { ok: true; value: number } | { ok: false; problem: string };
const problem = (text: string): Reading => ({ ok: false, problem: text });

/** Reads a flow, in the unit it is typed in. */
export function readFlow(text: string): Reading {
  const typed = readNumber(text, /\s*(l\/s|m3\/s|m³\/s)$/i);
  if (!typed.ok) return problem(typed.empty ? 'Type how much water has to go through.' : 'That isn’t a flow. Try something like 254.');
  if (typed.value <= 0) return problem('Type a flow above 0.');
  // The Amazon carries about 200,000 cubic metres a second.
  if (typed.value > 1e8) return problem('That’s more water than any river carries.');
  return typed;
}

export function readRoughness(text: string): Reading {
  const typed = readNumber(text);
  if (!typed.ok) return problem(typed.empty ? 'Type the pipe’s roughness, n.' : 'That isn’t a roughness. Try something like 0.013.');
  if (typed.value < 0.005 || typed.value > 0.1) return problem('Type a roughness n from 0.005 to 0.1. Smooth pipe is 0.013.');
  return typed;
}

export function readSlope(text: string): Reading {
  const typed = readNumber(text, /\s*%$/);
  if (!typed.ok) return problem(typed.empty ? 'Type the pipe’s slope in %.' : 'That isn’t a slope. Try something like 1.');
  if (typed.value < 0.01) return problem('Type a slope of at least 0.01%. Water doesn’t run through a level pipe on its own.');
  if (typed.value > 100) return problem('Type a slope up to 100%, which is 45°.');
  return typed;
}

/** Reads the drop or the length of a pipe, in metres. */
export function readMetres(text: string): number | null {
  const typed = readNumber(text, /\s*m\.?$/i);
  return typed.ok && typed.value > 0 && typed.value <= 100_000 ? typed.value : null;
}
