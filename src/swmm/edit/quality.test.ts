// Pollutants, land uses, build-up and wash-off. The engine is the judge: what the page says SWMM stops at, it stops at,
// and what the page writes, it runs.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rowsOf } from '../../compare/model';
import { EXAMPLE } from '../app/example';
import { runCore } from '../engine/core';
import { modelOf, parseDoc, writeDoc } from './doc';
import type { Doc } from './doc';
import { modelFields } from './fields';
import {
  addLanduse, addPollutant, buildupOf, coverOf, coveredBy, landuseNamed, landuseTrouble, landusesOf, loadOf, pollutantNamed, pollutantUses, pollutantValue, pollutantsOf,
  removeLanduse, removePollutant, renameLanduse, renamePollutant, setBuildup, setCover, setLoad, setPollutant, setSweeping, setWashoff, strayLines, washoffOf,
} from './quality';
import type { Outcome } from './tables';

const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
const report = async (doc: Doc): Promise<string> => (await runCore(writeDoc(doc), new Map(), () => {}, { wasmBinary })).report;
const errorsOf = (text: string): string => (text.match(/ERROR \d+[^\n]*/g) ?? []).join(' | ');
const done = (outcome: Outcome): Doc => {
  if ('problem' in outcome) throw new Error(outcome.problem);
  return outcome;
};
const problemOf = (outcome: Outcome): string => ('problem' in outcome ? outcome.problem : '');
type Home = 'POLLUTANTS' | 'LANDUSES' | 'COVERAGES' | 'LOADINGS' | 'BUILDUP' | 'WASHOFF' | 'INFLOWS' | 'DWF' | 'TREATMENT' | 'LID_CONTROLS';
const rows = (doc: Doc, section: Home): string[] => rowsOf(modelOf(doc), section).map((row) => row.join(' '));
/** How much of each pollutant the rain washed off the ground in all, in the report's own unit. */
function washed(text: string): number[] {
  const block = text.slice(Math.max(text.indexOf('Runoff Quality Continuity'), 0));
  return (/Surface Runoff \.+((?:\s+[\d.]+)+)/.exec(block)?.[1] ?? '').trim().split(/\s+/).map(Number);
}

const START = {
  POLLUTANTS: 'TSS MG/L 0 0 0 0 NO * 0 0 0',
  LANDUSES: 'Residential 0 0 0',
  COVERAGES: 'Maple_1 Residential 100',
  LOADINGS: '',
  BUILDUP: 'Residential TSS NONE 0 0 0 AREA',
  // Every litre that runs off the land use carries 100 mg.
  WASHOFF: 'Residential TSS EMC 100 0 0 0',
};
/** The example with one pollutant on one land use, which is all of Maple_1, or with other lines for the sections named. */
function withQuality(other: Partial<typeof START> = {}, more = ''): Doc {
  const lines = { ...START, ...other };
  const text = (Object.keys(START) as (keyof typeof START)[]).map((section) => `[${section}]\n${lines[section]}\n`).join('\n');
  const whole = EXAMPLE.replace('\n[SUBAREAS]\n', `\n${text}\n${more}\n[SUBAREAS]\n`);
  if (whole === EXAMPLE) throw new Error('The example has no [SUBAREAS] as the test knows it.');
  return parseDoc(whole);
}
const DUST = '[TIMESERIES]\nDust 0:00 1\nDust 6:00 1\n';

