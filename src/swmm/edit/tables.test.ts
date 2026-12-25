// Time series, curves and patterns as SWMM reads their lines. The engine is the judge: a series is put to it as the inflow at
// a node, and what comes in there through the run is what the page reads from the same lines.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runCore } from '../engine/core';
import { readOutput } from '../results/read';
import { auditOf } from './audit';
import { changeRows, modelOf, parseDoc, writeDoc } from './doc';
import type { Doc } from './doc';
import { pointsOf, setCurveType, tableHazard, tableNamed, tableProblem } from './named';
import type { TableKind } from './named';
import { setOption } from './objects';
import { curveOf, curvePoints, leastStep, lengthSaid, lengthWord, readingsOf, runOf, seriesNamed, seriesOf, seriesPoints, seriesRead, setCurve, setSeries } from './tables';

const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
const run = (doc: Doc) => runCore(writeDoc(doc), new Map(), () => {}, { wasmBinary });
const errorsOf = (text: string): string => (text.match(/ERROR \d+[^\n]*/g) ?? []).join(' | ');

/** A pipe between two nodes, and a table or two. The run is three days long, and the time series X comes in at its head. */
const model = (tables: string, start = '0:00'): Doc => parseDoc(`[OPTIONS]
FLOW_UNITS CMS
FLOW_ROUTING STEADY
START_DATE 07/01/2026
START_TIME ${start}
END_DATE 07/04/2026
END_TIME 0:00
REPORT_STEP 0:15
ROUTING_STEP 15
[JUNCTIONS]
J1 10 5
[OUTFALLS]
O1 9 FREE NO
[CONDUITS]
C1 J1 O1 100 0.01 0 0
[XSECTIONS]
C1 CIRCULAR 5 0 0 0 1
[REPORT]
NODES ALL
${/^X /m.test(tables) ? '[INFLOWS]\nJ1 FLOW X FLOW 1.0 1.0\n' : ''}${tables}
`);
const series = (lines: string, start?: string): Doc => model(`[TIMESERIES]\n${lines}`, start);
/** The readings of X as the page has them, in hours from the start of the run: "0.5 3" is 3 half an hour after it. */
const readings = (doc: Doc): string[] => readingsOf(modelOf(doc), 'X').map(({ x, y }) => `${Math.round((x - runOf(modelOf(doc)).start) * 1000) / 1000} ${y}`);
/** What comes in at the node at each quarter of an hour of the run. */
async function inflow(doc: Doc): Promise<number[]> {
  const { report, output } = await run(doc);
  if (!output) throw new Error(errorsOf(report));
  return [...readOutput(output).series('node', 0, 'lateralInflow')];
}
/** The same by the readings of the page: on a line from one to the next, and nothing before the first and after the last. */
function expected(doc: Doc): (number | null)[] {
  const own = readingsOf(modelOf(doc), 'X');
  const { start, end } = runOf(modelOf(doc));
  return Array.from({ length: (end - start) * 4 }, (_, i) => {
    const t = start + (i + 1) / 4;
    const at = own.findLastIndex(({ x }) => x <= t);
    const [from, to] = [own[at], own[at + 1]];
    // At the very time of its first reading or its last, SWMM is a moment before it or after it.
    if ([own[0], own.at(-1)].some((one) => one && Math.abs(one.x - t) < 0.01)) return null;
    return !from || !to ? 0 : from.y + ((to.y - from.y) * (t - from.x)) / (to.x - from.x);
  });
}

