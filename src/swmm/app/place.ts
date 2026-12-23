// Where a model is on Earth, and the street map that goes behind it. A SWMM file has coordinates and no word about
// what they mean, so somebody has to say: longitude and latitude, UTM, or Canada's MTM. The streets are the picture tiles
// of OpenStreetMap, each one laid over the part of the model's own map that it covers.
import type { View } from './map';
import type { Point } from './network';

export type Place = { system: 'degrees' } | { system: 'utm'; zone: number; south: boolean } | { system: 'mtm'; zone: number };
export interface Spot { lon: number; lat: number }

/** The middle meridian of each MTM zone of Canada, zone 1 first, as EPSG has them (NAD83 / MTM zone 1 to 17). */
export const MTM: readonly number[] = [-53, -56, -58.5, -61.5, -64.5, -67.5, -70.5, -73.5, -76.5, -79.5, -82.5, -81, -84, -87, -90, -93, -96];
export const utmZoneOf = (lon: number): number => Math.min(Math.max(Math.floor((lon + 180) / 6) + 1, 1), 60);

// The ellipsoid of NAD83 (GRS 80). WGS 84 differs from it by a tenth of a millimetre.
const A = 6378137;
const F = 1 / 298.257222101;
const N = F / (2 - F);
const RADIUS = (A / (1 + N)) * (1 + N ** 2 / 4 + N ** 4 / 64);
const ALPHA = [N / 2 - (2 * N ** 2) / 3 + (5 * N ** 3) / 16, (13 * N ** 2) / 48 - (3 * N ** 3) / 5, (61 * N ** 3) / 240];
const BETA = [N / 2 - (2 * N ** 2) / 3 + (37 * N ** 3) / 96, N ** 2 / 48 + N ** 3 / 15, (17 * N ** 3) / 480];
const DELTA = [2 * N - (2 * N ** 2) / 3 - 2 * N ** 3, (7 * N ** 2) / 3 - (8 * N ** 3) / 5, (56 * N ** 3) / 15];
const E = (2 * Math.sqrt(N)) / (1 + N);
const RAD = Math.PI / 180;

interface Grid { middle: number; scale: number; east: number; north: number }
function gridOf(place: Exclude<Place, { system: 'degrees' }>): Grid | null {
  if (place.system === 'utm') return Number.isInteger(place.zone) && place.zone >= 1 && place.zone <= 60 ? { middle: place.zone * 6 - 183, scale: 0.9996, east: 500000, north: place.south ? 10000000 : 0 } : null;
  const middle = MTM[place.zone - 1];
  return middle === undefined ? null : { middle, scale: 0.9999, east: 304800, north: 0 };
}

/** Transverse Mercator by Krüger's series: good to a millimetre inside a zone, and sane well outside it. */
function onGrid({ middle, scale, east, north }: Grid, { lon, lat }: Spot): Point {
  const sine = Math.sin(lat * RAD);
  const t = Math.sinh(Math.atanh(sine) - E * Math.atanh(E * sine));
  const turn = (lon - middle) * RAD;
  const xi = Math.atan2(t, Math.cos(turn));
  const eta = Math.atanh(Math.sin(turn) / Math.hypot(1, t));
  let [x, y] = [eta, xi];
  ALPHA.forEach((alpha, i) => {
    const twice = 2 * (i + 1);
    x += alpha * Math.cos(twice * xi) * Math.sinh(twice * eta);
    y += alpha * Math.sin(twice * xi) * Math.cosh(twice * eta);
  });
  return { x: east + scale * RADIUS * x, y: north + scale * RADIUS * y };
}
function offGrid({ middle, scale, east, north }: Grid, { x, y }: Point): Spot {
  const xi = (y - north) / (scale * RADIUS);
  const eta = (x - east) / (scale * RADIUS);
  let [xi0, eta0] = [xi, eta];
  BETA.forEach((beta, i) => {
    const twice = 2 * (i + 1);
    xi0 -= beta * Math.sin(twice * xi) * Math.cosh(twice * eta);
    eta0 -= beta * Math.cos(twice * xi) * Math.sinh(twice * eta);
  });
  const chi = Math.asin(Math.sin(xi0) / Math.cosh(eta0));
  const lat = DELTA.reduce((sum, delta, i) => sum + delta * Math.sin(2 * (i + 1) * chi), chi);
  return { lon: middle + Math.atan2(Math.sinh(eta0), Math.cos(xi0)) / RAD, lat: lat / RAD };
}

