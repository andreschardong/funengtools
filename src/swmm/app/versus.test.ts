import { describe, expect, it } from 'vitest';
import { differencesOf } from '../../compare/diff';
import { parseModel } from '../../compare/model';
import { type Change, compareRuns, type Run } from '../results/compare';
import { type Output, readOutput } from '../results/read';
import { readReport } from '../results/report';
import { AFTER_REPORT, afterOutput, BEFORE_REPORT, beforeOutput } from '../results/sample';
import { alignerOf, differenceText, familyOfPart, headlineOf, moveOf, partName, valueOf, type Units } from './versus';

const UNIT: Units = { flow: 'L/s', depth: 'm', volume: 'm³', rain: 'mm', speed: 'm/s' };
const LONG = 'Manhole-at-the-corner-of-the-long-street';
// The last pipe is 0.3 m before and 0.6 m after.
const before: Run = { output: readOutput(beforeOutput()), report: readReport(BEFORE_REPORT) };
const after: Run = { output: readOutput(afterOutput()), report: readReport(AFTER_REPORT) };
const change = (measure: Change['measure'], from: number, to: number, changed = true): Change => ({
  key: 'k', label: 'L', measure, before: from, after: to, difference: to - from, percent: from === 0 ? null : ((to - from) / Math.abs(from)) * 100, changed, source: 'report',
});

describe('what a change did, in one sentence', () => {
  it('counts the floods and the full pipes that went, and names the outfall', () => {
    expect(headlineOf(compareRuns(before, after), UNIT)).toBe('2 nodes no longer flood, 2 pipes no longer run full and the peak at Creek is up 109%');
  });

  it('says the same the other way round', () => {
    expect(headlineOf(compareRuns(after, before), UNIT)).toBe('2 nodes flood that did not, 2 pipes run full that did not and the peak at Creek is down 52%');
  });

  it('has nothing to say about a run and itself', () => {
    expect(headlineOf(compareRuns(before, before), UNIT)).toBeNull();
  });

  it('names a single node, and counts the parts when nothing came or went', () => {
    const found = compareRuns(before, after);
    const one = { ...found, flags: found.flags.filter(({ type, id }) => type === 'no-longer-flooded' && id === 'A') };
    expect(headlineOf(one, UNIT)).toBe('A no longer floods');
    expect(headlineOf({ ...found, flags: [] }, UNIT)).toMatch(/^no flood or full pipe came or went, but \d+ parts changed by more than 1%$/);
  });

  it('says whether less water comes out when the flood only moved', () => {
    const found = compareRuns(before, before);
    const flood = (id: string, from: number, to: number) => ({ kind: 'node' as const, id, type: 'junction', changes: [{ ...change('volume', from, to), key: 'floodVolume' }], changed: true, score: 1, flag: null, lead: null });
    expect(headlineOf({ ...found, objects: [flood('A', 16, 1), flood('B', 3, 17)] }, UNIT)).toBe('5.3% less water comes out in all');
    expect(headlineOf({ ...found, objects: [flood('A', 10, 12), flood('B', 10, 18)] }, UNIT)).toBe('50% more water comes out in all');
  });
});

describe('the rows of a comparison', () => {
  it('leads each part with what its flag is about', () => {
    const rows = compareRuns(before, after).objects.map(({ id, lead, flag }) => [id, lead?.label, lead && valueOf(lead, lead.before, UNIT), lead && valueOf(lead, lead.after, UNIT), lead && moveOf(lead, flag, UNIT)]);
    expect(rows).toEqual([
      [LONG, 'Flood volume', '91 m³', '0 m³', 'no longer floods'],
      // The report rounds this flood to no volume at all, so its rate says more.
      ['A', 'Peak flooding', '58.4 L/s', '0 L/s', 'no longer floods'],
      ['Creek', 'Peak outfall flow', '166 L/s', '348 L/s', '+109%'],
      ['P2', 'Full at an end for', '29 min', 'never', 'no longer full'],
      ['P1', 'Full at an end for', '23 min', 'never', 'no longer full'],
      ['North-lot-behind-the-arena', undefined, null, null, null],
    ]);
  });

  it('writes a share in points, a time in minutes and a new value as what was added', () => {
    expect(moveOf(change('ratio', 0.8, 0.95), null, UNIT)).toBe('+15 points');
    expect(moveOf(change('ratio', 1.28, 1.04), null, UNIT)).toBe('−24 points');
    expect(moveOf(change('percent', -0.1, 0.4), null, UNIT)).toBe('+0.5 points');
    expect(moveOf(change('flow', 0, 12.5), null, UNIT)).toBe('+12.5 L/s');
    expect(moveOf(change('length', 2, 1.5), null, UNIT)).toBe('−25%');
    expect(moveOf(change('length', 2, 2.001, false), null, UNIT)).toBe('same');
    // Three minutes is within what SWMM's own tolerances move, but nobody would call 22 and 19 the same.
    expect(moveOf(change('hours', 22 / 60, 19 / 60, false), null, UNIT)).toBe('about the same');
    expect(valueOf(change('hours', 0, 0), 0.5, UNIT)).toBe('30 min');
    expect(valueOf(change('hours', 0, 0), 2.5, UNIT)).toBe('2.5 h');
    expect(valueOf(change('ratio', 0, 0), 1.386, UNIT)).toBe('139%');
    expect(valueOf(change('percent', 0, 0), -0.12, UNIT)).toBe('−0.1%');
    expect(valueOf(change('volume', 0, 0), 1234.5, UNIT)).toBe('1,230 m³');
  });
});

