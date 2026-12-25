import { describe, expect, it } from 'vitest';
import { checkModel } from './checks';
import { key, parseModel } from './model';
import { fallOf, gaugesOf, seriesOf } from './rain';
import { AFTER, BEFORE } from './sample';
import { totalsOf } from './totals';

/** The good sample with one thing broken, and what the page should say. The same list is given to EPA's own program. */
export const BROKEN: readonly (readonly [id: string, level: 'stop' | 'look', from: string | RegExp, to: string])[] = [
  ['twice', 'stop', 'MH2     100.55   2.8\n', 'MH2     100.55   2.8\nMH1     100.9  2\n'],
  ['lost', 'stop', 'P1      MH1   MH2', 'P1      MH1   MH22'],
  ['lost', 'stop', 'East    Gauge    MH2', 'East    Gauge    MH9'],
  ['lost', 'stop', 'East    Gauge ', 'East    Gage '],
  ['lost', 'stop', 'TIMESERIES 5-year', 'TIMESERIES 50-year'],
  ['shapeless', 'stop', 'P2      CIRCULAR  0.525  0  0  0  1\n', ''],
  ['impossible', 'stop', '75      0.013', '0      0.013'],
  ['impossible', 'stop', '75      0.013', '75      0'],
  ['impossible', 'stop', 'CIRCULAR  0.525', 'CIRCULAR  0'],
  ['uphill', 'look', '99.10', '99.91'],
  ['uphill', 'stop', /DYNWAVE([^]*)99\.10/, 'KINWAVE$199.91'],
  ['flat', 'look', '99.10', '99.80'],
  ['steep', 'look', '70      0.013', '0.5      0.013'],
  ['sinking', 'look', '70      0.013  0   0', '70      0.013  -0.2   0'],
  ['rim', 'look', '99.80    3.0', '99.80    0.6'],
  ['shrinks', 'look', 'P3      CIRCULAR  0.750', 'P3      CIRCULAR  0.300'],
  ['rough', 'look', '65      0.013', '65      0.13'],
  ['no-outfall', 'stop', /\[OUTFALLS\]\nCreek {3}98.40 {2}FREE {2}NO/, '[JUNCTIONS]\nCreek   98.40  3'],
  ['stuck', 'look', 'P4      MH4   Creek', 'P4      Creek   MH4'],
  ['alone', 'look', 'MH4     99.10    3.1', 'MH4     99.10    3.1\nMH5     99.10    3.1'],
  ['busy', 'stop', 'P2      MH2   MH3', 'P2      MH2   Creek'],
  ['circles', 'look', 'East    Gauge    MH2', 'East    Gauge    East'],
  ['fraction', 'look', '0.85  60', '0.85  0.60'],
  ['too-much', 'look', '0.85  60', '0.85  160'],
  ['no-size', 'look', '60      110', '60      0'],
  ['far', 'look', '60      110', '60      11'],
  ['lids', 'stop', '[TIMESERIES]', '[LID_CONTROLS]\nBox BC\nBox SURFACE 150 0 0 0 0\nBox SOIL 500 0.5 0.2 0.1 50 10 80\nBox STORAGE 300 0.6 13 0\nBox DRAIN 0 0.5 0 0\n\n[LID_USAGE]\nEast Box 1 9000 10 0 100 0\n\n[TIMESERIES]'],
  ['drowned', 'stop', '100.55   2.8', '100.55   2.8  3'],
  ['ignored', 'look', 'LINK_OFFSETS', 'IGNORE_RAINFALL YES\nLINK_OFFSETS'],
  ['backwards', 'stop', 'END_DATE             07/01/2026', 'END_DATE             06/01/2026'],
  ['missed', 'look', /5-year {2}(\d)/g, '5-year  2$1'],
  ['cut', 'look', '06:00:00', '01:00:00'],
  ['pace', 'look', 'INTENSITY 0:10', 'INTENSITY 0:05'],
];
export const broken = (from: string | RegExp, to: string): string => BEFORE.replace(from, to);