describe('a time series', () => {
  const read: readonly [what: string, lines: string, readings: readonly string[], start?: string][] = [
    ['times without a date count from the start of the run', 'X 0:00 2\nX 1:30 4\nX 6 8\nX 12.5 1', ['0 2', '1.5 4', '6 8', '12.5 1'], '6:00'],
    ['a date goes for the times after it, on its line and on the next ones', 'X 07/01/2026 1:00 2 3:00 4\nX 5:00 6\nX 07/02/2026 0:00 8 2:00 1\nX 4:00 3', ['1 2', '3 4', '5 6', '24 8', '26 1', '28 3']],
    ['times before the first date count from the start, and with one from its midnight', 'X 1:00 2\nX 2:00 5\nX 7/2/2026 0:00 4\nX 7/2/2026 6:00 1', ['1 2', '2 5', '18 4', '24 1'], '6:00'],
    ['a month by its name, a dash for a stroke, and a time that is over a day', 'X JUL-01-2026 1:00 2\nX jul/2/2026 0:00 5\nX 30:00 4\nX 07-03-2026 12:00 1', ['1 2', '24 5', '54 4', '60 1']],
    ['a date at the end of a line is for the next line', 'X 07/01/2026 1:00 2 07/02/2026\nX 3:00 4\nX 5:00 1', ['1 2', '27 4', '29 1']],
    ['a time at the end of a line is for nothing', 'X 1:00 2 3:00\nX 4:00 6\nX 5:00 1', ['1 2', '4 6', '5 1']],
    ['what stands after the numbers of a time counts for nothing', 'X 1:00am 2\nX 2h 4\nX 3:30:00.75 6\nX 5:00 1', ['1 2', '2 4', '3.5 6', '5 1']],
    ['a line of more than forty words is read as far as the fortieth', `X ${Array.from({ length: 25 }, (_, i) => `${i}:00 ${i + 1}`).join(' ')}\nX 30:00 9`, [...Array.from({ length: 19 }, (_, i) => `${i} ${i + 1}`), '30 9']],
    ['a day with its month second is a time of as many hours', 'X 13/07/2026 2\nX 20/07/2026 4\nX 30/07/2026 1', ['13 2', '20 4', '30 1']],
  ];
  it.each(read)('%s', async (_what, lines, own, start) => {
    const doc = series(lines, start);
    expect(readings(doc)).toEqual(own);
    expect(tableProblem(modelOf(doc), { kind: 'series', name: 'X', type: '' })).toBeNull();
    const came = await inflow(doc);
    const wanted = expected(doc);
    expect(came).toHaveLength(wanted.length);
    expect(wanted.filter((one) => one !== null && one > 0).length).toBeGreaterThan(8);
    wanted.forEach((value, i) => {
      if (value !== null) expect(came[i], `a quarter of an hour ${i + 1}`).toBeCloseTo(value, 1);
    });
  });

  it('has its times in the run that SWMM makes of a file, also of one that says no day', async () => {
    const without = (...names: string[]): Doc => parseDoc(names.reduce((text, name) => text.replace(new RegExp(`\\n${name}.*`), ''), writeDoc(series('X 0:00 3\nX 1:00 3'))).replace('END_TIME 0:00', 'END_TIME 3:00'));
    for (const doc of [series('X 0:00 3\nX 1:00 3'), without('START_DATE', 'END_DATE')]) {
      const { start, end } = runOf(modelOf(doc));
      const output = readOutput((await run(doc)).output as ArrayBuffer);
      expect([output.time(0), output.time(output.periods - 1)]).toEqual([(start + 0.25) * 3_600_000, end * 3_600_000]);
    }
    // Without its last day the run would end before it starts, and SWMM stops at that.
    const endless = without('END_DATE');
    expect(runOf(modelOf(endless)).end).toBe(runOf(modelOf(endless)).start);
    expect(errorsOf((await run(endless)).report)).toContain('ERROR 191');
  });

  it('is drawn from the start of its first day, and from the start of the run where its first reading has no date', () => {
    const drawn = (lines: string): number[] => seriesPoints(modelOf(series(lines, '6:00')), 'X').map(({ x }) => Math.round(x * 1000) / 1000);
    expect(drawn('X 07/01/2026 8:00 1\nX 07/02/2026 0:00 2\nX 1:00 3')).toEqual([8, 24, 25]);
    expect(drawn('X 1:00 1\nX 2:00 2')).toEqual([1, 2]);
    expect(drawn('X 1:00 1\nX 07/02/2026 0:00 2')).toEqual([1, 18]);
  });

  it('that names a file is read from it, whatever readings the model has as well', async () => {
    const doc = series('X 1:00 3\nX FILE x.dat\nX 0:30 2');
    expect(seriesRead(modelOf(doc), 'x')).toMatchObject({ file: 'x.dat', problem: null });
    expect(readings(doc)).toEqual([]);
    const { report, output } = await runCore(writeDoc(doc), new Map([['x.dat', new TextEncoder().encode('07/01/2026 2:00 7\n07/03/2026 2:00 7\n')]]), () => {}, { wasmBinary });
    expect(errorsOf(report)).toBe('');
    const came = [...readOutput(output as ArrayBuffer).series('node', 0, 'lateralInflow')];
    expect([came[3], came[39]]).toEqual([0, 7]);
  });

  it('has each stop that SWMM makes in its lines or its times, in words', async () => {
    for (const [lines, error, says] of [
      ['X 1:00', 'ERROR 203', 'One of its lines has 2 words, and SWMM needs 3.'],
      ['X', 'ERROR 203', 'One of its lines has 1 word, and SWMM needs 3.'],
      ['X 0:00 1\nX noon 2', 'ERROR 211', 'One of its lines has noon where a time goes.'],
      ['X 0:00 1\nX -1:00 2', 'ERROR 211', 'One of its lines has -1:00 where a time goes.'],
      ['X 0:00 1\nX 1:-30 2', 'ERROR 211', 'One of its lines has 1:-30 where a time goes.'],
      ['X 0:00 1,5', 'ERROR 211', 'One of its lines has 1,5 where a number goes.'],
      ['X 0:00 1 1:00 much', 'ERROR 211', 'One of its lines has much where a number goes.'],
      ['X 13/07/2026 0:00 2', 'ERROR 211', '13/07/2026 is not a date to SWMM: the month comes first, as in 07/01/2026.'],
      ['X 2026-07-01 0:00 2', 'ERROR 211', '2026-07-01 is not a date to SWMM: the month comes first, as in 07/01/2026.'],
      ['X 5-JUL-2026 0:00 2', 'ERROR 211', '5-JUL-2026 is not a date to SWMM: the month comes first, as in 07/01/2026.'],
      ['X 06/31/2026 0:00 2', 'ERROR 211', '06/31/2026 is not a date to SWMM: there is no such day.'],
      ['X 07/01 0:00 2', 'ERROR 211', '07/01 is not a date to SWMM: a date has a month, a day and a year, as in 07/01/2026.'],
      ['X 01/01/00 1:00 2', 'ERROR 211', '01/01/00 is not a date to SWMM: a year has four digits, as in 07/01/2026.'],
      ['X 07/01/2026 07/02/2026 0:10 5', 'ERROR 211', '07/02/2026 is not a date to SWMM: what comes after the date 07/01/2026 is a time.'],
      ['X 07/01/2026 07/02/2026 5\nX 07/01/2026 07/02/2026 6', 'ERROR 173', 'Reading 2 is not later than reading 1. SWMM takes 07/02/2026 for a time of 7 hours. It is no date there: what comes after the date 07/01/2026 is a time.'],
      ['X 06/31/26 0:00 2', 'ERROR 211', '06/31/26 is not a date to SWMM: there is no such day.'],
      [`X 0:00 1 1:00\u00a02 2:00 3`, 'ERROR 211', 'One of its lines has 2:00 where a number goes.'],
      ['X 11:00AM 1\nX 1:00PM 2', 'ERROR 173', 'Reading 2 is not later than reading 1. SWMM takes 1:00PM for 1:00, and leaves out the rest of the word.'],
      ['X 12:30AM 1\nX 1:00AM 2', 'ERROR 173', 'Reading 2 is not later than reading 1. SWMM takes 12:30AM for 12:30, and leaves out the rest of the word.'],
      ['X 30/06/2026 1\nX 1:00 2', 'ERROR 173', 'Reading 2 is not later than reading 1. SWMM takes 30/06/2026 for a time of 30 hours. It is no date there: the month comes first, as in 07/01/2026.'],
      // A word that stands elsewhere is not the reason, and neither is one that moves its reading the other way.
      ['X −2:00 1\nX 0:00 2', 'ERROR 173', 'Reading 2 is not later than reading 1. SWMM takes −2:00 for 0:00: it reads no further than the −.'],
      ['X 1:00 1\nX 0:30 2\nX 2:00PM 3', 'ERROR 173', 'Reading 2 is not later than reading 1. The times of a series go up, and a date before a time says which day it is.'],
      ['X 1:00PM 1\nX 3:00 2\nX 2:00 3', 'ERROR 173', 'Reading 3 is not later than reading 2. The times of a series go up, and a date before a time says which day it is.'],
      ['X 1:00PM 1\nX 0:30 2', 'ERROR 173', 'Reading 2 is not later than reading 1. The times of a series go up, and a date before a time says which day it is.'],
      ['X 15/05/2026 3\nX 15/06/2026 5', 'ERROR 173', 'Reading 2 is not later than reading 1. SWMM takes 15/06/2026 for a time of 15 hours. It is no date there: the month comes first, as in 07/01/2026.'],
      ['X 0:00 1\nX 2:00 3\nX 1:00 2', 'ERROR 173', 'Reading 3 is not later than reading 2. The times of a series go up, and a date before a time says which day it is.'],
      ['X 07/02/2026 0:00 1\nX 07/01/2026 1:00 3', 'ERROR 173', 'Reading 2 is not later than reading 1. The times of a series go up, and a date before a time says which day it is.'],
      // Two days of the first century are in the wrong order on their own. One after a day of ours is there for its two digits.
      ['X 07/02/26 0:00 1\nX 07/01/26 0:00 2', 'ERROR 173', 'Reading 2 is not later than reading 1. The times of a series go up, and a date before a time says which day it is.'],
      ['X 07/01/2026 0:00 1\nX 07/02/26 0:00 2', 'ERROR 173', 'Reading 2 is not later than reading 1. SWMM takes 07/02/26 for a day of the year 26. Write all four digits of a year.'],
      ['X 07/01/2026 1:00PM 1 07/02/26\nX 2:00PM 2', 'ERROR 173', 'Reading 2 is not later than reading 1. SWMM takes 07/02/26 for a day of the year 26. Write all four digits of a year.'],
    ] as const) {
      const doc = series(lines);
      expect(tableProblem(modelOf(doc), { kind: 'series', name: 'X', type: '' })).toBe(says);
      expect(errorsOf((await run(doc)).report)).toContain(error);
      expect(auditOf(doc).filter(({ kind }) => kind === 'stops').map((one) => one.says)).toEqual([`Time series X: ${says}`]);
      // SWMM looks at it whether anything uses it or not.
      expect(errorsOf((await run(changeRows(doc, 'INFLOWS', () => null))).report)).toContain(error);
    }
  });

  it('is named where SWMM takes a word for another day than was meant, or leaves words out', async () => {
    const hazard = (doc: Doc): string | null => tableHazard(modelOf(doc), { kind: 'series', name: 'X', type: '' });
    const turned = series('X 13/07/2026 2\nX 20/07/2026 4');
    expect(hazard(turned)).toBe('SWMM takes 13/07/2026 for a time of 13 hours. It is no date there: the month comes first, as in 07/01/2026.');
    expect(auditOf(turned).filter(({ kind }) => kind === 'wrong').map(({ says }) => says)).toEqual([`Time series X: ${hazard(turned)}`]);
    // A year of two digits is one of the first century, long before the run, and nothing of the series is left for that.
    const short = series('X 07/01/26 1:00 2\nX 07/03/26 1:00 4');
    expect(hazard(short)).toBe('SWMM takes 07/01/26 for a day of the year 26. Write all four digits of a year.');
    expect(new Set(await inflow(short))).toEqual(new Set([0]));
    expect(hazard(series('X 07/01/202 1:00 2'))).toBe('SWMM takes 07/01/202 for a day of the year 202. Write all four digits of a year.');
    expect(hazard(series('X 01/32/2026 2'))).toBe('SWMM takes 01/32/2026 for a time of 1 hour. It is no date there: there is no such day.');
    expect(hazard(series('X 02/29/26 2'))).toBe('SWMM takes 02/29/26 for a time of 2 hours. It is no date there: there is no such day.');
    expect(hazard(series('X 07/02 2'))).toBe('SWMM takes 07/02 for a time of 7 hours. It is no date there: a date has a month, a day and a year, as in 07/01/2026.');
    expect(hazard(series('X 01/01/00 2'))).toBe('SWMM takes 01/01/00 for a time of 1 hour. It is no date there: a year has four digits, as in 07/01/2026.');
    // From one day to the next, on one line: the second of them is a time.
    for (const second of ['07/02/2026', '07/02/26']) expect(hazard(series(`X 07/01/2026 ${second} 2`))).toBe(`SWMM takes ${second} for a time of 7 hours. It is no date there: what comes after the date 07/01/2026 is a time.`);
    // With a date and a value and no time between them there is nothing in the series.
    const daily = series('X 07/01/2026 3\nX 07/02/2026 5\nX 07/03/2026 6');
    expect(hazard(daily)).toBe('SWMM takes the 3 after 07/01/2026 for a time, and leaves it out, as no value follows. A time goes between a date and a value, as in 07/01/2026 0:00 3.');
    expect(new Set(await inflow(daily))).toEqual(new Set([0]));
    const loose = series('X 0:00 1 1:00 2 9:00');
    expect(hazard(loose)).toBe('One of its lines ends with 9:00, which is a time to SWMM. It leaves that out, as no value follows.');
    expect((await inflow(loose))[10]).toBe(0);
    expect(hazard(series('X 07/01/2026 0:00 1\nX 07/01/2026 1:00'))).toBe('One of its lines ends with 1:00, which is a time to SWMM. It leaves that out, as no value follows.');
    // Readings that SWMM passes over, because the series has a file, are none that it takes for anything.
    expect(hazard(series('X 13/07/2026 2\nX FILE x.dat'))).toBeNull();
    const long = series(`X ${Array.from({ length: 25 }, (_, i) => `${i}:00 ${i + 1}`).join(' ')}`);
    expect(hazard(long)).toBe('One of its lines has 51 words. SWMM reads 40 of a line, and leaves the rest out without a word.');
    for (const fine of ['X 07/01/2026 1:00 2\nX JUL-02-2026 1:00 3', 'X 0:00 1\nX 1e1 3', 'X 0:00 1 1:00 2 2:00 3', 'X 0:00:00.0 1\nX 1:5 2']) expect(hazard(series(fine))).toBeNull();
  });

  it('has the numbers that SWMM reads where a letter beyond ASCII ends them, or where they are nothing between quotes', async () => {
    for (const [lines, plain] of [
      ['X 0:00 5°\nX 2:00 7.5é\nX 4° 1', 'X 0:00 5\nX 2:00 7.5\nX 4:00 1'],
      ['X à 5\nX 2:00 à\nX 4:00 ""\nX 5:00 3', 'X 0:00 5\nX 2:00 0\nX 4:00 0\nX 5:00 3'],
    ] as const) {
      const doc = series(lines);
      expect(tableProblem(modelOf(doc), { kind: 'series', name: 'X', type: '' })).toBeNull();
      expect(readings(doc)).toEqual(readings(series(plain)));
      expect(await inflow(doc)).toEqual(await inflow(series(plain)));
    }
    // With a minus sign of another kind, or a blank that does not break, that is another number, and SWMM says nothing.
    for (const [word, value, says] of [['−5', 0, 'the −'], ['1\u00a0000', 1, 'the blank'], ['\u00a05', 0, 'the blank'], ['5·3', 5, 'the ·'], ['à', 0, 'the à']] as const) {
      const doc = series(`X 0:00 ${word}\nX 5:00 3`);
      expect(tableHazard(modelOf(doc), { kind: 'series', name: 'X', type: '' })).toBe(`SWMM takes ${word} for ${value}: it reads no further than ${says}.`);
      expect(readings(doc)).toEqual([`0 ${value}`, '5 3']);
      expect(await inflow(doc)).toEqual(await inflow(series(`X 0:00 ${value}\nX 5:00 3`)));
    }
    for (const fine of ['X 0:00 5°\nX 1:00° 2', 'X 0:00\u00a0 5\u00a0 1:00 2\u00a0', 'X 2.5é 1', 'X "" ""']) expect(tableHazard(modelOf(series(fine)), { kind: 'series', name: 'X', type: '' })).toBeNull();
    for (const word of ['5m²', 'x°', '1e°']) {
      const doc = series(`X 0:00 ${word}`);
      expect(tableProblem(modelOf(doc), { kind: 'series', name: 'X', type: '' })).toBe(`One of its lines has ${word} where a number goes.`);
      expect(errorsOf((await run(doc)).report)).toContain('ERROR 211');
    }
    // The same in a curve and in a pattern, by which water comes in at the node all through July.
    const others = (numbers: string, factor: string): Doc => model(`[CURVES]\nC STORAGE 0 1 ${numbers}\n[DWF]\nJ1 FLOW 1 P\n[PATTERNS]\nP MONTHLY 2 2 2 2 2 2 ${factor} 2 2 2 2 2`);
    const names = (doc: Doc): string[] => auditOf(doc).filter(({ kind }) => kind === 'stops' || kind === 'wrong').map(({ says }) => says);
    for (const [numbers, factor, points, seventh, said] of [
      ['2° 3', '5°', [{ x: 0, y: 1 }, { x: 2, y: 3 }], 5, []],
      ['2 −3', '1\u00a0000', [{ x: 0, y: 1 }, { x: 2, y: 0 }], 1, ['Curve C: SWMM takes −3 for 0: it reads no further than the −.', 'Pattern P: SWMM takes 1\u00a0000 for 1: it reads no further than the blank.']],
    ] as const) {
      const doc = others(numbers, factor);
      expect(names(doc)).toEqual(said);
      expect(curvePoints(modelOf(doc), 'C')).toEqual(points);
      expect(pointsOf(modelOf(doc), { kind: 'pattern', name: 'P', type: 'MONTHLY' })[6]).toEqual({ x: 6, y: seventh });
      expect((await inflow(doc))[20]).toBeCloseTo(seventh, 4);
    }
  });

  it('is named where SWMM reads the beginning of a time and leaves out the rest', async () => {
    const x = { kind: 'series', name: 'X', type: '' } as const;
    const end = ', and leaves out the rest of the word.';
    for (const [word, time, says] of [
      ['1:30PM', '1:30', end], ['2h30', '2:00', end], ['3,5', '3:00', end], ['6:00-7:00', '6:00', end], ['4:00:10:20', '4:00:10', end], ['12:30AM', '12:30', end], ['5.5h', '5:00', end], ['30min', '30:00', end],
      ['1:30\u00a0PM', '1:30', ': it reads no further than the blank.'], ['\u00a01:30', '0:00', ': it reads no further than the blank.'], ['−2:00', '0:00', ': it reads no further than the −.'],
    ] as const) {
      const doc = series(`X ${word} 3\nX 40:00 5`);
      expect(tableHazard(modelOf(doc), x)).toBe(`SWMM takes ${word} for ${time}${says}`);
      expect(await inflow(doc)).toEqual(await inflow(series(`X ${time} 3\nX 40:00 5`)));
    }
    // What it leaves out of these changes nothing.
    for (const [word, time] of [['6h', '6:00'], ['6:30hrs', '6:30'], ['5:15AM', '5:15'], ['12:15p.m.', '12:15']] as const) {
      const doc = series(`X ${word} 3\nX 40:00 5`);
      expect(tableHazard(modelOf(doc), x)).toBeNull();
      expect(await inflow(doc)).toEqual(await inflow(series(`X ${time} 3\nX 40:00 5`)));
    }
  });

  it('goes on in another line where one is too long for SWMM, which stops there or not', async () => {
    const x = { kind: 'series', name: 'X', type: '' } as const;
    const seen = new Set<string>();
    // The blanks after the name move the place where SWMM cuts through a time or a value.
    for (const [blanks, count] of [[1, 100], ...Array.from({ length: 14 }, (_, i) => [i + 1, i % 2 === 0 ? 125 : 300])] as [number, number][]) {
      const line = `X${' '.repeat(blanks)}${Array.from({ length: count }, (_, i) => `${Math.floor(i / 12)}:${String((i % 12) * 5).padStart(2, '0')} ${((i * 11) % 90) / 10}`).join(' ')}`;
      const doc = series(line);
      const { report } = await run(doc);
      const says = line.length <= 1023 ? 'One of its lines has 201 words. SWMM reads 40 of a line, and leaves the rest out without a word.'
        : `One of its lines has ${line.length.toLocaleString('en-CA')} characters, as SWMM counts them. It takes 1,023 of a line, and the rest for a line of its own${errorsOf(report) === '' ? '' : ', at which it stops'}.`;
      expect(tableProblem(modelOf(doc), x)).toBe(errorsOf(report) === '' ? null : says);
      expect(tableHazard(modelOf(doc), x)).toBe(says);
      seen.add(line.length <= 1023 ? 'whole' : errorsOf(report) === '' ? 'runs' : 'stops');
    }
    expect([...seen].sort()).toEqual(['runs', 'stops', 'whole']);
    // The end of a long note is a line of its own as well, and blanks are none.
    const noted = series(`X 0:00 1 ; ${'as measured by the town '.repeat(50)}\nX 1:00 2`);
    expect(errorsOf((await run(noted)).report)).toContain('ERROR 211');
    expect(tableProblem(modelOf(noted), x)).toMatch(/^One of its lines has 1,2\d\d characters, .* at which it stops\.$/);
    // A letter with an accent is two to it.
    const accents = series(`X 0:00 1 ; ${'é'.repeat(505)} 7\nX 1:00 2`);
    expect(tableHazard(modelOf(accents), x)).toBeNull();
    const more = series(`X 0:00 1 ; ${'é'.repeat(507)} 7:00 7\nX 1:00 2`);
    expect(errorsOf((await run(more)).report)).toBe('');
    expect(tableHazard(modelOf(more), x)).toBe('One of its lines has 1,032 characters, as SWMM counts them. It takes 1,023 of a line, and the rest for a line of its own.');
    const wide = series(`X 0:00 1${' '.repeat(1200)}\nX 1:00 2`);
    expect(errorsOf((await run(wide)).report)).toBe('');
    expect([tableProblem(modelOf(wide), x), tableHazard(modelOf(wide), x)]).toEqual([null, null]);
    // What SWMM has of the series is what stands on the first piece of the line, also where that is no forty words.
    const sparse = series(`X ${[0, 1, 2, 3].map((hour) => `${hour}:00 ${hour + 1}`.padEnd(400)).join('')}\nX 9:00 9`);
    expect(readings(sparse)).toEqual(['0 1', '1 2', '2 3', '9 9']);
    // What the rest begins with can be the head of a section, of none that SWMM knows or of one that the lines below are in then.
    const other = ', which begins another section to it with the lines below';
    for (const [rest, below, error, end] of [
      ['[mm] 5 10', '\nX 1:00 7', 'ERROR 205', ', at which it stops'], ['[TIMESERIES] see 1', '\nX 1:00 7', '', ''],
      ['[Storage mm] 5 10', '\nX 1:00 7', 'ERROR 203', other], ['[curve no. 3]', '\nX 1:00 7', 'ERROR 205', other], ['[Title] 5', '\nX 1:00 7', '', other], ['[Storage mm] 5 10', '', '', ''],
    ] as const) {
      const headed = series(`${'X 0:00 5 ;'.padEnd(1023, 'x')}${rest}${below}`);
      expect(errorsOf((await run(headed)).report)).toMatch(error === '' ? /^$/ : new RegExp(`^${error}`));
      expect(tableProblem(modelOf(headed), x) !== null).toBe(error !== '');
      expect(tableHazard(modelOf(headed), x)).toMatch(new RegExp(`for a line of its own${end}\\.$`));
    }
  });

  it('has the least time between two of its readings, as SWMM rounds it', () => {
    const least = (lines: string): number | null => leastStep(modelOf(series(lines)), 'X');
    expect(least('X 0:00 1\nX 0:10 2\nX 0:15 3\nX 1:00 4')).toBe(300);
    expect(least('X 07/01/2026 23:59:30 1\nX 07/02/2026 0:00 2')).toBe(30);
    expect(least('X 0 1\nX 0.0833 2')).toBe(300);
    expect(least('X 0:00 1')).toBeNull();
    expect(least('X FILE x.dat')).toBeNull();
    expect([300, 30, 3661, 86400].map(lengthWord)).toEqual(['0:05', '0:00:30', '1:01:01', '24:00']);
    expect([300, 150].map(lengthSaid)).toEqual(['0:05 (hours and minutes)', '0:02:30 (hours, minutes and seconds)']);
  });

  it('is read once for as long as its lines stay as they are, whatever else changes', () => {
    const doc = series('X 0:00 1\nx 1:00 2\nY 0:00 3');
    const other = setOption(doc, 'REPORT_STEP', '0:30');
    expect(seriesRead(modelOf(other), 'X')).toBe(seriesRead(modelOf(doc), 'x'));
    expect(seriesNamed(modelOf(doc), 'X')).toBe('x');
    // The start of the run is what its times count from, and that is another matter.
    expect(readingsOf(modelOf(setOption(doc, 'START_TIME', '2:00')), 'X')[0]?.x).toBe((readingsOf(modelOf(doc), 'X')[0]?.x ?? 0) + 2);
    const changed = changeRows(doc, 'TIMESERIES', (row) => (row[1] === '1:00' ? ['x', '1:00', '9'] : undefined));
    expect(seriesRead(modelOf(changed), 'X').readings.map(({ value }) => value)).toEqual([1, 9]);
    expect(seriesRead(modelOf(doc), 'X').readings.map(({ value }) => value)).toEqual([1, 2]);
    // A file can have its series in two places.
    const two = parseDoc(`${writeDoc(doc)}\n[TIMESERIES]\nX 2:00 5\n`);
    expect(seriesRead(modelOf(two), 'X').readings.map(({ value }) => value)).toEqual([1, 2, 5]);
    expect(seriesRead(modelOf(setOption(two, 'REPORT_STEP', '0:30')), 'X').readings).toHaveLength(3);
    // A change in the second of them is not one in the first, and is seen all the same.
    const later = changeRows(two, 'TIMESERIES', (row) => (row[1] === '2:00' ? ['X', '2:00', '7'] : undefined));
    expect(seriesRead(modelOf(later), 'X').readings.map(({ value }) => value)).toEqual([1, 2, 7]);
  });

  it('is shown as its author wrote it, a reading a line, also where SWMM reads something else in it', () => {
    const text = (lines: string): unknown => seriesOf(modelOf(series(lines)), 'X');
    expect(text('X 07/01/2026 0:00 1 1:00 2\nX 2:00 3')).toEqual({ text: '07/01/2026  0:00  1\n1:00  2\n2:00  3' });
    expect(text('X 13/07/2026 0:00 1')).toEqual({ text: '13/07/2026  0:00  1' });
    expect(text('X 0:00 1\nX FILE "my rain.dat"')).toEqual({ file: 'my rain.dat' });
    // SWMM reads the last of two files.
    expect(text('X FILE old.dat\nX FILE new.dat')).toEqual({ file: 'new.dat' });
  });

  it('keeps a date that a line ends with, which goes for the line after it', async () => {
    const doc = series('X 07/01/2026 0:00 1 1:00 2 07/02/2026\nX 5:00 5 6:00 9');
    const own = seriesOf(modelOf(doc), 'X') as { text: string };
    expect(own.text).toBe('07/01/2026  0:00  1\n1:00  2\n07/02/2026  5:00  5\n6:00  9');
    expect(readings(doc)).toEqual(['0 1', '1 2', '29 5', '30 9']);
    const typed = setSeries(doc, 'X', own.text.replace(/9$/, '8')) as Doc;
    expect(readings(typed)).toEqual(['0 1', '1 2', '29 5', '30 8']);
    expect((await inflow(typed))[29 * 4]).toBeCloseTo(5.75, 1);
  });

  it('can have more readings than a function takes at once', { timeout: 60_000 }, () => {
    const text = Array.from({ length: 150_000 }, (_, i) => `${Math.floor(i / 60)}:${String(i % 60).padStart(2, '0')}  ${i % 7}`).join('\n');
    const doc = setSeries(series('X 0:00 1'), 'X', text) as Doc;
    expect(readingsOf(modelOf(doc), 'X')).toHaveLength(150_000);
  });
});

