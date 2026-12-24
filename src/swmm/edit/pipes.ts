// Tools for pipes: one pipe made two with a junction between them, two pipes at a junction made one, and the lengths of
// many pipes taken from the map. Levels are kept: the two halves of a pipe fall as the one did, and a pipe made of two
// starts and ends where they did.
import { hasElevationOffsets, key, numberOf, rowsOf } from '../../compare/model';
import type { Model, Row, Section } from '../../compare/model';
import { networkOf } from '../app/network';
import type { Point } from '../app/network';
import { count, list } from '../../compare/words';
import { addRows, changeRows, modelOf, replaceRows } from './doc';
import type { Doc } from './doc';
import { HOME, find, lengthOf, named, newName, remove, rowOf, setBends, template, write } from './objects';

const same = (a: string | undefined, b: string): boolean => key(a ?? '') === key(b);
const LINKS: readonly Section[] = ['CONDUITS', 'PUMPS', 'ORIFICES', 'WEIRS', 'OUTLETS'];
const LINK_WORDS: Record<string, string> = { CONDUITS: 'pipe', PUMPS: 'pump', ORIFICES: 'orifice', WEIRS: 'weir', OUTLETS: 'outlet' };

/** The bottom of a node: its invert. */
export function bottomOf(model: Model, node: string): number | null {
  const ref = find(model, 'node', node);
  return ref ? numberOf(rowOf(model, HOME[ref.kind], node)?.[1] ?? '') : null;
}
/** The ground at a node that has a depth: a junction or a storage. An outfall has none. */
export function rimOf(model: Model, node: string): number | null {
  const ref = find(model, 'node', node);
  if (!ref || (ref.kind !== 'junction' && ref.kind !== 'storage')) return null;
  const row = rowOf(model, HOME[ref.kind], node);
  const [bottom, depth] = [numberOf(row?.[1] ?? ''), numberOf(row?.[2] ?? '')];
  return bottom === null || depth === null || depth <= 0 ? null : bottom + depth;
}
/**
 * The level of one end of a pipe, as SWMM takes it (link.c): the offset over the bottom of its node, or the level itself
 * where offsets are levels, and never below the bottom of the node: SWMM warns of that and takes the bottom.
 */
export function endLevel(model: Model, node: string, offset: string | undefined): number | null {
  const bottom = bottomOf(model, node);
  if (bottom === null) return null;
  if (hasElevationOffsets(model)) return offset === undefined || offset.startsWith('*') ? bottom : Math.max(numberOf(offset) ?? bottom, bottom);
  return bottom + Math.max(numberOf(offset ?? '0') ?? 0, 0);
}

/** The point a share of the way along a path, and how many of its corners lie before it. */
export function pointAlong(path: readonly Point[], share: number): { at: Point; before: number } {
  const whole = lengthOf(path);
  let left = whole * share;
  for (let i = 1; i < path.length; i += 1) {
    const [a, b] = [path[i - 1] as Point, path[i] as Point];
    const step = Math.hypot(b.x - a.x, b.y - a.y);
    if (left <= step || i === path.length - 1) {
      const part = step === 0 ? 0 : Math.min(left / step, 1);
      return { at: { x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part }, before: i - 1 };
    }
    left -= step;
  }
  return { at: path[0] as Point, before: 0 };
}

/** How far along a path the place nearest to a point is, as a share of its length. */
export function shareNear(path: readonly Point[], point: Point): number {
  const whole = lengthOf(path);
  if (whole <= 0) return 0.5;
  let [best, at, run] = [Number.POSITIVE_INFINITY, 0, 0];
  for (let i = 1; i < path.length; i += 1) {
    const [a, b] = [path[i - 1] as Point, path[i] as Point];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const step = Math.hypot(dx, dy);
    const part = step === 0 ? 0 : Math.min(Math.max(((point.x - a.x) * dx + (point.y - a.y) * dy) / (step * step), 0), 1);
    const far = Math.hypot(point.x - (a.x + dx * part), point.y - (a.y + dy * part));
    if (far < best) [best, at] = [far, (run + step * part) / whole];
    run += step;
  }
  return at;
}

export interface Split {
  doc: Doc;
  /** The junction that came between the two halves. */
  node: string;
  /** The second half, from the junction on. The first keeps the name of the pipe. */
  pipe: string;
}

