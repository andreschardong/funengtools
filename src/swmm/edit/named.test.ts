// The tables of a model: where each is used, which the engine itself is asked about, and how one is added, renamed,
// changed and taken out.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rowsOf } from '../../compare/model';
import { EXAMPLE } from '../app/example';
import { runCore } from '../engine/core';
import { changeRows, modelOf, parseDoc, writeDoc } from './doc';
import type { Doc } from './doc';
import { addTable, clashOf, patternOf, patternsOf, pointsOf, removeTable, renameTable, setCurveType, setNumbers, setPattern, setPatternType, tableNamed, tableProblem, tablesOf, takenLabel, usesOf } from './named';
import type { Table, TableKind } from './named';
import { remove } from './objects';
import { curveOf, seriesOf, setCurve, setSeries } from './tables';

const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
const report = async (doc: Doc): Promise<string> => (await runCore(writeDoc(doc), new Map(), () => {}, { wasmBinary })).report;
const errorsOf = (text: string): string => (text.match(/ERROR \d+[^\n]*/g) ?? []).join(' | ');
const must = (outcome: Doc | { problem: string }): Doc => {
  if ('problem' in outcome) throw new Error(outcome.problem);
  return outcome;
};
const problemOf = (outcome: Doc | { problem: string }): string => ('problem' in outcome ? outcome.problem : '');

/** The example with lines put at the head of a section, or in a new section where it has none. */
const plus = (text: string, section: string, lines: string): string => (text.includes(`[${section}]`) ? text.replace(`[${section}]`, `[${section}]\n${lines}`) : `${text}\n[${section}]\n${lines}\n`);
const build = (parts: readonly (readonly [string, string])[], swaps: readonly (readonly [string, string])[] = []): Doc => {
  let text = EXAMPLE;
  for (const [from, to] of swaps) {
    if (!text.includes(from)) throw new Error(`The example has no "${from}".`);
    text = text.replace(from, to);
  }
  for (const [section, lines] of parts) text = plus(text, section, lines);
  return parseDoc(text);
};
const ONES = (n: number): string => Array.from({ length: n }, () => '1.0').join(' ');
const HOME: Record<TableKind, 'TIMESERIES' | 'CURVES' | 'PATTERNS' | 'TRANSECTS'> = { series: 'TIMESERIES', curve: 'CURVES', pattern: 'PATTERNS', transect: 'TRANSECTS' };

