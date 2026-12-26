// The builder, checked by the engine itself: what it writes has to be a model that SWMM runs.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { key, parseModel, rowsOf } from '../../compare/model';
import { EXAMPLE } from '../app/example';
import { runCore } from '../engine/core';
import { withAllResults } from '../engine/run';
import { readOutput } from '../results/read';
import { readReport } from '../results/report';
import { blank } from './blank';
import { addRows, below, changeRows, modelOf, parseDoc, setTitle, swapRows, titleOf, writeDoc } from './doc';
import type { Doc } from './doc';
import { setEvaporationKind } from './evaporation';
import { factsOf, fieldsOf, modelFields } from './fields';
import type { Field } from './fields';
import { seriesFor } from './named';
import { addArea, addGage, addLink, addNode, find, measure, nameProblem, namesOf, newName, place, remove, removeMany, rename, reverse, rowOf, setCell, troubleOf } from './objects';
import type { Kind, Ref } from './objects';
import { curveOf, seriesOf, setCurve, setSeries } from './tables';

const fixtures = new URL('../engine/fixtures/', import.meta.url);
const models = readdirSync(fixtures).filter((name) => name.endsWith('.inp')).map((name) => ({ name, text: readFileSync(new URL(name, fixtures), 'utf8') }));
const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
const run = async (doc: Doc) => {
  const result = await runCore(withAllResults(writeDoc(doc)), new Map(), () => {}, { wasmBinary });
  return { result, report: readReport(result.report) };
};
const must = (outcome: Doc | { problem: string }): Doc => {
  if ('problem' in outcome) throw new Error(outcome.problem);
  return outcome;
};
const field = (doc: Doc, ref: Ref, label: string): Field => {
  const found = fieldsOf(doc, ref).flatMap(({ fields }) => fields).find((own) => own.label === label);
  if (!found) throw new Error(`${ref.id} has no field ${label}`);
  return found;
};
const set = (doc: Doc, ref: Ref, label: string, value: string): Doc => must(field(doc, ref, label).set(doc, value));
const changed = (before: Doc, after: Doc): string[] => {
  const old = new Set(writeDoc(before).split('\n'));
  return writeDoc(after).split('\n').filter((line) => !old.has(line));
};

