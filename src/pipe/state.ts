// The pipe on the page, kept in the address so a link opens the same one.
import { MATERIALS } from '../shared/manning';
import type { Material } from '../shared/manning';
import { readFlow, readRoughness, readSlope } from './words';

/** Litres a second in one of each unit. */
export const UNITS = { ls: { litres: 1, label: 'L/s' }, m3: { litres: 1000, label: 'm³/s' } } as const;
export type Unit = keyof typeof UNITS;

export interface Question {
  /** Flow, roughness and slope as typed, so that editing is never interrupted by reformatting. */
  flow: string;
  unit: Unit;
  /** Which material, by its id in MATERIALS. */
  material: string;
  roughness: string;
  /** In %. */
  slope: string;
  /** A size in mm to try, or null for the smallest that fits. */
  size: number | null;
}

/** The flow is what "How much water runs off?" answers when it opens. */
export const EXAMPLE: Readonly<Question> = {
  flow: '254', unit: 'ls', material: 'smooth', roughness: '0.013', slope: '1', size: null,
};

export const materialOf = (id: string): Material => (MATERIALS.find((material) => material.id === id) ?? MATERIALS[0]) as Material;

/** Reads the address. Anything missing or not understood falls back to the example. */
export function readQuestion(search: string): Question {
  const params = new URLSearchParams(search);
  const flow = readFlow(params.get('flow') ?? '');
  const material = materialOf(params.get('pipe') ?? '');
  const roughness = readRoughness(params.get('n') ?? '');
  const slope = readSlope(params.get('slope') ?? '');
  const size = Number(params.get('mm'));
  return {
    flow: flow.ok ? String(flow.value) : EXAMPLE.flow,
    unit: flow.ok && params.get('unit') === 'm3' ? 'm3' : EXAMPLE.unit,
    material: material.id,
    roughness: String(roughness.ok ? roughness.value : material.roughness),
    slope: slope.ok ? String(slope.value) : EXAMPLE.slope,
    size: material.sizes.includes(size) ? size : null,
  };
}

/** The address for a pipe, or null while a part of it is not a number. */
export function writeQuestion(question: Question): string | null {
  const [flow, roughness, slope] = [readFlow(question.flow), readRoughness(question.roughness), readSlope(question.slope)];
  if (!flow.ok || !roughness.ok || !slope.ok) return null;
  const params = new URLSearchParams({ flow: String(flow.value) });
  if (question.unit !== EXAMPLE.unit) params.set('unit', question.unit);
  params.set('pipe', question.material);
  params.set('n', String(roughness.value));
  params.set('slope', String(slope.value));
  if (question.size !== null) params.set('mm', String(question.size));
  return `?${params}`;
}
