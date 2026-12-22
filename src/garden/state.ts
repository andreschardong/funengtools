// The roof and the garden on the page, kept in the address so a link opens the same ones.
import { PERIODS } from '../shared/idf';
import { SOILS, TESTED, soakOf } from './soils';
import {
  UNITS, readDeep, readRoof, readSoak,
} from './words';
import type { Unit } from './words';

export interface Question {
  years: number;
  /** ECCC climate ID. */
  station: string;
  /** What is typed stays text, so that editing is never interrupted by reformatting. */
  roof: string;
  unit: Unit;
  /** How many rain barrels the roof fills first. */
  barrels: number;
  /** cm */
  deep: string;
  /** By its id in SOILS, or TESTED. */
  soil: string;
  /** mm/h */
  soak: string;
}

export const EXAMPLE: Readonly<Question> = {
  years: 2,
  // Toronto City has one of the longest records in Canada.
  station: '6158355',
  roof: '120',
  unit: 'm2',
  barrels: 1,
  deep: '15',
  soil: 'loam',
  soak: '15',
};

export const MOST_BARRELS = 10;

/** Reads the address. Anything missing or not understood falls back to the example. */
export function readQuestion(search: string, isStation: (id: string) => boolean): Question {
  const params = new URLSearchParams(search);
  const text = (name: string): string => params.get(name) ?? '';
  const years = Number(text('years'));
  const barrels = Number(text('barrels') || NaN);
  const unit = Object.hasOwn(UNITS, text('unit')) ? text('unit') as Unit : EXAMPLE.unit;
  const roof = readRoof(text('roof'), unit);
  const deep = readDeep(text('deep'));
  const soak = readSoak(text('soak'));
  const isSoil = soakOf(text('soil')) !== null || (text('soil') === TESTED.id && soak.ok);
  const soil = isSoil ? text('soil') : EXAMPLE.soil;
  return {
    years: (PERIODS as readonly number[]).includes(years) ? years : EXAMPLE.years,
    station: isStation(text('station')) ? text('station') : EXAMPLE.station,
    // An area in another unit than the example's cannot fall back to the example's number.
    ...(roof.ok ? { roof: String(roof.value), unit } : { roof: EXAMPLE.roof, unit: EXAMPLE.unit }),
    barrels: Number.isInteger(barrels) && barrels >= 0 && barrels <= MOST_BARRELS ? barrels : EXAMPLE.barrels,
    deep: deep.ok ? String(deep.value) : EXAMPLE.deep,
    soil,
    soak: String(soak.ok ? soak.value : soakOf(soil)),
  };
}

/** The address for a question, or null while a part of it is not a number. */
export function writeQuestion(question: Question): string | null {
  const [roof, deep, soak] = [readRoof(question.roof, question.unit), readDeep(question.deep), readSoak(question.soak)];
  if (!roof.ok || !deep.ok || !soak.ok) return null;
  const params = new URLSearchParams({ years: String(question.years), station: question.station, roof: String(roof.value) });
  if (question.unit !== EXAMPLE.unit) params.set('unit', question.unit);
  params.set('barrels', String(question.barrels));
  params.set('deep', String(deep.value));
  params.set('soil', question.soil);
  params.set('soak', String(soak.value));
  return `?${params}`;
}

/** Soils to choose from. */
export const SOIL_NAMES: readonly { id: string; name: string }[] = [...SOILS, TESTED];