describe('what is different in the model', () => {
  const old = parseModel('[OPTIONS]\nFLOW_UNITS LPS\nROUTING_STEP 30\n[JUNCTIONS]\nA 101 1.5\nB 100 1.5\n[OUTFALLS]\nOut 99 FREE\n[CONDUITS]\nP1 A B 60 0.013 0 0\nP2 B Out 60 0.013 0 0\n[XSECTIONS]\nP1 CIRCULAR 0.3 0 0 0\nP2 CIRCULAR 0.3 0 0 0\n[TIMESERIES]\nStorm 0:00 20\nStorm 0:10 90\n');
  const now = parseModel('[OPTIONS]\nFLOW_UNITS LPS\nROUTING_STEP 5\n[JUNCTIONS]\nA 101 1.5\nB 100 2.5\nC 100 1\n[OUTFALLS]\nOut 99 FREE\n[CONDUITS]\nP1 A B 60 0.011 0 0\nP2 B Out 80 0.013 0 0\n[XSECTIONS]\nP1 RECT_CLOSED 0.6 0.9 0 0\nP2 CIRCULAR 0.45 0 0 0\n[TIMESERIES]\nStorm 0:00 20\nStorm 0:10 120\n');
  const told = (from: typeof old, to: typeof old): string[] => differencesOf(from, to).map((difference) => `${partName(difference.kind)} ${difference.name}: ${differenceText(difference, to)}`);

  it('gives each part a line, with its first changes', () => {
    expect(told(old, now)).toEqual([
      'Option ROUTING_STEP: Setting: 30 → 5 (−83%)',
      'Time series Storm: Rows (2 before, 2 after): 0:10 90 → 0:10 120',
      'Pipe P1: Roughness n: 0.013 → 0.011 (−15%); Shape: CIRCULAR → RECT_CLOSED; Height or diameter: 0.3 m → 0.6 m (+100%); and 1 more change',
      'Pipe P2: Length: 60 m → 80 m (+33%); Height or diameter: 0.3 m → 0.45 m (+50%)',
      'Junction C: new',
      'Junction B: Maximum depth: 1.5 m → 2.5 m (+67%)',
    ]);
    expect(told(now, old)).toContain('Junction C: gone');
  });

  it('knows which parts are on the map', () => {
    expect((['Conduit', 'Weir', 'Storage', 'Subcatchment', 'Rain gauge', 'Option', 'Time series'] as const).map(familyOfPart)).toEqual(['link', 'link', 'node', 'subcatchment', 'gage', null, null]);
  });
});

describe('the version before on the times of this run', () => {
  const output = (start: number, step: number, periods: number): Output => ({ reportStep: step, periods, time: (period: number) => start + (period + 1) * step * 1000 }) as Output;

  it('keeps a run of the same times as it is', () => {
    expect([...(alignerOf(output(0, 600, 4), output(0, 600, 4)) as NonNullable<ReturnType<typeof alignerOf>>)([1, 2, 3, 4])]).toEqual([1, 2, 3, 4]);
  });

  it('leaves a gap where the other run has no value', () => {
    // This run starts two steps later and goes on for longer.
    expect([...(alignerOf(output(1_200_000, 600, 4), output(0, 600, 4)) as NonNullable<ReturnType<typeof alignerOf>>)([1, 2, 3, 4])]).toEqual([3, 4, NaN, NaN]);
    expect([...(alignerOf(output(0, 600, 3), output(600_000, 600, 4)) as NonNullable<ReturnType<typeof alignerOf>>)([1, 2, 3, 4])]).toEqual([NaN, 1, 2]);
  });

  it('draws nothing for a run that reports at other times', () => {
    expect(alignerOf(output(0, 600, 4), output(0, 300, 8))).toBeNull();
    expect(alignerOf(output(0, 600, 4), output(90_000, 600, 4))).toBeNull();
    expect(alignerOf(output(0, 600, 4), output(86_400_000, 600, 4))).toBeNull();
  });
});
