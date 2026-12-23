// Where a model is on Earth. The grid coordinates are those of PROJ 9.8.1 (pyproj 3.8.0) for the EPSG systems named
// beside them, and the tile numbers are the standard ones of a map on the web.
import { describe, expect, it } from 'vitest';
import { MTM, TILE, placeAt, placeText, pointOf, readPlace, readSpot, spotOf, spotText, tileUrl, tilesOf, utmZoneOf, zonesOf } from './place';
import type { Place } from './place';

const FIXTURES: { name: string; lon: number; lat: number; place: Place; epsg: number; x: number; y: number }[] = [
  { name: 'Toronto', lon: -79.3871, lat: 43.6426, place: { system: 'utm', zone: 17, south: false }, epsg: 26917, x: 630087.3752, y: 4833442.3118 },
  { name: 'London, Ontario', lon: -81.2497, lat: 42.9849, place: { system: 'utm', zone: 17, south: false }, epsg: 26917, x: 479642.3768, y: 4759168.214 },
  { name: 'Vancouver', lon: -123.1207, lat: 49.2827, place: { system: 'utm', zone: 10, south: false }, epsg: 26910, x: 491221.7707, y: 5458889.98 },
  { name: 'Ottawa', lon: -75.6972, lat: 45.4215, place: { system: 'utm', zone: 18, south: false }, epsg: 26918, x: 445454.372, y: 5030011.8343 },
  { name: 'Porto Alegre', lon: -51.2177, lat: -30.0346, place: { system: 'utm', zone: 22, south: true }, epsg: 32722, x: 479010.601, y: 6677360.7184 },
  { name: 'the edge of zone 17', lon: -78.05, lat: 44.9, place: { system: 'utm', zone: 17, south: false }, epsg: 26917, x: 732909.6952, y: 4976076.0109 },
  { name: 'Iqaluit', lon: -68.517, lat: 63.7467, place: { system: 'utm', zone: 19, south: false }, epsg: 26919, x: 523838.0324, y: 7068878.8565 },
  { name: 'Toronto', lon: -79.3871, lat: 43.6426, place: { system: 'mtm', zone: 10 }, epsg: 32190, x: 313908.5484, y: 4833634.8834 },
  { name: 'Ottawa', lon: -75.6972, lat: 45.4215, place: { system: 'mtm', zone: 9 }, epsg: 32189, x: 367626.1153, y: 5031598.4995 },
  { name: 'Montreal', lon: -73.5673, lat: 45.5017, place: { system: 'mtm', zone: 8 }, epsg: 32188, x: 299540.6466, y: 5040199.7831 },
  { name: 'London, Ontario', lon: -81.2497, lat: 42.9849, place: { system: 'mtm', zone: 11 }, epsg: 32191, x: 406766.02, y: 4761324.8828 },
  { name: 'Thunder Bay', lon: -89.2477, lat: 48.3809, place: { system: 'mtm', zone: 15 }, epsg: 32195, x: 360520.3902, y: 5360518.7982 },
  { name: 'Halifax', lon: -63.5752, lat: 44.6488, place: { system: 'mtm', zone: 5 }, epsg: 32185, x: 378154.3337, y: 4945837.5622 },
];

describe('a place on Earth and its point on the grid', () => {
  it.each(FIXTURES)('$name is where EPSG:$epsg has it, to the millimetre', ({ lon, lat, place, x, y }) => {
    const point = pointOf(place, { lon, lat });
    expect(point?.x).toBeCloseTo(x, 3);
    expect(point?.y).toBeCloseTo(y, 3);
  });

  it.each(FIXTURES)('$name comes back from EPSG:$epsg', ({ lon, lat, place, x, y }) => {
    const spot = spotOf(place, { x, y });
    expect(spot?.lon).toBeCloseTo(lon, 8);
    expect(spot?.lat).toBeCloseTo(lat, 8);
  });

  it('takes degrees as they are', () => {
    expect(pointOf({ system: 'degrees' }, { lon: -79.3871, lat: 43.6426 })).toEqual({ x: -79.3871, y: 43.6426 });
    expect(spotOf({ system: 'degrees' }, { x: -79.3871, y: 43.6426 })).toEqual({ lon: -79.3871, lat: 43.6426 });
  });

  it('says no to numbers that cannot be of the system', () => {
    // Metres are not degrees, a northing of the north is not one of the south, and there is no zone 61.
    expect(spotOf({ system: 'degrees' }, { x: 630087, y: 4833442 })).toBeNull();
    expect(spotOf({ system: 'utm', zone: 17, south: false }, { x: 630087, y: -5 })).toBeNull();
    expect(spotOf({ system: 'utm', zone: 22, south: true }, { x: 479010, y: 10000001 })).toBeNull();
    expect(spotOf({ system: 'utm', zone: 61, south: false }, { x: 500000, y: 4833442 })).toBeNull();
    expect(spotOf({ system: 'mtm', zone: 18 }, { x: 304800, y: 4833442 })).toBeNull();
    expect(spotOf({ system: 'utm', zone: 17, south: false }, { x: 9e6, y: 4833442 })).toBeNull();
    expect(spotOf({ system: 'utm', zone: 17, south: false }, { x: Number.NaN, y: 1 })).toBeNull();
    expect(pointOf({ system: 'mtm', zone: 0 }, { lon: -79, lat: 43 })).toBeNull();
  });

  it('knows the zones', () => {
    expect(MTM).toHaveLength(17);
    expect(MTM[9]).toBe(-79.5);
    expect([utmZoneOf(-79.3871), utmZoneOf(-123.1207), utmZoneOf(-180), utmZoneOf(180), utmZoneOf(0)]).toEqual([17, 10, 1, 60, 31]);
    expect(placeAt({ lon: -79.3871, lat: 43.6426 })).toEqual({ system: 'utm', zone: 17, south: false });
    expect(placeAt({ lon: -51.2177, lat: -30.0346 })).toEqual({ system: 'utm', zone: 22, south: true });
  });

  it('says them in words', () => {
    expect(placeText({ system: 'utm', zone: 17, south: false })).toBe('UTM zone 17 north');
    expect(placeText({ system: 'utm', zone: 22, south: true })).toBe('UTM zone 22 south');
    expect(placeText({ system: 'mtm', zone: 10 })).toBe('MTM zone 10');
    expect(placeText({ system: 'degrees' })).toBe('longitude and latitude');
    expect(spotText({ lon: -79.3871, lat: 43.6426 })).toBe('43.6426° N, 79.3871° W');
    expect(spotText({ lon: 8.5417, lat: -30.03461 })).toBe('30.0346° S, 8.5417° E');
  });
});

