// The search for the cheapest fix. The engine is the judge: whatever the search says of a design, SWMM must say of the file
// that it leaves. The rules for pipes are gone over here once more from the file, without the code of the search.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { key, numberOf, rowsOf } from '../../compare/model';
import { EXAMPLE } from '../app/example';
import { answerWords, beyondWords, foundWords, money, outflowWords, reportOf, settledWords } from '../app/cheapest';
import { runCore } from '../engine/core';
import { crash, crashLine } from '../engine/result';
import { readReport } from '../results/report';
import type { Report } from '../results/report';
import { amountOf, capOf, cheapest, check, costOf, hasRain, joined, judge, noTanks, rainFromFile, readPrices, roughPrices, stepOf, survey, untouched, withRain, writePrices } from './cheapest';
import type { Answer, Found, Wish } from './cheapest';
import { modelOf, parseDoc, writeDoc } from './doc';
import type { Doc } from './doc';
import { rowOf, setCell, write } from './objects';
import { endLevel, rimOf } from './pipes';
import { METRIC_SIZES, US_SIZES, diameterOf } from './sizing';

const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
const reportText = async (doc: Doc): Promise<string> => (await runCore(writeDoc(doc), new Map(), () => {}, { wasmBinary })).report;
const run = async (doc: Doc): Promise<Report> => readReport(await reportText(doc));
const example = parseDoc(EXAMPLE);
const pipes = rowsOf(modelOf(example), 'CONDUITS').map((row) => row[0] as string);
const wish: Wish = { prices: { pipes: roughPrices(true, METRIC_SIZES), deeper: 0.1, tank: 100_000, volume: 1000 }, margin: 0.2, tanks: true, downstream: true, cover: 0.3, outfall: null };
/** A lane that has no run to wait for goes straight on here: there is no page to give a turn to. */
const pause = (): Promise<void> => Promise.resolve();
type Read = (report: Report, run: number, model: Doc) => Report;
/**
 * So many runs of SWMM, one after the other as one engine does them. Those that are `lost` end as a crash does, and
 * `read` can make another report of what SWMM said in a run.
 */
const hunt = (most: number, own: Partial<Wish> = {}, doc = example, ids = pipes, from: readonly Answer[] = [], lost: (run: number) => boolean = () => false, read: Read = (report) => report): Promise<Found> => {
  let left = most;
  let queue: Promise<unknown> = Promise.resolve();
  const next = (model: Doc): Promise<Report> => {
    left -= 1;
    const mine = most - left;
    const made = queue.then(async () => (lost(mine) ? reportOf(crash('memory access out of bounds').report) : read(await run(model), mine, model)));
    queue = made;
    return made;
  };
  return cheapest(doc, ids, { ...wish, ...own }, { run: next, lanes: 1, more: () => left > 0, pause, from });
};
const flooded = async (doc: Doc, factor: number): Promise<string[]> => ((await run(withRain(doc, factor))).nodeFlooding ?? []).map(({ id }) => id);

/**
 * A street of three pipes from A by B and C to an outfall, with one roof and yard at its top. SWMM runs it in no time,
 * and it can be in feet, in another unit of flow, with other sizes and other nodes.
 */
interface Street { us?: boolean; units?: string; sizes: readonly [string, string, string]; area?: string; nodes?: string; pipes?: string; shapes?: string; more?: string }
function street({ us = false, units = us ? 'CFS' : 'LPS', sizes, area = us ? '1.1' : '0.4', nodes = us ? 'A 103 8\nB 102 8.5\nC 101 9' : 'A 101.5 2.2\nB 101 2.4\nC 100.5 2.6', pipes: others = '', shapes = '', more = '' }: Street): Doc {
  const length = us ? 300 : 100;
  const storm = (us ? [0.4, 0.8, 2, 4.2, 2.5, 1.3, 0.7, 0] : [10, 20, 52, 108, 64, 34, 18, 0]).map((value, i) => `Storm ${Math.floor(i / 6)}:${i % 6}0 ${value}`);
  return parseDoc(`[OPTIONS]
FLOW_UNITS ${units}
FLOW_ROUTING DYNWAVE
INFILTRATION HORTON
START_DATE 07/01/2026
END_DATE 07/01/2026
END_TIME 02:00:00
WET_STEP 00:01:00
ROUTING_STEP 5
THREADS 1
[RAINGAGES]
G INTENSITY 0:10 1 TIMESERIES Storm
[SUBCATCHMENTS]
S1 G A ${area} 70 ${us ? 160 : 55} 1 0
[SUBAREAS]
S1 0.013 0.25 ${us ? '0.05 0.2' : '1.5 5'} 25 OUTLET
[INFILTRATION]
S1 ${us ? '3 0.5' : '76 13'} 4 7 0
[JUNCTIONS]
${nodes}
[OUTFALLS]
Out 100 FREE NO
[CONDUITS]
P1 A B ${length} 0.013 0 0
P2 B C ${length} 0.013 0 0
P3 C Out ${length} 0.013 0 0
${others}
[XSECTIONS]
${sizes.map((size, i) => `P${i + 1} CIRCULAR ${size} 0 0 0 1`).join('\n')}
${shapes}
[TIMESERIES]
${storm.join('\n')}
${more}
`);
}
const three = ['P1', 'P2', 'P3'];
/** Prices and rules in feet and inches, for pipes alone. */
const feet: Partial<Wish> = { prices: { pipes: roughPrices(false, US_SIZES), deeper: 0.03, tank: 100_000, volume: 28 }, cover: 1, tanks: false };

/** What a design breaks of the rules that it was made under, read from the file that it leaves. */
function broken(before: Doc, answer: Answer, own: Wish, ids: readonly string[]): string[] {
  const [was, now] = [modelOf(before), modelOf(answer.doc)];
  const wrong: string[] = [];
  const grown = new Set<string>();
  for (const row of rowsOf(now, 'CONDUITS')) {
    const id = row[0] as string;
    const [old, size] = [diameterOf(was, id), diameterOf(now, id)];
    if (old === size || old === null || size === null) continue;
    grown.add(id);
    if (size < old) wrong.push(`${id} got smaller`);
    if (!ids.includes(id)) wrong.push(`${id} was not to change`);
    if (!own.prices.pipes.some((one) => Math.abs(one.size / 1000 - size) < 1e-9)) wrong.push(`${id} has a size that has no price`);
    for (const [node, offset] of [[row[1], row[5]], [row[2], row[6]]] as const) {
      const [rim, level] = [rimOf(was, node as string), endLevel(was, node as string, offset)];
      if (rim !== null && level !== null && rim - level - size < own.cover - 1e-9) wrong.push(`${id} has too little cover at ${node}`);
    }
  }
  for (const row of rowsOf(now, 'CONDUITS')) for (const after of rowsOf(now, 'CONDUITS')) {
    if (grown.has(row[0] as string) && key(after[1] ?? '') === key(row[2] ?? '') && (diameterOf(now, after[0] as string) ?? 9) < (diameterOf(now, row[0] as string) as number) - 1e-9) wrong.push(`${row[0]} runs into ${after[0]}, which is smaller`);
  }
  return wrong;
}

describe('the prices', () => {
  it('are read as they are typed or pasted, a size and its price on each line', () => {
    expect(readPrices('300, 580\n375, 730')).toEqual([{ size: 300, price: 580 }, { size: 375, price: 730 }]);
    expect(readPrices('375\t$1,730.50\n\n300; 580\r\n')).toEqual([{ size: 300, price: 580 }, { size: 375, price: 1730.5 }]);
    expect(readPrices('300 580\n300 600')).toEqual([{ size: 300, price: 600 }]);
    expect(readPrices('300 580,5')).toEqual([{ size: 300, price: 580.5 }]);
    for (const typed of ['', '300', '300 0', '300 -5', 'big 580', '300 580 mm']) expect([typed, readPrices(typed)]).toEqual([typed, null]);
    expect(readPrices(writePrices(wish.prices.pipes))).toEqual(wish.prices.pipes);
    // A size is read as a price is: 1,200 mm are twelve hundred of them, and not a pipe of 1.2 mm.
    expect(readPrices('1,200 2,500\n900 1,930.50')).toEqual([{ size: 900, price: 1930.5 }, { size: 1200, price: 2500 }]);
  });

  it('take a number as people write money, in the list and in the fields', () => {
    const read = (typed: string): number => amountOf(typed);
    expect(['100,000', '$100,000', '1,730.50', '1 000', '2,500,000', ' 300 '].map(read)).toEqual([100_000, 100_000, 1730.5, 1000, 2_500_000, 300]);
    // A comma before a fraction is a point, and a number that begins with 0 has no thousands.
    expect(['12,5', '0,125', '0,300', '1,23', '.5', '28'].map(read)).toEqual([12.5, 0.125, 0.3, 1.23, 0.5, 28]);
    for (const typed of ['', '  ', '$', 'ten', '1.000,5', '1,00,000', '5 m']) expect([typed, Number.isNaN(read(typed))]).toEqual([typed, true]);
  });

  it('make the cost of a design: length, size, depth and tanks', () => {
    // P1 is 0.375 m wide. By hand: its length, the price of the size, and a tenth more for each metre below 2.5 m.
    const model = modelOf(example);
    const ground = survey(example, pipes, wish);
    const at = ground.pipes.findIndex(({ id }) => id === 'P1');
    const row = rowOf(model, 'CONDUITS', 'P1') as readonly string[];
    const deep = [[row[1], row[5]], [row[2], row[6]]].map(([node, offset]) => (rimOf(model, node as string) as number) - (endLevel(model, node as string, offset) as number));
    const factor = 1 + 0.1 * Math.max(((deep[0] as number) + (deep[1] as number)) / 2 - 2.5, 0);
    const design = { at: ground.pipes.map((_, i) => (i === at ? 1 : 0)), tanks: new Map([[[...ground.spots.keys()][0] as string, 200]]) };
    expect(costOf(ground, untouched(ground))).toBe(0);
    expect(costOf(ground, design)).toBeCloseTo((numberOf(row[3]) as number) * factor * (wish.prices.pipes.find(({ size }) => size === 450)?.price as number) + 100_000 + 200 * 1000, 6);
  });
});