/**
 * Makes one pipe two, with a new junction a share of the way along it. The junction sits on the line of the pipe, so the
 * two halves fall as the one did, and its ground lies between the ground of the two ends. The first half keeps the name,
 * the loss at the entry and the bends before the junction; the second takes the loss at the exit and the bends after it.
 */
export function splitPipe(doc: Doc, id: string, share = 0.5, decimals = 3): Split | { problem: string } {
  const model = modelOf(doc);
  const row = rowOf(model, 'CONDUITS', id);
  if (!row || row.length < 7) return { problem: `${id} is not a pipe that the model has in full.` };
  if (!(share > 0 && share < 1)) return { problem: 'The place to split it lies between its two ends.' };
  const [name, from, to] = row as unknown as [string, string, string];
  const length = numberOf(row[3] ?? '');
  if (length === null || length <= 0) return { problem: `${name} has no length to share out.` };
  const first = Number(write(length * share, 2));
  if (first <= 0 || first >= length) return { problem: `${name} is too short to split there.` };
  const link = networkOf(model).links.find((one) => same(one.id, name));
  if (!link) return { problem: `An end of ${name} is not on the map, so the page cannot say where the junction goes.` };
  const [high, low] = [endLevel(model, from, row[5]), endLevel(model, to, row[6])];
  if (high === null || low === null) return { problem: `An end of ${name} has no level that the page can read.` };

  const { at, before } = pointAlong(link.path, share);
  const bottom = high + (low - high) * (first / length);
  const [rimA, rimB] = [rimOf(model, from), rimOf(model, to)];
  const rim = rimA !== null && rimB !== null ? rimA + (rimB - rimA) * (first / length) : rimA ?? rimB;
  const node = newName(model, 'junction');
  const pipe = newName(model, 'conduit');
  const defaults = template(model, 'JUNCTIONS');
  const level = write(bottom, 3);
  const junction = [node, level, rim !== null && rim > Number(level) ? write(rim - Number(level), 3) : defaults[1] as string, ...defaults.slice(2)];
  // Where offsets are levels the two new ends say the level of the junction. Where they are heights they are on its bottom.
  const meets = hasElevationOffsets(model) ? level : '0';
  const halves = [
    [name, from, node, write(first, 2), row[4] as string, row[5] as string, meets, ...row.slice(7)],
    [pipe, node, to, write(length - first, 2), row[4] as string, meets, row[6] as string, ...row.slice(7)],
  ];
  let next = replaceRows(doc, 'CONDUITS', named(name), halves);
  next = addRows(next, 'JUNCTIONS', [junction]);
  next = addRows(next, 'COORDINATES', [[node, write(at.x, decimals), write(at.y, decimals)]]);
  const shape = rowOf(model, 'XSECTIONS', name);
  if (shape) next = replaceRows(next, 'XSECTIONS', named(name), [shape, [pipe, ...shape.slice(1)]]);
  const loss = rowOf(model, 'LOSSES', name);
  // The loss at the entry stays where the entry is, the loss at the exit goes with the exit, and the loss along it is counted once.
  if (loss) next = replaceRows(next, 'LOSSES', named(name), [[name, loss[1] ?? '0', '0', loss[3] ?? '0', ...loss.slice(4)], [pipe, '0', loss[2] ?? '0', '0', ...loss.slice(4)]]);
  // A bend where the junction now is would be a bend of no length.
  const apart = (bend: Point): boolean => Math.hypot(bend.x - at.x, bend.y - at.y) > 1e-9;
  const bends = link.path.slice(1, -1);
  if (bends.length > 0) {
    next = setBends(next, name, bends.slice(0, before).filter(apart), decimals);
    next = setBends(next, pipe, bends.slice(before).filter(apart), decimals);
  }
  const tag = rowsOf(model, 'TAGS').find((one) => key(one[0] ?? '') === 'LINK' && same(one[1], name));
  if (tag) next = addRows(next, 'TAGS', [[tag[0] as string, pipe, ...tag.slice(2)]]);
  return { doc: next, node, pipe };
}

export interface Joined {
  doc: Doc;
  /** The pipe that stays, with the name of the upper one. */
  pipe: string;
  /** The pipe that went into it. */
  gone: string;
  /** What the two did not have alike, for the user to know. */
  notes: string[];
}

