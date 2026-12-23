// The tables of all parts: the same fields as the form of one part, and one value typed into many rows.
import { describe, expect, it } from 'vitest';
import { key, rowsOf } from '../../compare/model';
import { EXAMPLE } from '../app/example';
import { modelOf, parseDoc, writeDoc } from './doc';
import type { Doc } from './doc';
import { fieldsOf } from './fields';
import { cell, setCell, setCells } from './objects';
import type { Ref } from './objects';
import { KINDS, PLURALS, SLOW, cellsOf, columnsOf, refsOf, setMany, setOne, wordsOf } from './sheet';

const doc = parseDoc(EXAMPLE);
const model = modelOf(doc);
const pipes = refsOf(model, 'conduit');
const must = <T>(outcome: T | { problem: string }): T => {
  if (typeof outcome === 'object' && outcome !== null && 'problem' in outcome) throw new Error(outcome.problem);
  return outcome as T;
};
const changed = (before: Doc, after: Doc): string[] => {
  const old = new Set(writeDoc(before).split('\n'));
  return writeDoc(after).split('\n').filter((line) => !old.has(line));
};
const idOf = (ref: Ref, label: string): string => {
  const found = cellsOf(doc, ref).find((field) => field.label === label);
  if (!found) throw new Error(`${ref.id} has no ${label}`);
  return found.id;
};

describe('the parts of a kind', () => {
  it('lists them in the order of the file', () => {
    expect(pipes.map(({ id }) => id)).toEqual(rowsOf(model, 'CONDUITS').map(([id]) => id));
    expect(pipes).toHaveLength(11);
    expect(refsOf(model, 'pump')).toEqual([]);
  });

  it('takes a name that comes twice as one part', () => {
    const twice = parseDoc('[JUNCTIONS]\nA 1 2\nB 1 2\na 5 6\n');
    expect(refsOf(modelOf(twice), 'junction').map(({ id }) => id)).toEqual(['A', 'B']);
  });

  it('has a word for many of every kind', () => {
    for (const kind of KINDS) expect(PLURALS[kind]).toMatch(/s$/);
  });
});

describe('the columns', () => {
  it('are the fields of the form, without the place on the map and without tables', () => {
    const [first] = pipes as [Ref];
    const inForm = fieldsOf(doc, first).filter(({ title }) => title !== 'Place on the map').flatMap(({ fields }) => fields).filter(({ type }) => type !== 'table');
    expect(cellsOf(doc, first).map(({ id }) => id)).toEqual(inForm.map(({ id }) => id));
    const junction = refsOf(model, 'junction')[0] as Ref;
    expect(cellsOf(doc, junction).map(({ label }) => label)).not.toContain('X');
    expect(cellsOf(doc, junction).map(({ label }) => label)).toContain('Invert elevation');
  });

  it('come once each, with the unit, for all rows together', () => {
    const columns = columnsOf(pipes.map((ref) => cellsOf(doc, ref)));
    expect(new Set(columns.map(({ id }) => id)).size).toBe(columns.length);
    const length = columns.find(({ label }) => label === 'Length');
    expect(length).toMatchObject({ unit: 'm', type: 'number', at: { section: 'CONDUITS', index: 3 } });
    expect(columns.find(({ label }) => label === 'Shape')).toMatchObject({ type: 'choice', at: null });
    expect(columns.find(({ id }) => id === 'XSECTIONS-2')).toMatchObject({ label: 'Diameter', unit: 'm' });
  });

  it('name a number both ways when shapes call it differently', () => {
    const [first] = pipes as [Ref];
    const boxed = must(setMany(doc, [first], idOf(first, 'Shape'), 'RECT_CLOSED')).doc;
    const columns = columnsOf(refsOf(modelOf(boxed), 'conduit').map((ref) => cellsOf(boxed, ref)));
    expect(columns.find(({ id }) => id === 'XSECTIONS-2')?.label).toBe('Height / Diameter');
    expect(columns.find(({ id }) => id === 'XSECTIONS-3')?.label).toBe('Width');
  });

  it('gives the word of a column for every row, with what SWMM takes for a word that is left out', () => {
    const words = wordsOf(model, 'conduit', { section: 'CONDUITS', index: 3 });
    expect(words.size).toBe(11);
    for (const { id } of pipes) expect(words.get(key(id))).toBe(cell(model, 'CONDUITS', id, 3));
    // No units are named, so these are feet: a pipe that has no size yet is 1 ft.
    const bare = parseDoc('[CONDUITS]\nC1 A B 50 0.013\nC2 A B 60 0.013\n');
    expect([...wordsOf(modelOf(bare), 'conduit', { section: 'XSECTIONS', index: 2 }).values()]).toEqual(['1', '1']);
  });
});

