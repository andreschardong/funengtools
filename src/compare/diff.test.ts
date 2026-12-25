import { expect, it } from 'vitest';
import { differencesOf, movedOnMap } from './diff';
import { looksLikeModel, parseModel, words } from './model';
import { dayOf } from './rain';
import { AFTER, BEFORE } from './sample';
import { totalsOf } from './totals';

const compare = (before: string, after: string): string[] => differencesOf(parseModel(before), parseModel(after))
  .map(({ kind, name, was, how, changes }) => `${kind} ${was ? `${was} > ` : ''}${name} ${how}${how === 'changed' ? `: ${changes.map(({ label, before: from, after: to }) => `${label} ${from} > ${to}`).join(', ')}` : ''}`);

it('says nothing about layout, comments, capitals and other ways to write a number', () => {
  const same = BEFORE.replace('65      0.013', '65.0   .0130').replace('P2      CIRCULAR', 'p2\tcircular ').replace(/\n/g, '\r\n').replace('[JUNCTIONS]', '; a comment\r\n[junctions]').replace('P1      MH1   MH2    65      0.013  0   0', 'P1 MH1 MH2 65 0.013 0 0 0 0 ; hi').replace('ROUTING_STEP         5', 'ROUTING_STEP 0:00:05');
  expect(compare(BEFORE, same)).toEqual([]);
});

it('lists what the second sample changes', () => {
  expect(compare(BEFORE, AFTER)).toEqual([
    'Rain gauge Gauge changed: Time series 5-year > 100-year',
    'Time series 5-year removed', 'Time series 100-year added',
    'Subcatchment Shops added', 'Subcatchment East changed: Impervious 60 > 0.60', 'Subcatchment School changed: Area 2.10 > 2.60, Impervious 42 > 58',
    'Conduit P1 changed: Roughness n 0.013 > 0.13', 'Conduit P2 changed: Height or diameter 0.525 > 0.600', 'Conduit P4 changed: Height or diameter 0.750 > 0.675',
    'Junction MH4 changed: Invert elevation 99.10 > 99.91',
  ]);
});

it('sees a new name as a new name, also where others point to it', () => {
  expect(compare(BEFORE, BEFORE.replaceAll('MH2', 'STM-2'))).toEqual(['Junction MH2 > STM-2 renamed']);
});

it('sees one new row in a series as one new row', () => {
  const [change] = differencesOf(parseModel(BEFORE), parseModel(BEFORE.replace('5-year  0:20  42', '5-year  0:15  20\n5-year  0:20  42')));
  expect(change?.changes).toMatchObject([{ label: 'Rows (9 before, 10 after)', before: '9 rows', after: '0:15 20' }]);
});

it('reads series with many pairs on a line, and quotes', () => {
  expect(compare('[TIMESERIES]\nA 0:00 1 0:10 2\nA 0:20 3', '[TIMESERIES]\nA 0 1\nA 0:10 2\nA 0:20 3')).toEqual([]);
  expect(words('"North end" "" x;y')).toEqual(['North end', '', 'x']);
});

it('names the settings of the climate by their section, for some begin with the same word', () => {
  const climate = (sun: string, air: string, more: string): string => `[EVAPORATION]\nTIMESERIES ${sun}\nDRY_ONLY NO\n[TEMPERATURE]\nTIMESERIES ${air}\n[ADJUSTMENTS]\nEVAPORATION ${more}\n`;
  const before = climate('Sun', 'Air', '0 0 0 0 0 0 0 0 0 0 0 0');
  expect(compare(before, climate('Haze', 'Air', '0 0 0 0 0 0 0 0 0 0 0 0'))).toEqual(['Climate Evaporation TIMESERIES changed: Setting Sun > Haze']);
  expect(compare(before, climate('Sun', 'Frost', '0 0 0 0 0 0 0 0 0 0 0 0'))).toEqual(['Climate Temperature TIMESERIES changed: Setting Air > Frost']);
  expect(compare(before, climate('Sun', 'Air', '0 0 0 0 0 0 1 0 0 0 0 0'))).toEqual(['Climate Adjustments EVAPORATION changed: Setting 0 0 0 0 0 0 0 0 0 0 0 0 > 0 0 0 0 0 0 1 0 0 0 0 0']);
  expect(compare('[EVAPORATION]\nCONSTANT 3\n', '[EVAPORATION]\nCONSTANT 4\n')).toEqual(['Climate Evaporation CONSTANT changed: Setting 3 > 4']);
});