interface End { section: Section; row: Row }
/** Every link with an end at a node. */
const linksAt = (model: Model, node: string): End[] => LINKS.flatMap((section) => rowsOf(model, section).filter((row) => same(row[1], node) || same(row[2], node)).map((row) => ({ section, row })));

/** Why the node between two pipes cannot go, or null: something else in the file needs it there. */
function neededAt(model: Model, node: string, pipe: string): string | null {
  const draining = rowsOf(model, 'SUBCATCHMENTS').filter((row) => same(row[2], node)).map((row) => row[0] as string);
  if (draining.length > 0) return `${list(draining.slice(0, 3))}${draining.length > 3 ? ` and ${draining.length - 3} more` : ''} ${draining.length === 1 ? 'drains' : 'drain'} to ${node}. Give ${draining.length === 1 ? 'it' : 'them'} another outlet first.`;
  for (const [section, words] of [['INFLOWS', 'an inflow'], ['DWF', 'a steady inflow'], ['RDII', 'water that rain brings into the sewer'], ['TREATMENT', 'a treatment']] as const) {
    if (rowsOf(model, section).some((row) => same(row[0], node))) return `${node} has ${words}. Take that away first.`;
  }
  const ground = rowsOf(model, 'GROUNDWATER').filter((row) => same(row[2], node)).map((row) => row[0] as string);
  if (ground.length > 0) return `The groundwater of ${list(ground.slice(0, 3))} goes to ${node}. Send it to another node first.`;
  if (rowsOf(model, 'INLET_USAGE').some((row) => same(row[2], node) || same(row[0], pipe))) return `A street inlet of the file is at ${node} or on ${pipe}. The page leaves those as they are.`;
  const rules = rowsOf(model, 'CONTROLS');
  const names = (words: RegExp, id: string): boolean => rules.some((row) => row.some((word, i) => words.test(word) && same(row[i + 1], id)));
  if (names(/^NODE$/i, node)) return `A control rule names ${node}. Change the rule first, in the Data tab.`;
  if (names(/^(LINK|CONDUIT)$/i, pipe)) return `A control rule names ${pipe}. Change the rule first, in the Data tab.`;
  return null;
}

/**
 * Makes the two pipes at a junction one, and takes the junction out. The pipe keeps the name, the size and the roughness
 * of the upper one, starts where that started and ends where the lower one ended, and is as long as the two. The junction
 * stays on the map as a bend. What the two did not have alike is said, since one of the two goes.
 */
