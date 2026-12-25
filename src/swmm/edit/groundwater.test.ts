// Aquifers and the groundwater under a subcatchment. The engine is the judge: what the page says SWMM stops at, it stops
// at, and what the page writes, it runs.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rowsOf } from '../../compare/model';
import { EXAMPLE } from '../app/example';
import { runCore } from '../engine/core';
import { withAllResults } from '../engine/run';
import { modelOf, parseDoc, writeDoc } from './doc';
import type { Doc } from './doc';
import { evaporationOf, setEvaporation } from './evaporation';
import { fieldsOf, modelFields } from './fields';
import { addAquifer, aquiferNamed, aquiferValue, aquifersOf, flowFormulas, groundwaterOf, groundwaterValue, removeAquifer, renameAquifer, restingOn, setAquifer, setGroundwater } from './groundwater';
import { readOutput } from '../results/read';
import type { Outcome } from './tables';

const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
const report = async (doc: Doc): Promise<string> => (await runCore(writeDoc(doc), new Map(), () => {}, { wasmBinary })).report;
const errorsOf = (text: string): string => (text.match(/ERROR \d+[^\n]*/g) ?? []).join(' | ');
const done = (outcome: Outcome): Doc => {
  if ('problem' in outcome) throw new Error(outcome.problem);
  return outcome;
};
const problemOf = (outcome: Outcome): string => ('problem' in outcome ? outcome.problem : '');
const rows = (doc: Doc, section: 'AQUIFERS' | 'GROUNDWATER' | 'GWF'): string[] => rowsOf(modelOf(doc), section).map((row) => row.join(' '));
/** The water that the ground gave to the nodes in the whole run, as a depth, from the report's own balance. */
const flowed = (text: string): number => Number(/Groundwater Flow \.+\s+-?[\d.]+\s+(-?[\d.]+)/.exec(text.slice(Math.max(text.indexOf('Groundwater Continuity'), 0)))?.[1] ?? Number.NaN);

// MH1 has its invert at 103 and its rim at 105.4. The water table is above the invert, so the ground gives water to the node.
const SAND = 'Sand 0.46 0.13 0.23 30 10 4.5 0.35 4 0.05 94 104 0.3';
const UNDER = 'Maple_1 Sand MH1 105.4 0.001 1 0 0 0 0 *';
const PATTERNS = '[PATTERNS]\nSeasons MONTHLY 1 1 1 1 1 1 1 1 1 1 1 1\nWeek DAILY 1 1 1 1 1 1 1\n';
/** The example with one aquifer and Maple_1 on it, or with other lines for the two sections. */
function withGround(aquifers = SAND, groundwater = UNDER, more = ''): Doc {
  const whole = EXAMPLE.replace('\n[SUBAREAS]\n', `\n[AQUIFERS]\n${aquifers}\n\n[GROUNDWATER]\n${groundwater}\n\n${more}\n[SUBAREAS]\n`);
  if (whole === EXAMPLE) throw new Error('The example has no [SUBAREAS] as the test knows it.');
  return parseDoc(whole);
}