describe('a curve and a pattern', () => {
  const stops: readonly [kind: TableKind, lines: string, error: string, says: string][] = [
    ['curve', 'C', 'ERROR 203', 'Its first line gives no kind that SWMM knows. Pick one.'],
    ['curve', 'C 0 0\nC 1 2', 'ERROR 205', 'Its first line gives no kind that SWMM knows: 0. Pick one.'],
    ['curve', 'C PUMP4 0 0\nC', 'ERROR 203', 'One of its lines has 1 word, and SWMM needs 2.'],
    ['curve', 'C PUMP4 0 0\nC 1 2 3', 'ERROR 203', 'One of its lines has a number without its pair.'],
    ['curve', 'C PUMP4 0 0\nC 1 two', 'ERROR 211', 'One of its lines has two where a number goes.'],
    ['curve', 'C PUMP4 0 0\nC 2 1\nC 1 3', 'ERROR 171', 'Line 3 begins with 1, after 2. The first numbers of a curve go up.'],
    ['curve', `C ${Array.from({ length: 22 }, (_, i) => `${i} ${i}`).join(' ')}`.replace('C ', 'C PUMP4 0 0\nC '), 'ERROR 203', 'One of its lines has 45 words. SWMM reads 40 of a line, and stops at a number without its pair.'],
    // A shape is worked out whether a pipe has it or not.
    ['curve', 'C SHAPE 1 1\nC 2 1', 'ERROR 171', 'Its first depth is 1. The depths of a shape are parts of the full depth, and the first is from 0 to below 1.'],
    ['curve', 'C SHAPE -0.1 1\nC 1 1', 'ERROR 171', 'Its first depth is -0.1. The depths of a shape are parts of the full depth, and the first is from 0 to below 1.'],
    ['curve', 'C SHAPE 0 1', 'ERROR 171', 'It has a width at the bottom and nowhere else. A shape needs another point.'],
    ['curve', 'C SHAPE', 'ERROR 171', 'It has no points, and a shape needs some.'],
    ['curve', 'C SHAPE 0 -1\nC 1 1', 'ERROR 171', 'It has a width of -1. A width is not below 0.'],
    ['curve', 'C SHAPE 0 1\nC 0.99 -0.5\nC 1 1', 'ERROR 171', 'It has a width of -0.5. A width is not below 0.'],
    ['curve', 'C SHAPE 0 0 1 0', 'ERROR 171', 'All its widths are 0, and a shape needs some.'],
    ['curve', 'C SHAPE 0.5 0', 'ERROR 171', 'All its widths are 0, and a shape needs some.'],
    ['curve', 'C SHAPE 0 0 0.5 0 1 0 2 5', 'ERROR 171', 'All its widths are 0, and a shape needs some.'],
    ['pattern', 'C', 'ERROR 203', 'Its first line gives no kind that SWMM knows. Pick one.'],
    ['pattern', 'C YEARLY 1 1', 'ERROR 205', 'Its first line gives no kind that SWMM knows: YEARLY. Pick one.'],
    ['pattern', 'C DAILY 1 1 1\nC', 'ERROR 203', 'One of its lines has 1 word, and SWMM needs 2.'],
    ['pattern', 'C DAILY 1 1 high 1', 'ERROR 211', 'One of its lines has high where a number goes.'],
  ];
  it.each(stops)('%s "%s" stops with %s', async (kind, lines, error, says) => {
    const doc = model(`[${kind === 'curve' ? 'CURVES' : 'PATTERNS'}]\n${lines}`);
    expect(errorsOf((await run(doc)).report)).toContain(error);
    expect(auditOf(doc).filter((one) => one.kind === 'stops').map((one) => one.says)).toEqual([`${kind === 'curve' ? 'Curve' : 'Pattern'} C: ${says}`]);
  });

  it('are left alone where SWMM reads over what is loose in them', async () => {
    const factors = Array.from({ length: 24 }, () => '1').join(' ');
    for (const [kind, lines] of [
      ['curve', 'C pump4 0 0 1 2\nC 2 3'], ['curve', 'C STORAGE\nC 0 10\nC 1 20'], ['curve', 'C Storage-curve 0 10 1 20'],
      ['curve', 'C SHAPE 0 0 1 1'], ['curve', 'C SHAPE 0.5 1'], ['curve', 'C SHAPE 0 1\nC 0.5 0'], ['curve', 'C Shape 0.2 0 2 3'], ['curve', 'C SHAPE 0 0 1 1 2 -1'],
      ['pattern', 'C monthly 1 1 1'], ['pattern', `C HOURLY ${factors}\nC high`], ['pattern', 'C WEEKEND\nC 1 1 1'],
    ] as const) {
      const doc = model(`[${kind === 'curve' ? 'CURVES' : 'PATTERNS'}]\n${lines}`);
      expect(errorsOf((await run(doc)).report)).toBe('');
      expect(auditOf(doc).filter((one) => one.kind === 'stops')).toEqual([]);
    }
    // An even number of words is left of a long line, and the page names the rest that SWMM leaves out.
    const long = model(`[CURVES]\nC PUMP4 ${Array.from({ length: 22 }, (_, i) => `${i} ${i}`).join(' ')}`);
    expect(errorsOf((await run(long)).report)).toBe('');
    expect(auditOf(long).filter((one) => one.kind === 'wrong').map((one) => one.says)).toEqual(['Curve C: One of its lines has 46 words. SWMM reads 40 of a line, and leaves the rest out without a word.']);
    // What it leaves out is no reason to stop, and not in the picture. The text has it, to be mended.
    const turned = model(`[CURVES]\nC PUMP4 ${Array.from({ length: 22 }, (_, i) => `${i === 20 ? 5 : i} ${i}`).join(' ')}\nC 19 30`);
    expect(errorsOf((await run(turned)).report)).toBe('');
    expect(auditOf(turned).filter((one) => one.kind === 'stops')).toEqual([]);
    expect(curvePoints(modelOf(turned), 'C').map(({ x }) => x)).toEqual(Array.from({ length: 20 }, (_, i) => i));
    expect(curveOf(modelOf(turned), 'C').text.split('\n').slice(-3)).toEqual(['5  20', '21  21', '19  30']);
  });

  it('that is the shape of a pipe takes no numbers that are none', () => {
    const doc = model('[CURVES]\nC STORAGE 1 100\nC 2 200');
    const shape = setCurveType(doc, 'C', 'SHAPE') as Doc;
    const table = tableNamed(modelOf(shape), 'curve', 'C');
    expect(table && tableProblem(modelOf(shape), table)).toMatch(/^Its first depth is 1\./);
    expect(setCurve(shape, 'C', 'SHAPE', '0 0\n1 0')).toEqual({ problem: 'All its widths are 0, and a shape needs some.' });
    expect(setCurve(shape, 'C', 'SHAPE', '0 0\n1 1')).not.toHaveProperty('problem');
    expect(setCurve(doc, 'C', 'STORAGE', '0 0\n1 0')).not.toHaveProperty('problem');
  });

  it('with a line that is too long for SWMM stops at the rest of it', async () => {
    const curve = model(`[CURVES]\nC PUMP4 ${Array.from({ length: 130 }, (_, i) => `${i}.25 ${i}`).join(' ')}`);
    expect(errorsOf((await run(curve)).report)).toContain('ERROR 205');
    expect(auditOf(curve).filter((one) => one.kind === 'stops').map((one) => one.says)).toEqual([expect.stringMatching(/^Curve C: One of its lines has 1,\d+ characters, as SWMM counts them\. It takes 1,023 of a line, and the rest for a line of its own, at which it stops\.$/)]);
    const pattern = model(`[PATTERNS]\nC MONTHLY 1 1 1 ; ${'a note on the first months '.repeat(40)}`);
    expect(errorsOf((await run(pattern)).report)).not.toBe('');
    expect(auditOf(pattern).filter((one) => one.kind === 'stops')).toHaveLength(1);
    // The rest can be the first line of a pattern that the file has further down, and that has no kind to SWMM then.
    const early = model(`[PATTERNS]\n${'C HOURLY 1 ;'.padEnd(1023, 'x')}5${' 1'.repeat(26)}\n5 HOURLY 1 1`);
    expect(errorsOf((await run(early)).report)).toContain('ERROR 205');
    expect(auditOf(early).filter((one) => one.kind === 'stops').map((one) => one.says)).toEqual(['Pattern 5: Its first line gives no kind that SWMM knows: 1. Pick one.']);
  });
});
