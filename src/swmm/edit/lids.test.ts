// LID controls and where they are put. The engine is the judge: what the page says SWMM stops at, it stops at, and
// what the page writes, it runs.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rowsOf } from '../../compare/model';
import { EXAMPLE } from '../app/example';
import { runCore } from '../engine/core';
import { modelOf, parseDoc, writeDoc } from './doc';
import type { Doc } from './doc';
import { LAYERS, LID_KINDS, addLid, addSpot, coverOf, lidNamed, lidsOf, removeLid, removeSpot, renameLid, setLidKind, setLidValue, setSpot, spotProblems, spotValue, spotsFor, spotsOf } from './lids';
import type { Outcome } from './tables';

const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
const report = async (doc: Doc): Promise<string> => (await runCore(writeDoc(doc), new Map(), () => {}, { wasmBinary })).report;
const errorsOf = (text: string): string => (text.match(/ERROR \d+[^\n]*/g) ?? []).join(' | ');
const done = (outcome: Outcome): Doc => {
  if ('problem' in outcome) throw new Error(outcome.problem);
  return outcome;
};
const problemOf = (outcome: Outcome): string => ('problem' in outcome ? outcome.problem : '');
/** The rain that ran off the ground in all, in the report's own unit. */
const runoff = (text: string): number => Number(/Surface Runoff \.+\s+[\d.]+\s+([\d.]+)/.exec(text)?.[1] ?? NaN);
/** The line of a control in a subcatchment in the report's summary of how the controls did. */
const did = (text: string, subcatchment: string, lid: string): string => new RegExp(`^\\s*${subcatchment}\\s+${lid}\\s.*$`, 'm').exec(text.slice(text.indexOf('LID Performance Summary')))?.[0].trim().replace(/\s+/g, ' ') ?? '';
const rows = (doc: Doc, section: 'LID_CONTROLS' | 'LID_USAGE'): string[] => rowsOf(modelOf(doc), section).map((row) => row.join(' '));

/** The example with these lines of controls, and one unit of the first of them in Maple_1 unless other lines say where. */
function withLid(controls: string, usage?: string): Doc {
  const first = controls.trim().split(/\s+/)[0] as string;
  const text = EXAMPLE.replace('\n[SUBAREAS]\n', `\n[LID_CONTROLS]\n${controls}\n\n[LID_USAGE]\n${usage ?? `Maple_1 ${first} 1 200 5 0 50 0`}\n\n[SUBAREAS]\n`);
  if (text === EXAMPLE) throw new Error('The example has no [SUBAREAS] as the test knows it.');
  return parseDoc(text);
}
const CELL = 'Cell BC\nCell SURFACE 150 0.1 0.1 1 5\nCell SOIL 300 0.5 0.2 0.1 12.7 10 88.9\nCell STORAGE 300 0.75 12.7 0\nCell DRAIN 0 0.5 0 6';

