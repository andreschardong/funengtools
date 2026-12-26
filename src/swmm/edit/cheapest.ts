// The cheapest way to stop the flooding of a model: which round pipes to lay larger, and where to put a tank. SWMM is the
// judge. A design holds when SWMM's own report has no flooding under the rain of the model and a margin on top, and of
// the designs that hold the one that costs least by the user's prices is kept. The search starts from designs that hold,
// takes out of them whatever SWMM shows can go, tears up a part, mends it another way, and keeps what came out cheaper.
// It proves nothing: there may be a cheaper design that it did not come upon.
import { isDynamic, isMetric, key, numberOf, numberRead, optionOf, rowsOf } from '../../compare/model';
import type { Model, Section } from '../../compare/model';
import { dayRead } from '../../compare/rain';
import type { Report } from '../results/report';
import { addRows, changeRows, modelOf, replaceRows, rowsNamed, setLines } from './doc';
import type { Doc } from './doc';
import { rowOf, write } from './objects';
import { bottomOf, endLevel, rimOf } from './pipes';
import { diameterOf, inFile, ratiosOf, resized, sizePipes } from './sizing';
import type { Resize } from './sizing';
import { freeName } from './tables';

/** What a pipe of one size costs in the ground, for each metre or foot of its length. The size is in millimetres or inches. */
export interface PipePrice { size: number; price: number }
export interface Prices {
  /** The sizes there are to choose from, in rising order, each with its price. */
  pipes: readonly PipePrice[];
  /** What each metre (or foot) of depth beyond FREE_DEPTH adds to the price of a pipe, as a share: 0.1 for 10%. */
  deeper: number;
  /** What a tank costs before its first cubic metre (or foot), and what each of them adds. */
  tank: number;
  volume: number;
}
export interface Wish {
  prices: Prices;
  /** How much more rain than the model has a design must hold: 0.2 for 20%. */
  margin: number;
  /** Whether tanks may be built, or pipes only. */
  tanks: boolean;
  /** Whether a pipe that is laid new may not run into a smaller round one. */
  downstream: boolean;
  /** The least cover over the top of a new pipe at both of its ends, in metres or feet. */
  cover: number;
  /** By how much the peak at an outfall may rise, as a share of what it is now: 0.1 for 10%. Null where it may rise as it will. */
  outfall: number | null;
}

/** The depth to the bottom of a pipe that its price includes, in metres or feet. */
export const freeDepth = (metric: boolean): number => (metric ? 2.5 : 8);
/** The least depth of a manhole that a tank can stand at. */
const tankDepth = (metric: boolean): number => (metric ? 1.8 : 6);
/** The volumes that the search tries, in cubic metres or cubic feet. */
const VOLUMES = { metric: [50, 100, 150, 200, 300, 400, 600, 800, 1000, 1400, 2000, 3000], us: [2000, 4000, 6000, 8000, 10000, 15000, 20000, 30000, 40000, 50000, 75000, 100000] } as const;
/** The surface of a manhole, which a tank has below the top of its pipes: SWMM's own 12.566 ft². */
const manhole = (metric: boolean): number => (metric ? 1.167 : 12.566);
/** A run whose water does not add up to within this many percent, beyond what the model has by itself, says nothing about flooding. */
const LOST = 2;

/**
 * The cheapest design stands just where it holds, and there a hair decides: the same engine built by another compiler can
 * find a few seconds of flooding where this one finds none. So a design has to hold a hundredth more rain than was asked
 * for, and one that is kept has to hold what was asked for and a little less as well.
 */
const [SPARE, AROUND] = [1.01, [1, 0.98]] as const;
/** SWMM prints the peak at an outfall with two decimals, so two of them are compared no closer than that. */
const STEP = 0.01;

/** Rough prices to start from, for a pipe laid in a street: 15 dollars for each inch of its diameter and each foot of its length. */
export const roughPrices = (metric: boolean, sizes: readonly number[]): PipePrice[] => sizes.map((size) => ({ size, price: metric ? Math.round((size * 15 * 3.28084) / 25.4 / 10) * 10 : size * 15 }));

/** A number of a price list: a sign for money and commas between thousands are left out, and a comma before a fraction is a point. */
function priceOf(word: string): number {
  const bare = word.replace(/[$€£]/g, '');
  return Number(/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(bare) ? bare.replaceAll(',', '') : bare.replace(',', '.'));
}
/** The price list as somebody typed or pasted it: a size and its price on each line. In rising order, the last word on a size counts. */
export function readPrices(typed: string): PipePrice[] | null {
  const found = new Map<number, number>();
  for (const line of typed.split(/\r\n|\n|\r/)) {
    const words = line.split(/[\s;]+/).filter((word) => word !== '');
    if (words.length === 0) continue;
    const [size, price] = [Number((words[0] as string).replace(',', '.')), priceOf(words[1] ?? '')];
    if (words.length !== 2 || !Number.isFinite(size) || size <= 0 || !Number.isFinite(price) || price <= 0) return null;
    found.set(size, price);
  }
  return found.size === 0 ? null : [...found].map(([size, price]) => ({ size, price })).sort((a, b) => a.size - b.size);
}
export const writePrices = (prices: readonly PipePrice[]): string => prices.map(({ size, price }) => `${size} ${price}`).join('\n');

const begins = (word: string | undefined, start: string): boolean => key(word ?? '').startsWith(start);
const usesFile = (model: Model, kind: string): boolean => rowsOf(model, 'FILES').some((row) => key(row[0] ?? '') === 'USE' && key(row[1] ?? '') === kind);
/** Whether more rain makes more water in this model: it may have none, or take its runoff from a file. */
export const hasRain = (model: Model): boolean => rowsOf(model, 'RAINGAGES').length > 0 && optionOf(model, 'IGNORE_RAINFALL') !== 'YES' && !usesFile(model, 'RUNOFF');
/**
 * Why no tank can go into this model, or nothing. A tank fills when the water backs up into it, which only the dynamic
 * wave has, and a file with the state of the nodes at the start fits no other nodes than those it was made with.
 */
export const noTanks = (model: Model): string | null => (!isDynamic(model) ? 'A tank fills when water backs up, which SWMM works out with its dynamic wave only.'
  : usesFile(model, 'HOTSTART') ? 'The model starts from a hot start file, which fits the nodes that it has now.' : null);

