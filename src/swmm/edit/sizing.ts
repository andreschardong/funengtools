// Sizes for round pipes, from SWMM's own numbers. A run says how much each pipe carried at its peak, as a share of what
// it carries just full. A round pipe at one slope carries with the power 8/3 of its diameter (Manning), so the diameter
// that brings the share down to a limit follows from the one it has. The next size on a list of sizes is taken, SWMM
// runs again, and so on until no pipe changes: a larger pipe upstream sends more water downstream.
import { isMetric, key, numberOf, rowsOf } from '../../compare/model';
import type { Model } from '../../compare/model';
import type { Report } from '../results/report';
import { modelOf } from './doc';
import type { Doc } from './doc';
import { rowOf, setCells, write } from './objects';

/** Nominal diameters of sewer pipe in millimetres, as concrete and plastic pipe is commonly sold. */
export const METRIC_SIZES: readonly number[] = [150, 200, 250, 300, 375, 450, 525, 600, 675, 750, 825, 900, 1050, 1200, 1350, 1500, 1650, 1800, 2100, 2400, 2700, 3000];
/** The same in inches. */
export const US_SIZES: readonly number[] = [6, 8, 10, 12, 15, 18, 21, 24, 27, 30, 33, 36, 42, 48, 54, 60, 66, 72, 84, 96, 108, 120];
/** The list of a model as people write it: millimetres or inches. */
export const sizesOf = (model: Model): readonly number[] => (isMetric(model) ? METRIC_SIZES : US_SIZES);
/** A size of the list in the unit of the model's file: metres or feet. */
export const inFile = (model: Model, size: number): number => (isMetric(model) ? size / 1000 : size / 12);
/** And back: a diameter of the file as the list has it. */
export const onList = (model: Model, diameter: number): number => (isMetric(model) ? diameter * 1000 : diameter * 12);

/** The sizes that somebody typed: numbers with commas or spaces between them. In rising order, each once. */
export function readSizes(typed: string): number[] | null {
  const words = typed.split(/[\s,;]+/).filter((word) => word !== '');
  const sizes = words.map((word) => Number(word.replace(',', '.')));
  if (sizes.length === 0 || sizes.some((size) => !Number.isFinite(size) || size <= 0)) return null;
  return [...new Set(sizes)].sort((a, b) => a - b);
}

export interface Sizing {
  /** The most a pipe may carry at its peak, as a share of what it carries just full: 0.8 for 80%. */
  fullest: number;
  /** The diameters to choose from, in millimetres or inches, in rising order. */
  sizes: readonly number[];
  /** Whether a pipe may get smaller. Without it a pipe that has room to spare keeps its size. */
  shrink: boolean;
  /** Whether a pipe is at least as large as the largest round pipe that runs into the node it starts at. */
  downstream: boolean;
}

export interface Resize { id: string; from: number; to: number }
export interface Step {
  /** The pipes that get another diameter, in the unit of the file. */
  changes: Resize[];
  /** The pipes that are not round, or that the run has no number for. */
  left: string[];
  /** The pipes that would need more than the largest size of the list, and kept the size that they had. */
  beyond: string[];
}

// A force main is round too, and is sized by its pump and its head, not by this rule.
const ROUND = new Set(['CIRCULAR']);

/** The diameter of a round sewer pipe, or nothing for another shape. */
export function diameterOf(model: Model, id: string): number | null {
  const shape = rowOf(model, 'XSECTIONS', id);
  const diameter = numberOf(shape?.[2]);
  return shape && ROUND.has(key(shape[1] ?? '')) && diameter !== null && diameter > 0 ? diameter : null;
}

/**
 * One step: the sizes that the pipes should have after a run. `ratios` has the peak flow of each link as a share of its
 * full flow, by its name in capitals (SWMM's Link Flow Summary, Max/Full Flow).
 */
