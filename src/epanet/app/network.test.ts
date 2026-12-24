import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseModel } from '../model/model';
import { networkOf } from './network';

const load = (name: string) => networkOf(parseModel(readFileSync(new URL(`../model/fixtures/${name}.inp`, import.meta.url), 'utf8')));

describe('the map of a model', () => {
  it('places every node and link of the example networks', () => {
    const net1 = load('Net1');
    expect([net1.nodes.length, net1.links.length, net1.unplaced.length]).toEqual([11, 13, 0]);
    expect(net1.box).toEqual({ minX: 10, minY: 10, maxX: 70, maxY: 90 });
    expect(net1.nodes.find(({ id }) => id === '2')).toEqual({ id: '2', kind: 'tank', at: { x: 50, y: 90 } });
    expect(net1.nodes.find(({ id }) => id === '9')?.kind).toBe('reservoir');
    expect(net1.links.find(({ id }) => id === '9')).toEqual({ id: '9', kind: 'pump', valve: null, from: '9', to: '10', path: [{ x: 10, y: 70 }, { x: 20, y: 70 }] });
    for (const name of ['Net2', 'Net3']) expect(load(name).unplaced).toEqual([]);
    expect(load('Net3').nodes).toHaveLength(97);
    expect(load('Net3').links).toHaveLength(119);
  });

  it('has the valves with their types, and the bends of a pipe', () => {
    const { links } = load('valves');
    expect(links.filter(({ kind }) => kind === 'valve').map(({ id, valve }) => [id, valve])).toEqual([['PRV1', 'PRV'], ['TCV1', 'TCV'], ['FCV1', 'FCV'], ['GPV1', 'GPV']]);
    expect(links.find(({ id }) => id === 'P5')?.path).toEqual([{ x: 20, y: 0 }, { x: 24, y: 4 }, { x: 24, y: 8 }, { x: 20, y: 10 }]);
  });

  it('names what has no place, and keeps capitals apart', () => {
    const network = networkOf(parseModel('[JUNCTIONS]\nA 1\na 1\nB 1\n[PIPES]\nab A B 1 1 1\nxb a B 1 1 1\n[COORDINATES]\nA 0 0\nB 10 5\nB 20 5\n'));
    expect(network.nodes.map(({ id, at }) => [id, at.x])).toEqual([['A', 0], ['B', 20]]);
    expect(network.links.map(({ id }) => id)).toEqual(['ab']);
    expect(network.unplaced).toEqual([{ id: 'a', kind: 'junction' }, { id: 'xb', kind: 'pipe' }]);
  });

  it('tells a reservoir from a tank by its row, as EPANET does', () => {
    const { unplaced } = networkOf(parseModel('[TANKS]\nR 10\nZ 10 1 0 2 0 0\nT 10 1 0 2 5 0\n'));
    expect(unplaced.map(({ kind }) => kind)).toEqual(['reservoir', 'reservoir', 'tank']);
  });

  it('has no box when the file has no map', () => {
    expect(networkOf(parseModel('[JUNCTIONS]\nA 1\n')).box).toBeNull();
  });
});
