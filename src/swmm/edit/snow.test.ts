// Snow packs, the subcatchments that have one, and the air. The engine is the judge: what the page says SWMM stops at, it
// stops at, and what the page writes, it runs.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rowsOf } from '../../compare/model';
import { EXAMPLE } from '../app/example';
import { runCore } from '../engine/core';
import { modelOf, parseDoc, writeDoc } from './doc';
import type { Doc } from './doc';
import {
  addSnowpack, airOf, lyingOn, meltValue, packOf, packTrouble, removalValue, removeSnowpack, renameSnowpack, setAirSeries, setMelt, setPack, setRemoval, setSnow, snowValue, snowpackNamed, snowpacksOf,
} from './snow';
import type { Outcome } from './tables';

const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
const report = async (doc: Doc): Promise<string> => (await runCore(writeDoc(doc), new Map(), () => {}, { wasmBinary })).report;
const steady = (text: string): string => text.replace(/^.*(Analysis begun|Analysis ended|Total elapsed).*$/gm, '');
const errorsOf = (text: string): string => (text.match(/ERROR \d+[^\n]*/g) ?? []).join(' | ');
const done = (outcome: Outcome): Doc => {
  if ('problem' in outcome) throw new Error(outcome.problem);
  return outcome;
};
const problemOf = (outcome: Outcome): string => ('problem' in outcome ? outcome.problem : '');
const rows = (doc: Doc, section: 'SNOWPACKS' | 'TEMPERATURE'): string[] => rowsOf(modelOf(doc), section).map((row) => row.join(' '));
/** The snow that lay on the ground when the run ended, as a depth of water, from the report's own balance. */
const lying = (text: string): number => Number(/Final Snow Cover \.+\s+-?[\d.]+\s+(-?[\d.]+)/.exec(text)?.[1] ?? Number.NaN);
/** What ran off the ground in the whole run, as a depth, from the same balance. */
const ranOff = (text: string): number => Number(/Surface Runoff \.+\s+-?[\d.]+\s+(-?[\d.]+)/.exec(text)?.[1] ?? Number.NaN);

const PACK = ['Pack PLOWABLE 0.05 0.1 0 0.1 0 0 0.5', 'Pack IMPERVIOUS 0.05 0.1 0 0.1 0 0 0', 'Pack PERVIOUS 0.05 0.1 0 0.1 0 0 0', 'Pack REMOVAL 25 0 0 0 0 0'].join('\n');
// Five degrees of frost all through.
const COLD = '[TEMPERATURE]\nTIMESERIES Cold\nSNOWMELT 1 0.5 0.6 0 45 0\n\n[TIMESERIES]\nCold 0:00 -5\nCold 24:00 -5\n';
/** The example with a snow pack on Maple_1 and frost, or with other lines for the pack and the air. */
function withSnow(pack = PACK, air = COLD, on = 'Pack'): Doc {
  const line = /^(Maple_1 +Gauge +MH1 +\S+ +\S+ +\S+ +\S+ +\S+)[ \t]*$/m;
  if (!line.test(EXAMPLE)) throw new Error('The example has no Maple_1 as the test knows it.');
  const whole = EXAMPLE.replace(line, on === '' ? '$1' : `$1 ${on}`).replace('\n[SUBAREAS]\n', `\n[SNOWPACKS]\n${pack}\n\n${air}\n[SUBAREAS]\n`);
  return parseDoc(whole);
}

