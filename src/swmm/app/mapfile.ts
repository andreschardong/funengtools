// The map as a GeoJSON file, for a GIS: every node a point, every link a line, every subcatchment an outline, each with the
// numbers that the page can colour it by.
import { key } from '../../compare/model';
import type { Network, Point } from './network';
import { spotOf } from './place';
import type { Place } from './place';

/** One number of every part of a kind, under the name that it gets in the file: "Peak flow (L/s)". */
export interface Column {
  of: 'link' | 'node' | 'area';
  name: string;
  /** By the name of the part, in capitals. */
  values: ReadonlyMap<string, number>;
}

export interface MapFile {
  text: string;
  /** Whether the file is in longitude and latitude, as the standard of GeoJSON wants it. */
  degrees: boolean;
  /** Parts that have a place on the map, and none on Earth in the system that the page was told. */
  left: number;
  parts: number;
}

type Position = [number, number];

/**
 * With a place, the file is in longitude and latitude and opens where it belongs in any GIS. Without one, it has the
 * coordinates of the model as they are, which a GIS reads once it is told what they are.
 */
export function mapFile(network: Network, place: Place | null, columns: readonly Column[], title: string): MapFile {
  let left = 0;
  const at = (point: Point): Position | null => {
    if (!place) return [point.x, point.y];
    const spot = spotOf(place, point);
    // Seven decimals of a degree are a centimetre.
    return spot ? [Number(spot.lon.toFixed(7)), Number(spot.lat.toFixed(7))] : null;
  };
  const all = (points: readonly Point[]): Position[] | null => {
    const found = points.map(at);
    return found.every((position): position is Position => position !== null) ? found : null;
  };
  const numbers = (of: Column['of'], id: string): Record<string, number> => {
    const found: Record<string, number> = {};
    for (const column of columns) {
      const value = column.of === of ? column.values.get(key(id)) : undefined;
      // Six digits: what a result is good for, and no tail of a binary fraction.
      if (value !== undefined && Number.isFinite(value)) found[column.name] = Number(value.toPrecision(6));
    }
    return found;
  };
  const features: object[] = [];
  const put = (geometry: object | null, properties: Record<string, string | number>): void => {
    if (geometry) features.push({ type: 'Feature', properties, geometry });
    else left += 1;
  };
  for (const node of network.nodes) {
    const where = at(node.at);
    put(where && { type: 'Point', coordinates: where }, { kind: node.kind, name: node.id, ...numbers('node', node.id) });
  }
  for (const link of network.links) {
    const line = link.path.length >= 2 ? all(link.path) : null;
    put(line && { type: 'LineString', coordinates: line }, { kind: link.kind, name: link.id, from: link.from, to: link.to, ...numbers('link', link.id) });
  }
  for (const area of network.areas) {
    if (area.outline.length === 0) continue;
    // An outline of GeoJSON ends where it began, and has three corners at least. With fewer it is a line or a point.
    const corners = all(area.outline.length >= 3 ? [...area.outline, area.outline[0] as Point] : area.outline);
    const shape = corners && (corners.length >= 4 ? { type: 'Polygon', coordinates: [corners] } : corners.length === 2 ? { type: 'LineString', coordinates: corners } : { type: 'Point', coordinates: corners[0] });
    put(shape, { kind: 'subcatchment', name: area.id, outlet: area.outlet, ...numbers('area', area.id) });
  }
  for (const gauge of network.gauges) {
    const where = at(gauge.at);
    put(where && { type: 'Point', coordinates: where }, { kind: 'rain gauge', name: gauge.id });
  }
  return { text: `${JSON.stringify({ type: 'FeatureCollection', name: title, features })}\n`, degrees: place !== null, left, parts: features.length };
}
