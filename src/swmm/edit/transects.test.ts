// The cross-sections of channels. The engine is the judge of every reading here: what the page says SWMM stops at, it
// stops at, and a section that the page writes again gives the numbers of the section as it was.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rowsOf } from '../../compare/model';
import { EXAMPLE } from '../app/example';
import { runCore } from '../engine/core';
import { modelOf, parseDoc, writeDoc } from './doc';
import type { Doc } from './doc';
import { fieldsOf } from './fields';
import type { Field } from './fields';
import { addTable, pointsOf, removeTable, renameTable, tablesOf, usesOf } from './named';
import type { Ref } from './objects';
import type { Outcome } from './tables';
import { setBank, setRoughness, setStations, stationsText, strayOf, transectNamed, transectsOf } from './transects';

const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
const report = async (doc: Doc): Promise<string> => (await runCore(writeDoc(doc), new Map(), () => {}, { wasmBinary })).report;
const errorsOf = (text: string): string => (text.match(/ERROR \d+[^\n]*/g) ?? []).join(' | ');
/** A report without the lines that say when it was made. */
const numbers = (text: string): string => text.replace(/^.*(Analysis begun|Analysis ended|Total elapsed).*$/gm, '');
/** The line of a pipe in the report's summary of flows. */
const flowOf = (text: string, pipe: string): string => new RegExp(`^\\s*${pipe}\\s+(CONDUIT|CHANNEL)\\s.*$`, 'm').exec(text.slice(text.indexOf('Link Flow Summary')))?.[0].trim().replace(/\s+/g, ' ') ?? '';
const done = (outcome: Outcome): Doc => {
  if ('problem' in outcome) throw new Error(outcome.problem);
  return outcome;
};
const problemOf = (outcome: Outcome): string => ('problem' in outcome ? outcome.problem : '');

/**
 * The example with its last pipe, from the pond's manhole to the creek, as a ditch with this transect, and another pipe
 * with another transect where one is named. The transects stand before the shapes, or at the end of the file.
 */
function withDitch(lines: string, other = '', last = false): Doc {
  let text = EXAMPLE.replace(/^(P11\s+)CIRCULAR\s+0\.600(\s)/m, '$1IRREGULAR    Ditch$2');
  if (other !== '') text = text.replace(/^(P9\s+)CIRCULAR\s+0\.525(\s)/m, `$1IRREGULAR    ${other}$2`);
  if (text === EXAMPLE || !text.includes('\n[XSECTIONS]\n')) throw new Error('The example has no pipe P11 as the test knows it.');
  return parseDoc(last ? `${text}\n[TRANSECTS]\n${lines}\n` : text.replace('\n[XSECTIONS]\n', `\n[TRANSECTS]\n${lines}\n\n[XSECTIONS]\n`));
}
const DITCH = 'NC 0.06 0.05 0.03\nX1 Ditch 6 2 8 0 0 0 0 0\nGR 2 0 1 2 0 4 0 6 1 8\nGR 2 10';
const SMALL = 'X1 Small 4 0 3 0 0 0 0 0\nGR 1.2 0 0 1 0 2 1.2 3';
const P11: Ref = { kind: 'conduit', id: 'P11' };
const fields = (doc: Doc, ref: Ref = P11): Field[] => fieldsOf(doc, ref).flatMap((group) => group.fields);
const field = (doc: Doc, label: string): Field => {
  const found = fields(doc).find((one) => one.label === label);
  if (!found) throw new Error(`The form has no field ${label}: ${fields(doc).map((one) => one.label).join(', ')}`);
  return found;
};
const shapeRow = (doc: Doc, pipe = 'P11'): string => rowsOf(modelOf(doc), 'XSECTIONS').find((row) => row[0] === pipe)?.slice(0, 3).join(' ') ?? '';

