// Splitting a pipe, joining two, and lengths from the map. The engine is the judge of what the page writes: it runs it,
// and a pipe that is split and joined again gives the report that it gave before.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rowsOf } from '../../compare/model';
import type { Section } from '../../compare/model';
import { EXAMPLE } from '../app/example';
import { networkOf } from '../app/network';
import { runCore } from '../engine/core';
import { modelOf, parseDoc, writeDoc } from './doc';
import type { Doc } from './doc';
import { lengthOf, reverse } from './objects';
import { endLevel, joinPipes, joinable, measurePipes, pointAlong, rimOf, shareNear, splitPipe } from './pipes';

const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
const report = async (doc: Doc): Promise<string> => (await runCore(writeDoc(doc), new Map(), () => {}, { wasmBinary })).report;
const steady = (text: string): string => text.replace(/^.*(Analysis begun|Analysis ended|Total elapsed).*$/gm, '');
const errorsOf = (text: string): string => (text.match(/ERROR \d+[^\n]*/g) ?? []).join(' | ');
/** What left the model at its outfalls in the whole run, from the report's own balance. */
const left = (text: string): number => Number(/External Outflow \.+\s+[\d.]+\s+([\d.]+)/.exec(text)?.[1] ?? Number.NaN);
const done = <T extends object>(outcome: T | { problem: string }): T => {
  if ('problem' in outcome) throw new Error(outcome.problem);
  return outcome;
};
const problemOf = (outcome: object): string => ('problem' in outcome ? String(outcome.problem) : '');
const rows = (doc: Doc, section: Section): string[] => rowsOf(modelOf(doc), section).map((row) => row.join(' '));
const example = parseDoc(EXAMPLE);
/** The example with more lines before one of its sections. */
const withLines = (lines: string, before = '[XSECTIONS]'): Doc => parseDoc(EXAMPLE.replace(`\n${before}\n`, `\n${lines}\n\n${before}\n`));

describe('places along a path', () => {
  const path = [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 40 }, { x: 60, y: 40 }];
  it('finds the point a share of the way along, and the corners before it', () => {
    expect(pointAlong(path, 0.5)).toEqual({ at: { x: 30, y: 20 }, before: 1 });
    expect(pointAlong(path, 0.1)).toEqual({ at: { x: 10, y: 0 }, before: 0 });
    expect(pointAlong(path, 0.9)).toEqual({ at: { x: 50, y: 40 }, before: 2 });
  });
  it('finds how far along the place nearest to a point is', () => {
    expect(shareNear(path, { x: 33, y: 20 })).toBeCloseTo(0.5, 10);
    expect(shareNear(path, { x: 10, y: -4 })).toBeCloseTo(0.1, 10);
    expect(shareNear(path, { x: -20, y: 0 })).toBe(0);
    expect(shareNear(path, { x: 90, y: 40 })).toBe(1);
  });
});

