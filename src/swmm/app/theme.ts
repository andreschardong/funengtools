// Colouring the map by a number: a property of every part, or what a run made of it. The numbers fall into at most
// five classes, light to dark, and the legend names each class. The classes come from the whole run, so a colour means
// the same at every time of it.
import { hasElevationOffsets, key, numberOf, rowsOf } from '../../compare/model';
import type { Model, Section } from '../../compare/model';
import { slopeFor } from '../edit/slopes';
import type { Output } from '../results/read';
import type { Report } from '../results/report';
import type { Summary } from '../results/summary';

/** What can be coloured: the links, the nodes and the subcatchments. */
export type Themed = 'link' | 'node' | 'area';
export const THEMED: readonly Themed[] = ['link', 'node', 'area'];
/** The steps of a colour scale. */
export const TONES = 5;

export type UnitOf = 'length' | 'flow' | 'speed' | 'rain' | 'area' | 'percent' | 'none';
export interface Measure {
  id: string;
  of: Themed;
  /** In the menu and over the legend. */
  name: string;
  /** Whether the model has it, or only a run of the model. */
  from: 'model' | 'run';
  unit: UnitOf;
  /** What it is at one time of a run, where the results have that. */
  timed?: { name: string; variable: string };
  /** Edges that mean something, where the numbers have them. */
  edges?: readonly number[];
  /** Less is worse, so less is darker. */
  reversed?: boolean;
}

export const MEASURES: readonly Measure[] = [
  { id: 'flow', of: 'link', name: 'Peak flow', from: 'run', unit: 'flow', timed: { name: 'Flow', variable: 'flow' } },
  { id: 'velocity', of: 'link', name: 'Peak velocity', from: 'run', unit: 'speed', timed: { name: 'Velocity', variable: 'velocity' } },
  { id: 'filled', of: 'link', name: 'Fullest in the run', from: 'run', unit: 'percent', timed: { name: 'How full', variable: 'capacity' }, edges: [25, 50, 75, 100] },
  { id: 'used', of: 'link', name: 'Peak flow, of its full flow', from: 'run', unit: 'percent', edges: [25, 50, 75, 100] },
  { id: 'size', of: 'link', name: 'Diameter or height', from: 'model', unit: 'length' },
  { id: 'slope', of: 'link', name: 'Slope', from: 'model', unit: 'percent' },
  { id: 'length', of: 'link', name: 'Length', from: 'model', unit: 'length' },
  { id: 'roughness', of: 'link', name: 'Roughness', from: 'model', unit: 'none' },
  { id: 'depth', of: 'node', name: 'Deepest water', from: 'run', unit: 'length', timed: { name: 'Depth of water', variable: 'depth' } },
  { id: 'head', of: 'node', name: 'Highest water level', from: 'run', unit: 'length', timed: { name: 'Water level', variable: 'head' } },
  { id: 'room', of: 'node', name: 'Least room under the rim', from: 'run', unit: 'length', timed: { name: 'Room under the rim', variable: 'head' }, reversed: true },
  { id: 'invert', of: 'node', name: 'Invert elevation', from: 'model', unit: 'length' },
  { id: 'rim', of: 'node', name: 'Depth to the rim', from: 'model', unit: 'length' },
  { id: 'runoff', of: 'area', name: 'Runoff', from: 'run', unit: 'rain' },
  { id: 'peak', of: 'area', name: 'Peak runoff', from: 'run', unit: 'flow', timed: { name: 'Runoff', variable: 'runoff' } },
  { id: 'share', of: 'area', name: 'Share of the rain that ran off', from: 'run', unit: 'percent', edges: [20, 40, 60, 80] },
  { id: 'area', of: 'area', name: 'Area', from: 'model', unit: 'area' },
  { id: 'imperv', of: 'area', name: 'Impervious share', from: 'model', unit: 'percent', edges: [20, 40, 60, 80] },
];
export const measureOf = (of: Themed, id: string): Measure | null => MEASURES.find((one) => one.of === of && one.id === id) ?? null;

// ---------------------------------------------------------------- classes

export interface Classes {
  /** Where each class after the first starts, rising. */
  edges: number[];
  /** A name for every class, without the unit: "under 0.3", "0.3 to 0.6", "1.2 and over", or the value itself. */
  names: string[];
  /** The step of the scale that each class takes, from 1 to TONES. */
  tones: number[];
  /** The decimals that the names are written with. */
  places: number;
}