describe('reading the groundwater of a file', () => {
  it('reads an aquifer and the subcatchment on it, and SWMM has the ground give water to the node', async () => {
    const doc = withGround();
    const model = modelOf(doc);
    expect(aquifersOf(model)).toMatchObject([{ name: 'Sand', problem: null }]);
    const sand = aquiferNamed(model, 'sand');
    expect(sand && (['porosity', 'conductivity', 'tensionSlope', 'bottom', 'table', 'moisture', 'pattern'] as const).map((field) => aquiferValue(sand, field))).toEqual(['0.46', '30', '4.5', '94', '104', '0.3', '']);
    const under = groundwaterOf(model, 'maple_1');
    expect(under).toMatchObject({ aquifer: 'Sand', node: 'MH1', problem: null });
    expect(under && (['ground', 'a1', 'b1', 'fixed', 'threshold', 'table'] as const).map((field) => groundwaterValue(under, field))).toEqual(['105.4', '0.001', '1', '0', '', '']);
    expect(groundwaterOf(model, 'Maple_2')).toBeUndefined();
    expect(restingOn(model, 'SAND')).toEqual(['Maple_1']);
    const text = await report(doc);
    expect(errorsOf(text)).toBe('');
    expect(flowed(text)).toBeGreaterThan(0);
    // With the water table under the invert of the node, nothing comes.
    expect(flowed(await report(withGround(SAND.replace(' 104 ', ' 96 '))))).toBe(0);
  });

  it('reads what SWMM reads where a file is loose: stars for what is the aquifer’s, a later line in place of an earlier one, formulas', async () => {
    const stars = withGround(SAND, 'Maple_1 Sand MH1 105.4 0.001 1 0 0 0 0 * * 104.5 *');
    expect(groundwaterOf(modelOf(stars), 'Maple_1')).toMatchObject({ problem: null });
    expect(groundwaterValue(groundwaterOf(modelOf(stars), 'Maple_1') as never, 'table')).toBe('104.5');
    expect(errorsOf(await report(stars))).toBe('');
    // The last line of a subcatchment is the one that counts.
    const twice = withGround(SAND, `${UNDER.replace('0.001', '0')}\n${UNDER}`);
    expect(groundwaterValue(groundwaterOf(modelOf(twice), 'Maple_1') as never, 'a1')).toBe('0.001');
    expect(flowed(await report(twice))).toBeGreaterThan(0);
    expect(flowed(await report(withGround(SAND, `${UNDER}\n${UNDER.replace('0.001', '0')}`)))).toBe(0);
    const formula = withGround(SAND, UNDER, '[GWF]\nMaple_1 LATERAL 0.002 * (Hgw - Hcb)\nMaple_1 DEEP 0\n');
    expect(flowFormulas(modelOf(formula), 'Maple_1')).toEqual({ lateral: '0.002 * (Hgw - Hcb)', deep: '0' });
    expect(flowFormulas(modelOf(formula), 'Maple_2')).toEqual({ lateral: null, deep: null });
    expect(errorsOf(await report(formula))).toBe('');
  });
});

describe('the units of the flow', () => {
  it('counts the coefficient in cubic metres a second for each hectare, whatever the flow unit of the model', async () => {
    const result = await runCore(withAllResults(writeDoc(withGround())), new Map(), () => {}, { wasmBinary });
    const output = readOutput(result.output as ArrayBuffer);
    expect(result.report).not.toMatch(/ERROR \d+/);
    expect(output.subcatchments.map((one) => one.id).slice(0, 2)).toEqual(['Maple_1', 'Maple_2']);
    const at = output.subcatchments.findIndex((one) => one.id === 'Maple_1');
    const first = output.series('subcatchment', at, 'groundwaterFlow')[0] as number;
    // The water table is 1 m over the invert of MH1: 0.001 m³/s a hectare on 1.1 ha is 1.1 L/s, and the model is in litres a second.
    expect(first).toBeGreaterThan(1.0);
    expect(first).toBeLessThan(1.3);
  });
});

