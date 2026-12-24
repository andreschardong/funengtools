// Drawings and pictures that lie behind the map: a GeoJSON file, a shapefile, a DXF drawing, or a picture with the six
// numbers that say where it is. They are read here, in the browser. They are not part of the model and not saved with it.
import type { Box, Point } from './network';
import { pointOf } from './place';
import type { Place } from './place';

/** What a file is to a layer, by the end of its name. */
export type LayerFile = 'geojson' | 'shapefile' | 'dxf' | 'picture' | 'world' | 'projection' | 'beside';

const ENDS: readonly [LayerFile, RegExp][] = [
  ['geojson', /\.(geojson|json)$/i],
  ['shapefile', /\.shp$/i],
  ['dxf', /\.dxf$/i],
  ['picture', /\.(png|jpe?g|gif|webp|bmp)$/i],
  // The world file of a picture: its ending is the first and the last letter of the picture's and a w, or the whole with a w.
  ['world', /\.(pgw|jgw|jpgw|jpegw|pngw|gfw|bpw|wld)$/i],
  ['projection', /\.prj$/i],
  // What a GIS writes beside a .shp file. The page needs none of it and says nothing about it.
  ['beside', /\.(dbf|shx|cpg|sbn|sbx|qpj|qix|qmd)$/i],
];
export const layerFileOf = (name: string): LayerFile | null => ENDS.find(([, end]) => end.test(name))?.[0] ?? null;
/** "parcels" for parcels.shp, parcels.prj and Parcels.DBF: the files of one layer have one stem. */
export const stemOf = (name: string): string => name.replace(/\.[^.]+$/, '').toLowerCase();

/** The lines and points of a file, as the file has them. */
export interface Shapes {
  /** Lone points: x, y, x, y. */
  points: number[];
  /** Lines and outlines, each as x, y, x, y. An outline ends where it began. */
  paths: number[][];
  /** The numbers are longitude and latitude, as far as the file says or shows. */
  degrees: boolean;
  /** What the file has and the page does not draw: "3 texts". */
  left: string[];
}

/** A file that cannot be a layer. The message goes after the name of the file: "roads.dxf has no drawing in it." */
export class LayerError extends Error {
  override name = 'LayerError';
}

/** More corners than this make a page slow to drag, in any browser. */
export const MOST = 600_000;
const many = (number: number): string => number.toLocaleString('en-CA');
const cornersOf = ({ points, paths }: Pick<Shapes, 'points' | 'paths'>): number => points.length / 2 + paths.reduce((sum, path) => sum + path.length / 2, 0);

function checked(shapes: Shapes): Shapes {
  const corners = cornersOf(shapes);
  if (corners === 0) throw new LayerError('has no points, lines or outlines in it');
  if (corners > MOST) throw new LayerError(`has ${many(corners)} corners, and ${many(MOST)} is as many as a web page draws without stalling. Cut it down to the surroundings of the model first`);
  return shapes;
}

/** Whether numbers can be longitude and latitude. Those of a town in metres cannot: they are too large. */
function inDegrees({ points, paths }: Pick<Shapes, 'points' | 'paths'>): boolean {
  for (const list of [points, ...paths]) {
    for (let i = 0; i < list.length; i += 2) if (Math.abs(list[i] as number) > 180 || Math.abs(list[i + 1] as number) > 90) return false;
  }
  return true;
}

