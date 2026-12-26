// The search for the cheapest fix. The engine is the judge: whatever the search says of a design, SWMM must say of the file
// that it leaves. The rules for pipes are gone over here once more from the file, without the code of the search.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { key, numberOf, rowsOf } from '../../compare/model';
import { EXAMPLE } from '../app/example';
import { answerWords, beyondWords, foundWords, money, outflowWords, settledWords } from '../app/cheapest';
import { runCore } from '../engine/core';
import { readReport } from '../results/report';
import type { Report } from '../results/report';
import { cheapest, check, costOf, hasRain, noTanks, rainFromFile, readPrices, roughPrices, survey, untouched, withRain, writePrices } from './cheapest';
import type { Answer, Found, Wish } from './cheapest';
import { modelOf, parseDoc, writeDoc } from './doc';
import type { Doc } from './doc';
import { rowOf, setCell } from './objects';
import { endLevel, rimOf } from './pipes';
import { METRIC_SIZES, diameterOf } from './sizing';

const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
const run = async (doc: Doc): Promise<Report> => readReport((await runCore(writeDoc(doc), new Map(), () => {}, { wasmBinary })).report);
const example = parseDoc(EXAMPLE);
const pipes = rowsOf(modelOf(example), 'CONDUITS').map((row) => row[0] as string);
const wish: Wish = { prices: { pipes: roughPrices(true, METRIC_SIZES), deeper: 0.1, tank: 100_000, volume: 1000 }, margin: 0.2, tanks: true, downstream: true, cover: 0.3, outfall: null };
/** So many runs of SWMM, one after the other as one engine does them. */
const hunt = (most: number, own: Partial<Wish> = {}, doc = example, ids = pipes, from: readonly Answer[] = []): Promise<Found> => {
  let left = most;
  let queue: Promise<unknown> = Promise.resolve();
  const next = (model: Doc): Promise<Report> => {
    left -= 1;
    const made = queue.then(() => run(model));
    queue = made;
    return made;
  };
  return cheapest(doc, ids, { ...wish, ...own }, { run: next, lanes: 1, more: () => left > 0, from });
};
const flooded = async (doc: Doc, factor: number): Promise<string[]> => ((await run(withRain(doc, factor))).nodeFlooding ?? []).map(({ id }) => id);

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
  }, 120_000);

  it('comes to the same answers when one lane runs the same way again', async () => {
    const [one, other] = await Promise.all([hunt(60, { tanks: false }), hunt(60, { tanks: false })]);
    expect(one.answers.map(({ doc }) => writeDoc(doc))).toEqual(other.answers.map(({ doc }) => writeDoc(doc)));
  }, 120_000);

  it('changes nothing beyond the parts that it was given', async () => {
    const some = pipes.filter((id) => !['P1', 'P9'].includes(id));
    const found = await hunt(120, { tanks: false }, example, some);
    for (const answer of found.answers) expect(broken(example, answer, wish, some)).toEqual([]);
    const near = new Set(rowsOf(modelOf(example), 'CONDUITS').filter((row) => row[0] === 'P1').flatMap((row) => [row[1], row[2]]));
    expect([...survey(example, ['P1'], wish).spots.values()].every(({ id }) => near.has(id))).toBe(true);
  }, 120_000);

  it('has nothing to fix where nothing floods, and says why SWMM does not run', async () => {
    const dry = await hunt(50, {}, withRain(example, 0.3));
    expect([dry.now?.nodes, dry.answers, dry.runs]).toEqual([0, [], 1]);
    const refused = await hunt(50, {}, setCell(example, 'CONDUITS', 'P1', 4, '0'));
    expect(refused.problem).toMatch(/^ERROR \d+/);
    expect(refused.answers).toEqual([]);
  }, 30_000);

  it('gives up where no design can hold, and names what still floods', async () => {
    // One pipe that may change, with no size on the list that is larger.
    const found = await hunt(300, { tanks: false, prices: { ...wish.prices, pipes: [{ size: 150, price: 1 }] } });
    expect(found.answers).toEqual([]);
    expect(found.runs).toBeLessThan(20);
    expect(found.nearest.length).toBeGreaterThan(0);
  }, 60_000);

  it('names what still floods with larger pipes alone, where only a design with tanks held', async () => {
    const found = await hunt(300, { prices: { ...wish.prices, pipes: [{ size: 150, price: 1 }] } });
    expect(found.answers.map(({ kind }) => kind)).toEqual(['any']);
    expect([found.answers[0]?.changes, found.nearest]).toEqual([[], []]);
    expect(found.alone.length).toBeGreaterThan(0);
  }, 60_000);

  it('ends by itself where there is nothing left to try', async () => {
    const found = await hunt(100_000, { tanks: false, margin: 0, prices: { ...wish.prices, pipes: [{ size: 900, price: 1 }] } }, example, ['P4', 'P7', 'P8']);
    expect(found.runs).toBeLessThan(500);
    expect(found.ended).toBe(true);
  }, 60_000);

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
    const on = await hunt(150, {}, example, pipes, first.answers);
    expect((on.answers[0] as Answer).cost).toBeLessThanOrEqual(top.cost + 1e-6);
    for (const answer of on.answers) expect(await flooded(answer.doc, 1.2)).toEqual([]);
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
  }, 120_000);

  it('keeps the peak at every outfall within the limit, or says by how much the best design is over it', async () => {
    const peak = async (doc: Doc): Promise<number> => ((await run(withRain(doc, 1.2))).outfallLoading ?? []).reduce((most, { maxFlow }) => Math.max(most, maxFlow), 0);
    const before = await peak(example);
    const free = await hunt(200);
    const top = free.answers[0] as Answer;
    const rise = await peak(top.doc) / before - 1;
    // Water that came out of the manholes stays in the pipes now, and gets to the creek. The answer says so itself.
    expect(rise).toBeGreaterThan(0.05);
    expect(top.most?.outfall).toBe('Creek');
    expect(top.most?.rise).toBeCloseTo(rise, 3);
    // With room and to spare, the limit is in nobody's way.
    const roomy = await hunt(200, { outfall: 1 });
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
    const between = await hunt(300, { outfall: rise - 0.01 });
    for (const answer of between.answers) {
      expect(await peak(answer.doc)).toBeLessThanOrEqual(before * (1 + rise - 0.01) + 0.01);
      expect(await flooded(answer.doc, 1.2)).toEqual([]);
      expect(broken(example, answer, wish, pipes)).toEqual([]);
    }
    if (between.answers.length === 0) expect(between.limited?.rise).toBeGreaterThan(rise - 0.01);
  }, 240_000);

  it('stops where it is when the engines are gone, and keeps what it found', async () => {
    let left = 100;
    const found = await cheapest(example, pipes, wish, { run: async (model) => { left -= 1; return left < 0 ? null : run(model); }, lanes: 3, more: () => true });
    expect(found.runs).toBe(100);
    expect(found.ended).toBe(false);
    expect(found.answers.length).toBeGreaterThan(0);
    for (const answer of found.answers) expect(await flooded(answer.doc, 1.2)).toEqual([]);
  }, 60_000);
});