describe('reading the transects of a file', () => {
  it('reads the roughness, the banks and the ground, and SWMM runs the ditch', async () => {
    const doc = withDitch(DITCH);
    const [ditch] = transectsOf(modelOf(doc));
    expect(ditch).toEqual({ name: 'Ditch', rough: ['0.06', '0.05', '0.03'], banks: ['2', '8'], factors: ['0', '0', '0'], points: [['0', '2'], ['2', '1'], ['4', '0'], ['6', '0'], ['8', '1'], ['10', '2']], problem: null });
    expect(strayOf(modelOf(doc))).toEqual([]);
    expect(stationsText(ditch as never)).toBe('0  2\n2  1\n4  0\n6  0\n8  1\n10  2');
    const text = await report(doc);
    expect(errorsOf(text)).toBe('');
    expect(flowOf(text, 'P11')).toMatch(/^P11 CHANNEL /);
  });

  it('writes the section again without a number of the run changing', async () => {
    const doc = withDitch(`; surveyed below the pond\n${DITCH}\n;\nNC 0 0 0.04\n${SMALL}`, 'Small');
    expect(transectNamed(modelOf(doc), 'Small')?.rough).toEqual(['0.06', '0.05', '0.04']);
    // A change and the change back leave the section in the page's own lines, every transect with its NC line.
    const again = done(setRoughness(done(setRoughness(doc, 'Ditch', 2, '0.05')), 'Ditch', 2, '0.03'));
    const lines = writeDoc(again).split('\n');
    const from = lines.indexOf('[TRANSECTS]');
    expect(lines.slice(from + 1, from + 11).map((line) => line.replace(/\s+/g, ' ').trim())).toEqual([
      ';;Transect data in the HEC-2 format', ';', '; surveyed below the pond', 'NC 0.06 0.05 0.03', 'X1 Ditch 6 2 8 0.0 0.0 0 0 0', 'GR 2 0 1 2 0 4 0 6 1 8', 'GR 2 10',
      ';', 'NC 0.06 0.05 0.04', 'X1 Small 4 0 3 0.0 0.0 0 0 0',
    ]);
    expect(transectsOf(modelOf(again))).toEqual(transectsOf(modelOf(doc)));
    const [before, after] = [await report(doc), await report(again)];
    expect(errorsOf(before)).toBe('');
    expect(numbers(after)).toBe(numbers(before));
    // And the roughness is in the numbers of the run: a rougher channel is another flow.
    const rough = await report(done(setRoughness(doc, 'Ditch', 2, '0.09')));
    expect(flowOf(rough, 'P11')).not.toBe(flowOf(before, 'P11'));
  });

  it('has the factors where SWMM reads them, which is one word before where its manual puts them', async () => {
    // Stations multiplied by two are the ditch typed twice as wide, banks and all. The manual's layout would make this 2 the meander factor.
    const factor = withDitch('NC 0.06 0.05 0.03\nX1 Ditch 6 2 8 0 0 0 2 0\nGR 2 0 1 2 0 4 0 6 1 8 2 10');
    const typed = withDitch('NC 0.06 0.05 0.03\nX1 Ditch 6 4 16 0 0 0 0 0\nGR 2 0 1 4 0 8 0 12 1 16 2 20');
    expect(transectNamed(modelOf(factor), 'Ditch')?.factors).toEqual(['0', '2', '0']);
    const [a, b, plain] = [await report(factor), await report(typed), await report(withDitch(DITCH))];
    expect(errorsOf(a)).toBe('');
    expect(flowOf(a, 'P11')).toBe(flowOf(b, 'P11'));
    expect(flowOf(a, 'P11')).not.toBe(flowOf(plain, 'P11'));
    // What is added to the elevations moves the ground up and changes nothing of its shape.
    const lifted = withDitch('NC 0.06 0.05 0.03\nX1 Ditch 6 2 8 0 0 0 0 5\nGR 2 0 1 2 0 4 0 6 1 8 2 10');
    expect(transectNamed(modelOf(lifted), 'Ditch')?.factors).toEqual(['0', '0', '5']);
    expect(flowOf(await report(lifted), 'P11')).toBe(flowOf(plain, 'P11'));
  });

  it('knows that SWMM carries the roughness of a meandering channel on to an NC line of zeros', async () => {
    // The first ditch is 1.44 times as long as its banks, so SWMM works with 0.03 times the root of that, and keeps it.
    const lines = (second: string): string => `NC 0.06 0.05 0.03\nX1 Ditch 6 2 8 0 0 1.44 0 0\nGR 2 0 1 2 0 4 0 6 1 8 2 10\n${second}\n${SMALL}`;
    const carried = withDitch(lines('NC 0 0 0'), 'Small');
    const kept = String(0.03 * Math.sqrt(1.44));
    expect(transectNamed(modelOf(carried), 'Ditch')?.rough).toEqual(['0.06', '0.05', '0.03']);
    expect(transectNamed(modelOf(carried), 'Small')?.rough).toEqual(['0.06', '0.05', kept]);
    const [asRead, asFile, asManual] = [await report(withDitch(lines(`NC 0.06 0.05 ${kept}`), 'Small')), await report(carried), await report(withDitch(lines('NC 0.06 0.05 0.03'), 'Small'))];
    expect(errorsOf(asFile)).toBe('');
    expect(flowOf(asFile, 'P9')).toBe(flowOf(asRead, 'P9'));
    expect(flowOf(asFile, 'P9')).not.toBe(flowOf(asManual, 'P9'));
    // Written again by the page, the run is the same to the last digit.
    const again = done(setBank(done(setBank(carried, 'Small', 1, '2')), 'Small', 1, '3'));
    expect(numbers(await report(again))).toBe(numbers(asFile));
  });
});