describe('more rain', () => {
  const fell = (report: Report): number => (report.subcatchmentRunoff ?? [])[0]?.precipitation ?? 0;

  it('is every reading of the storm times the factor, the first one too', async () => {
    const [once, more] = [await run(example), await run(withRain(example, 1.5))];
    expect(fell(more) / fell(once)).toBeCloseTo(1.5, 3);
    // Several readings on a line, with a date and without one, and a series that no gauge uses.
    const other = parseDoc('[RAINGAGES]\nG INTENSITY 0:05 1 TIMESERIES Storm\n[TIMESERIES]\nStorm 07/01/2026 0:00 10 0:05 20\nStorm 0.5 30\nTide 0:00 1\n');
    expect(rowsOf(modelOf(withRain(other, 1.2)), 'TIMESERIES')).toEqual([['Storm', '07/01/2026', '0:00', '12', '0:05', '24'], ['Storm', '0.5', '36'], ['Tide', '0:00', '1']]);
    expect(withRain(example, 1)).toBe(example);
  }, 30_000);

  it('is SWMM’s own monthly factor where the rain comes from a file, on top of one that is there', () => {
    const file = parseDoc('[RAINGAGES]\nG INTENSITY 0:05 1 FILE "rain.dat" STA01 MM\n[ADJUSTMENTS]\nRAINFALL 1 1 1 1 1 1.1 1 1 1 1 1 1\n');
    expect(rainFromFile(modelOf(file))).toBe(true);
    expect(rainFromFile(modelOf(example))).toBe(false);
    expect(rowsOf(modelOf(withRain(file, 1.2)), 'ADJUSTMENTS')).toEqual([['RAINFALL', '1.2', '1.2', '1.2', '1.2', '1.2', '1.32', '1.2', '1.2', '1.2', '1.2', '1.2', '1.2']]);
  });

  it('says of a model whether rain does anything in it, and whether a tank does', () => {
    expect(hasRain(modelOf(example))).toBe(true);
    expect(hasRain(modelOf(parseDoc(EXAMPLE.replace('[OPTIONS]', '[OPTIONS]\nIGNORE_RAINFALL YES'))))).toBe(false);
    expect(noTanks(modelOf(example))).toBeNull();
    expect(noTanks(modelOf(parseDoc(EXAMPLE.replace(/FLOW_ROUTING\s+\S+/, 'FLOW_ROUTING KINWAVE'))))).toContain('dynamic wave');
    expect(noTanks(modelOf(parseDoc(`${EXAMPLE}\n[FILES]\nUSE HOTSTART start.hsf\n`)))).toContain('hot start');
  });
});

describe('the ground', () => {
  it('takes the pipe in the ground for the size of the list that it is, however the file rounds it', () => {
    // Ten inches are 0.8333 ft with four decimals and 0.83 with two, and 10/12 by the list.
    for (const ten of ['0.8333', '0.83', '0.8333333333']) {
      const doc = street({ us: true, sizes: ['0.6667', ten, ten] });
      const [first, second] = survey(doc, three, { ...wish, ...feet }).pipes;
      // The next size for the pipe of ten inches is twelve, and eight inches have ten next.
      expect([ten, second?.sizes.slice(0, 2), second?.costs[0]]).toEqual([ten, [Number(ten), 1], 0]);
      expect([ten, first?.sizes.slice(0, 3)]).toEqual([ten, [0.6667, 10 / 12, 1]]);
      // Where the pipes below stay as they are, the first one can still be as large as they are: ten inches by the
      // list run into no smaller pipe where the file has ten inches as 0.8333 ft.
      expect([ten, survey(doc, ['P1'], { ...wish, ...feet }).pipes[0]?.sizes]).toEqual([ten, [0.6667, 10 / 12]]);
    }
  });

  it('gives a pipe no more room than it has at a node without a depth, where SWMM takes the top of the highest pipe for the rim', () => {
    const sizes = ['0.2', '0.3', '0.3'] as const;
    // What becomes of each pipe: it grows, it is held by nodes without a depth and by nothing else, or it stays as it
    // is for another reason. And the nodes that hold pipes that way. A pipe that grows is not held.
    const grows = (own: Partial<Street>, more: Partial<Wish> = {}, ids: readonly string[] = three): [string[], readonly string[]] => {
      const ground = survey(street({ sizes, ...own }), ids, { ...wish, ...more });
      expect(ground.pipes.filter((pipe) => pipe.held && pipe.sizes.length > 1)).toEqual([]);
      return [ground.pipes.map((pipe) => (pipe.sizes.length > 1 ? 'grows' : pipe.held ? 'held' : 'stays')), ground.rimless];
    };
    expect(grows({})).toEqual([['grows', 'grows', 'grows'], []]);
    // A has no depth, so the pipe that starts there stays as it is. The others have their rims.
    expect(grows({ nodes: 'A 101.5 0\nB 101 2.4\nC 100.5 2.6' })).toEqual([['held', 'grows', 'grows'], ['A']]);
    // B has none: both pipes that meet there are held. With no cover asked for, the smaller one fits under the top of
    // the larger.
    expect(grows({ nodes: 'A 101.5 2.2\nB 101 0\nC 100.5 2.6' })).toEqual([['held', 'held', 'grows'], ['B']]);
    expect(grows({ nodes: 'A 101.5 2.2\nB 101 0\nC 100.5 2.6' }, { cover: 0 })).toEqual([['grows', 'held', 'grows'], ['B']]);
    expect(survey(street({ sizes, nodes: 'A 101.5 2.2\nB 101 0\nC 100.5 2.6' }), three, { ...wish, cover: 0 }).pipes[0]?.sizes).toEqual([0.2, 0.25, 0.3]);
    // A pipe that something else keeps as it is is not put down to the node: a list that has no larger size, a node
    // at its other end that is too shallow, or the pipe below it, which has no room to grow.
    const short = { prices: { ...wish.prices, pipes: [{ size: 200, price: 400 }, { size: 300, price: 580 }] } };
    expect(grows({ nodes: 'A 101.5 2.2\nB 101 2.4\nC 100.5 0' }, short)).toEqual([['grows', 'stays', 'stays'], []]);
    expect(grows({ nodes: 'A 101.5 0.5\nB 101 0\nC 100.5 2.6' })).toEqual([['stays', 'held', 'grows'], ['B']]);
    const even = ['0.3', '0.3', '0.3'] as const;
    expect(grows({ sizes: even, nodes: 'A 101.5 0\nB 101 2.4\nC 100.5 0.6' })).toEqual([['stays', 'stays', 'stays'], []]);
    expect(grows({ sizes: even, nodes: 'A 101.5 0\nB 101 2.4\nC 100.5 2.6' })).toEqual([['held', 'grows', 'grows'], ['A']]);
    // A pipe is also held by the nodes of the pipes that it runs into, where no new pipe runs into a smaller one. P1
    // of 450 mm would need P2 as large as its next size, and P2 has no room for that under the top of P3 at C. P2
    // itself can still grow a little, and is not held.
    const below = { sizes: ['0.45', '0.3', '0.45'] as const, nodes: 'A 101.5 0\nB 101 2\nC 100.5 0' };
    expect(grows(below, { cover: 0 })).toEqual([['held', 'grows', 'held'], ['A', 'C']]);
    // So a depth at A alone does not free P1: C still holds it, as it does where a box of 600 mm beside P1 holds the
    // rim at A up. Where a new pipe may run into a smaller one, C holds P3 and nothing else.
    const deep = { ...below, nodes: 'A 101.5 2\nB 101 2\nC 100.5 0' };
    expect(grows(deep, { cover: 0 })).toEqual([['held', 'grows', 'held'], ['C']]);
    expect(grows({ ...below, pipes: 'X A B 100 0.013 0 0', shapes: 'X RECT_CLOSED 0.6 1 0 0' }, { cover: 0 })).toEqual([['held', 'grows', 'held'], ['C']]);
    expect(grows(deep, { cover: 0, downstream: false })).toEqual([['grows', 'grows', 'held'], ['C']]);
    // A node can hold a pipe that is not at it, and no pipe of its own. A box of 450 mm at C holds the rim up there,
    // so P2 and P3 of 300 mm grow to 450 mm under it, and P1 of 450 mm, with a depth at both its nodes, grows past
    // neither.
    const boxed = { sizes: ['0.45', '0.3', '0.3'] as const, nodes: 'A 101.5 2\nB 101 2\nC 100.5 0', pipes: 'X C Out 100 0.013 0 0', shapes: 'X RECT_CLOSED 0.45 1 0 0' };
    expect(grows(boxed, { cover: 0 })).toEqual([['held', 'grows', 'grows'], ['C']]);
    // Where a new pipe may run into a smaller one, the pipes below hold nothing at all, and P1 grows. So P1 of 300 mm
    // is held by A alone where P2 of 200 mm has room at C for 300 mm and no more, under the top of P3, and P3 is not
    // among the pipes that are asked of: C is the node of no pipe that is held. Where P2 has to be as large as P1, it
    // is P3 that keeps them both, and no depth would change that.
    expect(grows(boxed, { cover: 0, downstream: false })).toEqual([['grows', 'grows', 'grows'], []]);
    const narrow = { sizes: ['0.3', '0.2', '0.3'] as const, nodes: 'A 101.5 0\nB 101 2\nC 100.5 0' };
    expect(grows(narrow, { cover: 0, downstream: false }, ['P1', 'P2'])).toEqual([['held', 'grows', 'stays'], ['A']]);
    expect(grows(narrow, { cover: 0 }, ['P1', 'P2'])).toEqual([['stays', 'grows', 'stays'], []]);
    // The pipe that it runs into can be as large as it is: three pipes of 300 mm, and only C without a depth.
    expect(grows({ sizes: even, nodes: 'A 101.5 2.2\nB 101 2.4\nC 100.5 0' })).toEqual([['held', 'held', 'held'], ['C']]);
    // One that is larger already holds nothing, whatever its own nodes are like: P2 of 600 mm has no cover at C.
    expect(grows({ sizes: ['0.3', '0.6', '0.6'], nodes: 'A 101.5 0\nB 101 2.4\nC 100.5 0' }, {}, ['P1'])).toEqual([['held', 'stays', 'stays'], ['A']]);
    // One that the file rounds to just under the size holds nothing either: 375 mm are 0.37 m with two decimals, and
    // P1 of 300 mm would run into no smaller pipe at 375 mm. C has no depth, and is not named.
    const upTo375 = { cover: 0, prices: { ...wish.prices, pipes: wish.prices.pipes.filter(({ size }) => size <= 375) } };
    expect(grows({ sizes: ['0.3', '0.37', '0.37'], nodes: 'A 101.5 0\nB 101 2.4\nC 100.5 0' }, upTo375)).toEqual([['held', 'stays', 'stays'], ['A']]);
    // The cover counts at such a node as at any other. A box of 300 mm beside P1 holds the rim at A up, and under
    // 0.3 m of cover that leaves P1 of 200 mm no room for 250 mm, which would fit under the top of the box.
    expect(grows({ nodes: 'A 101.5 0\nB 101 2.4\nC 100.5 2.6', pipes: 'X A B 100 0.013 0 0', shapes: 'X RECT_CLOSED 0.3 1 0 0' })).toEqual([['held', 'grows', 'grows'], ['A']]);
    // And the way down ends where the pipes run in a ring: one of four pipes that are all held, and one from B by C
    // and D back to B, whose pipes grow to the 450 mm of the box at C and keep P1 of 450 mm from its next size.
    const ring = { sizes: even, nodes: 'A 101.5 0\nB 101 0\nC 100.5 0', pipes: 'X C A 100 0.013 0 0', shapes: 'X CIRCULAR 0.3 0 0 0 1' };
    expect(grows(ring, {}, [...three, 'X'])).toEqual([['held', 'held', 'held', 'held'], ['A', 'B', 'C']]);
    const round = { sizes: ['0.45', '0.3', '0.3'] as const, nodes: 'A 101.5 3\nB 101 3\nC 100.5 0\nD 100.5 3', pipes: 'P4 C D 100 0.013 0 0\nP5 D B 100 0.013 0 0\nX C Out 100 0.013 0 0', shapes: 'P4 CIRCULAR 0.3 0 0 0 1\nP5 CIRCULAR 0.3 0 0 0 1\nX RECT_CLOSED 0.45 1 0 0' };
    expect(grows(round, { cover: 0 }, [...three, 'P4', 'P5'])).toEqual([['held', 'grows', 'grows', 'grows', 'grows'], ['C']]);
    // A storage node keeps the depth that it has: without one its rim is at its bottom, and SWMM raises nothing there.
    const store = { nodes: 'A 101.5 2.2\nC 100.5 2.6', more: '[STORAGE]\nB 101 0 0 FUNCTIONAL 0 0 10' };
    expect([grows(store), grows(store, { cover: 0 })]).toEqual([[['stays', 'stays', 'grows'], []], [['stays', 'stays', 'grows'], []]]);
    // Another conduit at such a node holds the rim up, by its own height: a box of 1 m, a round pipe of 1 m with 0.4 m
    // of sediment in it, whose top is where the pipe has it, and an ellipse or an arch by its own two sizes.
    const largest = (shape: string): number | undefined => survey(street({ sizes, nodes: 'A 101.5 0\nB 101 2.4\nC 100.5 2.6', pipes: 'X A B 100 0.013 0 0', shapes: `X ${shape} 1` }), three, wish).pipes[0]?.sizes.at(-1);
    expect(['RECT_CLOSED 1 1 0 0', 'FILLED_CIRCULAR 1 0.4 0 0', 'HORIZ_ELLIPSE 1 1.5 0 0', 'ARCH 1 1.5 0 0'].map(largest)).toEqual([0.675, 0.675, 0.675, 0.675]);
    // One whose height is not in its line counts as nothing: a channel by a transect, an ellipse or an arch of a
    // standard size, which has a code where its height would be, and a link that only stands for a pipe.
    expect(['IRREGULAR Ditch', 'HORIZ_ELLIPSE 10 0 0 0', 'VERT_ELLIPSE 10 0 0 0', 'ARCH 1 1.5 10 0', 'DUMMY 1 0 0 0'].map(largest)).toEqual([0.2, 0.2, 0.2, 0.2, 0.2]);
  });

  it('goes over a long sewer in little time, also where no node has a depth', () => {
    // Six thousand pipes in a row, all of 300 mm. Where no node has a depth every pipe is held, each by its own nodes
    // and by all those below it. Where only the last node has none, that one holds them all, and the limit that it
    // sets goes up the whole sewer. The file may name the pipes from the top down or from the outfall up.
    const names = Array.from({ length: 6000 }, (_, i) => `N${i}`);
    const ids = names.map((_, i) => `P${i}`);
    const sewer = (depths: (i: number) => number, up = false): Doc => {
      const pipes = names.map((name, i) => `P${i} ${name} ${names[i + 1] ?? 'Out'} 50 0.013 0 0`);
      return parseDoc(['[OPTIONS]', 'FLOW_UNITS LPS', 'FLOW_ROUTING DYNWAVE', '[JUNCTIONS]', ...names.map((name, i) => `${name} ${(1000 - i * 0.05).toFixed(2)} ${depths(i)}`), '[OUTFALLS]', 'Out 600 FREE NO',
        '[CONDUITS]', ...(up ? pipes.reverse() : pipes), '[XSECTIONS]', ...ids.map((id) => `${id} CIRCULAR 0.3 0 0 0 1`)].join('\n'));
    };
    const count = (doc: Doc): [number[], readonly string[]] => {
      const ground = survey(doc, ids, wish);
      return [[ground.pipes.filter(({ held }) => held).length, ground.pipes.filter(({ sizes }) => sizes.length > 1).length, ground.rimless.length], ground.rimless.slice(0, 2)];
    };
    const [none, deep, down, up] = [sewer(() => 0), sewer(() => 3), sewer((i) => (i === 5999 ? 0 : 3)), sewer((i) => (i === 5999 ? 0 : 3), true)];
    expect(count(none)).toEqual([[6000, 0, 6000], ['N0', 'N1']]);
    expect([count(down), count(up)]).toEqual([[[6000, 0, 1], ['N5999']], [[6000, 0, 1], ['N5999']]]);
    expect(count(deep)).toEqual([[0, 6000, 0], []]);
    // None of them takes much longer than the sewer whose nodes all have a depth: the time goes with the number of
    // pipes, and not with its square, which would be twenty times as long here. The quickest of three goes counts,
    // so that a computer that is busy with other things makes no difference.
    const time = (doc: Doc): number => Math.min(...[0, 1, 2].map(() => {
      const from = performance.now();
      survey(doc, ids, wish);
      return performance.now() - from;
    }));
    const plain = time(deep);
    for (const doc of [none, down, up]) expect(time(doc)).toBeLessThan(8 * plain);
  }, 200_000);

  it('counts the places for a tank whether or not one was asked for, and knows whether less cover would give a pipe a larger size', () => {
    const ground = (own: Partial<Street> = {}, more: Partial<Wish> = {}): ReturnType<typeof survey> => survey(street({ sizes: ['0.2', '0.3', '0.3'], ...own }), three, { ...wish, ...more });
    // The three manholes are 2.2 to 2.6 m deep, and a tank takes 1.8 m. Without the wish for tanks the search has no
    // place for one, and the page still knows that there would be three.
    expect([ground().places, ground().spots.size, ground({}, { tanks: false }).places, ground({}, { tanks: false }).spots.size]).toEqual([3, 3, 3, 0]);
    expect(ground({ nodes: 'A 101.5 1.5\nB 101 1.7\nC 100.5 2.6' }, { tanks: false }).places).toBe(1);
    // A model that SWMM routes without water backing up has no use for a tank.
    const kinematic = parseDoc(writeDoc(street({ sizes: ['0.2', '0.3', '0.3'] })).replace('DYNWAVE', 'KINWAVE'));
    expect(noTanks(modelOf(kinematic))).not.toBeNull();
    expect(survey(kinematic, three, wish).places).toBe(0);
    // Manholes of 0.6 m leave 0.3 m under the cover that is asked for: the first pipe, of 200 mm, grows to 300 mm and
    // no further, and with less cover it would. With none asked for, there is no less.
    const shallow = { nodes: 'A 101.5 0.6\nB 101 0.6\nC 100.5 0.6' };
    expect(ground(shallow).pipes.map((pipe) => pipe.sizes.at(-1))).toEqual([0.3, 0.3, 0.3]);
    expect([ground(shallow).lessCover, ground(shallow, { cover: 0 }).lessCover]).toEqual([true, false]);
    // Where the list ends before the ground does, less cover gives no pipe a larger size.
    const short = { prices: { ...wish.prices, pipes: [{ size: 200, price: 400 }, { size: 300, price: 580 }] } };
    expect([ground({}, short).pipes.map((pipe) => pipe.sizes.at(-1)), ground({}, short).lessCover]).toEqual([[0.3, 0.3, 0.3], false]);
  });

  it('reads the depth of a divider where its line has it, and takes an outfall to have no rim', () => {
    const sizes = ['0.2', '0.3', '0.3'] as const;
    const all = (own: Partial<Street>): (readonly number[])[] => survey(street({ sizes, ...own }), three, wish).pipes.map((pipe) => pipe.sizes);
    // B is the shallowest node, 1.2 m deep, so its depth is what the two pipes at it can grow to: 900 mm under 0.3 m.
    const plain = all({ nodes: 'A 101.5 2.2\nB 101 1.2\nC 100.5 2.6' });
    expect(plain.map((own) => own.at(-1))).toEqual([0.9, 0.9, 2.1]);
    // B as a divider, as deep as the junction was. Its depth comes after what its way of dividing takes.
    for (const kind of ['OVERFLOW', 'CUTOFF 0.01', 'TABULAR Split', 'WEIR 0.01 0.5 3.3']) expect([kind, all({ nodes: 'A 101.5 2.2\nC 100.5 2.6', more: `[DIVIDERS]\nB 101 P2 ${kind} 1.2 0 0 0` })]).toEqual([kind, plain]);
    // One without a depth is a node without a rim of its own.
    expect(all({ nodes: 'A 101.5 2.2\nC 100.5 2.6', more: '[DIVIDERS]\nB 101 P2 CUTOFF 0.01' }).map((own) => own.length)).toEqual([1, 1, plain[2]?.length]);
    // The last pipe ends at the outfall, and has the cover to keep at its upper end only.
    expect(plain[2]?.at(-1)).toBe(2.1);
  });
});