export function joinPipes(doc: Doc, node: string, decimals = 3): Joined | { problem: string } {
  const model = modelOf(doc);
  const ref = find(model, 'node', node);
  if (!ref) return { problem: `The model has no node ${node}.` };
  if (ref.kind !== 'junction') return { problem: `${ref.id} is not a junction. Only a junction between two pipes can go.` };
  const ends = linksAt(model, ref.id);
  const other = ends.find((end) => end.section !== 'CONDUITS');
  if (other) return { problem: `The ${LINK_WORDS[other.section]} ${other.row[0]} is at ${ref.id}. Only two pipes can be made one.` };
  if (ends.length !== 2) return { problem: `${ref.id} has ${count(ends.length, 'pipe')}. Two pipes can be made one where nothing else meets them.` };
  const [a, b] = ends.map((end) => end.row) as [Row, Row];
  const up = [a, b].find((row) => same(row[2], ref.id) && !same(row[1], ref.id));
  const down = [a, b].find((row) => same(row[1], ref.id) && !same(row[2], ref.id));
  if (!up || !down || up === down) {
    const into = same(a[2], ref.id) && same(b[2], ref.id);
    return { problem: `${a[0]} and ${b[0]} both run ${into ? 'to' : 'from'} ${ref.id}. Turn one of them around first.` };
  }
  if (up.length < 7 || down.length < 7) return { problem: `${up.length < 7 ? up[0] : down[0]} is not a pipe that the model has in full.` };
  const [upName, downName] = [up[0] as string, down[0] as string];
  if (same(up[1], down[2] as string)) return { problem: `${upName} and ${downName} together would run from ${up[1]} back to itself.` };
  const needed = neededAt(model, ref.id, downName);
  if (needed) return { problem: needed };
  const [first, second] = [numberOf(up[3] ?? ''), numberOf(down[3] ?? '')];
  if (first === null || second === null) return { problem: `${first === null ? upName : downName} has no length that the page can read.` };

  const notes: string[] = [];
  const [shapeUp, shapeDown] = [rowOf(model, 'XSECTIONS', upName), rowOf(model, 'XSECTIONS', downName)];
  const words = (shape: Row | undefined): string => (shape ? shape.slice(1).join(' ') : 'nothing');
  if (words(shapeUp) !== words(shapeDown)) notes.push(`Their cross-sections were not alike (${upName}: ${words(shapeUp)}; ${downName}: ${words(shapeDown)}). The one pipe has that of ${upName}.`);
  if (numberOf(up[4] ?? '') !== numberOf(down[4] ?? '')) notes.push(`Their roughness was not alike (${up[4]} and ${down[4]}). The one pipe has ${up[4]}.`);
  const [arrives, leaves] = [endLevel(model, ref.id, up[6]), endLevel(model, ref.id, down[5])];
  if (arrives !== null && leaves !== null && Math.abs(arrives - leaves) > 0.0005) notes.push(`${upName} came in at ${write(arrives, 3)} and ${downName} left at ${write(leaves, 3)}. The one pipe runs straight between its two ends.`);

  const paths = new Map(networkOf(model).links.map(({ id, path }) => [key(id), path]));
  const [pathUp, pathDown] = [paths.get(key(upName)), paths.get(key(downName))];
  const [lossUp, lossDown] = [rowOf(model, 'LOSSES', upName), rowOf(model, 'LOSSES', downName)];

  // The lower pipe goes with what is its own, the upper one takes its place to the far node, and then the junction has no pipe.
  let next = remove(doc, { kind: 'conduit', id: downName }).doc;
  next = replaceRows(next, 'CONDUITS', named(upName), [[upName, up[1] as string, down[2] as string, write(first + second, 2), up[4] as string, up[5] as string, down[6] as string, ...up.slice(7)]]);
  if (lossUp || lossDown) {
    const along = (numberOf(lossUp?.[3] ?? '0') ?? 0) + (numberOf(lossDown?.[3] ?? '0') ?? 0);
    const flap = [lossUp?.[4], lossDown?.[4]].some((word) => key(word ?? '').startsWith('YES')) ? 'YES' : 'NO';
    // The losses at the junction go with the junction: the entry of the upper pipe and the exit of the lower one stay.
    next = replaceRows(next, 'LOSSES', named(upName), [[upName, lossUp?.[1] ?? '0', lossDown?.[2] ?? '0', write(along, 4), flap, lossUp?.[5] ?? lossDown?.[5] ?? '0']]);
    if ((numberOf(lossUp?.[2] ?? '0') ?? 0) !== 0 || (numberOf(lossDown?.[1] ?? '0') ?? 0) !== 0) notes.push(`The losses at ${ref.id} went with it: the exit of ${upName} and the entry of ${downName}.`);
  }
  if (pathUp && pathDown) next = setBends(next, upName, [...pathUp.slice(1), ...pathDown.slice(1, -1)], decimals);
  next = remove(next, { kind: 'junction', id: ref.id }).doc;
  return { doc: next, pipe: upName, gone: downName, notes };
}

/** Whether a junction is one that `joinPipes` would take: two pipes, one in and one out, and nothing else at it. */
export function joinable(model: Model, node: string): boolean {
  const ref = find(model, 'node', node);
  if (!ref || ref.kind !== 'junction') return false;
  const ends = linksAt(model, ref.id);
  return ends.length === 2 && ends.every((end) => end.section === 'CONDUITS');
}

/** Takes the lengths of pipes from the map, along their bends. The pipes that changed are named. */
export function measurePipes(doc: Doc, ids: readonly string[]): { doc: Doc; changed: string[] } {
  const model = modelOf(doc);
  const wanted = new Set(ids.map(key));
  const paths = new Map(networkOf(model).links.map(({ id, path }) => [key(id), path]));
  const changed: string[] = [];
  const next = changeRows(doc, 'CONDUITS', (row) => {
    const name = row[0];
    if (name === undefined || !wanted.has(key(name))) return undefined;
    const path = paths.get(key(name));
    const length = path ? lengthOf(path) : 0;
    const words = write(length, 2);
    if (length <= 0 || Number(words) <= 0 || numberOf(row[3] ?? '') === Number(words)) return undefined;
    changed.push(name);
    return [...row.slice(0, 3), words, ...row.slice(4)];
  });
  return { doc: next, changed };
}
