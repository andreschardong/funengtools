// The site on the page and what holds its water back, kept in the address so a link opens the same ones.
import { PERIODS } from '../shared/idf';
import { readCoefficient } from '../shared/runoff-words';
import { SURFACES, UNITS } from '../shared/surfaces';
import type { Unit } from '../shared/surfaces';
import { HOLDINGS, isKind } from './kinds';
import type { Kind } from './kinds';
import type { Release } from './need';
import { readArea, readDepth, readFlow } from './words';

/** A site with several kinds of ground, which has one coefficient but no surface of its own. */
export const MIX = { id: 'mix', name: 'mixed ground', typical: 0.5 } as const;

export interface Question {
  years: number;
  /** ECCC climate ID. */
  station: string;
  /** What is typed stays text, so that editing is never interrupted by reformatting. */
  area: string;
  unit: Unit;
  /** What the rain falls on, by its id in SURFACES, or MIX. */
  surface: string;
  coefficient: string;
  kind: Kind;
  /** In metres, or on a parking lot in centimetres. */
  depth: string;
  release: Release['kind'];
  /** Litres a second, or from each hectare. Only asked for when the release is set by hand. */
  flow: string;
}

export const EXAMPLE: Readonly<Question> = {
  years: 100,
  // Toronto City has one of the longest records in Canada.
  station: '6158355',
  area: '5',
  unit: 'ha',
  surface: 'townhouses',
  coefficient: '0.68',
  kind: 'pond',
  depth: '1.5',
  release: 'field2',
  flow: '100',
};

export const RELEASES: readonly { kind: Release['kind']; name: string }[] = [
  { kind: 'field2', name: 'a field in a 2-year storm' },
  { kind: 'field', name: 'a field in this storm' },
  { kind: 'flow', name: 'a flow of' },
  { kind: 'rate', name: 'a flow per hectare of' },
];
const isRelease = (release: string): release is Release['kind'] => RELEASES.some(({ kind }) => kind === release);
/** Whether the visitor types the flow that may leave. */
export const isTyped = (release: Release['kind']): boolean => release === 'flow' || release === 'rate';

/** The runoff coefficient that the page starts from for a surface, or null for one it does not know. */
export const typicalOf = (surface: string): number | null => (surface === MIX.id ? MIX.typical : SURFACES.get(surface)?.typical ?? null);

/** Reads the address. Anything missing or not understood falls back to the example. */
export function readQuestion(search: string, isStation: (id: string) => boolean): Question {
  const params = new URLSearchParams(search);
  const text = (name: string): string => params.get(name) ?? '';
  const years = Number(text('years'));
  const unit = Object.hasOwn(UNITS, text('unit')) ? text('unit') as Unit : EXAMPLE.unit;
  const area = readArea(text('area'), unit);
  // An area in another unit than the example's cannot fall back to the example's number.
  const site = area.ok ? { area: String(area.value), unit } : { area: EXAMPLE.area, unit: EXAMPLE.unit };
  const surface = typicalOf(text('of')) === null ? EXAMPLE.surface : text('of');
  const coefficient = readCoefficient(text('c'));
  const kind = isKind(text('in')) ? text('in') as Kind : EXAMPLE.kind;
  const depth = readDepth(text('deep'), kind);
  const flow = readFlow(text('flow'));
  const release = isRelease(text('out')) ? text('out') as Release['kind'] : EXAMPLE.release;
  return {
    years: (PERIODS as readonly number[]).includes(years) ? years : EXAMPLE.years,
    station: isStation(text('station')) ? text('station') : EXAMPLE.station,
    ...site,
    surface,
    coefficient: String(coefficient.ok ? coefficient.value : typicalOf(surface)),
    kind,
    depth: depth.ok ? String(depth.value) : HOLDINGS[kind].usual,
    release: isTyped(release) && !flow.ok ? EXAMPLE.release : release,
    flow: flow.ok ? String(flow.value) : EXAMPLE.flow,
  };
}

/** The address for a question, or null while a part of it is not a number. */
export function writeQuestion(question: Question): string | null {
  const area = readArea(question.area, question.unit);
  const coefficient = readCoefficient(question.coefficient);
  const depth = readDepth(question.depth, question.kind);
  const flow = readFlow(question.flow);
  if (!area.ok || !coefficient.ok || !depth.ok || (isTyped(question.release) && !flow.ok)) return null;
  const params = new URLSearchParams({ years: String(question.years), station: question.station, area: String(area.value) });
  if (question.unit !== EXAMPLE.unit) params.set('unit', question.unit);
  params.set('of', question.surface);
  params.set('c', String(coefficient.value));
  params.set('in', question.kind);
  params.set('deep', String(depth.value));
  params.set('out', question.release);
  if (isTyped(question.release) && flow.ok) params.set('flow', String(flow.value));
  return `?${params}`;
}
