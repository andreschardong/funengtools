// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Ref } from '../edit/objects';
import { readOutput } from '../results/read';
import { SERIES, TIMED, slotsOf, themedOf, together } from './together';

const bytesOf = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(`../engine/fixtures/${name}`, import.meta.url)));
const output = readOutput(bytesOf('pond.out').buffer as ArrayBuffer);
const none = { link: new Map<string, number>(), node: new Map<string, number>(), area: new Map<string, number>() };
const first = { link: 'flow', node: 'depth', area: 'peak' };

describe('the colour of a line', () => {
  it('goes to the parts in their order, from the first', () => {
    expect([...slotsOf(new Map(), ['P1', 'P2', 'P3'])]).toEqual([['P1', 1], ['P2', 2], ['P3', 3]]);
  });

  it('stays with its part when another leaves, and the next part takes the one that is free', () => {
    const before = slotsOf(new Map(), ['P1', 'P2', 'P3']);
    const without = slotsOf(before, ['P1', 'P3']);
    expect([...without]).toEqual([['P1', 1], ['P3', 3]]);
    expect([...slotsOf(without, ['P1', 'P3', 'P9'])]).toEqual([['P1', 1], ['P3', 3], ['P9', 2]]);
    // Whatever the capitals of the name.
    expect(slotsOf(before, ['p2']).get('P2')).toBe(2);
  });

  it('runs out: a ninth part gets none', () => {
    const names = Array.from({ length: 11 }, (_, i) => `P${i + 1}`);
    const given = slotsOf(new Map(), names);
    expect(given.size).toBe(SERIES);
    expect([...given.values()]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(given.has('P9')).toBe(false);
  });
});

describe('several parts in one chart', () => {
  const pipes = output.links.filter(({ type }) => type === 'conduit').map(({ id }): Ref => ({ kind: 'conduit', id }));
  const nodes = output.nodes.map(({ id, type }): Ref => ({ kind: type === 'outfall' ? 'outfall' : type === 'storage' ? 'storage' : 'junction', id }));

  it('knows what each kind of part has a line of', () => {
    expect(TIMED.link.map(({ id }) => id)).toEqual(['flow', 'velocity', 'filled']);
    expect(TIMED.node.map(({ id }) => id)).toEqual(['depth', 'head', 'room']);
    expect(TIMED.area.map(({ id }) => id)).toEqual(['peak']);
    expect(themedOf({ kind: 'weir', id: 'W1' })).toBe('link');
    expect(themedOf({ kind: 'subcatchment', id: 'Lot_1' })).toBe('area');
    expect(themedOf({ kind: 'gage', id: 'G' })).toBeNull();
  });

  it('gives a strip to each kind in the group, and a line to each part', () => {
    const group: Ref[] = [...pipes.slice(0, 2), ...nodes.slice(0, 3), { kind: 'gage', id: 'G1' }];
    const strips = together(group, output, first, none);
    expect(strips.map(({ of, measure, lines }) => [of, measure.id, lines.map(({ name, slot }) => [name, slot])])).toEqual([
      ['link', 'flow', pipes.slice(0, 2).map(({ id }, i) => [id, i + 1])],
      ['node', 'depth', nodes.slice(0, 3).map(({ id }, i) => [id, i + 1])],
    ]);
    for (const { lines, left } of strips) {
      expect(left).toEqual({ over: [], without: [], missing: [] });
      for (const { values } of lines) expect(values).toHaveLength(output.periods);
    }
    expect(together([{ kind: 'gage', id: 'G1' }], output, first, none)).toEqual([]);
  });

  it('names the parts that have no line, by why: a weir is never full, and a new pipe is in no run', () => {
    const group: Ref[] = [{ kind: 'weir', id: 'W1' }, ...pipes.slice(0, 1), { kind: 'conduit', id: 'Drawn_since' }];
    const [strip] = together(group, output, { ...first, link: 'filled' }, none);
    expect(strip?.lines.map(({ name }) => name)).toEqual([pipes[0]?.id]);
    expect(strip?.left).toEqual({ over: [], without: ['W1'], missing: ['Drawn_since'] });
    // An outfall has no rim to have room under.
    const outfall = nodes.find(({ kind }) => kind === 'outfall') as Ref;
    const [rooms] = together([outfall, nodes.find(({ kind }) => kind === 'junction') as Ref], output, { ...first, node: 'room' }, none);
    expect(rooms?.left.without).toEqual([outfall.id]);
    expect(rooms?.lines).toHaveLength(1);
  });

  it('draws as many lines as it is told to, and names the rest', () => {
    expect(pipes.length).toBeGreaterThan(2);
    const [all] = together(pipes, output, first, none);
    expect(all?.lines).toHaveLength(pipes.length);
    expect(all?.left.over).toEqual([]);
    const [two] = together(pipes, output, first, none, 2);
    expect(two?.lines.map(({ name, slot }) => [name, slot])).toEqual(pipes.slice(0, 2).map(({ id }, i) => [id, i + 1]));
    expect(two?.left.over).toEqual(pipes.slice(2).map(({ id }) => id));
  });

  it('keeps the colours that the parts had', () => {
    const had = { ...none, link: new Map([[pipes[1]!.id.toUpperCase(), 5]]) };
    const [strip] = together(pipes.slice(0, 2), output, first, had);
    expect(strip?.lines.map(({ name, slot }) => [name, slot])).toEqual([[pipes[0]?.id, 1], [pipes[1]?.id, 5]]);
  });
});
