// A run of pipes from one node down to another, and how high everything is along it: the ground, the pipes and, from
// the results, the water. The model says what joins what; SWMM's results file says how deep and how long.
import { hasElevationOffsets, key, numberOf, rowsOf } from '../../compare/model';
import type { Model, Row, Section } from '../../compare/model';
import type { Output } from '../results/read';
import type { LinkKind } from './network';

/** A link as the model draws it, from its first node to its second. */
export interface Edge {
  id: string;
  kind: LinkKind;
  /** The names of its nodes, as SWMM compares them. */
  from: string;
  to: string;
  /** Where it is among the links of the results. */
  link: number;
  row: Row;
}
/** What joins what, among the nodes and links that the results know. */
export interface Web {
  /** Where a node is among the nodes of the results, by its name as SWMM compares it. */
  nodes: ReadonlyMap<string, number>;
  down: ReadonlyMap<string, readonly Edge[]>;
  up: ReadonlyMap<string, readonly Edge[]>;
}
export interface Stop {
  id: string;
  type: Output['nodes'][number]['type'];
  /** Where it is among the nodes of the results. */
  node: number;
  /** How far along the run. */
  at: number;
  invert: number;
  ground: number;
}
export interface Reach {
  id: string;
  link: number;
  kind: LinkKind;
  /** How long it is drawn: its own length, or a short step for a pump, weir, orifice or outlet, which have none. */
  run: number;
  /** The bottom of the pipe at its two ends. For what is not a pipe, where the water leaves and where it lands. */
  inInvert: number;
  outInvert: number;
  /** From the bottom to the top of a pipe. Zero for what is not a pipe. */
  height: number;
}
export interface Route {
  stops: Stop[];
  reaches: Reach[];
  length: number;
  /** The lowest and the highest that the run itself gets. */
  low: number;
  high: number;
}

const LINKS: readonly [Section, LinkKind][] = [['CONDUITS', 'conduit'], ['PUMPS', 'pump'], ['ORIFICES', 'orifice'], ['WEIRS', 'weir'], ['OUTLETS', 'outlet']];
/** The column that holds how high over the node the water leaves. A pump has none. */
const OFFSET: Partial<Record<LinkKind, number>> = { orifice: 4, weir: 4, outlet: 3 };

export function webOf(model: Model, output: Output): Web {
  const nodes = new Map(output.nodes.map(({ id }, index) => [key(id), index]));
  const links = new Map(output.links.map(({ id }, index) => [key(id), index]));
  const down = new Map<string, Edge[]>();
  const up = new Map<string, Edge[]>();
  for (const [section, kind] of LINKS) {
    for (const row of rowsOf(model, section)) {
      const [id, first, second] = row;
      if (id === undefined || first === undefined || second === undefined) continue;
      const [from, to, link] = [key(first), key(second), links.get(key(id))];
      // Without its numbers in the results there is nothing to draw of it.
      if (link === undefined || !nodes.has(from) || !nodes.has(to) || from === to) continue;
      const edge: Edge = { id, kind, from, to, link, row };
      down.set(from, [...(down.get(from) ?? []), edge]);
      up.set(to, [...(up.get(to) ?? []), edge]);
    }
  }
  return { nodes, down, up };
}

/** Every node that the water of this one can reach, the nearest first, each with the link that it gets there by. */
export function below(web: Web, from: string): Map<string, Edge> {
  const reached = new Map<string, Edge>();
  const queue = [from];
  for (let at = 0; at < queue.length; at += 1) {
    for (const edge of web.down.get(queue[at] as string) ?? []) {
      if (edge.to === from || reached.has(edge.to)) continue;
      reached.set(edge.to, edge);
      queue.push(edge.to);
    }
  }
  return reached;
}

/** The links that lead from a node down to one of those that `below` found for it. */
export function wayDown(reached: ReadonlyMap<string, Edge>, from: string, to: string): Edge[] | null {
  const edges: Edge[] = [];
  for (let at = to; at !== from;) {
    const edge = reached.get(at);
    if (!edge) return null;
    edges.push(edge);
    at = edge.from;
  }
  return edges.reverse();
}

/**
 * The run that says the most about a node, or about a link: from the far end of the longest branch above it, through
 * it, and down with the most water to where the pipes end. `weight` is what a link carries at its peak.
 */