describe('reading the snow of a file', () => {
  it('reads a pack, the subcatchment under it and the air, and SWMM leaves the rain lying as snow', async () => {
    const doc = withSnow();
    const model = modelOf(doc);
    expect(snowpacksOf(model)).toMatchObject([{ name: 'Pack', problem: null }]);
    const pack = snowpackNamed(model, 'pack');
    expect(pack && [snowValue(pack, 'PLOWABLE', 'least'), snowValue(pack, 'PLOWABLE', 'most'), snowValue(pack, 'PLOWABLE', 'extra'), snowValue(pack, 'PERVIOUS', 'holds'), removalValue(pack, 'starts'), removalValue(pack, 'other')]).toEqual(['0.05', '0.1', '0.5', '0.1', '25', '']);
    expect([packOf(model, 'maple_1'), packOf(model, 'Maple_2'), lyingOn(model, 'PACK')]).toEqual(['Pack', '', ['Maple_1']]);
    expect(packTrouble(model, 'Maple_1')).toBeNull();
    expect(airOf(model)).toMatchObject({ source: 'series', name: 'Cold', problem: null });
    expect((['divide', 'weight', 'ratio', 'elevation', 'latitude', 'correction'] as const).map((field) => meltValue(model, field))).toEqual(['1', '0.5', '0.6', '0', '45', '0']);
    const cold = await report(doc);
    expect(errorsOf(cold)).toBe('');
    expect(lying(cold)).toBeGreaterThan(0);
    // Without a pack the frost is of no account, and all of the rain on Maple_1 is rain.
    const bare = await report(withSnow(PACK, COLD, ''));
    expect(errorsOf(bare)).toBe('');
    expect(ranOff(bare)).toBeGreaterThan(ranOff(cold));
    // And without a temperature the air is at 70 °F all through, where nothing falls as snow.
    const warm = await report(withSnow(PACK, ''));
    expect(errorsOf(warm)).toBe('');
    expect(lying(warm)).toBe(0);
    expect(airOf(modelOf(withSnow(PACK, '')))).toMatchObject({ source: 'none', melt: null, problem: null });
  });

  it('reads what SWMM reads where a file is loose: a later line in place of an earlier one, a pack on one kind of ground, short words', async () => {
    const twice = withSnow(`Pack PLOWABLE 0.2 0.1 0 0.1 0 0 0.5\n${PACK}`);
    // The first line alone would stop SWMM: its least melt is above its most. Each line is checked as the last one stands.
    expect(snowValue(snowpackNamed(modelOf(twice), 'Pack') as never, 'PLOWABLE', 'least')).toBe('0.05');
    expect(snowpacksOf(modelOf(twice))[0]?.problem).toBeNull();
    expect(errorsOf(await report(twice))).toBe('');
    const one = withSnow('Pack PERV 0.05 0.1 0 0.1 0 0 0');
    expect(snowpacksOf(modelOf(one))[0]?.problem).toBeNull();
    expect(snowValue(snowpackNamed(modelOf(one), 'Pack') as never, 'PLOWABLE', 'most')).toBe('0');
    expect(errorsOf(await report(one))).toBe('');
  });

  it('takes SWMM’s own numbers for the melt where the file has none', async () => {
    const none = withSnow(PACK, '[TEMPERATURE]\nTIMESERIES Cold\n\n[TIMESERIES]\nCold 0:00 -5\nCold 24:00 -5\n');
    const model = modelOf(none);
    expect((['divide', 'weight', 'ratio', 'elevation', 'latitude', 'correction'] as const).map((field) => meltValue(model, field))).toEqual(['1.11', '0.5', '0.6', '0', '40', '0']);
    // The same run with the line written out: 34 °F is 1.11 °C and a little.
    const written = parseDoc(writeDoc(none).replace('TIMESERIES Cold\n', 'TIMESERIES Cold\nSNOWMELT 1.1111111111 0.5 0.6 0 40 0\n'));
    expect(rows(written, 'TEMPERATURE')).toHaveLength(2);
    expect(steady(await report(written))).toBe(steady(await report(none)));
  });
});