/** The steps of the scale for fewer classes than it has: spread over it, so that two classes are not two near-whites. */
const SPREAD: readonly (readonly number[])[] = [[], [3], [2, 4], [1, 3, 5], [1, 2, 4, 5], [1, 2, 3, 4, 5]];

/**
 * The classes that some numbers fall into. Few different numbers, such as the diameters of a subdivision, are a class
 * each. Many are split at round numbers so that each class holds about as many, and at zero when they are on both
 * sides of it. What is not a number is in no class.
 */
export function classesOf(values: Iterable<number>, format: (value: number, places: number) => string, { edges: fixed, reversed = false }: Pick<Measure, 'edges' | 'reversed'> = {}): Classes | null {
  const sorted = [...values].filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const [least, most] = [sorted[0] as number, sorted.at(-1) as number];
  const toned = (count: number): number[] => {
    const tones = [...(SPREAD[count] as readonly number[])];
    return reversed ? tones.reverse() : tones;
  };
  const distinct = [...new Set(sorted)];
  if (!fixed && distinct.length <= TONES) {
    const places = Math.min(Math.max(...distinct.map(placesOf)), 6);
    return {
      edges: distinct.slice(1).map((value, i) => (value + (distinct[i] as number)) / 2),
      names: distinct.map((value) => format(value, places)),
      tones: toned(distinct.length),
      places,
    };
  }
  let edges: number[];
  let places: number;
  if (fixed) {
    edges = [...fixed];
    places = Math.max(...fixed.map(placesOf));
  } else {
    const at = (share: number): number => sorted[Math.min(Math.floor(share * sorted.length), sorted.length - 1)] as number;
    // Edges at 1, 2 or 5 times a power of ten: 103.2 and 104.7 stay apart, and 1,234 and 2,345 lose their last digits.
    // How round depends on where the edges lie, between the lowest and the highest fifth of the numbers, and not on
    // the few that are far off: one pipe that falls like a waterfall must not make every edge of the slopes a zero.
    const spread = at(1 - 1 / TONES) - at(1 / TONES);
    const rough = spread > 0 ? spread / 10 : (most - least) / 20;
    const power = 10 ** Math.floor(Math.log10(rough));
    const unit = (rough / power >= 5 ? 5 : rough / power >= 2 ? 2 : 1) * power;
    places = Math.max(-Math.floor(Math.log10(power)), 0);
    const round = (value: number): number => Number((Math.round(value / unit) * unit).toFixed(Math.min(places, 12)));
    const cut = (share: number): number => round(at(share));
    edges = [...new Set(Array.from({ length: TONES - 1 }, (_, i) => cut((i + 1) / TONES)))].filter((edge) => edge > least && edge <= most).sort((a, b) => a - b);
    if (least < 0 && most > 0 && !edges.includes(0)) {
      // Uphill and downhill, or under and over a datum: zero is the edge that the eye looks for.
      const nearest = edges.reduce((best, edge, i) => (Math.abs(edge) < Math.abs(edges[best] as number) ? i : best), 0);
      if (edges.length >= TONES - 1) edges.splice(nearest, 1);
      edges = [...edges, 0].sort((a, b) => a - b);
    }
    if (edges.length === 0) edges = [round((least + most) / 2)].filter((edge) => edge > least && edge <= most);
  }
  // Zero is zero with any number of decimals.
  const text = (value: number): string => format(value, value === 0 ? 0 : places);
  const names = edges.length === 0
    ? [`${text(least)} to ${text(most)}`]
    : [`under ${text(edges[0] as number)}`, ...edges.slice(1).map((edge, i) => `${text(edges[i] as number)} to ${text(edge)}`), `${text(edges.at(-1) as number)} and over`];
  return { edges, names, tones: toned(edges.length + 1), places };
}

/** The decimals that a number is written with, up to six. */
function placesOf(value: number): number {
  for (let places = 0; places < 6; places += 1) if (Math.abs(value - Number(value.toFixed(places))) < 1e-9 * Math.max(Math.abs(value), 1)) return places;
  return 6;
}