describe('what SWMM stops at in a transect', () => {
  const cases: [string, string, RegExp][] = [
    ['one station', 'NC 0.06 0.05 0.03\nX1 Ditch 1 0 0 0 0 0 0 0\nGR 2 0', /fewer than two stations/],
    ['stations that go back', 'NC 0.06 0.05 0.03\nX1 Ditch 4 0 6 0 0 0 0 0\nGR 2 0 0 3 0 2 2 6', /Station 3 is at 2, before the 3 of the one at its left/],
    ['no roughness', 'NC 0 0 0\nX1 Ditch 4 0 6 0 0 0 0 0\nGR 2 0 0 2 0 4 2 6', /no roughness/],
    ['banks that cross', 'NC 0.06 0.05 0.03\nX1 Ditch 4 5 1 0 0 0 0 0\nGR 2 0 0 2 0 4 2 6', /left bank ends at 5, after the right bank begins at 1/],
    ['flat ground', 'NC 0.06 0.05 0.03\nX1 Ditch 3 0 4 0 0 0 0 0\nGR 1 0 1 2 1 4', /no depth/],
    ['a short X1 line', 'NC 0.06 0.05 0.03\nX1 Ditch 4 0 6 0 0 0 0\nGR 2 0 0 2 0 4 2 6', /fewer than ten words/],
    ['a word for a number', 'NC 0.06 0.05 0.03\nX1 Ditch 4 0 6 0 0 0 0 0\nGR 2 0 0 two 0 4 2 6', /two where a number goes/],
    ['an odd count on a GR line', 'NC 0.06 0.05 0.03\nX1 Ditch 4 0 6 0 0 0 0 0\nGR 2 0 0 2 0 4 2', /odd count/],
    ['a name twice', `NC 0.06 0.05 0.03\nX1 Ditch 4 0 6 0 0 0 0 0\nGR 2 0 0 2 0 4 2 6\nNC 0.06 0.05 0.03\nX1 Ditch 4 0 6 0 0 0 0 0\nGR 2 0 0 2 0 4 2 6`, /Another transect has the name Ditch/],
    ['an NC line before its ground', 'NC 0.06 0.05 0.03\nX1 Ditch 4 0 6 0 0 0 0 0\nNC 0.06 0.05 0.03\nGR 2 0 0 2 0 4 2 6', /An NC line stands between its X1 line and a GR line/],
    ['no NC line before the next one', `NC 0.06 0.05 0.03\nX1 Ditch 4 0 6 0 0 0 0 0\nGR 2 0 0 2 0 4 2 6\n${SMALL}`, /No NC line stands between it and Small/],
  ];
  it.each(cases)('%s', async (_what, lines, said) => {
    const doc = withDitch(lines);
    const problems = transectsOf(modelOf(doc)).map((one) => one.problem ?? '').join(' ');
    expect(problems).toMatch(said);
    expect(errorsOf(await report(doc))).not.toBe('');
    expect(tablesOf(modelOf(doc)).filter((table) => table.kind === 'transect').map((table) => table.name)).toContain('Ditch');
  });

  it('are no numbers that SWMM reads up to a letter beyond ASCII, unless that is another number', async () => {
    const lines = (word: string): string => `NC 0.06 0.05 0.03\nX1 Ditch 4 0 6 0 0 0 0 0\nGR 2 0 ${word} 2 0 4 2 6`;
    for (const [word, problem, elevation] of [['0.5°', null, 0.5], ['−1', 'One of its GR lines has −1 where a number goes.', 0]] as const) {
      const doc = withDitch(lines(word));
      expect(errorsOf(await report(doc))).toBe('');
      const flow = flowOf(await report(withDitch(lines(String(elevation)))), 'P11');
      expect([flow !== '', flowOf(await report(doc), 'P11')]).toEqual([true, flow]);
      expect(transectNamed(modelOf(doc), 'Ditch')?.problem).toBe(problem);
      expect(pointsOf(modelOf(doc), { kind: 'transect', name: 'Ditch', type: '' })[1]).toEqual({ x: 2, y: elevation });
    }
  });

  it('says so of lines that are no part of a transect, and leaves such a section alone', async () => {
    const doc = withDitch(`${DITCH}\nXX 1 2 3`);
    expect(strayOf(modelOf(doc))).toEqual(['XX 1 2 3: SWMM knows NC, X1 and GR lines here.']);
    expect(errorsOf(await report(doc))).not.toBe('');
    expect(problemOf(setRoughness(doc, 'Ditch', 2, '0.04'))).toMatch(/a line that the page cannot read, so it leaves them alone/);
  });

  it('stops at a file that ends with its transects, and the page moves them up with the first change', async () => {
    const doc = withDitch(`${DITCH}\nNC 0.06 0.05 0.03\n${SMALL}`, '', true);
    // SWMM finishes a transect at the next NC line, and the last one at the next section: here there is none.
    expect(transectsOf(modelOf(doc)).map((one) => one.problem)).toEqual([null, expect.stringMatching(/file ends with its transects/)]);
    const used = parseDoc(writeDoc(doc).replace('IRREGULAR    Ditch', 'IRREGULAR    Small'));
    expect(errorsOf(await report(used))).toMatch(/ERROR 11[39]/);
    const moved = done(setRoughness(used, 'Small', 2, '0.035'));
    expect(transectsOf(modelOf(moved)).map((one) => one.problem)).toEqual([null, null]);
    expect(moved.parts.at(-1)?.name).not.toBe('TRANSECTS');
    expect(errorsOf(await report(moved))).toBe('');
    // A new one in a file that has no other section after its place does not end the file either.
    const bare = parseDoc('[OPTIONS]\nFLOW_UNITS LPS\n\n[JUNCTIONS]\nA 1 1\n');
    const added = addTable(bare, 'transect');
    expect(added.doc.parts.map((part) => part.name)).toEqual([null, 'OPTIONS', 'TRANSECTS', 'JUNCTIONS']);
    expect(transectsOf(modelOf(added.doc)).map((one) => one.problem)).toEqual([null]);
  });

  it('lets a transect that is wrong in two ways be mended one field at a time', async () => {
    const doc = withDitch('NC 0 0 0\nX1 Ditch 4 5 1 0 0 0 0 0\nGR 2 0 0 2 0 4 2 6');
    const rough = done(setRoughness(doc, 'Ditch', 2, '0.03'));
    expect(transectNamed(modelOf(rough), 'Ditch')?.problem).toMatch(/left bank ends at 5/);
    const mended = done(setBank(rough, 'Ditch', 1, '6'));
    expect(transectNamed(modelOf(mended), 'Ditch')?.problem).toBeNull();
    expect(errorsOf(await report(mended))).toBe('');
  });
});