/** The series that rain gauges take their rain from, by their names in capitals, or null where some rain comes from a file of its own. */
function rainSeries(model: Model): ReadonlySet<string> | null {
  const names = new Set<string>();
  for (const row of rowsOf(model, 'RAINGAGES')) {
    const name = key(row[5] ?? '');
    if (!begins(row[4], 'TIME') || (rowsNamed(model, 'TIMESERIES').get(name) ?? []).some((line) => key(line[1] ?? '') === 'FILE')) return null;
    names.add(name);
  }
  return names;
}
/** Whether some of the rain comes from a file beside the model. */
export const rainFromFile = (model: Model): boolean => hasRain(model) && rainSeries(model) === null;

/**
 * The model with more rain. Every reading of the series that the gauges use is multiplied. SWMM has a factor of its own
 * for all rain, by the month ([ADJUSTMENTS]), but it reads the first two readings of a gauge before it looks at it
 * (gage_initState in gage.c). So that is taken only for rain that comes from a file, on top of a factor that is there.
 */
export function withRain(doc: Doc, factor: number): Doc {
  if (factor === 1) return doc;
  const model = modelOf(doc);
  const series = rainSeries(model);
  if (series === null) {
    const own = rowsOf(model, 'ADJUSTMENTS').findLast((row) => begins(row[0], 'RAIN') && row.length >= 13);
    const months = Array.from({ length: 12 }, (_, i) => write((numberOf(own?.[i + 1]) ?? 1) * factor, 6));
    return replaceRows(doc, 'ADJUSTMENTS', (row) => begins(row[0], 'RAIN'), [['RAINFALL', ...months]]);
  }
  return changeRows(doc, 'TIMESERIES', (row) => {
    if (!series.has(key(row[0] ?? ''))) return undefined;
    // A line is a name and then times with their values, and a date may stand before a time.
    const next = [...row];
    for (let i = 1; i < row.length; i += 2) {
      if (dayRead(row[i] as string) !== null) i += 1;
      const value = numberRead(row[i + 1] ?? '');
      if (value !== null) next[i + 1] = write(value * factor, 6);
    }
    return next;
  });
}
/** The model as the search runs it: SWMM's report has its tables, and the results over time are left out, which nobody reads. */
const bare = (doc: Doc): Doc => setLines(doc, 'REPORT', ['INPUT NO', 'CONTROLS NO', 'SUBCATCHMENTS NONE', 'NODES NONE', 'LINKS NONE']);

interface Pipe {
  id: string;
  from: string;
  to: string;
  /** The diameters it can have, in the unit of the file: first the one that it has, then the larger ones that fit. */
  sizes: readonly number[];
  /** What each of them costs. The pipe that is there costs nothing. */
  costs: readonly number[];
  /** What the price of a size is multiplied by: the length, the barrels, and what the depth adds. */
  factor: number;
  /** The largest diameter that has the least cover over it, and whether the pipe is one of those that may change. */
  room: number;
  mayChange: boolean;
}
interface Spot { id: string; bottom: number; depth: number; init: string; sur: string }
/** What the search needs of a model, worked out once. Nodes go by their names in capitals. */
export interface Ground {
  doc: Doc;
  metric: boolean;
  pipes: readonly Pipe[];
  leaving: ReadonlyMap<string, readonly number[]>;
  entering: ReadonlyMap<string, readonly number[]>;
  /** Every way on from a node, through links of any kind. The number is that of a round pipe, or -1. */
  onward: ReadonlyMap<string, readonly { pipe: number; to: string }[]>;
  /** The junctions that a tank can stand at. */
  spots: ReadonlyMap<string, Spot>;
  volumes: readonly number[];
  wish: Wish;
}
/** For each pipe the place of its size among those it can have, and the volume of each tank by the name of its node. */
export interface Design { at: readonly number[]; tanks: ReadonlyMap<string, number> }

const push = <T>(map: Map<string, T[]>, name: string, value: T): void => {
  const own = map.get(name);
  if (own) own.push(value);
  else map.set(name, [value]);
};
const LINKS: readonly Section[] = ['CONDUITS', 'PUMPS', 'ORIFICES', 'WEIRS', 'OUTLETS'];

/** Goes over the ground: which pipes among those named can be larger and how large, and where a tank could stand. */
export function survey(doc: Doc, ids: readonly string[], wish: Wish): Ground {
  const model = modelOf(doc);
  const metric = isMetric(model);
  const wanted = new Set(ids.map(key));
  const { prices, cover } = wish;
  const list = prices.pipes.map(({ size, price }) => ({ size: inFile(model, size), price }));
  const rows = rowsOf(model, 'CONDUITS').filter((row) => row[0] !== undefined && diameterOf(model, row[0]) !== null);
  const [leaving, entering] = [new Map<string, number[]>(), new Map<string, number[]>()];
  const found = rows.map((row, i) => {
    const [id, from, to] = [row[0] as string, row[1] ?? '', row[2] ?? ''];
    push(leaving, key(from), i);
    push(entering, key(to), i);
    const base = diameterOf(model, id) as number;
    // The top of a pipe stays under the rim at both ends. SWMM would raise the rim to it, and a manhole that stands
    // higher than the street floods in no model.
    const ends = [[from, row[5]], [to, row[6]]].map(([node, offset]) => {
      const [level, rim] = [endLevel(model, node as string, offset), rimOf(model, node as string)];
      return { room: level === null || rim === null ? Number.POSITIVE_INFINITY : rim - level };
    });
    const room = Math.min(...ends.map((end) => end.room)) - cover;
    const depths = ends.map((end) => end.room).filter(Number.isFinite);
    const deep = depths.length ? depths.reduce((sum, depth) => sum + depth, 0) / depths.length : 0;
    const barrels = Math.max(numberOf(rowOf(model, 'XSECTIONS', id)?.[6]) ?? 1, 1);
    const factor = (numberOf(row[3]) ?? 0) * barrels * (1 + prices.deeper * Math.max(deep - freeDepth(metric), 0));
    return { id, from: key(from), to: key(to), base, factor, room, mayChange: wanted.has(key(id)) };
  });
  // The largest that each pipe can be. A new pipe runs into none that is smaller, so it is no larger than what the pipes
  // after it can become, and that goes on up the network until nothing changes.
  const most = found.map(({ base, room, mayChange }) => list.reduce((best, { size }) => (mayChange && size <= room + 1e-9 ? Math.max(best, size) : best), base));
  if (wish.downstream) {
    for (let again = true; again;) {
      again = false;
      found.forEach(({ to, base }, i) => {
        const after = (leaving.get(to) ?? []).filter((j) => j !== i).map((j) => most[j] as number);
        const limit = Math.min(...after);
        if ((most[i] as number) <= base + 1e-9 || (most[i] as number) <= limit + 1e-9) return;
        most[i] = list.reduce((best, { size }) => (size <= limit + 1e-9 ? Math.max(best, size) : best), base);
        again = true;
      });
    }
  }
  const pipes = found.map(({ base, ...pipe }, i): Pipe => {
    const larger = list.filter(({ size }) => size > base + 1e-9 && size <= (most[i] as number) + 1e-9);
    return { ...pipe, sizes: [base, ...larger.map(({ size }) => size)], costs: [0, ...larger.map(({ price }) => price * pipe.factor)] };
  });

  const number = new Map(pipes.map(({ id }, i) => [key(id), i]));
  const onward = new Map<string, { pipe: number; to: string }[]>();
  for (const section of LINKS) for (const row of rowsOf(model, section)) if (row[2] !== undefined) push(onward, key(row[1] as string), { pipe: section === 'CONDUITS' ? number.get(key(row[0] as string)) ?? -1 : -1, to: key(row[2]) });

  // A tank stands where the pipes that may change start or end.
  const spots = new Map<string, Spot>();
  if (wish.tanks && noTanks(model) === null) {
    const near = new Set(pipes.flatMap(({ from, to, mayChange }) => (mayChange ? [from, to] : [])));
    for (const row of rowsOf(model, 'JUNCTIONS')) {
      const [id, depth] = [row[0] ?? '', numberOf(row[2])];
      const bottom = bottomOf(model, id);
      if (near.has(key(id)) && bottom !== null && depth !== null && depth >= tankDepth(metric)) spots.set(key(id), { id, bottom, depth, init: row[3] ?? '0', sur: row[4] ?? '0' });
    }
  }
  return { doc, metric, pipes, leaving, entering, onward, spots, volumes: metric ? VOLUMES.metric : VOLUMES.us, wish };
}

