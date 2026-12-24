// A slope for a pipe. The fall is taken at its end: either the end of the pipe goes up or down in its node, or the node
// at its end does, with everything that sits on its bottom. The start of the pipe stays where it is.
import { hasElevationOffsets, isMetric, key, numberOf, rowsOf } from '../../compare/model';
import type { Model, Row } from '../../compare/model';
import { modelOf } from './doc';
import type { Doc } from './doc';
import { HOME, find, rowOf, setCell, write } from './objects';
import { bottomOf, endLevel } from './pipes';

/**
 * The slope that a fall gives a pipe, as SWMM has it (link.c): the length of a pipe is its length along the slope, so
 * the fall is taken over what is left of it level. A pipe that falls more than it is long gets its fall over its length.
 */
export const slopeFor = (fall: number, length: number): number => (Math.abs(fall) >= length ? fall / length : fall / Math.sqrt(length ** 2 - fall ** 2));
/** The fall that gives a pipe of a length a slope, by the same rule. */
export const fallFor = (slope: number, length: number): number => (length * slope) / Math.sqrt(1 + slope ** 2);

/**
 * The slope of a pipe in percent, the number of SWMM's Link Summary. Below 0 for a pipe that runs uphill. SWMM puts its
 * least fall and the least slope of the options in the place of less; this is the slope that the file gives.
 */
export function slopeOf(model: Model, id: string): number | null {
  const row = rowOf(model, 'CONDUITS', id);
  const [start, end, length] = [endLevel(model, row?.[1] ?? '', row?.[5]), endLevel(model, row?.[2] ?? '', row?.[6]), numberOf(row?.[3])];
  return start === null || end === null || length === null || length <= 0 ? null : slopeFor(start - end, length) * 100;
}

export interface Sloped {
  doc: Doc;
  /** What changed, in a sentence, and what else moved with it. */
  notes: string[];
}

const percent = (value: number): string => `${write(value, 3)}%`;

/**
 * Gives a pipe a slope by its end. `by` says what moves: the end of the pipe alone, up or down in its node, or the node,
 * with its rim kept where it is and every link that sits on its bottom going with it.
 */
export function setSlope(doc: Doc, id: string, wanted: number, by: 'end' | 'node'): Sloped | { problem: string } {
  const model = modelOf(doc);
  const row = rowOf(model, 'CONDUITS', id);
  if (!row || row.length < 7) return { problem: `${id} is not a pipe that the model has in full.` };
  if (!Number.isFinite(wanted) || wanted < 0) return { problem: 'A slope is 0% or more. To run it the other way, turn the pipe around.' };
  const [name, from, to] = row as unknown as [string, string, string];
  const unit = isMetric(model) ? 'm' : 'ft';
  const [start, end, length, bottom] = [endLevel(model, from, row[5]), endLevel(model, to, row[6]), numberOf(row[3]), bottomOf(model, to)];
  if (start === null || end === null || bottom === null || length === null || length <= 0) return { problem: `${name} has an end or a length that the page cannot read.` };
  const levels = hasElevationOffsets(model);
  const target = Number(write(start - fallFor(wanted / 100, length), 3));
  if (Math.abs(target - end) < 5e-4) return { problem: `${name} falls ${percent(wanted)} already.` };

  if (by === 'end') {
    if (target < bottom - 1e-9) return { problem: `At ${percent(wanted)} ${name} would end ${write(bottom - target, 3)} ${unit} below the bottom of ${to}. Move ${to} with it, or ask for less.` };
    const word = levels ? (Math.abs(target - bottom) < 5e-4 ? '*' : write(target, 3)) : write(target - bottom, 3);
    return { doc: setCell(doc, 'CONDUITS', name, 6, word), notes: [`${name} falls ${percent(wanted)} now. It ends at ${write(target, 3)}, ${target - bottom < 5e-4 ? `on the bottom of ${to}` : `${write(target - bottom, 3)} ${unit} over the bottom of ${to}`}.`] };
  }

  // The node goes up or down by what the end of the pipe has to.
  const ref = find(model, 'node', to);
  if (!ref) return { problem: `The model has no node ${to}.` };
  const home = HOME[ref.kind];
  const moved = Number(write(target - end, 3));
  const lower = Number(write(bottom + moved, 3));
  let next = setCell(doc, home, ref.id, 1, write(lower, 3));
  // The ground stays where it is: a node that goes down gets deeper by as much.
  const depth = ref.kind === 'junction' || ref.kind === 'storage' ? numberOf(rowOf(model, home, ref.id)?.[2]) : null;
  if (depth !== null && depth > 0) {
    if (depth - moved <= 0) return { problem: `At ${percent(wanted)} the bottom of ${to} would be at ${write(lower, 3)}, over its rim at ${write(bottom + depth, 3)}.` };
    next = setCell(next, home, ref.id, 2, write(depth - moved, 3));
  }
  // Where offsets are levels, the end of this pipe says its level, and it has to say the new one.
  if (levels && row[6] !== undefined && !row[6].startsWith('*')) next = setCell(next, 'CONDUITS', name, 6, write(target, 3));
  const notes = [`${name} falls ${percent(wanted)} now: ${to} went ${moved < 0 ? 'down' : 'up'} ${write(Math.abs(moved), 3)} ${unit}, to ${write(lower, 3)}${depth !== null && depth > 0 ? ', and its rim stayed where it was' : ''}.`];
  // The other pipes that sit on its bottom went with it, and their slopes are others now.
  const after = modelOf(next);
  const others = rowsOf(model, 'CONDUITS').filter((other: Row) => other[0] !== undefined && key(other[0]) !== key(name) && [other[1], other[2]].some((node) => node !== undefined && key(node) === key(to)));
  const changed = others.flatMap((other) => {
    const [was, now] = [slopeOf(model, other[0] as string), slopeOf(after, other[0] as string)];
    return was === null || now === null || Math.abs(was - now) < 5e-4 ? [] : [`${other[0]} ${now < 0 ? `runs uphill now, by ${percent(-now)}` : `falls ${percent(now)} now`}`];
  });
  if (changed.length) notes.push(`${changed.join(', ')}.`);
  return { doc: next, notes };
}
