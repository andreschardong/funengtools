// A slope for a pipe. The engine is the judge: its own table of the links says the slope that each pipe has afterwards.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rowsOf } from '../../compare/model';
import type { Section } from '../../compare/model';
import { EXAMPLE } from '../app/example';
import { runCore } from '../engine/core';
import { auditOf } from './audit';
import { modelOf, parseDoc, writeDoc } from './doc';
import type { Doc } from './doc';
import { setCell } from './objects';
import { fallFor, setSlope, slopeFor, slopeOf } from './slopes';

const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
/** SWMM's report with its tables of what it read. */
const report = async (doc: Doc): Promise<string> => (await runCore(`${writeDoc(doc)}\n[REPORT]\nINPUT YES\n`, new Map(), () => {}, { wasmBinary })).report;
const errorsOf = (text: string): string[] => text.match(/ERROR \d+[^\r\n]*/g) ?? [];
/** The slope of a pipe in percent, from SWMM's Link Summary. */
const slopeIn = (text: string, id: string): number => Number(new RegExp(`^\\s*${id}\\s+\\S+\\s+\\S+\\s+CONDUIT\\s+[\\d.]+\\s+([\\d.]+)`, 'm').exec(text.slice(Math.max(text.indexOf('Link Summary'), 0)))?.[1] ?? Number.NaN);
/** The bottom and the depth of a node, from SWMM's Node Summary. */
const nodeIn = (text: string, id: string): number[] => (new RegExp(`^\\s*${id}\\s+\\S+\\s+([\\d.]+)\\s+([\\d.]+)`, 'm').exec(text.slice(Math.max(text.indexOf('Node Summary'), 0))) ?? []).slice(1).map(Number);
const done = <T extends object>(outcome: T | { problem: string }): T => {
  if ('problem' in outcome) throw new Error(outcome.problem);
  return outcome;
};
const problemOf = (outcome: object): string => ('problem' in outcome ? String(outcome.problem) : '');
const rows = (doc: Doc, section: Section, id: string): string => rowsOf(modelOf(doc), section).find((row) => row[0] === id)?.join(' ') ?? '';
const example = parseDoc(EXAMPLE);
/** The example with levels for offsets: a star is the bottom of the node. */
const levels = parseDoc(EXAMPLE
  .replace(/^(LINK_OFFSETS\s+)DEPTH/m, '$1ELEVATION')
  .replace(/^(P\d+\s+\S+\s+\S+\s+\S+\s+\S+\s+)0(\s+)(0|0\.9)[ \t]*$/gm, (_all, head: string, gap: string, out: string) => `${head}*${gap}${out === '0' ? '*' : '99.5'}`)
  .replace(/^(O1\s+Pond\s+MH11\s+BOTTOM\s+)0/m, '$1*')
  .replace(/^(W1\s+Pond\s+MH11\s+TRANSVERSE\s+)1\.6/m, '$1100.2'));

describe('the slope of a pipe', () => {
  it('is the number of SWMM’s own table of the links, for every pipe of the example', async () => {
    // P3 falls from 102.00 to 101.40 in 100 m; P10 from 99.90 to 99.50, 0.9 m over the bottom of the pond, in 85 m.
    expect(slopeOf(modelOf(example), 'P3')).toBeCloseTo(0.6, 4);
    expect(slopeOf(modelOf(example), 'p10')).toBeCloseTo(40 / 85, 4);
    expect(slopeOf(modelOf(example), 'O1')).toBeNull();
    const text = await report(example);
    expect([slopeIn(text, 'P3'), slopeIn(text, 'P10')]).toEqual([0.6, 0.4706]);
    for (const [id] of rowsOf(modelOf(example), 'CONDUITS')) expect([id, Number((slopeOf(modelOf(example), id ?? '') ?? Number.NaN).toFixed(4))]).toEqual([id, slopeIn(text, id ?? '')]);
  }, 60_000);

  it('takes the length of a pipe as its length along the slope, as SWMM does', async () => {
    // A pipe 100 m long that falls 30 m has 95.39 m of run, so 31.4485% and not 30%.
    expect(slopeFor(30, 100) * 100).toBeCloseTo(31.4485, 4);
    expect(fallFor(slopeFor(30, 100), 100)).toBeCloseTo(30, 10);
    expect(slopeFor(-0.6, 100)).toBeCloseTo(-0.006, 6);
    // More fall than length: SWMM warns (08) and takes the fall over the length.
    expect(slopeFor(120, 100)).toBe(1.2);
    const steep = setCell(setCell(example, 'JUNCTIONS', 'MH1', 1, '132.5'), 'CONDUITS', 'P1', 3, '100');
    expect(slopeOf(modelOf(steep), 'P1')).toBeCloseTo(31.4485, 4);
    expect(slopeIn(await report(steep), 'P1')).toBe(31.4485);
  }, 60_000);
});