describe('reading the water quality of a file', () => {
  it('reads pollutants, land uses, build-up, wash-off and shares, and SWMM washes the pollutant off', async () => {
    const doc = withQuality({ POLLUTANTS: 'TSS MG/L 0 0 0 0 NO * 0 0 0\nLead UG/L 0 0 0 0.1 NO TSS 0.2 5 1', BUILDUP: 'Residential TSS POW 50 2 1 AREA', LOADINGS: 'Maple_1 TSS 12' });
    const model = modelOf(doc);
    expect(pollutantsOf(model).map(({ name, units, problem }) => [name, units, problem])).toEqual([['TSS', 'MG/L', null], ['Lead', 'UG/L', null]]);
    const lead = pollutantNamed(model, 'lead');
    expect(lead && (['decay', 'snow', 'with', 'share', 'dwf', 'start'] as const).map((field) => pollutantValue(lead, field))).toEqual(['0.1', 'NO', 'TSS', '0.2', '5', '1']);
    expect(landusesOf(model)).toMatchObject([{ name: 'Residential', problem: null }]);
    expect(buildupOf(model, 'Residential', 'TSS')).toMatchObject({ kind: 'POW', numbers: ['50', '2', '1'], per: 'AREA', problem: null });
    expect(buildupOf(model, 'Residential', 'Lead')).toMatchObject({ kind: 'NONE', row: null });
    expect(washoffOf(model, 'Residential', 'TSS')).toMatchObject({ kind: 'EMC', numbers: ['100', '0', '0', '0'], problem: null });
    expect(coverOf(model, 'Maple_1', 'Residential')).toBe('100');
    expect(coverOf(model, 'Maple_2', 'Residential')).toBe('');
    expect(loadOf(model, 'Maple_1', 'TSS')).toBe('12');
    expect(coveredBy(model, 'Residential')).toEqual(['Maple_1']);
    expect([landuseTrouble(model, 'Residential'), strayLines(model)]).toEqual([[], []]);
    const text = await report(doc);
    expect(errorsOf(text)).toBe('');
    const [solids, metal] = washed(text);
    expect(solids).toBeGreaterThan(0);
    // The lead comes with the solids: 0.2 of them.
    expect(metal).toBeGreaterThan(0);
  });

  it('reads what SWMM reads where a file is loose: a unit by its beginning, growth for decay, a pollutant to come with only when its share follows', async () => {
    const doc = withQuality({ POLLUTANTS: 'TSS MG/Litre 0 0 0 -0.5\nLead UG/L 0 0 0 0 NO TSS', LANDUSES: 'Residential', BUILDUP: 'Residential TSS', COVERAGES: 'Maple_1 Residential 150' });
    const model = modelOf(doc);
    expect(pollutantsOf(model).map(({ units, problem }) => [units, problem])).toEqual([['MG/L', null], ['UG/L', null]]);
    expect(pollutantValue(pollutantNamed(model, 'Lead') as never, 'with')).toBe('');
    expect(pollutantUses(model, 'TSS')).toEqual([]);
    expect(landusesOf(model)[0]?.problem).toBeNull();
    // A build-up line of two words is read as nothing at all.
    expect(buildupOf(model, 'Residential', 'TSS')).toMatchObject({ kind: 'NONE', row: null });
    expect(strayLines(model)).toEqual([]);
    const text = await report(doc);
    expect(errorsOf(text)).toBe('');
    expect(washed(text)[1]).toBe(0);
  });
});

