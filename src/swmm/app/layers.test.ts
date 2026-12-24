import { describe, expect, it } from 'vitest';
import { LayerError, MOST, around, cornersOfPicture, drawingMatrix, drawingOf, laid, layerFileOf, pictureMatrix, readDxf, readGeoJson, readShapefile, readWorld, stemOf, worldOver } from './layers';
import { pointOf } from './place';

/** A .shp file with the records that are asked for, as a GIS writes it. */
function shapefile(records: { type: number; points?: [number, number][]; parts?: number[] }[]): Uint8Array {
  const bodies = records.map(({ type, points = [], parts }) => {
    const kind = type % 10;
    const size = kind === 1 ? 20 : kind === 8 ? 40 + points.length * 16 : 44 + (parts?.length ?? 1) * 4 + points.length * 16;
    const body = new DataView(new ArrayBuffer(type === 0 ? 4 : size));
    body.setInt32(0, type, true);
    if (kind === 1) points.slice(0, 1).forEach(([x, y]) => { body.setFloat64(4, x, true); body.setFloat64(12, y, true); });
    else if (kind === 8) {
      body.setInt32(36, points.length, true);
      points.forEach(([x, y], i) => { body.setFloat64(40 + i * 16, x, true); body.setFloat64(48 + i * 16, y, true); });
    } else if (kind === 3 || kind === 5) {
      const starts = parts ?? [0];
      body.setInt32(36, starts.length, true);
      body.setInt32(40, points.length, true);
      starts.forEach((start, i) => body.setInt32(44 + i * 4, start, true));
      const first = 44 + starts.length * 4;
      points.forEach(([x, y], i) => { body.setFloat64(first + i * 16, x, true); body.setFloat64(first + 8 + i * 16, y, true); });
    }
    return new Uint8Array(body.buffer);
  });
  const length = 100 + bodies.reduce((sum, body) => sum + 8 + body.length, 0);
  const file = new Uint8Array(length);
  const view = new DataView(file.buffer);
  view.setInt32(0, 9994);
  view.setInt32(24, length / 2);
  view.setInt32(28, 1000, true);
  let at = 100;
  bodies.forEach((body, i) => {
    view.setInt32(at, i + 1);
    view.setInt32(at + 4, body.length / 2);
    file.set(body, at + 8);
    at += 8 + body.length;
  });
  return file;
}

describe('the files of a layer', () => {
  it('knows them by the end of their names', () => {
    expect(['roads.geojson', 'Lots.JSON', 'pipes.shp', 'site.dxf', 'air.PNG', 'air.jpeg', 'air.pgw', 'air.jgw', 'air.wld', 'pipes.prj', 'pipes.dbf', 'pipes.shx', 'rain.dat', 'model.inp'].map(layerFileOf))
      .toEqual(['geojson', 'geojson', 'shapefile', 'dxf', 'picture', 'picture', 'world', 'world', 'world', 'projection', 'beside', 'beside', null, null]);
  });
  it('puts the files of one layer together by what comes before the ending', () => {
    expect(stemOf('Air Photo.PNG')).toBe(stemOf('air photo.pgw'));
    expect(stemOf('a.b.shp')).toBe('a.b');
  });
});