describe('changing a transect', () => {
  it('takes the ground as it is pasted from a spreadsheet, and refuses what SWMM would stop at', async () => {
    const doc = withDitch(DITCH);
    const pasted = done(setStations(doc, 'Ditch', '0\t2,5\n3\t0,5\n\n5\t0,5\n8\t2,5\n'));
    expect(transectNamed(modelOf(pasted), 'Ditch')?.points).toEqual([['0', '2.5'], ['3', '0.5'], ['5', '0.5'], ['8', '2.5']]);
    expect(pointsOf(modelOf(pasted), { kind: 'transect', name: 'Ditch', type: '' })).toEqual([{ x: 0, y: 2.5 }, { x: 3, y: 0.5 }, { x: 5, y: 0.5 }, { x: 8, y: 2.5 }]);
    const text = await report(pasted);
    expect(errorsOf(text)).toBe('');
    expect(flowOf(text, 'P11')).not.toBe(flowOf(await report(doc), 'P11'));
    expect(problemOf(setStations(doc, 'Ditch', '0 2\n3 0\n2 0\n8 2'))).toMatch(/Station 3 is at 2, before the 3/);
    expect(problemOf(setStations(doc, 'Ditch', '0 2\n3'))).toBe('Line 2 has one number. Each line is the station, then the elevation.');
    expect(problemOf(setStations(doc, 'Ditch', '0 2\n3 deep'))).toBe('Line 2: deep is not a number.');
    expect(problemOf(setStations(doc, 'Ditch', '0 2'))).toMatch(/fewer than two stations/);
    expect(problemOf(setStations(doc, 'Ditch', '0 2\n3 2'))).toMatch(/no depth/);
    expect(problemOf(setBank(doc, 'Ditch', 0, '9'))).toMatch(/left bank ends at 9, after the right bank begins at 8/);
    expect(problemOf(setRoughness(doc, 'Ditch', 2, '0'))).toBe('Manning\'s n is more than 0.');
    expect(problemOf(setRoughness(doc, 'Ditch', 0, 'rough'))).toBe('rough is not a number.');
    expect(setRoughness(doc, 'Ditch', 2, '0.03')).toBe(doc);
  });

  it('is a table like the others: used by a pipe, renamed with it, and not removed while it is used', async () => {
    const doc = withDitch(`${DITCH}\nNC 0.06 0.05 0.03\n${SMALL}`);
    expect(tablesOf(modelOf(doc)).filter((table) => table.kind === 'transect')).toEqual([{ kind: 'transect', name: 'Ditch', type: '' }, { kind: 'transect', name: 'Small', type: '' }]);
    expect(usesOf(doc, 'transect', 'Ditch')).toEqual(['the shape of P11']);
    expect(usesOf(doc, 'transect', 'Small')).toEqual([]);
    const renamed = done(renameTable(doc, 'transect', 'Ditch', 'Outlet_ditch'));
    expect(shapeRow(renamed)).toBe('P11 IRREGULAR Outlet_ditch');
    expect(transectsOf(modelOf(renamed)).map((one) => one.name)).toEqual(['Outlet_ditch', 'Small']);
    expect(errorsOf(await report(renamed))).toBe('');
    expect(problemOf(renameTable(doc, 'transect', 'Ditch', 'Small'))).toBe('Another transect is called Small already.');
    expect(problemOf(removeTable(doc, 'transect', 'Ditch'))).toBe('Ditch is the shape of P11. Give that another transect first.');
    const fewer = done(removeTable(doc, 'transect', 'Small'));
    expect(transectsOf(modelOf(fewer)).map((one) => one.name)).toEqual(['Ditch']);
    expect(errorsOf(await report(fewer))).toBe('');
    // A new one is a ditch that SWMM takes as it stands, in the units of the model.
    const added = addTable(fewer, 'transect');
    expect(added.name).toBe('Transect2');
    expect(transectNamed(modelOf(added.doc), 'Transect2')).toMatchObject({ rough: ['0.05', '0.05', '0.03'], banks: ['0', '8'], points: [['0', '1.5'], ['3', '0'], ['5', '0'], ['8', '1.5']], problem: null });
    const used = done(field(added.doc, 'Transect').set(added.doc, 'Transect2'));
    expect(shapeRow(used)).toBe('P11 IRREGULAR Transect2');
    expect(errorsOf(await report(used))).toBe('');
  });
});