describe('splitting a pipe', () => {
  it('puts a junction on the line of the pipe and between the ground of its ends, and SWMM runs the two halves', async () => {
    // P3 runs 100 m from MH3 (bottom 102.00, ground 104.60) to MH4 (bottom 101.40, ground 104.20).
    const made = done(splitPipe(example, 'p3'));
    expect([made.node, made.pipe]).toEqual(['MH12', 'P12']);
    expect(rows(made.doc, 'CONDUITS').slice(2, 4)).toEqual(['P3 MH3 MH12 50 0.013 0 0', 'P12 MH12 MH4 50 0.013 0 0']);
    expect(rows(made.doc, 'JUNCTIONS').at(-1)).toMatch(/^MH12 101\.7 2\.7( |$)/);
    expect(rows(made.doc, 'XSECTIONS').slice(2, 4)).toEqual(['P3 CIRCULAR 0.525 0 0 0 1', 'P12 CIRCULAR 0.525 0 0 0 1']);
    const places = new Map(networkOf(modelOf(made.doc)).nodes.map(({ id, at }) => [id, at]));
    const [a, b, between] = [places.get('MH3'), places.get('MH4'), places.get('MH12')];
    expect(between).toEqual({ x: ((a?.x ?? 0) + (b?.x ?? 0)) / 2, y: ((a?.y ?? 0) + (b?.y ?? 0)) / 2 });
    const [before, after] = [await report(example), await report(made.doc)];
    expect(errorsOf(after)).toBe('');
    // The same water leaves, to a part in a hundred: one more junction is one more place where SWMM works a level out.
    expect(Math.abs(left(after) - left(before)) / left(before)).toBeLessThan(0.01);
  });

  it('splits where it is asked to, and keeps a drop at the end with the half that has the end', async () => {
    // P10 runs 85 m from MH10 (bottom 99.90, ground 102.90) to 0.9 m over the bottom of the pond (98.60, ground 100.80), with a bend.
    const model = modelOf(example);
    expect([endLevel(model, 'MH10', '0'), endLevel(model, 'Pond', '0.9'), rimOf(model, 'MH10'), rimOf(model, 'Pond'), rimOf(model, 'Creek')]).toEqual([99.9, 99.5, 102.9, 100.8, null]);
    const made = done(splitPipe(example, 'P10', 0.2));
    expect(rows(made.doc, 'CONDUITS').filter((row) => /^P1[02] /.test(row))).toEqual(['P10 MH10 MH12 17 0.013 0 0', 'P12 MH12 Pond 68 0.013 0 0.9']);
    // A fifth of the way down a fall of 0.4 m, and a fifth of the way from one ground to the other.
    expect(rows(made.doc, 'JUNCTIONS').at(-1)).toMatch(/^MH12 99\.82 2\.66( |$)/);
    // Its one bend is on one of the two halves, and the map shows the pipe where it was.
    const path = networkOf(model).links.find((one) => one.id === 'P10')?.path ?? [];
    const { before } = pointAlong(path, 0.2);
    expect(rows(made.doc, 'VERTICES').filter((row) => /^P1[02] /.test(row))).toEqual([`${before === 0 ? 'P12' : 'P10'} 540 190`]);
    const paths = new Map(networkOf(modelOf(made.doc)).links.map((one) => [one.id, one.path]));
    expect(lengthOf(paths.get('P10') ?? []) + lengthOf(paths.get('P12') ?? [])).toBeCloseTo(lengthOf(path), 6);
    expect(errorsOf(await report(made.doc))).toBe('');
  });

  it('says the level at both new ends where the offsets of the file are levels', async () => {
    // The example with levels for offsets: a star is the bottom of the node, and the pipe into the pond ends at 99.50.
    const levels = parseDoc(EXAMPLE
      .replace(/^(LINK_OFFSETS\s+)DEPTH/m, '$1ELEVATION')
      .replace(/^(P\d+\s+\S+\s+\S+\s+\S+\s+\S+\s+)0(\s+)(0|0\.9)[ \t]*$/gm, (_all, head: string, gap: string, out: string) => `${head}*${gap}${out === '0' ? '*' : '99.5'}`)
      .replace(/^(O1\s+Pond\s+MH11\s+BOTTOM\s+)0/m, '$1*')
      .replace(/^(W1\s+Pond\s+MH11\s+TRANSVERSE\s+)1\.6/m, '$1100.2'));
    expect(rows(levels, 'CONDUITS')[9]).toBe('P10 MH10 Pond 85 0.013 * 99.5');
    expect(steady(await report(levels))).toBe(steady(await report(example)));
    const made = done(splitPipe(levels, 'P10'));
    expect(rows(made.doc, 'CONDUITS').filter((row) => /^P1[02] /.test(row))).toEqual(['P10 MH10 MH12 42.5 0.013 * 99.7', 'P12 MH12 Pond 42.5 0.013 99.7 99.5']);
    expect(rows(made.doc, 'JUNCTIONS').at(-1)).toMatch(/^MH12 99\.7 2\.15( |$)/);
    // The same model as the one that says heights: SWMM gives the same report for both.
    expect(steady(await report(made.doc))).toBe(steady(await report(done(splitPipe(example, 'P10')).doc)));
  });

  it('shares the losses out: the entry stays, the exit goes with the exit, and the loss along it is counted once', async () => {
    const lossy = withLines('[LOSSES]\nP11 0.5 1 0.2 YES 0');
    const made = done(splitPipe(lossy, 'P11'));
    expect(rows(made.doc, 'LOSSES')).toEqual(['P11 0.5 0 0.2 YES 0', 'P12 0 1 0 YES 0']);
    expect(errorsOf(await report(made.doc))).toBe('');
  });

  it('refuses what is no pipe, and a place that is not between the ends', () => {
    expect(problemOf(splitPipe(example, 'O1'))).toBe('O1 is not a pipe that the model has in full.');
    expect(problemOf(splitPipe(example, 'P99'))).toBe('P99 is not a pipe that the model has in full.');
    expect(problemOf(splitPipe(example, 'P3', 0))).toBe('The place to split it lies between its two ends.');
    expect(problemOf(splitPipe(example, 'P3', 1))).toBe('The place to split it lies between its two ends.');
    expect(problemOf(splitPipe(example, 'P3', 0.00001))).toBe('P3 is too short to split there.');
  });
});