describe('a GeoJSON file', () => {
  it('gives its points, lines and outlines, however deep they are', () => {
    const shapes = readGeoJson(JSON.stringify({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [-81.25, 42.98] } },
        { type: 'Feature', properties: {}, geometry: { type: 'MultiPoint', coordinates: [[-81.2, 42.9], [-81.1, 42.8, 250]] } },
        { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[-81.3, 43], [-81.2, 43.1]] } },
        { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: [[[-81, 43], [-80.9, 43]], [[-80.8, 43], [-80.7, 43]]] } },
        { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]], [[0.2, 0.2], [0.4, 0.2], [0.4, 0.4], [0.2, 0.2]]] } },
        { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: [[[[2, 2], [3, 2], [3, 3], [2, 2]]]] } },
        { type: 'Feature', properties: {}, geometry: { type: 'GeometryCollection', geometries: [{ type: 'Point', coordinates: [5, 5] }] } },
        { type: 'Feature', properties: {}, geometry: null },
      ],
    }));
    expect(shapes.points).toEqual([-81.25, 42.98, -81.2, 42.9, -81.1, 42.8, 5, 5]);
    expect(shapes.paths).toHaveLength(6);
    expect(shapes.paths[0]).toEqual([-81.3, 43, -81.2, 43.1]);
    expect(shapes.degrees).toBe(true);
  });
  it('is in metres when its numbers are too large for degrees, or when it names a grid', () => {
    expect(readGeoJson('{"type":"LineString","coordinates":[[478000,4760000],[478100,4760050]]}').degrees).toBe(false);
    expect(readGeoJson('{"type":"Point","coordinates":[10,20],"crs":{"type":"name","properties":{"name":"urn:ogc:def:crs:EPSG::26917"}}}').degrees).toBe(false);
    expect(readGeoJson('{"type":"Point","coordinates":[10,20],"crs":{"type":"name","properties":{"name":"urn:ogc:def:crs:OGC:1.3:CRS84"}}}').degrees).toBe(true);
  });
  it('says what is wrong with a file that is none', () => {
    expect(() => readGeoJson('{"type":')).toThrow(LayerError);
    expect(() => readGeoJson('{"name":"package","version":"1.0.0"}')).toThrow(/not GeoJSON/);
    expect(() => readGeoJson('{"type":"FeatureCollection","features":[]}')).toThrow(/no points, lines or outlines/);
  });
  it('stops at more corners than a page can draw', () => {
    const coordinates = Array.from({ length: MOST + 1 }, (_, i) => [i, i % 7]);
    expect(() => readGeoJson(JSON.stringify({ type: 'LineString', coordinates }))).toThrow(/600,001 corners/);
  });
});