/** A GeoJSON file: a geometry, a feature or a collection of them. */
export function readGeoJson(text: string): Shapes {
  let found: unknown;
  try {
    found = JSON.parse(text);
  } catch {
    throw new LayerError('is not JSON that can be read');
  }
  const shapes: Shapes = { points: [], paths: [], degrees: true, left: [] };
  const pair = (value: unknown): [number, number] | null => (Array.isArray(value) && typeof value[0] === 'number' && typeof value[1] === 'number' && Number.isFinite(value[0]) && Number.isFinite(value[1]) ? [value[0], value[1]] : null);
  const point = (value: unknown): void => {
    const at = pair(value);
    if (at) shapes.points.push(...at);
  };
  const path = (value: unknown): void => {
    if (!Array.isArray(value)) return;
    const flat = value.flatMap((corner) => pair(corner) ?? []);
    if (flat.length >= 4) shapes.paths.push(flat);
    else if (flat.length === 2) shapes.points.push(...flat);
  };
  const each = (value: unknown, read: (part: unknown) => void): void => {
    if (Array.isArray(value)) for (const part of value) read(part);
  };
  const walk = (part: unknown, deep: number): void => {
    if (typeof part !== 'object' || part === null || deep > 20) return;
    const { type, features, geometry, geometries, coordinates } = part as Record<string, unknown>;
    if (type === 'FeatureCollection') each(features, (feature) => walk(feature, deep + 1));
    else if (type === 'Feature') walk(geometry, deep + 1);
    else if (type === 'GeometryCollection') each(geometries, (inner) => walk(inner, deep + 1));
    else if (type === 'Point') point(coordinates);
    else if (type === 'MultiPoint') each(coordinates, point);
    else if (type === 'LineString') path(coordinates);
    else if (type === 'MultiLineString' || type === 'Polygon') each(coordinates, path);
    else if (type === 'MultiPolygon') each(coordinates, (rings) => each(rings, path));
  };
  walk(found, 0);
  if (cornersOf(shapes) === 0 && (typeof found !== 'object' || found === null || !('type' in found))) throw new LayerError('is JSON, but not GeoJSON: it has no geometry');
  // GeoJSON is longitude and latitude by its standard. Older files name another system, and some are in metres and say nothing.
  const named = (found as { crs?: { properties?: { name?: unknown } } }).crs?.properties?.name;
  shapes.degrees = typeof named === 'string' ? /CRS:?84|EPSG:+(4326|4269|4617)$/i.test(named) : inDegrees(shapes);
  return checked(shapes);
}

/** A shapefile, the .shp file of it, with the text of its .prj file when that came along. Points, lines and outlines, flat. */
export function readShapefile(bytes: Uint8Array, projection = ''): Shapes {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 100 || view.getInt32(0) !== 9994) throw new LayerError('is not a shapefile: it does not begin as one');
  const shapes: Shapes = { points: [], paths: [], degrees: false, left: [] };
  let [at, other] = [100, 0];
  const pairs = (from: number, count: number, end: number): number[] => {
    const flat: number[] = [];
    for (let i = 0; i < count && from + i * 16 + 16 <= end; i += 1) {
      const [x, y] = [view.getFloat64(from + i * 16, true), view.getFloat64(from + i * 16 + 8, true)];
      if (Number.isFinite(x) && Number.isFinite(y)) flat.push(x, y);
    }
    return flat;
  };
  while (at + 12 <= bytes.length) {
    // The length of a record counts 16-bit words, and is written the other way round than everything inside it.
    const length = view.getInt32(at + 4) * 2;
    if (length < 4) break;
    const [start, end] = [at + 8, Math.min(at + 8 + length, bytes.length)];
    const type = view.getInt32(start, true);
    // 1 is a point, 3 a line, 5 an outline and 8 several points. Ten more is the same with heights, twenty more with measures.
    const kind = type < 30 ? type % 10 : -1;
    if (kind === 1 && start + 20 <= end) shapes.points.push(...pairs(start + 4, 1, end));
    else if (kind === 8 && start + 40 <= end) shapes.points.push(...pairs(start + 40, view.getInt32(start + 36, true), end));
    else if ((kind === 3 || kind === 5) && start + 44 <= end) {
      const [parts, count] = [view.getInt32(start + 36, true), view.getInt32(start + 40, true)];
      const first = start + 44 + parts * 4;
      if (parts > 0 && count > 0 && first <= end) {
        for (let part = 0; part < parts; part += 1) {
          const from = view.getInt32(start + 44 + part * 4, true);
          const to = part + 1 < parts ? view.getInt32(start + 44 + (part + 1) * 4, true) : count;
          if (from < 0 || to > count || to - from < 1) continue;
          const flat = pairs(first + from * 16, to - from, end);
          if (flat.length >= 4) shapes.paths.push(flat);
        }
      }
    } else if (type !== 0) other += 1;
    at = end;
  }
  if (other) shapes.left.push(`${many(other)} ${other === 1 ? 'shape of a kind' : 'shapes of a kind'} that is not points, lines or outlines`);
  // A .prj file that names a projection is in metres or feet. One that names only the round Earth is in degrees.
  shapes.degrees = projection.trim() ? !/PROJCS|PROJCRS/i.test(projection) && /GEOGCS|GEOGCRS|GEODCRS/i.test(projection) : inDegrees(shapes);
  return checked(shapes);
}