interface Case { kind: TableKind; name: string; use: string; doc: Doc }
const RULE = (setting: string): readonly [string, string] => ['CONTROLS', `RULE R1\nIF NODE Pond DEPTH > 1\nTHEN ORIFICE O1 SETTING = ${setting}`];
const INFLOW_SERIES: readonly [string, string] = ['TIMESERIES', 'Base_in  0:00  1\nBase_in  2:00  3'];
const POLLUTION: readonly (readonly [string, string])[] = [['POLLUTANTS', 'TSS  MG/L  0  0  0  0'], ['LANDUSES', 'Res']];
const CASES: readonly Case[] = [
  { kind: 'series', name: 'Storm', use: 'the rain of Gauge', doc: build([]) },
  { kind: 'series', name: 'Base_in', use: 'the inflow at MH1', doc: build([INFLOW_SERIES, ['INFLOWS', 'MH1  FLOW  Base_in  FLOW  1.0  1.0']]) },
  { kind: 'series', name: 'Base_in', use: 'the TSS that comes in at MH1', doc: build([INFLOW_SERIES, ...POLLUTION, ['INFLOWS', 'MH1  TSS  Base_in  CONCEN  1.0  1.0']]) },
  { kind: 'series', name: 'Levels', use: 'the water level at Creek', doc: build([['TIMESERIES', 'Levels  0:00  98.0\nLevels  6:00  98.3']], [['Creek   97.90   FREE  NO', 'Creek   97.90   TIMESERIES  Levels  NO']]) },
  { kind: 'series', name: 'Dry', use: 'the evaporation', doc: build([['TIMESERIES', 'Dry  0:00  2\nDry  12:00  4'], ['EVAPORATION', 'TIMESERIES  Dry']]) },
  { kind: 'series', name: 'Air', use: 'the air temperature', doc: build([['TIMESERIES', 'Air  0:00  12\nAir  12:00  21'], ['TEMPERATURE', 'TIMESERIES  Air']]) },
  { kind: 'series', name: 'Loads', use: 'the build-up of TSS on Res', doc: build([['TIMESERIES', 'Loads  0:00  1\nLoads  12:00  2'], ...POLLUTION, ['BUILDUP', 'Res  TSS  EXT  50  1  Loads  AREA']]) },
  { kind: 'series', name: 'Gates', use: 'the rule R1', doc: build([['TIMESERIES', 'Gates  0:00  1\nGates  3:00  0.5'], RULE('TIMESERIES Gates')]) },
  { kind: 'curve', name: 'Pond_area', use: 'the area of Pond', doc: build([]) },
  { kind: 'curve', name: 'Lift', use: 'the pump PU1', doc: build([['CURVES', 'Lift  PUMP4  0  0\nLift  2  50'], ['PUMPS', 'PU1  Pond  MH11  Lift  ON  0  0']]) },
  { kind: 'curve', name: 'Rate', use: 'the outlet OL1', doc: build([['CURVES', 'Rate  RATING  0  0\nRate  2  40'], ['OUTLETS', 'OL1  Pond  MH11  0  TABULAR/DEPTH  Rate  NO']]) },
  { kind: 'curve', name: 'Tide', use: 'the tide at Creek', doc: build([['CURVES', 'Tide  TIDAL  0  98.0\nTide  12  98.4\nTide  24  98.0']], [['Creek   97.90   FREE  NO', 'Creek   97.90   TIDAL  Tide  NO']]) },
  { kind: 'curve', name: 'Split', use: 'the divider DV1', doc: build([['CURVES', 'Split  DIVERSION  0  0\nSplit  100  40'], ['DIVIDERS', 'DV1  99.5  PD  TABULAR  Split  2  0  0  0'], ['CONDUITS', 'PD  DV1  MH11  50  0.013  0  0'], ['XSECTIONS', 'PD  CIRCULAR  0.3  0  0  0  1'], ['COORDINATES', 'DV1  600  300']]) },
  { kind: 'curve', name: 'Egg', use: 'the shape of P1', doc: build([['CURVES', 'Egg  SHAPE  0.0  0.0\nEgg  0.25  0.7\nEgg  0.5  1.0\nEgg  0.75  0.7\nEgg  1.0  0.0']], [['P1      CIRCULAR     0.375  0      0      0      1', 'P1      CUSTOM       0.375  Egg    0      0      1']]) },
  { kind: 'curve', name: 'Crest', use: 'the weir W1', doc: build([['CURVES', 'Crest  WEIR  0  1.6\nCrest  1  1.8']], [['W1      Pond  MH11  TRANSVERSE  1.6    1.7   NO     0       0', 'W1      Pond  MH11  TRANSVERSE  1.6    1.7   NO     0       0  YES  *  *  Crest']]) },
  { kind: 'curve', name: 'Caught', use: 'the inlet Grate', doc: build([['CURVES', 'Caught  DIVERSION  0  0\nCaught  100  60'], ['INLETS', 'Grate  CUSTOM  Caught']]) },
  { kind: 'curve', name: 'Under', use: 'the drain of Cell', doc: build([['CURVES', 'Under  CONTROL  0  0\nUnder  1  1'], ['LID_CONTROLS', 'Cell  BC\nCell  SURFACE  150  0.1  0.1  1  5\nCell  SOIL  500  0.5  0.2  0.1  0.5  10  3.5\nCell  STORAGE  300  0.75  0.5  0\nCell  DRAIN  0.5  0.5  0  6  0  0  Under']]) },
  { kind: 'curve', name: 'Gate', use: 'the rule R1', doc: build([['CURVES', 'Gate  CONTROL  0  0\nGate  2  1'], RULE('CURVE Gate')]) },
  { kind: 'pattern', name: 'Hours', use: 'the dry-weather flow at MH1', doc: build([['PATTERNS', `Hours  HOURLY  ${ONES(24)}\nDays  DAILY  ${ONES(7)}`], ['DWF', 'MH1  FLOW  0.5  Days  Hours']]) },
  { kind: 'pattern', name: 'Days', use: 'the dry-weather flow at MH1', doc: build([['PATTERNS', `Hours  HOURLY  ${ONES(24)}\nDays  DAILY  ${ONES(7)}`], ['DWF', 'MH1  FLOW  0.5  Days  Hours']]) },
  { kind: 'pattern', name: 'Hours', use: 'the inflow at MH1', doc: build([INFLOW_SERIES, ['PATTERNS', `Hours  HOURLY  ${ONES(24)}`], ['INFLOWS', 'MH1  FLOW  Base_in  FLOW  1.0  1.0  0.2  Hours']]) },
  { kind: 'pattern', name: 'Months', use: 'how fast the ground dries', doc: build([['PATTERNS', `Months  MONTHLY  ${ONES(12)}`], ['EVAPORATION', 'CONSTANT  0\nRECOVERY  Months']]) },
  { kind: 'pattern', name: 'Months', use: 'the N-PERV of Maple_1 by month', doc: build([['PATTERNS', `Months  MONTHLY  ${ONES(12)}`], ['ADJUSTMENTS', 'N-PERV  Maple_1  Months']]) },
  { kind: 'pattern', name: 'Months', use: 'the DSTORE of Maple_2 by month', doc: build([['PATTERNS', `Months  MONTHLY  ${ONES(12)}`], ['ADJUSTMENTS', 'DSTORE  Maple_2  Months']]) },
  { kind: 'pattern', name: 'Months', use: 'the INFIL of Maple_1 by month', doc: build([['PATTERNS', `Months  MONTHLY  ${ONES(12)}`], ['ADJUSTMENTS', 'INFIL  Maple_1  Months']]) },
  { kind: 'pattern', name: 'Months', use: 'the aquifer Aq1', doc: build([['PATTERNS', `Months  MONTHLY  ${ONES(12)}`], ['AQUIFERS', 'Aq1  0.5  0.15  0.30  5  10  15  0.35  14  0.002  95  96  0.3  Months']]) },
];