export function step(model: Model, ratios: ReadonlyMap<string, number>, ids: readonly string[], sizing: Sizing): Step {
  const wanted = new Set(ids.map(key));
  const [left, beyond]: [string[], string[]] = [[], []];
  const next = new Map<string, number>();
  const now = new Map<string, number>();
  const list = sizing.sizes.map((size) => inFile(model, size));
  for (const row of rowsOf(model, 'CONDUITS')) {
    const id = row[0];
    if (id === undefined) continue;
    const diameter = diameterOf(model, id);
    if (diameter !== null) now.set(key(id), diameter);
    if (!wanted.has(key(id))) continue;
    const ratio = ratios.get(key(id));
    if (diameter === null || ratio === undefined || !Number.isFinite(ratio)) {
      left.push(id);
      continue;
    }
    // Manning for a round pipe at one slope: the flow goes with the diameter to the power 8/3.
    const needed = diameter * (Math.max(ratio, 0) / sizing.fullest) ** (3 / 8);
    const fits = list.find((size) => size >= needed - 1e-9);
    // No size of the list is enough: a flat pipe, or a list cut short. The pipe keeps its size and is named, since
    // the largest pipe there is would be an answer to a question that nobody asked.
    if (fits === undefined) beyond.push(id);
    // A pipe that is no size of the list keeps its own where that is enough and it may not get smaller.
    next.set(key(id), fits === undefined ? diameter : sizing.shrink ? fits : Math.max(fits, diameter));
  }
  if (sizing.downstream) {
    // Down the network: a pipe is no smaller than the largest round pipe that ends where it starts. Each pipe hands
    // its size to the pipes that start at its end, and one that grows by it is looked at again. A ring of pipes
    // settles too, since sizes only go up and there are only so many of them.
    const sizeOf = (id: string): number => next.get(key(id)) ?? (now.get(key(id)) as number);
    const pipes = rowsOf(model, 'CONDUITS').filter((row) => row[0] !== undefined && now.has(key(row[0])));
    const leaving = new Map<string, (typeof pipes)[number][]>();
    for (const row of pipes) leaving.set(key(row[1] ?? ''), [...(leaving.get(key(row[1] ?? '')) ?? []), row]);
    const queue = [...pipes];
    for (let at = 0; at < queue.length; at += 1) {
      const row = queue[at] as (typeof pipes)[number];
      const size = sizeOf(row[0] as string);
      for (const after of leaving.get(key(row[2] ?? '')) ?? []) {
        const id = key(after[0] as string);
        if (after === row || !next.has(id) || size <= (next.get(id) as number) + 1e-9) continue;
        next.set(id, size);
        queue.push(after);
      }
    }
  }
  const changes: Resize[] = [];
  for (const row of rowsOf(model, 'CONDUITS')) {
    const id = row[0];
    if (id === undefined || !next.has(key(id))) continue;
    const [from, to] = [now.get(key(id)) as number, next.get(key(id)) as number];
    if (Math.abs(to - from) > 1e-9) changes.push({ id, from, to });
  }
  return { changes, left, beyond };
}

/** The model with the diameters of a step. */
export const resized = (doc: Doc, changes: readonly Resize[]): Doc => (changes.length ? setCells(doc, 'XSECTIONS', 2, new Map(changes.map(({ id, to }) => [id, write(to, 4)]))) : doc);

/** The peak flow of every link as a share of its full flow, by its name in capitals, from SWMM's report. */
export function ratiosOf(report: Report): Map<string, number> {
  const ratios = new Map<string, number>();
  for (const { id, flowRatio } of report.linkFlow ?? []) if (flowRatio !== null) ratios.set(key(id), flowRatio);
  return ratios;
}

export interface Sized {
  doc: Doc;
  /** What each pipe had at first and what it has now, for those that changed. */
  changes: Resize[];
  /** How often SWMM ran. */
  runs: number;
  left: string[];
  beyond: string[];
  /** The pipes that still carry more than the limit after the last run: the tool stopped before it settled, or the list ran out. */
  over: string[];
  /** Why the sizing stopped early: SWMM refused a model on the way. */
  problem?: string;
}

/** The most runs of SWMM that a sizing takes. Each one can only make pipes larger, so it ends before this in practice. */
export const MOST_RUNS = 12;

/**
 * Sizes pipes: runs SWMM, takes the sizes that its peak flows ask for, and runs again until no pipe changes. `run` gives
 * SWMM's report on a model; `first` is the report on the model as it is, where there is one already. After the first
 * step pipes only grow, so the loop ends.
 */
export async function sizePipes(doc: Doc, ids: readonly string[], sizing: Sizing, run: (doc: Doc) => Promise<Report>, first: Report | null = null, onRun: (runs: number) => void = () => {}): Promise<Sized> {
  const start = modelOf(doc);
  let [now, runs] = [doc, 0];
  let report = first;
  const [left, beyond] = [new Set<string>(), new Set<string>()];
  const finish = (problem?: string): Sized => {
    const model = modelOf(now);
    const changes = ids.flatMap((id) => {
      const [from, to] = [diameterOf(start, id), diameterOf(model, id)];
      const name = rowOf(model, 'XSECTIONS', id)?.[0] ?? id;
      return from !== null && to !== null && Math.abs(to - from) > 1e-9 ? [{ id: name, from, to }] : [];
    });
    const ratios = report ? ratiosOf(report) : new Map<string, number>();
    const over = problem ? [] : ids.filter((id) => diameterOf(model, id) !== null && (ratios.get(key(id)) ?? 0) > sizing.fullest + 5e-3);
    return { doc: now, changes, runs, left: [...left], beyond: [...beyond], over, ...(problem ? { problem } : {}) };
  };
  for (;;) {
    if (report === null) {
      runs += 1;
      onRun(runs);
      report = await run(now);
    }
    if (report.errors.length) return finish(report.errors[0] as string);
    if (report.linkFlow === null) return finish('SWMM’s report has no table of the flows in the links.');
    const one = step(modelOf(now), ratiosOf(report), ids, { ...sizing, shrink: sizing.shrink && now === doc });
    one.left.forEach((id) => left.add(id));
    beyond.clear();
    one.beyond.forEach((id) => beyond.add(id));
    if (one.changes.length === 0 || runs >= MOST_RUNS) return finish();
    now = resized(now, one.changes);
    report = null;
  }
}