describe('what SWMM stops at', () => {
  const aquifers: [string, string, RegExp][] = [
    ['a short line', 'Sand 0.46 0.13 0.23 30 10 4.5 0.35 4 0.05 94 104', /has 12 words, and SWMM needs 13/],
    ['a word where a number goes', 'Sand 0.46 0.13 0.23 fast 10 4.5 0.35 4 0.05 94 104 0.3', /has fast where a number goes/],
    ['no porosity', 'Sand 0 -0.2 -0.1 30 10 4.5 0.35 4 0.05 94 104 -0.1', /porosity is not above 0/],
    ['a field capacity that is not below the porosity', 'Sand 0.46 0.13 0.46 30 10 4.5 0.35 4 0.05 94 104 0.3', /field capacity, 0.46, is not below its porosity/],
    ['a wilting point that is not below the field capacity', 'Sand 0.46 0.23 0.23 30 10 4.5 0.35 4 0.05 94 104 0.3', /wilting point, 0.23, is not below its field capacity/],
    ['no conductivity', 'Sand 0.46 0.13 0.23 0 10 4.5 0.35 4 0.05 94 104 0.3', /conductivity is not above 0/],
    ['a conductivity slope below 0', 'Sand 0.46 0.13 0.23 30 -1 4.5 0.35 4 0.05 94 104 0.3', /conductivity slope is below 0/],
    ['a tension slope below 0', 'Sand 0.46 0.13 0.23 30 10 -1 0.35 4 0.05 94 104 0.3', /tension slope is below 0/],
    ['evaporation from the upper zone below 0', 'Sand 0.46 0.13 0.23 30 10 4.5 -0.1 4 0.05 94 104 0.3', /upper zone gives is below 0/],
    ['a depth of evaporation below 0', 'Sand 0.46 0.13 0.23 30 10 4.5 0.35 -4 0.05 94 104 0.3', /evaporation reaches down to is below 0/],
    ['a water table below its bottom', 'Sand 0.46 0.13 0.23 30 10 4.5 0.35 4 0.05 94 93 0.3', /water table, at 93, is below its bottom, at 94/],
    ['more moisture than pores', 'Sand 0.46 0.13 0.23 30 10 4.5 0.35 4 0.05 94 104 0.5', /moisture of its upper zone, 0.5, is above its porosity/],
    ['less moisture than the wilting point', 'Sand 0.46 0.13 0.23 30 10 4.5 0.35 4 0.05 94 104 0.1', /moisture of its upper zone, 0.1, is below its wilting point/],
    ['a pattern that the model has not', 'Sand 0.46 0.13 0.23 30 10 4.5 0.35 4 0.05 94 104 0.3 Months', /follows the pattern Months, which the model has not/],
    ['a pattern of the days of a week', 'Sand 0.46 0.13 0.23 30 10 4.5 0.35 4 0.05 94 104 0.3 Week', /follows the pattern Week, which is not one of twelve months/],
    ['two of a name', `${SAND}\n${SAND}`, /Another aquifer has the name Sand already/],
  ];
  it.each(aquifers)('an aquifer with %s', async (_what, lines, said) => {
    const doc = withGround(lines, UNDER, PATTERNS);
    expect(aquifersOf(modelOf(doc)).map((one) => one.problem).filter(Boolean).join(' ')).toMatch(said);
    expect(errorsOf(await report(doc))).not.toBe('');
  });

  it('nothing in an aquifer whose evaporation follows the months, or that loses water downwards at a rate below 0', async () => {
    for (const line of [`${SAND} Seasons`, SAND.replace(' 0.05 ', ' -0.05 ')]) {
      const doc = withGround(line, UNDER, PATTERNS);
      expect(aquifersOf(modelOf(doc))[0]?.problem).toBeNull();
      expect(errorsOf(await report(doc))).toBe('');
    }
  });

  const under: [string, string, RegExp][] = [
    ['ten words', 'Maple_1 Sand MH1 105.4 0.001 1 0 0 0 0', /groundwater line has 10 words, and SWMM needs 11/],
    ['an aquifer that the model has not', 'Maple_1 Clay MH1 105.4 0.001 1 0 0 0 0 *', /sits on the aquifer Clay, which the model has not/],
    ['a node that the model has not', 'Maple_1 Sand MH99 105.4 0.001 1 0 0 0 0 *', /goes to MH99, which is no node/],
    ['a word where a number goes', 'Maple_1 Sand MH1 105.4 0.001 one 0 0 0 0 *', /has one where a number goes/],
    ['a word where a level of its own goes', 'Maple_1 Sand MH1 105.4 0.001 1 0 0 0 0 * low', /has low where a number goes/],
    ['its ground below the water table of the aquifer', 'Maple_1 Sand MH1 103.5 0.001 1 0 0 0 0 *', /ground, at 103.5, is below the water table of Sand, at 104/],
    ['its ground below a water table of its own', 'Maple_1 Sand MH1 105.4 0.001 1 0 0 0 0 * * 106', /ground, at 105.4, is below the water table, at 106/],
  ];
  it.each(under)('a subcatchment with %s', async (_what, line, said) => {
    const doc = withGround(SAND, line);
    expect(groundwaterOf(modelOf(doc), 'Maple_1')?.problem ?? '').toMatch(said);
    expect(errorsOf(await report(doc))).not.toBe('');
  });
});

