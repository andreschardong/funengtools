// The site on the page, kept in the address so a link opens the same one.
import { PERIODS } from '../shared/idf';
import { readCoefficient } from '../shared/runoff-words';
import { SURFACES, UNITS } from '../shared/surfaces';
import type { Unit } from '../shared/surfaces';
import { readArea, readMinutes } from './words';

export interface Patch {
  /** Which surface, by its id in SURFACES. */
  surface: string;
  /** Area and runoff coefficient as typed, so that editing is never interrupted by reformatting. */
  area: string;
  coefficient: string;
}

export interface Site {
  patches: Patch[];
  unit: Unit;
  /** ECCC climate ID. */
  station: string;
  years: number;
  minutes: string;
  /** Whether rare storms get a higher coefficient. */
  raise: boolean;
}

export const EXAMPLE: Readonly<Site> = {
  patches: [{ surface: 'homes', area: '2', coefficient: '0.4' }],
  unit: 'ha',
  // Toronto City has one of the longest records in Canada.
  station: '6158355',
  years: 10,
  minutes: '10',
  raise: true,
};

/** More surfaces than this would make a page of their own. */
export const MOST_PATCHES = 6;

/** The page stops at 10,000 ha, a hundred times what the method is for. */
export const largestArea = (unit: Unit): number => Math.round(10_000 / UNITS[unit].hectares);

const isUnit = (unit: string): unit is Unit => Object.hasOwn(UNITS, unit);

/** "2_homes_0.4" to a patch, or null when a part of it is not understood. */
function readPatch(text: string, unit: Unit): Patch | null {
  const [area = '', surface = '', coefficient = ''] = text.split('_');
  const typical = SURFACES.get(surface)?.typical;
  const hectares = readArea(area, largestArea(unit), '');
  if (typical === undefined || !hectares.ok) return null;
  const share = readCoefficient(coefficient);
  return { surface, area: String(hectares.value), coefficient: String(share.ok ? share.value : typical) };
}

/** Reads the address. Anything missing or not understood falls back to the example. */
export function readSite(search: string, isStation: (id: string) => boolean): Site {
  const params = new URLSearchParams(search);
  const typedUnit = params.get('unit') ?? '';
  const unit = isUnit(typedUnit) ? typedUnit : EXAMPLE.unit;
  const patches = params.getAll('s').slice(0, MOST_PATCHES).map((text) => readPatch(text, unit)).filter((patch) => patch !== null);
  const minutes = readMinutes(params.get('min') ?? '');
  const years = Number(params.get('years'));
  const station = params.get('station') ?? '';
  return {
    patches: patches.length ? patches : EXAMPLE.patches.map((patch) => ({ ...patch })),
    unit: patches.length ? unit : EXAMPLE.unit,
    station: isStation(station) ? station : EXAMPLE.station,
    years: (PERIODS as readonly number[]).includes(years) ? years : EXAMPLE.years,
    minutes: minutes.ok ? String(minutes.value) : EXAMPLE.minutes,
    raise: params.get('raise') !== '0',
  };
}

/** The address for a site, or null while a part of it is not a number. */
export function writeSite({
  patches, unit, station, years, minutes, raise,
}: Site): string | null {
  const params = new URLSearchParams();
  for (const { surface, area, coefficient } of patches) {
    const [size, share] = [readArea(area, largestArea(unit), ''), readCoefficient(coefficient)];
    if (!size.ok || !share.ok) return null;
    params.append('s', `${size.value}_${surface}_${share.value}`);
  }
  const read = readMinutes(minutes);
  if (!read.ok) return null;
  if (unit !== EXAMPLE.unit) params.set('unit', unit);
  params.set('years', String(years));
  params.set('min', String(read.value));
  params.set('station', station);
  if (!raise) params.set('raise', '0');
  return `?${params}`;
}
