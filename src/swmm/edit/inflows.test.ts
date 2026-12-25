// The water that comes in at a node by itself: a steady flow with its patterns and a flow that follows a time series.
// The engine is asked whether it takes what the form writes.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rowsOf } from '../../compare/model';
import { EXAMPLE } from '../app/example';
import { runCore } from '../engine/core';
import { modelOf, parseDoc, writeDoc } from './doc';
import type { Doc } from './doc';
import { fieldsOf } from './fields';
import type { Field } from './fields';
import { seriesFor } from './named';
import type { Ref } from './objects';

const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
const report = async (doc: Doc): Promise<string> => (await runCore(writeDoc(doc), new Map(), () => {}, { wasmBinary })).report;
const errorsOf = (text: string): string => (text.match(/ERROR \d+[^\n]*/g) ?? []).join(' | ');
const ONES = (n: number): string => Array.from({ length: n }, () => '1.0').join(' ');
const BASE = parseDoc(`${EXAMPLE.replace('[TIMESERIES]', '[TIMESERIES]\nSewage  0:00  2\nSewage  3:00  6\nLevels  0:00  98.0\nLevels  6:00  98.2')}\n[PATTERNS]\nHours  HOURLY  ${ONES(24)}\nNights  HOURLY  ${ONES(24)}\nDays  DAILY  ${ONES(7)}\nMonths  MONTHLY  ${ONES(12)}\n`);
const MH1: Ref = { kind: 'junction', id: 'MH1' };
const fields = (doc: Doc, ref: Ref = MH1): Field[] => fieldsOf(doc, ref).flatMap((group) => group.fields);
const field = (doc: Doc, id: string, ref: Ref = MH1): Field => {
  const found = fields(doc, ref).find((one) => one.id === id);
  if (!found) throw new Error(`The form has no field ${id}: ${fields(doc, ref).map((one) => one.id).join(', ')}`);
  return found;
};
const set = (doc: Doc, id: string, typed: string, ref: Ref = MH1): Doc => {
  const outcome = field(doc, id, ref).set(doc, typed);
  if ('problem' in outcome) throw new Error(outcome.problem);
  return outcome;
};
const rows = (doc: Doc, section: 'DWF' | 'INFLOWS'): string[] => rowsOf(modelOf(doc), section).map((row) => row.join(' '));
/** The water that SWMM's report says came in as dry-weather flow or as inflow from outside, in the report's own unit. */
const volume = (text: string, line: string): number => Number(new RegExp(`${line} \\.+\\s+[\\d.]+\\s+([\\d.]+)`).exec(text)?.[1] ?? NaN);

describe('a steady inflow and its patterns', () => {
  it('has a menu for each kind of pattern that the model has, once there is a steady inflow', async () => {
    expect(fields(BASE).map((one) => one.id).filter((id) => id.startsWith('dwf'))).toEqual(['dwf']);
    const steady = set(BASE, 'dwf', '2,5');
    expect(rows(steady, 'DWF')).toEqual(['MH1 FLOW 2.5']);
    expect(fields(steady).map((one) => one.id).filter((id) => id.startsWith('dwf'))).toEqual(['dwf', 'dwf-hourly', 'dwf-daily', 'dwf-monthly']);
    expect(field(steady, 'dwf-hourly').choices).toEqual([['', 'None'], ['Hours', 'Hours'], ['Nights', 'Nights']]);
    expect(field(steady, 'dwf-hourly').value).toBe('');
    // One pattern of each kind, in any order: SWMM reads the kind from the pattern.
    const hourly = set(steady, 'dwf-hourly', 'Hours');
    const both = set(hourly, 'dwf-monthly', 'Months');
    expect(rows(both, 'DWF')).toEqual(['MH1 FLOW 2.5 Hours Months']);
    expect(field(both, 'dwf-hourly').value).toBe('Hours');
    expect(field(both, 'dwf-monthly').value).toBe('Months');
    const other = set(both, 'dwf-hourly', 'Nights');
    expect(rows(other, 'DWF')).toEqual(['MH1 FLOW 2.5 Months Nights']);
    expect(rows(set(other, 'dwf-monthly', ''), 'DWF')).toEqual(['MH1 FLOW 2.5 Nights']);
    // Another flow keeps the patterns, and no flow takes the line out.
    expect(rows(set(other, 'dwf', '3'), 'DWF')).toEqual(['MH1 FLOW 3 Months Nights']);
    expect(rows(set(other, 'dwf', ''), 'DWF')).toEqual([]);
    for (const doc of [steady, both, other]) expect(errorsOf(await report(doc))).toBe('');
    expect(volume(await report(other), 'Dry Weather Inflow')).toBeGreaterThan(0);
  });

  it('is there for a pond and a divider too', () => {
    expect(fields(BASE, { kind: 'storage', id: 'Pond' }).map((one) => one.id)).toEqual(expect.arrayContaining(['dwf', 'inflow-series']));
  });
});

