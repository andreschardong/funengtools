import { expect, it } from 'vitest';
import { differencesOf, movedOnMap } from './diff';
import { looksLikeModel, parseModel, words } from './model';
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