/** An arc as straight pieces: one every seven and a half degrees is round enough behind a map. */
function arc(x: number, y: number, radius: number, from: number, to: number): number[] {
  const sweep = to > from ? to - from : to - from + 360;
  const steps = Math.max(Math.ceil(sweep / 7.5), 2);
  const flat: number[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const angle = ((from + (sweep * i) / steps) * Math.PI) / 180;
    flat.push(x + radius * Math.cos(angle), y + radius * Math.sin(angle));
  }
  return flat;
}

/** A DXF drawing as text: the lines, polylines, circles, arcs and points of its model space. */
export function readDxf(text: string): Shapes {
  if (text.startsWith('AutoCAD Binary DXF')) throw new LayerError('is a binary DXF. Save it as a text (ASCII) DXF, and it opens');
  const lines = text.split(/\r\n|\r|\n/);
  const shapes: Shapes = { points: [], paths: [], degrees: false, left: [] };
  const left = new Map<string, number>();
  type Entity = { type: string; codes: Map<number, number[]>; flags: number; paper: boolean };
  let [inside, entity, polyline] = [false, null as Entity | null, null as { flat: number[]; closed: boolean } | null];
  let [section, seen] = ['', false];
  const first = (found: Entity, code: number): number | undefined => found.codes.get(code)?.[0];
  const closedPath = (flat: number[], closed: boolean): void => {
    if (flat.length < 4) return;
    if (closed && (flat[0] !== flat.at(-2) || flat[1] !== flat.at(-1))) flat.push(flat[0] as number, flat[1] as number);
    shapes.paths.push(flat);
  };
  const end = (): void => {
    const found = entity;
    entity = null;
    if (!found || found.paper) return;
    const [x, y, x2, y2, radius] = [first(found, 10), first(found, 20), first(found, 11), first(found, 21), first(found, 40)];
    const [xs, ys] = [found.codes.get(10) ?? [], found.codes.get(20) ?? []];
    const corners = (): number[] => xs.flatMap((value, i) => (ys[i] === undefined ? [] : [value, ys[i] as number]));
    switch (found.type) {
      case 'LINE':
        if (x !== undefined && y !== undefined && x2 !== undefined && y2 !== undefined) shapes.paths.push([x, y, x2, y2]);
        break;
      case 'POINT':
        if (x !== undefined && y !== undefined) shapes.points.push(x, y);
        break;
      case 'LWPOLYLINE':
        closedPath(corners(), (found.flags & 1) === 1);
        break;
      case 'POLYLINE':
        polyline = { flat: [], closed: (found.flags & 1) === 1 };
        break;
      case 'VERTEX':
        if (polyline && x !== undefined && y !== undefined) polyline.flat.push(x, y);
        break;
      case 'SEQEND':
        if (polyline) closedPath(polyline.flat, polyline.closed);
        polyline = null;
        break;
      case 'CIRCLE':
        if (x !== undefined && y !== undefined && radius !== undefined && radius > 0) shapes.paths.push(arc(x, y, radius, 0, 360));
        break;
      case 'ARC': {
        const [from, to] = [first(found, 50), first(found, 51)];
        if (x !== undefined && y !== undefined && radius !== undefined && radius > 0 && from !== undefined && to !== undefined) shapes.paths.push(arc(x, y, radius, from, to));
        break;
      }
      case 'SPLINE': {
        // Through the points that the curve was drawn by, in straight pieces: close enough for something to draw over.
        const [fx, fy] = [found.codes.get(11) ?? [], found.codes.get(21) ?? []];
        const flat = fx.length >= 2 ? fx.flatMap((value, i) => (fy[i] === undefined ? [] : [value, fy[i] as number])) : corners();
        closedPath(flat, (found.flags & 1) === 1);
        break;
      }
      default: {
        const word = found.type === 'TEXT' || found.type === 'MTEXT' ? 'text' : found.type === 'INSERT' ? 'block' : found.type === 'HATCH' ? 'hatch' : found.type === 'DIMENSION' ? 'dimension' : 'other thing';
        left.set(word, (left.get(word) ?? 0) + 1);
      }
    }
  };
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number.parseInt((lines[i] as string).trim(), 10);
    const value = (lines[i + 1] as string).trim();
    if (!Number.isFinite(code)) continue;
    if (code === 0) {
      end();
      if (value === 'SECTION') section = '?';
      else if (value === 'ENDSEC') [section, inside] = ['', false];
      else if (value === 'EOF') break;
      else if (inside) entity = { type: value.toUpperCase(), codes: new Map(), flags: 0, paper: false };
    } else if (code === 2 && section === '?') {
      section = value.toUpperCase();
      inside = section === 'ENTITIES';
      seen ||= inside;
    } else if (entity) {
      if (code === 70) entity.flags = Number.parseInt(value, 10) || 0;
      // What is drawn on a sheet for the printer is not part of the drawing itself.
      else if (code === 67) entity.paper = value === '1';
      else if (code === 10 || code === 20 || code === 11 || code === 21 || code === 40 || code === 50 || code === 51) {
        const number = Number(value);
        if (Number.isFinite(number)) entity.codes.set(code, [...(entity.codes.get(code) ?? []), number]);
      }
    }
  }
  end();
  if (!seen) throw new LayerError('has no drawing in it: a DXF file keeps that in a section named ENTITIES');
  for (const [word, count] of left) shapes.left.push(`${many(count)} ${word}${count === 1 ? '' : word === 'hatch' ? 'es' : 's'}`);
  return checked(shapes);
}