describe('an inflow that follows a time series', () => {
  it('offers the series that no rain gauge reads, because SWMM stops at one that a gauge reads', async () => {
    expect(seriesFor(BASE, 'other')).toEqual(['Sewage', 'Levels']);
    expect(field(BASE, 'inflow-series').choices).toEqual([['', 'None'], ['Sewage', 'Sewage'], ['Levels', 'Levels']]);
    // The engine on the series of the gauge as an inflow.
    const rain = parseDoc(`${writeDoc(BASE)}\n[INFLOWS]\nMH1  FLOW  Storm  FLOW  1.0  1.0\n`);
    expect(errorsOf(await report(rain))).toMatch(/ERROR \d+/);
    // The form shows such a line as it is, and says what is wrong with it.
    expect(field(rain, 'inflow-series').choices?.[1]).toEqual(['Storm', 'Storm, which is the rain of Gauge as well']);
    expect(field(rain, 'inflow-series').hint).toContain('SWMM stops');
    // And the other way: a gauge is offered the series that nothing else uses.
    const used = set(BASE, 'inflow-series', 'Sewage');
    expect(seriesFor(used, 'rain')).toEqual(['Levels', 'Storm']);
    expect(field(used, 'gage-series', { kind: 'gage', id: 'Gauge' }).choices?.map(([value]) => value)).toEqual(['Levels', 'Storm', '\n']);
  });

  it('writes the line that SWMM reads, with what each reading is multiplied by', async () => {
    const before = await report(BASE);
    const coming = set(BASE, 'inflow-series', 'Sewage');
    expect(rows(coming, 'INFLOWS')).toEqual(['MH1 FLOW Sewage FLOW 1.0 1.0']);
    expect(field(coming, 'inflow-scale').value).toBe('1.0');
    const doubled = set(coming, 'inflow-scale', '2');
    expect(rows(doubled, 'INFLOWS')).toEqual(['MH1 FLOW Sewage FLOW 1.0 2']);
    const [once, twice] = [await report(coming), await report(doubled)];
    expect(errorsOf(once)).toBe('');
    expect(volume(before, 'External Inflow')).toBe(0);
    expect(volume(once, 'External Inflow')).toBeGreaterThan(0);
    expect(volume(twice, 'External Inflow') / volume(once, 'External Inflow')).toBeCloseTo(2, 1);
    // Another series keeps the multiplier, and none takes the line out.
    expect(rows(set(doubled, 'inflow-series', 'Levels'), 'INFLOWS')).toEqual(['MH1 FLOW Levels FLOW 1.0 2']);
    expect(rows(set(doubled, 'inflow-series', ''), 'INFLOWS')).toEqual([]);
    expect('problem' in field(coming, 'inflow-scale').set(coming, 'twice')).toBe(true);
  });

  it('keeps a line that carries a steady part of its own, and the lines of what the water carries', () => {
    const doc = parseDoc(`${writeDoc(BASE)}\n[POLLUTANTS]\nTSS  MG/L  0  0  0  0\n[INFLOWS]\nMH1  TSS  Sewage  CONCEN  1.0  1.0\nMH1  FLOW  Sewage  FLOW  1.0  1.0  4  Hours\n`);
    const none = set(doc, 'inflow-series', '');
    expect(rows(none, 'INFLOWS')).toEqual(['MH1 TSS Sewage CONCEN 1.0 1.0', 'MH1 FLOW  FLOW 1.0 1.0 4 Hours']);
    expect(writeDoc(none)).toContain('""');
    expect(rows(set(doc, 'inflow-scale', '0.5'), 'INFLOWS')).toEqual(['MH1 TSS Sewage CONCEN 1.0 1.0', 'MH1 FLOW Sewage FLOW 1.0 0.5 4 Hours']);
  });

  it('offers an outfall the same series for its water level', () => {
    const outfall: Ref = { kind: 'outfall', id: 'Creek' };
    const levels = set(BASE, 'outfall-type', 'TIMESERIES', outfall);
    expect(field(levels, 'outfall-data', outfall).value).toBe('Sewage');
    expect(field(levels, 'outfall-data', outfall).choices).toEqual([['Sewage', 'Sewage'], ['Levels', 'Levels']]);
  });
});