describe('the text of a model', () => {
  it.each([{ name: 'the example', text: EXAMPLE }, ...models])('comes back as it went in: $name', ({ text }) => {
    const doc = parseDoc(text);
    expect(writeDoc(doc)).toBe(text);
    expect(modelOf(doc)).toEqual(parseModel(text));
  });

  it('keeps every other line when one number changes', () => {
    const doc = parseDoc(EXAMPLE);
    const next = setCell(doc, 'XSECTIONS', 'p3', 2, '0.6');
    expect(changed(doc, next)).toHaveLength(1);
    expect(rowOf(modelOf(next), 'XSECTIONS', 'P3')).toEqual(['P3', 'CIRCULAR', '0.6', '0', '0', '0', '1']);
    expect(writeDoc(next).split('\n')).toHaveLength(EXAMPLE.split('\n').length);
    expect(setCell(doc, 'XSECTIONS', 'P3', 2, '0.525')).toBe(doc);
  });

  it('keeps the note that stands after a row and takes out the one above a row that goes', () => {
    const doc = parseDoc('[JUNCTIONS]\n;the corner of Elm\nJ1  10  2 ; surveyed\nJ2  9  2\n');
    expect(writeDoc(setCell(doc, 'JUNCTIONS', 'J1', 1, '10.5'))).toContain('; surveyed');
    expect(writeDoc(changeRows(doc, 'JUNCTIONS', (row) => (row[0] === 'J1' ? null : undefined)))).toBe('[JUNCTIONS]\nJ2  9  2\n');
  });

  it('puts rows above and below a row that stays as it is written, and hands its note and its comment on to one that takes its place', () => {
    const doc = parseDoc('[JUNCTIONS]\nJ0  8  2\n;the corner of Elm\nJ1  10  2 ; surveyed\nJ2  9  2\n');
    const at = (rows: (row: readonly string[]) => (readonly string[])[]) => writeDoc(swapRows(doc, 'JUNCTIONS', (row) => (row[0] === 'J1' ? rows(row) : undefined))).split('\n').map((line) => line.replace(/ +/g, ' '));
    expect(at((row) => [['A', '1'], row, ['B', '1']])).toEqual(['[JUNCTIONS]', 'J0 8 2', 'A 1', ';the corner of Elm', 'J1 10 2 ; surveyed', 'B 1', 'J2 9 2', '']);
    expect(at(() => [['A', '1'], ['B', '1']])).toEqual(['[JUNCTIONS]', 'J0 8 2', ';the corner of Elm', 'A 1 ; surveyed', 'B 1', 'J2 9 2', '']);
    expect(at(() => [])).toEqual(['[JUNCTIONS]', 'J0 8 2', 'J2 9 2', '']);
    expect(swapRows(doc, 'JUNCTIONS', (row) => [[...row]])).toBe(doc);
  });

  it('moves a section below another one that it stands above, with the empty lines between them', () => {
    const doc = parseDoc('[TITLE]\na\n[HYDROGRAPHS]\nA G\n[RAINGAGES]\nG x\n');
    expect(writeDoc(below(doc, 'HYDROGRAPHS', 'RAINGAGES'))).toBe('[TITLE]\na\n[RAINGAGES]\nG x\n\n[HYDROGRAPHS]\nA G\n');
    expect(below(doc, 'RAINGAGES', 'HYDROGRAPHS')).toBe(doc);
    expect(below(doc, 'HYDROGRAPHS', 'JUNCTIONS')).toBe(doc);
  });

  it('starts a section where EPA puts it, after an empty line', () => {
    const doc = addRows(parseDoc('[OPTIONS]\nFLOW_UNITS LPS\n[COORDINATES]\nJ1 0 0\n'), 'JUNCTIONS', [['J1', '10', '2']]);
    expect(writeDoc(doc)).toMatch(/FLOW_UNITS LPS\n\n\[JUNCTIONS\]\n;;Name.*\nJ1 +10 +2\n\n\[COORDINATES\]/);
  });

  it('reads and writes the title', () => {
    expect(titleOf(parseDoc(EXAMPLE))).toBe('Maple Court, a made-up subdivision');
    expect(writeDoc(setTitle(parseDoc(EXAMPLE), 'Elm Street'))).toContain('[TITLE]\nElm Street\nSewers sized');
    expect(writeDoc(setTitle(parseDoc('[OPTIONS]\n'), '[Elm]'))).toBe('[TITLE]\nElm]\n\n[OPTIONS]\n');
  });
});