describe('where a table is used', () => {
  it.each(CASES.map((one) => [`${one.kind} ${one.name}: ${one.use}`, one] as const))('%s', async (_title, { kind, name, use, doc }) => {
    // The model is one that SWMM runs, and the page finds the use.
    expect(errorsOf(await report(doc))).toBe('');
    expect(usesOf(doc, kind, name)).toEqual([use]);
    // SWMM looks the table up by its name there: with another name in its own section alone, the run stops.
    const alone = changeRows(doc, HOME[kind], (row) => (row[0] === name ? ['Elsewhere', ...row.slice(1)] : undefined));
    expect(errorsOf(await report(alone))).toMatch(/ERROR \d+/);
    // Another name through the page goes to the use as well, and the run is as it was.
    const renamed = must(renameTable(doc, kind, name, 'Elsewhere'));
    expect(errorsOf(await report(renamed))).toBe('');
    expect(usesOf(renamed, kind, 'Elsewhere')).toEqual([use]);
    expect(usesOf(renamed, kind, name)).toEqual([]);
    expect(tableNamed(modelOf(renamed), kind, name)).toBeUndefined();
    // A table that is used stays, and the page says what uses it.
    expect(problemOf(removeTable(doc, kind, name))).toContain(use);
  });

  it('follows a name in any mix of capitals, as SWMM does, and leaves the notes of a rule alone', () => {
    const doc = build([['CURVES', 'Gate  CONTROL  0  0\nGate  2  1'], ['CONTROLS', 'RULE R1\nIF NODE Pond DEPTH > 1\nTHEN ORIFICE O1 SETTING = curve GATE  ; by the curve Gate']]);
    expect(usesOf(doc, 'curve', 'gate')).toEqual(['the rule R1']);
    const renamed = must(renameTable(doc, 'curve', 'GATE', 'Sluice'));
    expect(writeDoc(renamed)).toContain('THEN ORIFICE O1 SETTING = curve Sluice  ; by the curve Gate');
    const quoted = build([['CURVES', 'Gate  CONTROL  0  0\nGate  2  1'], RULE('CURVES "Gate"')]);
    expect(writeDoc(must(renameTable(quoted, 'curve', 'Gate', 'S$&1')))).toContain('THEN ORIFICE O1 SETTING = CURVES S$&1\n');
    expect(rowsOf(modelOf(renamed), 'CURVES').filter(([name]) => name === 'Sluice')).toHaveLength(2);
  });

  it('follows a name after any word that stands for the equals sign, since SWMM looks at none', async () => {
    for (const sign of ['IS', ':', '=>', '==']) {
      const doc = build([['CURVES', 'Gate  CONTROL  0  0\nGate  2  1'], ['CONTROLS', `RULE R1\nIF NODE Pond DEPTH > 1\nTHEN ORIFICE O1 SETTING ${sign} CURVE Gate`]]);
      expect(errorsOf(await report(doc))).toBe('');
      const renamed = must(renameTable(doc, 'curve', 'Gate', 'Sluice'));
      expect(writeDoc(renamed)).toContain(`THEN ORIFICE O1 SETTING ${sign} CURVE Sluice\n`);
      expect(errorsOf(await report(renamed))).toBe('');
    }
  }, 60_000);
});

