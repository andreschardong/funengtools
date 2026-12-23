import { describe, expect, it } from 'vitest';
import { build, type Spec } from './build';
import { compareRuns, type Run } from './compare';
import { readOutput } from './read';
import { readReport } from './report';
import { AFTER_REPORT, afterOutput, BEFORE_REPORT, beforeOutput } from './sample';

const LONG = 'Manhole-at-the-corner-of-the-long-street';
const before: Run = { output: readOutput(beforeOutput()), report: readReport(BEFORE_REPORT) };
const after: Run = { output: readOutput(afterOutput()), report: readReport(AFTER_REPORT) };
const run = (spec: Spec): Run => ({ output: readOutput(build(spec)) });

describe('comparing two runs', () => {
  it('finds nothing between a run and itself', () => {
    const same = compareRuns(before, before);
    expect(same.objects.filter((o) => o.changed)).toEqual([]);
    expect([...same.flags, ...same.added, ...same.removed, ...same.system.filter((c) => c.changed)]).toEqual([]);
  });

  it('flags what a bigger pipe does', () => {
    const { flags, objects } = compareRuns(before, after);
    expect(flags.map((f) => `${f.type} ${f.id}`)).toEqual([
      `no-longer-flooded ${LONG}`, 'no-longer-flooded A', 'outfall-peak Creek', 'outfall-volume Creek',
      'no-longer-surcharged-link P2', 'no-longer-surcharged-link P1', `no-longer-surcharged-node ${LONG}`, 'no-longer-surcharged-node A',
    ]);
    expect(objects[0]?.id).toBe(LONG);
    expect(objects.slice(0, 3).map(({ id, flag, lead }) => [id, flag, lead?.key])).toEqual([[LONG, 'no-longer-flooded', 'floodVolume'], ['A', 'no-longer-flooded', 'peakFlooding'], ['Creek', 'outfall-peak', 'outfallPeak']]);
    expect(objects[0]?.changes.find((c) => c.key === 'floodVolume')).toMatchObject({ before: 91, after: 0, difference: -91, percent: -100, source: 'report' });
    expect(objects.find((o) => o.id === 'North-lot-behind-the-arena')).toMatchObject({ changed: false, flag: null, lead: null });
  });

  it('uses the report times without the reports, and says so', () => {
    const { flags, notes } = compareRuns({ output: before.output }, { output: after.output });
    expect(flags.map((f) => f.type)).toContain('no-longer-flooded');
    expect(notes.join(' ')).toMatch(/report times/);
  });

  it('converts other flow units', () => {
    const flow = (value: number): Spec['value'] => (kind, _, column) => (kind === 'link' && column === 0 ? value : 0);
    const c = compareRuns(run({ links: ['C1'], units: 'CMS', value: flow(0.5) }), run({ links: ['C1'], units: 'LPS', value: flow(500) }));
    expect([c.flowUnits, c.convertedFrom]).toEqual(['CMS', 'LPS']);
    expect(c.objects[0]?.changes.find((x) => x.key === 'peakFlow')).toMatchObject({ after: 0.5, changed: false });
  });

  it('lists what was added and removed, whatever the capitals', () => {
    const c = compareRuns(run({ nodes: ['a', 'B'], step: 600 }), run({ nodes: ['A', 'C'], step: 300 }));
    expect(c.added).toEqual([{ kind: 'node', id: 'C' }]);
    expect(c.removed).toEqual([{ kind: 'node', id: 'B' }]);
    expect(c.objects.map((o) => o.id)).toEqual(['A']);
    expect(c.notes.join(' ')).toMatch(/report steps differ.*same length/);
  });

  it('does not call a kind removed when a run did not save it', () => {
    const c = compareRuns(run({ nodes: ['A'] }), run({}));
    expect(c.removed).toEqual([]);
    expect(c.notes.join(' ')).toMatch(/NODES ALL/);
  });

  it('knows the same start with another report step', () => {
    const c = compareRuns(run({ nodes: ['A'], step: 600, periods: 3 }), run({ nodes: ['A'], step: 300, periods: 6 }));
    expect(c.notes.join(' ')).toMatch(/report steps differ/);
    expect(c.notes.join(' ')).not.toMatch(/different dates/);
  });

  it('knows an open channel that only one run saved', () => {
    const report = readReport(BEFORE_REPORT.replaceAll('CONDUIT ', 'CHANNEL '));
    const unsaved = readOutput(build({ units: 'LPS', step: 600, periods: 12 }));
    const c = compareRuns({ output: before.output, report }, { output: unsaved, report });
    expect(c.objects.filter((o) => o.kind === 'link').map((o) => [o.id, o.typeBefore, o.changed])).toEqual([['P1', undefined, false], ['P2', undefined, false]]);
  });

  it('leaves small differences out', () => {
    const depth = (value: number): Spec['value'] => (kind, _, column) => (kind === 'node' && column === 0 ? value : 0);
    const changed = (a: number, b: number) => compareRuns(run({ nodes: ['A'], value: depth(a) }), run({ nodes: ['A'], value: depth(b) })).objects[0]?.changed;
    expect(changed(1, 1.009)).toBe(false);
    expect(changed(0.2, 0.209)).toBe(false);
    expect(changed(0.2, 0.22)).toBe(true);
  });
});