describe('joining two pipes', () => {
  it('gives back the pipe that was split: the same lines, and the same report from SWMM', async () => {
    const made = done(splitPipe(example, 'P3'));
    expect(joinable(modelOf(made.doc), made.node)).toBe(true);
    const back = done(joinPipes(made.doc, made.node));
    expect([back.pipe, back.gone, back.notes]).toEqual(['P3', 'P12', []]);
    for (const section of ['CONDUITS', 'JUNCTIONS', 'XSECTIONS', 'COORDINATES'] as const) expect(rows(back.doc, section)).toEqual(rows(example, section));
    // The junction that went is a bend of the pipe now, so the map shows the pipe where it was.
    expect(rows(back.doc, 'VERTICES').filter((row) => row.startsWith('P3 '))).toHaveLength(1);
    expect(steady(await report(back.doc))).toBe(steady(await report(example)));
  });

  it('makes one pipe of the two at MH10, with the bends of both and the drop at the far end', async () => {
    const model = modelOf(example);
    expect([joinable(model, 'MH10'), joinable(model, 'MH4'), joinable(model, 'MH11'), joinable(model, 'Pond')]).toEqual([true, false, false, false]);
    const one = done(joinPipes(example, 'mh10'));
    expect([one.pipe, one.gone, one.notes]).toEqual(['P8', 'P10', []]);
    expect(rows(one.doc, 'CONDUITS').filter((row) => /^P(8|10) /.test(row))).toEqual(['P8 MH8 Pond 185 0.013 0 0.9']);
    expect(rows(one.doc, 'JUNCTIONS').some((row) => row.startsWith('MH10 '))).toBe(false);
    expect(rows(one.doc, 'XSECTIONS').some((row) => row.startsWith('P10 '))).toBe(false);
    const was = networkOf(model);
    const at = was.nodes.find((node) => node.id === 'MH10')?.at;
    expect(rows(one.doc, 'VERTICES').filter((row) => row.startsWith('P8 '))).toEqual([`P8 ${at?.x} ${at?.y}`, 'P8 540 190']);
    expect(rows(one.doc, 'VERTICES').some((row) => row.startsWith('P10 '))).toBe(false);
    const text = await report(one.doc);
    expect(errorsOf(text)).toBe('');
    expect(Math.abs(left(text) - left(await report(example))) / left(text)).toBeLessThan(0.02);
  });

  it('says what the two did not have alike, since one of the two goes', async () => {
    const made = done(splitPipe(withLines('[LOSSES]\nP3 0.5 1 0.2 NO 0'), 'P3'));
    const other = parseDoc(writeDoc(made.doc)
      .replace(/^P12(\s+)CIRCULAR(\s+)0\.525/m, 'P12$1CIRCULAR$20.6')
      .replace(/^(P12\s+MH12\s+MH4\s+50\s+)0\.013(\s+)0/m, '$10.015$20.2')
      .replace(/^(P12\s+)0(\s+1\s+0\s+NO)/m, '$10.3$2'));
    expect(rows(other, 'CONDUITS')[3]).toBe('P12 MH12 MH4 50 0.015 0.2 0');
    expect(rows(other, 'LOSSES')).toEqual(['P3 0.5 0 0.2 NO 0', 'P12 0.3 1 0 NO 0']);
    const one = done(joinPipes(other, 'MH12'));
    expect(rows(one.doc, 'CONDUITS')[2]).toBe('P3 MH3 MH4 100 0.013 0 0');
    expect(rows(one.doc, 'LOSSES')).toEqual(['P3 0.5 1 0.2 NO 0']);
    expect(one.notes).toEqual([
      'Their cross-sections were not alike (P3: CIRCULAR 0.525 0 0 0 1; P12: CIRCULAR 0.6 0 0 0 1). The one pipe has that of P3.',
      'Their roughness was not alike (0.013 and 0.015). The one pipe has 0.013.',
      'P3 came in at 101.7 and P12 left at 101.9. The one pipe runs straight between its two ends.',
      'The losses at MH12 went with it: the exit of P3 and the entry of P12.',
    ]);
    expect(errorsOf(await report(one.doc))).toBe('');
  });

  it('leaves a junction that something else needs, and says what', () => {
    expect(problemOf(joinPipes(example, 'MH2'))).toBe('Maple_2 drains to MH2. Give it another outlet first.');
    expect(problemOf(joinPipes(example, 'MH4'))).toBe('MH4 has 3 pipes. Two pipes can be made one where nothing else meets them.');
    expect(problemOf(joinPipes(example, 'MH11'))).toBe('The orifice O1 is at MH11. Only two pipes can be made one.');
    expect(problemOf(joinPipes(example, 'Pond'))).toBe('Pond is not a junction. Only a junction between two pipes can go.');
    expect(problemOf(joinPipes(example, 'MH99'))).toBe('The model has no node MH99.');
    expect(problemOf(joinPipes(reverse(example, { kind: 'conduit', id: 'P10' }), 'MH10'))).toBe('P8 and P10 both run to MH10. Turn one of them around first.');
    expect(problemOf(joinPipes(reverse(example, { kind: 'conduit', id: 'P8' }), 'MH10'))).toBe('P8 and P10 both run from MH10. Turn one of them around first.');
    expect(problemOf(joinPipes(withLines('[INFLOWS]\nMH10 FLOW "" FLOW 1.0 1.0 5'), 'MH10'))).toBe('MH10 has an inflow. Take that away first.');
    expect(problemOf(joinPipes(withLines('[CONTROLS]\nRULE R1\nIF NODE MH10 DEPTH > 1\nTHEN ORIFICE O1 SETTING = 1'), 'MH10'))).toBe('A control rule names MH10. Change the rule first, in the Data tab.');
    expect(problemOf(joinPipes(withLines('[CONTROLS]\nRULE R1\nIF CONDUIT P10 FLOW > 1\nTHEN ORIFICE O1 SETTING = 1'), 'MH10'))).toBe('A control rule names P10. Change the rule first, in the Data tab.');
    // A longer keyword and another kind of link are the same to SWMM, and a named value stops it as well.
    expect(problemOf(joinPipes(withLines('[CONTROLS]\nRULE R1\nIF NODES "mh10" DEPTH > 1\nTHEN ORIFICE O1 SETTING = 1'), 'MH10'))).toBe('A control rule names MH10. Change the rule first, in the Data tab.');
    expect(problemOf(joinPipes(withLines('[CONTROLS]\nVARIABLE Full = PUMP P10 FLOW'), 'MH10'))).toBe('A control rule names P10. Change the rule first, in the Data tab.');
    // The name of a rule, or of a value, is no part of the model.
    expect(problemOf(joinPipes(withLines('[CONTROLS]\nRULE MH10\nIF NODE Pond DEPTH > 1\nTHEN ORIFICE O1 SETTING = 1'), 'MH10'))).toBe('');
  });
});

describe('lengths from the map', () => {
  it('measures the pipes that are asked for along their bends, and names those that changed', () => {
    const paths = new Map(networkOf(modelOf(example)).links.map((one) => [one.id, one.path]));
    const measured = measurePipes(example, ['p10', 'P1', 'O1', 'P99']);
    const wanted = (id: string): string => String(Number(lengthOf(paths.get(id) ?? []).toFixed(2)));
    const now = new Map(rowsOf(modelOf(measured.doc), 'CONDUITS').map((row) => [row[0], row[3]]));
    expect([now.get('P10'), now.get('P1')]).toEqual([wanted('P10'), wanted('P1')]);
    // The pipes that were not asked for stay, and so does one that has its length from the map already.
    expect(now.get('P2')).toBe('100');
    expect(measured.changed.every((id) => id === 'P10' || id === 'P1')).toBe(true);
    const again = measurePipes(measured.doc, ['P10', 'P1']);
    expect([again.doc, again.changed]).toEqual([measured.doc, []]);
  });
});