describe('evaporation', () => {
  /** What the upper zone of the ground lost to the air in the whole run, as a depth, from the report's own balance. */
  const dried = (text: string): number => Number(/Upper Zone ET \.+\s+-?[\d.]+\s+(-?[\d.]+)/.exec(text)?.[1] ?? Number.NaN);
  it('is a steady rate of the model, and the ground loses to the air only with one', async () => {
    const doc = withGround();
    const rate = (now: Doc) => modelFields(now).flatMap((group) => group.fields).find((field) => field.id === 'evaporation');
    expect(evaporationOf(modelOf(doc))).toMatchObject({ kind: 'CONSTANT', rate: '0', problem: null });
    expect(rate(doc)).toMatchObject({ value: '0', unit: 'mm/day' });
    expect(dried(await report(doc))).toBe(0);
    const sunny = done(setEvaporation(doc, '12,5'));
    expect(rowsOf(modelOf(sunny), 'EVAPORATION')).toEqual([['CONSTANT', '12.5']]);
    expect(rate(sunny)?.value).toBe('12.5');
    const text = await report(sunny);
    expect(errorsOf(text)).toBe('');
    expect(dried(text)).toBeGreaterThan(0);
    expect(rowsOf(modelOf(done(setEvaporation(sunny, '3'))), 'EVAPORATION')).toEqual([['CONSTANT', '3']]);
    expect(setEvaporation(sunny, '12.5')).toBe(sunny);
    expect(setEvaporation(doc, '0')).toBe(doc);
    expect(problemOf(setEvaporation(doc, '-1'))).toBe('It cannot be below 0.');
    expect(problemOf(setEvaporation(doc, 'some'))).toBe('some is not a number.');
    // A file that says it by month keeps that: no field, and no steady rate written over it.
    const monthly = parseDoc(writeDoc(doc).replace('\n[SUBAREAS]\n', '\n[EVAPORATION]\nMONTHLY 1 1 2 3 4 5 6 5 4 3 2 1\nDRY_ONLY NO\n\n[SUBAREAS]\n'));
    expect(evaporationOf(modelOf(monthly)).kind).toBe('MONTHLY');
    expect(rate(monthly)).toBeUndefined();
    expect(problemOf(setEvaporation(monthly, '3'))).toBe('The file says the evaporation another way, and that is kept.');
    expect(errorsOf(await report(monthly))).toBe('');
  });
});

describe('the form of a subcatchment', () => {
  it('has its groundwater once the model has an aquifer', async () => {
    const labels = (doc: Doc, id: string): string[] => fieldsOf(doc, { kind: 'subcatchment', id }).find((group) => group.title === 'Groundwater')?.fields.map((field) => field.label) ?? [];
    expect(labels(parseDoc(EXAMPLE), 'Maple_1')).toEqual([]);
    const doc = withGround(SAND, UNDER, '[GWF]\nMaple_1 LATERAL 0.002 * (Hgw - Hcb)\n');
    expect(labels(doc, 'Maple_2')).toEqual(['Sits on the aquifer']);
    expect(labels(doc, 'Maple_1')).toEqual(['Sits on the aquifer', 'Its groundwater goes to', 'Level of its ground', 'From the ground: coefficient (A1)', 'From the ground: power (B1)', 'Back into the ground: coefficient (A2)', 'Back into the ground: power (B2)',
      'The two together (A3)', 'Depth of water at the node', 'Nothing flows below the level', 'Bottom of the aquifer here', 'Water table at the start', 'Moisture above it at the start']);
    const group = fieldsOf(doc, { kind: 'subcatchment', id: 'Maple_1' }).find((one) => one.title === 'Groundwater');
    expect(group?.fields.map((field) => field.value)).toEqual(['Sand', 'MH1', '105.4', '0.001', '1', '0', '0', '0', '0', '', '', '', '']);
    expect(group?.fields[3]?.hint).toContain('in m³/s for each hectare, whatever the flow unit of the model');
    expect(group?.fields[3]?.hint).toContain('A formula in the file takes the place of these numbers: 0.002 * (Hgw - Hcb)');
    const put = done(group?.fields[0]?.set(doc, '') as Outcome);
    expect(rows(put, 'GROUNDWATER')).toEqual([]);
    // The formula stays in the file: it says nothing while the subcatchment sits on no aquifer.
    expect(rows(put, 'GWF')).toEqual(['Maple_1 LATERAL 0.002 * (Hgw - Hcb)']);
    expect(errorsOf(await report(put))).toBe('');
  });
});