export const untouched = (ground: Ground): Design => ({ at: ground.pipes.map(() => 0), tanks: new Map() });
export function costOf({ pipes, wish: { prices } }: Ground, { at, tanks }: Design): number {
  let sum = 0;
  at.forEach((place, i) => { sum += (pipes[i] as Pipe).costs[place] as number; });
  for (const volume of tanks.values()) sum += prices.tank + prices.volume * volume;
  return sum;
}

/** The surface that a tank needs: its volume lies between the top of the pipe that leaves and the rim. */
function shapeOf(ground: Ground, spot: Spot, volume: number, at: readonly number[]): { top: number; surface: number } {
  const model = modelOf(ground.doc);
  const crowns = (ground.leaving.get(key(spot.id)) ?? []).map((i) => {
    const { id, sizes } = ground.pipes[i] as Pipe;
    const row = rowOf(model, 'CONDUITS', id);
    return (endLevel(model, spot.id, row?.[5]) ?? spot.bottom) - spot.bottom + (sizes[at[i] as number] as number);
  });
  const top = Math.min(Math.max(...crowns, 0.2 * spot.depth), 0.7 * spot.depth);
  return { top, surface: volume / (spot.depth - top) };
}

/** The model with a design in it: pipes with other diameters, and junctions that are storage nodes with a curve of their own. */
export function built(ground: Ground, { at, tanks }: Design, onto: Doc = ground.doc): Doc {
  const changes = at.flatMap((place, i): Resize[] => {
    const { id, sizes } = ground.pipes[i] as Pipe;
    return place === 0 ? [] : [{ id, from: sizes[0] as number, to: sizes[place] as number }];
  });
  let doc = resized(onto, changes);
  if (tanks.size === 0) return doc;
  const [stores, curves]: [string[][], string[][]] = [[], []];
  const names = new Set<string>();
  for (const [name, volume] of tanks) {
    const spot = ground.spots.get(name) as Spot;
    const { top, surface } = shapeOf(ground, spot, volume, at);
    // Two nodes may ask for the same free name, which the file does not have yet.
    let curve = freeName(onto, 'CURVES', `Tank_${spot.id}`);
    while (names.has(key(curve))) curve = `${curve}_`;
    names.add(key(curve));
    const shaft = write(manhole(ground.metric), 3);
    const step = 0.01 * spot.depth;
    stores.push([spot.id, write(spot.bottom, 4), write(spot.depth, 4), spot.init, 'TABULAR', curve, spot.sur, '0']);
    curves.push([curve, 'STORAGE', '0', shaft], [curve, write(top, 3), shaft], [curve, write(top + step, 3), write(surface, 1)], [curve, write(spot.depth, 3), write(surface, 1)]);
  }
  doc = changeRows(doc, 'JUNCTIONS', (row) => (tanks.has(key(row[0] ?? '')) ? null : undefined));
  return addRows(addRows(doc, 'STORAGE', stores), 'CURVES', curves);
}

/** What SWMM found out about a design. */
export interface Verdict {
  /** Why SWMM did not run it, or why its numbers say nothing. */
  problem: string | null;
  floods: readonly { id: string; volume: number }[];
  /** All the water that came out of the nodes, in m³ or ft³. */
  volume: number;
  /** The peaks of all the outfalls together, in the unit of the flow, and that of each by its name in capitals. */
  outflow: number;
  outfalls: ReadonlyMap<string, number>;
  /** By how many percent the water in the pipes does not add up. */
  lost: number;
}
export function judge(report: Report): Verdict {
  const floods = (report.nodeFlooding ?? []).map(({ id, floodVolume }) => ({ id, volume: floodVolume }));
  const problem = report.errors[0] ?? (report.nodeFlooding === null || report.linkFlow === null ? 'SWMM’s report has no table of the flooding.' : null);
  return {
    problem, floods, volume: floods.reduce((sum, { volume }) => sum + volume, 0),
    outflow: (report.outfallLoading ?? []).reduce((sum, row) => sum + row.maxFlow, 0),
    outfalls: new Map((report.outfallLoading ?? []).map((row) => [key(row.id), row.maxFlow])), lost: Math.abs(report.continuity.routing ?? 0),
  };
}
const dry = (verdict: Verdict, allowed: number): boolean => verdict.problem === null && verdict.floods.length === 0 && verdict.lost <= allowed;