describe('building a model', () => {
  it('goes from an empty map to a model that SWMM runs', async () => {
    let doc = parseDoc(blank(true));
    expect(troubleOf(modelOf(doc))[0]).toMatch(/no nodes yet/);
    const made: string[] = [];
    for (const at of [{ x: 100, y: 400 }, { x: 200, y: 400 }, { x: 300, y: 400 }]) {
      const node = addNode(doc, 'junction', at, made.at(-1));
      doc = node.doc;
      made.push(node.id);
    }
    expect(made).toEqual(['J1', 'J2', 'J3']);
    expect(troubleOf(modelOf(doc))[0]).toMatch(/no outfall/);
    const out = addNode(doc, 'outfall', { x: 400, y: 380 }, 'J3');
    doc = out.doc;
    [['J1', 10], ['J2', 9.5], ['J3', 9], [out.id, 8.5]].forEach(([id, elevation]) => {
      doc = set(doc, find(modelOf(doc), 'node', id as string) as Ref, 'Invert elevation', String(elevation));
    });
    for (const [from, to] of [['J1', 'J2'], ['J2', 'J3'], ['J3', out.id]] as const) doc = addLink(doc, 'conduit', from, to, 100).doc;
    expect(namesOf(modelOf(doc), 'link')).toEqual(['C1', 'C2', 'C3']);
    const area = addArea(doc, [{ x: 50, y: 410 }, { x: 150, y: 410 }, { x: 150, y: 510 }, { x: 50, y: 510 }], true);
    doc = area.doc;
    expect(area.rain).toEqual({ gage: 'Gauge', series: 'Storm', madeUp: true });
    expect(rowOf(modelOf(doc), 'SUBCATCHMENTS', area.id)).toEqual(['S1', 'Gauge', 'J1', '1', '25', '100', '0.5', '0']);
    expect(troubleOf(modelOf(doc))).toEqual([]);
    const { result, report } = await run(doc);
    expect(report.errors).toEqual([]);
    expect(result.ok).toBe(true);
    const output = readOutput(result.output as ArrayBuffer);
    expect([output.nodes.length, output.links.length, output.subcatchments.length]).toEqual([4, 3, 1]);
    expect(Math.max(...output.series('node', 3, 'totalInflow'))).toBeGreaterThan(10);
    expect(factsOf(doc, { kind: 'conduit', id: 'C1' })).toEqual([['Slope', '0.5%'], ['Carries, just full', '68.4 L/s']]);
  }, 60_000);

  it('builds in feet as well, with every kind of link', async () => {
    let doc = parseDoc(blank(false));
    const ids: string[] = [];
    for (const [kind, x] of [['junction', 0], ['storage', 400], ['junction', 800], ['outfall', 1200]] as const) {
      const node = addNode(doc, kind, { x, y: 0 });
      doc = set(node.doc, { kind, id: node.id }, 'Invert elevation', String(100 - x / 100));
      ids.push(node.id);
    }
    const [a, pond, b, out] = ids as [string, string, string, string];
    doc = addLink(doc, 'conduit', a, pond).doc;
    for (const kind of ['orifice', 'weir', 'outlet'] as const) doc = addLink(doc, kind, pond, b).doc;
    doc = addLink(doc, 'conduit', b, out).doc;
    // A pump without a curve has to be the only way out of its node.
    const well = addNode(doc, 'junction', { x: -400, y: 0 }, a);
    doc = addLink(well.doc, 'pump', well.id, a).doc;
    doc = set(doc, { kind: 'weir', id: 'W1' }, 'Crest above the node', '4');
    doc = set(doc, { kind: 'pump', id: 'Pump1' }, 'At the start it is', 'OFF');
    doc = set(doc, { kind: 'junction', id: a }, 'Steady inflow', '2');
    const { result, report } = await run(doc);
    expect(report.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(rowsOf(modelOf(doc), 'DWF')).toEqual([[a, 'FLOW', '2']]);
    expect(rowsOf(modelOf(set(doc, { kind: 'junction', id: a }, 'Steady inflow', '')), 'DWF')).toEqual([]);
  }, 60_000);

  it('names the next part after the last one', () => {
    const model = parseModel(EXAMPLE);
    expect([newName(model, 'junction'), newName(model, 'conduit'), newName(model, 'subcatchment'), newName(model, 'outfall'), newName(model, 'weir')]).toEqual(['MH12', 'P12', 'Birch_3', 'Out1', 'W2']);
  });

  it('gives a second gauge the rain of the first', () => {
    const { doc, id } = addGage(parseDoc(EXAMPLE), { x: 10, y: 20 });
    expect(rowOf(modelOf(doc), 'RAINGAGES', id)).toEqual(['Gauge1', 'INTENSITY', '0:10', '1.0', 'TIMESERIES', 'Storm']);
    expect(rowOf(modelOf(doc), 'SYMBOLS', id)).toEqual(['Gauge1', '10', '20']);
  });

  it('gives the first gauge a series that nothing else uses, or a storm, and says which', async () => {
    // Two pipes and an outfall, and a series that the evaporation follows: SWMM stops when a gauge reads that.
    let doc = parseDoc(blank(true));
    for (const x of [0, 100]) doc = addNode(doc, 'junction', { x, y: 0 }).doc;
    doc = addNode(doc, 'outfall', { x: 200, y: 0 }).doc;
    for (const [from, to] of [['J1', 'J2'], ['J2', 'Out1']] as const) doc = addLink(doc, 'conduit', from, to, 100).doc;
    const follows = setEvaporationKind(doc, 'TIMESERIES') as Doc;
    expect(rowsOf(modelOf(follows), 'TIMESERIES').map(([name]) => name)).toEqual(['Evaporation']);
    const free = (now: Doc): string | undefined => seriesFor(now, 'rain')[0];
    expect(free(follows)).toBeUndefined();
    const field = [{ x: 0, y: 10 }, { x: 100, y: 10 }, { x: 100, y: 110 }, { x: 0, y: 110 }];
    const area = addArea(follows, field, true, 3, free(follows));
    expect(area.rain).toEqual({ gage: 'Gauge', series: 'Storm', madeUp: true });
    expect((await run(area.doc)).report.errors).toEqual([]);
    // The series of the evaporation as the rain is what SWMM stops at.
    expect((await run(setCell(area.doc, 'RAINGAGES', 'Gauge', 5, 'Evaporation'))).report.errors.join()).toContain('ERROR 158');
    // A series that is there for the taking is the rain, and the page says that this is what it took.
    const mine = parseDoc(writeDoc(follows).replace('[TIMESERIES]', '[TIMESERIES]\nMine 0:00 20\nMine 1:00 0'));
    const gauge = addGage(mine, { x: 1, y: 2 }, 3, free(mine));
    expect(gauge.rain).toEqual({ gage: 'Gauge', series: 'Mine', madeUp: false });
    expect(rowOf(modelOf(gauge.doc), 'RAINGAGES', 'Gauge')?.at(-1)).toBe('Mine');
  });
});

describe('changing a model', () => {
  const example = parseDoc(EXAMPLE);

  it('renames a node everywhere the file names it', async () => {
    const ref = find(modelOf(example), 'node', 'mh4') as Ref;
    expect(nameProblem(modelOf(example), ref, 'MH5')).toMatch(/already a junction named MH5/);
    expect(nameProblem(modelOf(example), ref, 'two words')).toMatch(/no blanks/);
    expect(nameProblem(modelOf(example), ref, 'mh4')).toBeNull();
    const doc = rename(example, ref, 'Elm_and_Oak');
    expect(writeDoc(doc)).not.toMatch(/\bMH4\b/);
    expect(changed(example, doc)).toHaveLength(6);
    const { report } = await run(doc);
    expect(report.errors).toEqual([]);
    expect(report.nodeFlooding?.map(({ id }) => id).sort()).toEqual(['MH1', 'MH2', 'MH5']);
  }, 60_000);

  it('renames in the control rules, and only whole names', () => {
    const doc = parseDoc('[JUNCTIONS]\nJ1 0 2\nJ10 0 2\n[PUMPS]\nP1 J1 J10 * ON\n[CONTROLS]\nRULE R1\nIF NODE J1 DEPTH > 2 ; J1 is the wet well\nAND NODE J10 DEPTH < 1\nTHEN PUMP P1 STATUS = ON\n');
    const text = writeDoc(rename(rename(doc, { kind: 'junction', id: 'J1' }, 'Well'), { kind: 'pump', id: 'P1' }, 'Main'));
    expect(text).toContain('IF NODE Well DEPTH > 2 ; J1 is the wet well\nAND NODE J10 DEPTH < 1\nTHEN PUMP Main STATUS = ON');
    expect(text).toMatch(/Main +Well +J10/);
  });

  it('renames behind a keyword with more letters and a name in quotes, as SWMM reads both', () => {
    const doc = parseDoc('[JUNCTIONS]\nJ1 0 2\nJ2 0 2\n[PUMPS]\nP1 J1 J2 * ON\n[CONTROLS]\nVARIABLE Node_J1 = NODES J1 DEPTH\nRULE J1\nIF Node_J1 > 2\nAND node "j1" HEAD > NODE J1 HEAD ; NODE J1\nTHEN PUMPS "P1" STATUS = ON\n');
    const text = writeDoc(rename(rename(doc, { kind: 'junction', id: 'J1' }, 'Well$&'), { kind: 'pump', id: 'P1' }, '2nd'));
    expect(text).toContain('VARIABLE Node_J1 = NODES Well$& DEPTH\nRULE J1\nIF Node_J1 > 2\nAND node Well$& HEAD > NODE Well$& HEAD ; NODE J1\nTHEN PUMPS 2nd STATUS = ON\n');
  });

  it('takes the pipes of a node with it and says which subcatchments are left dry', () => {
    const { doc, also, left } = remove(example, { kind: 'junction', id: 'MH4' });
    expect(also.map(({ id }) => id)).toEqual(['P3', 'P4', 'P6']);
    expect(left).toEqual(['Birch_1']);
    const model = modelOf(doc);
    expect(namesOf(model, 'link')).not.toContain('P3');
    expect(rowsOf(model, 'XSECTIONS').map(([id]) => id)).not.toContain('P4');
    expect(rowsOf(model, 'COORDINATES').map(([id]) => id)).not.toContain('MH4');
    expect(troubleOf(model)).toEqual(['Birch_1 drains to nothing. Give it an outlet.']);
    const area = remove(example, { kind: 'subcatchment', id: 'Park' }).doc;
    for (const section of ['SUBCATCHMENTS', 'SUBAREAS', 'INFILTRATION', 'POLYGONS'] as const) expect(rowsOf(modelOf(area), section).some(([id]) => id === 'Park')).toBe(false);
    expect(remove(example, { kind: 'gage', id: 'Gauge' }).left).toHaveLength(10);
  });

  it('takes several parts out at once, as one by one would', () => {
    const refs: Ref[] = [{ kind: 'junction', id: 'MH4' }, { kind: 'conduit', id: 'p9' }, { kind: 'subcatchment', id: 'Park' }, { kind: 'junction', id: 'MH1' }];
    const many = removeMany(example, refs);
    const one = refs.reduce((doc, ref) => (find(modelOf(doc), ref.kind === 'conduit' ? 'link' : ref.kind === 'subcatchment' ? 'subcatchment' : 'node', ref.id) ? remove(doc, ref).doc : doc), example);
    expect(writeDoc(many.doc)).toBe(writeDoc(one));
    // The pipes of both manholes went along, each named once, and P9 was asked for and is not "also".
    expect(many.also.map(({ id }) => id).sort()).toEqual(['P1', 'P3', 'P4', 'P6']);
    expect(namesOf(modelOf(many.doc), 'link')).not.toContain('P9');
    // What drained to a manhole that is gone is left dry. Park is gone itself, and not "left".
    expect(many.left).toContain('Birch_1');
    expect(many.left).not.toContain('Park');
    expect(removeMany(example, []).doc).toBe(example);
    // Everything at once leaves a model without parts, and nobody left behind.
    const model = modelOf(example);
    const all: Ref[] = [...(['node', 'link', 'subcatchment', 'gage'] as const).flatMap((family) => namesOf(model, family).map((id) => find(model, family, id) as Ref))];
    const none = removeMany(example, all);
    expect(none.left).toEqual([]);
    for (const family of ['node', 'link', 'subcatchment', 'gage'] as const) expect(namesOf(modelOf(none.doc), family)).toEqual([]);
    for (const section of ['COORDINATES', 'XSECTIONS', 'POLYGONS', 'SUBAREAS', 'INFILTRATION', 'SYMBOLS'] as const) expect(rowsOf(modelOf(none.doc), section)).toEqual([]);
  });

  it('moves a node and measures its pipes again', () => {
    const doc = measure(place(example, { kind: 'junction', id: 'MH1' }, { x: 100, y: 430 }), 'MH1');
    expect(rowOf(modelOf(doc), 'COORDINATES', 'MH1')).toEqual(['MH1', '100', '430']);
    expect(rowOf(modelOf(doc), 'CONDUITS', 'P1')?.[3]).toBe('104.4');
    expect(rowOf(modelOf(doc), 'CONDUITS', 'P2')?.[3]).toBe('100');
  });

  it('turns a pipe around, with its offsets and its bends', () => {
    const doc = reverse(example, { kind: 'conduit', id: 'P10' });
    expect(rowOf(modelOf(doc), 'CONDUITS', 'P10')).toEqual(['P10', 'Pond', 'MH10', '85', '0.013', '0.9', '0']);
    const bent = reverse(addRows(example, 'VERTICES', [['P10', '550', '170']]), { kind: 'conduit', id: 'P10' });
    expect(rowsOf(modelOf(bent), 'VERTICES').filter(([id]) => id === 'P10')).toEqual([['P10', '550', '170'], ['P10', '540', '190']]);
  });

  it('writes back every field as it read it without changing what SWMM reads', async () => {
    const model = modelOf(example);
    const refs: Ref[] = (['junction', 'outfall', 'storage', 'conduit', 'orifice', 'weir', 'subcatchment', 'gage'] as Kind[]).map((kind) => find(model, kind === 'gage' || kind === 'subcatchment' ? kind : ['junction', 'outfall', 'storage'].includes(kind) ? 'node' : 'link', { junction: 'MH3', outfall: 'Creek', storage: 'Pond', conduit: 'P10', orifice: 'O1', weir: 'W1', subcatchment: 'School', gage: 'Gauge' }[kind as 'junction']) as Ref);
    let doc = example;
    for (const ref of refs) {
      expect(ref).not.toBeNull();
      for (const own of fieldsOf(doc, ref).flatMap(({ fields }) => fields)) doc = must(own.set(doc, own.value));
    }
    for (const own of modelFields(doc).flatMap(({ fields }) => fields)) doc = must(own.set(doc, own.value));
    const { report } = await run(doc);
    expect(report.errors).toEqual([]);
    expect(report.nodeFlooding?.map(({ id }) => id).sort()).toEqual(['MH1', 'MH2', 'MH5']);
    expect(report.conduitSurcharge?.filter(({ hoursBothEnds }) => hoursBothEnds > 0)).toHaveLength(10);
  }, 60_000);

  it('says what is wrong with a number and leaves the model alone', () => {
    const pipe: Ref = { kind: 'conduit', id: 'P1' };
    expect(field(example, pipe, 'Length').set(example, 'long')).toEqual({ problem: 'long is not a number.' });
    expect(field(example, pipe, 'Length').set(example, '')).toEqual({ problem: 'It needs a number.' });
    expect(field(example, pipe, 'Length').set(example, '0')).toEqual({ problem: 'It has to be more than 0.' });
    expect(rowOf(modelOf(set(example, pipe, 'Diameter', '0,45')), 'XSECTIONS', 'P1')?.[2]).toBe('0.45');
    expect(field(example, { kind: 'subcatchment', id: 'Park' }, 'Impervious').set(example, '120')).toEqual({ problem: 'It has to be from 0 to 100.' });
  });

  it('gives a box its width when a round pipe becomes one', async () => {
    const pipe: Ref = { kind: 'conduit', id: 'P1' };
    const doc = set(example, pipe, 'Shape', 'RECT_CLOSED');
    expect(rowOf(modelOf(doc), 'XSECTIONS', 'P1')).toEqual(['P1', 'RECT_CLOSED', '0.375', '0.375', '0', '0', '1']);
    expect(fieldsOf(doc, pipe).flatMap(({ fields }) => fields).map(({ label }) => label)).toContain('Width');
    const open = set(doc, pipe, 'Shape', 'TRAPEZOIDAL');
    expect(rowOf(modelOf(open), 'XSECTIONS', 'P1')).toEqual(['P1', 'TRAPEZOIDAL', '0.375', '0.375', '1', '1', '1']);
    expect((await run(open)).report.errors).toEqual([]);
  }, 60_000);

  it('moves the columns of an outfall and of a storage with their kind', async () => {
    const creek: Ref = { kind: 'outfall', id: 'Creek' };
    let doc = set(example, creek, 'Water at the outfall', 'FIXED');
    expect(rowOf(modelOf(doc), 'OUTFALLS', 'Creek')).toEqual(['Creek', '97.90', 'FIXED', '97.90', 'NO']);
    doc = set(set(doc, creek, 'Water level', '98.4'), creek, 'Flap gate', 'YES');
    expect(rowOf(modelOf(doc), 'OUTFALLS', 'Creek')).toEqual(['Creek', '97.90', 'FIXED', '98.4', 'YES']);
    expect((await run(doc)).report.errors).toEqual([]);
    expect(rowOf(modelOf(set(doc, creek, 'Water at the outfall', 'NORMAL')), 'OUTFALLS', 'Creek')).toEqual(['Creek', '97.90', 'NORMAL', 'YES']);

    const pond: Ref = { kind: 'storage', id: 'Pond' };
    expect(field(example, pond, 'Depth and area of Pond_area').value).toBe('0  1200\n1.0  1900\n2.2  2800');
    doc = set(example, pond, 'Its area', 'PYRAMIDAL');
    expect(rowOf(modelOf(doc), 'STORAGE', 'Pond')).toEqual(['Pond', '98.60', '2.2', '0.3', 'PYRAMIDAL', '20', '20', '1', '0', '0']);
    doc = set(doc, pond, 'Length of the base', '40');
    expect((await run(doc)).report.errors).toEqual([]);
    doc = set(doc, pond, 'Its area', 'TABULAR');
    expect(rowOf(modelOf(doc), 'STORAGE', 'Pond')).toEqual(['Pond', '98.60', '2.2', '0.3', 'TABULAR', 'Pond_area', '0', '0']);
    const fresh = addNode(parseDoc(blank(true)), 'storage', { x: 0, y: 0 });
    const table = set(fresh.doc, { kind: 'storage', id: fresh.id }, 'Its area', 'TABULAR');
    expect(rowsOf(modelOf(table), 'CURVES')).toEqual([['Pond1_area', 'STORAGE', '0', '1000'], ['Pond1_area', '2', '1000']]);
  }, 60_000);

  it('follows the kind of a weir with the shape of its opening', async () => {
    const weir: Ref = { kind: 'weir', id: 'W1' };
    const doc = set(example, weir, 'Kind', 'TRAPEZOIDAL');
    expect(rowOf(modelOf(doc), 'XSECTIONS', 'W1')).toEqual(['W1', 'TRAPEZOIDAL', '0.5', '2.0', '1', '1']);
    expect((await run(doc)).report.errors).toEqual([]);
    expect(rowOf(modelOf(set(doc, weir, 'Kind', 'V-NOTCH')), 'XSECTIONS', 'W1')?.[1]).toBe('TRIANGULAR');
  }, 60_000);

  it('reads rain as lines and takes it back, a spreadsheet column or not', async () => {
    const gauge: Ref = { kind: 'gage', id: 'Gauge' };
    const rain = field(example, gauge, 'Readings of Storm');
    expect(rain.value.split('\n').slice(0, 2)).toEqual(['0:00  10', '0:10  20']);
    expect(rain.set(example, rain.value)).toBe(example);
    expect(rain.set(example, '0:00 5\n0:10')).toEqual({ problem: 'Line 2 has one word. A reading is a time and a value, such as 0:10 12.5.' });
    expect(rain.set(example, '0:00\tfive')).toEqual({ problem: 'Line 1: five is not a number.' });
    const dry = must(rain.set(example, '0:00\t0,5\n0:10\t0\n'));
    expect(rowsOf(modelOf(dry), 'TIMESERIES')).toEqual([['Storm', '0:00', '0.5'], ['Storm', '0:10', '0']]);
    const { report } = await run(dry);
    expect(report.errors).toEqual([]);
    expect(report.nodeFlooding ?? []).toEqual([]);
    const other = set(example, gauge, 'Rain', '\n');
    expect(rowOf(modelOf(other), 'RAINGAGES', 'Gauge')?.[5]).toBe('Storm2');
    expect(seriesOf(modelOf(other), 'Storm2')).toEqual(seriesOf(modelOf(example), 'Storm'));
  }, 60_000);

  it('reads series with dates and several readings a line, and series in files', () => {
    const model = parseModel('[TIMESERIES]\nA 07/01/2026 0:00 1 0:10 2\nA 0:20 3\nA 07/02/2026 0:00 4\nB FILE "rain data.dat"\n');
    expect(seriesOf(model, 'a')).toEqual({ text: '07/01/2026  0:00  1\n0:10  2\n0:20  3\n07/02/2026  0:00  4' });
    expect(seriesOf(model, 'B')).toEqual({ file: 'rain data.dat' });
    const doc = must(setSeries(parseDoc('[TIMESERIES]\nA 0 1\n'), 'A', '07/01/2026 0:00 1\n0:10 2'));
    expect(rowsOf(modelOf(doc), 'TIMESERIES')).toEqual([['A', '07/01/2026', '0:00', '1'], ['A', '0:10', '2']]);
  });

  it('reads and writes a curve with its kind in the first line only', () => {
    const doc = must(setCurve(example, 'Pond_area', 'STORAGE', '0 1000\n2.2 3000', ['depth', 'area']));
    expect(rowsOf(modelOf(doc), 'CURVES')).toEqual([['Pond_area', 'STORAGE', '0', '1000'], ['Pond_area', '2.2', '3000']]);
    expect(curveOf(modelOf(doc), 'pond_area')).toEqual({ type: 'STORAGE', text: '0  1000\n2.2  3000' });
    expect(setCurve(example, 'Pond_area', 'STORAGE', '0 1000 5')).toEqual({ problem: 'Line 1 has 3 words. Each line is the first number, then the second number.' });
  });

  it('changes the options of the run, and keeps the report with the start', () => {
    const fields = (doc: Doc) => modelFields(doc).flatMap(({ fields: own }) => own);
    const start = fields(example).find(({ id }) => id === 'START_DATE') as Field;
    expect(start.value).toBe('07/01/2026');
    const doc = must(start.set(example, '08/15/2026'));
    expect(rowsOf(modelOf(doc), 'OPTIONS').filter(([name]) => /START_DATE/.test(name ?? ''))).toEqual([['START_DATE', '08/15/2026'], ['REPORT_START_DATE', '08/15/2026']]);
    const units = fields(example).find(({ id }) => id === 'FLOW_UNITS') as Field;
    expect(key(units.value)).toBe('LPS');
    expect(rowsOf(modelOf(must(units.set(example, 'CMS'))), 'OPTIONS')[0]).toEqual(['FLOW_UNITS', 'CMS']);
    const step = fields(example).find(({ id }) => id === 'ROUTING_STEP') as Field;
    expect(step.set(example, 'fast')).toEqual({ problem: 'Write the seconds, such as 5 or 30.' });
    const bare = must(units.set(parseDoc('[JUNCTIONS]\nJ1 0 2\n'), 'LPS'));
    expect(writeDoc(bare)).toBe('[OPTIONS]\nFLOW_UNITS       LPS\n\n[JUNCTIONS]\nJ1 0 2\n');
  });
});
