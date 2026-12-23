import { describe, expect, it } from 'vitest';
import { parseModel } from '../../compare/model';
import { EXAMPLE } from './example';
import { filesOf, networkOf } from './network';

describe('the map of a model', () => {
  it('places every node, link and area of the example', () => {
    const network = networkOf(parseModel(EXAMPLE));
    expect(network.nodes).toHaveLength(13);
    expect(network.links).toHaveLength(13);
    expect(network.areas).toHaveLength(10);
    expect(network.unplaced).toBe(0);
    expect(network.box).toEqual({ minX: 50, minY: 50, maxX: 720, maxY: 460 });
    expect(network.nodes.find(({ id }) => id === 'Pond')).toEqual({ id: 'Pond', kind: 'storage', at: { x: 570, y: 150 } });
    // A link goes from its first node through its bends to its last.
    expect(network.links.find(({ id }) => id === 'P10')).toEqual({ id: 'P10', kind: 'conduit', from: 'MH10', to: 'Pond', path: [{ x: 500, y: 200 }, { x: 540, y: 190 }, { x: 570, y: 150 }] });
    expect(network.links.find(({ id }) => id === 'W1')?.kind).toBe('weir');
  });

  it('counts the subcatchments without an outline and the rain gauges without a mark', () => {
    const network = networkOf(parseModel('[RAINGAGES]\nG1 VOLUME 0:05 1 TIMESERIES T\nG2 VOLUME 0:05 1 TIMESERIES T\n[SUBCATCHMENTS]\nS1 G1 A 1 50 100 1 0\nS2 G1 A 1 50 100 1 0\nS3 G1 A 1 50 100 1 0\n[JUNCTIONS]\nA 1 2\n[COORDINATES]\nA 0 0\n[POLYGONS]\nS1 0 0\nS1 10 0\nS1 10 10\nS2 5 5\n[SYMBOLS]\nG1 3 3\n'));
    expect(network.areas.map(({ id }) => id)).toEqual(['S1']);
    expect(network.gauges.map(({ id }) => id)).toEqual(['G1']);
    // S2 has one corner, which is no outline; S3 and G2 have nothing.
    expect(network.unplaced).toBe(3);
  });

  it('matches names in any capitals, and counts what has no place', () => {
    const network = networkOf(parseModel('[JUNCTIONS]\nA 1 2\nB 1 2\nC 1 2\n[CONDUITS]\nab a B 10 0.01\nbc B C 10 0.01\n[COORDINATES]\na 0 0\nb 10 5\nB 20 5\n'));
    expect(network.nodes.map(({ id, at }) => [id, at.x])).toEqual([['A', 0], ['B', 20]]);
    expect(network.links.map(({ id }) => id)).toEqual(['ab']);
    expect(network.unplaced).toBe(2);
  });

  it('has no box when the file has no map', () => {
    expect(networkOf(parseModel('[JUNCTIONS]\nA 1 2\n')).box).toBeNull();
  });
});

describe('the files a model reads', () => {
  it('finds rain, series, climate and interface files, once each and without their folders', () => {
    const model = parseModel([
      '[RAINGAGES]', 'G1 VOLUME 1:00 1.0 FILE "C:\\data\\Rain 2024.dat" STA1 MM', 'G2 INTENSITY 0:05 1.0 TIMESERIES Storm', 'G3 VOLUME 1:00 1.0 file "rain/RAIN 2024.DAT" STA2 MM',
      '[TIMESERIES]', 'Tide FILE tide.txt', 'Storm 0:00 5',
      '[TEMPERATURE]', 'FILE climate.txt', 'WINDSPEED FILE',
      '[FILES]', 'USE HOTSTART start.hsf', 'SAVE HOTSTART end.hsf',
    ].join('\n'));
    expect(filesOf(model)).toEqual(['Rain 2024.dat', 'tide.txt', 'climate.txt', 'start.hsf']);
  });

  it('is empty for the example', () => {
    expect(filesOf(parseModel(EXAMPLE))).toEqual([]);
  });
});