describe('the shape of a pipe', () => {
  it('becomes a ditch of its own where the model has no transect, and picks from the transects where it has some', async () => {
    const doc = parseDoc(EXAMPLE);
    expect(field(doc, 'Shape').choices?.map(([value]) => value)).toContain('IRREGULAR');
    const ditch = done(field(doc, 'Shape').set(doc, 'IRREGULAR'));
    expect(shapeRow(ditch)).toBe('P11 IRREGULAR Transect1');
    expect(transectsOf(modelOf(ditch)).map((one) => one.name)).toEqual(['Transect1']);
    expect(field(ditch, 'Transect')).toMatchObject({ type: 'choice', value: 'Transect1', choices: [['Transect1', 'Transect1']] });
    const text = await report(ditch);
    expect(errorsOf(text)).toBe('');
    expect(flowOf(text, 'P11')).toMatch(/^P11 CHANNEL /);
    // Another pipe takes the transect that there is, and makes no second one.
    const P10: Ref = { kind: 'conduit', id: 'P10' };
    const shape = fields(ditch, P10).find((one) => one.label === 'Shape') as Field;
    const both = done(shape.set(ditch, 'IRREGULAR'));
    expect(shapeRow(both, 'P10')).toBe('P10 IRREGULAR Transect1');
    expect(transectsOf(modelOf(both))).toHaveLength(1);
    expect(usesOf(both, 'transect', 'Transect1')).toEqual(['the shape of P10', 'the shape of P11']);
    // Round again, the name of the transect is no height, and SWMM runs.
    const round = done(field(ditch, 'Shape').set(ditch, 'CIRCULAR'));
    expect(shapeRow(round)).toBe('P11 CIRCULAR 1');
    expect(errorsOf(await report(round))).toBe('');
    // A name that the model has not is shown as it is.
    const lost = withDitch(`NC 0.06 0.05 0.03\n${SMALL}`);
    expect(field(lost, 'Transect')).toMatchObject({ type: 'choice', value: 'Ditch', choices: [['Ditch', 'Ditch, which the model has not'], ['Small', 'Small']] });
  });
});
