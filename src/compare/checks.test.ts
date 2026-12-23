import { describe, expect, it } from 'vitest';
import { checkModel } from './checks';
import { parseModel } from './model';
import { AFTER, BEFORE } from './sample';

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

  it('reads elevations as offsets where the file says so', () => {
    const text = BEFORE.replace('LINK_OFFSETS         DEPTH', 'LINK_OFFSETS         ELEVATION').replace('70      0.013  0   0', '70      0.013  99.90   *');
    expect(checkModel(parseModel(text)).map(({ id }) => id)).toEqual(['sinking', 'sinking'].slice(0, 1));
  });
});