describe('a table that a rule sets a gate by', () => {
  it('is used as long as the rule has it, though the gate is gone', () => {
    const doc = build([['CURVES', 'Gate  CONTROL  0  0\nGate  2  1'], RULE('CURVE Gate')]);
    const without = remove(doc, { kind: 'orifice', id: 'O1' }).doc;
    expect(usesOf(without, 'curve', 'Gate')).toEqual(['the rule R1']);
    expect(problemOf(removeTable(without, 'curve', 'Gate'))).toContain('the rule R1');
  });
});

describe('a time series that is something else already', () => {
  it('is named with that in a menu, and so is one that the model has not', () => {
    const doc = build([['EVAPORATION', 'TIMESERIES Storm']]);
    expect(takenLabel(doc, 'other', 'storm')).toBe('storm, which is the rain of Gauge and the evaporation as well');
    expect(takenLabel(doc, 'rain', 'Storm')).toBe('Storm, which is the evaporation as well');
    expect(takenLabel(doc, 'other', 'Snowfall')).toBe('Snowfall (not in the model)');
  });

  it('is told apart where only the evaporation has it, for that has a sentence of its own', () => {
    const both = build([['EVAPORATION', 'TIMESERIES Storm'], ['INFLOWS', 'MH1  FLOW  Storm  FLOW  1.0  1.0']]);
    expect(clashOf(both, 'rain', 'Storm')).toMatchObject({ byEvaporation: false, uses: 'the inflow at MH1 and the evaporation' });
    expect(clashOf(build([['EVAPORATION', 'TIMESERIES Storm']]), 'rain', 'Storm')).toMatchObject({ byEvaporation: true, uses: 'the evaporation' });
    expect(clashOf(build([]), 'rain', 'Storm')).toBeNull();
  });
});