describe('reading the LID controls of a file', () => {
  it('reads the kind and the layers, and SWMM runs with the control in a subcatchment', async () => {
    const doc = withLid(CELL);
    const [cell] = lidsOf(modelOf(doc));
    expect(cell).toMatchObject({ name: 'Cell', kind: 'BC', problem: null });
    expect([...(cell?.layers.keys() ?? [])]).toEqual(['SURFACE', 'SOIL', 'STORAGE', 'DRAIN']);
    expect(cell?.layers.get('SOIL')).toEqual(['300', '0.5', '0.2', '0.1', '12.7', '10', '88.9']);
    expect(spotsOf(modelOf(doc))).toMatchObject([{ at: 0, subcatchment: 'Maple_1', lid: 'Cell' }]);
    expect(spotProblems(modelOf(doc)).size).toBe(0);
    const [plain, held] = [await report(parseDoc(EXAMPLE)), await report(doc)];
    expect(errorsOf(held)).toBe('');
    expect(held).toContain('LID Performance Summary');
    // Half the water of the roofs and paving of one subcatchment goes through the cell: less runs off.
    expect(runoff(held)).toBeLessThan(runoff(plain));
  });

  it.each(LID_KINDS)('makes a %s that SWMM takes as it stands, from any other kind', async (kind) => {
    const added = addLid(withLid(CELL));
    expect(added.name).toBe('LID2');
    const made = done(setLidKind(added.doc, 'LID2', kind));
    const lid = lidNamed(modelOf(made), 'LID2');
    expect(lid).toMatchObject({ kind, problem: null });
    expect([...(lid?.layers.keys() ?? [])].every((layer) => LAYERS[kind].includes(layer))).toBe(true);
    const placed = done(addSpot(made, 'LID2', 'Oak_1'));
    expect(spotProblems(modelOf(placed)).size).toBe(0);
    const text = await report(placed);
    expect(errorsOf(text)).toBe('');
    expect(text).toMatch(/LID Performance Summary[\s\S]*Oak_1\s+LID2/);
    if (kind === 'RB') expect(rows(made, 'LID_CONTROLS').slice(-2)).toEqual(['LID2 STORAGE 300 0.75 12.7 0 YES', 'LID2 DRAIN 1 0.5 0 6']);
    if (kind === 'RD') expect(rows(made, 'LID_CONTROLS').at(-1)).toBe('LID2 DRAIN 100 0.5 0 6');
    // And back to a cell, by way of a kind with other layers.
    const back = done(setLidKind(done(setLidKind(placed, 'LID2', kind === 'RB' ? 'VS' : 'RB')), 'LID2', 'BC'));
    expect(lidNamed(modelOf(back), 'LID2')).toMatchObject({ kind: 'BC', problem: null });
    expect(errorsOf(await report(back))).toBe('');
  });
});