/** The class of a number, from 0, or -1 for what is not a number. */
export function classOf(value: number, edges: readonly number[]): number {
  if (!Number.isFinite(value)) return -1;
  let at = 0;
  while (at < edges.length && value >= (edges[at] as number)) at += 1;
  return at;
}

/** The step of the scale of every number, from 1, or 0 for what is not a number. */
export function tonesOf(values: ArrayLike<number>, { edges, tones }: Classes, into: Uint8Array = new Uint8Array(values.length)): Uint8Array {
  for (let i = 0; i < values.length; i += 1) {
    const at = classOf(values[i] as number, edges);
    into[i] = at < 0 ? 0 : tones[at] as number;
  }
  return into;
}

// ---------------------------------------------------------------- the numbers

const NODE_HOMES: readonly Section[] = ['JUNCTIONS', 'OUTFALLS', 'STORAGE', 'DIVIDERS'];

/** A number of every part of the model that has it, by the name of the part in capitals. Percentages are in percent. */
export function ofModel(model: Model, measure: Measure): Map<string, number> {
  const found = new Map<string, number>();
  const put = (name: string | undefined, value: number | null): void => {
    if (name !== undefined && value !== null && Number.isFinite(value)) found.set(key(name), value);
  };
  const column = (section: Section, at: number): void => {
    for (const row of rowsOf(model, section)) put(row[0], numberOf(row[at]));
  };
  if (measure.of === 'link') {
    if (measure.id === 'size') column('XSECTIONS', 2);
    else if (measure.id === 'length') column('CONDUITS', 3);
    else if (measure.id === 'roughness') column('CONDUITS', 4);
    else if (measure.id === 'slope') {
      const inverts = new Map<string, number>();
      for (const home of NODE_HOMES) for (const row of rowsOf(model, home)) if (row[0] !== undefined && numberOf(row[1]) !== null) inverts.set(key(row[0]), numberOf(row[1]) as number);
      const byElevation = hasElevationOffsets(model);
      // An offset is a height above the node, or with elevation offsets the invert of the pipe itself, which SWMM never puts below the node.
      const end = (invert: number, offset: string | undefined): number => {
        const value = numberOf(offset) ?? 0;
        return byElevation ? (offset === undefined || offset === '*' ? invert : Math.max(value, invert)) : invert + value;
      };
      for (const row of rowsOf(model, 'CONDUITS')) {
        const [up, down, length] = [inverts.get(key(row[1] ?? '')), inverts.get(key(row[2] ?? '')), numberOf(row[3])];
        if (up !== undefined && down !== undefined && length !== null && length > 0) put(row[0], slopeFor(end(up, row[5]) - end(down, row[6]), length) * 100);
      }
    }
  } else if (measure.of === 'node') {
    if (measure.id === 'invert') for (const home of NODE_HOMES) column(home, 1);
    // An outfall and a divider have no rim.
    else if (measure.id === 'rim') for (const home of ['JUNCTIONS', 'STORAGE'] as const) column(home, 2);
  } else if (measure.id === 'area') column('SUBCATCHMENTS', 3);
  else if (measure.id === 'imperv') column('SUBCATCHMENTS', 4);
  return found;
}

/** What a run made of every part, by its name in capitals: the peaks of SWMM's report where it has them. */
export function ofRun(measure: Measure, { output, summary, report }: { output: Output; summary: Summary; report: Report }): Map<string, number> {
  const found = new Map<string, number>();
  const put = (name: string, value: number | null | undefined): void => {
    if (value !== null && value !== undefined && Number.isFinite(value)) found.set(key(name), value);
  };
  if (measure.of === 'link') {
    const rows = new Map((report.linkFlow ?? []).map((row) => [key(row.id), row]));
    summary.links.forEach((own) => {
      const row = rows.get(key(own.id));
      if (measure.id === 'flow') put(own.id, Math.abs(row?.flow ?? own.flow.value));
      else if (measure.id === 'velocity') put(own.id, row ? row.velocity : own.velocity.value);
      // Of the results at the report times, as the map of one time is: the report has the depth and not the share that is filled.
      else if (measure.id === 'filled' && own.type === 'conduit') put(own.id, own.capacity.value * 100);
      else if (measure.id === 'used' && row?.flowRatio != null) put(own.id, row.flowRatio * 100);
    });
  } else if (measure.of === 'node') {
    const rows = new Map((report.nodeDepth ?? []).map((row) => [key(row.id), row]));
    summary.nodes.forEach((own, i) => {
      const row = rows.get(key(own.id));
      const node = output.nodes[i];
      const head = row?.maxHGL ?? own.head.value;
      if (measure.id === 'depth') put(own.id, row?.maxDepth ?? own.depth.value);
      else if (measure.id === 'head') put(own.id, head);
      // An outfall has no rim to stay under, whatever depth the file gives it.
      else if (measure.id === 'room' && node && node.type !== 'outfall' && node.maxDepth > 0) put(own.id, Math.max(node.invert + node.maxDepth - head, 0));
    });
  } else {
    const rows = new Map((report.subcatchmentRunoff ?? []).map((row) => [key(row.id), row]));
    summary.subcatchments.forEach((own) => {
      const row = rows.get(key(own.id));
      if (measure.id === 'runoff') put(own.id, row?.runoff);
      else if (measure.id === 'peak') put(own.id, row?.peakRunoff ?? own.runoff.value);
      else if (measure.id === 'share') put(own.id, row ? row.coefficient * 100 : null);
    });
  }
  return found;
}