describe('changing aquifers', () => {
  it('adds one that SWMM takes, under the pipes of the model, and changes its numbers', async () => {
    const added = addAquifer(parseDoc(EXAMPLE));
    expect(added.name).toBe('Aquifer1');
    const made = aquiferNamed(modelOf(added.doc), 'Aquifer1');
    expect(made?.problem).toBeNull();
    // The outfall is the lowest of the model, at 97.9.
    expect(made && [aquiferValue(made, 'bottom'), aquiferValue(made, 'table')]).toEqual(['94.9', '96.4']);
    expect(errorsOf(await report(added.doc))).toBe('');
    expect(addAquifer(added.doc).name).toBe('Aquifer2');
    let doc = done(setAquifer(added.doc, 'aquifer1', 'porosity', '0,5'));
    doc = done(setAquifer(doc, 'Aquifer1', 'conductivity', '12'));
    doc = done(setAquifer(doc, 'Aquifer1', 'loss', '-0.01'));
    expect(rows(doc, 'AQUIFERS')).toEqual(['Aquifer1 0.5 0.13 0.23 12 10 4.5 0.35 4 -0.01 94.9 96.4 0.3']);
    expect(errorsOf(await report(doc))).toBe('');
    expect(setAquifer(doc, 'Aquifer1', 'conductivity', '12')).toBe(doc);
    expect(problemOf(setAquifer(doc, 'Aquifer1', 'capacity', '0.6'))).toBe('Its field capacity, 0.6, is not below its porosity, 0.5.');
    expect(problemOf(setAquifer(doc, 'Aquifer1', 'table', '90'))).toBe('Its water table, at 90, is below its bottom, at 94.9.');
    expect(problemOf(setAquifer(doc, 'Aquifer1', 'conductivity', 'fast'))).toBe('fast is not a number.');
    expect(problemOf(setAquifer(doc, 'Aquifer1', 'conductivity', ''))).toBe('It needs a number.');
    // An aquifer that was wrong in the file is mended a number at a time.
    const wrong = withGround('Sand 0.46 0.5 0.6 30 10 4.5 0.35 4 0.05 94 104 0.3');
    const half = done(setAquifer(wrong, 'Sand', 'capacity', '0.23'));
    expect(aquiferNamed(modelOf(half), 'Sand')?.problem).toMatch(/wilting point/);
    expect(errorsOf(await report(done(setAquifer(half, 'Sand', 'wilting', '0.13'))))).toBe('');
  });

  it('has its evaporation follow a pattern of months, and no other', async () => {
    const doc = withGround(SAND, UNDER, PATTERNS);
    const followed = done(setAquifer(doc, 'Sand', 'pattern', 'seasons'));
    expect(rows(followed, 'AQUIFERS')).toEqual([`${SAND} Seasons`]);
    expect(errorsOf(await report(followed))).toBe('');
    expect(problemOf(setAquifer(doc, 'Sand', 'pattern', 'Week'))).toBe('Week is not a pattern of twelve months.');
    expect(problemOf(setAquifer(doc, 'Sand', 'pattern', 'Months'))).toBe('The model has no pattern Months.');
    expect(rows(done(setAquifer(followed, 'Sand', 'pattern', '')), 'AQUIFERS')).toEqual([SAND]);
  });

  it('follows a new name, stays while a subcatchment is on it, and does not drown one', async () => {
    const doc = withGround();
    const renamed = done(renameAquifer(doc, 'sand', 'Gravel'));
    expect(rows(renamed, 'AQUIFERS')).toEqual([SAND.replace('Sand', 'Gravel')]);
    expect(rows(renamed, 'GROUNDWATER')).toEqual([UNDER.replace('Sand', 'Gravel')]);
    expect(errorsOf(await report(renamed))).toBe('');
    expect(problemOf(renameAquifer(addAquifer(doc).doc, 'Sand', 'aquifer2'))).toBe('Another aquifer is called aquifer2 already.');
    expect(problemOf(renameAquifer(doc, 'Sand', 'wet sand'))).toMatch(/one word/);
    expect(problemOf(removeAquifer(doc, 'Sand'))).toBe('Sand is under Maple_1. Take it off it first, in the form of the subcatchment.');
    const free = done(setGroundwater(doc, 'Maple_1', 'aquifer', ''));
    expect(rows(free, 'GROUNDWATER')).toEqual([]);
    expect(rows(done(removeAquifer(free, 'Sand')), 'AQUIFERS')).toEqual([]);
    // The ground of Maple_1 is at 105.4.
    expect(problemOf(setAquifer(doc, 'Sand', 'table', '106'))).toBe('That puts the water table above the ground of Maple_1, which is at 105.4.');
    expect(errorsOf(await report(parseDoc(writeDoc(doc).replace(' 104 0.3', ' 106 0.3'))))).not.toBe('');
  });
});