describe('a slope by the end of the pipe', () => {
  it('lifts the end in its node, and SWMM gives the pipe that slope', async () => {
    const made = done(setSlope(example, 'P3', 0.3, 'end'));
    expect(rows(made.doc, 'CONDUITS', 'P3')).toBe('P3 MH3 MH4 100 0.013 0 0.3');
    expect(made.notes).toEqual(['P3 falls 0.3% now. It ends at 101.7, 0.3 m over the bottom of MH4.']);
    const text = await report(made.doc);
    expect(errorsOf(text)).toEqual([]);
    expect(slopeIn(text, 'P3')).toBe(0.3);
    expect(slopeOf(modelOf(made.doc), 'P3')).toBeCloseTo(0.3, 3);
    // Nothing else moved.
    expect([slopeIn(text, 'P4'), slopeIn(text, 'P6')]).toEqual([0.6, 0.6]);
    // And down again, on the bottom of the node.
    const back = done(setSlope(made.doc, 'P3', 0.6, 'end'));
    expect(rows(back.doc, 'CONDUITS', 'P3')).toBe('P3 MH3 MH4 100 0.013 0 0');
    expect(back.notes).toEqual(['P3 falls 0.6% now. It ends at 101.4, on the bottom of MH4.']);
  }, 60_000);

  it('does not put the end under its node, and says what would', () => {
    expect(problemOf(setSlope(example, 'P3', 1, 'end'))).toBe('At 1% P3 would end 0.4 m below the bottom of MH4. Move MH4 with it, or ask for less.');
    expect(problemOf(setSlope(example, 'P3', 0.6, 'end'))).toBe('P3 falls 0.6% already.');
    expect(problemOf(setSlope(example, 'P3', -1, 'end'))).toBe('A slope is 0% or more. To run it the other way, turn the pipe around.');
    expect(problemOf(setSlope(example, 'O1', 1, 'end'))).toBe('O1 is not a pipe that the model has in full.');
  });

  it('makes a pipe flat when asked, which the audit then names', () => {
    const flat = done(setSlope(example, 'P3', 0, 'end'));
    expect(rows(flat.doc, 'CONDUITS', 'P3')).toBe('P3 MH3 MH4 100 0.013 0 0.6');
    expect(auditOf(flat.doc).map(({ says }) => says)).toEqual(['P3 is flat: both ends at 102.']);
  });

  it('writes a level where the offsets of the file are levels, and a star for the bottom of the node', async () => {
    const made = done(setSlope(levels, 'P3', 0.3, 'end'));
    expect(rows(made.doc, 'CONDUITS', 'P3')).toBe('P3 MH3 MH4 100 0.013 * 101.7');
    expect(slopeIn(await report(made.doc), 'P3')).toBe(0.3);
    expect(rows(done(setSlope(made.doc, 'P3', 0.6, 'end')).doc, 'CONDUITS', 'P3')).toBe('P3 MH3 MH4 100 0.013 * *');
  }, 60_000);
});