/**
 * The numbers of one report time, for parts in the order that they are drawn in. It fills an array from one record of
 * the results, or is null for a measure that has no time.
 */
export function atTime(measure: Measure, output: Output, names: readonly string[]): ((record: Float32Array, into: Float32Array) => void) | null {
  const { timed } = measure;
  if (!timed) return null;
  const kind = measure.of === 'area' ? 'subcatchment' : measure.of;
  const parts: readonly { id: string }[] = kind === 'subcatchment' ? output.subcatchments : kind === 'node' ? output.nodes : output.links;
  const indexOf = new Map(parts.map(({ id }, i) => [key(id), i]));
  const columns = Int32Array.from(names, (name) => {
    const index = indexOf.get(key(name));
    if (index === undefined) return -1;
    // How full is a pipe's own number: a pump has its setting there.
    if (measure.id === 'filled' && output.links[index]?.type !== 'conduit') return -1;
    if (measure.id === 'room' && (output.nodes[index]?.type === 'outfall' || !((output.nodes[index]?.maxDepth ?? 0) > 0))) return -1;
    return output.column(kind, index, timed.variable as never);
  });
  const rims = measure.id === 'room' ? Float64Array.from(names, (name) => {
    const node = output.nodes[indexOf.get(key(name)) ?? -1];
    return node ? node.invert + node.maxDepth : NaN;
  }) : null;
  const scale = measure.unit === 'percent' ? 100 : 1;
  const sign = measure.id === 'flow' || measure.id === 'velocity';
  return (record, into) => {
    for (let i = 0; i < columns.length; i += 1) {
      const column = columns[i] as number;
      const value = column < 0 ? NaN : record[column] as number;
      into[i] = rims ? Math.max((rims[i] as number) - value, 0) : (sign ? Math.abs(value) : value) * scale;
    }
  };
}

/**
 * One part through the whole run: its number at every report time, the same number that `atTime` gives the map. Null for
 * a measure without a time, and for a part that has no such number: a pump is never "full", and an outfall has no rim.
 */
export function throughRun(measure: Measure, output: Output, name: string): Float32Array | null {
  const { timed } = measure;
  if (!timed) return null;
  const kind = measure.of === 'area' ? 'subcatchment' : measure.of;
  const parts: readonly { id: string }[] = kind === 'subcatchment' ? output.subcatchments : kind === 'node' ? output.nodes : output.links;
  const index = parts.findIndex(({ id }) => key(id) === key(name));
  if (index < 0) return null;
  if (measure.id === 'filled' && output.links[index]?.type !== 'conduit') return null;
  const node = measure.id === 'room' ? output.nodes[index] : undefined;
  if (measure.id === 'room' && (!node || node.type === 'outfall' || !(node.maxDepth > 0))) return null;
  const values = output.series(kind, index, timed.variable as never);
  const rim = node ? node.invert + node.maxDepth : null;
  const scale = measure.unit === 'percent' ? 100 : 1;
  const sign = measure.id === 'flow' || measure.id === 'velocity';
  return values.map((value) => (rim !== null ? Math.max(rim - value, 0) : (sign ? Math.abs(value) : value) * scale));
}