describe('what SWMM stops at in an LID control', () => {
  const cases: [string, string, RegExp][] = [
    ['no kind', 'Cell SURFACE 150 0.1 0.1 1 5\nCell SOIL 300 0.5 0.2 0.1 12.7 10 88.9', /No line says what kind/],
    ['a cell without soil', 'Cell BC\nCell SURFACE 150 0.1 0.1 1 5\nCell STORAGE 300 0.75 12.7 0', /bio-retention cell needs a soil with a thickness/],
    ['a green roof without its mat', 'Cell GR\nCell SURFACE 150 0.1 0.1 1 5\nCell SOIL 300 0.5 0.2 0.1 12.7 10 88.9', /green roof needs a drainage mat with a thickness/],
    ['pavement of no thickness', 'Cell PP\nCell SURFACE 0 0 0.1 1 5\nCell PAVEMENT 0 0.15 0 2500 0\nCell STORAGE 300 0.75 12.7 0', /permeable pavement needs a pavement with a thickness/],
    ['pavement that lets nothing through', 'Cell PP\nCell SURFACE 0 0 0.1 1 5\nCell PAVEMENT 150 0.15 0 0 0\nCell STORAGE 300 0.75 12.7 0', /permeability is more than 0/],
    ['a trench without storage', 'Cell IT\nCell SURFACE 150 0.1 0.1 1 5', /infiltration trench needs a storage with a thickness/],
    ['soil that holds more than its pores', 'Cell BC\nCell SURFACE 150 0.1 0.1 1 5\nCell SOIL 300 0.5 0.6 0.1 12.7 10 88.9', /field capacity of its soil, 0\.6, is not below its porosity, 0\.5/],
    ['a wilting point over the field capacity', 'Cell BC\nCell SURFACE 150 0.1 0.1 1 5\nCell SOIL 300 0.5 0.2 0.3 12.7 10 88.9', /wilting point of its soil, 0\.3, is not below its field capacity, 0\.2/],
    ['soil that lets nothing through', 'Cell BC\nCell SURFACE 150 0.1 0.1 1 5\nCell SOIL 300 0.5 0.2 0.1 0 10 88.9', /conductivity is more than 0/],
    ['storage without voids', 'Cell BC\nCell SURFACE 150 0.1 0.1 1 5\nCell SOIL 300 0.5 0.2 0.1 12.7 10 88.9\nCell STORAGE 300 0 12.7 0', /storage has no voids/],
    ['a drain that closes below where it opens', `${CELL} 100 150`, /opens at 100 and closes at 150/],
    ['a swale without a slope', 'Cell VS\nCell SURFACE 150 0.1 0.1 0 5', /swale needs a depth, a roughness and a slope/],
    ['plants that fill the surface', 'Cell BC\nCell SURFACE 150 1 0.1 1 5\nCell SOIL 300 0.5 0.2 0.1 12.7 10 88.9', /Plants take up all the room/],
    ['a short line', 'Cell BC\nCell SURFACE 150 0.1 0.1 1\nCell SOIL 300 0.5 0.2 0.1 12.7 10 88.9', /surface line has 4 numbers, and SWMM needs 5/],
    ['a number below 0', 'Cell BC\nCell SURFACE 150 0.1 0.1 1 5\nCell SOIL -300 0.5 0.2 0.1 12.7 10 88.9', /soil line has -300 where a number that is not below 0 goes/],
    ['a word that is no layer', `${CELL}\nCell ROOF 1 2 3`, /begins with ROOF, which is no kind of control and no layer/],
    ['a curve that the model has not', `${CELL} 0 0 Throttle`, /drain follows the curve Throttle, which the model has not/],
  ];
  it.each(cases)('%s', async (_what, controls, said) => {
    const doc = withLid(controls);
    expect(lidNamed(modelOf(doc), 'Cell')?.problem ?? '').toMatch(said);
    expect(errorsOf(await report(doc))).not.toBe('');
  });

  it('stops at a rain barrel with a void ratio of 0, though the manual says that a barrel does not use it', async () => {
    const barrel = withLid('Barrel RB\nBarrel STORAGE 900 0 0 0\nBarrel DRAIN 1 0.5 0 6', 'Maple_1 Barrel 4 1.5 0 0 20 0');
    const said = lidNamed(modelOf(barrel), 'Barrel')?.problem ?? null;
    expect(said).toBe('Its storage has no voids: the void ratio is more than 0.');
    expect(errorsOf(await report(barrel))).toMatch(/ERROR 185/);
    const mended = done(setLidValue(barrel, 'Barrel', 'STORAGE', 1, '0.75'));
    expect(errorsOf(await report(mended))).toBe('');
  });
});

