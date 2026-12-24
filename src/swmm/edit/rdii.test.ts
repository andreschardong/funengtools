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
import { rename, setOption } from './objects';
import { addHydrograph, endOf, hydrographNamed, hydrographsOf, leakOf, leaksCount, likeAllMonths, removeHydrograph, renameHydrograph, setHydrographGauge, setLeak, setShape, shapeValue, shareOf, strayLeaks, takersOf } from './rdii';
import type { Outcome } from './tables';

const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
const report = async (doc: Doc): Promise<string> => (await runCore(writeDoc(doc), new Map(), () => {}, { wasmBinary })).report;
const errorsOf = (text: string): string => (text.match(/ERROR \d+[^\n]*/g) ?? []).join(' | ');
const done = (outcome: Outcome): Doc => {
  if ('problem' in outcome) throw new Error(outcome.problem);
  return outcome;
};
const problemOf = (outcome: Outcome): string => ('problem' in outcome ? outcome.problem : '');
const rows = (doc: Doc, section: 'HYDROGRAPHS' | 'RDII'): string[] => rowsOf(modelOf(doc), section).map((row) => row.join(' '));
/** Of the rain on the areas that leak, the part that came into the sewer, as the report has it. Not a number where the report has no such line. */
const ratio = (text: string): number => Number(/RDII Ratio \.+\s+(-?[\d.]+)/.exec(text)?.[1] ?? Number.NaN);
/** The water that the leaks brought in the whole run, in hectare-metres, from the same lines. */
const produced = (text: string): number => Number(/RDII Produced \.+\s+(-?[\d.]+)/.exec(text)?.[1] ?? Number.NaN);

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
    expect(leaky && shareOf(leaky, null)).toBe(0.05);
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
    expect(mixed && shareOf(mixed, 6)).toBeCloseTo(0.12, 10);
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
    expect(shareOf(leaky, null)).toBe(0.05);
    const flatText = await report(flat);
    expect(errorsOf(flatText)).toBe('');
    expect(ratio(flatText)).toBeCloseTo(0.05, 2);
  });
});

describe('changing unit hydrographs', () => {
  it('adds one on the first rain gauge, with three responses that SWMM runs once a node takes water by it', async () => {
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
    expect(rows(more, 'HYDROGRAPHS')).toEqual(['Leaky Gauge', 'Leaky All Short 0.08 0.5 1']);
    expect(ratio(await report(more))).toBeCloseTo(0.08, 2);
    // What is there already changes nothing, and the file stays as it was written.
    expect(setShape(start, 'Leaky', null, 0, 'r', '0.05')).toBe(start);
    expect(setShape(start, 'Leaky', 6, 0, 'r', '0.05')).toBe(start);
    // A response that was not there comes with the first number typed, and counts once it has a time to its peak.
    const medium = done(setShape(more, 'Leaky', null, 1, 'r', '0.02'));
    expect(rows(medium, 'HYDROGRAPHS')).toEqual(['Leaky Gauge', 'Leaky All Short 0.08 0.5 1', 'Leaky All Medium 0.02 0 0']);
    expect(hydrographNamed(modelOf(medium), 'Leaky')?.idle).toMatch(/leaves out the medium one/);
    const timed = done(setShape(done(setShape(medium, 'Leaky', null, 1, 't', '0.25')), 'Leaky', null, 1, 'k', '1'));
    expect(hydrographNamed(modelOf(timed), 'Leaky')?.idle).toBeNull();
    expect(ratio(await report(timed))).toBeCloseTo(0.1, 2);
    // July gets numbers of its own: the ones of all months, with the one that was typed.
    const july = done(setShape(timed, 'Leaky', 6, 0, 'r', '0.2'));
    expect(rows(july, 'HYDROGRAPHS')).toEqual(['Leaky Gauge', 'Leaky All Short 0.08 0.5 1', 'Leaky All Medium 0.02 0.25 1', 'Leaky Jul Short 0.2 0.5 1']);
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
    expect(rows(done(setShape(timed, 'Leaky', null, 1, 'r', '')), 'HYDROGRAPHS')).toEqual(['Leaky Gauge', 'Leaky All Short 0.08 0.5 1']);
    expect(setShape(timed, 'Leaky', null, 2, 'r', '')).toBe(timed);
    // The last response of one that has no gauge line would leave nothing of it.
    const bare = withLeaks('Leaky ALL SHORT 0.05 0.5 1');
    expect(problemOf(setShape(bare, 'Leaky', null, 0, 'r', ''))).toMatch(/Remove it instead/);
  });

  it('refuses what SWMM would stop at, and what is no number', () => {
    const start = withLeaks();
    expect(problemOf(setShape(start, 'Leaky', null, 0, 'r', ''))).toBe('');
    expect(problemOf(setShape(start, 'Leaky', null, 0, 't', ''))).toBe('It needs a number.');
    expect(problemOf(setShape(start, 'Leaky', null, 0, 'r', 'much'))).toBe('much is not a number.');
    expect(problemOf(setShape(start, 'Leaky', null, 0, 'r', '-0.1'))).toMatch(/not below 0/);
    expect(problemOf(setShape(start, 'Leaky', null, 0, 't', '-1'))).toMatch(/not below 0/);
    expect(problemOf(setShape(start, 'Leaky', null, 0, 'drec', '-1'))).toMatch(/not below 0/);
    expect(problemOf(setShape(start, 'Leaky', null, 0, 'r', '1.2'))).toMatch(/bring 1\.2 of the rain between them, and SWMM stops above 1\.01/);
    const half = done(setShape(done(setShape(done(setShape(start, 'Leaky', null, 2, 'r', '0.5')), 'Leaky', null, 2, 't', '2')), 'Leaky', null, 2, 'k', '1'));
    expect(problemOf(setShape(half, 'Leaky', 7, 0, 'r', '0.6'))).toMatch(/bring 1\.1 of the rain between them in August/);
    expect(problemOf(setShape(start, 'Nobody', null, 0, 'r', '0.1'))).toMatch(/no unit hydrograph Nobody/);
    // One that SWMM stops at already can be mended a number at a time.
    const much = withLeaks('Leaky Gauge\nLeaky ALL SHORT 0.6 0.5 1\nLeaky ALL LONG 0.9 2 1');
    const less = done(setShape(much, 'Leaky', null, 2, 'r', '0.5'));
    expect(hydrographNamed(modelOf(less), 'Leaky')?.problem).toMatch(/1\.1 of the rain/);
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
    const one = done(setLeak(start, 'MH2', 'hydrograph', ''));
    expect(rows(one, 'RDII')).toEqual(['MH1 Leaky 100']);
    expect(problemOf(removeHydrograph(one, 'Leaky'))).toBe('MH1 takes water by Leaky. Take it off it first, in the form of the node.');
    const none = done(setLeak(one, 'MH1', 'hydrograph', ''));
    expect(rows(none, 'RDII')).toEqual([]);
    const gone = done(removeHydrograph(none, 'LEAKY'));
    expect(hydrographsOf(modelOf(gone))).toEqual([]);
    expect(errorsOf(await report(gone))).toBe('');
    expect(removeHydrograph(gone, 'Leaky')).toBe(gone);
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
    expect(says(done(setOption(sound, 'IGNORE_RDII', 'YES')), 'never')).toEqual(['Nodes take rain that leaks in, and the file says to leave such inflow out, or to take it from a file made earlier: the unit hydrographs do nothing in this run.']);
  });
});