describe('one value into many rows', () => {
  it('writes a number into every ticked row and no other', () => {
    const some = pipes.slice(0, 4);
    const typed = must(setMany(doc, some, idOf(some[0] as Ref, 'Roughness (Manning’s n)'), '0.015'));
    expect(typed).toMatchObject({ changed: 4, skipped: 0 });
    const lines = changed(doc, typed.doc);
    expect(lines).toHaveLength(4);
    for (const { id } of some) expect(cell(modelOf(typed.doc), 'CONDUITS', id, 4)).toBe('0.015');
    for (const { id } of pipes.slice(4)) expect(cell(modelOf(typed.doc), 'CONDUITS', id, 4)).toBe(cell(model, 'CONDUITS', id, 4));
  });

  it('is what the form of one part writes, row by row', () => {
    const some = pipes.slice(2, 6);
    const id = idOf(some[0] as Ref, 'Diameter');
    const typed = must(setMany(doc, some, id, '0,6'));
    const oneByOne = some.reduce((now, ref) => must(cellsOf(now, ref).find((field) => field.id === id)!.set(now, '0,6')), doc);
    expect(writeDoc(typed.doc)).toBe(writeDoc(oneByOne));
    expect(cell(modelOf(typed.doc), 'XSECTIONS', (some[0] as Ref).id, 2)).toBe('0.6');
  });

  it('refuses for all rows what the field refuses for one', () => {
    const id = idOf(pipes[0] as Ref, 'Length');
    expect(setMany(doc, pipes, id, '-5')).toEqual({ problem: 'It has to be more than 0.' });
    expect(setMany(doc, pipes, id, 'long')).toEqual({ problem: 'long is not a number.' });
  });

  it('leaves the file alone when the value is the one that is there', () => {
    const [first] = pipes as [Ref];
    const id = idOf(first, 'Length');
    const typed = must(setMany(doc, [first], id, cell(model, 'CONDUITS', first.id, 3)));
    expect(typed.doc).toBe(doc);
  });

  it('passes over a row that has no such field', () => {
    const [first, second, third] = pipes as [Ref, Ref, Ref];
    const boxed = must(setMany(doc, [first], idOf(first, 'Shape'), 'RECT_CLOSED')).doc;
    const typed = must(setMany(boxed, [first, second, third], 'XSECTIONS-3', '0.9'));
    expect(typed).toMatchObject({ changed: 1, skipped: 2 });
    expect(cell(modelOf(typed.doc), 'XSECTIONS', first.id, 3)).toBe('0.9');
    expect(cell(modelOf(typed.doc), 'XSECTIONS', second.id, 3)).toBe(cell(model, 'XSECTIONS', second.id, 3));
    expect(setMany(doc, [second, third], 'XSECTIONS-3', '0.9')).toEqual({ problem: 'None of these parts has that.' });
  });

  it('changes a shape row by row, with the sizes that the new shape needs', () => {
    const some = pipes.slice(0, 3);
    const typed = must(setMany(doc, some, idOf(some[0] as Ref, 'Shape'), 'RECT_CLOSED'));
    expect(typed.changed).toBe(3);
    for (const { id } of some) {
      const after = modelOf(typed.doc);
      expect(cell(after, 'XSECTIONS', id, 1)).toBe('RECT_CLOSED');
      // A box of no width stops SWMM: the width starts as the height.
      expect(cell(after, 'XSECTIONS', id, 3)).toBe(cell(after, 'XSECTIONS', id, 2));
    }
  });

  it('does a slow field for a few hundred rows and no more', () => {
    const many = Array.from({ length: SLOW + 1 }, (_, i) => `C${i} A B 50 0.013`).join('\n');
    const large = parseDoc(`[JUNCTIONS]\nA 1 2\nB 0 2\n[CONDUITS]\n${many}\n`);
    const all = refsOf(modelOf(large), 'conduit');
    const shape = cellsOf(large, all[0] as Ref).find(({ label }) => label === 'Shape')!.id;
    expect(setMany(large, all, shape, 'RECT_CLOSED')).toEqual({ problem: `This one changes more than one number of a part, and the page takes it for ${SLOW} parts at a time. ${SLOW + 1} are ticked.` });
    // A number is one pass through the section, whatever the count.
    const typed = must(setMany(large, all, 'CONDUITS-3', '75'));
    expect(typed.changed).toBe(SLOW + 1);
    expect(new Set(rowsOf(modelOf(typed.doc), 'CONDUITS').map((row) => row[3]))).toEqual(new Set(['75']));
  });
});