it('sees a change in a setting that a file has for each subcatchment or kind of ground, and in a list over many lines', () => {
  const file = (first: string, bare: string, node: string): string => `[TEMPERATURE]\nADC IMPERVIOUS ${bare} 1\nADC PERVIOUS 1 1\n[ADJUSTMENTS]\nN-PERV East ${first}\nN-PERV West Wet\n[REPORT]\nNODES ${node} MH2\nNODES MH3\n`;
  const before = file('Dry', '1', 'MH1');
  expect(compare(before, before)).toEqual([]);
  // Each of these is on a line that a later one of the same first word follows.
  expect(compare(before, file('Wet', '1', 'MH1'))).toEqual(['Climate Adjustments N-PERV East changed: Setting Dry > Wet']);
  expect(compare(before, file('Dry', '0.5', 'MH1'))).toEqual(['Climate Temperature ADC IMPERVIOUS changed: Setting 1 1 > 0.5 1']);
  expect(compare(before, file('Dry', '1', 'MH9'))).toEqual(['Report setting NODES changed: Setting MH1 MH2 MH3 > MH2 MH3 MH9']);
});

it('sees a change in a line that SWMM stops at, and in one that it reads in its own way', () => {
  const file = (...lines: string[]): string => `[TIMESERIES]\n${lines.map((line) => `A ${line}`).join('\n')}\n`;
  // Nobody has a reading at noon in words, and the first of July is not 01/07 to SWMM.
  expect(compare(file('0:00 1', 'noon 2'), file('0:00 1', 'noon 3'))).toEqual(['Time series A changed: Rows (2 before, 2 after) noon 2 > noon 3']);
  expect(compare(file('0:00 1', 'noon 2'), file('0:00 1'))).toEqual(['Time series A changed: Rows (2 before, 1 after) noon 2 > 1 row']);
  expect(compare(file('7/1/2026 0:00 1', '6:00 2'), file('07/01/2026 0:00 1 6 2'))).toEqual([]);
  expect(compare(file('01/07/2026 0:00 1'), file('07/01/2026 0:00 1'))).toEqual(['Time series A changed: Rows (1 before, 1 after) 2026-01-07 00:00 1 > 2026-07-01 00:00 1']);
  expect(compare(file('FILE a.dat', '0:00 1'), file('FILE b.dat', '0:00 1'))).toEqual(['Time series A changed: File a.dat > b.dat']);
});

it('gives a reading its seconds, and one with no date before it its time alone', () => {
  const file = (...lines: string[]): string => `[TIMESERIES]\n${lines.map((line) => `A ${line}`).join('\n')}\n`;
  expect(compare(file('0:00:30 1'), file('0:01 1'))).toEqual(['Time series A changed: Rows (1 before, 1 after) 0:00:30 1 > 0:01 1']);
  expect(compare(file('07/01/2026 1:00:30 1'), file('07/01/2026 1:01 1'))).toEqual(['Time series A changed: Rows (1 before, 1 after) 2026-07-01 01:00:30 1 > 2026-07-01 01:01 1']);
  expect(compare(file('0.99999 1'), file('0:59:59 1'))).toEqual(['Time series A changed: Rows (1 before, 1 after) 1:00 1 > 0:59:59 1']);
  const mixed = (first: string, second: string): string => file(`${first} 1`, `07/02/2026 ${second} 2`);
  expect(compare(mixed('0:00', '5:00'), mixed('3:00', '5:00'))).toEqual(['Time series A changed: Rows (2 before, 2 after) 0:00 1 > 3:00 1']);
  expect(compare(mixed('0:00', '5:00'), mixed('0:00', '6:00'))).toEqual(['Time series A changed: Rows (2 before, 2 after) 2026-07-02 05:00 2 > 2026-07-02 06:00 2']);
});