describe('what SWMM stops at', () => {
  const packs: [string, string, RegExp][] = [
    ['a line of seven words', 'Pack PERVIOUS 0.05 0.1 0 0.1 0', /A line of it has 7 words, and SWMM needs 9/],
    ['a line about something else', 'Pack ROOF 0.05 0.1 0 0.1 0 0 0', /is about ROOF/],
    ['a line of eight words for a kind of ground', 'Pack PERVIOUS 0.05 0.1 0 0.1 0 0', /PERVIOUS line has 8 words, and SWMM needs 9/],
    ['a word where a number goes', 'Pack PERVIOUS 0.05 fast 0 0.1 0 0 0', /PERVIOUS line has fast where a number goes/],
    ['plowed snow for a subcatchment that the model has not', `${PACK} Elm_9`, /plowed snow goes to Elm_9, which is no subcatchment/],
    ['a least melt above its most', 'Pack PERVIOUS 0.2 0.1 0 0.1 0 0 0', /On the open ground its least melt, 0.2, is above its most, 0.1/],
    ['snow that holds more water than itself', 'Pack IMPERVIOUS 0.05 0.1 0 1.5 0 0 0', /On the rest of the paved ground the free water that the snow holds is 1.5/],
    ['more than all of the paved ground plowed', 'Pack PLOWABLE 0.05 0.1 0 0.1 0 0 1.5', /part of the paved ground that is plowed is 1.5/],
    ['plowed snow that goes to more places than there is snow', 'Pack REMOVAL 25 0.5 0.3 0.3 0 0', /come to 1.1, more than all of it/],
  ];
  it.each(packs)('a snow pack with %s', async (_what, lines, said) => {
    const doc = withSnow(lines);
    expect(snowpacksOf(modelOf(doc))[0]?.problem ?? '').toMatch(said);
    expect(errorsOf(await report(doc))).not.toBe('');
  });

  it('a subcatchment with a pack that the model has not', async () => {
    const doc = withSnow(PACK, COLD, 'Drift');
    expect(packTrouble(modelOf(doc), 'Maple_1')).toBe('Its snow pack is Drift, which the model has not.');
    expect(errorsOf(await report(doc))).not.toBe('');
  });

  const airs: [string, string, RegExp][] = [
    ['a temperature that follows a series the model has not', '[TEMPERATURE]\nTIMESERIES Frost\n', /follows the time series Frost, which the model has not/],
    ['a short line for the melt', `${COLD.replace('SNOWMELT 1 0.5 0.6 0 45 0', 'SNOWMELT 1 0.5 0.6 0 45')}`, /SNOWMELT line has 6 words, and SWMM needs 7/],
    ['a word where a number of the melt goes', `${COLD.replace('SNOWMELT 1 0.5', 'SNOWMELT cold 0.5')}`, /SNOWMELT line has cold where a number goes/],
    ['the days before counting for more than all', `${COLD.replace('SNOWMELT 1 0.5', 'SNOWMELT 1 1.5')}`, /cold of the days before counts is 1.5/],
    ['a cold pack warming at a rate below 0', `${COLD.replace('0.5 0.6', '0.5 -0.1')}`, /cold pack warms is -0.1/],
    ['a latitude at the pole', `${COLD.replace(' 45 0', ' 90 0')}`, /latitude is 90/],
  ];
  it.each(airs)('%s', async (_what, air, said) => {
    const doc = withSnow(PACK, air);
    expect(airOf(modelOf(doc)).problem ?? '').toMatch(said);
    expect(errorsOf(await report(doc))).not.toBe('');
  });
});