export interface Tank { node: string; volume: number; surface: number }
/** A design that holds, as it is shown. */
export interface Answer {
  kind: 'any' | 'pipes';
  doc: Doc;
  cost: number;
  changes: Resize[];
  tanks: Tank[];
  /** The peaks of the outfalls together, under the rain with its margin. */
  outflow: number;
  /** The outfall whose peak rises most under that rain, and by what share of what it is as the model is. */
  most: Rise | null;
}
/** An outfall, and the share by which its peak is more than as the model is: 0.1 for 10% more. */
export interface Rise { outfall: string; rise: number }
export interface Found {
  answers: Answer[];
  /** How often SWMM ran. */
  runs: number;
  /** The model as it is, under the rain with its margin. */
  now: { nodes: number; volume: number; outflow: number } | null;
  /** What it would cost to size every pipe for its own peak, as the tool that sizes pipes does: how many get larger, how many of those have less cover than was asked for, and how many nodes still flood. */
  sized: { cost: number; pipes: number; bare: number; nodes: number } | null;
  /** Where no design held: the nodes that still flood in the one that came nearest. */
  nearest: string[];
  /** Where only designs with tanks held: the nodes that still flood in the one of pipes alone that came nearest. */
  alone: string[];
  /**
   * Where the limit for the outfalls is what a kind of design has no answer for: of the designs of that kind that kept
   * every node dry, the one that raises a peak the least, with the outfall that it raises most and by what share.
   */
  limited: Rise | null;
  /** The run in which the cheapest design was found, and whether the search came to its own end before it was stopped. */
  last: number;
  ended: boolean;
  problem?: string;
}
export interface Progress { runs: number; best: { cost: number; pipes: number; tanks: number } | null }
export interface Hunt {
  /** SWMM's report on a model, or nothing once the search was stopped. */
  run: (doc: Doc) => Promise<Report | null>;
  /** How many runs go on at once. */
  lanes: number;
  /** Whether there is time for more. */
  more: () => boolean;
  random?: () => number;
  onNews?: (progress: Progress) => void;
  /** Answers of an earlier search of the same model. The search goes on from them, so what it ends with is no dearer. */
  from?: readonly Answer[];
}