/** The six numbers of a world file: where the middle of the first pixel is, and what one pixel to the right and one down are. */
export interface World { a: number; d: number; b: number; e: number; c: number; f: number }

export function readWorld(text: string): World | null {
  const numbers = text.trim().split(/\s+/).map((word) => Number(word.replace(',', '.')));
  const [a, d, b, e, c, f] = numbers;
  if (numbers.length < 6 || numbers.slice(0, 6).some((number) => !Number.isFinite(number))) return null;
  // A picture with no width or no height is nowhere.
  return (a as number) * (e as number) - (b as number) * (d as number) === 0 ? null : { a: a as number, d: d as number, b: b as number, e: e as number, c: c as number, f: f as number };
}

/** The numbers of a picture that fills a box of the map, north up. */
export const worldOver = (box: Box, width: number, height: number): World => {
  const [a, e] = [(box.maxX - box.minX) / width, -(box.maxY - box.minY) / height];
  return { a, d: 0, b: 0, e, c: box.minX + a / 2, f: box.maxY + e / 2 };
};

/** The four corners of a picture on the map. */
export function cornersOfPicture(world: World, width: number, height: number): Point[] {
  const at = (column: number, row: number): Point => ({ x: world.a * (column - 0.5) + world.b * (row - 0.5) + world.c, y: world.d * (column - 0.5) + world.e * (row - 0.5) + world.f });
  return [at(0, 0), at(width, 0), at(width, height), at(0, height)];
}

/** What a kind of model coordinates the page was told, for laying a layer over it. */
export interface Ground {
  place: Place | null;
  /** Around the model, or null while it is empty. */
  box: Box | null;
}

/**
 * The corners of a layer in the coordinates of the model. A layer in longitude and latitude is carried over to the grid of
 * the model when the page knows that grid. Null while it cannot be said where the layer goes: it is in degrees, the model is
 * not, and nobody has said yet what the model's coordinates are.
 */