describe('changing snow packs', () => {
  it('adds one that SWMM takes, changes its numbers, and gives a line to ground that had none', async () => {
    const added = addSnowpack(withSnow());
    expect(added.name).toBe('Snow2');
    expect(rows(added.doc, 'SNOWPACKS').slice(-3)).toEqual(['Snow2 PLOWABLE 0.05 0.1 0 0.1 0 0 0', 'Snow2 IMPERVIOUS 0.05 0.1 0 0.1 0 0 0', 'Snow2 PERVIOUS 0.05 0.1 0 0.1 0 0 0']);
    expect(snowpackNamed(modelOf(added.doc), 'Snow2')?.problem).toBeNull();
    expect(errorsOf(await report(added.doc))).toBe('');
    expect(addSnowpack(parseDoc(EXAMPLE)).name).toBe('Snow1');
    let doc = done(setSnow(withSnow(), 'pack', 'PERVIOUS', 'most', '0,2'));
    doc = done(setSnow(doc, 'Pack', 'PERVIOUS', 'depth', '30'));
    expect(rows(doc, 'SNOWPACKS')[2]).toBe('Pack PERVIOUS 0.05 0.2 0 0.1 30 0 0');
    // Snow that lies there at the start is still there in the frost at the end.
    expect(lying(await report(doc))).toBeGreaterThan(lying(await report(withSnow())));
    expect(setSnow(doc, 'Pack', 'PERVIOUS', 'depth', '30')).toBe(doc);
    expect(problemOf(setSnow(doc, 'Pack', 'PERVIOUS', 'least', '0.5'))).toBe('On the open ground its least melt, 0.5, is above its most, 0.2.');
    expect(problemOf(setSnow(doc, 'Pack', 'PLOWABLE', 'extra', '2'))).toBe('The part of the paved ground that is plowed is 2, and it is from 0 to 1.');
    expect(problemOf(setSnow(doc, 'Pack', 'PERVIOUS', 'least', 'slow'))).toBe('slow is not a number.');
    expect(problemOf(setSnow(doc, 'Drift', 'PERVIOUS', 'least', '1'))).toBe('The model has no snow pack Drift.');
    const one = withSnow('Pack PERV 0.05 0.1 0 0.1 0 0 0');
    const more = done(setSnow(one, 'Pack', 'PLOWABLE', 'extra', '0.4'));
    expect(rows(more, 'SNOWPACKS')).toEqual(['Pack PERV 0.05 0.1 0 0.1 0 0 0', 'Pack PLOWABLE 0 0 0 0 0 0 0.4']);
    expect(errorsOf(await report(more))).toBe('');
    // Of two lines for one kind of ground the later counted: one line stays, with the number that was set.
    const twice = withSnow(`Pack PLOWABLE 0.2 0.1 0 0.1 0 0 0.5\n${PACK}`);
    expect(rows(done(setSnow(twice, 'Pack', 'PLOWABLE', 'most', '0.3')), 'SNOWPACKS').filter((row) => row.includes('PLOWABLE'))).toEqual(['Pack PLOWABLE 0.05 0.3 0 0.1 0 0 0.5']);
    // A pack that was wrong in the file is mended a number at a time.
    const wrong = withSnow('Pack PERVIOUS 0.2 0.1 0 1.5 0 0 0');
    const half = done(setSnow(wrong, 'Pack', 'PERVIOUS', 'least', '0.05'));
    expect(snowpackNamed(modelOf(half), 'Pack')?.problem).toMatch(/free water/);
    expect(errorsOf(await report(done(setSnow(half, 'Pack', 'PERVIOUS', 'holds', '0.1'))))).toBe('');
  });

  it('plows snow away to where the form says, and no more of it than there is', async () => {
    let doc = done(setRemoval(withSnow(), 'Pack', 'starts', '2'));
    doc = done(setRemoval(doc, 'Pack', 'out', '0,5'));
    // SWMM would read memory that is no subcatchment: the form has the subcatchment named first, and kept while snow goes there.
    expect(problemOf(setRemoval(doc, 'Pack', 'toOther', '0.25'))).toBe('Say first which subcatchment gets it.');
    doc = done(setRemoval(doc, 'Pack', 'other', 'maple_2'));
    doc = done(setRemoval(doc, 'Pack', 'toOther', '0.25'));
    expect(problemOf(setRemoval(doc, 'Pack', 'other', ''))).toBe('A part of the plowed snow, 0.25, goes there. Set that part to 0 first.');
    expect(snowpackNamed(modelOf(doc), 'Pack')?.hazard).toBeNull();
    expect(snowpackNamed(modelOf(withSnow(PACK.replace('REMOVAL 25 0 0 0 0 0', 'REMOVAL 25 0 0 0 0 0.25'))), 'Pack')?.hazard).toMatch(/goes to another subcatchment, and it names none/);
    expect(rows(doc, 'SNOWPACKS')[3]).toBe('Pack REMOVAL 2 0.5 0 0 0 0.25 Maple_2');
    const text = await report(doc);
    expect(errorsOf(text)).toBe('');
    // Half of what is plowed leaves the model, and the balance of the report has it.
    expect(Number(/Snow Removed \.+\s+-?[\d.]+\s+(-?[\d.]+)/.exec(text)?.[1])).toBeGreaterThan(0);
    expect(problemOf(setRemoval(doc, 'Pack', 'melts', '0.5'))).toBe('The parts that its plowed snow goes to come to 1.25, more than all of it.');
    expect(problemOf(setRemoval(doc, 'Pack', 'out', '-0.1'))).toBe('It cannot be below 0.');
    expect(problemOf(setRemoval(doc, 'Pack', 'other', 'Elm_9'))).toBe('The model has no subcatchment Elm_9.');
    expect(rows(done(setRemoval(done(setRemoval(doc, 'Pack', 'toOther', '0')), 'Pack', 'other', '')), 'SNOWPACKS')[3]).toBe('Pack REMOVAL 2 0.5 0 0 0 0');
    expect(setRemoval(doc, 'Pack', 'out', '0.5')).toBe(doc);
    // A pack without a line for plowing gets one.
    const bare = withSnow('Pack PERV 0.05 0.1 0 0.1 0 0 0');
    expect(rows(done(setRemoval(bare, 'Pack', 'starts', '10')), 'SNOWPACKS')).toEqual(['Pack PERV 0.05 0.1 0 0.1 0 0 0', 'Pack REMOVAL 10 0 0 0 0 0']);
  });

  it('follows a new name, stays while it lies on a subcatchment, and goes on and off one', async () => {
    const doc = withSnow();
    const renamed = done(renameSnowpack(doc, 'pack', 'Drift'));
    expect(rows(renamed, 'SNOWPACKS')[0]).toBe('Drift PLOWABLE 0.05 0.1 0 0.1 0 0 0.5');
    expect(packOf(modelOf(renamed), 'Maple_1')).toBe('Drift');
    expect(steady(await report(renamed)).replace(/Drift/g, 'Pack')).toBe(steady(await report(doc)));
    expect(problemOf(renameSnowpack(addSnowpack(doc).doc, 'Pack', 'snow2'))).toBe('Another snow pack is called snow2 already.');
    expect(problemOf(renameSnowpack(doc, 'Pack', 'wet snow'))).toMatch(/one word/);
    expect(problemOf(removeSnowpack(doc, 'Pack'))).toBe('Pack lies on Maple_1. Take it off that first, in the form of the subcatchment.');
    const off = done(setPack(doc, 'maple_1', ''));
    expect(packOf(modelOf(off), 'Maple_1')).toBe('');
    expect(rowsOf(modelOf(off), 'SUBCATCHMENTS')[0]).toHaveLength(8);
    expect(setPack(off, 'Maple_1', '')).toBe(off);
    expect(rows(done(removeSnowpack(off, 'Pack')), 'SNOWPACKS')).toEqual([]);
    const on = done(setPack(off, 'Maple_2', 'PACK'));
    expect(packOf(modelOf(on), 'Maple_2')).toBe('Pack');
    expect(errorsOf(await report(on))).toBe('');
    expect(setPack(on, 'Maple_2', 'Pack')).toBe(on);
    expect(problemOf(setPack(on, 'Maple_2', 'Drift'))).toBe('The model has no snow pack Drift.');
    expect(problemOf(setPack(on, 'Elm_9', 'Pack'))).toBe('The model has no subcatchment Elm_9.');
  });
});

