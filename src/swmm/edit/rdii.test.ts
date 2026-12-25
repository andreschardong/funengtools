// Unit hydrographs and the rain that leaks into a sewer at a node. The engine is the judge: what the page says SWMM stops
// at, it stops at, what the page reads from loose lines is what SWMM makes of them, and what the page writes, it runs.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rowsOf } from '../../compare/model';
import { EXAMPLE } from '../app/example';
import { runCore } from '../engine/core';
import { readReport } from '../results/report';
import { auditOf } from './audit';
import { modelOf, parseDoc, writeDoc } from './doc';
import type { Doc } from './doc';
import { fieldsOf } from './fields';
import { wetStepOf } from './gauges';
import { remove, removeMany, rename, setOption } from './objects';
import { addHydrograph, broughtIn, dropUnread, endOf, hydrographNamed, hydrographsOf, leakOf, leaksCount, likeAllMonths, losesFirst, removeHydrograph, renameHydrograph, setHydrographGauge, setLeak, setShape, shapeValue, strayLeaks, takersOf } from './rdii';
import type { Brought } from './rdii';
import type { Outcome } from './tables';

const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
const report = async (doc: Doc, files: ReadonlyMap<string, Uint8Array> = new Map()): Promise<string> => (await runCore(writeDoc(doc), files, () => {}, { wasmBinary })).report;
const errorsOf = (text: string): string => (text.match(/ERROR \d+[^\n]*/g) ?? []).join(' | ');
const done = (outcome: Outcome): Doc => {
  if ('problem' in outcome) throw new Error(outcome.problem);
  return outcome;
};
const problemOf = (outcome: Outcome): string => ('problem' in outcome ? outcome.problem : '');
const rows = (doc: Doc, section: 'HYDROGRAPHS' | 'RDII'): string[] => rowsOf(modelOf(doc), section).map((row) => row.join(' '));
/** The lines that a change took out and the ones it put in, in the columns that they stand in. */
const difference = (before: Doc, after: Doc): { out: string[]; in: string[] } => {
  const [old, now] = [writeDoc(before).split('\n'), writeDoc(after).split('\n')];
  return { out: old.filter((line) => !now.includes(line)), in: now.filter((line) => !old.includes(line)).map((line) => line.replace(/ +/g, ' ')) };
};
/** Of the rain on the areas that leak, the part that came into the sewer, as the report has it. Not a number where the report has no such line. */
const ratio = (text: string): number => Number(/RDII Ratio \.+\s+(-?[\d.]+)/.exec(text)?.[1] ?? Number.NaN);
/** The water that the leaks brought in the whole run, in hectare-metres, from the same lines. */
const produced = (text: string): number => Number(/RDII Produced \.+\s+(-?[\d.]+)/.exec(text)?.[1] ?? Number.NaN);

/** What the page says that the responses of a unit hydrograph bring in, in the run that the model asks for. */
const broughtBy = (doc: Doc, month: number | null = null, name = 'Leaky'): Brought => broughtIn(hydrographNamed(modelOf(doc), name)!, month, wetStepOf(doc));

// The storm of the example is over after an hour and a quarter, and the run goes on for six: a response that ends an
// hour after its rain has brought all of its share by then.
const QUICK = 'Leaky Gauge\nLeaky ALL SHORT 0.05 0.5 1';
const AT = 'MH1 Leaky 100';
/** The example with unit hydrographs and the nodes that take water by them. */
function withLeaks(hydrographs = QUICK, takers = AT, text = EXAMPLE): Doc {
  const whole = text.replace('\n[SUBAREAS]\n', `\n[HYDROGRAPHS]\n${hydrographs}\n\n${takers === '' ? '' : `[RDII]\n${takers}\n\n`}[SUBAREAS]\n`);
  if (whole === text) throw new Error('The example has no [SUBAREAS] as the test knows it.');
  return parseDoc(whole);
}