describe('what SWMM stops at', () => {
  const pollutants: [string, string, RegExp][] = [
    ['a short line', 'TSS MG/L 0 0 0', /has 5 words, and SWMM needs 6/],
    ['a unit that it does not know', 'TSS G/L 0 0 0 0', /G\/L is no unit that SWMM knows/],
    ['a concentration below 0', 'TSS MG/L -1 0 0 0', /has -1 where a concentration that is not below 0 goes/],
    ['a decay that is no number', 'TSS MG/L 0 0 0 fast', /has fast where the decay goes/],
    ['a word that is neither yes nor no', 'TSS MG/L 0 0 0 0 MAYBE', /has MAYBE where YES or NO goes/],
    ['a pollutant to come with that is none', 'TSS MG/L 0 0 0 0 NO Lead 0.2', /comes with Lead, which is no pollutant/],
    ['a share below 0', 'TSS MG/L 0 0 0 0 NO Zinc -0.2\nZinc UG/L 0 0 0 0', /has -0.2 where the share of Zinc goes/],
    ['a concentration in the dry-weather flow below 0', 'TSS MG/L 0 0 0 0 NO * 0 -5', /has -5 where a concentration/],
    ['two pollutants of a name', 'TSS MG/L 0 0 0 0\nTSS MG/L 0 0 0 0', /Another pollutant has the name TSS already/],
  ];
  it.each(pollutants)('a pollutant with %s', async (_what, lines, said) => {
    const doc = withQuality({ POLLUTANTS: lines });
    expect(pollutantsOf(modelOf(doc)).map((one) => one.problem).filter(Boolean).join(' ')).toMatch(said);
    expect(errorsOf(await report(doc))).not.toBe('');
  });

  const landuses: [string, string, RegExp][] = [
    ['two words', 'Residential 7', /has 2 words/],
    ['a word where a number goes', 'Residential weekly 0.5 0', /has weekly where a number goes/],
    ['sweeping that picks up more than all', 'Residential 7 1.5 0', /picks up 1.5 of what lies on it/],
    ['the name of another', 'Residential\nResidential', /Another land use has the name Residential already/],
  ];
  it.each(landuses)('a land use with %s', async (_what, lines, said) => {
    const doc = withQuality({ LANDUSES: lines });
    expect(landusesOf(modelOf(doc)).map((one) => one.problem).filter(Boolean).join(' ')).toMatch(said);
    expect(errorsOf(await report(doc))).not.toBe('');
  });

  const functions: [string, Partial<typeof START>, RegExp][] = [
    ['a build-up that it does not know', { BUILDUP: 'Residential TSS LINEAR 50 2 1 AREA' }, /LINEAR is no way of building up/],
    ['a short build-up line', { BUILDUP: 'Residential TSS POW 50 2 1' }, /build-up line has 6 words, and SWMM needs 7/],
    ['a build-up number below 0', { BUILDUP: 'Residential TSS POW -50 2 1 AREA' }, /has -50 where a number that is not below 0 goes/],
    ['a build-up by neither area nor curb', { BUILDUP: 'Residential TSS POW 50 2 1 ROAD' }, /by ROAD, which is neither AREA nor CURB/],
    ['a power of 20', { BUILDUP: 'Residential TSS POW 50 2 20 AREA' }, /power of its build-up is 20/],
    ['a build-up that follows a series the model has not', { BUILDUP: 'Residential TSS EXT 50 1 Dust AREA' }, /follows the time series Dust, which the model has not/],
    ['a wash-off that it does not know', { WASHOFF: 'Residential TSS LINEAR 1 1' }, /LINEAR is no way of washing off/],
    ['a short wash-off line', { WASHOFF: 'Residential TSS EXP 0.1' }, /wash-off line has 4 words, and SWMM needs 5/],
    ['a word where a wash-off number goes', { WASHOFF: 'Residential TSS EXP much 1' }, /has much where a number goes/],
    ['a wash-off coefficient below 0', { WASHOFF: 'Residential TSS EXP -1 1' }, /coefficient of its wash-off is below 0/],
    ['a wash-off exponent of 11', { WASHOFF: 'Residential TSS EXP 1 11' }, /exponent of its wash-off is 11/],
    ['sweeping that takes out 150%', { WASHOFF: 'Residential TSS EXP 1 1 150 0' }, /percentage, from 0 to 100/],
  ];
  it.each(functions)('%s', async (_what, lines, said) => {
    const doc = withQuality(lines);
    expect(landuseTrouble(modelOf(doc), 'Residential').join(' ')).toMatch(said);
    expect(errorsOf(await report(doc))).not.toBe('');
  });

  const strays: [string, Partial<typeof START>, RegExp][] = [
    ['build-up on a land use that the model has not', { BUILDUP: 'Industrial TSS POW 50 2 1 AREA' }, /build-up line is for the land use Industrial, which the model has not/],
    ['wash-off of a pollutant that the model has not', { WASHOFF: 'Residential Lead EMC 100 0' }, /wash-off line of Residential is for Lead, which is no pollutant/],
    ['a share of a land use that the model has not', { COVERAGES: 'Maple_1 Industrial 40' }, /Maple_1 has the land use Industrial, which the model has not/],
    ['a share without its number', { COVERAGES: 'Maple_1 Residential 60 Residential' }, /Maple_1 has the land use Residential with no number after it/],
    ['a share that is no number', { COVERAGES: 'Maple_1 Residential most' }, /Maple_1 has most where the number of Residential goes/],
    ['shares of what is no subcatchment', { COVERAGES: 'Elm_9 Residential 100' }, /is for Elm_9, which is no subcatchment/],
    ['a starting load of a pollutant that the model has not', { LOADINGS: 'Maple_1 Lead 3' }, /Maple_1 has the pollutant Lead, which the model has not/],
    ['a short line of shares', { COVERAGES: 'Maple_1 Residential' }, /has 2 words, and SWMM needs 3/],
  ];
  it.each(strays)('%s', async (_what, lines, said) => {
    const doc = withQuality(lines);
    expect(strayLines(modelOf(doc)).join(' ')).toMatch(said);
    expect(errorsOf(await report(doc))).not.toBe('');
  });
});

