// Sizes for round pipes. The engine is the judge of the whole: after a sizing, its own report must say that no sized
// pipe carries more than the limit.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { key, rowsOf } from '../../compare/model';
import { EXAMPLE } from '../app/example';
import { runCore } from '../engine/core';
import { readReport } from '../results/report';
import type { Report } from '../results/report';
import { modelOf, parseDoc, writeDoc } from './doc';
import type { Doc } from './doc';
import { setCell } from './objects';
import { METRIC_SIZES, MOST_RUNS, US_SIZES, diameterOf, inFile, onList, ratiosOf, readSizes, resized, sizePipes, sizesOf, step } from './sizing';
import type { Sizing } from './sizing';

const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
const run = async (doc: Doc): Promise<Report> => readReport((await runCore(writeDoc(doc), new Map(), () => {}, { wasmBinary })).report);
const example = parseDoc(EXAMPLE);
const pipes = rowsOf(modelOf(example), 'CONDUITS').map((row) => row[0] as string);
const sizing: Sizing = { fullest: 0.8, sizes: METRIC_SIZES, shrink: false, downstream: true };
const ratios = (pairs: Record<string, number>): Map<string, number> => new Map(Object.entries(pairs).map(([id, ratio]) => [key(id), ratio]));
const sizes = (doc: Doc): Record<string, number> => Object.fromEntries(pipes.map((id) => [id, diameterOf(modelOf(doc), id) as number]));

describe('the list of sizes', () => {
  it('is in millimetres for a metric model and in inches for another, and goes into the file as metres or feet', () => {
    const us = parseDoc(EXAMPLE.replace(/^(FLOW_UNITS\s+)LPS/m, '$1CFS'));
    expect(sizesOf(modelOf(example))).toBe(METRIC_SIZES);
    expect(sizesOf(modelOf(us))).toBe(US_SIZES);
    expect(inFile(modelOf(example), 375)).toBe(0.375);
    expect(inFile(modelOf(us), 18)).toBe(1.5);
    expect(onList(modelOf(example), 0.45)).toBeCloseTo(450, 9);
    expect(onList(modelOf(us), 2)).toBe(24);
    // Both lists rise.
    for (const list of [METRIC_SIZES, US_SIZES]) expect([...list].sort((a, b) => a - b)).toEqual(list);
  });

  it('is read as it is typed: commas or spaces, in any order, each size once', () => {
    expect(readSizes('300, 375 450;600')).toEqual([300, 375, 450, 600]);
    expect(readSizes(' 600 300 300 ')).toEqual([300, 600]);
    expect(readSizes('')).toBeNull();
    expect(readSizes('300, big')).toBeNull();
    expect(readSizes('300, -5')).toBeNull();
    expect(readSizes('0')).toBeNull();
  });
});

