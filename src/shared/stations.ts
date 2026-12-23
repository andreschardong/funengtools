// The stations and towns that ship with the tool, and the distances between them.
import type { Fit } from './gumbel';
import { DURATIONS } from './idf';

export interface Place {
  name: string;
  /** Two-letter province or territory code. */
  province: string;
  lat: number;
  lon: number;
}

export interface Station extends Place {
  /** ECCC climate ID. */
  id: string;
  firstYear: number;
  lastYear: number;
  /** Position on the map of Canada, in the units of canada.json. */
  x: number;
  y: number;
  /** One fit for each of DURATIONS; null where ECCC publishes no analysis. */
  fits: readonly (Fit | null)[];
}

type FitRow = readonly [location: number, scale: number, years: number] | 0;
type StationRow = readonly [
  id: string, name: string, province: string, lat: number, lon: number,
  firstYear: number, lastYear: number, x: number, y: number, fits: readonly FitRow[],
];
type TownRow = readonly [name: string, province: string, lat: number, lon: number];

/** Turns the rows that scripts/build-data.mjs writes into stations. */
export function parseStations(file: { durations: readonly number[]; stations: readonly unknown[] }): Station[] {
  if (file.durations.join() !== DURATIONS.join()) throw new Error('stations.json was built for other durations.');
  return (file.stations as readonly StationRow[]).map(([id, name, province, lat, lon, firstYear, lastYear, x, y, fits]) => ({
    id,
    name,
    province,
    lat,
    lon,
    firstYear,
    lastYear,
    x,
    y,
    fits: fits.map((fit) => (fit === 0 ? null : { location: fit[0], scale: fit[1], years: fit[2] })),
  }));
}

/** Towns come sorted from the most populous to the least. */
export const parseTowns = (rows: readonly unknown[]): Place[] => (rows as readonly TownRow[])
  .map(([name, province, lat, lon]) => ({ name, province, lat, lon }));

/** "Toronto City, ON" */
export const labelOf = (place: Place): string => `${place.name}, ${place.province}`;

/** The longest record at the station, in years, over all durations. */
export const recordLength = (station: Station): number => Math.max(...station.fits.map((fit) => fit?.years ?? 0));

const EARTH_RADIUS_KM = 6371;
const radians = (degrees: number): number => (degrees * Math.PI) / 180;

type Position = Pick<Place, 'lat' | 'lon'>;

/** Great-circle distance. */
export function distanceKm(a: Position, b: Position): number {
  const dLat = radians(b.lat - a.lat) / 2;
  const dLon = radians(b.lon - a.lon) / 2;
  const h = Math.sin(dLat) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLon) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface Nearest<S extends Place = Station> {
  station: S;
  km: number;
}

/** The closest station that `accept` allows, or null when it allows none. */
export function nearestStation<S extends Place>(
  stations: readonly S[], to: Position, accept: (station: S) => boolean = () => true,
): Nearest<S> | null {
  let best: Nearest<S> | null = null;
  for (const station of stations) {
    if (!accept(station)) continue;
    const km = distanceKm(station, to);
    if (!best || km < best.km) best = { station, km };
  }
  return best;
}