/** Numbers that look like chance and are the same every time, so that a search in one lane can be repeated. */
export function chance(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

type Kind = Answer['kind'];
interface Held { cost: number; design: Design; outflow: number; most: Rise | null }

/** The search was stopped, or its time is up. It goes up through whatever was under way, and what was found stays. */
const ENOUGH = Symbol('enough');
/** How often a lane goes on from another place without a cheaper design before it ends. */
const STARTS = 12;
const NONE = new Float32Array(0);

/** How much rain beyond the margin an answer is run with, to say what happens then. */
export const BEYOND = 0.2;
export interface Check {
  /** The nodes that flood under the rain of the model itself, without the margin. None are expected. */
  own: number;
  /** What floods with BEYOND more rain than the design was made for. */
  beyond: { margin: number; nodes: number; volume: number } | null;
}
/** Runs a design that was found twice more: under the rain as the model has it, and under more than was asked for. */
export async function check(answer: Doc, margin: number, run: (doc: Doc) => Promise<Report | null>): Promise<Check | null> {
  const far = margin + BEYOND;
  const reports = await Promise.all([run(bare(answer)), hasRain(modelOf(answer)) ? run(bare(withRain(answer, 1 + far))) : null]);
  const [own, more] = reports.map((made) => made && judge(made));
  if (!own || own.problem !== null) return null;
  return { own: own.floods.length, beyond: more && more.problem === null ? { margin: far, nodes: more.floods.length, volume: more.volume } : null };
}

export async function cheapest(doc: Doc, ids: readonly string[], wish: Wish, { run, lanes, more, random = chance(1), onNews = () => {}, from = [] }: Hunt): Promise<Found> {
  const ground = survey(doc, ids, wish);
  const { pipes, leaving, entering, onward, spots, volumes } = ground;
  const rainy = hasRain(modelOf(doc));
  const rained = (share: number): Doc => bare(withRain(doc, rainy ? (1 + wish.margin) * share : 1));
  const asked = rained(1);
  const test = rainy ? rained(SPARE) : asked;
  const around = rainy ? AROUND.map(rained) : [];
  let runs = 0;
  let allowed = LOST;
  const best: Record<Kind, Held | null> = { any: null, pipes: null };
  const near: Record<Kind, { volume: number; nodes: string[] } | null> = { any: null, pipes: null };
  const least: Record<Kind, Rise & { design: Design } | null> = { any: null, pipes: null };
  let found = 0;
  // The most that each outfall may carry at its peak, under the rain that was asked for and under the rain that designs
  // are tried with. Nothing where the peaks may rise as they will.
  type Caps = ReadonlyMap<string, number> | null;
  const rise = wish.outfall ?? null;
  const capsOf = (now: Verdict): Caps => (rise === null ? null : new Map([...now.outfalls].map(([id, peak]) => [id, peak * (1 + rise) + STEP])));
  let [capAsked, capTest]: [Caps, Caps] = [null, null];
  // The peaks as the model is, under the rain that was asked for and under the rain that designs are tried with, and
  // the outfall that a design raises most.
  let [wasAsked, wasTest]: [ReadonlyMap<string, number>, ReadonlyMap<string, number>] = [new Map(), new Map()];
  const names = new Map(rowsOf(modelOf(doc), 'OUTFALLS').map((row) => [key(row[0] ?? ''), row[0] ?? '']));
  const worst = (verdict: Verdict, was: ReadonlyMap<string, number>): Rise | null => {
    let [outfall, most] = ['', Number.NEGATIVE_INFINITY];
    for (const [id, peak] of verdict.outfalls) {
      const old = was.get(id) ?? 0;
      const share = old > 0 ? peak / old - 1 : peak > STEP ? Number.POSITIVE_INFINITY : 0;
      if (share > most) [outfall, most] = [id, share];
    }
    return outfall === '' ? null : { outfall: names.get(outfall) ?? outfall, rise: most };
  };
  /** A design that keeps every node dry and sends too much to an outfall: the nearest of them is kept, for each kind. */
  const tooMuch = (verdict: Seen, was: ReadonlyMap<string, number>, design: Design, kinds: readonly Kind[]): void => {
    const high = dry(verdict, allowed) && verdict.over ? worst(verdict, was) : null;
    if (high) for (const kind of kinds) if (least[kind] === null || high.rise < least[kind].rise) least[kind] = { ...high, design };
  };
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
  const widthOf = (at: readonly number[], i: number): number => (pipes[i] as Pipe).sizes[at[i] as number] as number;
  const news = (): void => {
    const top = best.any;
    onNews({ runs, best: top && { cost: top.cost, pipes: top.design.at.filter((place) => place > 0).length, tanks: top.design.tanks.size } });
  };

  let cut = false;
  const report = async (model: Doc): Promise<Report> => {
    const made = more() ? await run(model) : null;
    if (made === null) {
      cut = true;
      throw ENOUGH;
    }
    runs += 1;
    news();
    return made;
  };
  // A design is run once, whoever asks for it. What is kept of it is small: a long search has thousands of them. The peaks
  // of the pipes, as shares of their full flow, stand in the order of the pipes.
  type Seen = Verdict & { peaks: Float32Array; over: boolean };
  const fine = (verdict: Seen): boolean => dry(verdict, allowed) && !verdict.over;
  const known = new Map<string, Promise<Seen>>();
  const nameOf = ({ at, tanks }: Design): string => `${at.join()}|${[...tanks].sort(([a], [b]) => (a < b ? -1 : 1)).join()}`;
  const better = (kind: Kind, cost: number): boolean => best[kind] === null || cost < best[kind].cost - 1e-6;
  const look = async (design: Design, onto: Doc, caps: Caps = null): Promise<Seen> => {
    const made = await report(built(ground, design, onto));
    const verdict = judge(made);
    const ratios = verdict.floods.length ? ratiosOf(made) : null;
    const over = caps !== null && [...verdict.outfalls].some(([id, peak]) => peak > (caps.get(id) ?? STEP));
    return { ...verdict, over, peaks: ratios === null ? NONE : Float32Array.from(pipes, ({ id }) => ratios.get(key(id)) ?? 0) };
  };
  const seen = async (design: Design): Promise<Seen> => {
    const kinds: Kind[] = design.tanks.size === 0 ? ['any', 'pipes'] : ['any'];
    const verdict = await look(design, test, capTest);
    if (!fine(verdict)) {
      const { volume, floods } = verdict;
      if (verdict.problem === null && floods.length) for (const kind of kinds) if (volume < (near[kind]?.volume ?? Number.POSITIVE_INFINITY)) near[kind] = { volume, nodes: floods.map(({ id }) => id) };
      // Dry, and too much at an outfall: the limit is what stands in the way of this kind of design.
      tooMuch(verdict, wasTest, design, kinds);
      return verdict;
    }
    const cost = costOf(ground, design);
    if (!kinds.some((kind) => better(kind, cost))) return verdict;
    // A design that would be the best one so far: once more with the rain that was asked for, and with a little less.
    let [outflow, most] = [verdict.outflow, worst(verdict, wasAsked)];
    for (const [i, other] of around.entries()) {
      const again = await look(design, other, i === 0 ? capAsked : null);
      if (!fine(again)) {
        tooMuch(again, wasAsked, design, kinds);
        return again;
      }
      if (i === 0) [outflow, most] = [again.outflow, worst(again, wasAsked)];
    }
    for (const kind of kinds) if (better(kind, cost)) {
      best[kind] = { cost, design, outflow, most };
      if (kind === 'any') found = runs;
    }
    return verdict;
  };
  const ask = (design: Design): Promise<Seen> => {
    const name = nameOf(design);
    let made = known.get(name);
    if (!made) {
      made = seen(design);
      known.set(name, made);
    }
    return made;
  };
  const holds = async (design: Design): Promise<boolean> => fine(await ask(design));

  /** Makes every pipe at least as large as the new ones that run into it. The ground has room for that by its survey. */
  const mended = (at: readonly number[], from: readonly number[]): number[] => {
    const next = [...at];
    if (!wish.downstream) return next;
    const queue = [...from];
    for (let i = queue.pop(); i !== undefined; i = queue.pop()) {
      if (next[i] === 0) continue;
      const size = widthOf(next, i);
      for (const j of leaving.get((pipes[i] as Pipe).to) ?? []) {
        if (j === i || widthOf(next, j) >= size - 1e-9) continue;
        next[j] = (pipes[j] as Pipe).sizes.findIndex((own) => own >= size - 1e-9);
        queue.push(j);
      }
    }
    return next;
  };
  /** Makes pipes smaller, and with them the new pipes above them that would be larger than they are then. */
  const lowered = (at: readonly number[], to: ReadonlyMap<number, number>): number[] => {
    const next = [...at];
    const queue: number[] = [];
    for (const [i, place] of to) if (place < (next[i] as number)) {
      next[i] = place;
      queue.push(i);
    }
    if (!wish.downstream) return next;
    for (let i = queue.pop(); i !== undefined; i = queue.pop()) {
      const size = widthOf(next, i);
      for (const j of entering.get((pipes[i] as Pipe).from) ?? []) {
        if (j === i || next[j] === 0 || widthOf(next, j) <= size + 1e-9) continue;
        next[j] = Math.max((pipes[j] as Pipe).sizes.findLastIndex((own) => own <= size + 1e-9), 0);
        queue.push(j);
      }
    }
    return next;
  };

  /** The pipes that can be larger on the way down from a node, as far as so many links. */
  const down = (node: string, links: number): number[] => {
    const [seen, way] = [new Set([node]), [] as number[]];
    for (let at = node, left = links; left > 0; left -= 1) {
      const ways = (onward.get(at) ?? []).filter(({ to }) => !seen.has(to));
      if (ways.length === 0) break;
      const next = pick(ways);
      if (next.pipe >= 0) way.push(next.pipe);
      seen.add(next.to);
      at = next.to;
    }
    return way;
  };
  const nextVolume = (volume: number, steps = 1): number | null => {
    const larger = volumes.filter((own) => own > volume + 1e-9);
    return larger.length ? larger[Math.min(steps, larger.length) - 1] as number : null;
  };

  /**
   * Adds to a design until it holds: where a node floods, the pipe below it that is fullest for its size gets larger, or
   * the node gets a tank. Where nothing floods and more reaches an outfall than may, larger pipes brought it down faster:
   * some of them get smaller again, and the water that comes out then goes into a tank where there may be one. Nothing
   * comes of it once the design costs more than the limit.
   */
  const build = async (start: Design, limit: number, tankShare: number, rounds: number): Promise<Design | null> => {
    let [at, tanks]: [readonly number[], Map<string, number>] = [start.at, new Map(start.tanks)];
    const reach = pick([2, 4, 8, 14]);
    let [share, overs] = [tankShare, 0];
    for (let round = 0; round < rounds; round += 1) {
      const design = { at, tanks: new Map(tanks) };
      if (costOf(ground, design) >= limit) return null;
      const verdict = await ask(design);
      if (fine(verdict)) return design;
      if (verdict.problem !== null) return null;
      if (verdict.floods.length === 0) {
        const grown = at.flatMap((place, i) => (place > 0 ? [i] : []));
        overs += 1;
        if (!verdict.over || grown.length === 0 || overs > (share > 0 ? 8 : 4)) return null;
        const less = new Map<number, number>();
        for (let times = pick([1, 1, 2, 4]); times > 0; times -= 1) {
          const i = pick(grown);
          less.set(i, Math.max((less.get(i) ?? (at[i] as number)) - pick([1, 1, 2]), 0));
        }
        at = lowered(at, less);
        if (share > 0) share = Math.max(share, 0.8);
        continue;
      }
      const next = [...at];
      const done = new Set<number>();
      let moved = false;
      const store = (node: string, water: number): boolean => {
        const size = spots.has(node) ? nextVolume(Math.max(tanks.get(node) ?? 0, water)) : null;
        if (size === null) return false;
        tanks.set(node, size);
        moved = true;
        return true;
      };
      for (const { id, volume } of [...verdict.floods].sort((a, b) => b.volume - a.volume)) {
        const node = key(id);
        const way = down(node, reach);
        // A tank is built where the water comes out, for what comes out.
        if (share > 0 && random() < share && store(node, volume)) {
          way.slice(0, 3).forEach((i) => done.add(i));
          continue;
        }
        const growing = (all: readonly number[]): number[] => all.filter((i) => (next[i] as number) < (pipes[i] as Pipe).sizes.length - 1);
        let open = growing(way);
        if (open.length === 0) open = growing(down(node, pipes.length));
        if (open.length === 0) {
          if (share > 0) store(node, volume);
          continue;
        }
        if (open.some((i) => done.has(i)) && random() < 0.7) continue;
        const full = (i: number): number => (verdict.peaks[i] ?? 0) * (0.8 + 0.4 * random());
        const [chosen] = open.map((i) => [i, full(i)] as const).reduce((a, b) => (b[1] > a[1] ? b : a));
        next[chosen] = Math.min((next[chosen] as number) + (volume > (ground.metric ? 100 : 3500) ? 2 : 1), (pipes[chosen] as Pipe).sizes.length - 1);
        open.forEach((i) => done.add(i));
        moved = true;
      }
      if (!moved) return null;
      at = mended(next, next.flatMap((place, i) => (place > 0 ? [i] : [])));
    }
    return null;
  };

  /** Takes out of a design whatever it holds without: groups of pipes at first, then one by one, and then a size at a time. */
  const trim = async (start: Design, only: ReadonlySet<number> | null, touched: ReadonlySet<string> = new Set()): Promise<Design> => {
    let design = start;
    const attempt = async (next: Design): Promise<boolean> => {
      if (costOf(ground, next) >= costOf(ground, design) - 1e-6 || !(await holds(next))) return false;
      design = next;
      return true;
    };
    for (const node of [...design.tanks.keys()]) {
      if (only && !touched.has(node) && random() < 0.8) continue;
      const without = new Map(design.tanks);
      without.delete(node);
      if (await attempt({ at: design.at, tanks: without })) continue;
      const smaller = volumes.findLast((own) => own < (design.tanks.get(node) as number) - 1e-9);
      if (smaller !== undefined) await attempt({ at: design.at, tanks: new Map(design.tanks).set(node, smaller) });
    }
    const newOnes = (): number[] => design.at.flatMap((place, i) => (place > 0 && (only === null || only.has(i)) ? [i] : []));
    // Where all of them are too large, all of them come down together.
    if (only === null) while (newOnes().length > 3 && await attempt({ at: lowered(design.at, new Map(newOnes().map((i) => [i, (design.at[i] as number) - 1]))), tanks: design.tanks }));
    const smaller = async (group: readonly number[]): Promise<void> => {
      const left = group.filter((i) => (design.at[i] as number) > 0);
      if (left.length === 0 || await attempt({ at: lowered(design.at, new Map(left.map((i) => [i, 0]))), tanks: design.tanks })) return;
      if (left.length === 1) {
        const [i] = left as [number];
        await attempt({ at: lowered(design.at, new Map([[i, (design.at[i] as number) - 1]])), tanks: design.tanks });
        return;
      }
      const half = Math.ceil(left.length / 2);
      await smaller(left.slice(0, half));
      await smaller(left.slice(half));
    };
    // The dearest first. Pipes that cost about the same often lie one after the other, and go together.
    const order = newOnes().sort((a, b) => ((pipes[b] as Pipe).costs[design.at[b] as number] as number) - ((pipes[a] as Pipe).costs[design.at[a] as number] as number));
    const together = only === null && order.length > 24 ? 4 : 1;
    for (let i = 0; i < order.length; i += together) await smaller(order.slice(i, i + together));
    return design;
  };

  /** A design with some pipes larger and some tanks more, anywhere: another place to go on from. */
  const shaken = ({ at, tanks }: Design, kind: Kind): Design => {
    const share = pick([0.1, 0.25, 0.5]);
    const next = at.map((place, i) => (random() < share ? place + Math.floor(random() * ((pipes[i] as Pipe).sizes.length - place)) : place));
    const more = new Map(tanks);
    if (kind === 'any') for (const node of spots.keys()) if (random() < share * 0.5) more.set(node, Math.max(more.get(node) ?? 0, pick(volumes.slice(0, 6))));
    return { at: mended(next, next.flatMap((place, i) => (place > 0 ? [i] : []))), tanks: more };
  };

  /**
   * A design that sends less to the outfalls than this one, with luck: some of its new pipes are smaller again, or a tank
   * is larger. `build` mends what floods of it.
   */
  const nearer = ({ at, tanks }: Design, kind: Kind): Design => {
    const grown = at.flatMap((place, i) => (place > 0 ? [i] : []));
    const less = new Map<number, number>();
    for (let times = grown.length ? pick([1, 1, 2, 3]) : 0; times > 0; times -= 1) {
      const i = pick(grown);
      less.set(i, random() < 0.5 ? 0 : Math.max((less.get(i) ?? (at[i] as number)) - 1, 0));
    }
    const more = new Map(tanks);
    if (kind === 'any' && more.size && (less.size === 0 || random() < 0.4)) {
      const node = pick([...more.keys()]);
      more.set(node, nextVolume(more.get(node) as number, pick([1, 2, 3])) ?? (more.get(node) as number));
    }
    return { at: lowered(at, less), tanks: more };
  };

  /** One lane of the search. It starts from a design of its own, and then takes the best one apart again and again. */
  const lane = async (own: Kind, start: () => Promise<Design | null>): Promise<void> => {
    const first = await start();
    if (first) await trim(first, null);
    let kind = own;
    let now: Held | null = best[kind];
    let [seen, still, failed, starts, away] = [known.size, 0, 0, 0, 0];
    for (;;) {
      // A small network has only so many designs, and the page gets its turn meanwhile. Where none has been new for a while,
      // the lane goes on from another place, and once that has brought nothing new for long, there is nothing left to try.
      still = known.size === seen ? still + 1 : 0;
      seen = known.size;
      if (still > 0) await new Promise((resolve) => { setTimeout(resolve); });
      if (!more()) return;
      const top = best[kind];
      if (still > 60 && top) {
        if (starts >= STARTS) return;
        [still, starts, away] = [0, starts + 1, 30];
        const cheapestYet = top.cost;
        const other = await (starts % 2 === 1 ? build(untouched(ground), Number.POSITIVE_INFINITY, kind === 'any' ? random() : 0, 40) : build(shaken(top.design, kind), Number.POSITIVE_INFINITY, kind === 'any' ? 0.3 : 0, 12));
        if (other) {
          const design = await trim(other, null);
          now = { cost: costOf(ground, design), design, outflow: 0, most: null };
          if ((best[kind] as Held).cost < cheapestYet - 1e-6) starts = 0;
        }
        continue;
      }
      if (still > 200) return;
      away -= 1;
      // What another lane found is as good a place to go on from. A lane that strayed too far comes back to it, but not at
      // once where it began anew.
      if (now === null || (top && away <= 0 && (now.cost > top.cost * 1.03 || random() < 0.1))) now = top;
      if (now === null) {
        // Nothing held yet: again from the start, by another way. Where the limit for the outfalls is what stands in the
        // way, mostly from the dry design that came nearest to it, and for as long as that brings one that is nearer still.
        const close = least[kind];
        const fresh = await (close && random() < 0.8 ? build(nearer(close.design, kind), Number.POSITIVE_INFINITY, kind === 'any' ? 1 : 0, 12) : build(untouched(ground), Number.POSITIVE_INFINITY, kind === 'any' ? random() : 0, 40));
        if (fresh) await trim(fresh, null);
        else failed = close && (least[kind]?.rise ?? 0) < close.rise - 1e-4 ? 0 : failed + 1;
        // Larger pipes alone do not do it here: the lane goes over to tanks, or gives up.
        const patience = least[kind] === null ? 6 : kind === 'pipes' && spots.size > 0 ? 3 : 12;
        if (failed >= patience && best[kind] === null) {
          if (kind === 'any' || spots.size === 0) return;
          [kind, failed] = ['any', 0];
        }
        continue;
      }
      const { cost, design } = now;
      const tanks = new Map(design.tanks);
      const fresh = design.at.flatMap((place, i) => (place > 0 ? [i] : []));
      const region = new Set<number>();
      if (fresh.length) {
        // A stretch of new pipes that hang together.
        const most = pick([1, 2, 4, 8, 16]);
        const queue = [pick(fresh)];
        for (let i = queue.shift(); i !== undefined && region.size < most; i = queue.shift()) {
          if (region.has(i)) continue;
          region.add(i);
          const { from, to } = pipes[i] as Pipe;
          queue.push(...[...(entering.get(from) ?? []), ...(leaving.get(to) ?? [])].filter((j) => (design.at[j] as number) > 0));
        }
      }
      if (kind === 'any' && tanks.size && random() < 0.35) {
        // A tank goes, or moves to the next node up or down.
        const node = pick([...tanks.keys()]);
        const volume = tanks.get(node) as number;
        tanks.delete(node);
        const beside = [...(leaving.get(node) ?? []).map((i) => (pipes[i] as Pipe).to), ...(entering.get(node) ?? []).map((i) => (pipes[i] as Pipe).from)].filter((other) => spots.has(other));
        if (beside.length && random() < 0.6) {
          const other = pick(beside);
          tanks.set(other, Math.max(volume, tanks.get(other) ?? 0));
        }
      }
      if (kind === 'any' && region.size && random() < 0.35) {
        const node = (pipes[pick([...region])] as Pipe).from;
        const volume = spots.has(node) ? nextVolume(tanks.get(node) ?? 0, pick([2, 3, 4, 5])) : null;
        if (volume !== null) tanks.set(node, volume);
      }
      let start = design.at;
      if (kind === 'any' && tanks.size && random() < 0.5) {
        // Water goes from one tank to another, or into a larger pipe beside it. The longer nothing new came of it, the more at once.
        for (let times = 1 + Math.floor(random() * Math.min(1 + still / 20, 4)); times > 0 && tanks.size > 0; times -= 1) {
          const node = pick([...tanks.keys()]);
          const volume = tanks.get(node) as number;
          const smaller = random() < 0.5 ? volumes.findLast((own) => own < volume - 1e-9) : undefined;
          if (smaller === undefined) tanks.delete(node);
          else tanks.set(node, smaller);
          const beside = [...(leaving.get(node) ?? []), ...(entering.get(node) ?? [])].filter((i) => (start[i] as number) < (pipes[i] as Pipe).sizes.length - 1);
          if (beside.length && random() < 0.4) {
            const i = pick(beside);
            const next = [...start];
            next[i] = Math.min((next[i] as number) + pick([1, 1, 2, 3]), (pipes[i] as Pipe).sizes.length - 1);
            start = mended(next, [i]);
          } else if (tanks.size) {
            const other = pick([...tanks.keys()]);
            tanks.set(other, nextVolume(tanks.get(other) as number) ?? (tanks.get(other) as number));
          }
        }
      }
      const torn = lowered(start, new Map([...region].map((i) => [i, random() < 0.8 ? 0 : (design.at[i] as number) - 1])));
      const made = await build({ at: torn, tanks }, cost * 1.03, kind === 'any' ? pick([0, 0.3, 0.7]) : 0, 12);
      if (!made) continue;
      const changed = new Set(made.at.flatMap((place, i) => (place > 0 && (region.has(i) || place > (design.at[i] as number)) ? [i] : [])));
      const touched = new Set([...made.tanks].flatMap(([node, volume]) => (design.tanks.get(node) === volume ? [] : [node])));
      const next = await trim(made, changed, touched);
      const found = { cost: costOf(ground, next), design: next, outflow: 0, most: null };
      if (found.cost < cost || random() < 0.05) now = found;
    }
  };

  const result: Found = { answers: [], runs: 0, now: null, sized: null, nearest: [], alone: [], limited: null, last: 0, ended: false };
  const until = async (work: Promise<unknown>): Promise<void> => {
    try {
      await work;
    } catch (error) {
      if (error !== ENOUGH) throw error;
    }
  };

  const start = untouched(ground);
  let before: Verdict | null = null;
  await until((async () => {
    before = await look(start, asked);
    allowed = Math.max(LOST, before.lost + LOST);
  })());
  const first = before as Verdict | null;
  if (first === null) return { ...result, runs };
  if (first.problem) return { ...result, runs, problem: first.problem };
  result.now = { nodes: first.floods.length, volume: first.volume, outflow: first.outflow };
  if (first.floods.length === 0) return { ...result, runs };
  [wasAsked, wasTest] = [first.outfalls, first.outfalls];
  if (rise !== null) {
    // The peaks of the outfalls as the model is, under each of the two rains that a design has to keep to them with.
    [capAsked, capTest] = [capsOf(first), capsOf(first)];
    if (rainy) {
      await until((async () => {
        const tried = await look(start, test);
        [capTest, wasTest] = [capsOf(tried), tried.outfalls];
      })());
    }
  }

  // Answers that an earlier search gave come first, as far as they are designs of this ground. The rules may be others
  // now: a pipe below a new one is made as large as it, as in every design here.
  const placeOf = new Map(pipes.map(({ id }, i) => [key(id), i]));
  const designOf = ({ changes, tanks }: Answer): Design | null => {
    const at = pipes.map(() => 0);
    for (const { id, to } of changes) {
      const i = placeOf.get(key(id));
      const place = i === undefined ? -1 : (pipes[i] as Pipe).sizes.findIndex((own) => Math.abs(own - to) < 1e-6);
      if (i === undefined || place < 1) return null;
      at[i] = place;
    }
    if (tanks.some(({ node, volume }) => !spots.has(key(node)) || !volumes.includes(volume))) return null;
    return { at: mended(at, at.flatMap((place, i) => (place > 0 ? [i] : []))), tanks: new Map(tanks.map(({ node, volume }) => [key(node), volume])) };
  };
  await until(Promise.all(from.flatMap((answer) => {
    const design = designOf(answer);
    return design ? [ask(design)] : [];
  })));

  /** The sizes that the tool beside this one gives, as far as the ground has room for them. */
  const bySizing = async (): Promise<Design | null> => {
    const list = wish.prices.pipes.map(({ size, price }) => ({ size: inFile(modelOf(doc), size), price }));
    let end: Report | null = null;
    const watched = async (model: Doc): Promise<Report> => (end = await report(model));
    const made = await sizePipes(asked, pipes.filter(({ mayChange }) => mayChange).map(({ id }) => id), { fullest: 1, sizes: wish.prices.pipes.map(({ size }) => size), shrink: false, downstream: wish.downstream }, watched);
    if (made.problem) return null;
    const to = new Map(made.changes.map((change) => [key(change.id), change.to]));
    const cost = pipes.reduce((sum, { id, factor }) => sum + factor * (list.find(({ size }) => Math.abs(size - (to.get(key(id)) ?? -1)) < 1e-3)?.price ?? 0), 0);
    const uncovered = pipes.filter(({ id, room }) => (to.get(key(id)) ?? 0) > room + 1e-3).length;
    result.sized = { cost, pipes: made.changes.length, bare: uncovered, nodes: (end as Report | null)?.nodeFlooding?.length ?? 0 };
    const at = pipes.map(({ id, sizes }) => (to.has(key(id)) ? Math.max(sizes.findLastIndex((own) => own <= (to.get(key(id)) as number) + 1e-3), 0) : 0));
    return build({ at: mended(at, at.map((_, i) => i)), tanks: new Map() }, Number.POSITIVE_INFINITY, 0, 20);
  };
  const byHand = (tankShare: number) => async (): Promise<Design | null> => build(start, Number.POSITIVE_INFINITY, tankShare, 40);

  // The lanes: one from the sizes of the other tool, one with pipes from nothing, and the rest with tanks where they may be.
  const withTanks = spots.size > 0;
  const plans: [Kind, () => Promise<Design | null>][] = [['pipes', bySizing]];
  for (let i = 1; i < Math.max(lanes, withTanks ? 2 : 1); i += 1) plans.push(withTanks && i % 2 === 1 ? ['any', byHand(pick([0.5, 0.9, 0.3]))] : ['pipes', byHand(0)]);
  await Promise.all(plans.map(([kind, begin]) => until(lane(kind, begin))));
  [result.last, result.ended] = [found, !cut];
  const missing: Kind | null = best.any === null ? 'any' : best.pipes === null ? 'pipes' : null;
  if (missing === 'any') result.nearest = near.any?.nodes ?? [];
  else if (missing === 'pipes') result.alone = near.pipes?.nodes ?? [];
  const high = missing === null ? null : least[missing];
  if (high) result.limited = { outfall: high.outfall, rise: high.rise };

  // What was found, the cheapest first. Pipes alone are an answer of their own where the cheapest design has a tank.
  const top = best.any as Held | null;
  const alone = best.pipes as Held | null;
  const shown: [Kind, Held][] = top === null ? [] : [['any', top], ...(alone !== null && top.design.tanks.size > 0 ? [['pipes', alone] as [Kind, Held]] : [])];
  for (const [kind, { cost, design, outflow, most }] of shown) {
    result.answers.push({
      kind, cost, doc: built(ground, design), outflow, most,
      changes: design.at.flatMap((place, i) => (place > 0 ? [{ id: (pipes[i] as Pipe).id, from: (pipes[i] as Pipe).sizes[0] as number, to: widthOf(design.at, i) }] : [])),
      tanks: [...design.tanks].map(([node, volume]) => ({ node: (spots.get(node) as Spot).id, volume, surface: shapeOf(ground, spots.get(node) as Spot, volume, design.at).surface })),
    });
  }
  return { ...result, runs };
}