describe('changing pollutants', () => {
  it('adds one that SWMM takes, changes its numbers, and refuses what SWMM stops at', async () => {
    const first = addPollutant(parseDoc(EXAMPLE));
    expect(first.name).toBe('TSS');
    expect(rows(first.doc, 'POLLUTANTS')).toEqual(['TSS MG/L 0.0 0.0 0.0 0.0 NO * 0.0 0.0 0.0']);
    expect(errorsOf(await report(first.doc))).toBe('');
    const second = addPollutant(first.doc);
    expect(second.name).toBe('Pollutant2');
    let doc = done(setPollutant(second.doc, 'Pollutant2', 'units', 'UG/L'));
    doc = done(setPollutant(doc, 'Pollutant2', 'rain', '0,5'));
    doc = done(setPollutant(doc, 'Pollutant2', 'decay', '-0.1'));
    doc = done(setPollutant(doc, 'Pollutant2', 'snow', 'YES'));
    doc = done(setPollutant(doc, 'Pollutant2', 'with', 'tss'));
    doc = done(setPollutant(doc, 'Pollutant2', 'share', '0.25'));
    doc = done(setPollutant(doc, 'Pollutant2', 'start', '3'));
    expect(rows(doc, 'POLLUTANTS')[1]).toBe('Pollutant2 UG/L 0.5 0.0 0.0 -0.1 YES TSS 0.25 0.0 3');
    expect(errorsOf(await report(doc))).toBe('');
    expect(pollutantUses(modelOf(doc), 'TSS')).toEqual(['Pollutant2 comes with it']);
    expect(problemOf(setPollutant(doc, 'Pollutant2', 'rain', '-1'))).toBe('It cannot be below 0.');
    expect(problemOf(setPollutant(doc, 'Pollutant2', 'rain', 'some'))).toBe('some is not a number.');
    expect(problemOf(setPollutant(doc, 'Pollutant2', 'with', 'Pollutant2'))).toBe('A pollutant cannot come with itself.');
    expect(problemOf(setPollutant(doc, 'Pollutant2', 'with', 'Zinc'))).toBe('The model has no pollutant Zinc.');
    // Without the other pollutant its share means nothing, and goes.
    const alone = done(setPollutant(doc, 'Pollutant2', 'with', ''));
    expect(rows(alone, 'POLLUTANTS')[1]).toBe('Pollutant2 UG/L 0.5 0.0 0.0 -0.1 YES * 0.0 0.0 3');
    expect(setPollutant(alone, 'Pollutant2', 'with', '')).toBe(alone);
    // A line of six words gets the words that say nothing up to the one that is set.
    const short = withQuality({ POLLUTANTS: 'TSS MG/L 0 0 0 0' });
    expect(rows(done(setPollutant(short, 'TSS', 'dwf', '40')), 'POLLUTANTS')).toEqual(['TSS MG/L 0 0 0 0 NO * 0.0 40']);
  });

  it('gives a new name to every line that names it, a formula included', async () => {
    const more = `${DUST}\n[INFLOWS]\nMH1 FLOW "" FLOW 1.0 1.0 5\nMH1 TSS Dust CONCEN 1.0 30\n\n[DWF]\nMH2 FLOW 2\nMH2 TSS 50\n\n[TREATMENT]\nPond TSS R = 0.4 + 0.1*R_Lead\nPond Lead C=Lead*exp(-0.1*HRT) + 0*TSS\n\n[LID_CONTROLS]\nCell BC\nCell SURFACE 150 0.1 0.1 1 5\nCell SOIL 300 0.5 0.2 0.1 12.7 10 88.9\nCell STORAGE 300 0.75 12.7 0\nCell DRAIN 1 0.5 0 6\nCell REMOVALS TSS 60 Lead 20\n`;
    const doc = withQuality({ POLLUTANTS: 'TSS MG/L 0 0 0 0 NO * 0 0 0\nLead UG/L 0 0 0 0 NO TSS 0.2', LOADINGS: 'Maple_1 TSS 12 Lead 1' }, more);
    const before = await report(doc);
    expect(errorsOf(before)).toBe('');
    expect(pollutantUses(modelOf(doc), 'TSS')).toEqual(['Lead comes with it', 'it comes in at MH1', 'the dry-weather flow of MH2 carries it', 'the treatment at Pond names it', 'the LID control Cell takes it out']);
    expect(problemOf(removePollutant(doc, 'TSS'))).toBe('TSS stays: Lead comes with it, it comes in at MH1, the dry-weather flow of MH2 carries it, the treatment at Pond names it and the LID control Cell takes it out.');
    const renamed = done(renamePollutant(doc, 'tss', 'Solids'));
    expect(rows(renamed, 'POLLUTANTS')).toEqual(['Solids MG/L 0 0 0 0 NO * 0 0 0', 'Lead UG/L 0 0 0 0 NO Solids 0.2']);
    expect(rows(renamed, 'BUILDUP')).toEqual(['Residential Solids NONE 0 0 0 AREA']);
    expect(rows(renamed, 'WASHOFF')).toEqual(['Residential Solids EMC 100 0 0 0']);
    expect(rows(renamed, 'LOADINGS')).toEqual(['Maple_1 Solids 12 Lead 1']);
    expect(rows(renamed, 'INFLOWS')[1]).toBe('MH1 Solids Dust CONCEN 1.0 30');
    expect(rows(renamed, 'DWF')[1]).toBe('MH2 Solids 50');
    expect(rows(renamed, 'TREATMENT')).toEqual(['Pond Solids R = 0.4 + 0.1*R_Lead', 'Pond Lead C=Lead*exp(-0.1*HRT) + 0*Solids']);
    expect(rows(renamed, 'LID_CONTROLS').at(-1)).toBe('Cell REMOVALS Solids 60 Lead 20');
    const after = await report(renamed);
    expect(errorsOf(after)).toBe('');
    expect(washed(after)).toEqual(washed(before));
    // The other way: what is removed of a pollutant is R_ and its name in a formula.
    expect(rows(done(renamePollutant(doc, 'Lead', 'Pb')), 'TREATMENT')).toEqual(['Pond TSS R = 0.4 + 0.1*R_Pb', 'Pond Pb C=Pb*exp(-0.1*HRT) + 0*TSS']);
    expect(problemOf(renamePollutant(doc, 'Lead', 'Total-Pb'))).toBe('The formula of the treatment at Pond names it, and a name in a formula is letters, digits and underscores.');
    expect(problemOf(renamePollutant(doc, 'Lead', 'TSS'))).toBe('Another pollutant is called TSS already.');
    expect(problemOf(renamePollutant(doc, 'Lead', 'flow'))).toMatch(/FLOW is the water itself/);
    expect(problemOf(renamePollutant(doc, 'Lead', 'a b'))).toMatch(/one word/);
  });

  it('takes one out with its build-up, its wash-off and its loads', async () => {
    const doc = withQuality({ POLLUTANTS: 'TSS MG/L 0 0 0 0\nLead UG/L 0 0 0 0', BUILDUP: 'Residential TSS POW 50 2 1 AREA\nResidential Lead POW 1 1 1 CURB', WASHOFF: 'Residential TSS EMC 100 0\nResidential Lead EMC 5 0', LOADINGS: 'Maple_1 TSS 12 Lead 1\nMaple_2 TSS 4' });
    const gone = done(removePollutant(doc, 'TSS'));
    expect(rows(gone, 'POLLUTANTS')).toEqual(['Lead UG/L 0 0 0 0']);
    expect(rows(gone, 'BUILDUP')).toEqual(['Residential Lead POW 1 1 1 CURB']);
    expect(rows(gone, 'WASHOFF')).toEqual(['Residential Lead EMC 5 0']);
    expect(rows(gone, 'LOADINGS')).toEqual(['Maple_1 Lead 1']);
    expect(errorsOf(await report(gone))).toBe('');
  });
});

