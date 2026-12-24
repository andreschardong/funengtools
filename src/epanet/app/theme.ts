// Colouring the map by a number of the run. The numbers fall into at most five classes, light to dark, and the legend
// names each class. The classes come from the whole run, so a colour means the same at every time of it. The classes
// and the steps are those of the SWMM page, so that a colour is read the same way on both.
import type { Output } from '../results/read';
import { isPipe } from '../results/units';
import type { Variable } from '../results/units';
import { farthest, rangeOf } from './extremes';
import type { Extremes } from './extremes';

/** What can be coloured. */
export type Themed = 'link' | 'node';
export const THEMED: readonly Themed[] = ['node', 'link'];
/** The steps of a colour scale. */
export const TONES = 5;

export type MeasureId = 'pressure' | 'head' | 'demand' | 'velocity' | 'flow' | 'headloss';
export interface Measure {
  id: MeasureId & Variable;
  of: Themed;
  /** In the menu. */
  name: string;
  /** What the map shows of it for the whole run: "The lowest pressure of the run". */
  whole: string;
  /** Edges that mean something, where the numbers have them. */
  edges?: readonly number[];
  /** Less is worse, so less is darker. */
  reversed?: boolean;
}

/** The first of each kind is what the map starts with. */
export const MEASURES: readonly Measure[] = [
  { id: 'pressure', of: 'node', name: 'Pressure', whole: 'Lowest of the run', reversed: true },
  { id: 'head', of: 'node', name: 'Head', whole: 'Lowest of the run' },
  { id: 'demand', of: 'node', name: 'Demand', whole: 'Highest of the run' },
  { id: 'velocity', of: 'link', name: 'Velocity', whole: 'Highest of the run' },
  { id: 'flow', of: 'link', name: 'Flow', whole: 'Highest of the run' },
  { id: 'headloss', of: 'link', name: 'Head loss', whole: 'Highest of the run' },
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
 * The classes that some numbers fall into. A few different and short numbers are a class each. Others are split at round
 * numbers so that each class holds about as many, and at zero when they are on both sides of it. What is not a number is
 * in no class.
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
  const written = distinct.length <= TONES ? Math.max(...distinct.map(decimalsOf)) : Infinity;
  // The five pressures of a small model have six decimals each, and make better edges than names.
  if (!fixed && written <= 2) {
    const places = written;
    return {
      edges: distinct.slice(1).map((value, i) => (value + (distinct[i] as number)) / 2),
      names: distinct.map((value) => format(value, places)),
      tones: toned(distinct.length),
      places,
    };
  }
  if (!fixed && least === most) {
    const places = Math.min(Math.max(2 - Math.floor(Math.log10(Math.abs(least))), 0), 6);
    return { edges: [], names: [format(least, places)], tones: toned(1), places };
  }
  let edges: number[];
  let places: number;
  if (fixed) {
    edges = [...fixed];
    places = Math.max(...fixed.map(decimalsOf));
  } else {
    const at = (share: number): number => sorted[Math.min(Math.floor(share * sorted.length), sorted.length - 1)] as number;
    // Edges at 1, 2 or 5 times a power of ten: 103.2 and 104.7 stay apart, and 1,234 and 2,345 lose their last digits.
    // How round depends on where the edges lie, between the lowest and the highest fifth of the numbers, and not on
    // the few that are far off: one valve that the water shoots through must not make every edge of the velocities a zero.
    const spread = at(1 - 1 / TONES) - at(1 / TONES);
    const rough = spread > 0 ? spread / 10 : (most - least) / 20;
    const power = 10 ** Math.floor(Math.log10(rough));
    const unit = (rough / power >= 5 ? 5 : rough / power >= 2 ? 2 : 1) * power;
    places = Math.max(-Math.floor(Math.log10(power)), 0);
    const round = (value: number): number => Number((Math.round(value / unit) * unit).toFixed(Math.min(places, 12)));
    const cut = (share: number): number => round(at(share));
    edges = [...new Set(Array.from({ length: TONES - 1 }, (_, i) => cut((i + 1) / TONES)))].filter((edge) => edge > least && edge <= most).sort((a, b) => a - b);
    if (least < 0 && most > 0 && !edges.includes(0)) {
      // Pressure that is there and pressure that is not: zero is the edge that the eye looks for.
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
function decimalsOf(value: number): number {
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

/**
 * Whether a part has the number at all. The pressure of a tank is the depth of its water, and its demand is what flows
 * in. EPANET gives a pump no velocity, and the head loss of a pump or a valve is not for each 1000 of length.
 */
function has({ id }: Measure, output: Output, index: number): boolean {
  if (id === 'pressure' || id === 'demand') return output.nodes[index]?.type === 'junction';
  if (id === 'velocity') return output.links[index]?.type !== 'pump';
  if (id === 'headloss') return isPipe(output.links[index]?.type ?? 'pump');
  return true;
}

/** Where some parts are in the results, by name: -1 for one that they do not have. */
export function placesOf(output: Output, of: Themed, names: readonly string[]): Int32Array {
  const parts: readonly { id: string }[] = of === 'node' ? output.nodes : output.links;
  const indexOf = new Map(parts.map(({ id }, i) => [id, i]));
  return Int32Array.from(names, (name) => indexOf.get(name) ?? -1);
}
const columnOf = (measure: Measure, output: Output, index: number): number => (index < 0 || !has(measure, output, index) ? -1 : output.column(measure.of, index, measure.id as never));

/** The number that the whole run is coloured by, for each of the parts at these places. Not a number for one without it. */
export function ofRun(measure: Measure, output: Output, extremes: Extremes, places: Int32Array): Float64Array {
  return Float64Array.from(places, (index) => {
    if (columnOf(measure, output, index) < 0) return NaN;
    const range = rangeOf(output, extremes, measure.of, index, measure.id as never);
    if (measure.of === 'link') return Math.abs(farthest(range));
    return measure.id === 'demand' ? range.high : range.low;
  });
}

/** Reads the same number at one report time, from one record of the results into an array. The sign of a flow is only a direction. */
export function atTime(measure: Measure, output: Output, places: Int32Array): (record: Float32Array, into: Float64Array) => void {
  const columns = places.map((index) => columnOf(measure, output, index));
  return (record, into) => {
    for (let i = 0; i < columns.length; i += 1) {
      const column = columns[i] as number;
      const value = column < 0 ? NaN : record[column] as number;
      into[i] = measure.of === 'link' ? Math.abs(value) : value;
    }
  };
}