describe('what the page finds', () => {
  it('leaves a good model alone', () => {
    expect(checkModel(parseModel(BEFORE))).toEqual([]);
  });

  it.each(BROKEN)('finds %s, which is something to %s', (id, level, from, to) => {
    const text = broken(from, to);
    expect(text).not.toBe(BEFORE);
    const found = checkModel(parseModel(text)).find((finding) => finding.id === id);
    expect(found?.level).toBe(level);
  });

  it('finds the mistakes in the second sample', () => {
    expect(checkModel(parseModel(AFTER)).map(({ id, items }) => [id, items.map(({ name }) => name)])).toEqual([
      ['uphill', ['P3']], ['shrinks', ['P3']], ['rough', ['P1']], ['fraction', ['East']],
    ]);
  });

  it('reads the times of the run as SWMM does, however loosely they are written', () => {
    const early = (day: string, time: string): string[] => checkModel(parseModel(BEFORE.replace(/END_DATE.*/, `END_DATE ${day}`).replace(/END_TIME.*/, `END_TIME ${time}`))).map(({ id }) => id);
    expect(early('7-1-2026', '6:00:00.0')).toEqual([]);
    // One o'clock is before the rain is over, and the day before is before the start.
    expect(early('Jul-01-2026', '1:00am')).toEqual(['cut']);
    expect(early('6/30/2026', '23:00:00')).toEqual(['backwards', 'missed']);
  });

  it('counts a reading with no date before it from the start of the run, also where others have one', () => {
    const mixed = BEFORE.replace(/(\n5-year +)0:10/, '$107/01/2026 0:10');
    expect(mixed).not.toBe(BEFORE);
    expect(checkModel(parseModel(mixed))).toEqual([]);
    const lasts = (text: string): number | undefined => gaugesOf(parseModel(text)).filter(({ name }) => key(name) === 'GAUGE').map((gauge) => fallOf(gauge, seriesOf(parseModel(text)))?.hours)[0];
    const early = (text: string): string => text.replace(/(\n5-year +0:00 +)\S+/, '$16');
    expect(lasts(early(BEFORE))).toBeGreaterThan(1);
    expect(lasts(early(mixed))).toBeCloseTo(lasts(early(BEFORE)) as number, 6);
  });

  it('has nothing to say of the pace of a rain whose times go back', () => {
    const back = BEFORE.replace(/\n5-year [^[]*/, '\n5-year  0:00  6\n5-year  1:00  3\n5-year  07/01/2026  0:20  2\n\n');
    expect(checkModel(parseModel(back)).map(({ id }) => id)).not.toContain('pace');
  });

  it('has nothing to say of the pace of a rain with one reading', () => {
    expect(checkModel(parseModel(BEFORE.replace(/\n5-year [^[]*/, '\n5-year  0:00  6\n\n')))).toEqual([]);
  });

  it('takes a time series of minutes that goes on for months', { timeout: 60_000 }, () => {
    const minutes = Array.from({ length: 150_000 }, (_, i) => `5-year  ${Math.floor(i / 60)}:${String(i % 60).padStart(2, '0')}  ${i < 120 ? 6 : 0}`).join('\n');
    const model = parseModel(BEFORE.replace(/\n5-year [^[]*/, `\n${minutes}\n\n`).replace(/INTENSITY\s+0:10/, 'INTENSITY 0:01'));
    expect(checkModel(model)).toEqual([]);
    expect(totalsOf(model, model).find(({ label }) => label === 'Rain at Gauge')?.before).toBeCloseTo(12, 6);
  });

  it('reads elevations as offsets where the file says so', () => {
    const text = BEFORE.replace('LINK_OFFSETS         DEPTH', 'LINK_OFFSETS         ELEVATION').replace('70      0.013  0   0', '70      0.013  99.90   *');
    expect(checkModel(parseModel(text)).map(({ id }) => id)).toEqual(['sinking', 'sinking'].slice(0, 1));
  });
});