describe('adding to many rows, and multiplying them', () => {
  const junctions = refsOf(model, 'junction');
  const invert = (now: Doc, id: string): number => Number(cell(modelOf(now), 'JUNCTIONS', id, 1));

  it('adds the same to the number of every row', () => {
    const typed = must(setMany(doc, junctions, 'JUNCTIONS-1', '-0,25', 'add'));
    expect(typed).toMatchObject({ changed: junctions.length, skipped: 0 });
    for (const { id } of junctions) expect(invert(typed.doc, id)).toBeCloseTo(invert(doc, id) - 0.25, 9);
  });

  it('multiplies without leaving a tail of digits', () => {
    const typed = must(setMany(doc, pipes, 'CONDUITS-4', '1.1', 'times'));
    for (const { id } of pipes) {
      const word = cell(modelOf(typed.doc), 'CONDUITS', id, 4);
      expect(Number(word)).toBeCloseTo(Number(cell(model, 'CONDUITS', id, 4)) * 1.1, 9);
      expect(word.length).toBeLessThanOrEqual(8);
    }
  });

  it('changes none when the result is refused for one, and says for which', () => {
    const lengths = setMany(doc, pipes, 'CONDUITS-3', '-1000', 'add');
    expect(lengths).toEqual({ problem: `${(pipes[0] as Ref).id}: It has to be more than 0.` });
    expect(setMany(doc, pipes, 'CONDUITS-3', 'much', 'times')).toEqual({ problem: 'much is not a number.' });
    expect(setMany(doc, pipes, 'CONDUITS-3', ' ', 'add')).toEqual({ problem: 'It needs a number.' });
  });

  it('leaves a number alone that the change does not change, even one that the form would refuse', () => {
    // A natural channel: its roughness is in the transect, and the row of the pipe says 0.
    const [first, second, third] = pipes as [Ref, Ref, Ref];
    const channel = setCells(doc, 'CONDUITS', 4, new Map([[first.id, '0']]));
    const rough = idOf(second, 'Roughness (Manning’s n)');
    const before = wordsOf(modelOf(channel), 'conduit', { section: 'CONDUITS', index: 4 });
    const typed = must(setMany(channel, [first, second, third], rough, '2', 'times'));
    expect(typed).toMatchObject({ changed: 2, skipped: 0, same: 1 });
    const after = wordsOf(modelOf(typed.doc), 'conduit', { section: 'CONDUITS', index: 4 });
    expect(after.get(key(first.id))).toBe('0');
    expect(Number(after.get(key(second.id)))).toBeCloseTo(2 * Number(before.get(key(second.id))), 10);
    // Nothing to do is not a problem either.
    expect(setMany(channel, [first], rough, '2', 'times')).toEqual({ doc: channel, changed: 0, skipped: 0, same: 1 });
    expect(setMany(doc, pipes, rough, '1', 'times')).toMatchObject({ doc, changed: 0, same: pipes.length });
    // But a 0 that would become another wrong number still stops it.
    expect(setMany(channel, [first, second], rough, '-1', 'add')).toEqual({ problem: `${first.id}: It has to be more than 0.` });
  });

  it('passes over a row with no number there, and a field that is not a number', () => {
    // Only some junctions have a steady inflow.
    const [first, second] = junctions as [Ref, Ref];
    const fed = must(setOne(doc, first, 'dwf', '2'));
    const typed = must(setMany(fed, [first, second], 'dwf', '3', 'times'));
    expect(typed).toMatchObject({ changed: 1, skipped: 1 });
    expect(rowsOf(modelOf(typed.doc), 'DWF').filter(([id]) => id === first.id).map((row) => row[2])).toEqual(['6']);
    expect(setMany(doc, pipes, idOf(pipes[0] as Ref, 'Shape'), '2', 'times')).toEqual({ problem: 'None of these parts has a number there.' });
  });
});