describe('a search with SWMM', () => {
  it('finds designs that hold, keep the rules, and cost less than sizing every pipe', async () => {
    const found = await hunt(260);
    expect(found.problem).toBeUndefined();
    expect(found.now?.nodes).toBe((await flooded(example, 1.2)).length);
    expect(found.now?.nodes).toBeGreaterThan(0);
    expect(found.answers.map(({ kind }) => kind)).toEqual(['any', 'pipes']);
    const [any, alone] = found.answers as [Answer, Answer];
    expect(any.cost).toBeLessThan(alone.cost);
    expect(any.tanks.length).toBeGreaterThan(0);
    expect(alone.tanks).toEqual([]);
    expect([found.nearest, found.alone, found.aloneVolume, found.limited, found.aloneLimited]).toEqual([[], [], 0, null, null]);
    expect(alone.cost).toBeLessThan((found.sized as { cost: number }).cost);
    for (const answer of found.answers) {
      // The file as it is taken into the page, run by SWMM: dry with its own rain and with a fifth more.
      expect(await flooded(answer.doc, 1)).toEqual([]);
      expect(await flooded(answer.doc, 1.2)).toEqual([]);
      expect(broken(example, answer, wish, pipes)).toEqual([]);
      const ground = survey(example, pipes, wish);
      const design = { at: ground.pipes.map(({ id, sizes }) => { const to = answer.changes.find((one) => one.id === id)?.to; return to === undefined ? 0 : sizes.indexOf(to); }), tanks: new Map(answer.tanks.map(({ node, volume }) => [key(node), volume])) };
      expect(costOf(ground, design)).toBeCloseTo(answer.cost, 6);
    }
    // A tank is the junction made a storage node, with its volume between the top of the pipe and the rim.
    const [tank] = any.tanks as [Answer['tanks'][number]];
    const model = modelOf(any.doc);
    expect(rowOf(model, 'JUNCTIONS', tank.node)).toBeUndefined();
    expect(rowOf(model, 'STORAGE', tank.node)?.[4]).toBe('TABULAR');
    expect(rowOf(model, 'COORDINATES', tank.node)).toEqual(rowOf(modelOf(example), 'COORDINATES', tank.node));
    // What more rain than that does to it, as the page says it.
    const checked = await check(any.doc, 0.2, run);
    expect(checked?.own).toBe(0);
    expect(checked?.beyond?.nodes).toBe((await flooded(any.doc, 1.4)).length);
  }, 400_000);

  it('comes to the same answers when one lane runs the same way again', async () => {
    const [one, other] = await Promise.all([hunt(60, { tanks: false }), hunt(60, { tanks: false })]);
    expect(one.answers.map(({ doc }) => writeDoc(doc))).toEqual(other.answers.map(({ doc }) => writeDoc(doc)));
  }, 200_000);

  it('changes nothing beyond the parts that it was given', async () => {
    // Without the first pipe, which a search of all of them makes larger: tanks do what it would have done.
    const some = pipes.filter((id) => id !== 'P1');
    const found = await hunt(60, {}, example, some);
    expect(found.answers.length).toBeGreaterThan(0);
    const beside = new Set(rowsOf(modelOf(example), 'CONDUITS').filter((row) => some.includes(row[0] as string)).flatMap((row) => [row[1], row[2]]));
    for (const answer of found.answers) {
      expect(broken(example, answer, wish, some)).toEqual([]);
      expect(answer.tanks.filter(({ node }) => !beside.has(node))).toEqual([]);
      expect(await flooded(answer.doc, 1.2)).toEqual([]);
    }
    const near = new Set(rowsOf(modelOf(example), 'CONDUITS').filter((row) => row[0] === 'P1').flatMap((row) => [row[1], row[2]]));
    expect([...survey(example, ['P1'], wish).spots.values()].every(({ id }) => near.has(id))).toBe(true);
  }, 200_000);

  it('has nothing to fix where nothing floods, and says why SWMM does not run', async () => {
    const dry = await hunt(50, {}, withRain(example, 0.3));
    expect([dry.now?.nodes, dry.answers, dry.runs]).toEqual([0, [], 1]);
    // What it knows of the ground it says all the same: the two pipes at a node without a depth, and that node.
    const bare = await hunt(1, {}, street({ sizes: ['0.2', '0.3', '0.3'], nodes: 'A 101.5 2.2\nB 101 0\nC 100.5 2.6' }), three);
    expect([bare.runs, bare.rimless]).toEqual([1, { pipes: 2, nodes: ['B'] }]);
    const refused = await hunt(50, {}, setCell(example, 'CONDUITS', 'P1', 4, '0'));
    expect(refused.problem).toMatch(/^ERROR \d+/);
    expect(refused.answers).toEqual([]);
  }, 60_000);

  it('gives up where no design can hold, and names what still floods', async () => {
    // One pipe that may change, with no size on the list that is larger.
    const found = await hunt(300, { tanks: false, prices: { ...wish.prices, pipes: [{ size: 150, price: 1 }] } });
    expect(found.answers).toEqual([]);
    expect(found.runs).toBeLessThan(20);
    expect(found.nearest.length).toBeGreaterThan(0);
  }, 120_000);

  it('names what still floods with larger pipes alone, where only a design with tanks held', async () => {
    const found = await hunt(80, { prices: { ...wish.prices, pipes: [{ size: 150, price: 1 }] } });
    expect(found.answers.map(({ kind }) => kind)).toEqual(['any']);
    expect([found.answers[0]?.changes, found.nearest]).toEqual([[], []]);
    // No pipe can get larger, so the nearest design of pipes alone is the model as it is, under the rain that designs
    // are tried with: a hundredth more than was asked for.
    const now = judge(await run(withRain(example, 1.2 * 1.01)));
    expect(now.floods.length).toBeGreaterThan(0);
    expect([found.alone, found.aloneVolume]).toEqual([now.floods.map(({ id }) => id), now.volume]);
    expect([found.limited, found.aloneLimited]).toEqual([null, null]);
  }, 200_000);

  /** The street with a roof at B and at C too, of so many hectares each, and with what else is given of a street. */
  const roofed = (b: string, c: string, own: Partial<Street> = {}): Doc => street({ sizes: ['0.2', '0.2', '0.2'], ...own, more: `[SUBCATCHMENTS]\nS2 G B ${b} 70 55 1 0\nS3 G C ${c} 70 55 1 0\n[SUBAREAS]\nS2 0.013 0.25 1.5 5 25 OUTLET\nS3 0.013 0.25 1.5 5 25 OUTLET\n[INFILTRATION]\nS2 76 13 4 7 0\nS3 76 13 4 7 0\n${own.more ?? ''}` });
  /** A cheap tank, and a list of pipes that ends at that size. */
  const upTo = (largest: number): Partial<Wish> => ({ prices: { ...wish.prices, pipes: wish.prices.pipes.filter(({ size }) => size <= largest), tank: 2000, volume: 20 } });
  /**
   * That street with a second outfall on a branch of its own, which floods nowhere and which no design touches: its
   * peak goes with the rain. And no more allowed at an outfall than it has now.
   */
  const brook = roofed('0.2', '0.4', { nodes: 'A 101.5 2.2\nB 101 2.4\nC 100.5 2.6\nD 101 3', pipes: 'P9 D Brook 100 0.013 0 0', shapes: 'P9 CIRCULAR 0.6 0 0 0 1',
    more: '[OUTFALLS]\nBrook 100 FREE NO\n[SUBCATCHMENTS]\nS9 G D 0.4 70 55 1 0\n[SUBAREAS]\nS9 0.013 0.25 1.5 5 25 OUTLET\n[INFILTRATION]\nS9 76 13 4 7 0' });
  const none = { ...upTo(600), outfall: 0 };

  it('keeps the nodes of the nearest design of pipes alone, whichever of two searches of one question came to it', async () => {
    // Rain at all three nodes, a list that ends at 250 mm and a cheap tank: only designs with tanks hold. The first
    // search comes to pipes alone that leave two nodes flooding. One that goes on from its answer and is stopped after
    // six runs has run, of pipes alone, only the model as it is, where all three flood. Taken together, the nodes are
    // those of the design that came nearer, whichever of the two searches it was in.
    const [doc, own] = [roofed('0.3', '0.2'), upTo(250)];
    const first = await hunt(100, own, doc, three);
    expect([first.answers.map(({ kind }) => kind), first.alone]).toEqual([['any'], ['A', 'B']]);
    const on = await hunt(6, own, doc, three, first.answers);
    expect([on.answers.map(({ kind }) => kind), on.alone]).toEqual([['any'], ['A', 'B', 'C']]);
    expect(on.aloneVolume).toBeGreaterThan(first.aloneVolume);
    for (const both of [joined(first, on), joined(on, first)]) expect([both.alone, both.aloneVolume]).toEqual([first.alone, first.aloneVolume]);
    expect(foundWords(modelOf(doc), joined(first, on), 0.2, first.runs)).toContain('the cheapest of 106 runs of SWMM. The 6 runs of this search found nothing cheaper. No design of larger pipes alone held: A and B still flood in the one that came nearest.');
    // The other way round, with most of the rain at C and a list up to 375 mm. The first search is stopped as soon as
    // a tank holds, when all three nodes still flood with pipes alone. SWMM does not get through the run of that
    // answer in the search that goes on, its second run, and that search is stopped as soon as it has come nearer
    // with pipes alone: it has no answer of its own then, and what it learned of pipes alone counts.
    const [wet, wider] = [roofed('0.2', '0.4'), upTo(375)];
    const stoppedWhen = async (enough: (found: Found) => boolean, from: readonly Answer[] = []): Promise<Found> => {
      for (let most = 1; ; most += 1) {
        const found = await hunt(most, wider, wet, three, from, (order) => from.length > 0 && order === 2);
        if (enough(found) || most === 60) return found;
      }
    };
    const early = await stoppedWhen(({ answers }) => answers.length > 0);
    expect([early.answers.map(({ kind }) => kind), early.alone]).toEqual([['any'], ['A', 'B', 'C']]);
    const lost = await stoppedWhen(({ answers, alone, aloneVolume }) => answers.length > 0 || (alone.length > 0 && aloneVolume < early.aloneVolume), early.answers);
    expect([lost.answers, lost.failed?.runs, lost.nearest, lost.alone]).toEqual([[], 1, ['A', 'B'], ['A', 'B']]);
    expect(joined(early, lost)).toMatchObject({ answers: early.answers, nearest: [], alone: ['A', 'B'], aloneVolume: lost.aloneVolume });
    expect(foundWords(modelOf(wet), joined(early, lost), 0.2, early.runs)).toContain(`the cheapest of ${early.runs + lost.runs} runs of SWMM. The ${lost.runs} runs of this search found nothing cheaper. No design of larger pipes alone held: A and B still flood in the one that came nearest.`);
    // A search keeps to its nearest design of pipes alone when it goes on to others that leave more water out: the
    // first search still names that one after 25 runs.
    const longer = await hunt(25, wider, wet, three);
    expect([longer.alone, longer.aloneVolume]).toEqual([lost.alone, lost.aloneVolume]);
  }, 200_000);

  it('says what the limit at the outfalls stood in the way of: of every design where none held, and of pipes alone', async () => {
    // The same street with the whole list, and no more allowed at the outfall than it has now. After ten runs a
    // design with a tank has kept every node dry, with more than twice the peak at the outfall, and no design of
    // pipes alone has. After twenty one of those has too, with five times the peak: the search says the first of
    // every design, and keeps the second for a search that goes on.
    const [wet, tight] = [roofed('0.2', '0.4'), { ...upTo(Number.POSITIVE_INFINITY), outfall: 0 }];
    const [soon, later] = [await hunt(10, tight, wet, three), await hunt(20, tight, wet, three)];
    expect([soon.answers, soon.limited?.outfall, soon.aloneLimited]).toEqual([[], 'Out', null]);
    // The nodes are told apart the same way: in the nearest design of all, which has a tank, only A still floods, and
    // in the nearest of pipes alone all three do.
    expect([soon.nearest, soon.alone]).toEqual([['A'], ['A', 'B', 'C']]);
    expect([later.answers, later.limited?.outfall, later.aloneLimited?.outfall]).toEqual([[], 'Out', 'Out']);
    expect(later.limited?.rise).toBeLessThanOrEqual(soon.limited?.rise as number);
    expect(later.aloneLimited?.rise).toBeGreaterThan(2 * (later.limited?.rise as number));
    expect(foundWords(modelOf(wet), later, 0.2)).toContain(`Some kept every node from flooding, but in the best of them the peak at Out rises by ${write((later.limited?.rise as number) * 100, 1)}%, more than you allow`);
    // Once a design with a tank keeps to the limit, the limit is what pipes alone have no answer for.
    const held = await hunt(40, tight, wet, three);
    expect([held.answers.map(({ kind }) => kind), held.limited]).toEqual([['any'], later.aloneLimited]);
    expect(held.aloneLimited).toEqual(held.limited);
    expect(foundWords(modelOf(wet), held, 0.2)).toContain(`Larger pipes alone stop the flooding only with more at the outfalls than you allow: in the best of them the peak at Out rises by ${write((held.limited?.rise as number) * 100, 1)}%.`);
    // The second run of such a search says what the outfalls carry now under the rain that designs are tried with.
    // Where SWMM gets through it neither at first nor when it is run once more, the peaks of the first run stand in.
    // This outfall has the same peak under both rains, so the search finds the same tank and says the same of pipes
    // alone.
    const crashed = await hunt(41, tight, wet, three, [], (order) => order === 2 || order === 3);
    expect([crashed.failed?.runs, crashed.answers.map(({ cost }) => cost), crashed.limited]).toEqual([2, held.answers.map(({ cost }) => cost), held.limited]);
  }, 200_000);

  it('measures a limit at the outfalls against the model under the same rain, and runs it once more where SWMM did not get through', async () => {
    // The peak of the second outfall goes with the rain. With no more allowed than each outfall has now a tank holds,
    // because the peaks that count under the rain that designs are tried with are those of the model under that rain,
    // the second run of the search. Under the peaks of the first run, with a hundredth less rain, that outfall alone
    // would be too much in every design.
    const found = await hunt(30, none, brook, three);
    expect([found.answers.map(({ kind }) => kind), found.limited?.outfall]).toEqual([['any'], 'Out']);
    // SWMM may not get through that run. It is run once more, and with that one run more the search comes to the same.
    const again = await hunt(31, none, brook, three, [], (order) => order === 2);
    expect([again.failed?.runs, again.answers.map(({ cost }) => cost), again.limited]).toEqual([1, found.answers.map(({ cost }) => cost), found.limited]);
    // A run that was made good costs the search none of its verdicts. One that goes on from the tank under two and
    // a half times the rain runs it again in its third run, and has judged it there: it does not hold. With the run
    // before it lost once that is the fourth run. Stopped before it, or with SWMM not through it, the search has not
    // judged the tank, nor where the run before it was lost twice: then the peaks are those of another rain.
    const on = (most: number, ...lost: number[]): Promise<Found> => hunt(most, { ...none, margin: 1.5 }, brook, three, found.answers, (order) => lost.includes(order));
    const went = [await on(3), await on(4, 2), await on(3, 2), await on(8, 2, 4), await on(8, 2, 3)];
    expect(went.map(({ answers, judged }) => [answers.length, judged])).toEqual([[0, true], [0, true], [0, false], [0, false], [0, false]]);
    // The rise that the page names is over that run too. With larger pipes below P1 the peak at Out goes with the
    // rain, and a larger P1 alone is too much for it: by so much more than the model has under the same rain.
    const wide = (first: string): Doc => roofed('0.2', '0.4', { sizes: [first, '0.6', '0.6'] });
    const peak = async (first: string): Promise<number> => judge(await run(withRain(wide(first), 1.2 * 1.01))).outfalls.get(key('Out')) as number;
    const was = await peak('0.2');
    const rises: number[] = [];
    for (const first of ['0.25', '0.3', '0.375', '0.45', '0.525', '0.6']) rises.push(await peak(first) / was - 1);
    const named = (await hunt(20, none, wide('0.2'), three)).limited?.rise as number;
    expect(rises.filter((rise) => Math.abs(rise - named) < 1e-9)).toHaveLength(1);
  }, 200_000);

  it('holds a design to the limit at the outfalls under the rain that was asked for too, and not under a little less', async () => {
    // A design that holds is run under three rains. Here the report of one of them has a tenth more at the brook than
    // SWMM said, for every design: that is too much under the rain that designs are tried with and under the one that
    // was asked for, and under a little less nothing is asked of the outfalls.
    const found = await hunt(30, none, brook, three);
    // The rain of a run in hundredths of the one that was asked for, by the fourth reading of the storm.
    const rain = (model: Doc): number => Math.round(Number(rowsOf(modelOf(model), 'TIMESERIES')[3]?.[2]) / 108 / 1.2 * 100);
    const more = (report: Report): Report => ({ ...report, outfallLoading: (report.outfallLoading ?? []).map((row) => (row.id === 'Brook' ? { ...row, maxFlow: row.maxFlow * 1.1 } : row)) });
    const under = (share: number): Promise<Found> => hunt(30, none, brook, three, [], () => false, (report, run, model) => (run > 2 && rain(model) === share ? more(report) : report));
    const [tried, asked, less] = [await under(101), await under(100), await under(98)];
    expect([tried.answers, tried.limited?.outfall, asked.answers, less.answers.map(({ cost }) => cost)]).toEqual([[], 'Brook', [], found.answers.map(({ cost }) => cost)]);
  }, 200_000);

  it('ends by itself where there is nothing left to try', async () => {
    const found = await hunt(100_000, { tanks: false, margin: 0, prices: { ...wish.prices, pipes: [{ size: 900, price: 1 }] } }, example, ['P4', 'P7', 'P8']);
    expect(found.runs).toBeLessThan(500);
    expect(found.ended).toBe(true);
  }, 120_000);

  it('says that it was stopped whenever it was, also between two runs', async () => {
    // One lane runs the same way every time, and SWMM says the same of the same file. So each file is run once here,
    // and a search that may take fewer runs than the whole one took was stopped, however many those were.
    const doc = street({ sizes: ['0.2', '0.3', '0.3'] });
    const made = new Map<string, Promise<Report>>();
    const search = (most: number): Promise<Found> => {
      let left = most;
      return cheapest(doc, three, { ...wish, tanks: false }, {
        lanes: 1, more: () => left > 0, pause,
        run: (model) => {
          left -= 1;
          const file = writeDoc(model);
          const report = made.get(file) ?? run(model);
          made.set(file, report);
          return report;
        },
      });
    };
    const whole = await search(100_000);
    expect(whole.ended).toBe(true);
    expect(whole.runs).toBeGreaterThan(30);
    const asEnded: number[] = [];
    for (let most = 1; most < whole.runs; most += 1) if ((await search(most)).ended) asEnded.push(most);
    expect(asEnded).toEqual([]);
  }, 200_000);

  it('lays no new pipe where the one in the ground is as large, however the file rounds its size', async () => {
    // Ten inches are 0.8333 ft in a file. The first pipe floods at eight inches and is enough at ten, and the two of
    // ten inches below it stay in the ground: 300 ft at $150, and 0.75% more for a quarter of a foot below 8 ft.
    for (const ten of ['0.8333', '0.8333333333']) {
      const found = await hunt(60, feet, street({ us: true, area: '0.5', sizes: ['0.6667', ten, ten] }), three);
      expect([ten, found.answers.map(({ changes }) => changes.map(({ id }) => id))]).toEqual([ten, [['P1']]]);
      expect(found.answers[0]?.cost).toBeCloseTo(300 * 150 * 1.0075, 6);
      expect(await flooded((found.answers[0] as Answer).doc, 1.2)).toEqual([]);
    }
  }, 200_000);

  it('holds the peak at an outfall to its limit as closely as SWMM prints it, with two decimals and with three', async () => {
    // A larger first pipe stops the flooding and sends a good tenth more to the outfall. Where none more is allowed,
    // that is no design: with the flow in L/s, which SWMM prints with two decimals, and in m³/s, which have three.
    for (const units of ['LPS', 'CMS']) {
      const doc = street({ units, area: '0.2', sizes: ['0.2', '0.3', '0.3'] });
      const free = await hunt(60, { tanks: false }, doc, three);
      const rise = free.answers[0]?.most?.rise as number;
      expect([units, rise > 0.1]).toEqual([units, true]);
      const none = await hunt(60, { tanks: false, outfall: 0 }, doc, three);
      expect([units, none.answers, none.limited?.outfall]).toEqual([units, [], 'Out']);
      expect(none.limited?.rise).toBeGreaterThan(0.1);
      // With a tenth more than it takes, the same design is an answer again.
      const some = await hunt(60, { tanks: false, outfall: rise + 0.1 }, doc, three);
      expect([units, some.answers.map(({ cost }) => cost)]).toEqual([units, free.answers.map(({ cost }) => cost)]);
    }
  }, 200_000);

  it('compares the peak at an outfall as closely as SWMM prints it, in each of its units of flow', async () => {
    // SWMM prints a flow with three decimals in CMS and in MGD, and with two in its other units.
    for (const units of ['CFS', 'GPM', 'MGD', 'CMS', 'LPS', 'MLD']) {
      const us = ['CFS', 'GPM', 'MGD'].includes(units);
      const doc = street({ us, units, sizes: us ? ['1', '1', '1'] : ['0.3', '0.3', '0.3'] });
      const text = await reportText(doc);
      // The line of the outfall: its name, the share of the time with flow, the mean flow, the peak and the volume.
      const digits = /^\s*Out\s+\S+\s+\S+\s+\d+\.(\d+)\s+\S+\s*$/m.exec(text.slice(text.indexOf('Outfall Loading Summary')))?.[1];
      expect([units, digits?.length]).toEqual([units, units === 'CMS' || units === 'MGD' ? 3 : 2]);
      expect([units, stepOf(modelOf(doc))]).toEqual([units, Number(`1e-${digits?.length}`)]);
    }
  }, 60_000);

  it('lets a peak at an outfall pass that is printed one step over what is allowed, whatever the peak, and none that is two', () => {
    // Two peaks that are next to the same can be printed a step apart, so one step is no rise. The sum of a peak and a
    // step is not always the number that SWMM prints for the peak one step higher: 2.01 and 0.01 make
    // 2.0199999999999996, which is less than 2.02.
    for (const [step, digits] of [[0.01, 2], [0.001, 3]] as const) {
      let [one, two] = [0, 0];
      for (const first of [0, 100_000_000]) for (let i = first; i < first + 200_000; i += 1) {
        const [now, next, after] = [i, i + 1, i + 2].map((steps) => Number((steps * step).toFixed(digits))) as [number, number, number];
        if (next > capOf(now, 0, step)) one += 1;
        if (after > capOf(now, 0, step)) two += 1;
      }
      expect([step, one, two]).toEqual([step, 0, 400_000]);
    }
  });

  it('prices a size that is not on the list as the next one that is, where it says what sizing every pipe would cost', async () => {
    // The first pipe is 500 mm wide. Sizing makes no pipe smaller than one above it, so the two of 250 mm below get
    // 500 mm, which this list does not have. With a size of 600 mm on it they cost what that costs, and without one
    // the sizing has no price.
    const doc = street({ sizes: ['0.5', '0.25', '0.25'] });
    const list = [{ size: 300, price: 900 }, { size: 375, price: 1100 }];
    const short = await hunt(60, { tanks: false, prices: { ...wish.prices, pipes: list } }, doc, three);
    expect(short.answers.length).toBeGreaterThan(0);
    expect(short.sized).toBeNull();
    const longer = { ...wish, tanks: false, prices: { ...wish.prices, pipes: [...list, { size: 600, price: 2000 }] } };
    const long = await hunt(60, longer, doc, three);
    const factors = survey(doc, three, longer).pipes.map(({ factor }) => factor);
    expect(long.sized?.pipes).toBe(2);
    expect(long.sized?.cost).toBeCloseTo(2000 * ((factors[1] as number) + (factors[2] as number)), 6);
    expect(long.sized?.cost).toBeGreaterThan(400_000);
  }, 200_000);

  it('counts no pipe as a new one for the cost of sizing every pipe, where the sizing only writes its size anew', async () => {
    // A fourth pipe of ten inches, to an outfall of its own, carries a steady flow that eight inches would not take.
    // Where the file has it as 0.83 ft, the tool that sizes pipes takes it to 0.8333 ft: that is the pipe in the
    // ground, and it costs nothing.
    const sizedWith = async (ten: string): Promise<Found['sized']> => (await hunt(40, feet, street({
      us: true, area: '0.5', sizes: ['0.6667', '0.8333', '0.8333'], nodes: 'A 103 8\nB 102 8.5\nC 101 9\nD 101 9', pipes: 'P9 D Brook 300 0.013 0 0',
      shapes: `P9 CIRCULAR ${ten} 0 0 0 1`, more: '[OUTFALLS]\nBrook 100 FREE NO\n[INFLOWS]\nD FLOW "" FLOW 1 1 0.8',
    }), [...three, 'P9'])).sized;
    const [exact, rounded] = [await sizedWith('0.8333'), await sizedWith('0.83')];
    expect(exact?.pipes).toBe(3);
    expect(rounded).toEqual(exact);
  }, 200_000);

  it('goes on from the answers of an earlier search, and ends no dearer than they were', async () => {
    const first = await hunt(120);
    expect(first.ended).toBe(false);
    expect(first.answers.length).toBeGreaterThan(0);
    expect(first.last).toBeGreaterThan(0);
    expect(first.last).toBeLessThanOrEqual(first.runs);
    const top = first.answers[0] as Answer;
    // Just the runs that the answers themselves take: the model as it is, and each answer under three rains. So nothing
    // comes of it but the answers that it was given.
    const again = await hunt(1 + 3 * first.answers.length, {}, example, pipes, first.answers);
    expect(again.answers.map(({ cost }) => cost)).toEqual(first.answers.map(({ cost }) => cost));
    expect(again.answers.map(({ doc }) => writeDoc(doc))).toEqual(first.answers.map(({ doc }) => writeDoc(doc)));
    // What it began with is no find of its own: the page does not say that it was still finding cheaper ones.
    expect([again.last, again.ended]).toEqual([0, false]);
    expect(settledWords(again)).toBe(`The ${again.runs} runs of this search found nothing cheaper.`);
    const on = await hunt(60, {}, example, pipes, first.answers);
    expect(on.last === 0 || on.last > 1 + 3 * first.answers.length).toBe(true);
    expect((on.answers[0] as Answer).cost).toBeLessThanOrEqual(top.cost + 1e-6);
    for (const answer of on.answers) {
      expect(await flooded(answer.doc, 1.2)).toEqual([]);
      expect(broken(example, answer, wish, pipes)).toEqual([]);
    }
    // An answer that is none for this ground is passed over: a size that is not on the list, a tank where none can be.
    // One lane with pipes alone runs the same way each time, so the search is the one that it would have been.
    const odd = [{ ...top, changes: [{ id: 'P1', from: 0.375, to: 0.4 }] }, { ...top, changes: [], tanks: [{ node: 'Creek', volume: 100, surface: 1 }] }];
    const [plain, fresh] = [await hunt(60, { tanks: false }), await hunt(60, { tanks: false }, example, pipes, odd)];
    expect(fresh.answers.map(({ doc }) => writeDoc(doc))).toEqual(plain.answers.map(({ doc }) => writeDoc(doc)));
    expect(fresh.runs).toBe(plain.runs);
    // An answer that breaks the rule for the pipes below is made to keep it: the pipe below grows with the one above.
    // Here that brings back the answer that it was cut from.
    const whole = plain.answers[0] as Answer;
    const ends = (id: string): [string, string] => [key(rowOf(modelOf(example), 'CONDUITS', id)?.[1] ?? ''), key(rowOf(modelOf(example), 'CONDUITS', id)?.[2] ?? '')];
    const below = whole.changes.find((one) => whole.changes.some((above) => above.to === one.to && ends(above.id)[1] === ends(one.id)[0]));
    expect(below).toBeDefined();
    const kept = await hunt(4, { tanks: false }, example, pipes, [{ ...whole, changes: whole.changes.filter((one) => one !== below) }]);
    expect(kept.answers.map(({ doc }) => writeDoc(doc))).toEqual([writeDoc(whole.doc)]);
  }, 400_000);

  it('keeps the peak at every outfall within the limit, or says by how much the best design is over it', async () => {
    const peak = async (doc: Doc): Promise<number> => ((await run(withRain(doc, 1.2))).outfallLoading ?? []).reduce((most, { maxFlow }) => Math.max(most, maxFlow), 0);
    const before = await peak(example);
    const free = await hunt(100);
    const top = free.answers[0] as Answer;
    const rise = await peak(top.doc) / before - 1;
    // Water that came out of the manholes stays in the pipes now, and gets to the creek. The answer says so itself.
    expect(rise).toBeGreaterThan(0.05);
    expect(top.most?.outfall).toBe('Creek');
    expect(top.most?.rise).toBeCloseTo(rise, 3);
    // With room and to spare, the limit is in nobody's way.
    const roomy = await hunt(100, { outfall: 1 });
    expect(roomy.answers.length).toBeGreaterThan(0);
    expect(roomy.limited).toBeNull();
    // With no room at all and no tank to hold the water, there is no design: what came out of the manholes has to go
    // down the pipes. The search says how near it came, and ends by itself.
    const tight = await hunt(3000, { outfall: 0, tanks: false });
    expect(tight.answers).toEqual([]);
    expect(tight.ended).toBe(true);
    expect(tight.limited?.outfall).toBe('Creek');
    expect(tight.limited?.rise).toBeGreaterThan(0.02);
    expect(tight.limited?.rise).toBeLessThan(0.5);
    // A little less room than the cheapest design takes: whatever holds keeps to it, by SWMM's own report of the file.
    const between = await hunt(150, { outfall: rise - 0.01 });
    for (const answer of between.answers) {
      expect(await peak(answer.doc)).toBeLessThanOrEqual(before * (1 + rise - 0.01) + 0.01);
      expect(await flooded(answer.doc, 1.2)).toEqual([]);
      expect(broken(example, answer, wish, pipes)).toEqual([]);
    }
    if (between.answers.length === 0) expect(between.limited?.rise).toBeGreaterThan(rise - 0.01);
  }, 900_000);

  it('stops where it is when the engines are gone, and keeps what it found', async () => {
    let left = 100;
    const found = await cheapest(example, pipes, wish, { run: async (model) => { left -= 1; return left < 0 ? null : run(model); }, lanes: 3, more: () => true, pause });
    expect(found.runs).toBe(100);
    expect(found.ended).toBe(false);
    expect(found.answers.length).toBeGreaterThan(0);
    expect(found.failed).toBeNull();
    for (const answer of found.answers) {
      expect(await flooded(answer.doc, 1.2)).toEqual([]);
      expect(broken(example, answer, wish, pipes)).toEqual([]);
    }
  }, 200_000);

  it('says that SWMM did not get through its runs, where the engines gave up after the first', async () => {
    // The model as it is runs, and every design after it ends as a crash does. That is no search that came to its
    // end, and the page says what went wrong and advises nothing.
    for (const tanks of [true, false]) {
      let ran = 0;
      const found = await cheapest(example, pipes, { ...wish, tanks }, { run: async (model) => { ran += 1; return ran === 1 ? run(model) : reportOf(crash('memory access out of bounds').report); }, lanes: 1, more: () => ran < 500, pause });
      expect([tanks, found.answers, found.problem, found.ended]).toEqual([tanks, [], undefined, false]);
      expect(found.runs).toBeGreaterThan(1);
      expect(found.failed).toEqual({ runs: found.runs - 1, problem: 'The SWMM engine stopped: memory access out of bounds' });
      expect(foundWords(modelOf(example), found, 0.2)).toMatch(/ in all\. No design held in \d+ runs of SWMM\. SWMM did not get through \d+ of the runs: The SWMM engine stopped: memory access out of bounds$/);
    }
  }, 120_000);

  it('does not say that it came to its end where the engines gave up late, after it had an answer', async () => {
    // The street with pipes alone. From the thirteenth run on every run ends as a crash does, so the designs after it
    // were never judged: the search has an answer, a dearer one than it comes to with engines that hold, and it has
    // not found that there is nothing more to try.
    const doc = street({ sizes: ['0.2', '0.3', '0.3'] });
    const dies = (after: number): Promise<Found> => {
      let ran = 0;
      return cheapest(doc, three, { ...wish, tanks: false }, { run: async (model) => { ran += 1; return ran > after ? reportOf(crash('memory access out of bounds').report) : run(model); }, lanes: 1, more: () => ran < 500, pause });
    };
    const [whole, lost] = [await dies(500), await dies(12)];
    expect([whole.ended, whole.failed, whole.answers.length]).toEqual([true, null, 1]);
    expect([lost.ended, lost.answers.length]).toEqual([false, 1]);
    expect(lost.failed?.runs).toBeGreaterThan(0);
    expect(lost.runs).toBeLessThan(whole.runs);
    expect((lost.answers[0] as Answer).cost).toBeGreaterThan((whole.answers[0] as Answer).cost);
    expect(settledWords(whole)).toBe('The search came to its end: it found nothing more to try.');
    expect(settledWords(lost)).not.toBe(settledWords(whole));
    expect(foundWords(modelOf(doc), lost, 0.2)).toMatch(/ SWMM did not get through \d+ of the runs: The SWMM engine stopped: memory access out of bounds$/);
  }, 120_000);

  it('keeps the answers of the search before where the next one of the same question has not run them all again', async () => {
    // A cheap tank and a design of pipes alone. A search that goes on runs each of them again under three rains: after
    // six runs it has the first one only, and after one run neither. Taken together with the search before, both stay.
    const doc = street({ sizes: ['0.2', '0.3', '0.3'] });
    const cheap = { prices: { ...wish.prices, tank: 2000, volume: 20 } };
    const first = await hunt(80, cheap, doc, three);
    expect(first.answers.map(({ kind }) => kind)).toEqual(['any', 'pipes']);
    const [six, one] = [await hunt(6, cheap, doc, three, first.answers), await hunt(1, cheap, doc, three, first.answers)];
    expect([six.answers.map(({ kind }) => kind), one.answers, six.judged, one.judged]).toEqual([['any'], [], false, false]);
    // With the seven runs that the two take, both have their verdict again.
    const seven = await hunt(7, cheap, doc, three, first.answers);
    expect([seven.answers.map(({ cost }) => cost), seven.judged, seven.last]).toEqual([first.answers.map(({ cost }) => cost), true, 0]);
    // One whose second run, the first of the tank, ends as a crash does: that tank has no verdict, so the search goes
    // on to find a dearer one of its own, and says nothing of the answers that it began with.
    const lost = await hunt(60, cheap, doc, three, first.answers, (ran) => ran === 2);
    expect([lost.judged, lost.ended, lost.failed?.runs, lost.answers.map(({ kind }) => kind)]).toEqual([false, false, 1, ['any', 'pipes']]);
    expect(lost.answers[0]?.cost).toBeGreaterThan(first.answers[0]?.cost as number);
    expect(lost.last).toBeGreaterThan(0);
    for (const later of [six, one, lost]) {
      const both = joined(first, later);
      // The very answers of the search before: what the page looked up for them stays with them.
      expect(both.answers.length).toBe(2);
      both.answers.forEach((answer, i) => expect(answer).toBe(first.answers[i]));
      expect([both.runs, both.last, both.alone, both.sized]).toEqual([later.runs, 0, [], first.sized]);
      expect(foundWords(modelOf(doc), both, 0.2, first.runs)).toContain(`These held, the cheapest of ${first.runs + later.runs} runs of SWMM. The ${later.runs} ${later.runs === 1 ? 'run' : 'runs'} of this search found nothing cheaper.`);
    }
  }, 200_000);

  it('says nothing of answers that are no designs under the new prices or rules, until it has a verdict of its own', async () => {
    // The cheap tank of the street is no design once tanks are not wanted: there is nothing of it to run again.
    const doc = street({ sizes: ['0.2', '0.3', '0.3'] });
    const cheap = { prices: { ...wish.prices, tank: 2000, volume: 20 } };
    const [tank] = (await hunt(80, cheap, doc, three)).answers as [Answer, Answer];
    expect(tank.tanks.length).toBe(1);
    const dry = { ...cheap, tanks: false };
    // Stopped when only the model as it is has run, and with every run after that one ending as a crash does.
    const [one, crashed] = [await hunt(1, dry, doc, three, [tank]), await hunt(30, dry, doc, three, [tank], (ran) => ran > 1)];
    expect([one.runs, one.answers, one.judged, crashed.answers, crashed.judged]).toEqual([1, [], false, [], false]);
    // Once a design of its own has its verdict, the search has something to say, though it was stopped. The first of
    // them holds, so SWMM runs it under three rains, in the fifth to the seventh run: stopped before the last of
    // them, the search has no verdict on it.
    for (const [most, answers, judged] of [[4, 0, false], [5, 0, false], [6, 0, false], [7, 1, true], [20, 1, true]] as const) {
      const begun = await hunt(most, dry, doc, three, [tank]);
      expect([most, begun.answers.length, begun.ended, begun.judged]).toEqual([most, answers, false, judged]);
    }
    // Nor has it one where SWMM does not get through the first of those runs, or through the one after it.
    for (const first of [5, 6]) {
      const lost = await hunt(30, dry, doc, three, [tank], (ran) => ran >= first);
      expect([first, lost.answers, lost.ended, lost.judged]).toEqual([first, [], false, false]);
    }
    // An answer that is a design here is run again, and one run is its verdict where it floods: the tank under twice
    // the rain. Stopped after that run, the search has judged it, with nothing of its own.
    const twice = await hunt(2, { ...cheap, margin: 1 }, doc, three, [tank]);
    expect([twice.runs, twice.answers, twice.ended, twice.judged]).toEqual([2, [], false, true]);
    // A ground that leaves nothing to try, with one size on the list: the search comes to its end, and that is its
    // verdict. Stopped at any run before that it has none: the model as it is, which it runs under the rain that
    // designs are tried with, is no design.
    const bare = { ...dry, prices: { ...cheap.prices, pipes: [{ size: 200, price: 400 }] } };
    const whole = await hunt(500, bare, doc, three, [tank]);
    expect([whole.answers, whole.ended, whole.judged]).toEqual([[], true, true]);
    expect(whole.runs).toBeGreaterThan(1);
    for (let most = 1; most <= whole.runs; most += 1) {
      const stopped = await hunt(most, bare, doc, three, [tank]);
      expect([most, stopped.ended, stopped.judged]).toEqual([most, false, false]);
    }
  }, 200_000);

  it('says that it was still finding cheaper ones where only the answer of pipes alone got cheaper', async () => {
    // A cheap tank is the cheapest design of this street, and stays so. The design of pipes alone that the next search
    // begins with has every pipe a size larger than the one that was found, so that search finds a cheaper one.
    const doc = street({ sizes: ['0.2', '0.3', '0.3'] });
    const cheap = { prices: { ...wish.prices, tank: 2000, volume: 20 } };
    const first = await hunt(80, cheap, doc, three);
    expect(first.answers.map(({ kind }) => kind)).toEqual(['any', 'pipes']);
    const [any, alone] = first.answers as [Answer, Answer];
    const sizes = new Map(survey(doc, three, { ...wish, ...cheap }).pipes.map((pipe) => [pipe.id, pipe.sizes]));
    const dearer: Answer = { ...alone, changes: three.map((id) => {
      const own = sizes.get(id) as readonly number[];
      return { id, from: own[0] as number, to: own[own.indexOf(alone.changes.find((one) => one.id === id)?.to ?? (own[0] as number)) + 1] as number };
    }) };
    // Just the runs that the two answers take: the model as it is, and each of them under three rains.
    const begun = await hunt(7, cheap, doc, three, [any, dearer]);
    expect([begun.last, begun.answers[0]?.cost]).toEqual([0, any.cost]);
    expect(begun.answers[1]?.cost).toBeGreaterThan(alone.cost);
    const again = await hunt(20, cheap, doc, three, [any, dearer]);
    expect(again.answers[0]?.cost).toBe(any.cost);
    expect(again.answers[1]?.cost).toBeLessThan(begun.answers[1]?.cost as number);
    expect(again.last).toBeGreaterThan(7);
    expect(settledWords(again)).toBe('It was still finding cheaper ones when it stopped: search on, and the answer may get cheaper.');
    // Taken together with the search that it went on from: the tank that was there stays, as the very answer that the
    // page has looked at, and the cheaper pipes are its own.
    const both = joined(begun, again);
    expect(both.answers[0]).toBe(begun.answers[0]);
    expect(both.answers[1]).toBe(again.answers[1]);
    expect(both.last).toBe(again.last);
  }, 200_000);
});