it('knows which nodes the lines of a report name together', () => {
  const nodes = (...lines: string[]): string => `[REPORT]\n${lines.map((line) => `NODES ${line}`).join('\n')}\n`;
  expect(compare(nodes('J1', 'J2 J3'), nodes('J1 J2', 'J3 j1'))).toEqual([]);
  expect(compare(nodes('J2 J1'), nodes('J1', 'J2'))).toEqual([]);
  // The last line says whether it is all of them, none or the ones that are named.
  expect(compare(nodes('NONE', 'all'), nodes('ALL'))).toEqual([]);
  expect(compare(nodes('ALL', 'J1'), nodes('J1'))).toEqual([]);
  expect(compare(nodes('J1', 'ALL'), nodes('ALL'))).toEqual([]);
  expect(compare(nodes('ALL'), nodes('ALL', 'NONE'))).toEqual(['Report setting NODES changed: Setting ALL > NONE']);
  expect(compare(nodes('J1', 'NONE'), nodes('NONE'))).toEqual(['Report setting NODES changed: Setting J1 NONE > NONE']);
});

it('takes a time that no calendar has, and a list of the report that is thousands of lines long', () => {
  expect(compare('[TIMESERIES]\nA 07/01/2026 1e12 1\n', '[TIMESERIES]\nA 07/01/2026 1e12 2\n')).toHaveLength(1);
  const nodes = (last: string): string => `[REPORT]\n${Array.from({ length: 5000 }, (_, i) => `NODES J${i} K${i}`).join('\n')}\nNODES ${last}\n`;
  const [change, ...others] = differencesOf(parseModel(nodes('X')), parseModel(nodes('Y')));
  expect(others).toEqual([]);
  expect(change).toMatchObject({ kind: 'Report setting', name: 'NODES', changes: [{ label: 'Setting', before: expect.stringMatching(/ K999 X$/), after: expect.stringMatching(/ K999 Y$/) }] });
});

it('takes no day that is not there for a date', () => {
  expect(dayOf('06/30/2026')).toBe(Date.UTC(2026, 5, 30) / 3_600_000);
  expect(dayOf('Jun-30-2026')).toBe(dayOf('6/30/2026'));
  expect(dayOf('02/29/2028')).not.toBeNull();
  for (const none of ['30/06/2026', '02/29/2026', '13/01/2026', '06/31/2026', 'Foo-01-2026']) expect(dayOf(none)).toBeNull();
});

it('counts moves on the map apart', () => {
  const [before, after] = [`${BEFORE}[COORDINATES]\nMH1 1 1\nMH2 2 2\n`, `${BEFORE}[COORDINATES]\nMH1 1 1\nMH2 2 3\n`];
  expect(compare(before, after)).toEqual([]);
  expect(movedOnMap(parseModel(before), parseModel(after))).toBe(1);
});

it('adds up areas and rain', () => {
  const totals = Object.fromEntries(totalsOf(parseModel(BEFORE), parseModel(AFTER)).map(({ label, before, after }) => [label, [before, after]]));
  expect(totals['Total area']?.map((value) => value?.toFixed(2))).toEqual(['5.80', '7.20']);
  // SWMM 5.2.4 gives 43.667 mm and 85.500 mm for these two.
  expect(totals['Rain at Gauge']?.map((value) => value?.toFixed(3))).toEqual(['43.667', '85.500']);
});

it('tells a model from another text', () => {
  expect(looksLikeModel(parseModel(BEFORE))).toBe(true);
  expect(looksLikeModel(parseModel('EPA STORM WATER MANAGEMENT MODEL\n[x]'))).toBe(false);
});