/** The pictures stop at this latitude, where their projection would need an endless sheet. */
const TOP = 85.0511;
/** Further from the middle of a zone than this, the numbers are not of that zone: no grid is used half a world wide. */
const WIDE = 40;

/** Where a point of the model is on Earth, or null when its numbers cannot be of that system. */
export function spotOf(place: Place, at: Point): Spot | null {
  if (!Number.isFinite(at.x) || !Number.isFinite(at.y)) return null;
  if (place.system === 'degrees') return Math.abs(at.x) <= 180 && Math.abs(at.y) <= TOP ? { lon: at.x, lat: at.y } : null;
  const grid = gridOf(place);
  if (!grid) return null;
  const spot = offGrid(grid, at);
  const sane = Number.isFinite(spot.lon) && Number.isFinite(spot.lat) && Math.abs(spot.lat) <= TOP && Math.abs(spot.lon - grid.middle) <= WIDE
    // A northing of the wrong half of the world is a zone picked wrong.
    && (place.system !== 'utm' || (place.south ? at.y <= 10000000 : at.y >= 0));
  return sane ? { lon: ((spot.lon + 540) % 360) - 180, lat: spot.lat } : null;
}

/** The point of the model for a place on Earth. */
export function pointOf(place: Place, spot: Spot): Point | null {
  if (place.system === 'degrees') return { x: spot.lon, y: spot.lat };
  const grid = gridOf(place);
  return grid ? onGrid(grid, spot) : null;
}

/** The system for a model that starts at a place: its UTM zone, in metres like everything else in the model. */
export const placeAt = ({ lon, lat }: Spot): Place => ({ system: 'utm', zone: utmZoneOf(lon), south: lat < 0 });

/** A place as it was kept between visits, if it still reads as one. */
export function readPlace(found: unknown): Place | null {
  if (typeof found !== 'object' || found === null) return null;
  const { system, zone, south } = found as Record<string, unknown>;
  if (system === 'degrees') return { system };
  const whole = typeof zone === 'number' && Number.isInteger(zone);
  if (system === 'utm' && whole && zone >= 1 && zone <= 60) return { system, zone, south: south === true };
  if (system === 'mtm' && whole && zone >= 1 && zone <= MTM.length) return { system, zone };
  return null;
}

const meridian = (lon: number): string => `${Math.abs(lon)}° ${lon < 0 ? 'W' : 'E'}`;
/** The zones of a system with the part of the world that each is for, for a menu. */
export const zonesOf = (system: 'utm' | 'mtm'): [zone: number, text: string][] => (system === 'utm'
  ? Array.from({ length: 60 }, (_, i) => [i + 1, `${i + 1}: ${meridian(i * 6 - 180)} to ${meridian(i * 6 - 174)}`])
  : MTM.map((middle, i) => [i + 1, `${i + 1}: around ${meridian(middle)}`]));

export const placeText = (place: Place): string => (place.system === 'degrees' ? 'longitude and latitude' : place.system === 'utm' ? `UTM zone ${place.zone} ${place.south ? 'south' : 'north'}` : `MTM zone ${place.zone}`);

const degrees = (value: number, plus: string, minus: string): string => `${Math.abs(value).toFixed(4)}° ${value < 0 ? minus : plus}`;
export const spotText = ({ lon, lat }: Spot): string => `${degrees(lat, 'N', 'S')}, ${degrees(lon, 'E', 'W')}`;