describe('the tables of a model', () => {
  const doc = build([['CURVES', 'Lift  PUMP4  0  0\nLift  2  50'], ['PATTERNS', `Hours  HOURLY  ${ONES(6)}\nHours  ${ONES(6)}\nHours  ${ONES(6)}\nHours  ${ONES(6)}\nDays  daily  ${ONES(7)}`]]);

  it('lists the series, the curves and the patterns, each with its kind', () => {
    expect(tablesOf(modelOf(doc))).toEqual([
      { kind: 'series', name: 'Storm', type: '' }, { kind: 'curve', name: 'Lift', type: 'PUMP4' }, { kind: 'curve', name: 'Pond_area', type: 'STORAGE' },
      { kind: 'pattern', name: 'Hours', type: 'HOURLY' }, { kind: 'pattern', name: 'Days', type: 'DAILY' },
    ]);
    expect(patternsOf(modelOf(doc))).toHaveLength(2);
    expect(patternOf(modelOf(doc), 'hours').text.split('\n')).toHaveLength(24);
  });

  it('adds a table that SWMM takes as it stands, under a name that is free', async () => {
    let next = doc;
    const names: string[] = [];
    for (const kind of ['series', 'curve', 'pattern', 'series', 'curve', 'pattern'] as const) {
      const added = addTable(next, kind);
      names.push(added.name);
      next = added.doc;
    }
    expect(names).toEqual(['Series2', 'Curve3', 'Pattern3', 'Series3', 'Curve4', 'Pattern4']);
    expect(errorsOf(await report(next))).toBe('');
    expect(tablesOf(modelOf(next))).toHaveLength(11);
    // A model with no table of a kind gets the section too.
    const bare = addTable(build([]), 'pattern');
    expect(writeDoc(bare.doc)).toContain('[PATTERNS]');
    expect(errorsOf(await report(bare.doc))).toBe('');
  });

  it('takes out a table that nothing uses, and no other line', () => {
    const added = addTable(doc, 'curve');
    const out = must(removeTable(added.doc, 'curve', added.name));
    expect(writeDoc(out)).toBe(writeDoc(doc));
    expect(must(removeTable(doc, 'curve', 'Nowhere'))).toBe(doc);
  });

  it('refuses a name that is taken, empty or more than one word', () => {
    expect(problemOf(renameTable(doc, 'curve', 'Lift', 'pond_AREA'))).toBe('Another curve is called pond_AREA already.');
    expect(problemOf(renameTable(doc, 'curve', 'Lift', ''))).toBe('A curve needs a name.');
    expect(problemOf(renameTable(doc, 'series', 'Storm', 'the storm'))).toContain('one word');
    expect(problemOf(renameTable(doc, 'pattern', 'Nowhere', 'Hours2'))).toBe('The model has no pattern Nowhere.');
    // A curve and a series may share a name: SWMM keeps them apart.
    expect(problemOf(renameTable(doc, 'curve', 'Lift', 'Storm'))).toBe('');
    // The same name in other capitals is a change of the writing only.
    expect(writeDoc(must(renameTable(doc, 'curve', 'Lift', 'LIFT')))).toContain('LIFT');
    expect(must(renameTable(doc, 'curve', 'Lift', 'Lift'))).toBe(doc);
  });
});

