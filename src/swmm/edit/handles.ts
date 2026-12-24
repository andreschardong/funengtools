// The handles of the selected part on the map. A link has its bends, an outline its corners. Between every two of them
// there is a place where a new one can be pulled out of the line, and an outline has one in its middle that takes all
// of it along. A bend or a corner that is left on the straight line between its neighbours does nothing there, and goes.
import type { Point } from '../app/network';

export interface Handle {
  /** Where it is on the map. */
  at: Point;
  /**
   * `point`: a bend or a corner that is there, by its place in the list. `fresh`: a new one, and the place in the list
   * that it will have. `whole`: the middle of an outline, which moves every corner.
   */
  kind: 'point' | 'fresh' | 'whole';
  index: number;
}
/** What a drag needs to know of the handle it started on. */
export type Grip = Pick<Handle, 'kind' | 'index'>;

const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
/** The middle of an outline, where its name stands. */
export const centreOf = (outline: readonly Point[]): Point => ({ x: outline.reduce((sum, { x }) => sum + x, 0) / outline.length, y: outline.reduce((sum, { y }) => sum + y, 0) / outline.length });

/** Whether a stretch is long enough to have a place for a new point in its middle. Two points on one spot have none. */
const roomy = (a: Point, b: Point, least: number): boolean => Math.hypot(b.x - a.x, b.y - a.y) > least;

/**
 * The handles of a link. `path` runs from node to node, and what lies between its two ends are the bends. A stretch
 * no longer than `least` has no place for a new bend: on the screen it would sit on the bends beside it.
 */
export function bendHandles(path: readonly Point[], least = 0): Handle[] {
  const handles: Handle[] = [];
  for (let i = 0; i + 1 < path.length; i += 1) {
    const [a, b] = [path[i] as Point, path[i + 1] as Point];
    if (i > 0) handles.push({ at: a, kind: 'point', index: i - 1 });
    if (roomy(a, b, least)) handles.push({ at: mid(a, b), kind: 'fresh', index: i });
  }
  return handles;
}

/** The handles of an outline: its corners, the middle of every side that is longer than `least`, and its own middle. */
export function cornerHandles(outline: readonly Point[], least = 0): Handle[] {
  if (outline.length === 0) return [];
  const handles: Handle[] = [];
  outline.forEach((corner, i) => {
    const next = outline[(i + 1) % outline.length] as Point;
    handles.push({ at: corner, kind: 'point', index: i });
    if (outline.length > 1 && roomy(corner, next, least)) handles.push({ at: mid(corner, next), kind: 'fresh', index: i + 1 });
  });
  if (outline.length > 2) handles.push({ at: centreOf(outline), kind: 'whole', index: -1 });
  return handles;
}

/**
 * The handle under a place, if one is within reach. A bend or a corner that is there wins over the rest, so that a
 * short side keeps its corners in reach. Of the rest, the nearest wins.
 */
export function handleAt(handles: readonly Handle[], place: Point, reach: number): Handle | null {
  const nearest = (among: readonly Handle[]): Handle | null => {
    let [best, near]: [Handle | null, number] = [null, reach];
    for (const handle of among) {
      const far = Math.hypot(handle.at.x - place.x, handle.at.y - place.y);
      if (far <= near) [best, near] = [handle, far];
    }
    return best;
  };
  return nearest(handles.filter(({ kind }) => kind === 'point')) ?? nearest(handles.filter(({ kind }) => kind !== 'point'));
}

/** The bends or the corners with a handle pulled to a place. For the whole of an outline, `from` is where the pull began. */
export function pulled(points: readonly Point[], grip: Grip, to: Point, from: Point = to): Point[] {
  if (grip.kind === 'whole') return points.map(({ x, y }) => ({ x: x + to.x - from.x, y: y + to.y - from.y }));
  if (grip.kind === 'fresh') return [...points.slice(0, grip.index), to, ...points.slice(grip.index)];
  return points.map((point, i) => (i === grip.index ? to : point));
}

/** How far a place is from the stretch between two others. */
export function offStretch(place: Point, a: Point, b: Point): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const long = dx * dx + dy * dy;
  const t = long === 0 ? 0 : Math.min(Math.max(((place.x - a.x) * dx + (place.y - a.y) * dy) / long, 0), 1);
  return Math.hypot(place.x - (a.x + t * dx), place.y - (a.y + t * dy));
}

/**
 * Whether a bend of a link lies on the straight line between its two neighbours, to within a reach. `path` runs from
 * node to node and `index` counts the bends.
 */
export const bendIsStraight = (path: readonly Point[], index: number, reach: number): boolean => {
  const [before, bend, after] = [path[index], path[index + 1], path[index + 2]];
  return before !== undefined && bend !== undefined && after !== undefined && offStretch(bend, before, after) <= reach;
};

/** Whether a corner of an outline lies on the line between its two neighbours. An outline keeps three corners. */
export const cornerIsStraight = (outline: readonly Point[], index: number, reach: number): boolean => {
  const count = outline.length;
  if (count <= 3) return false;
  const [before, corner, after] = [outline[(index - 1 + count) % count], outline[index], outline[(index + 1) % count]];
  return before !== undefined && corner !== undefined && after !== undefined && offStretch(corner, before, after) <= reach;
};
