// Several parts taken together: which parts a box on the map takes, and how to count a handful of them in words.
import { key } from '../../compare/model';
import { list } from '../../compare/words';
import { numeral } from '../../shared/numbers';
import type { Kind, Ref } from '../edit/objects';
import { KINDS, PLURALS } from '../edit/sheet';
import type { Box, Network, Point } from './network';

const inside = (box: Box, { x, y }: Point): boolean => x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;
/** One name is one part of its kind, whatever its capitals. */
const mark = ({ kind, id }: Ref): string => `${kind}\n${key(id)}`;

/**
 * The parts in a box drawn on the map: the nodes and rain gauges that stand in it, the links that lie in it from end to
 * end, and the subcatchments with every corner in it. A pipe that leaves the box belongs to what is outside as well, and
 * stays out.
 */
export function partsIn(network: Network, box: Box): Ref[] {
  return [
    ...network.nodes.filter(({ at }) => inside(box, at)).map(({ kind, id }): Ref => ({ kind, id })),
    ...network.links.filter(({ path }) => path.length > 0 && path.every((point) => inside(box, point))).map(({ kind, id }): Ref => ({ kind, id })),
    ...network.areas.filter(({ outline }) => outline.length > 0 && outline.every((corner) => inside(box, corner))).map(({ id }): Ref => ({ kind: 'subcatchment', id })),
    ...network.gauges.filter(({ at }) => inside(box, at)).map(({ id }): Ref => ({ kind: 'gage', id })),
  ];
}

/** The ground around these parts, or null when none of them has a place on the map. */
export function groundOf(network: Network, group: readonly Ref[]): Box | null {
  const taken = marksOf(group);
  const points = [
    ...network.nodes.filter(({ kind, id }) => among(taken, { kind, id })).map(({ at }) => at),
    ...network.links.filter(({ kind, id }) => among(taken, { kind, id })).flatMap(({ path }) => path),
    ...network.areas.filter(({ id }) => among(taken, { kind: 'subcatchment', id })).flatMap(({ outline }) => outline),
    ...network.gauges.filter(({ id }) => among(taken, { kind: 'gage', id })).map(({ at }) => at),
  ];
  if (points.length === 0) return null;
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y } of points) [minX, minY, maxX, maxY] = [Math.min(minX, x), Math.min(minY, y), Math.max(maxX, x), Math.max(maxY, y)];
  return { minX, minY, maxX, maxY };
}

/** With one more part, or without it when it was among them. */
export function toggled(group: readonly Ref[], ref: Ref): Ref[] {
  const name = mark(ref);
  return group.some((own) => mark(own) === name) ? group.filter((own) => mark(own) !== name) : [...group, ref];
}

/** Both, each part once, in the order they came. */
export function joined(group: readonly Ref[], more: readonly Ref[]): Ref[] {
  const seen = new Set<string>();
  return [...group, ...more].filter((ref) => {
    const name = mark(ref);
    if (seen.has(name)) return false;
    seen.add(name);
    return true;
  });
}

/** Whether a part is among them. For many questions about the same group, ask `marksOf` once. */
export const marksOf = (group: readonly Ref[]): ReadonlySet<string> => new Set(group.map(mark));
export const among = (marks: ReadonlySet<string>, ref: Ref): boolean => marks.has(mark(ref));

/** The names of each kind among them, in the order that the page lists the kinds. */
export function byKind(group: readonly Ref[]): [Kind, string[]][] {
  return KINDS.map((kind): [Kind, string[]] => [kind, group.filter((ref) => ref.kind === kind).map(({ id }) => id)]).filter(([, names]) => names.length > 0);
}

/** "11 pipes" or "1 pipe". */
export function countOfKind(kind: Kind, number: number): string {
  const many = PLURALS[kind].toLowerCase();
  return `${numeral(number, 0)} ${number === 1 ? many.replace(/s$/, '') : many}`;
}

/** "5 junctions, 6 pipes and 1 subcatchment". */
export const countsOf = (group: readonly Ref[]): string => list(byKind(group).map(([kind, names]) => countOfKind(kind, names.length)));