export function laid(shapes: Shapes, { place, box }: Ground): Pick<Shapes, 'points' | 'paths'> | null {
  if (!shapes.degrees || place?.system === 'degrees') return shapes;
  if (!place) {
    const degrees = box === null || (Math.abs(box.minX) <= 180 && Math.abs(box.maxX) <= 180 && Math.abs(box.minY) <= 90 && Math.abs(box.maxY) <= 90);
    return degrees ? shapes : null;
  }
  const carry = (flat: number[]): number[] => {
    const moved: number[] = [];
    for (let i = 0; i < flat.length; i += 2) {
      const at = pointOf(place, { lon: flat[i] as number, lat: flat[i + 1] as number });
      if (at && Number.isFinite(at.x) && Number.isFinite(at.y)) moved.push(at.x, at.y);
    }
    return moved;
  };
  return { points: carry(shapes.points), paths: shapes.paths.map(carry).filter((path) => path.length >= 4) };
}

/** A layer ready to draw: one path for its lines and one for its points, in numbers that count from a corner of its own. */
export interface Drawing {
  /** The corner that the numbers of the paths count from. Large coordinates lose their last digits in a drawing otherwise. */
  origin: Point;
  lines: string;
  dots: string;
  box: Box;
}

export function drawingOf({ points, paths }: Pick<Shapes, 'points' | 'paths'>): Drawing | null {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const list of [points, ...paths]) {
    for (let i = 0; i < list.length; i += 2) {
      const [x, y] = [list[i] as number, list[i + 1] as number];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (minX > maxX) return null;
  // A hundred-thousandth of the size is finer than any screen: two decimals for a town in metres, seven for one in degrees.
  const size = Math.max(maxX - minX, maxY - minY) || Math.max(Math.abs(maxX), Math.abs(maxY), 1);
  const places = Math.min(Math.max(Math.ceil(5 - Math.log10(size)), 0), 9);
  // North is up on a map and down on a screen.
  const write = (x: number, y: number): string => `${Number((x - minX).toFixed(places))} ${Number((maxY - y).toFixed(places))}`;
  const parts: string[] = [];
  for (const path of paths) {
    const closed = path.length >= 8 && path[0] === path.at(-2) && path[1] === path.at(-1);
    const end = closed ? path.length - 2 : path.length;
    let text = '';
    for (let i = 0; i < end; i += 2) text += `${i ? 'L' : 'M'}${write(path[i] as number, path[i + 1] as number)}`;
    parts.push(closed ? `${text}z` : text);
  }
  let dots = '';
  // A path that goes nowhere, with round ends, is a dot of the width of the line at any zoom.
  for (let i = 0; i < points.length; i += 2) dots += `M${write(points[i] as number, points[i + 1] as number)}z`;
  return { origin: { x: minX, y: maxY }, lines: parts.join(''), dots, box: { minX, minY, maxX, maxY } };
}

/** The view of the map, as map.ts has it. */
interface View { x: number; y: number; scale: number }

/** Where a drawing goes on the screen: its own numbers times the scale, from where its corner is. */
export const drawingMatrix = ({ origin }: Pick<Drawing, 'origin'>, view: View, width: number, height: number): string => {
  const numbers = [view.scale, 0, 0, view.scale, width / 2 + (origin.x - view.x) * view.scale, height / 2 - (origin.y - view.y) * view.scale];
  return `matrix(${numbers.map((number) => Number(number.toPrecision(12))).join(' ')})`;
};

/** Where a picture goes on the screen, for a picture drawn at its own size from the top left. */
export const pictureMatrix = (world: World, view: View, width: number, height: number): string => {
  const { scale } = view;
  const [x, y] = [world.c - world.a / 2 - world.b / 2, world.f - world.d / 2 - world.e / 2];
  const numbers = [world.a * scale, -world.d * scale, world.b * scale, -world.e * scale, width / 2 + (x - view.x) * scale, height / 2 - (y - view.y) * scale];
  return `matrix(${numbers.map((number) => Number(number.toPrecision(12))).join(' ')})`;
};

/** Around several boxes, or null for none. */
export function around(boxes: readonly (Box | null)[]): Box | null {
  const real = boxes.filter((box): box is Box => box !== null);
  if (real.length === 0) return null;
  return { minX: Math.min(...real.map((box) => box.minX)), minY: Math.min(...real.map((box) => box.minY)), maxX: Math.max(...real.map((box) => box.maxX)), maxY: Math.max(...real.map((box) => box.maxY)) };
}