describe('one value into one row', () => {
  it('is what the form of that part does', () => {
    const [first] = pipes as [Ref];
    const typed = must(setOne(doc, first, 'CONDUITS-3', '80'));
    expect(changed(doc, typed)).toHaveLength(1);
    expect(cell(modelOf(typed), 'CONDUITS', first.id, 3)).toBe('80');
    expect(setOne(doc, first, 'CONDUITS-3', '0')).toEqual({ problem: 'It has to be more than 0.' });
    expect(setOne(doc, first, 'nothing', '1')).toEqual({ problem: `${first.id} has no such number.` });
  });

  it('takes a choice as the file spells it, and nothing that is not a choice', () => {
    const [first] = pipes as [Ref];
    const shape = idOf(first, 'Shape');
    expect(cell(modelOf(must(setOne(doc, first, shape, 'rect_closed'))), 'XSECTIONS', first.id, 1)).toBe('RECT_CLOSED');
    expect(setOne(doc, first, shape, 'ROUNDISH')).toEqual({ problem: 'ROUNDISH is not one of the choices.' });
    expect(setMany(doc, pipes, shape, 'ROUNDISH')).toEqual({ problem: 'ROUNDISH is not one of the choices.' });
    const from = idOf(first, 'From');
    expect(setMany(doc, pipes.slice(0, 2), from, 'Nowhere')).toEqual({ problem: 'Nowhere is not one of the choices.' });
  });
});

describe('the same word for many parts', () => {
  it('is what one part at a time gives', () => {
    const ids = pipes.slice(0, 5).map(({ id }) => id);
    const together = setCells(doc, 'CONDUITS', 4, new Map(ids.map((id) => [id, '0.02'])));
    const apart = ids.reduce((now, id) => setCell(now, 'CONDUITS', id, 4, '0.02'), doc);
    expect(writeDoc(together)).toBe(writeDoc(apart));
  });

  it('makes the row of a part that has none yet, and fills a short one', () => {
    const bare = parseDoc('[CONDUITS]\nC1 A B 50 0.013\nC2 A B 60 0.013\n[XSECTIONS]\nC1 CIRCULAR\n');
    const after = modelOf(setCells(bare, 'XSECTIONS', 2, new Map([['C1', '0.45'], ['c2', '0.6']])));
    expect(rowsOf(after, 'XSECTIONS').map((row) => row.slice(0, 3))).toEqual([['C1', 'CIRCULAR', '0.45'], ['c2', 'CIRCULAR', '0.6']]);
  });
});