describe('one step of a sizing', () => {
  const model = modelOf(example);

  it('takes the next size of the list that brings the peak under the limit, by the power 8/3 of Manning', () => {
    // P1 is 0.375 m. At 1.21 of its full flow it needs 0.375 * (1.21 / 0.8)^(3/8) = 0.438 m: the 450.
    expect(step(model, ratios({ P1: 1.21 }), ['P1'], sizing)).toEqual({ changes: [{ id: 'P1', from: 0.375, to: 0.45 }], left: [], beyond: [] });
    // At 2.6 it needs 0.583 m: the 600, two sizes on.
    expect(step(model, ratios({ P1: 2.6 }), ['p1'], sizing).changes).toEqual([{ id: 'P1', from: 0.375, to: 0.6 }]);
    // Just at the limit, it stays.
    expect(step(model, ratios({ P1: 0.8 }), ['P1'], sizing).changes).toEqual([]);
  });

  it('leaves a pipe with room to spare as it is, unless pipes may get smaller', () => {
    // At 0.3 of its full flow P1 needs 0.26 m: the 300.
    expect(step(model, ratios({ P1: 0.3 }), ['P1'], sizing).changes).toEqual([]);
    expect(step(model, ratios({ P1: 0.3 }), ['P1'], { ...sizing, shrink: true, downstream: false }).changes).toEqual([{ id: 'P1', from: 0.375, to: 0.3 }]);
    // A pipe that carried nothing gets the smallest size of the list.
    expect(step(model, ratios({ P1: 0 }), ['P1'], { ...sizing, shrink: true, downstream: false }).changes).toEqual([{ id: 'P1', from: 0.375, to: 0.15 }]);
  });

  it('keeps a diameter that is not on the list where it is enough', () => {
    const odd = modelOf(setCell(example, 'XSECTIONS', 'P1', 2, '0.4'));
    expect(step(odd, ratios({ P1: 0.5 }), ['P1'], sizing).changes).toEqual([]);
    expect(step(odd, ratios({ P1: 1 }), ['P1'], sizing).changes).toEqual([{ id: 'P1', from: 0.4, to: 0.45 }]);
  });

  it('makes no pipe smaller than the largest round pipe that runs into it', () => {
    // P1 runs into P2, and P2 into P3. P1 needs the 600; P2 (0.45) and P3 (0.525) carried little.
    const made = step(model, ratios({ P1: 2.6, P2: 0.2, P3: 0.2 }), ['P1', 'P2', 'P3'], sizing);
    expect(made.changes).toEqual([{ id: 'P1', from: 0.375, to: 0.6 }, { id: 'P2', from: 0.45, to: 0.6 }, { id: 'P3', from: 0.525, to: 0.6 }]);
    // A pipe that was not asked for is not touched, and what lies beyond it follows the size that it has.
    expect(step(model, ratios({ P1: 2.6, P2: 0.2, P3: 0.2 }), ['P1', 'P3'], sizing).changes).toEqual([{ id: 'P1', from: 0.375, to: 0.6 }]);
    // Without the rule each pipe is sized by itself.
    expect(step(model, ratios({ P1: 2.6, P2: 0.2, P3: 0.2 }), ['P1', 'P2', 'P3'], { ...sizing, downstream: false }).changes).toEqual([{ id: 'P1', from: 0.375, to: 0.6 }]);
  });

  it('says which pipes it could not size: another shape, no number from the run, a list that ran out', () => {
    const box = modelOf(setCell(example, 'XSECTIONS', 'P2', 1, 'RECT_CLOSED'));
    expect(step(box, ratios({ P1: 1, P2: 1 }), ['P1', 'P2', 'P4'], { ...sizing, downstream: false })).toEqual({ changes: [{ id: 'P1', from: 0.375, to: 0.45 }], left: ['P2', 'P4'], beyond: [] });
    // P8 is 0.9 m. At 30 times its full flow no size of the list is enough: it keeps its own, and is named.
    expect(step(model, ratios({ P8: 30 }), ['P8'], sizing)).toEqual({ changes: [], left: [], beyond: ['P8'] });
    expect(step(model, ratios({ P8: 3 }), ['P8'], { ...sizing, sizes: [900, 1050] })).toEqual({ changes: [], left: [], beyond: ['P8'] });
    // What runs into it still counts: P7 (0.75 m) gets the 1050, and P8 after it is no smaller.
    expect(step(model, ratios({ P7: 1.9, P8: 30 }), ['P7', 'P8'], sizing)).toEqual({ changes: [{ id: 'P7', from: 0.75, to: 1.05 }, { id: 'P8', from: 0.9, to: 1.05 }], left: [], beyond: ['P8'] });
  });

  it('writes the sizes into the file', () => {
    const made = resized(example, [{ id: 'P1', from: 0.375, to: 0.45 }, { id: 'P3', from: 0.525, to: 0.6 }]);
    expect(sizes(made)).toMatchObject({ P1: 0.45, P2: 0.45, P3: 0.6 });
  });
});