describe('changing the air', () => {
  it('has the temperature follow a series that is free for it, and sets the numbers of the melt', async () => {
    const warm = withSnow(PACK, '[TIMESERIES]\nCold 0:00 -5\nCold 24:00 -5\n');
    expect(lying(await report(warm))).toBe(0);
    const cold = done(setAirSeries(warm, 'cold'));
    expect(rows(cold, 'TEMPERATURE')).toEqual(['TIMESERIES Cold']);
    expect(lying(await report(cold))).toBeGreaterThan(0);
    expect(setAirSeries(cold, 'Cold')).toBe(cold);
    // The series of the rain gauge is the rain, and SWMM stops when anything else uses it.
    expect(problemOf(setAirSeries(warm, 'Storm'))).toBe('Storm is the rain of Gauge. SWMM stops when the series of a rain gauge in use is anything else as well.');
    expect(problemOf(setAirSeries(warm, 'Frost'))).toBe('The model has no time series Frost.');
    expect(rows(done(setAirSeries(cold, '')), 'TEMPERATURE')).toEqual([]);
    expect(setAirSeries(warm, '')).toBe(warm);
    // The first number that is set writes the line, with SWMM's own numbers for the rest.
    const set = done(setMelt(cold, 'latitude', '43'));
    expect(rows(set, 'TEMPERATURE')).toEqual(['TIMESERIES Cold', 'SNOWMELT 1.11 0.5 0.6 0 43 0']);
    expect(errorsOf(await report(set))).toBe('');
    expect(rows(done(setMelt(set, 'divide', '0,5')), 'TEMPERATURE')[1]).toBe('SNOWMELT 0.5 0.5 0.6 0 43 0');
    expect(setMelt(cold, 'latitude', '40')).toBe(cold);
    expect(problemOf(setMelt(set, 'weight', '1.5'))).toBe('How much the cold of the days before counts is 1.5, and it is from 0 to 1.');
    expect(problemOf(setMelt(set, 'latitude', '90'))).toBe('The latitude is 90, and it is between -90 and 90.');
    expect(problemOf(setMelt(set, 'latitude', 'north'))).toBe('north is not a number.');
    // A climate file is kept as the file has it.
    const filed = withSnow(PACK, '[TEMPERATURE]\nFILE "climate.dat"\n');
    expect(airOf(modelOf(filed))).toMatchObject({ source: 'file', problem: null });
    expect(problemOf(setAirSeries(filed, 'Cold'))).toBe('The file takes the temperature from a climate file, and that is kept.');
  });
});