describe('changing land uses', () => {
  it('adds one, sets its sweeping, follows a new name, and takes it out with what is its own', async () => {
    const added = addLanduse(withQuality());
    expect(added.name).toBe('LandUse2');
    let doc = done(setSweeping(added.doc, 'LandUse2', 'every', '7'));
    doc = done(setSweeping(doc, 'LandUse2', 'part', '0,5'));
    expect(rows(doc, 'LANDUSES')).toEqual(['Residential 0 0 0', 'LandUse2 7 0.5 0']);
    expect(problemOf(setSweeping(doc, 'LandUse2', 'part', '1.5'))).toBe('The part that sweeping can pick up is from 0 to 1.');
    // A land use that is its name alone gets the three numbers with the first that is set.
    expect(rows(done(setSweeping(withQuality({ LANDUSES: 'Residential' }), 'Residential', 'since', '2')), 'LANDUSES')).toEqual(['Residential 0 0 2']);
    doc = done(setCover(doc, 'Maple_2', 'LandUse2', '40'));
    doc = done(setWashoff(doc, 'LandUse2', 'TSS', 'kind', 'EMC'));
    doc = done(setWashoff(doc, 'LandUse2', 'TSS', 'c1', '80'));
    const renamed = done(renameLanduse(doc, 'landuse2', 'Shops'));
    expect(rows(renamed, 'LANDUSES')[1]).toBe('Shops 7 0.5 0');
    expect(rows(renamed, 'WASHOFF')).toEqual(['Residential TSS EMC 100 0 0 0', 'Shops TSS EMC 80 0 0 0']);
    expect(rows(renamed, 'COVERAGES')).toEqual(['Maple_1 Residential 100', 'Maple_2 Shops 40']);
    expect(errorsOf(await report(renamed))).toBe('');
    expect(problemOf(renameLanduse(renamed, 'Shops', 'Residential'))).toBe('Another land use is called Residential already.');
    const gone = removeLanduse(renamed, 'Shops');
    expect(landuseNamed(modelOf(gone), 'Shops')).toBeUndefined();
    expect(rows(gone, 'WASHOFF')).toEqual(['Residential TSS EMC 100 0 0 0']);
    expect(rows(gone, 'COVERAGES')).toEqual(['Maple_1 Residential 100']);
    expect(errorsOf(await report(gone))).toBe('');
  });

  it('sets how a pollutant builds up and washes off, and SWMM runs with each way', async () => {
    const plain = withQuality({ BUILDUP: '', WASHOFF: '', LOADINGS: 'Maple_1 TSS 20' });
    expect(washed(await report(plain))[0]).toBe(0);
    for (const kind of ['POW', 'EXP', 'SAT'] as const) {
      const made = done(setBuildup(plain, 'Residential', 'TSS', 'kind', kind));
      expect(buildupOf(modelOf(made), 'Residential', 'TSS')).toMatchObject({ kind, problem: null });
      expect(errorsOf(await report(made))).toBe('');
    }
    let doc = done(setBuildup(plain, 'Residential', 'TSS', 'kind', 'POW'));
    doc = done(setBuildup(doc, 'Residential', 'TSS', 'c1', '50'));
    doc = done(setBuildup(doc, 'Residential', 'TSS', 'c2', '2,5'));
    doc = done(setBuildup(doc, 'Residential', 'TSS', 'per', 'CURB'));
    expect(rows(doc, 'BUILDUP')).toEqual(['Residential TSS POW 50 2.5 1 CURB']);
    expect(problemOf(setBuildup(doc, 'Residential', 'TSS', 'c3', '20'))).toMatch(/power of its build-up is 20/);
    expect(problemOf(setBuildup(doc, 'Residential', 'TSS', 'c1', '-1'))).toBe('It cannot be below 0.');
    // The series of the rain gauge is the only one, and SWMM stops when anything else uses it.
    expect(problemOf(setBuildup(doc, 'Residential', 'TSS', 'kind', 'EXT'))).toMatch(/the model has none that is free for it/);
    const series = done(setBuildup(withQuality({ BUILDUP: 'Residential TSS POW 50 2.5 1 CURB', WASHOFF: '' }, DUST), 'Residential', 'TSS', 'kind', 'EXT'));
    expect(rows(series, 'BUILDUP')).toEqual(['Residential TSS EXT 50 1 Dust CURB']);
    expect(errorsOf(await report(series))).toBe('');
    expect(problemOf(setBuildup(series, 'Residential', 'TSS', 'c3', 'Soot'))).toBe('The model has no time series Soot.');
    expect(rows(done(setBuildup(series, 'Residential', 'TSS', 'kind', 'EXP')), 'BUILDUP')).toEqual(['Residential TSS EXP 50 1 0 CURB']);

    // What lies on the ground at the start is washed off by a way of washing off, and by none without one.
    for (const kind of ['EXP', 'RC', 'EMC'] as const) {
      const made = done(setWashoff(plain, 'Residential', 'TSS', 'kind', kind));
      expect(washoffOf(modelOf(made), 'Residential', 'TSS')).toMatchObject({ kind, problem: null });
      expect(errorsOf(await report(made))).toBe('');
    }
    let off = done(setWashoff(plain, 'Residential', 'TSS', 'kind', 'EXP'));
    off = done(setWashoff(off, 'Residential', 'TSS', 'c1', '0,2'));
    expect(rows(off, 'WASHOFF')).toEqual(['Residential TSS EXP 0.2 1 0 0']);
    expect(washed(await report(off))[0]).toBeGreaterThan(0);
    expect(problemOf(setWashoff(off, 'Residential', 'TSS', 'c2', '11'))).toMatch(/exponent of its wash-off is 11/);
    expect(problemOf(setWashoff(off, 'Residential', 'TSS', 'sweep', '150'))).toMatch(/percentage, from 0 to 100/);
    expect(rows(done(setWashoff(off, 'Residential', 'TSS', 'c2', '-1')), 'WASHOFF')).toEqual(['Residential TSS EXP 0.2 -1 0 0']);
    const none = done(setWashoff(off, 'Residential', 'TSS', 'kind', 'NONE'));
    expect(washed(await report(none))[0]).toBe(0);
    // A line that was wrong in the file is mended a number at a time.
    const wrong = withQuality({ WASHOFF: 'Residential TSS EXP 1 11 150 0' });
    const half = done(setWashoff(wrong, 'Residential', 'TSS', 'c2', '1'));
    expect(washoffOf(modelOf(half), 'Residential', 'TSS').problem).toMatch(/percentage/);
    expect(errorsOf(await report(done(setWashoff(half, 'Residential', 'TSS', 'sweep', '50'))))).toBe('');
  });
});