/** "43.6426, -79.3871" as a map on the web gives it: latitude first. Letters for the four winds are taken too. */
export function readSpot(text: string): Spot | null {
  const parts = [...text.trim().toUpperCase().matchAll(/([-+]?\d+(?:\.\d+)?)\s*°?\s*([NSEW])?/g)];
  if (parts.length !== 2) return null;
  const [first, second] = parts.map(([, number, wind]) => ({ value: Number(number), wind: wind ?? '' })) as [{ value: number; wind: string }, { value: number; wind: string }];
  // With letters, either may come first.
  const swapped = 'EW'.includes(first.wind) && first.wind !== '' && (second.wind === '' || 'NS'.includes(second.wind));
  const [north, east] = swapped ? [second, first] : [first, second];
  if ((north.wind !== '' && !'NS'.includes(north.wind)) || (east.wind !== '' && !'EW'.includes(east.wind))) return null;
  const lat = north.wind === 'S' ? -Math.abs(north.value) : north.value;
  const lon = east.wind === 'W' ? -Math.abs(east.value) : east.value;
  return Math.abs(lat) <= TOP && Math.abs(lon) <= 180 ? { lon, lat } : null;
}

// ---------------------------------------------------------------- the pictures of the streets

/** OpenStreetMap asks for exactly this address. */
export const tileUrl = (z: number, x: number, y: number): string => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
export const TILE = 256;
const DEEPEST = 19;
/** Metres to a pixel of the pictures at the equator, with the whole world on one of them. */
const WORLD = (2 * Math.PI * A) / TILE;

export interface Tile {
  z: number; x: number; y: number;
  /** Lays the picture over its part of the map: the six numbers of a CSS matrix, for a square of 256 pixels. */
  matrix: [number, number, number, number, number, number];
}

const tileX = (lon: number, z: number): number => ((lon + 180) / 360) * 2 ** z;
const tileY = (lat: number, z: number): number => ((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2) * 2 ** z;
const lonOf = (x: number, z: number): number => (x / 2 ** z) * 360 - 180;
const latOf = (y: number, z: number): number => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) / RAD;

/**
 * The pictures that cover a view of the map, at the depth whose pixels are nearest to those of the screen, and no more of
 * them than `most`. Null when the view is nowhere on Earth in that system.
 */
export function tilesOf(place: Place, view: View, width: number, height: number, most = 40): Tile[] | null {
  const [halfX, halfY] = [width / 2 / view.scale, height / 2 / view.scale];
  // The corners and the middles of the sides: a grid is not square to the meridians.
  const spots = [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => spotOf(place, { x: view.x + i * halfX, y: view.y + j * halfY })));
  const middle = spots[4];
  if (!middle || spots.some((spot) => spot === null)) return null;
  const seen = spots as Spot[];
  const [west, east] = [Math.min(...seen.map(({ lon }) => lon)), Math.max(...seen.map(({ lon }) => lon))];
  const [south, north] = [Math.min(...seen.map(({ lat }) => lat)), Math.max(...seen.map(({ lat }) => lat))];
  // A view over the line where the day changes is not what a storm sewer needs.
  if (east - west > 180) return null;
  const perPixel = (place.system === 'degrees' ? (2 * Math.PI * A * Math.cos(middle.lat * RAD)) / 360 : 1) / view.scale;
  let z = Math.min(Math.max(Math.round(Math.log2((WORLD * Math.cos(middle.lat * RAD)) / perPixel)), 0), DEEPEST);
  const on = ({ x, y }: Point): Point => ({ x: width / 2 + (x - view.x) * view.scale, y: height / 2 - (y - view.y) * view.scale });
  for (; z >= 0; z -= 1) {
    const last = 2 ** z - 1;
    const clamp = (value: number): number => Math.min(Math.max(Math.floor(value), 0), last);
    const [x0, x1, y0, y1] = [clamp(tileX(west, z)), clamp(tileX(east, z)), clamp(tileY(north, z)), clamp(tileY(south, z))];
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > most && z > 0) continue;
    const tiles: Tile[] = [];
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const corner = (dx: number, dy: number): Point | null => {
          const point = pointOf(place, { lon: lonOf(x + dx, z), lat: latOf(y + dy, z) });
          return point ? on(point) : null;
        };
        const [here, right, down] = [corner(0, 0), corner(1, 0), corner(0, 1)];
        if (!here || !right || !down) continue;
        tiles.push({ z, x, y, matrix: [(right.x - here.x) / TILE, (right.y - here.y) / TILE, (down.x - here.x) / TILE, (down.y - here.y) / TILE, here.x, here.y] });
      }
    }
    return tiles;
  }
  return null;
}
