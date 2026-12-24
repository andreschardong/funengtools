// Where the parts of a model are on its map. From the .inp file, as EPANET reads it.
import { key, matches, numberOf, rowsOf } from '../model/model';
import type { Model, Row, Section } from '../model/model';

export interface Point { x: number; y: number }
export type NodeKind = 'junction' | 'reservoir' | 'tank';
export type LinkKind = 'pipe' | 'pump' | 'valve';
export type ValveType = 'PRV' | 'PSV' | 'PBV' | 'FCV' | 'TCV' | 'GPV';
export interface MapNode { id: string; kind: NodeKind; at: Point }
export interface MapLink {
  id: string;
  kind: LinkKind;
  /** Null for a pipe or pump, and for a valve of a type that EPANET does not know. */
  valve: ValveType | null;
  path: Point[];
  from: string;
  to: string;
}
export interface Box { minX: number; minY: number; maxX: number; maxY: number }
export interface Network {
  nodes: MapNode[];
  links: MapLink[];
  /** Around everything that has a place, or null when nothing has one. */
  box: Box | null;
  /** Nodes and links that the file gives no place: a link has none when either of its ends has none. */
  unplaced: { id: string; kind: NodeKind | LinkKind }[];
}

const VALVES: readonly ValveType[] = ['PRV', 'PSV', 'PBV', 'FCV', 'TCV', 'GPV'];
const LINKS: readonly [Section, LinkKind][] = [['PIPES', 'pipe'], ['PUMPS', 'pump'], ['VALVES', 'valve']];

// EPANET decides between tank and reservoir by the row, not by its section: a row of up to three words, or a tank of
// no diameter, is a reservoir.
const storageKind = (row: Row): NodeKind => (row.length <= 3 || numberOf(row[5]) === 0 ? 'reservoir' : 'tank');

/** The points of a drawing section, by the name they belong to, in the order of the file. */
function pointsOf(model: Model, section: Section): Map<string, Point[]> {
  const points = new Map<string, Point[]>();
  for (const [name, x, y] of rowsOf(model, section)) {
    const [px, py] = [numberOf(x), numberOf(y)];
    if (name === undefined || px === null || py === null) continue;
    const found = points.get(key(name));
    if (found) found.push({ x: px, y: py });
    else points.set(key(name), [{ x: px, y: py }]);
  }
  return points;
}

export function networkOf(model: Model): Network {
  const places = pointsOf(model, 'COORDINATES');
  const bends = pointsOf(model, 'VERTICES');
  const nodes: MapNode[] = [];
  const links: MapLink[] = [];
  const unplaced: Network['unplaced'] = [];
  // EPANET keeps the last place a file gives a node.
  const placeOf = (name: string | undefined): Point | undefined => (name === undefined ? undefined : places.get(key(name))?.at(-1));

  for (const section of ['JUNCTIONS', 'RESERVOIRS', 'TANKS'] as const) {
    for (const row of rowsOf(model, section)) {
      const id = row[0] as string;
      const kind = section === 'JUNCTIONS' ? 'junction' : storageKind(row);
      const at = placeOf(id);
      if (at) nodes.push({ id, kind, at });
      else unplaced.push({ id, kind });
    }
  }
  for (const [section, kind] of LINKS) {
    for (const row of rowsOf(model, section)) {
      const [id, from = '', to = ''] = row as [string, ...string[]];
      const [start, end] = [placeOf(from), placeOf(to)];
      const valve = kind === 'valve' ? (VALVES.find((type) => matches(row[4], type)) ?? null) : null;
      if (start && end) links.push({ id, kind, valve, path: [start, ...(bends.get(key(id)) ?? []), end], from, to });
      else unplaced.push({ id, kind });
    }
  }
  // Point by point, as a large network has more points than a call can take as arguments.
  let box: Box | null = null;
  for (const points of [nodes.map(({ at }) => at), ...links.map(({ path }) => path)]) {
    for (const { x, y } of points) {
      box ??= { minX: x, minY: y, maxX: x, maxY: y };
      box.minX = Math.min(box.minX, x);
      box.minY = Math.min(box.minY, y);
      box.maxX = Math.max(box.maxX, x);
      box.maxY = Math.max(box.maxY, y);
    }
  }
  return { nodes, links, box, unplaced };
}