describe('the dry days before a run', () => {
  it('are a field of the model once it has pollutants, and without them a build-up leaves nothing to wash off', async () => {
    const days = (doc: Doc) => modelFields(doc).flatMap((group) => group.fields).find((field) => field.id === 'DRY_DAYS');
    expect(days(parseDoc(EXAMPLE))).toBeUndefined();
    // At one concentration, and yet: with a way of building up SWMM washes off no more than has built up.
    const doc = withQuality({ BUILDUP: 'Residential TSS POW 50 10 1 AREA' });
    expect(days(doc)?.value).toBe('0');
    expect(washed(await report(doc))[0]).toBe(0);
    const three = done(days(doc)?.set(doc, '3') as Outcome);
    expect(days(three)?.value).toBe('3');
    // Three days at 10 kg a hectare on the 1.1 ha of Maple_1.
    expect(washed(await report(three))[0]).toBeCloseTo(33, 1);
    expect(washed(await report(done(setLoad(doc, 'Maple_1', 'TSS', '20'))))[0]).toBeCloseTo(22, 1);
    expect(problemOf(days(doc)?.set(doc, '-1') as Outcome)).toBe('It cannot be below 0.');
    expect(problemOf(days(doc)?.set(doc, 'some') as Outcome)).toBe('some is not a number.');
    expect(errorsOf(await report(parseDoc(writeDoc(doc).replace('[OPTIONS]\n', '[OPTIONS]\nDRY_DAYS -1\n'))))).not.toBe('');
  });
});