describe('a slope by the node at the end', () => {
  it('moves the node, keeps its rim, and says which other pipes went with it', async () => {
    // MH4 is at 101.40 and 2.8 m deep. At 1% P3 ends at 101.00.
    const made = done(setSlope(example, 'P3', 1, 'node'));
    expect(rows(made.doc, 'JUNCTIONS', 'MH4')).toMatch(/^MH4 101 3\.2( |$)/);
    expect(rows(made.doc, 'CONDUITS', 'P3')).toBe('P3 MH3 MH4 100 0.013 0 0');
    expect(made.notes).toEqual(['P3 falls 1% now: MH4 went down 0.4 m, to 101, and its rim stayed where it was.', 'P4 falls 0.2% now, P6 falls 1% now.']);
    const text = await report(made.doc);
    expect(errorsOf(text)).toEqual([]);
    // Levels are written to the millimetre, which is 0.001% of slope on 100 m: SWMM says 1.0001.
    expect([slopeIn(text, 'P3'), slopeIn(text, 'P6'), slopeIn(text, 'P4')]).toEqual([1.0001, 1.0001, 0.2]);
    expect(nodeIn(text, 'MH4')).toEqual([101, 3.2]);
  }, 60_000);

  it('says when a pipe that leaves the node runs uphill for it', () => {
    // At 1.3% MH4 is at 100.70, under MH7 at 100.80.
    expect(done(setSlope(example, 'P3', 1.3, 'node')).notes[1]).toBe('P4 runs uphill now, by 0.1%, P6 falls 1.3% now.');
  });

  it('keeps the height of the end over the bottom of its node', async () => {
    // P10 ends 0.9 m over the bottom of the pond. At 1% it ends at 99.05, and the pond goes down 0.45 m.
    const made = done(setSlope(example, 'P10', 1, 'node'));
    expect(rows(made.doc, 'CONDUITS', 'P10')).toBe('P10 MH10 Pond 85 0.013 0 0.9');
    expect(rows(made.doc, 'STORAGE', 'Pond')).toMatch(/^Pond 98\.15 2\.65 /);
    expect(slopeIn(await report(made.doc), 'P10')).toBeCloseTo(1, 3);
  }, 60_000);

  it('does not lift the bottom of a node over its rim', () => {
    // MH2 only 0.4 m deep has its rim at 102.90, and a flat P1 would put its bottom at 103.00.
    const shallow = setCell(example, 'JUNCTIONS', 'MH2', 2, '0.4');
    expect(problemOf(setSlope(shallow, 'P1', 0, 'node'))).toBe('At 0% the bottom of MH2 would be at 103, over its rim at 102.9.');
  });

  it('moves the ends that say a star where offsets are levels, and SWMM has the same slopes as with heights', async () => {
    const made = done(setSlope(levels, 'P3', 1, 'node'));
    expect(rows(made.doc, 'JUNCTIONS', 'MH4')).toMatch(/^MH4 101 3\.2( |$)/);
    expect(rows(made.doc, 'CONDUITS', 'P3')).toBe('P3 MH3 MH4 100 0.013 * *');
    expect(made.notes[1]).toBe('P4 falls 0.2% now, P6 falls 1% now.');
    const text = await report(made.doc);
    expect([slopeIn(text, 'P3'), slopeIn(text, 'P6'), slopeIn(text, 'P4')]).toEqual([1.0001, 1.0001, 0.2]);
    // An end that says its own level keeps saying where it is: the pipe into the pond at 99.50 goes to 99.05 with the pond.
    const pond = done(setSlope(levels, 'P10', 1, 'node'));
    expect(rows(pond.doc, 'CONDUITS', 'P10')).toBe('P10 MH10 Pond 85 0.013 * 99.05');
    expect(rows(pond.doc, 'STORAGE', 'Pond')).toMatch(/^Pond 98\.15 2\.65 /);
    expect(slopeIn(await report(pond.doc), 'P10')).toBeCloseTo(1, 3);
  }, 120_000);
});