describe('changing an LID control', () => {
  it('changes one number of a layer, gives a layer that was left out its line, and refuses what SWMM stops at', async () => {
    const doc = withLid('Cell BC\nCell SURFACE 150 0.1 0.1 1 5\nCell SOIL 300 0.5 0.2 0.1 12.7 10 88.9');
    const deeper = done(setLidValue(doc, 'Cell', 'SOIL', 0, '600'));
    expect(rows(deeper, 'LID_CONTROLS')).toEqual(['Cell BC', 'Cell SURFACE 150 0.1 0.1 1 5', 'Cell SOIL 600 0.5 0.2 0.1 12.7 10 88.9']);
    const [was, is] = [did(await report(doc), 'Maple_1', 'Cell'), did(await report(deeper), 'Maple_1', 'Cell')];
    expect(was).toMatch(/^Maple_1 Cell [\d. ]+$/);
    expect(is).not.toBe(was);
    // The storage of a cell can be left out: its first number makes the line, with the rest as a new control has it.
    const stored = done(setLidValue(doc, 'Cell', 'STORAGE', 0, '450'));
    expect(rows(stored, 'LID_CONTROLS')[3]).toBe('Cell STORAGE 450 0.75 12.7 0');
    expect(errorsOf(await report(stored))).toBe('');
    // A number past the end of a line, such as the height at which a drain opens, takes the ones before it along.
    const opened = done(setLidValue(done(setLidValue(stored, 'Cell', 'DRAIN', 0, '2,5')), 'Cell', 'DRAIN', 4, '200'));
    expect(rows(opened, 'LID_CONTROLS')[4]).toBe('Cell DRAIN 2.5 0.5 0 6 200');
    expect(errorsOf(await report(opened))).toBe('');
    expect(problemOf(setLidValue(opened, 'Cell', 'DRAIN', 5, '250'))).toMatch(/opens at 200 and closes at 250/);
    expect(problemOf(setLidValue(doc, 'Cell', 'SOIL', 2, '0.5'))).toMatch(/field capacity of its soil, 0\.5, is not below its porosity, 0\.5/);
    expect(problemOf(setLidValue(doc, 'Cell', 'SOIL', 0, '0'))).toMatch(/needs a soil with a thickness/);
    expect(problemOf(setLidValue(doc, 'Cell', 'SOIL', 0, 'deep'))).toBe('deep is not a number.');
    expect(problemOf(setLidValue(doc, 'Cell', 'SOIL', 0, '-1'))).toBe('It cannot be below 0.');
    expect(setLidValue(doc, 'Cell', 'SOIL', 0, '300')).toBe(doc);
    // A control that was wrong already is mended one number at a time.
    const wrong = withLid('Cell BC\nCell SURFACE 150 0.1 0.1 1 5\nCell SOIL 300 0.5 0.6 0.7 12.7 10 88.9');
    const half = done(setLidValue(wrong, 'Cell', 'SOIL', 2, '0.2'));
    expect(lidNamed(modelOf(half), 'Cell')?.problem).toMatch(/wilting point/);
    const mended = done(setLidValue(half, 'Cell', 'SOIL', 3, '0.1'));
    expect(errorsOf(await report(mended))).toBe('');
  });

  it('follows a new name into the subcatchments, and stays while one of them has it', async () => {
    const doc = withLid(CELL);
    const renamed = done(renameLid(doc, 'Cell', 'Planter'));
    expect(rows(renamed, 'LID_CONTROLS')[0]).toBe('Planter BC');
    expect(rows(renamed, 'LID_USAGE')).toEqual(['Maple_1 Planter 1 200 5 0 50 0']);
    expect(errorsOf(await report(renamed))).toBe('');
    expect(problemOf(renameLid(addLid(doc).doc, 'Cell', 'LID2'))).toBe('Another LID control is called LID2 already.');
    expect(problemOf(renameLid(doc, 'Cell', 'a b'))).toMatch(/one word/);
    expect(problemOf(removeLid(doc, 'Cell'))).toBe('Cell is in Maple_1. Take it out of that first.');
    const free = removeSpot(doc, 0);
    expect(spotsOf(modelOf(free))).toEqual([]);
    const gone = done(removeLid(free, 'Cell'));
    expect(lidsOf(modelOf(gone))).toEqual([]);
    expect(errorsOf(await report(gone))).toBe('');
  });
});

