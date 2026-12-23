// Where the parts of a model are on its map, and which other files it reads. From the .inp file, as SWMM reads it.
import { key, numberOf, rowsOf } from '../../compare/model';
import type { Model, Section } from '../../compare/model';

export interface Point { x: number; y: number }
export type NodeKind = 'junction' | 'outfall' | 'storage' | 'divider';
export type LinkKind = 'conduit' | 'pump' | 'orifice' | 'weir' | 'outlet';
export interface MapNode { id: string; kind: NodeKind; at: Point }
export interface MapLink { id: string; kind: LinkKind; path: Point[]; from: string; to: string }
export interface MapArea { id: string; outline: Point[]; outlet: string }
export interface MapGauge { id: string; at: Point }
export interface Box { minX: number; minY: number; maxX: number; maxY: number }
export interface Network {
  nodes: MapNode[];
  links: MapLink[];
  areas: MapArea[];
  gauges: MapGauge[];
  /** Around everything that has a place, or null when nothing has one. */
  box: Box | null;
  /** Nodes, links, subcatchments and rain gauges that the file gives no place. */
  unplaced: number;
}

const NODES: readonly [Section, NodeKind][] = [['JUNCTIONS', 'junction'], ['OUTFALLS', 'outfall'], ['STORAGE', 'storage'], ['DIVIDERS', 'divider']];
const LINKS: readonly [Section, LinkKind][] = [['CONDUITS', 'conduit'], ['PUMPS', 'pump'], ['ORIFICES', 'orifice'], ['WEIRS', 'weir'], ['OUTLETS', 'outlet']];

/** The points of a drawing section, by the name they belong to, in the order of the file. */
function pointsOf(model: Model, section: Section): Map<string, Point[]> {
  const points = new Map<string, Point[]>();
  for (const [name, x, y] of rowsOf(model, section)) {
    const [px, py] = [numberOf(x), numberOf(y)];
    if (name === undefined || px === null || py === null) continue;
    const id = key(name);
    points.set(id, [...(points.get(id) ?? []), { x: px, y: py }]);
  }
  return points;
}

export function networkOf(model: Model): Network {
  const places = pointsOf(model, 'COORDINATES');
  const bends = pointsOf(model, 'VERTICES');
  const outlines = pointsOf(model, 'POLYGONS');
  const nodes: MapNode[] = [];
  const links: MapLink[] = [];
  let unplaced = 0;
  for (const [section, kind] of NODES) {
    for (const [name] of rowsOf(model, section)) {
      // SWMM keeps the last place a file gives a node.
      const at = name === undefined ? undefined : places.get(key(name))?.at(-1);
      if (name !== undefined && at) nodes.push({ id: name, kind, at });
      else unplaced += 1;
    }
  }
  for (const [section, kind] of LINKS) {
    for (const [name, from, to] of rowsOf(model, section)) {
      const [start, end] = [from, to].map((node) => (node === undefined ? undefined : places.get(key(node))?.at(-1)));
      if (name !== undefined && start && end) links.push({ id: name, kind, path: [start, ...(bends.get(key(name)) ?? []), end], from: from as string, to: to as string });
      else unplaced += 1;
    }
  }
  const areas: MapArea[] = [];
  for (const [name, , outlet] of rowsOf(model, 'SUBCATCHMENTS')) {
    const outline = name === undefined ? undefined : outlines.get(key(name));
    if (name !== undefined && outline && outline.length > 2) areas.push({ id: name, outline, outlet: outlet ?? '' });
    // Many a model from practice has its subcatchments as numbers only.
    else unplaced += 1;
  }
  const symbols = pointsOf(model, 'SYMBOLS');
  const gauges: MapGauge[] = rowsOf(model, 'RAINGAGES').flatMap(([name]) => {
    const at = name === undefined ? undefined : symbols.get(key(name))?.at(-1);
    if (name === undefined || !at) unplaced += 1;
    return name !== undefined && at ? [{ id: name, at }] : [];
  });
  const all = [...nodes.map(({ at }) => at), ...links.flatMap(({ path }) => path), ...areas.flatMap(({ outline }) => outline), ...gauges.map(({ at }) => at)];
  const box = all.length === 0 ? null : all.reduce<Box>((found, { x, y }) => ({
    minX: Math.min(found.minX, x), minY: Math.min(found.minY, y), maxX: Math.max(found.maxX, x), maxY: Math.max(found.maxY, y),
  }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
  return { nodes, links, areas, gauges, box, unplaced };
}

const baseName = (path: string): string => path.split(/[\\/]/).at(-1) as string;
const after = (row: readonly string[], word: string): string | undefined => {
  const at = row.findIndex((part) => key(part) === word);
  return at < 0 ? undefined : row[at + 1];
};

/** The names of the files that the model reads: rain, climate, time series and what [FILES] says to use. */
export function filesOf(model: Model): string[] {
  const named = [
    ...rowsOf(model, 'RAINGAGES').map((row) => (key(row[4] ?? '') === 'FILE' ? row[5] : undefined)),
    ...rowsOf(model, 'TIMESERIES').map((row) => (key(row[1] ?? '') === 'FILE' ? row[2] : undefined)),
    ...rowsOf(model, 'TEMPERATURE').map((row) => (key(row[0] ?? '') === 'FILE' ? row[1] : undefined)),
    ...rowsOf(model, 'FILES').map((row) => (key(row[0] ?? '') === 'USE' ? row[2] : undefined)),
    ...rowsOf(model, 'RDII').map((row) => after(row, 'FILE')),
  ];
  const seen = new Set<string>();
  return named.flatMap((path) => {
    if (path === undefined || path === '') return [];
    const name = baseName(path);
    if (seen.has(key(name))) return [];
    seen.add(key(name));
    return [name];
  });
}