describe('reading the unit hydrographs of a file', () => {
  it('reads a unit hydrograph and the node that takes water by it, and SWMM brings that share of the rain into the sewer', async () => {
    const doc = withLeaks();
    const model = modelOf(doc);
    expect(hydrographsOf(model)).toMatchObject([{ name: 'Leaky', gauge: 'Gauge', problem: null, fault: null, idle: null }]);
    const leaky = hydrographNamed(model, 'LEAKY');
    expect(leaky && (['r', 't', 'k', 'dmax', 'drec', 'd0'] as const).map((field) => shapeValue(leaky, null, 0, field))).toEqual(['0.05', '0.5', '1', '0', '0', '0']);
    expect(leaky && shapeValue(leaky, null, 1, 'r')).toBe('');
    // A month without numbers of its own has the ones of all months.
    expect(leaky && shapeValue(leaky, 6, 0, 'r')).toBe('0.05');
    expect(broughtBy(doc)).toMatchObject({ share: expect.closeTo(0.05, 10), said: null, uneven: false });
    expect(leaky && endOf(leaky, null, 0)).toBe(1);
    expect(leaky && endOf(leaky, null, 2)).toBeNull();
    expect(leakOf(model, 'mh1')).toMatchObject({ hydrograph: 'Leaky', area: '100', problem: null });
    expect(leakOf(model, 'MH2')).toBeUndefined();
    expect(takersOf(model, 'leaky')).toEqual(['MH1']);
    expect(leaksCount(model)).toBe(true);
    const text = await report(doc);
    expect(errorsOf(text)).toBe('');
    expect(ratio(text)).toBeCloseTo(0.05, 2);
    expect(produced(text)).toBeGreaterThan(0);
    // Without a node that takes it, SWMM works no rain into inflow, and its report has no such lines.
    expect(ratio(await report(withLeaks(QUICK, '')))).toBeNaN();
  });

  it('reads the months as SWMM does: a month with numbers of its own has them, and the others have the ones of all months', async () => {
    // The storm is on the first of July.
    const july = withLeaks(`${QUICK}\nLeaky JUL SHORT 0.10 0.5 1`);
    const leaky = hydrographNamed(modelOf(july), 'Leaky');
    expect(leaky && [shapeValue(leaky, 6, 0, 'r'), shapeValue(leaky, 5, 0, 'r'), shapeValue(leaky, null, 0, 'r')]).toEqual(['0.10', '0.05', '0.05']);
    expect(leaky && [...leaky.own.keys()]).toEqual([6]);
    expect(ratio(await report(july))).toBeCloseTo(0.1, 2);
    const january = withLeaks(`${QUICK}\nLeaky January SHORT 0.10 0.5 1`);
    expect([...(hydrographNamed(modelOf(january), 'Leaky')?.own.keys() ?? [])]).toEqual([0]);
    expect(ratio(await report(january))).toBeCloseTo(0.05, 2);
    // A line for all months after the line of a month is a line for that month too.
    const late = withLeaks('Leaky Gauge\nLeaky JUL SHORT 0.10 0.5 1\nLeaky ALL SHORT 0.05 0.5 1');
    expect(hydrographNamed(modelOf(late), 'Leaky')?.own.size).toBe(0);
    expect(ratio(await report(late))).toBeCloseTo(0.05, 2);
    // And one for another response leaves the month what it had.
    const other = withLeaks('Leaky Gauge\nLeaky JUL SHORT 0.10 0.5 1\nLeaky ALL MEDIUM 0.02 0.5 1');
    const mixed = hydrographNamed(modelOf(other), 'Leaky');
    expect(mixed && [shapeValue(mixed, 6, 0, 'r'), shapeValue(mixed, 6, 1, 'r'), shapeValue(mixed, 0, 0, 'r'), shapeValue(mixed, 0, 1, 'r')]).toEqual(['0.10', '0.02', '', '0.02']);
    expect(broughtBy(other, 6).share).toBeCloseTo(0.12, 10);
    expect(ratio(await report(other))).toBeCloseTo(0.12, 2);
  });

  it('reads what SWMM reads where a file is loose: a later line in place of an earlier one, the old way on one line, no gauge at all', async () => {
    const twice = withLeaks('Leaky Gauge\nLeaky ALL SHORT 0.20 0.5 1\nLeaky all Short-term 0.05 0.5 1', 'MH1 Leaky 3\nMH1 Leaky 100');
    expect(shapeValue(hydrographNamed(modelOf(twice), 'Leaky')!, null, 0, 'r')).toBe('0.05');
    expect(leakOf(modelOf(twice), 'MH1')?.area).toBe('100');
    const tidy = await report(withLeaks());
    expect(produced(await report(twice))).toBe(produced(tidy));
    // Before SWMM 5.0.014 the three responses were on one line, and the loss at the start was one for all three.
    const old = withLeaks('Leaky Gauge\nLeaky ALL 0.05 0.5 1 0.02 0.25 1 0 0 0 5 1 0');
    const three = hydrographNamed(modelOf(old), 'Leaky')!;
    expect(three.problem).toBeNull();
    expect([0, 1, 2].map((k) => (['r', 't', 'k', 'dmax', 'drec', 'd0'] as const).map((field) => shapeValue(three, null, k as 0 | 1 | 2, field)).join(' '))).toEqual(['0.05 0.5 1 5 1 0', '0.02 0.25 1 5 1 0', '0 0 0 5 1 0']);
    const lines = withLeaks('Leaky Gauge\nLeaky ALL SHORT 0.05 0.5 1 5 1 0\nLeaky ALL MEDIUM 0.02 0.25 1 5 1 0');
    const oldText = await report(old);
    expect(errorsOf(oldText)).toBe('');
    expect(produced(oldText)).toBe(produced(await report(lines)));
    // The first five millimetres of the rain are lost to it, so less comes than without.
    expect(produced(oldText)).toBeLessThan(produced(await report(withLeaks('Leaky Gauge\nLeaky ALL SHORT 0.05 0.5 1\nLeaky ALL MEDIUM 0.02 0.25 1'))));
    // With no line for a gauge SWMM takes the first one of the model.
    const bare = withLeaks('Leaky ALL SHORT 0.05 0.5 1');
    expect(hydrographNamed(modelOf(bare), 'Leaky')).toMatchObject({ gauge: '', problem: null });
    expect(produced(await report(bare))).toBe(produced(tidy));
  });

  it('says what SWMM stops at, and SWMM stops at it', async () => {
    const stops = async (hydrographs: string, takers: string, error: string, words: RegExp): Promise<void> => {
      const doc = withLeaks(hydrographs, takers);
      const model = modelOf(doc);
      const said = [...hydrographsOf(model).map((one) => one.problem), ...['MH1', 'MH2'].map((node) => leakOf(model, node)?.problem ?? null)].filter((one) => one !== null);
      expect(said.join(' ')).toMatch(words);
      expect(errorsOf(await report(doc))).toContain(error);
    };
    await stops('Leaky Pluvio\nLeaky ALL SHORT 0.05 0.5 1', AT, 'ERROR 209', /answers to the rain gauge Pluvio, which the model has not/);
    await stops('Leaky Gauge\nLeaky ALL SHORT 0.05', AT, 'ERROR 203', /has 4 words, and SWMM needs 6/);
    await stops('Leaky Gauge\nLeaky SUMMER SHORT 0.05 0.5 1', AT, 'ERROR 205', /has SUMMER where a month or ALL goes/);
    await stops('Leaky Gauge\nLeaky ALL SHORT 0.05 half 1', AT, 'ERROR 211', /has half where a number goes/);
    await stops('Leaky Gauge\nLeaky ALL QUICK 0.05 0.5 1', AT, 'ERROR 203', /With no SHORT, MEDIUM or LONG as its third word, SWMM needs 11/);
    await stops('Leaky Gauge\nLeaky ALL SHORT 0.6 0.5 1\nLeaky ALL LONG 0.5 2 1', AT, 'ERROR 153', /bring 1\.1 of the rain between them, and SWMM stops above 1\.01/);
    await stops('Leaky Gauge\nLeaky ALL SHORT 0.6 0.5 1\nLeaky AUG LONG 0.5 2 1', AT, 'ERROR 153', /bring 1\.1 of the rain between them in August/);
    await stops('Leaky Gauge\nLeaky ALL SHORT -0.05 0.5 1', AT, 'ERROR 153', /short response brings a share of the rain below 0/);
    await stops('Leaky Gauge\nLeaky ALL SHORT 0.05 -0.5 1', AT, 'ERROR 151', /time to the peak of its short response is below 0/);
    await stops(QUICK, 'MH1 Leaky', 'ERROR 203', /has 2 words, and SWMM needs 3/);
    await stops(QUICK, 'MH1 Drippy 100', 'ERROR 209', /by the unit hydrograph Drippy, which the model has not/);
    await stops(QUICK, 'MH1 Leaky -3', 'ERROR 211', /area whose rain leaks in is below 0/);
    await stops(QUICK, 'MH1 Leaky lots', 'ERROR 211', /has lots where the area goes/);
    // A line for a node that is not there.
    const stray = withLeaks(QUICK, 'MH99 Leaky 100');
    expect(strayLeaks(modelOf(stray))).toEqual(['MH99']);
    expect(errorsOf(await report(stray))).toContain('ERROR 209');
    expect(strayLeaks(modelOf(withLeaks()))).toEqual([]);
  });

  it('knows that SWMM checks the numbers only when it works rain into inflow', async () => {
    const much = 'Leaky Gauge\nLeaky ALL SHORT 0.6 0.5 1\nLeaky ALL LONG 0.5 2 1';
    // No node takes water by any: SWMM does not look, and runs.
    const unused = withLeaks(much, '');
    expect(hydrographNamed(modelOf(unused), 'Leaky')).toMatchObject({ problem: null, fault: expect.stringMatching(/1\.1 of the rain/) });
    expect(errorsOf(await report(unused))).toBe('');
    // A node that takes water by another one has SWMM look at all of them.
    const beside = withLeaks(`${much}\nSound Gauge\nSound ALL SHORT 0.05 0.5 1`, 'MH1 Sound 100');
    expect(hydrographNamed(modelOf(beside), 'Leaky')?.problem).toMatch(/1\.1 of the rain/);
    expect(errorsOf(await report(beside))).toContain('ERROR 153');
    // Told to leave such inflow out, it does not look either.
    const ignored = done(setOption(beside, 'IGNORE_RDII', 'YES'));
    expect(leaksCount(modelOf(ignored))).toBe(false);
    expect(hydrographNamed(modelOf(ignored), 'Leaky')?.problem).toBeNull();
    const text = await report(ignored);
    expect(errorsOf(text)).toBe('');
    expect(ratio(text)).toBeNaN();
    // A response with a share and no time to its peak is left out without a word, and the others are counted without it.
    const flat = withLeaks('Leaky Gauge\nLeaky ALL SHORT 0.05 0.5 1\nLeaky ALL LONG 0.99 0 3');
    const leaky = hydrographNamed(modelOf(flat), 'Leaky')!;
    expect(leaky).toMatchObject({ problem: null, fault: null, idle: expect.stringMatching(/leaves out the long one/) });
    expect(broughtBy(flat)).toMatchObject({ share: expect.closeTo(0.05, 10), said: null });
    const flatText = await report(flat);
    expect(errorsOf(flatText)).toBe('');
    expect(ratio(flatText)).toBeCloseTo(0.05, 2);
  });
});