describe('what the page says of it', () => {
  const model = modelOf(example);
  const answer: Answer = { kind: 'any', doc: example, cost: 618_700, changes: [{ id: 'P9', from: 0.525, to: 0.6 }], tanks: [{ node: 'MH1', volume: 150, surface: 78.12 }], outflow: 780, most: { outfall: 'Creek', rise: 0.146 } };
  const found: Found = { answers: [answer], runs: 1816, now: { nodes: 6, volume: 217.3, outflow: 680.5 }, sized: { cost: 1_669_765, pipes: 11, bare: 2, nodes: 0 }, nearest: [], alone: [], limited: null, last: 400, ended: false };

  it('has round amounts, the parts by name, and what more rain does', () => {
    expect([money(618_700), money(1_669_765), money(999_900), money(12_340)]).toEqual(['$619,000', '$1.67 million', '$1 million', '$12,300']);
    expect(answerWords(model, answer)).toEqual(['Pipes, in mm: P9 525 to 600.', 'Tanks: 150 m³ at MH1, on 78.1 m² of ground.']);
    expect(outflowWords(model, 680.5, 780)).toBe('The peak at the outfalls goes from 681 to 780 L/s, +15%.');
    expect(outflowWords(model, 680.5, 680.6)).toBe('The peak at the outfalls stays at 681 L/s.');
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
    // The limit for the outfalls, where it is what stood in the way.
    expect(foundWords(model, { ...found, answers: [], limited: { outfall: 'Creek', rise: 0.1296 } }, 0.2)).toContain('No design held in 1,816 runs of SWMM. Some kept every node from flooding, but in the best of them the peak at Creek rises by 13%, more than you allow');
    expect(foundWords(model, { ...found, sized: null, limited: { outfall: 'Creek', rise: Number.POSITIVE_INFINITY } }, 0.2)).toContain('Larger pipes alone stop the flooding only with more at the outfalls than you allow: in the best of them water comes to Creek, which has none now.');
    expect(foundWords(model, { ...found, now: null, answers: [] }, 0.2)).toContain('Give it more minutes.');
  });
});