describe('the numbers of a table', () => {
  const doc = build([['CURVES', 'Lift  PUMP4  0  0\nLift  2  50'], ['PATTERNS', `Days  DAILY  ${ONES(7)}`]]);
  const table = (kind: TableKind, name: string): Table => tableNamed(modelOf(doc), kind, name) as Table;

  it('takes readings, points and multipliers as lines of text', async () => {
    const series = must(setNumbers(doc, table('series', 'Storm'), '0:00 5\n0:30 40\n1:00 5'));
    expect(seriesOf(modelOf(series), 'Storm')).toEqual({ text: '0:00  5\n0:30  40\n1:00  5' });
    const curve = must(setNumbers(doc, table('curve', 'Lift'), '0 0\n1,5 30\n3 60'));
    expect(curveOf(modelOf(curve), 'Lift')).toEqual({ type: 'PUMP4', text: '0  0\n1.5  30\n3  60' });
    const pattern = must(setNumbers(doc, table('pattern', 'Days'), '0.8 1 1 1 1 1 0.7'));
    expect(patternOf(modelOf(pattern), 'Days')).toEqual({ type: 'DAILY', text: '0.8\n1\n1\n1\n1\n1\n0.7' });
    for (const next of [series, curve, pattern]) expect(errorsOf(await report(next))).toBe('');
  });

  it('stops where SWMM would: a time or a first number that does not go up', async () => {
    const late = '0:00 5\n0:30 40\n0:20 5';
    expect(problemOf(setNumbers(doc, table('series', 'Storm'), late))).toContain('Reading 3 is not later than reading 2');
    const back = '0 0\n2 50\n2 60';
    expect(problemOf(setNumbers(doc, table('curve', 'Lift'), back))).toBe('Line 3 begins with 2, after 2. The first numbers of a curve go up.');
    // The forms of a rain gauge and of a pond write through the same two, and refuse the same.
    expect(problemOf(setSeries(doc, 'Storm', late))).toContain('Reading 3');
    expect(problemOf(setCurve(doc, 'Lift', 'PUMP4', back))).toContain('Line 3');
    // The engine says the same of both, written into the file as they are.
    const asWritten = (section: 'TIMESERIES' | 'CURVES', name: string, lines: string): Doc => parseDoc(writeDoc(changeRows(doc, section, (row) => (row[0] === name ? null : undefined))).replace(`[${section}]`, `[${section}]\n${lines}`));
    expect(errorsOf(await report(asWritten('TIMESERIES', 'Storm', 'Storm 0:00 5\nStorm 0:30 40\nStorm 0:20 5')))).toMatch(/ERROR \d+/);
    expect(errorsOf(await report(asWritten('CURVES', 'Lift', 'Lift PUMP4 0 0\nLift 2 50\nLift 2 60')))).toMatch(/ERROR \d+/);
    // A date before a time says which day it is, and the day after may begin at midnight again.
    const days = must(setNumbers(doc, table('series', 'Storm'), '07/01/2026 23:00 5\n07/02/2026 0:00 9\n1:00 2'));
    expect(tableProblem(modelOf(days), table('series', 'Storm'))).toBeNull();
    expect(pointsOf(modelOf(days), table('series', 'Storm'))).toEqual([{ x: 23, y: 5 }, { x: 24, y: 9 }, { x: 25, y: 2 }]);
    expect(errorsOf(await report(days))).toBe('');
  });

  it('wants as many multipliers as the kind of pattern has', () => {
    expect(problemOf(setPattern(doc, 'Days', 'DAILY', '1 1 1'))).toBe('This kind of pattern has 7 multipliers, one for each day of the week, Sunday first. Here are 3.');
    expect(problemOf(setPattern(doc, 'Days', 'DAILY', '1 1 1 1 1 1 high'))).toBe('high is not a number.');
    expect(problemOf(setPattern(doc, 'Days', 'YEARLY', '1'))).toContain('MONTHLY, DAILY, HOURLY or WEEKEND');
  });

  it('gives a curve or a pattern another kind, and a pattern the multipliers that kind has', async () => {
    const curve = must(setCurveType(doc, 'Lift', 'PUMP2'));
    expect(curveOf(modelOf(curve), 'Lift')).toEqual({ type: 'PUMP2', text: '0  0\n2  50' });
    expect(problemOf(setCurveType(doc, 'Lift', 'PUMP9'))).toContain('PUMP9');
    const hourly = must(setPatternType(must(setPattern(doc, 'Days', 'DAILY', '0.8 1 1 1 1 1 0.7')), 'Days', 'HOURLY'));
    const factors = patternOf(modelOf(hourly), 'Days');
    expect(factors.type).toBe('HOURLY');
    expect(factors.text.split('\n')).toEqual(['0.8', '1', '1', '1', '1', '1', '0.7', ...Array.from({ length: 17 }, () => '1.0')]);
    const monthly = must(setPatternType(hourly, 'Days', 'MONTHLY'));
    expect(patternOf(modelOf(monthly), 'Days').text.split('\n')).toHaveLength(12);
    for (const next of [curve, hourly, monthly]) expect(errorsOf(await report(next))).toBe('');
    // A curve whose first line has no kind gets one.
    const bare = parseDoc(writeDoc(doc).replace('Lift  PUMP4  0  0', 'Lift  0  0'));
    expect(curveOf(modelOf(must(setCurveType(bare, 'Lift', 'PUMP4'))), 'Lift')).toEqual({ type: 'PUMP4', text: '0  0\n2  50' });
  });

  it('gives the numbers of each kind of table for its picture', () => {
    expect(pointsOf(modelOf(doc), table('curve', 'Lift'))).toEqual([{ x: 0, y: 0 }, { x: 2, y: 50 }]);
    expect(pointsOf(modelOf(doc), table('pattern', 'Days'))).toHaveLength(7);
    const storm = pointsOf(modelOf(doc), table('series', 'Storm'));
    expect(storm[0]).toEqual({ x: 0, y: 10 });
    expect(storm[1]?.x).toBeCloseTo(1 / 6, 9);
  });
});