describe('a sizing with SWMM', () => {
  it('reads the share of the full flow of every pipe from SWMM’s report', async () => {
    const found = ratiosOf(await run(example));
    expect([...found.keys()].sort()).toEqual([...pipes.map(key), 'O1', 'W1'].filter((id) => found.has(id)).sort());
    for (const id of pipes) expect(found.get(key(id))).toBeGreaterThan(0);
    // The page says of the example that ten of its eleven pipes ran full.
    expect(pipes.filter((id) => (found.get(key(id)) as number) > 0.8).length).toBeGreaterThanOrEqual(8);
  }, 60_000);

  it('ends with no sized pipe over the limit, none smaller than it was, and none smaller than what runs into it', async () => {
    const seen: number[] = [];
    const made = await sizePipes(example, pipes, sizing, run, null, (runs) => seen.push(runs));
    expect(made.problem).toBeUndefined();
    expect(made.left).toEqual([]);
    expect(made.beyond).toEqual([]);
    expect(made.over).toEqual([]);
    expect(made.runs).toBeGreaterThan(1);
    expect(made.runs).toBeLessThan(MOST_RUNS);
    expect(seen).toEqual(Array.from({ length: made.runs }, (_, i) => i + 1));
    // SWMM on the result: every pipe at or under 80% of its full flow.
    const after = ratiosOf(await run(made.doc));
    for (const id of pipes) expect([id, (after.get(key(id)) as number) <= 0.805]).toEqual([id, true]);
    const [was, now] = [sizes(example), sizes(made.doc)];
    for (const id of pipes) {
      expect(now[id]).toBeGreaterThanOrEqual(was[id] as number);
      expect(METRIC_SIZES.map((size) => size / 1000)).toContain(now[id]);
    }
    // The changes are the difference between the two files, no more and no less.
    expect(made.changes).toEqual(pipes.filter((id) => now[id] !== was[id]).map((id) => ({ id, from: was[id], to: now[id] })));
    expect(made.changes.length).toBeGreaterThan(0);
    const model = modelOf(made.doc);
    for (const row of rowsOf(model, 'CONDUITS')) {
      for (const other of rowsOf(model, 'CONDUITS')) if (key(other[2] ?? '') === key(row[1] ?? '')) expect([row[0], other[0], (now[row[0] as string] as number) >= (now[other[0] as string] as number)]).toEqual([row[0], other[0], true]);
    }
    // And nobody floods any more, which was the point.
    expect((await run(made.doc)).nodeFlooding ?? []).toEqual([]);
  }, 120_000);

  it('ends under the limit under a kinematic wave and with steady flow too, where a full pipe holds its water back', async () => {
    for (const routing of ['KINWAVE', 'STEADY']) {
      const other = parseDoc(EXAMPLE.replace(/FLOW_ROUTING\s+\S+/, `FLOW_ROUTING ${routing}`));
      const made = await sizePipes(other, pipes, sizing, run);
      expect([routing, made.problem, made.over, made.beyond]).toEqual([routing, undefined, [], []]);
      expect(made.runs).toBeLessThan(MOST_RUNS);
      const after = await run(made.doc);
      expect(after.errors).toEqual([]);
      for (const id of pipes) expect([routing, id, (ratiosOf(after).get(key(id)) as number) <= 0.805]).toEqual([routing, id, true]);
      expect(after.nodeFlooding ?? []).toEqual([]);
    }
  }, 120_000);

  it('starts from a report that is there already, and runs SWMM once less', async () => {
    const first = await run(example);
    let count = 0;
    const counted = async (doc: Doc): Promise<Report> => {
      count += 1;
      return run(doc);
    };
    const [fresh, reused] = [await sizePipes(example, pipes, sizing, run), await sizePipes(example, pipes, sizing, counted, first)];
    expect(writeDoc(reused.doc)).toBe(writeDoc(fresh.doc));
    expect(reused.runs).toBe(fresh.runs - 1);
    expect(count).toBe(reused.runs);
  }, 120_000);

  it('sizes only the pipes that it was given', async () => {
    const made = await sizePipes(example, ['P1', 'P2'], sizing, run);
    expect(made.changes.map(({ id }) => id).every((id) => id === 'P1' || id === 'P2')).toBe(true);
    const [was, now] = [sizes(example), sizes(made.doc)];
    for (const id of pipes.filter((one) => one !== 'P1' && one !== 'P2')) expect(now[id]).toBe(was[id]);
  }, 120_000);

  it('makes pipes smaller in its first step only, where that is allowed', async () => {
    // Every pipe of the example far too large: 1.5 m.
    const huge = pipes.reduce((doc, id) => setCell(doc, 'XSECTIONS', id, 2, '1.5'), example);
    const made = await sizePipes(huge, pipes, { ...sizing, shrink: true }, run);
    expect(made.over).toEqual([]);
    const now = sizes(made.doc);
    expect(pipes.every((id) => (now[id] as number) < 1.5)).toBe(true);
    const after = ratiosOf(await run(made.doc));
    for (const id of pipes) expect([id, (after.get(key(id)) as number) <= 0.805]).toEqual([id, true]);
    // Without the leave to shrink, nothing changes: every pipe has room to spare.
    expect((await sizePipes(huge, pipes, sizing, run)).changes).toEqual([]);
  }, 120_000);

  it('stops and says so when SWMM refuses the model', async () => {
    const broken = setCell(example, 'CONDUITS', 'P1', 4, '0');
    const made = await sizePipes(broken, pipes, sizing, run);
    expect(made.problem).toMatch(/^ERROR \d+/);
    expect(made.changes).toEqual([]);
    expect(writeDoc(made.doc)).toBe(writeDoc(broken));
  }, 60_000);
});