describe('a place as somebody types it', () => {
  it('reads latitude first, as a map on the web gives it', () => {
    expect(readSpot('43.6426, -79.3871')).toEqual({ lon: -79.3871, lat: 43.6426 });
    expect(readSpot('  -30.0346   -51.2177 ')).toEqual({ lon: -51.2177, lat: -30.0346 });
    expect(readSpot('43.6426° N, 79.3871° W')).toEqual({ lon: -79.3871, lat: 43.6426 });
    expect(readSpot('79.3871 W 43.6426 N')).toEqual({ lon: -79.3871, lat: 43.6426 });
    expect(readSpot('30.0346 s, 51.2177 w')).toEqual({ lon: -51.2177, lat: -30.0346 });
  });

  it('reads nothing into what is not a place', () => {
    for (const text of ['', 'Toronto', '43.6426', '43.6426, -79.3871, 100', '95, 10', '43, 200', '43 N, 79 N', '43 E, 79 E']) expect(readSpot(text), text).toBeNull();
  });
});

describe('the pictures behind a view', () => {
  const toronto = { system: 'utm', zone: 17, south: false } as const;
  const centre = { x: 630087.3752, y: 4833442.3118 };
  const numbers = (tiles: { x: number; y: number }[] | null): string[] => (tiles ?? []).map(({ x, y }) => `${x}/${y}`);

  it('asks OpenStreetMap by the address it wants', () => {
    expect(tileUrl(16, 18316, 23920)).toBe('https://tile.openstreetmap.org/16/18316/23920.png');
  });

  it('picks the depth whose pixels are those of the screen', () => {
    // A pixel of the pictures at Toronto is 1.73 m at depth 16, half of it at 17 and twice at 15.
    for (const [scale, z] of [[1 / 1.73, 16], [1 / 0.86, 17], [1 / 3.46, 15], [1 / 110, 10], [50, 19], [1 / 2000, 6]] as const) {
      const tiles = tilesOf(toronto, { ...centre, scale }, 800, 560) ?? [];
      expect(tiles[0]?.z, `scale ${scale}`).toBe(z);
    }
  });

  it('covers the view and no more, with the picture of the place among them', () => {
    const tiles = tilesOf(toronto, { ...centre, scale: 1 / 1.73 }, 800, 560) ?? [];
    expect(numbers(tiles)).toContain('18316/23920');
    expect(tiles.length).toBeGreaterThanOrEqual(12);
    expect(tiles.length).toBeLessThanOrEqual(24);
    // Every one of them shows on the screen, and the screen is covered: each corner of it is inside one.
    const within = (tile: (typeof tiles)[number], px: number, py: number): boolean => {
      const [a, b, c, d, e, f] = tile.matrix;
      const det = a * d - b * c;
      const [u, v] = [(d * (px - e) - c * (py - f)) / det, (a * (py - f) - b * (px - e)) / det];
      return u >= -0.01 && u <= TILE + 0.01 && v >= -0.01 && v <= TILE + 0.01;
    };
    for (const [px, py] of [[0, 0], [800, 0], [0, 560], [800, 560], [400, 280]] as const) expect(tiles.filter((tile) => within(tile, px, py)).length, `${px},${py}`).toBeGreaterThanOrEqual(1);
    for (const { matrix: [a, b, c, d, e, f] } of tiles) {
      const xs = [e, e + a * TILE, e + c * TILE, e + (a + c) * TILE];
      const ys = [f, f + b * TILE, f + d * TILE, f + (b + d) * TILE];
      expect(Math.max(...xs)).toBeGreaterThan(0);
      expect(Math.min(...xs)).toBeLessThan(800);
      expect(Math.max(...ys)).toBeGreaterThan(0);
      expect(Math.min(...ys)).toBeLessThan(560);
    }
  });

  it('lays a picture where the grid has its corners, turned a little as the grid is', () => {
    const tiles = tilesOf(toronto, { ...centre, scale: 1 / 1.73 }, 800, 560) ?? [];
    const [a, b, c, d] = (tiles.find(({ x, y }) => x === 18316 && y === 23920) as (typeof tiles)[number]).matrix;
    // About one pixel to a pixel, north up, and the grid of zone 17 leans 1.1 degrees there.
    expect(a).toBeGreaterThan(0.95);
    expect(a).toBeLessThan(1.05);
    expect(d).toBeGreaterThan(0.95);
    expect(d).toBeLessThan(1.05);
    expect(Math.atan2(b, a) * (180 / Math.PI)).toBeCloseTo(-1.1, 0);
    expect(Math.abs(c + b)).toBeLessThan(0.001);
  });

  it('puts neighbours edge to edge', () => {
    const tiles = tilesOf(toronto, { ...centre, scale: 1 / 1.73 }, 800, 560) ?? [];
    const one = tiles.find(({ x, y }) => x === 18316 && y === 23920) as (typeof tiles)[number];
    const next = tiles.find(({ x, y }) => x === 18317 && y === 23920) as (typeof tiles)[number];
    const [a, b, , , e, f] = one.matrix;
    expect(next.matrix[4]).toBeCloseTo(e + a * TILE, 6);
    expect(next.matrix[5]).toBeCloseTo(f + b * TILE, 6);
  });

  it('goes less deep for a view that would need too many', () => {
    const few = tilesOf(toronto, { ...centre, scale: 1 / 1.73 }, 4000, 3000, 12) ?? [];
    expect(few.length).toBeLessThanOrEqual(12);
    expect(few[0]?.z).toBeLessThan(16);
  });

  it('takes degrees, with the pictures taller than wide away from the equator', () => {
    const tiles = tilesOf({ system: 'degrees' }, { x: -79.3871, y: 43.6426, scale: 800 / 0.02 }, 800, 560) ?? [];
    expect(numbers(tiles)).toContain(`${tiles[0]?.z === 16 ? '18316/23920' : tiles[0]?.z === 15 ? '9158/11960' : '4579/5980'}`);
    const [a, , , d] = (tiles[0] as (typeof tiles)[number]).matrix;
    expect(a / d).toBeCloseTo(1 / Math.cos(43.6426 * (Math.PI / 180)), 1);
  });

  it('reads back what it kept between visits, and nothing else', () => {
    const places: Place[] = [{ system: 'degrees' }, { system: 'utm', zone: 17, south: false }, { system: 'utm', zone: 22, south: true }, { system: 'mtm', zone: 10 }];
    for (const place of places) expect(readPlace(JSON.parse(JSON.stringify(place)))).toEqual(place);
    for (const wrong of [null, 'utm', 17, {}, { system: 'utm' }, { system: 'utm', zone: 0 }, { system: 'utm', zone: 61 }, { system: 'utm', zone: 17.5 }, { system: 'utm', zone: '17' }, { system: 'mtm', zone: 18 }, { system: 'state plane', zone: 3 }]) {
      expect(readPlace(wrong), JSON.stringify(wrong)).toBeNull();
    }
    // A zone without its half is the northern one.
    expect(readPlace({ system: 'utm', zone: 17 })).toEqual({ system: 'utm', zone: 17, south: false });
  });

  it('lists the zones with the part of the world that each is for', () => {
    const utm = zonesOf('utm');
    expect(utm).toHaveLength(60);
    expect(utm[0]).toEqual([1, '1: 180° W to 174° W']);
    expect(utm[16]).toEqual([17, '17: 84° W to 78° W']);
    expect(utm[30]).toEqual([31, '31: 0° E to 6° E']);
    expect(utm[59]).toEqual([60, '60: 174° E to 180° E']);
    const mtm = zonesOf('mtm');
    expect(mtm).toHaveLength(MTM.length);
    expect(mtm[9]).toEqual([10, '10: around 79.5° W']);
  });

  it('has nothing for a view that is nowhere', () => {
    expect(tilesOf({ system: 'degrees' }, { x: 500, y: 500, scale: 1 }, 800, 560)).toBeNull();
    expect(tilesOf({ system: 'utm', zone: 17, south: false }, { x: 500000, y: -90000, scale: 1 }, 800, 560)).toBeNull();
  });
});
