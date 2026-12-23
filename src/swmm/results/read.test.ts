import { describe, expect, it } from 'vitest';
import { build, START } from './build';
import { OutputError, readOutput } from './read';
import { beforeOutput } from './sample';

const problemOf = (buffer: ArrayBuffer): string => {
  try {
    readOutput(buffer);
  } catch (error) {
    if (error instanceof OutputError) return error.problem;
    throw error;
  }
  return 'none';
};

const spec = {
  units: 'LPS' as const, subcatchments: ['S1'], nodes: ['Poço-á', 'Saída'], links: ['C1'], pollutants: ['TSS'],
  // Every value says where it is: kind, object, column and period.
  value: (kind: string, index: number, column: number, period: number) => ['subcatchment', 'node', 'link', 'system'].indexOf(kind) * 1000 + index * 100 + column * 10 + period,
};

describe('reading a results file', () => {
  it('reads the header, names and properties', () => {
    const out = readOutput(build(spec));
    expect([out.version, out.flowUnits, out.metric, out.reportStep, out.periods]).toEqual([52004, 'LPS', true, 600, 3]);
    expect(out.subcatchments).toEqual([{ id: 'S1', area: 2.5 }]);
    expect(out.nodes).toEqual([{ id: 'Poço-á', type: 'junction', invert: 100, maxDepth: 1.5 }, { id: 'Saída', type: 'outfall', invert: 100, maxDepth: 1.5 }]);
    expect(out.links).toEqual([{ id: 'C1', type: 'conduit', inOffset: 0, outOffset: 0, maxDepth: 0.5, length: 60 }]);
    expect(out.pollutants).toEqual([{ id: 'TSS', units: 'ug/L' }]);
    expect(out.time(0)).toBe((START - 25569) * 86400000 + 600000);
  });

  it('finds each value', () => {
    const out = readOutput(build(spec));
    expect([...out.series('node', 1, 'flooding')]).toEqual([1150, 1151, 1152]);
    expect(out.value('subcatchment', 0, 'quality:TSS', 2)).toBe(82);
    expect(out.value('link', 0, 'capacity', 1)).toBe(2041);
    expect(out.value('system', 0, 'potentialEvaporation', 0)).toBe(3140);
    expect(() => out.series('node', 2, 'depth')).toThrow(RangeError);
    expect(() => out.value('node', 0, 'depth', 3)).toThrow(RangeError);
  });

  it('reads names that are not UTF-8 as Windows writes them', () => {
    const latin = (name: string) => Uint8Array.from(name, (c) => c.charCodeAt(0));
    expect(readOutput(build({ nodes: ['Poço'], encode: latin })).nodes[0]?.id).toBe('Poço');
  });

  it('reads a file that SWMM wrote', () => {
    const out = readOutput(beforeOutput());
    expect(out.nodes.map((n) => n.id)).toEqual(['A', 'Manhole-at-the-corner-of-the-long-street', 'Creek']);
    expect(out.periods).toBe(12);
    expect(new Date(out.time(1)).toISOString()).toBe('2026-07-01T00:20:00.000Z');
    expect(out.value('link', 0, 'flow', 1)).toBeCloseTo(350.149, 2);
  });

  it('says what is wrong with a file', () => {
    const good = build(spec);
    expect(problemOf(new ArrayBuffer(0))).toBe('empty');
    expect(problemOf(new TextEncoder().encode('[TITLE]\n').buffer as ArrayBuffer)).toBe('not-output');
    expect(problemOf(good.slice(0, good.byteLength - 1))).toBe('truncated');
    expect(problemOf(good.slice(0, 20))).toBe('truncated');
    const holed = new Uint8Array(good.byteLength - 4);
    holed.set(new Uint8Array(good, 0, good.byteLength - 28));
    holed.set(new Uint8Array(good, good.byteLength - 24), good.byteLength - 28);
    expect(problemOf(holed.buffer)).toBe('truncated');
    expect(problemOf(build({ errorCode: 317 }))).toBe('run-failed');
    expect(problemOf(build({ version: 60000 }))).toBe('version');
    expect(problemOf(build({ periods: 0 }))).toBe('no-results');
  });
});