describe('what a subcatchment has', () => {
  it('sets the share of a land use and the load at the start, one pair a line', async () => {
    const added = addLanduse(withQuality({ COVERAGES: 'Maple_1 Residential 60 Residential 70', LOADINGS: '' }));
    const model = modelOf(added.doc);
    // The last pair of a land use is the one that SWMM goes by.
    expect(coverOf(model, 'Maple_1', 'Residential')).toBe('70');
    expect(problemOf(setCover(added.doc, 'Maple_1', 'LandUse2', '40'))).toBe('With 40% the land uses of Maple_1 come to 110%, more than all of it.');
    const shared = done(setCover(added.doc, 'Maple_1', 'LandUse2', '30'));
    expect(rows(shared, 'COVERAGES')).toEqual(['Maple_1 Residential 70', 'Maple_1 LandUse2 30']);
    expect(errorsOf(await report(shared))).toBe('');
    expect(problemOf(setCover(shared, 'Maple_1', 'LandUse2', '120'))).toBe('A share is from 0 to 100 percent.');
    expect(problemOf(setCover(shared, 'Maple_1', 'Industrial', '10'))).toBe('The model has no land use Industrial.');
    expect(rows(done(setCover(shared, 'Maple_1', 'LandUse2', '')), 'COVERAGES')).toEqual(['Maple_1 Residential 70']);
    expect(rows(done(setCover(shared, 'Maple_1', 'Residential', '0')), 'COVERAGES')).toEqual(['Maple_1 LandUse2 30']);
    expect(setCover(shared, 'Maple_1', 'LandUse2', '30')).toBe(shared);
    // Half of the subcatchment under the land use washes half as much off.
    const [all, half] = [washed(await report(withQuality()))[0] as number, washed(await report(done(setCover(withQuality(), 'Maple_1', 'Residential', '50'))))[0] as number];
    expect(half / all).toBeCloseTo(0.5, 2);

    const loaded = done(setLoad(done(setWashoff(withQuality({ WASHOFF: '' }), 'Residential', 'TSS', 'kind', 'EXP')), 'Maple_1', 'TSS', '12,5'));
    expect(rows(loaded, 'LOADINGS')).toEqual(['Maple_1 TSS 12.5']);
    expect(loadOf(modelOf(loaded), 'Maple_1', 'tss')).toBe('12.5');
    expect(errorsOf(await report(loaded))).toBe('');
    expect(rows(done(setLoad(loaded, 'Maple_1', 'TSS', '')), 'LOADINGS')).toEqual([]);
    expect(problemOf(setLoad(loaded, 'Maple_1', 'Lead', '1'))).toBe('The model has no pollutant Lead.');
  });
});
