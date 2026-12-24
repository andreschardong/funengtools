import { describe, expect, it } from 'vitest';
import { mapFile } from './mapfile';
import type { Network } from './network';
import { spotOf } from './place';

const network: Network = {
  nodes: [{ id: 'MH1', kind: 'junction', at: { x: 478000, y: 4760000 } }, { id: 'Creek', kind: 'outfall', at: { x: 478100, y: 4760050 } }],
  links: [{ id: 'P1', kind: 'conduit', from: 'MH1', to: 'Creek', path: [{ x: 478000, y: 4760000 }, { x: 478050, y: 4760040 }, { x: 478100, y: 4760050 }] }],
  areas: [
    { id: 'Oak', outlet: 'MH1', outline: [{ x: 478000, y: 4760000 }, { x: 478020, y: 4760000 }, { x: 478020, y: 4760020 }] },
    { id: 'Dot', outlet: 'MH1', outline: [{ x: 478005, y: 4760005 }] },
    { id: 'Nowhere', outlet: 'MH1', outline: [] },
  ],
  gauges: [{ id: 'Gauge', at: { x: 477990, y: 4760010 } }],
  box: { minX: 477990, minY: 4760000, maxX: 478100, maxY: 4760050 },
  unplaced: 0,
};
const columns = [
  { of: 'link', name: 'Peak flow (L/s)', values: new Map([['P1', 123.456789]]) },
  { of: 'node', name: 'Deepest water (m)', values: new Map([['MH1', 1.2], ['CREEK', NaN]]) },
  { of: 'area', name: 'Runoff (mm)', values: new Map([['OAK', 31.5]]) },
] as const;

describe('the map as a GeoJSON file', () => {
  it('has every part with its kind, its name and its numbers', () => {
    const file = mapFile(network, null, columns, 'maple-court');
    const found = JSON.parse(file.text) as { type: string; name: string; features: { geometry: { type: string; coordinates: unknown }; properties: Record<string, unknown> }[] };
    expect(found.type).toBe('FeatureCollection');
    expect(found.name).toBe('maple-court');
    expect(found.features.map(({ geometry, properties }) => `${geometry.type} ${String(properties['kind'])} ${String(properties['name'])}`)).toEqual([
      'Point junction MH1', 'Point outfall Creek', 'LineString conduit P1', 'Polygon subcatchment Oak', 'Point subcatchment Dot', 'Point rain gauge Gauge',
    ]);
    expect(found.features[0]?.properties).toEqual({ kind: 'junction', name: 'MH1', 'Deepest water (m)': 1.2 });
    // A part without the number does not get an empty one.
    expect(found.features[1]?.properties).toEqual({ kind: 'outfall', name: 'Creek' });
    expect(found.features[2]?.properties).toEqual({ kind: 'conduit', name: 'P1', from: 'MH1', to: 'Creek', 'Peak flow (L/s)': 123.457 });
    expect(found.features[2]?.geometry.coordinates).toEqual([[478000, 4760000], [478050, 4760040], [478100, 4760050]]);
    // The outline ends where it began.
    expect(found.features[3]?.geometry.coordinates).toEqual([[[478000, 4760000], [478020, 4760000], [478020, 4760020], [478000, 4760000]]]);
    expect(found.features[3]?.properties).toEqual({ kind: 'subcatchment', name: 'Oak', outlet: 'MH1', 'Runoff (mm)': 31.5 });
    expect(file).toMatchObject({ degrees: false, left: 0, parts: 6 });
    expect(file.text.endsWith('}\n')).toBe(true);
  });
  it('is in longitude and latitude when the page knows where the model is', () => {
    const place = { system: 'utm', zone: 17, south: false } as const;
    const file = mapFile(network, place, columns, 'maple-court');
    const found = JSON.parse(file.text) as { features: { geometry: { coordinates: number[] } }[] };
    const spot = spotOf(place, { x: 478000, y: 4760000 }) as { lon: number; lat: number };
    expect(found.features[0]?.geometry.coordinates).toEqual([Number(spot.lon.toFixed(7)), Number(spot.lat.toFixed(7))]);
    expect(spot.lon).toBeCloseTo(-81.27, 1);
    expect(spot.lat).toBeCloseTo(42.99, 1);
    expect(file).toMatchObject({ degrees: true, left: 0, parts: 6 });
  });
  it('counts the parts that are nowhere on Earth in the system it was told', () => {
    // Northings of a town are no latitudes.
    const file = mapFile(network, { system: 'degrees' }, [], 'x');
    expect(file).toMatchObject({ degrees: true, left: 6, parts: 0 });
  });
});
