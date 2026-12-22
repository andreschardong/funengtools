// The street on the page, kept in the address so a link opens the same one.
import { PERIODS } from '../shared/idf';
import { SURFACES } from '../shared/surfaces';
import type { Surface } from '../shared/surfaces';
import { readArea, readSlope } from './words';

/** What can line a street, by its id in SURFACES. */
export const NEIGHBOURS: readonly Surface[] = ['homes', 'suburb', 'duplexes', 'townhouses', 'apartments', 'shops', 'downtown', 'industry']
  .map((id) => SURFACES.get(id) as Surface);

/** Pipes in mm. Ontario asks for at least 250 mm under a street. */
export const SIZES = [250, 300, 375, 450, 525, 600, 675, 750, 825, 900] as const;

export interface Question {
  years: number;
  /** ECCC climate ID. */
  station: string;
  /** Hectares and slope in %, as typed, so that editing is never interrupted by reformatting. */
  area: string;
  slope: string;
  /** What drains to the street, by its id in SURFACES. */
  surface: string;
  /** The pipe, in mm. */
  size: number;
}

export const EXAMPLE: Readonly<Question> = {
  years: 100,
  // Toronto City has one of the longest records in Canada.
  station: '6158355',
  area: '3',
  slope: '1',
  surface: 'homes',
  size: 450,
};

/** Reads the address. Anything missing or not understood falls back to the example. */
export function readQuestion(search: string, isStation: (id: string) => boolean): Question {
  const params = new URLSearchParams(search);
  const [years, size] = [Number(params.get('years')), Number(params.get('mm'))];
  const [station, surface] = [params.get('station') ?? '', params.get('of') ?? ''];
  const [area, slope] = [readArea(params.get('ha') ?? ''), readSlope(params.get('slope') ?? '')];
  return {
    years: (PERIODS as readonly number[]).includes(years) ? years : EXAMPLE.years,
    station: isStation(station) ? station : EXAMPLE.station,
    area: area.ok ? String(area.value) : EXAMPLE.area,
    slope: slope.ok ? String(slope.value) : EXAMPLE.slope,
    surface: NEIGHBOURS.some(({ id }) => id === surface) ? surface : EXAMPLE.surface,
    size: (SIZES as readonly number[]).includes(size) ? size : EXAMPLE.size,
  };
}

/** The address for a street, or null while a part of it is not a number. */
export function writeQuestion(question: Question): string | null {
  const [area, slope] = [readArea(question.area), readSlope(question.slope)];
  if (!area.ok || !slope.ok) return null;
  const params = new URLSearchParams({
    years: String(question.years),
    station: question.station,
    ha: String(area.value),
    of: question.surface,
    mm: String(question.size),
    slope: String(slope.value),
  });
  return `?${params}`;
}