describe('a shapefile', () => {
  it('gives its points, lines and outlines, part by part', () => {
    const shapes = readShapefile(shapefile([
      { type: 1, points: [[478000, 4760000]] },
      { type: 3, points: [[0, 0], [10, 0], [20, 5], [20, 50]], parts: [0, 2] },
      { type: 5, points: [[0, 0], [10, 0], [10, 10], [0, 0]] },
      { type: 8, points: [[1, 2], [3, 4]] },
      { type: 0 },
      // The same kinds with heights.
      { type: 13, points: [[5, 5], [6, 6]] },
      { type: 31 },
    ]));
    expect(shapes.points).toEqual([478000, 4760000, 1, 2, 3, 4]);
    expect(shapes.paths).toEqual([[0, 0, 10, 0], [20, 5, 20, 50], [0, 0, 10, 0, 10, 10, 0, 0], [5, 5, 6, 6]]);
    expect(shapes.degrees).toBe(false);
    expect(shapes.left).toEqual(['1 shape of a kind that is not points, lines or outlines']);
  });
  it('takes the word of its .prj file for what the numbers are', () => {
    const file = shapefile([{ type: 3, points: [[10, 20], [11, 21]] }]);
    expect(readShapefile(file).degrees).toBe(true);
    expect(readShapefile(file, 'PROJCS["NAD83 / UTM zone 17N",GEOGCS["NAD83",DATUM["North_American_Datum_1983"]]]').degrees).toBe(false);
    expect(readShapefile(file, 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984"]]').degrees).toBe(true);
  });
  it('does not read past the end of a file that was cut short', () => {
    const file = shapefile([{ type: 3, points: [[0, 0], [10, 0], [20, 5]] }, { type: 3, points: [[1, 1], [2, 2]] }]);
    expect(readShapefile(file.subarray(0, file.length - 20)).paths[0]).toEqual([0, 0, 10, 0, 20, 5]);
    expect(() => readShapefile(new Uint8Array(200))).toThrow(/not a shapefile/);
  });
});

const dxf = (...pairs: (string | number)[]): string => ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1015', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES', ...pairs.map(String), '0', 'ENDSEC', '0', 'EOF'].join('\r\n');

describe('a DXF drawing', () => {
  it('gives its lines, polylines, circles, arcs and points', () => {
    const shapes = readDxf(dxf(
      0, 'LINE', 8, 'ROADS', 10, 100, 20, 200, 30, 0, 11, 150, 21, 250, 31, 0,
      0, 'LWPOLYLINE', 90, 3, 70, 1, 10, 0, 20, 0, 10, 10, 20, 0, 10, 10, 20, 10,
      0, 'POLYLINE', 66, 1, 70, 0, 10, 0, 20, 0, 0, 'VERTEX', 10, 1, 20, 1, 0, 'VERTEX', 10, 2, 20, 3, 0, 'SEQEND',
      0, 'POINT', 10, 7, 20, 8,
      0, 'CIRCLE', 10, 50, 20, 50, 40, 10,
      0, 'ARC', 10, 0, 20, 0, 40, 5, 50, 350, 51, 10,
      0, 'TEXT', 10, 1, 20, 1, 1, 'Elm Street',
      0, 'MTEXT', 10, 1, 20, 1, 1, 'Oak',
      0, 'INSERT', 2, 'TREE', 10, 3, 20, 3,
      // Drawn on a sheet for the printer.
      0, 'LINE', 67, 1, 10, 0, 20, 0, 11, 1, 21, 1,
    ));
    expect(shapes.paths[0]).toEqual([100, 200, 150, 250]);
    expect(shapes.paths[1]).toEqual([0, 0, 10, 0, 10, 10, 0, 0]);
    expect(shapes.paths[2]).toEqual([1, 1, 2, 3]);
    expect(shapes.points).toEqual([7, 8]);
    const circle = shapes.paths[3] as number[];
    expect(circle).toHaveLength(98);
    expect(circle.slice(0, 2)).toEqual([60, 50]);
    expect(circle[24]).toBeCloseTo(50, 9);
    expect(circle[25]).toBeCloseTo(60, 9);
    // From 350 degrees over the east to 10: twenty degrees, and not the long way round.
    const arc = shapes.paths[4] as number[];
    expect(arc).toHaveLength(8);
    expect(arc.at(-2)).toBeCloseTo(5 * Math.cos(Math.PI / 18), 9);
    expect(shapes.paths).toHaveLength(5);
    expect(shapes.left).toEqual(['2 texts', '1 block']);
    expect(shapes.degrees).toBe(false);
  });
  it('says what is wrong with a file that has no drawing', () => {
    expect(() => readDxf('AutoCAD Binary DXF\r\n\x1a\x00')).toThrow(/binary DXF/);
    expect(() => readDxf('0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF\n')).toThrow(/ENTITIES/);
    expect(() => readDxf(dxf(0, 'TEXT', 10, 1, 20, 1, 1, 'Alone'))).toThrow(/no points, lines or outlines/);
  });
});

describe('a picture on the map', () => {
  it('is placed by the six numbers of its world file', () => {
    const world = readWorld('0.5\r\n0.0\r\n0.0\r\n-0.5\r\n478000.25\r\n4760999.75\r\n');
    expect(world).toEqual({ a: 0.5, d: 0, b: 0, e: -0.5, c: 478000.25, f: 4760999.75 });
    // The numbers are of the middle of the first pixel: the picture begins half a pixel before it.
    expect(cornersOfPicture(world as NonNullable<typeof world>, 2000, 1000)).toEqual([{ x: 478000, y: 4761000 }, { x: 479000, y: 4761000 }, { x: 479000, y: 4760500 }, { x: 478000, y: 4760500 }]);
    expect(readWorld('0,5 0 0 -0,5 100 200')).toEqual({ a: 0.5, d: 0, b: 0, e: -0.5, c: 100, f: 200 });
    expect(readWorld('1 2 3')).toBeNull();
    expect(readWorld('0 0 0 0 1 1')).toBeNull();
    expect(readWorld('one two three four five six')).toBeNull();
  });
  it('fills a box of the map when nothing else says where it is', () => {
    const world = worldOver({ minX: 100, minY: 50, maxX: 300, maxY: 150 }, 400, 200);
    expect(cornersOfPicture(world, 400, 200)).toEqual([{ x: 100, y: 150 }, { x: 300, y: 150 }, { x: 300, y: 50 }, { x: 100, y: 50 }]);
  });
  it('goes on the screen where its corners are', () => {
    const world = worldOver({ minX: 100, minY: 50, maxX: 300, maxY: 150 }, 400, 200);
    // The middle of the box in the middle of a screen of 800 by 600, two pixels to the metre.
    expect(pictureMatrix(world, { x: 200, y: 100, scale: 2 }, 800, 600)).toBe('matrix(1 0 0 1 200 200)');
  });
});

describe('a layer on the map', () => {
  const utm = { system: 'utm', zone: 17, south: false } as const;
  it('lies as it is when it is in the coordinates of the model', () => {
    const shapes = readGeoJson('{"type":"LineString","coordinates":[[478000,4760000],[478100,4760050]]}');
    expect(laid(shapes, { place: null, box: null })).toBe(shapes);
    expect(laid(shapes, { place: utm, box: null })).toBe(shapes);
  });
  it('is carried from degrees to the grid of the model', () => {
    const shapes = readGeoJson('{"type":"FeatureCollection","features":[{"type":"Feature","properties":{},"geometry":{"type":"LineString","coordinates":[[-81.25,42.98],[-81.24,42.99]]}},{"type":"Feature","properties":{},"geometry":{"type":"Point","coordinates":[-81.2,43]}}]}');
    const found = laid(shapes, { place: utm, box: null }) as NonNullable<ReturnType<typeof laid>>;
    const corner = pointOf(utm, { lon: -81.25, lat: 42.98 }) as { x: number; y: number };
    expect(found.paths[0]?.slice(0, 2)).toEqual([corner.x, corner.y]);
    expect(corner.x).toBeGreaterThan(470000);
    expect(corner.x).toBeLessThan(490000);
    expect(found.points).toHaveLength(2);
    expect(laid(shapes, { place: { system: 'degrees' }, box: null })).toBe(shapes);
  });
  it('waits when it is in degrees and nobody has said what the model is in', () => {
    const shapes = readGeoJson('{"type":"Point","coordinates":[-81.25,42.98]}');
    expect(laid(shapes, { place: null, box: { minX: 478000, minY: 4760000, maxX: 479000, maxY: 4761000 } })).toBeNull();
    // A model in degrees itself, or an empty one, takes it as it is.
    expect(laid(shapes, { place: null, box: { minX: -81.3, minY: 42.9, maxX: -81.2, maxY: 43 } })).toBe(shapes);
    expect(laid(shapes, { place: null, box: null })).toBe(shapes);
  });
  it('is drawn in numbers that count from its own corner, north up', () => {
    const drawing = drawingOf({ points: [478050, 4760020], paths: [[478000, 4760000, 478100, 4760050], [478000, 4760000, 478010, 4760000, 478010, 4760010, 478000, 4760000]] });
    expect(drawing).toEqual({
      origin: { x: 478000, y: 4760050 },
      lines: 'M0 50L100 0M0 50L10 50L10 40z',
      dots: 'M50 30z',
      box: { minX: 478000, minY: 4760000, maxX: 478100, maxY: 4760050 },
    });
    expect(drawingOf({ points: [], paths: [] })).toBeNull();
    // A town in degrees keeps the digits that a town in metres does not need.
    expect(drawingOf({ points: [], paths: [[-81.25, 42.98, -81.2412345, 42.9876543]] })?.lines).toBe('M0 0.0076543L0.0087655 0');
  });
  it('goes on the screen at the scale of the map', () => {
    const drawing = drawingOf({ points: [], paths: [[100, 50, 300, 150]] }) as NonNullable<ReturnType<typeof drawingOf>>;
    expect(drawingMatrix(drawing, { x: 200, y: 100, scale: 2 }, 800, 600)).toBe('matrix(2 0 0 2 200 200)');
  });
  it('has a box around several', () => {
    expect(around([null, { minX: 0, minY: 0, maxX: 1, maxY: 1 }, { minX: -5, minY: 2, maxX: 0, maxY: 9 }])).toEqual({ minX: -5, minY: 0, maxX: 1, maxY: 9 });
    expect(around([null])).toBeNull();
  });
});