describe('changing unit hydrographs', () => {
  it('adds one on the rain gauge that the model uses, with three responses that SWMM runs once a node takes water by it', async () => {
    const start = parseDoc(EXAMPLE);
    const added = addHydrograph(start);
    if ('problem' in added) throw new Error(added.problem);
    expect(added.name).toBe('UH1');
    expect(rows(added.doc, 'HYDROGRAPHS')).toEqual(['UH1 Gauge', 'UH1 All Short 0.01 1 2', 'UH1 All Medium 0.01 4 2', 'UH1 All Long 0.01 12 3']);
    expect(hydrographNamed(modelOf(added.doc), 'UH1')).toMatchObject({ gauge: 'Gauge', problem: null, fault: null, idle: null });
    const second = addHydrograph(added.doc);
    expect('name' in second && second.name).toBe('UH2');
    // A node takes water by it: the area is the next thing to type, and 0 brings nothing.
    const taken = done(setLeak(added.doc, 'mh1', 'hydrograph', 'uh1'));
    expect(rows(taken, 'RDII')).toEqual(['MH1 UH1 0']);
    expect(produced(await report(taken))).toBe(0);
    const wide = done(setLeak(taken, 'MH1', 'area', '100'));
    expect(rows(wide, 'RDII')).toEqual(['MH1 UH1 100']);
    const text = await report(wide);
    expect(errorsOf(text)).toBe('');
    expect(produced(text)).toBeGreaterThan(0);
    // The run ends long before the long response does, so less than the three hundredths have come by then.
    expect(ratio(text)).toBeGreaterThan(0.005);
    expect(ratio(text)).toBeLessThan(0.03);
    // A model without a rain gauge has nothing for it to answer to.
    const dry = parseDoc(EXAMPLE.replace(/\[RAINGAGES\][^[]*/, '[RAINGAGES]\n\n'));
    expect(addHydrograph(dry)).toMatchObject({ problem: expect.stringMatching(/the model has none yet/) });
  });

  it('sets the numbers of a response for all months and for one month, and takes a response out', async () => {
    const start = withLeaks();
    // A number of all months.
    const more = done(setShape(start, 'leaky', null, 0, 'r', '0,08'));
    expect(rows(more, 'HYDROGRAPHS')).toEqual(['Leaky Gauge', 'Leaky ALL SHORT 0.08 0.5 1']);
    expect(ratio(await report(more))).toBeCloseTo(0.08, 2);
    // What is there already changes nothing, and the file stays as it was written.
    expect(setShape(start, 'Leaky', null, 0, 'r', '0.05')).toBe(start);
    expect(setShape(start, 'Leaky', 6, 0, 'r', '0.05')).toBe(start);
    // A response that was not there comes with the first number typed, and counts once it has a time to its peak.
    const medium = done(setShape(more, 'Leaky', null, 1, 'r', '0.02'));
    expect(rows(medium, 'HYDROGRAPHS')).toEqual(['Leaky Gauge', 'Leaky ALL SHORT 0.08 0.5 1', 'Leaky All Medium 0.02 0 0']);
    expect(hydrographNamed(modelOf(medium), 'Leaky')?.idle).toMatch(/leaves out the medium one/);
    const timed = done(setShape(done(setShape(medium, 'Leaky', null, 1, 't', '0.25')), 'Leaky', null, 1, 'k', '1'));
    expect(hydrographNamed(modelOf(timed), 'Leaky')?.idle).toBeNull();
    expect(ratio(await report(timed))).toBeCloseTo(0.1, 2);
    // July gets numbers of its own: the ones of all months, with the one that was typed.
    const july = done(setShape(timed, 'Leaky', 6, 0, 'r', '0.2'));
    expect(rows(july, 'HYDROGRAPHS')).toEqual(['Leaky Gauge', 'Leaky ALL SHORT 0.08 0.5 1', 'Leaky All Medium 0.02 0.25 1', 'Leaky Jul Short 0.2 0.5 1']);
    expect(ratio(await report(july))).toBeCloseTo(0.22, 2);
    // The rain that is lost first is written only where there is some.
    const lost = done(setShape(july, 'Leaky', 6, 0, 'dmax', '5'));
    expect(rows(lost, 'HYDROGRAPHS')[3]).toBe('Leaky Jul Short 0.2 0.5 1 5 0 0');
    expect(produced(await report(lost))).toBeLessThan(produced(await report(july)));
    expect(rows(done(setShape(lost, 'Leaky', 6, 0, 'dmax', '')), 'HYDROGRAPHS')[3]).toBe('Leaky Jul Short 0.2 0.5 1');
    // An empty share takes the response of the month out, and July has the one of all months again.
    expect(rows(done(setShape(lost, 'Leaky', 6, 0, 'r', '')), 'HYDROGRAPHS')).toEqual(rows(timed, 'HYDROGRAPHS'));
    expect(rows(done(likeAllMonths(lost, 'Leaky', 6)), 'HYDROGRAPHS')).toEqual(rows(timed, 'HYDROGRAPHS'));
    expect(likeAllMonths(timed, 'Leaky', 6)).toBe(timed);
    // And for all months there is no such response then.
    expect(rows(done(setShape(timed, 'Leaky', null, 1, 'r', '')), 'HYDROGRAPHS')).toEqual(['Leaky Gauge', 'Leaky ALL SHORT 0.08 0.5 1']);
    expect(setShape(timed, 'Leaky', null, 2, 'r', '')).toBe(timed);
    // The last response of one that has no gauge line would leave nothing of it.
    const bare = withLeaks('Leaky ALL SHORT 0.05 0.5 1');
    expect(problemOf(setShape(bare, 'Leaky', null, 0, 'r', ''))).toMatch(/Remove it instead/);
  });

  it('changes the one line that a number stands on, and leaves comments, notes and the lines it cannot read', async () => {
    const start = withLeaks(`; Joints of the old town
Leaky  Gauge  ; the school's
; the wet season
Leaky  JUL  SHORT  0.10  0.5  1  ; the storm of 2019
Leaky  AUG  Short-term  0.07 0.5 1 0 0 0
Other  Gauge
Leaky  FEB  LONG  0.01  5
Other  ALL SHORT 0.01 1 1  ; a guess`, '; counted from the map\nMH1  Leaky  100  ; hectares');
    const one = (typed: Outcome) => difference(start, done(typed));
    expect(one(setShape(start, 'Leaky', 6, 0, 'r', '0.12'))).toEqual({ out: ['Leaky  JUL  SHORT  0.10  0.5  1  ; the storm of 2019'], in: ['Leaky JUL SHORT 0.12 0.5 1 ; the storm of 2019'] });
    // The three zeros that the author wrote stay.
    expect(one(setShape(start, 'Leaky', 7, 0, 't', '0.25')).in).toEqual(['Leaky AUG Short-term 0.07 0.25 1 0 0 0']);
    // A new line stands above the months that have their own, where SWMM would have it take their place, and by its month.
    const all = done(setShape(start, 'Leaky', null, 0, 'r', '0.05'));
    expect(difference(start, all)).toEqual({ out: [], in: ['Leaky All Short 0.05 0 0'] });
    expect(rows(all, 'HYDROGRAPHS').slice(0, 3)).toEqual(['Leaky Gauge', 'Leaky All Short 0.05 0 0', 'Leaky JUL SHORT 0.10 0.5 1']);
    expect(rows(done(setShape(start, 'Leaky', 6, 2, 'r', '0.01')), 'HYDROGRAPHS').slice(1, 4)).toEqual(['Leaky JUL SHORT 0.10 0.5 1', 'Leaky Jul Long 0.01 0 0', 'Leaky AUG Short-term 0.07 0.5 1 0 0 0']);
    // What goes takes its own note and nothing else, and a new gauge keeps the comment of the old one.
    expect(one(likeAllMonths(start, 'Leaky', 6))).toEqual({ out: ['; the wet season', 'Leaky  JUL  SHORT  0.10  0.5  1  ; the storm of 2019'], in: [] });
    const two = rename(start, { kind: 'gage', id: 'Gauge' }, 'Roof');
    expect(writeDoc(two)).toMatch(/Leaky +Roof +; the school's/);
    expect(one(setLeak(start, 'MH1', 'area', '80'))).toEqual({ out: ['MH1  Leaky  100  ; hectares'], in: ['MH1 Leaky 80 ; hectares'] });
    expect(one(setLeak(start, 'MH1', 'hydrograph', 'Other')).in).toEqual(['MH1 Other 100 ; hectares']);
    // The line for February is short of a word. SWMM stops at it, the page keeps it, and takes it out when it is told to.
    expect(hydrographNamed(modelOf(all), 'Leaky')?.problem).toMatch(/has 5 words, and SWMM needs 6/);
    expect(errorsOf(await report(start))).toContain('ERROR 203');
    const mended = done(dropUnread(start, 'leaky'));
    expect(difference(start, mended)).toEqual({ out: ['Leaky  FEB  LONG  0.01  5'], in: [] });
    const text = await report(mended);
    expect(errorsOf(text)).toBe('');
    expect(ratio(text)).toBeCloseTo(0.1, 2);
    expect(problemOf(dropUnread(withLeaks('Leaky ALL SHORT 0.05', ''), 'Leaky'))).toMatch(/Remove it instead/);
  });

  it('takes out with a response the lines that it had taken the place of, so that SWMM does not read those again', async () => {
    const start = withLeaks('Leaky Gauge\nLeaky JUL SHORT 0.30 0.5 1\nLeaky ALL SHORT 0.20 0.5 1\nLeaky ALL SHORT 0.05 0.5 1\nLeaky JUL SHORT 0.40 0.5 1\nLeaky JUL SHORT 0.10 0.5 1\nLeaky ALL MEDIUM 0.02 0.5 1');
    expect(ratio(await report(start))).toBeCloseTo(0.12, 2);
    const like = done(setShape(start, 'Leaky', 6, 0, 'r', ''));
    expect(rows(like, 'HYDROGRAPHS')).toEqual(['Leaky Gauge', 'Leaky JUL SHORT 0.30 0.5 1', 'Leaky ALL SHORT 0.20 0.5 1', 'Leaky ALL SHORT 0.05 0.5 1', 'Leaky ALL MEDIUM 0.02 0.5 1']);
    expect(ratio(await report(like))).toBeCloseTo(0.07, 2);
    const none = done(setShape(like, 'Leaky', null, 0, 'r', ''));
    expect(rows(none, 'HYDROGRAPHS')).toEqual(['Leaky Gauge', 'Leaky ALL MEDIUM 0.02 0.5 1']);
    expect(ratio(await report(none))).toBeCloseTo(0.02, 2);
    // A line for all months above a month that has its own leaves the month what it has.
    const july = withLeaks('Leaky JUL SHORT 0.10 0.5 1\nLeaky Gauge');
    const both = done(setShape(done(setShape(done(setShape(july, 'Leaky', null, 0, 'r', '0.05')), 'Leaky', null, 0, 't', '0.5')), 'Leaky', null, 0, 'k', '1'));
    expect(rows(both, 'HYDROGRAPHS')).toEqual(['Leaky All Short 0.05 0.5 1', 'Leaky JUL SHORT 0.10 0.5 1', 'Leaky Gauge']);
    expect(ratio(await report(both))).toBeCloseTo(0.1, 2);
  });

  it('changes a number on a line of the old way in its place, and gives each response a line where the old way cannot say it', async () => {
    const old = withLeaks('Leaky Gauge\nLeaky ALL 0.05 0.5 1 0.02 0.25 1 0 0 0 5 1 0 ; from 1998');
    const more = done(setShape(old, 'Leaky', null, 1, 'r', '0.04'));
    expect(rows(more, 'HYDROGRAPHS')).toEqual(['Leaky Gauge', 'Leaky ALL 0.05 0.5 1 0.04 0.25 1 0 0 0 5 1 0']);
    expect(writeDoc(more)).toContain('; from 1998');
    // The old way has one loss for all three.
    const dry = done(setShape(old, 'Leaky', null, 0, 'dmax', '0'));
    expect(rows(dry, 'HYDROGRAPHS')).toEqual(['Leaky Gauge', 'Leaky ALL Short 0.05 0.5 1 0 1 0', 'Leaky ALL Medium 0.02 0.25 1 5 1 0', 'Leaky ALL Long 0 0 0 5 1 0']);
    expect(writeDoc(dry)).toMatch(/Short .*; from 1998/);
    const text = await report(dry);
    expect(errorsOf(text)).toBe('');
    expect(produced(text)).toBeGreaterThan(produced(await report(old)));
    const out = done(setShape(old, 'Leaky', null, 1, 'r', ''));
    expect(rows(out, 'HYDROGRAPHS')).toEqual(['Leaky Gauge', 'Leaky ALL Short 0.05 0.5 1 5 1 0', 'Leaky ALL Long 0 0 0 5 1 0']);
  });

  it('refuses what SWMM would stop at, and what is no number', () => {
    const start = withLeaks();
    expect(problemOf(setShape(start, 'Leaky', null, 0, 'r', ''))).toBe('');
    expect(problemOf(setShape(start, 'Leaky', null, 0, 't', ''))).toBe('It needs a number.');
    expect(problemOf(setShape(start, 'Leaky', null, 0, 'r', 'much'))).toBe('much is not a number.');
    expect(problemOf(setShape(start, 'Leaky', null, 0, 'r', '-0.1'))).toMatch(/not below 0/);
    expect(problemOf(setShape(start, 'Leaky', null, 0, 't', '-1'))).toMatch(/not below 0/);
    expect(problemOf(setShape(start, 'Leaky', null, 0, 'drec', '-1'))).toMatch(/not below 0/);
    expect(problemOf(setShape(start, 'Leaky', null, 0, 'k', '-0.5'))).toMatch(/K is not below 0/);
    expect(problemOf(setShape(start, 'Leaky', null, 0, 'k', '0'))).toBe('');
    expect(problemOf(setShape(start, 'Leaky', null, 0, 'r', '1.2'))).toMatch(/bring 1\.2 of the rain between them, and SWMM stops above 1\.01/);
    const half = done(setShape(done(setShape(done(setShape(start, 'Leaky', null, 2, 'r', '0.5')), 'Leaky', null, 2, 't', '2')), 'Leaky', null, 2, 'k', '1'));
    expect(problemOf(setShape(half, 'Leaky', 7, 0, 'r', '0.6'))).toMatch(/bring 1\.1 of the rain between them in August/);
    expect(problemOf(setShape(start, 'Nobody', null, 0, 'r', '0.1'))).toMatch(/no unit hydrograph Nobody/);
    // One that SWMM stops at already can be mended a number at a time.
    const much = withLeaks('Leaky Gauge\nLeaky ALL SHORT 0.6 0.5 1\nLeaky ALL LONG 0.9 2 1');
    const less = done(setShape(much, 'Leaky', null, 2, 'r', '0.5'));
    expect(hydrographNamed(modelOf(less), 'Leaky')?.problem).toMatch(/1\.1 of the rain/);
    // SWMM counts these times in seconds, and no further than some 596,523 hours.
    expect(problemOf(setShape(start, 'Leaky', null, 0, 't', '600000'))).toBe('That is longer than SWMM can count.');
    expect(problemOf(setShape(start, 'Leaky', null, 0, 't', '400000'))).toBe('It would go on for longer than SWMM can count then.');
    expect(problemOf(setShape(start, 'Leaky', null, 0, 'k', '2000000'))).toBe('It would go on for longer than SWMM can count then.');
    expect(problemOf(setShape(start, 'Leaky', null, 0, 't', '200000'))).toBe('');
    expect(hydrographNamed(modelOf(done(setShape(less, 'Leaky', null, 2, 'r', '0.3'))), 'Leaky')?.problem).toBeNull();
  });

  it('changes the rain gauge, and follows a gauge that gets another name', async () => {
    const two = EXAMPLE.replace('\n[SUBCATCHMENTS]\n', 'Second  INTENSITY  0:10      1.0  TIMESERIES  Storm\n\n[SUBCATCHMENTS]\n');
    expect(two).not.toBe(EXAMPLE);
    const start = withLeaks(QUICK, AT, two);
    const moved = done(setHydrographGauge(start, 'leaky', 'second'));
    expect(rows(moved, 'HYDROGRAPHS')).toEqual(['Leaky Second', 'Leaky ALL SHORT 0.05 0.5 1']);
    expect(setHydrographGauge(moved, 'Leaky', 'Second')).toBe(moved);
    expect(problemOf(setHydrographGauge(start, 'Leaky', 'Third'))).toMatch(/no rain gauge Third/);
    // One without a line for its gauge gets the line first.
    const bare = withLeaks('Leaky ALL SHORT 0.05 0.5 1', AT, two);
    expect(rows(done(setHydrographGauge(bare, 'Leaky', 'Second')), 'HYDROGRAPHS')).toEqual(['Leaky Second', 'Leaky ALL SHORT 0.05 0.5 1']);
    // The gauge gets another name on the map, and the unit hydrograph still answers to it.
    const renamed = rename(moved, { kind: 'gage', id: 'Second' }, 'Roof');
    expect(rows(renamed, 'HYDROGRAPHS')).toEqual(['Leaky Roof', 'Leaky ALL SHORT 0.05 0.5 1']);
    expect(hydrographNamed(modelOf(renamed), 'Leaky')).toMatchObject({ gauge: 'Roof', problem: null });
    const text = await report(renamed);
    expect(errorsOf(text)).toBe('');
    expect(ratio(text)).toBeCloseTo(0.05, 2);
  });

  it('has SWMM follow the rain of a gauge that nothing but a unit hydrograph uses', async () => {
    // Two gauges, and the subcatchments use the second. The first has rain of its own: ten minutes of it at 20 mm/h, then at 40.
    const first = EXAMPLE.replace(/\n(Gauge +INTENSITY)/, '\nFirst  INTENSITY  0:10  1.0  TIMESERIES  Ones\n$1').replace(/\n(Storm +0:00)/, '\nOnes 0:00 0\nOnes 0:10 20\nOnes 0:20 40\nOnes 0:30 0\n$1');
    expect(first).toMatch(/First[^\n]*\nGauge/);
    const audited = (doc: Doc): string => auditOf(doc).filter(({ kind }) => kind === 'wrong').map(({ says }) => says).join(' ');
    const sound = withLeaks('Leaky First\nLeaky ALL SHORT 0.05 0.5 1', AT, first);
    const rain = (text: string): number | undefined => readReport(text).leaked?.rain;
    expect(rain(await report(sound))).toBeCloseTo(10000, -2);
    expect(hydrographNamed(modelOf(sound), 'Leaky')?.still).toBeNull();
    expect(audited(sound)).toBe('');
    // No line names the gauge: SWMM takes the first of the model, and its rain stands still at the 0 that it begins with.
    const silent = withLeaks('Leaky ALL SHORT 0.05 0.5 1', AT, first);
    expect(rain(await report(silent))).toBe(0);
    expect(audited(silent)).toMatch(/^Unit hydrograph Leaky: No line says which rain gauge it answers to\. SWMM takes First then.* stands still all through the run\. The Data tab has a button for it\.$/);
    const said = done(setHydrographGauge(silent, 'Leaky', 'First'));
    expect(rows(said, 'HYDROGRAPHS')).toEqual(['Leaky First', 'Leaky ALL SHORT 0.05 0.5 1']);
    expect(rain(await report(said))).toBeCloseTo(10000, -2);
    expect(audited(said)).toBe('');
    // The unit hydrographs stand above the gauges, and SWMM has forgotten the use when it comes to the gauge.
    const part = /\[HYDROGRAPHS\][^[]*/.exec(writeDoc(sound))![0];
    const above = parseDoc(writeDoc(sound).replace(part, '').replace('[RAINGAGES]', `${part}[RAINGAGES]`));
    expect(rain(await report(above))).toBe(0);
    expect(audited(above)).toMatch(/has the unit hydrographs above the rain gauges, and SWMM forgets at the line of First/);
    // The same gauge again puts them below, and so does any other change. The rest of the file stays.
    for (const next of [setHydrographGauge(above, 'Leaky', 'first'), setShape(above, 'Leaky', null, 0, 'k', '1.0')]) {
      expect(rain(await report(done(next)))).toBeCloseTo(10000, -2);
      expect(audited(done(next))).toBe('');
      expect(difference(above, done(next)).out.length).toBeLessThanOrEqual(1);
    }
    // Where a subcatchment uses the gauge the order does not matter, and nothing moves.
    const usual = parseDoc(writeDoc(withLeaks()).replace(/\[HYDROGRAPHS\][^[]*/, '').replace('[RAINGAGES]', `[HYDROGRAPHS]\n${QUICK}\n\n[RAINGAGES]`));
    expect(ratio(await report(usual))).toBeCloseTo(0.05, 2);
    expect(done(setShape(usual, 'Leaky', null, 0, 'r', '0.06')).parts.map(({ name }) => name)).toEqual(usual.parts.map(({ name }) => name));
    // A new one answers to the gauge that the subcatchments use, and to the first where nothing uses any. In a file that has
    // its series above its gauges it is started below the gauges.
    const series = /\[TIMESERIES\][^[]*/.exec(first)![0];
    const turned = first.replace(series, '').replace('[RAINGAGES]', `${series}[RAINGAGES]`);
    const paved = addHydrograph(parseDoc(turned));
    if ('problem' in paved) throw new Error(paved.problem);
    expect(hydrographNamed(modelOf(paved.doc), paved.name)).toMatchObject({ gauge: 'Gauge', still: null });
    const added = addHydrograph(parseDoc(['SUBCATCHMENTS', 'SUBAREAS', 'INFILTRATION', 'POLYGONS'].reduce((text, name) => text.replace(new RegExp(`\\[${name}\\][^[]*`), ''), turned)));
    if ('problem' in added) throw new Error(added.problem);
    expect(hydrographNamed(modelOf(added.doc), added.name)).toMatchObject({ gauge: 'First', still: null });
    expect(rain(await report(done(setLeak(done(setLeak(added.doc, 'MH1', 'hydrograph', added.name)), 'MH1', 'area', '100'))))).toBeCloseTo(10000, -2);
  });

  it('names the unit hydrographs whose gauge goes from the map, for SWMM stops at them then', async () => {
    const two = EXAMPLE.replace('\n[SUBCATCHMENTS]\n', 'Second  INTENSITY  0:10      1.0  TIMESERIES  Storm\n\n[SUBCATCHMENTS]\n');
    const start = withLeaks('Leaky Second\nLeaky ALL SHORT 0.05 0.5 1\nOther gauge\nOther ALL SHORT 0.01 1 1\nNoline ALL SHORT 0.01 1 1', AT, two);
    const gone = remove(start, { kind: 'gage', id: 'second' });
    expect(gone).toMatchObject({ left: [], unheard: ['Leaky'] });
    expect(errorsOf(await report(gone.doc))).toContain('ERROR 209');
    expect(errorsOf(await report(done(setHydrographGauge(gone.doc, 'Leaky', 'Gauge'))))).toBe('');
    // The one without a line answers to the first gauge of the model, and SWMM goes on with the next one when that is gone.
    expect(gone.moved).toBeNull();
    const less = remove(start, { kind: 'gage', id: 'Gauge' });
    expect(less).toMatchObject({ unheard: ['Other'], moved: { names: ['Noline'], gauge: 'Second' } });
    const mended = done(setHydrographGauge(less.doc, 'Other', 'Second'));
    // The subcatchments have no rain gauge now, which SWMM stops at too, and at nothing else.
    const areas = rowsOf(modelOf(mended), 'SUBCATCHMENTS').map(([name]) => ({ kind: 'subcatchment' as const, id: name as string }));
    expect(errorsOf(await report(removeMany(mended, areas).doc))).toBe('');
    expect(removeMany(start, [{ kind: 'gage', id: 'Gauge' }, { kind: 'gage', id: 'Second' }])).toMatchObject({ unheard: ['Leaky', 'Other', 'Noline'], moved: null });
    expect(removeMany(start, [{ kind: 'gage', id: 'Gauge' }, { kind: 'junction', id: 'MH2' }])).toMatchObject({ unheard: ['Other'], moved: { names: ['Noline'], gauge: 'Second' } });
    expect(removeMany(start, [{ kind: 'junction', id: 'MH1' }, { kind: 'subcatchment', id: 'Park' }]).unheard).toEqual([]);
    expect(remove(start, { kind: 'junction', id: 'MH1' }).unheard).toEqual([]);
  });

  it('renames one under the nodes that take water by it, and takes one out only when no node does', async () => {
    const start = withLeaks(QUICK, 'MH1 Leaky 100\nMH2 leaky 20');
    const renamed = done(renameHydrograph(start, 'leaky', 'Joints'));
    expect(rows(renamed, 'HYDROGRAPHS')).toEqual(['Joints Gauge', 'Joints ALL SHORT 0.05 0.5 1']);
    expect(rows(renamed, 'RDII')).toEqual(['MH1 Joints 100', 'MH2 Joints 20']);
    expect(errorsOf(await report(renamed))).toBe('');
    expect(renameHydrograph(start, 'Leaky', 'Leaky')).toBe(start);
    expect(problemOf(renameHydrograph(start, 'Leaky', ''))).toMatch(/needs a name/);
    expect(problemOf(renameHydrograph(start, 'Leaky', 'two words'))).toMatch(/one word/);
    const two = withLeaks(`${QUICK}\nOther Gauge\nOther ALL SHORT 0.01 1 1`, AT);
    expect(problemOf(renameHydrograph(two, 'Leaky', 'other'))).toMatch(/Another unit hydrograph is called other already/);
    // Two nodes take water by it.
    expect(problemOf(removeHydrograph(start, 'Leaky'))).toBe('MH1 and MH2 take water by Leaky. Take them off it first, in the form of the node.');
    expect(problemOf(removeHydrograph(withLeaks(QUICK, ['MH1', 'MH2', 'MH3', 'MH4', 'MH5'].map((node) => `${node} Leaky 1`).join('\n')), 'Leaky'))).toMatch(/^MH1, MH2, MH3 and 2 more take water by Leaky\./);
    const one = done(setLeak(start, 'MH2', 'hydrograph', ''));
    expect(rows(one, 'RDII')).toEqual(['MH1 Leaky 100']);
    expect(problemOf(removeHydrograph(one, 'Leaky'))).toBe('MH1 takes water by Leaky. Take it off it first, in the form of the node.');
    const none = done(setLeak(one, 'MH1', 'hydrograph', ''));
    expect(rows(none, 'RDII')).toEqual([]);
    const gone = done(removeHydrograph(none, 'LEAKY'));
    expect(hydrographsOf(modelOf(gone))).toEqual([]);
    expect(errorsOf(await report(gone))).toBe('');
    expect(removeHydrograph(gone, 'Leaky')).toBe(gone);
    // A line that a later one takes the place of can name one still. SWMM reads it all the same, so it goes along.
    const twice = withLeaks(`Old Gauge\nOld ALL SHORT 0.01 1 2\n${QUICK}`, 'MH1 Old 10\nMH1 Leaky 100');
    expect(takersOf(modelOf(twice), 'Old')).toEqual([]);
    const single = done(removeHydrograph(twice, 'Old'));
    expect(rows(single, 'RDII')).toEqual(['MH1 Leaky 100']);
    expect(errorsOf(await report(single))).toBe('');
    const nobody = withLeaks(QUICK, 'MH1 Nobody 3\nMH1 Leaky 100');
    expect(leakOf(modelOf(nobody), 'MH1')).toMatchObject({ hydrograph: 'Leaky', problem: expect.stringMatching(/more than one line .* stops at one before the last\. .* unit hydrograph Nobody, which the model has not/) });
    expect(errorsOf(await report(nobody))).toContain('ERROR 209');
    const tidy = done(setLeak(nobody, 'MH1', 'area', '90'));
    expect(rows(tidy, 'RDII')).toEqual(['MH1 Leaky 90']);
    expect(errorsOf(await report(tidy))).toBe('');
    // An outfall can take water by one as well, and its form has the way off it.
    const creek = withLeaks(QUICK, 'Creek Leaky 100');
    expect(ratio(await report(creek))).toBeCloseTo(0.05, 2);
    const off = fieldsOf(creek, { kind: 'outfall', id: 'Creek' }).flatMap(({ fields }) => fields).find(({ label }) => label === 'By the unit hydrograph');
    expect(rows(done(off!.set(creek, '')), 'RDII')).toEqual([]);
  });

  it('sets what leaks in at a node, and refuses what SWMM would stop at', async () => {
    const start = withLeaks(`${QUICK}\nOther Gauge\nOther ALL SHORT 0.10 0.5 1`, AT);
    // Another unit hydrograph for the same node keeps its area.
    const other = done(setLeak(start, 'MH1', 'hydrograph', 'other'));
    expect(rows(other, 'RDII')).toEqual(['MH1 Other 100']);
    expect(ratio(await report(other))).toBeCloseTo(0.1, 2);
    expect(setLeak(start, 'MH1', 'hydrograph', 'Leaky')).toBe(start);
    expect(setLeak(start, 'MH1', 'area', '100')).toBe(start);
    expect(setLeak(start, 'MH2', 'hydrograph', '')).toBe(start);
    expect(problemOf(setLeak(start, 'MH1', 'hydrograph', 'Nobody'))).toMatch(/no unit hydrograph Nobody/);
    expect(problemOf(setLeak(start, 'MH1', 'area', '-1'))).toMatch(/not below 0/);
    expect(problemOf(setLeak(start, 'MH1', 'area', ''))).toBe('It needs a number.');
    expect(problemOf(setLeak(start, 'MH2', 'area', '5'))).toMatch(/MH2 takes water by no unit hydrograph yet/);
    expect(problemOf(setLeak(start, 'MH99', 'hydrograph', 'Leaky'))).toMatch(/no node MH99/);
    // Twice the area is twice the water.
    const twice = done(setLeak(start, 'MH1', 'area', '200'));
    expect(produced(await report(twice))).toBeCloseTo(2 * produced(await report(start)), 2);
    // The first node to take water has SWMM check every unit hydrograph, so one that it would stop at stands in the way.
    const much = withLeaks(`${QUICK}\nMuch Gauge\nMuch ALL SHORT 0.6 0.5 1\nMuch ALL LONG 0.5 2 1`, '');
    expect(errorsOf(await report(much))).toBe('');
    expect(problemOf(setLeak(much, 'MH1', 'hydrograph', 'Leaky'))).toMatch(/SWMM would stop at the unit hydrograph Much then\. Its responses bring 1\.1 of the rain/);
  });
});

describe('what SWMM makes of a file without a word', () => {
  it('breaks off a response with a K below 0, and the page says that less comes in than its share', async () => {
    for (const [k, part] of [['-0.5', 0.5], ['-1', 0], ['-2', 0]] as const) {
      const doc = withLeaks(`Leaky Gauge\nLeaky ALL SHORT 0.2 1 ${k}`);
      const leaky = hydrographNamed(modelOf(doc), 'Leaky')!;
      expect(leaky).toMatchObject({ problem: null, fault: null, idle: null, cut: 'A K below 0 breaks a response off before its peak, so the short one brings less than its share, or nothing.' });
      expect(broughtBy(doc)).toMatchObject({ share: expect.closeTo(0.2 * part, 10), said: null });
      const text = await report(doc);
      expect(errorsOf(text)).toBe('');
      expect(Math.abs(ratio(text) - 0.2 * part)).toBeLessThan(0.01);
      expect(auditOf(doc).filter(({ kind }) => kind === 'wrong').map(({ says }) => says)).toEqual([`Unit hydrograph Leaky: ${leaky.cut}`]);
    }
    expect(hydrographNamed(modelOf(withLeaks()), 'Leaky')?.cut).toBeNull();
  });

  it('counts a share after the rain that is lost first', async () => {
    const doc = withLeaks('Leaky Gauge\nLeaky ALL SHORT 0.05 0.5 1 10 0 0\nLeaky AUG SHORT 0.05 0.5 1');
    const leaky = hydrographNamed(modelOf(doc), 'Leaky')!;
    expect([losesFirst(leaky, null), losesFirst(leaky, 6), losesFirst(leaky, 7)]).toEqual([true, true, false]);
    // Ten millimetres of the 52.8 are lost, and the share is of the rest.
    expect(ratio(await report(doc))).toBeCloseTo(0.05 * (1 - 10 / 52.8), 3);
    // Where as much is lost already when the run starts, and none of it comes back, the share is of all of the rain.
    const wet = withLeaks('Leaky Gauge\nLeaky ALL SHORT 0.05 0.5 1 10 0 10');
    expect(losesFirst(hydrographNamed(modelOf(wet), 'Leaky')!, null)).toBe(false);
    expect(ratio(await report(wet))).toBeCloseTo(0.05, 3);
    const back = withLeaks('Leaky Gauge\nLeaky ALL SHORT 0.05 0.5 1 10 5 10');
    expect(losesFirst(hydrographNamed(modelOf(back), 'Leaky')!, null)).toBe(true);
  });

  it('adds a short response up in steps, so that it brings more or less than its R, and the page says how much', async () => {
    // A steady run under a storm of two hours, and an area so wide that the report has many digits of what comes in.
    const under = (shapes: string, wet = '0:05', interval = '0:10'): Doc => parseDoc(`[OPTIONS]\nFLOW_UNITS CMS\nFLOW_ROUTING STEADY\nSTART_DATE 07/01/2026\nEND_DATE 07/02/2026\nEND_TIME 0:00\nWET_STEP ${wet}\nDRY_STEP 1:00\nREPORT_STEP 1:00\nROUTING_STEP 60
[RAINGAGES]\nG INTENSITY ${interval} 1.0 TIMESERIES S\n[HYDROGRAPHS]\nLeaky G\n${shapes}\n[JUNCTIONS]\nJ1 10 5\n[OUTFALLS]\nO1 9 FREE NO\n[CONDUITS]\nC1 J1 O1 100 0.01 0 0\n[XSECTIONS]\nC1 CIRCULAR 20 0 0 0 1
[RDII]\nJ1 Leaky 1000000\n[TIMESERIES]\n${[12, 30, 6, 54, 18, 0].map((rate, i) => `S ${1 + i / 3} ${rate}`).join('\n')}\n`);
    const cases: readonly [doc: Doc, share: number, said: number | null, step: number, uneven?: boolean][] = [
      [under('Leaky ALL SHORT 0.05 1 2'), 0.05, null, 300],
      [under('Leaky ALL SHORT 0.05 0.5 1', '0:10'), 0.05, null, 600],
      // Six minutes up and six down, in steps of five.
      [under('Leaky ALL SHORT 0.05 0.1 1'), 0.0486, 0.05, 300],
      // SWMM cuts its wet step to the interval of the gauge, and a finer step has the share as it is typed.
      [under('Leaky ALL SHORT 0.05 0.1 1', '0:05', '0:01'), 0.05, null, 60],
      // How many steps SWMM looks at is for the longest of the months to say: July alone is cut off after one.
      [under('Leaky JUL SHORT 0.05 0.14 0'), 0.0177, 0.05, 300],
      [under('Leaky ALL SHORT 0.05 1 2\nLeaky JUL SHORT 0.05 0.14 0'), 0.0709, 0.05, 300],
      // The step is as short as the shortest fall, and as the shortest response of any month: August has a rise of 2:30.
      [under('Leaky ALL SHORT 0.05 0.4166667 0.1'), 0.05, null, 150],
      [under('Leaky ALL SHORT 0.05 0.14 0\nLeaky AUG SHORT 0.05 0.0416667 1'), 0.03986, 0.05, 150],
      // A step of three minutes does not go evenly into one of five, and what comes in is about the share.
      [under('Leaky ALL SHORT 0.05 0.05 0'), 0.05, null, 180, true],
    ];
    for (const [doc, share, said, step, uneven = false] of cases) {
      expect(broughtBy(doc, 6)).toEqual({ share: expect.closeTo(share, 4), said: said === null ? null : expect.closeTo(said, 10), step, uneven });
      const text = await report(doc);
      expect(errorsOf(text)).toBe('');
      const came = produced(text) / Number(/Sewershed Rainfall \.+\s+([\d.]+)/.exec(text)?.[1]);
      if (uneven) expect(Math.abs(came / share - 1)).toBeLessThan(0.1);
      else expect(came).toBeCloseTo(broughtBy(doc, 6).share, 6);
    }
  });

  it('has the share of a response that goes on for years at once, and of one in a run whose steps take no time', async () => {
    const years = (shape: string, wetStep: string): Doc => setOption(withLeaks(`Leaky Gauge\nLeaky ALL LONG ${shape}`), 'WET_STEP', wetStep);
    const since = performance.now();
    expect(broughtBy(years('0.05 190000 2', '0:00:01'))).toEqual({ share: 0.05, said: null, step: 1, uneven: false });
    expect(broughtBy(years('0.05 400000 -0.5', '0:00:01')).share).toBeCloseTo(0.025, 6);
    // SWMM stops at a wet step of 0. The page has to say so, and not count for ever.
    const still = years('0.05 1 2', '0:00:00');
    expect(broughtBy(still).share).toBeCloseTo(0.05, 6);
    expect(performance.now() - since).toBeLessThan(1000);
    expect(errorsOf(await report(still))).toContain('ERROR');
  });

  it('leaves out a response that goes on for longer than it can count, and stops at one that takes as long to its peak', async () => {
    const endless = withLeaks('Leaky Gauge\nLeaky ALL SHORT 0.05 0.5 1\nLeaky ALL LONG 0.2 1 1000000');
    expect(hydrographNamed(modelOf(endless), 'Leaky')).toMatchObject({ problem: null, cut: null, idle: 'SWMM leaves out the long one: it goes on for longer than SWMM can count.' });
    expect(broughtBy(endless)).toMatchObject({ share: expect.closeTo(0.05, 10), said: null });
    const text = await report(endless);
    expect(errorsOf(text)).toBe('');
    expect(ratio(text)).toBeCloseTo(0.05, 2);
    const far = withLeaks('Leaky Gauge\nLeaky ALL SHORT 0.05 600000 0');
    expect(hydrographNamed(modelOf(far), 'Leaky')?.problem).toBe('The time to the peak of its short response is longer than SWMM can count.');
    expect(errorsOf(await report(far))).toContain('ERROR 151');
  });

  it('runs a unit hydrograph in a model without a rain gauge on no rain at all, and the page has no node take water by one', async () => {
    const [bare, leaking] = ['', AT].map((takers) => parseDoc(['RAINGAGES', 'SUBCATCHMENTS', 'SUBAREAS', 'INFILTRATION', 'POLYGONS', 'SYMBOLS'].reduce((text, name) => text.replace(new RegExp(`\\[${name}\\][^[]*`), ''), writeDoc(withLeaks('Leaky ALL SHORT 0.05 0.5 1', takers))))) as [Doc, Doc];
    expect(errorsOf(await report(leaking))).toBe('');
    expect(hydrographNamed(modelOf(leaking), 'Leaky')?.still).toMatch(/^No line says which rain gauge it answers to, and the model has none\./);
    expect(auditOf(leaking).filter(({ kind }) => kind === 'wrong').map(({ says }) => says)).toEqual([expect.stringMatching(/^Unit hydrograph Leaky: No line says .* Put a rain gauge on the map\.$/)]);
    expect(problemOf(setLeak(bare, 'MH1', 'hydrograph', 'Leaky'))).toBe('The model has no rain gauge that Leaky could answer to. Put one on the map first.');
    // It can be taken off a node all the same.
    expect(rows(done(setLeak(leaking, 'MH1', 'hydrograph', '')), 'RDII')).toEqual([]);
  });

  it('works no rain into inflow where the file says so, and only there', async () => {
    const much = 'Leaky Gauge\nLeaky ALL SHORT 0.9 0.5 1\nLeaky ALL LONG 0.9 5 2';
    const says = (doc: Doc): string => auditOf(doc).filter(({ kind, says: words }) => kind === 'never' && /leaks in/.test(words)).map(({ says: words }) => words).join(' ');
    const options = (text: string): string => EXAMPLE.replace('[OPTIONS]\n', `[OPTIONS]\n${text}\n`);
    const files = (text: string): string => EXAMPLE.replace('\n[RAINGAGES]\n', `\n[FILES]\n${text}\n\n[RAINGAGES]\n`);
    // Without the rain there is nothing to work in, and SWMM does not look at the numbers.
    const dry = withLeaks(much, AT, options('IGNORE_RAINFALL YES'));
    expect(leaksCount(modelOf(dry))).toBe(false);
    expect(hydrographNamed(modelOf(dry), 'Leaky')?.problem).toBeNull();
    expect(says(dry)).toBe('Nodes take rain that leaks in, and the options say to leave the rain out (IGNORE_RAINFALL): the unit hydrographs do nothing in this run.');
    const text = await report(dry);
    expect(errorsOf(text)).toBe('');
    expect(ratio(text)).toBeNaN();
    // A line for a file made earlier counts with the name of the file on it, and the last such line.
    const named = new Map([['leaks.txt', new TextEncoder().encode('SWMM5\nLeaks made earlier\n21600\n1\nFLOW LPS\n1\nMH1\nNode Year Mon Day Hr Min Sec Flow\nMH1 2025 07 01 00 00 00 20\n')]]);
    const ready = withLeaks(much, AT, files('USE RDII leaks.txt'));
    expect(hydrographNamed(modelOf(ready), 'Leaky')?.problem).toBeNull();
    expect(says(ready)).toBe('Nodes take rain that leaks in, and such inflow comes from the file leaks.txt, made earlier: the unit hydrographs do nothing in this run.');
    expect(errorsOf(await report(ready, named))).toBe('');
    const bare = withLeaks(much, AT, files('USE RDII'));
    expect(leaksCount(modelOf(bare))).toBe(true);
    expect(hydrographNamed(modelOf(bare), 'Leaky')?.problem).toMatch(/1\.8 of the rain/);
    expect(errorsOf(await report(bare))).toContain('ERROR 153');
  });
});

describe('what the rest of the page makes of it', () => {
  it('reads from the report what leaked in, and nothing where SWMM worked none out', async () => {
    const text = await report(withLeaks());
    const { leaked } = readReport(text);
    // A hundred hectares under 52.8 mm of rain, and a twentieth of that in the sewer, in cubic metres.
    expect(leaked?.rain).toBeCloseTo(52800, -2);
    expect(leaked?.volume).toBeCloseTo(2640, -2);
    expect(leaked?.share).toBe(ratio(text));
    expect(leaked && leaked.volume / leaked.rain).toBeCloseTo(0.05, 2);
    expect(readReport(await report(parseDoc(EXAMPLE))).leaked).toBeNull();
  });

  it('has the audit say what stops SWMM, what is not used and what brings nothing', () => {
    const says = (doc: Doc, kind: string): string[] => auditOf(doc).filter((one) => one.kind === kind).map((one) => one.says).filter((words) => /hydrograph|leak/i.test(words));
    const sound = withLeaks();
    expect([...says(sound, 'stops'), ...says(sound, 'unused'), ...says(sound, 'never')]).toEqual([]);
    // The gauge of the example gives its rain to subcatchments. One that only a unit hydrograph answers to is used as well.
    const two = withLeaks('Leaky Second\nLeaky ALL SHORT 0.05 0.5 1', AT, EXAMPLE.replace('\n[SUBCATCHMENTS]\n', 'Second  INTENSITY  0:10      1.0  TIMESERIES  Storm\nThird  INTENSITY  0:10      1.0  TIMESERIES  Storm\n\n[SUBCATCHMENTS]\n'));
    expect(auditOf(two).filter((one) => one.kind === 'unused' && one.ref?.kind === 'gage').map((one) => one.says)).toEqual(['No subcatchment takes its rain from Third, and no unit hydrograph answers to it.']);
    expect(says(withLeaks(QUICK, ''), 'unused')).toEqual(['No node takes water by the unit hydrograph Leaky.']);
    expect(says(withLeaks('Leaky Gauge\nLeaky ALL SHORT 0.6 0.5 1\nLeaky ALL LONG 0.5 2 1'), 'stops')).toEqual(['Unit hydrograph Leaky: Its responses bring 1.1 of the rain between them, and SWMM stops above 1.01.']);
    expect(says(withLeaks(QUICK, 'MH1 Drippy 100'), 'stops')).toEqual(['MH1: It takes water by the unit hydrograph Drippy, which the model has not.']);
    expect(says(withLeaks(QUICK, 'MH99 Leaky 100'), 'stops')).toEqual(['A line gives the rain that leaks in at MH99, which is no node of the model.']);
    expect(says(withLeaks(QUICK, 'MH1 Leaky 0'), 'never')).toEqual(['MH1 takes the rain that leaks in from an area of 0, which brings nothing.']);
    expect(says(withLeaks('Leaky Gauge\nLeaky ALL SHORT 0.05 0.5 1\nLeaky ALL LONG 0.2 0 3'), 'never')).toEqual(['Unit hydrograph Leaky: SWMM leaves out the long one: a response with no time to its peak is no response.']);
    expect(says(done(setOption(sound, 'IGNORE_RDII', 'YES')), 'never')).toEqual(['Nodes take rain that leaks in, and the options say to leave such inflow out (IGNORE_RDII): the unit hydrographs do nothing in this run.']);
  });
});
