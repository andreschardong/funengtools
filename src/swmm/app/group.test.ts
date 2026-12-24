import { describe, expect, it } from 'vitest';
import { parseModel } from '../../compare/model';
import { EXAMPLE } from './example';
import { among, byKind, countOfKind, countsOf, groundOf, joined, marksOf, partsIn, toggled } from './group';
import { networkOf } from './network';

const network = networkOf(parseModel(EXAMPLE));
const names = (box: Parameters<typeof partsIn>[1]): string[] => partsIn(network, box).map(({ id }) => id);

describe('the parts in a box on the map', () => {
  it('takes the nodes in it, and the pipes that lie in it from end to end', () => {
    // MH1 at 100, 400 and MH2 at 200, 400, with P1 between them. P2 goes on to MH3 at 300, 400, outside the box.
    const found = partsIn(network, { minX: 90, minY: 390, maxX: 210, maxY: 410 });
    expect(found).toEqual([{ kind: 'junction', id: 'MH1' }, { kind: 'junction', id: 'MH2' }, { kind: 'conduit', id: 'P1' }]);
  });

  it('takes a subcatchment only with every corner in the box', () => {
    const all = partsIn(network, { minX: -1e6, minY: -1e6, maxX: 1e6, maxY: 1e6 });
    expect(all).toHaveLength(network.nodes.length + network.links.length + network.areas.length + network.gauges.length);
    const some = network.areas[0]!;
    const xs = some.outline.map(({ x }) => x);
    const ys = some.outline.map(({ y }) => y);
    const around = { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
    expect(names(around)).toContain(some.id);
    expect(names({ ...around, maxX: around.maxX - 1 })).not.toContain(some.id);
  });

  it('says what ground a handful of parts stands on', () => {
    expect(groundOf(network, [{ kind: 'junction', id: 'MH1' }, { kind: 'conduit', id: 'P2' }])).toEqual({ minX: 100, minY: 400, maxX: 300, maxY: 400 });
    expect(groundOf(network, [{ kind: 'junction', id: 'nobody' }])).toBeNull();
    expect(groundOf(network, [])).toBeNull();
  });

  it('takes nothing from empty ground', () => {
    expect(partsIn(network, { minX: 5000, minY: 5000, maxX: 6000, maxY: 6000 })).toEqual([]);
  });
});

describe('a handful of parts', () => {
  const pipes = [{ kind: 'conduit', id: 'P1' }, { kind: 'conduit', id: 'P2' }] as const;

  it('gets one more, or loses it, whatever the capitals of the name', () => {
    expect(toggled(pipes, { kind: 'junction', id: 'MH1' })).toEqual([...pipes, { kind: 'junction', id: 'MH1' }]);
    expect(toggled(pipes, { kind: 'conduit', id: 'p1' })).toEqual([{ kind: 'conduit', id: 'P2' }]);
  });

  it('joins two handfuls with each part once', () => {
    expect(joined(pipes, [{ kind: 'conduit', id: 'p2' }, { kind: 'junction', id: 'MH1' }])).toEqual([...pipes, { kind: 'junction', id: 'MH1' }]);
  });

  it('knows who is among them', () => {
    const marks = marksOf(pipes);
    expect(among(marks, { kind: 'conduit', id: 'p2' })).toBe(true);
    expect(among(marks, { kind: 'junction', id: 'P2' })).toBe(false);
  });

  it('counts them by kind, in the order of the page', () => {
    const group = [{ kind: 'subcatchment', id: 'S1' }, ...pipes, { kind: 'junction', id: 'MH1' }, { kind: 'storage', id: 'Pond' }, { kind: 'gage', id: 'G' }] as const;
    expect(byKind(group).map(([kind, own]) => [kind, own.length])).toEqual([['junction', 1], ['storage', 1], ['conduit', 2], ['subcatchment', 1], ['gage', 1]]);
    expect(countsOf(group)).toBe('1 junction, 1 storage unit, 2 pipes, 1 subcatchment and 1 rain gauge');
    expect(countOfKind('orifice', 1)).toBe('1 orifice');
    expect(countOfKind('conduit', 1200)).toBe('1,200 pipes');
  });
});