export function through(web: Web, part: string | Edge, output: Output, weight: (edge: Edge) => number): { from: string; edges: Edge[] } {
  const lengthOf = ({ link }: Edge): number => Math.max(output.links[link]?.length ?? 0, 1);
  // The longest way up from each node, counted once. A loop is cut where it comes back to itself.
  const longest = new Map<string, number>();
  // Without a function that calls itself: a trunk sewer can be thousands of pipes long.
  const climbing = new Set<string>();
  const reach = (start: string): number => {
    const stack: { at: string; edges: readonly Edge[]; next: number; most: number }[] = [];
    const climb = (at: string): void => {
      climbing.add(at);
      stack.push({ at, edges: web.up.get(at) ?? [], next: 0, most: 0 });
    };
    if (!longest.has(start)) climb(start);
    for (let top = stack.at(-1); top !== undefined; top = stack.at(-1)) {
      const edge = top.edges[top.next];
      if (edge === undefined) {
        climbing.delete(top.at);
        longest.set(top.at, top.most);
        stack.pop();
        continue;
      }
      const known = longest.get(edge.from) ?? (climbing.has(edge.from) ? 0 : undefined);
      // What is not known yet is climbed first, and this link is looked at again after it.
      if (known === undefined) climb(edge.from);
      else {
        top.most = Math.max(top.most, known + lengthOf(edge));
        top.next += 1;
      }
    }
    return longest.get(start) as number;
  };
  const [top, foot, middle] = typeof part === 'string' ? [part, part, []] : [part.from, part.to, [part]];
  const seen = new Set([top, foot]);
  const above: Edge[] = [];
  for (let at = top; ;) {
    const next = (web.up.get(at) ?? []).filter((edge) => !seen.has(edge.from))
      .reduce<Edge | null>((best, edge) => (best === null || reach(edge.from) + lengthOf(edge) > reach(best.from) + lengthOf(best) ? edge : best), null);
    if (!next) break;
    above.unshift(next);
    seen.add(next.from);
    at = next.from;
  }
  const under: Edge[] = [];
  for (let at = foot; ;) {
    const next = (web.down.get(at) ?? []).filter((edge) => !seen.has(edge.to))
      .reduce<Edge | null>((best, edge) => (best === null || weight(edge) > weight(best) ? edge : best), null);
    if (!next) break;
    under.push(next);
    seen.add(next.to);
    at = next.to;
  }
  return { from: above[0]?.from ?? top, edges: [...above, ...middle, ...under] };
}

/** The numbers of a run of links that follow each other from `from`. Null when it is not one. */
export function routeOf(model: Model, output: Output, web: Web, from: string, edges: readonly Edge[]): Route | null {
  const first = web.nodes.get(from);
  if (first === undefined || edges.length === 0) return null;
  const elevations = hasElevationOffsets(model);
  const piped = edges.reduce((sum, { kind, link }) => sum + (kind === 'conduit' ? output.links[link]?.length ?? 0 : 0), 0);
  // Long enough to see, short enough not to pass for a pipe.
  const step = piped > 0 ? piped * 0.03 : 10;
  const nodeOf = (index: number): { id: string; type: Stop['type']; invert: number; depth: number } => {
    const { id, type, invert, maxDepth } = output.nodes[index] as Output['nodes'][number];
    return { id, type, invert, depth: maxDepth };
  };
  const start = nodeOf(first);
  const stops: Stop[] = [{ id: start.id, type: start.type, node: first, at: 0, invert: start.invert, ground: start.invert + start.depth }];
  const reaches: Reach[] = [];
  let at = from;
  for (const edge of edges) {
    const [upper, lower] = [stops.at(-1) as Stop, web.nodes.get(edge.to)];
    if (edge.from !== at || lower === undefined) return null;
    const saved = output.links[edge.link] as Output['links'][number];
    const end = nodeOf(lower);
    // A star, or nothing, is the bottom of the node.
    const height = (word: string | undefined, invert: number): number => {
      const value = numberOf(word);
      return value === null ? invert : elevations ? value : invert + value;
    };
    const piping = edge.kind === 'conduit';
    const column = OFFSET[edge.kind];
    const reach: Reach = {
      id: edge.id,
      link: edge.link,
      kind: edge.kind,
      run: piping && saved.length > 0 ? saved.length : step,
      inInvert: piping ? height(edge.row[5], upper.invert) : column === undefined ? upper.invert : height(edge.row[column], upper.invert),
      outInvert: piping ? height(edge.row[6], end.invert) : end.invert,
      height: piping ? saved.maxDepth : 0,
    };
    reaches.push(reach);
    // SWMM raises a node that is lower than the top of a pipe. A file that it did not run may not have been.
    upper.ground = Math.max(upper.ground, reach.inInvert + reach.height);
    stops.push({ id: end.id, type: end.type, node: lower, at: upper.at + reach.run, invert: end.invert, ground: Math.max(end.invert + end.depth, reach.outInvert + reach.height) });
    at = edge.to;
  }
  const length = (stops.at(-1) as Stop).at;
  return {
    stops,
    reaches,
    length,
    low: Math.min(...stops.map(({ invert }) => invert), ...reaches.flatMap(({ inInvert, outInvert }) => [inInvert, outInvert])),
    high: Math.max(...stops.map(({ ground }) => ground)),
  };
}

/** The time when the run holds the most water: the one to look at first. */
export function fullest(output: Output, route: Route): number {
  const depth = new Float64Array(output.periods);
  for (const { node } of route.stops) output.series('node', node, 'depth').forEach((value, period) => { depth[period] = (depth[period] as number) + value; });
  let best = 0;
  for (let period = 1; period < depth.length; period += 1) if ((depth[period] as number) > (depth[best] as number)) best = period;
  return best;
}

/**
 * Where the water is in a pipe of the run, for a head at each of its ends: never under the pipe and, for the part that
 * is filled, never over its top. What is over the top is pressure, and belongs to the line of the heads.
 */
export function inPipe({ inInvert, outInvert, height }: Reach, headIn: number, headOut: number): { up: number; down: number } {
  return { up: Math.min(Math.max(headIn, inInvert), inInvert + height), down: Math.min(Math.max(headOut, outInvert), outInvert + height) };
}