describe('what the page says of it', () => {
  const model = modelOf(example);
  const answer: Answer = { kind: 'any', doc: example, cost: 618_700, changes: [{ id: 'P9', from: 0.525, to: 0.6 }], tanks: [{ node: 'MH1', volume: 150, surface: 78.12 }], outflow: 780, most: { outfall: 'Creek', rise: 0.146 } };
  const found: Found = { answers: [answer], runs: 1816, now: { nodes: 6, volume: 217.3, outflow: 680.5 }, sized: { cost: 1_669_765, pipes: 11, bare: 2, nodes: 0 }, nearest: [], alone: [], aloneVolume: 0, limited: null, aloneLimited: null, last: 400, ended: false, rimless: { pipes: 0, nodes: [] }, tanks: { tried: false, places: 4 }, lessCover: true, judged: true, failed: null };

  it('has round amounts, the parts by name, and what more rain does', () => {
    expect([money(618_700), money(1_669_765), money(999_900), money(12_340)]).toEqual(['$619,000', '$1.67 million', '$1 million', '$12,300']);
    expect(answerWords(model, answer)).toEqual(['Pipes, in mm: P9 525 to 600.', 'Tanks: 150 m³ at MH1, on 78.1 m² of ground.']);
    expect(outflowWords(model, 680.5, 780)).toBe('The peak at the outfalls goes from 681 to 780 L/s, +15%.');
    expect(outflowWords(model, 680.5, 680.6)).toBe('The peak at the outfalls stays at 681 L/s.');
    // Where nothing reached the outfalls before, there is no share to name, and nothing stays as it was.
    expect(outflowWords(model, 0, 12.5)).toBe('The peak at the outfalls goes from 0 to 12.5 L/s.');
    // One outfall is all of them. Where there are several, the one that gets most more is named.
    expect(outflowWords(model, 680.5, 780, answer.most)).toBe('The peak at the outfalls goes from 681 to 780 L/s, +15%.');
    const two = modelOf(parseDoc(EXAMPLE.replace(/^\[OUTFALLS\]$/m, '[OUTFALLS]\nBrook 95 FREE')));
    expect(rowsOf(two, 'OUTFALLS').length).toBe(2);
    expect(outflowWords(two, 680.5, 780, { outfall: 'Brook', rise: 0.3 })).toBe('The peak at the outfalls goes from 681 to 780 L/s, +15%. Brook gets the most more: +30%.');
    expect(outflowWords(two, 680.5, 780, { outfall: 'Brook', rise: Number.POSITIVE_INFINITY })).toContain('Brook gets the most more: it has none now.');
    expect(outflowWords(two, 680.5, 680.6, { outfall: 'Brook', rise: 0.001 })).toBe('The peak at the outfalls stays at 681 L/s.');
    expect(beyondWords(model, { own: 0, beyond: { margin: 0.4, nodes: 6, volume: 260.4 } })).toBe('With 40% more rain, 6 nodes flood, 260 m³ in all.');
    expect(beyondWords(model, { own: 0, beyond: { margin: 0.4, nodes: 0, volume: 0 } })).toBe('With 40% more rain, it still holds.');
    expect(beyondWords(model, { own: 1, beyond: null })).toBe('With the rain of the model itself, 1 node floods: look at it before you use it.');
  });

  it('says what floods now, what was found, and what sizing every pipe would cost', () => {
    expect(foundWords(model, found, 0.2)).toBe('With 20% more rain, 6 nodes flood as the model is, 217 m³ in all. This held, the cheapest of 1,816 runs of SWMM. The last 1,416 runs found nothing cheaper. Sizing each pipe for its own peak instead would cost $1.67 million for 11 larger pipes, 2 of them with less cover than you ask for.');
    expect(foundWords(model, { ...found, now: { nodes: 0, volume: 0, outflow: 1 }, answers: [] }, 0.2)).toBe('With 20% more rain nothing floods, so there is nothing to fix.');
    expect(foundWords(model, { ...found, answers: [], nearest: ['MH1'] }, 0.2)).toContain('No design held in 1,816 runs of SWMM. MH1 still floods in the one that came nearest.');
    expect(foundWords(model, { ...found, sized: null, alone: ['MH1', 'MH2'] }, 0.2)).toContain('1,816 runs of SWMM. The last 1,416 runs found nothing cheaper. No design of larger pipes alone held: MH1 and MH2 still flood in the one that came nearest.');
    // A search that went on from an earlier one counts its runs too, and says whether more of it is worth the while.
    expect(foundWords(model, { ...found, sized: null }, 0.2, 1000)).toContain('the cheapest of 2,816 runs of SWMM. The last 1,416 runs found nothing cheaper.');
    expect(settledWords({ ...found, last: 1700 })).toBe('It was still finding cheaper ones when it stopped: search on, and the answer may get cheaper.');
    expect(settledWords({ ...found, runs: 40, last: 12 })).toBe('It was still finding cheaper ones when it stopped: search on, and the answer may get cheaper.');
    expect(settledWords({ ...found, last: 1700, ended: true })).toBe('The search came to its end: it found nothing more to try.');
    // A search that went on from an earlier one and found nothing cheaper was not still finding cheaper ones.
    expect(settledWords({ ...found, runs: 25, last: 0 })).toBe('The 25 runs of this search found nothing cheaper.');
    expect(settledWords({ ...found, runs: 25, last: 0, ended: true })).toBe('The search came to its end: it found nothing more to try.');
    // More minutes are no advice for a search that came to its own end.
    expect(foundWords(model, { ...found, answers: [], nearest: ['MH1'] }, 0.2)).toContain('in the one that came nearest. More minutes may help, or tanks, or less cover over the pipes.');
    expect(foundWords(model, { ...found, answers: [], nearest: ['MH1'], ended: true }, 0.2)).toContain('in the one that came nearest. The search found nothing more to try: tanks may help, or less cover over the pipes.');
    expect(foundWords(model, { ...found, answers: [], limited: { outfall: 'Creek', rise: 0.1296 } }, 0.2)).toContain('gets there. Allow more at the outfalls, or give it more minutes.');
    expect(foundWords(model, { ...found, answers: [], limited: { outfall: 'Creek', rise: 0.1296 }, ended: true }, 0.2)).toContain('gets there. The search found nothing more to try: allow more at the outfalls.');
    // Tanks are no advice where the search had them or where none could stand, and where it had them and none could
    // stand the page says so. Less cover is none where it would give no pipe a larger size.
    const [none, tried] = [{ ...found, answers: [], nearest: ['MH1'] }, { tried: true, places: 4 }];
    expect(foundWords(model, { ...none, tanks: tried }, 0.2)).toContain('in the one that came nearest. More minutes may help, or less cover over the pipes.');
    expect(foundWords(model, { ...none, tanks: tried, ended: true }, 0.2)).toContain('in the one that came nearest. The search found nothing more to try: less cover over the pipes may help.');
    expect(foundWords(model, { ...none, tanks: { tried: true, places: 0 }, ended: true }, 0.2)).toContain('less cover over the pipes may help. No junction at these pipes is deep enough for a tank, which takes 1.8 m.');
    expect(foundWords(model, { ...none, tanks: { tried: false, places: 0 } }, 0.2)).toMatch(/in the one that came nearest\. More minutes may help, or less cover over the pipes\.$/);
    expect(foundWords(model, { ...none, lessCover: false }, 0.2)).toMatch(/in the one that came nearest\. More minutes may help, or tanks\.$/);
    expect(foundWords(model, { ...none, lessCover: false, ended: true }, 0.2)).toMatch(/in the one that came nearest\. The search found nothing more to try: tanks may help\.$/);
    expect(foundWords(model, { ...none, lessCover: false, tanks: tried }, 0.2)).toMatch(/in the one that came nearest\. More minutes may help\.$/);
    expect(foundWords(model, { ...none, lessCover: false, tanks: { tried: true, places: 0 }, ended: true }, 0.2)).toMatch(/in the one that came nearest\. The search found nothing more to try\. No junction at these pipes is deep enough for a tank, which takes 1\.8 m\.$/);
    // The same goes for what may bring a design of pipes alone, and a margin of nothing cannot be smaller.
    const only = { ...found, sized: null, alone: ['MH1'] };
    expect(foundWords(model, only, 0.2)).toMatch(/MH1 still floods in the one that came nearest\. Less cover over the pipes or a smaller margin may bring one\.$/);
    expect(foundWords(model, { ...only, lessCover: false }, 0.2)).toMatch(/MH1 still floods in the one that came nearest\. A smaller margin may bring one\.$/);
    expect(foundWords(model, only, 0)).toMatch(/MH1 still floods in the one that came nearest\. Less cover over the pipes may bring one\.$/);
    expect(foundWords(model, { ...only, lessCover: false }, 0)).toMatch(/MH1 still floods in the one that came nearest\.$/);
    // Pipes at a node without a depth stay as they are, and the page says why and names the nodes: two pipes can meet
    // at one.
    expect(foundWords(model, { ...found, answers: [], nearest: ['MH1'], ended: true, rimless: { pipes: 2, nodes: ['MH3'] } }, 0.2)).toContain('less cover over the pipes. 2 of the pipes stay as they are because of a node without a depth: SWMM takes the top of the highest pipe there for the rim, so a larger pipe would only raise the rim. Give MH3 a depth.');
    expect(foundWords(model, { ...found, sized: null, rimless: { pipes: 1, nodes: ['MH3', 'MH4'] } }, 0.2)).toContain('found nothing cheaper. 1 of the pipes stays as it is because of nodes without a depth: SWMM takes the top of the highest pipe there for the rim, so a larger pipe would only raise the rim. Give MH3 and MH4 a depth.');
    // Runs that SWMM did not get through are said, and where they were most of them nothing else is advised.
    expect(foundWords(model, { ...found, sized: null, failed: { runs: 3, problem: 'The SWMM engine stopped: memory access out of bounds' } }, 0.2)).toMatch(/found nothing cheaper\. SWMM did not get through 3 of the runs: The SWMM engine stopped: memory access out of bounds$/);
    expect(foundWords(model, { ...found, answers: [], runs: 9, nearest: ['MH1'], failed: { runs: 8, problem: 'The SWMM engine stopped: memory access out of bounds' } }, 0.2)).toBe('With 20% more rain, 6 nodes flood as the model is, 217 m³ in all. No design held in 9 runs of SWMM. SWMM did not get through 8 of the runs: The SWMM engine stopped: memory access out of bounds');
    // The limit for the outfalls, where it is what stood in the way.
    expect(foundWords(model, { ...found, answers: [], limited: { outfall: 'Creek', rise: 0.1296 } }, 0.2)).toContain('No design held in 1,816 runs of SWMM. Some kept every node from flooding, but in the best of them the peak at Creek rises by 13%, more than you allow');
    expect(foundWords(model, { ...found, sized: null, limited: { outfall: 'Creek', rise: Number.POSITIVE_INFINITY } }, 0.2)).toContain('Larger pipes alone stop the flooding only with more at the outfalls than you allow: in the best of them water comes to Creek, which has none now.');
    expect(foundWords(model, { ...found, now: null, answers: [] }, 0.2)).toContain('Give it more minutes.');
  });

  it('takes two searches of one question together: the cheapest of both, and what is said of pipes alone', () => {
    const pipesOnly: Answer = { ...answer, kind: 'pipes', cost: 900_000, tanks: [] };
    // The earlier one had a tank and no design of pipes alone. A later one that was stopped at once changes nothing.
    expect(joined({ ...found, alone: ['MH1'] }, { ...found, answers: [], runs: 3, last: 0 })).toMatchObject({ answers: [answer], alone: ['MH1'], runs: 3, last: 0 });
    // One that found pipes alone has them shown, and nothing is missing any more.
    expect(joined({ ...found, alone: ['MH1'], aloneVolume: 30 }, { ...found, answers: [answer, pipesOnly], last: 40 })).toMatchObject({ answers: [answer, pipesOnly], alone: [], aloneVolume: 0, limited: null, last: 40 });
    // A design of pipes alone that was the cheapest becomes the answer of pipes alone under a cheaper one with a tank.
    const [cheaper, alone] = [{ ...answer, cost: 100_000 }, { ...pipesOnly, kind: 'any' as const }];
    expect(joined({ ...found, answers: [alone] }, { ...found, answers: [cheaper], alone: ['MH2'], last: 12 })).toMatchObject({ answers: [cheaper, pipesOnly], alone: [], last: 12 });
    // Of pipes alone, the nodes of the search that came nearer count: the one that left less water out, whichever of
    // the two it is, and of two that left as much the later one. A search on that was stopped early may have run no
    // more than the model as it is, where every node still floods.
    const [far, close] = [{ alone: ['MH1', 'MH3'], aloneVolume: 60 }, { alone: ['MH2'], aloneVolume: 12.5 }];
    expect(joined({ ...found, ...far }, { ...found, answers: [cheaper], ...close, last: 12 })).toMatchObject({ answers: [cheaper], ...close });
    expect(joined({ ...found, ...close }, { ...found, answers: [cheaper], ...far, last: 12 })).toMatchObject({ answers: [cheaper], ...close });
    expect(joined({ ...found, alone: ['MH1'], aloneVolume: 12.5 }, { ...found, ...close })).toMatchObject(close);
    // One that names none says nothing of them. The page takes each search together with all those before it, so
    // what two of them came to goes on as it is, the volume with its nodes.
    expect(joined({ ...found, ...close }, { ...found, last: 0 })).toMatchObject({ answers: [answer], ...close, limited: null });
    expect(joined(joined({ ...found, ...close }, { ...found, last: 0 }), { ...found, ...far })).toMatchObject(close);
    expect(joined(joined({ ...found, ...far }, { ...found, last: 0 }), { ...found, ...close })).toMatchObject(close);
    // The limit at the outfalls that stood in the way of them stays said: the nearest that either search came to it.
    // A search that has an answer says it of pipes alone twice, as `limited` and as `aloneLimited`.
    const over = (rise: number): Pick<Found, 'limited' | 'aloneLimited'> => ({ limited: { outfall: 'Creek', rise }, aloneLimited: { outfall: 'Creek', rise } });
    const [near, nearer] = [over(0.2), over(0.15)];
    expect(joined({ ...found, ...near, alone: ['MH1'] }, { ...found, last: 0 })).toMatchObject({ ...near, alone: ['MH1'] });
    const mixed = joined({ ...found, ...near }, { ...found, alone: ['MH2'], last: 0 });
    expect(mixed).toMatchObject({ ...near, alone: ['MH2'] });
    expect(foundWords(model, mixed, 0.2, 100)).toContain('Larger pipes alone stop the flooding only with more at the outfalls than you allow: in the best of them the peak at Creek rises by 20%.');
    expect(foundWords(model, mixed, 0.2, 100)).not.toContain('still floods');
    expect([joined({ ...found, ...near }, { ...found, ...nearer }), joined({ ...found, ...nearer }, { ...found, ...near })]).toMatchObject([nearer, nearer]);
    expect(joined(joined({ ...found, ...nearer }, { ...found, last: 0 }), { ...found, ...near })).toMatchObject(nearer);
    // It is said no more once a design of pipes alone was found.
    expect(joined({ ...found, ...near, alone: ['MH1'], aloneVolume: 30 }, { ...found, answers: [answer, pipesOnly] })).toMatchObject({ answers: [answer, pipesOnly], limited: null, aloneLimited: null, alone: [], aloneVolume: 0 });
    // A search that has no answer says in `limited` what stood in the way of every design, with tanks too, and that
    // is not said of pipes alone. SWMM did not get through its run of the earlier answer, and it went on: what it
    // learned of pipes alone counts like the other's, the nodes of the one that came nearer and the lesser rise.
    const lost = { ...found, answers: [], nearest: ['MH3'], limited: { outfall: 'Creek', rise: 0.1 } };
    expect(joined({ ...found, ...near }, lost)).toMatchObject({ ...near, alone: [], nearest: [] });
    expect(joined({ ...found, alone: ['MH1'] }, lost)).toMatchObject({ alone: ['MH1'], limited: null, aloneLimited: null });
    expect([joined({ ...found, ...near }, { ...lost, aloneLimited: nearer.aloneLimited }), joined({ ...found, ...nearer }, { ...lost, aloneLimited: near.aloneLimited })]).toMatchObject([nearer, nearer]);
    expect(joined({ ...found, alone: ['MH1'] }, { ...lost, aloneLimited: near.aloneLimited })).toMatchObject({ ...near, alone: ['MH1'] });
    expect([joined({ ...found, ...far }, { ...lost, ...close }), joined({ ...found, ...close }, { ...lost, ...far })]).toMatchObject([{ answers: [answer], ...close, nearest: [] }, { answers: [answer], ...close, nearest: [] }]);
    // Beside an answer that is itself a design of pipes alone, none of that is said.
    expect(joined({ ...found, answers: [alone] }, { ...lost, ...close, aloneLimited: near.aloneLimited })).toMatchObject({ answers: [alone], alone: [], aloneVolume: 0, limited: null, aloneLimited: null });
    // Neither has an answer: what the later one came to.
    const nothing = { ...found, answers: [], nearest: ['MH1'] };
    expect(joined({ ...found, answers: [] }, nothing)).toBe(nothing);
  });

  it('says that the engine gave up, where it did', () => {
    // What a crash leaves is no report of SWMM's, and its last line says why.
    const text = crash('memory access out of bounds', '  EPA STORM WATER MANAGEMENT MODEL\n\n  ERROR 317: cannot open rainfall data file').report;
    expect(crashLine(text)).toBe('The SWMM engine stopped: memory access out of bounds');
    expect(crashLine('  EPA STORM WATER MANAGEMENT MODEL\n\n  Analysis ended on:  Sat Dec 26 2026\n')).toBeNull();
    expect(crashLine('')).toBeNull();
    const verdict = judge(reportOf(crash('memory access out of bounds').report));
    expect(verdict.problem).toBe('The SWMM engine stopped: memory access out of bounds');
    expect(foundWords(model, { ...found, answers: [], problem: verdict.problem as string }, 0.2)).toBe('SWMM could not run the model: The SWMM engine stopped: memory access out of bounds');
    // A report that SWMM wrote to its end is read as it is.
    expect(judge(reportOf('  ERROR 211: invalid number\n')).problem).toBe('ERROR 211: invalid number');
  });
});