describe('changing the groundwater under a subcatchment', () => {
  it('puts a subcatchment on an aquifer with a line that SWMM takes, and sets its numbers', async () => {
    const bare = withGround(SAND, '');
    expect(problemOf(setGroundwater(bare, 'Maple_2', 'a1', '1'))).toBe('Maple_2 sits on no aquifer yet.');
    expect(setGroundwater(bare, 'Maple_2', 'aquifer', '')).toBe(bare);
    const put = done(setGroundwater(bare, 'maple_2', 'aquifer', 'sand'));
    // Its water goes where its runoff goes, MH2, whose rim is at 105: above the water table, so that is its ground.
    expect(rows(put, 'GROUNDWATER')).toEqual(['Maple_2 Sand MH2 105 0 0 0 0 0 0 *']);
    expect(groundwaterOf(modelOf(put), 'Maple_2')?.problem).toBeNull();
    const still = await report(put);
    expect(errorsOf(still)).toBe('');
    expect(flowed(still)).toBe(0);
    let doc = done(setGroundwater(put, 'Maple_2', 'a1', '0,001'));
    doc = done(setGroundwater(doc, 'Maple_2', 'b1', '1'));
    expect(flowed(await report(doc))).toBeGreaterThan(0);
    doc = done(setGroundwater(doc, 'Maple_2', 'node', 'mh3'));
    doc = done(setGroundwater(doc, 'Maple_2', 'table', '104,5'));
    expect(rows(doc, 'GROUNDWATER')).toEqual(['Maple_2 Sand MH3 105 0.001 1 0 0 0 0 * * 104.5']);
    expect(errorsOf(await report(doc))).toBe('');
    doc = done(setGroundwater(doc, 'Maple_2', 'threshold', '103'));
    expect(rows(doc, 'GROUNDWATER')).toEqual(['Maple_2 Sand MH3 105 0.001 1 0 0 0 0 103 * 104.5']);
    // Empty gives it back to the aquifer, and the stars at the end go.
    doc = done(setGroundwater(doc, 'Maple_2', 'table', ''));
    expect(rows(doc, 'GROUNDWATER')).toEqual(['Maple_2 Sand MH3 105 0.001 1 0 0 0 0 103']);
    doc = done(setGroundwater(doc, 'Maple_2', 'threshold', ''));
    expect(rows(doc, 'GROUNDWATER')).toEqual(['Maple_2 Sand MH3 105 0.001 1 0 0 0 0 *']);
    expect(errorsOf(await report(doc))).toBe('');
    expect(setGroundwater(doc, 'Maple_2', 'a1', '0.001')).toBe(doc);
    expect(problemOf(setGroundwater(doc, 'Maple_2', 'ground', '103'))).toBe('Its ground, at 103, is below the water table of Sand, at 104.');
    expect(problemOf(setGroundwater(doc, 'Maple_2', 'table', '107'))).toBe('Its ground, at 105, is below the water table, at 107.');
    expect(problemOf(setGroundwater(doc, 'Maple_2', 'node', 'MH99'))).toBe('The model has no node MH99.');
    expect(problemOf(setGroundwater(doc, 'Maple_2', 'aquifer', 'Clay'))).toBe('The model has no aquifer Clay.');
    expect(problemOf(setGroundwater(doc, 'Maple_2', 'a1', 'much'))).toBe('much is not a number.');
    expect(problemOf(setGroundwater(doc, 'Elm_9', 'aquifer', 'Sand'))).toBe('The model has no subcatchment Elm_9.');
  });

  it('puts the ground above the water table where the node is lower, and one line in place of two', async () => {
    // The water table of this aquifer is above the rim of MH1.
    const high = withGround(SAND.replace(' 104 ', ' 106 ').replace(' 94 ', ' 96 '), '');
    const put = done(setGroundwater(high, 'Maple_1', 'aquifer', 'Sand'));
    expect(rows(put, 'GROUNDWATER')).toEqual(['Maple_1 Sand MH1 107 0 0 0 0 0 0 *']);
    expect(errorsOf(await report(put))).toBe('');
    const twice = withGround(SAND, `${UNDER.replace('0.001', '0')}\n${UNDER}`);
    expect(rows(done(setGroundwater(twice, 'Maple_1', 'b1', '2')), 'GROUNDWATER')).toEqual([UNDER.replace('0.001 1', '0.001 2')]);
  });
});