describe('putting a control into subcatchments', () => {
  it('adds a unit that SWMM takes, changes its numbers, and says how much ground it covers', async () => {
    const doc = withLid(CELL);
    const two = done(addSpot(doc, 'Cell', 'Oak_1'));
    expect(rows(two, 'LID_USAGE')).toEqual(['Maple_1 Cell 1 200 5 0 50 0', 'Oak_1 Cell 1 50 5 0 25 0 * * 0']);
    expect(spotsFor(modelOf(two), 'Cell').map((spot) => spot.subcatchment)).toEqual(['Maple_1', 'Oak_1']);
    expect(errorsOf(await report(two))).toBe('');
    const more = done(setSpot(done(setSpot(two, 1, 'units', '4')), 1, 'area', '62,5'));
    expect(rows(more, 'LID_USAGE')[1]).toBe('Oak_1 Cell 4 62.5 5 0 25 0 * * 0');
    const spot = spotsOf(modelOf(more))[1] as never;
    // Oak_1 is 1.2 ha: four units of 62.5 m² are 250 m², a forty-eighth of it.
    expect(coverOf(modelOf(more), spot)).toEqual({ area: 250, part: 250 / 12000 });
    expect(spotValue(spot, 'units')).toBe('4');
    expect(spotValue(spot, 'drain')).toBe('');
    // The first line of the file had eight words: the water of the open ground is its eleventh.
    const rest = done(setSpot(more, 0, 'rest', '30'));
    expect(rows(rest, 'LID_USAGE')[0]).toBe('Maple_1 Cell 1 200 5 0 50 0 * * 30');
    const drained = done(setSpot(rest, 0, 'drain', 'MH2'));
    expect(rows(drained, 'LID_USAGE')[0]).toBe('Maple_1 Cell 1 200 5 0 50 0 * MH2 30');
    const moved = done(setSpot(drained, 1, 'subcatchment', 'Oak_2'));
    expect(rows(moved, 'LID_USAGE')[1]).toBe('Oak_2 Cell 4 62.5 5 0 25 0 * * 0');
    expect(errorsOf(await report(moved))).toBe('');
    expect(problemOf(setSpot(two, 1, 'units', '1.5'))).toBe('The units are counted: 1, 2, 3.');
    expect(problemOf(setSpot(two, 1, 'paved', '120'))).toBe('A percentage is from 0 to 100.');
    expect(problemOf(setSpot(two, 1, 'subcatchment', 'Nowhere'))).toBe('The model has no subcatchment Nowhere.');
  });

  const cases: [string, string, RegExp][] = [
    ['more control than ground', 'Maple_1 Cell 3 4000 5 0 50 0', /cover 12,000 m², and it has 11,000 m² of ground/],
    ['more than all the water of the paving', 'Maple_1 Cell 1 200 5 0 60 0\nMaple_1 Cell 1 200 5 0 50 0', /take 110% of the water of its roofs and paving/],
    ['more than all the water of the open ground', 'Maple_1 Cell 1 200 5 0 10 0 * * 60\nMaple_1 Cell 1 200 5 0 10 0 * * 50', /take 110% of the water of its open ground/],
    ['a control that the model has not', 'Maple_1 Planter 1 200 5 0 50 0', /Maple_1 has the control Planter, which the model has not/],
    ['a subcatchment that the model has not', 'Elm_9 Cell 1 200 5 0 50 0', /Elm_9, which is no subcatchment/],
    ['a short line', 'Maple_1 Cell 1 200 5 0 50', /has 7 words, and SWMM needs 8/],
    ['a percentage over 100', 'Maple_1 Cell 1 200 5 150 50 0', /percentage of Cell in Maple_1 is not from 0 to 100/],
    ['a drain to nowhere', 'Maple_1 Cell 1 200 5 0 50 0 * Nowhere', /goes to Nowhere, which is no node and no subcatchment/],
  ];
  it.each(cases)('SWMM stops at %s', async (_what, usage, said) => {
    const doc = withLid(CELL, usage);
    expect([...spotProblems(modelOf(doc)).values()].join(' ')).toMatch(said);
    expect(errorsOf(await report(doc))).not.toBe('');
  });

  it('refuses a change that covers more than the ground, and says so of a swale without a width', async () => {
    const doc = withLid(CELL);
    expect(problemOf(setSpot(doc, 0, 'area', '12000'))).toMatch(/cover 12,000 m², and it has 11,000 m² of ground/);
    expect(problemOf(setSpot(doc, 0, 'units', '60'))).toMatch(/cover 12,000 m²/);
    const swale = withLid('Swale VS\nSwale SURFACE 300 0 0.2 1 5', 'Maple_1 Swale 1 200 0 0 50 0');
    expect([...spotProblems(modelOf(swale)).values()].join(' ')).toMatch(/swale Swale in Maple_1 needs a width/);
    expect(errorsOf(await report(swale))).not.toBe('');
    expect(errorsOf(await report(done(setSpot(swale, 0, 'width', '3'))))).toBe('');
    // No units is no control: SWMM reads no further on that line.
    const none = withLid(CELL, 'Maple_1 Cell 0 999999 5 0 50 0');
    expect(spotProblems(modelOf(none)).size).toBe(0);
    expect(errorsOf(await report(none))).toBe('');
  });
});
