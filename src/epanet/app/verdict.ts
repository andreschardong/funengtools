// What the page says about a run in plain words: where the pressure is lowest, who gets too little of it and where the
// water is fastest.
import type { Message } from '../results/report';
import type { Output } from '../results/read';
import type { Summary } from '../results/summary';
import type { PressureUnit } from '../results/units';
import { count } from './words';

/** What is enough pressure for an ordinary day, until the visitor says otherwise. */
export const ENOUGH: Readonly<Record<PressureUnit, number>> = { PSI: 40, KPA: 275, METERS: 28 };
/** Of one metre of water, with the factors that EPANET converts with. */
const PER_METRE: Readonly<Record<PressureUnit, number>> = { METERS: 1, PSI: 0.4333 / 0.3048, KPA: (0.4333 / 0.3048) * 6.895 };

export interface Limit { value: number; unit: PressureUnit }
/** The limit in the units of a model. One that was typed for a model in other units is converted to three digits. */
export function limitIn(kept: Limit | null, unit: PressureUnit): number {
  if (!kept || kept.value === ENOUGH[kept.unit]) return ENOUGH[unit];
  if (kept.unit === unit) return kept.value;
  return Number(((kept.value / PER_METRE[kept.unit]) * PER_METRE[unit]).toPrecision(3));
}

export interface Spot { id: string; value: number; time: number }
export interface Findings {
  junctions: number;
  /** Every junction with its lowest pressure, the lowest first. A tank or a reservoir has a depth and not a pressure. */
  lows: Spot[];
  /** How many of them go below the limit, and below zero. */
  below: number;
  negative: number;
  /** Those below the limit that use no water at any report time: nobody is there to complain. */
  idle: number;
  /** Pipes and valves by their highest velocity, the fastest first. EPANET gives a pump none. */
  fasts: Spot[];
}

export function findingsOf(output: Output, summary: Summary, limit: number, uses: (index: number) => boolean): Findings {
  const junctions = summary.nodes.flatMap(({ id, type, minPressure }, index) => (type === 'junction' ? [{ id, index, value: minPressure.value, time: minPressure.time }] : []));
  const lows = junctions.toSorted((a, b) => a.value - b.value);
  const under = lows.filter(({ value }) => value < limit);
  const fasts = summary.links.flatMap(({ id, velocity }, i) => (output.links[i]?.type === 'pump' ? [] : [{ id, value: velocity.value, time: velocity.time }])).sort((a, b) => b.value - a.value);
  return {
    junctions: junctions.length,
    lows: lows.map(({ id, value, time }) => ({ id, value, time })),
    below: under.length,
    negative: lows.filter(({ value }) => value < 0).length,
    idle: under.filter(({ index }) => !uses(index)).length,
    fasts,
  };
}

/** The answer over everything. `limit` has its unit: "28 m". */
export function headline({ junctions, below, negative }: Findings, limit: string): string {
  if (negative) return `Pressure goes negative at ${count(negative, 'junction')}`;
  if (below === 0) return `No junction drops below ${limit}`;
  if (below === junctions) return junctions === 1 ? `The only junction drops below ${limit}` : `All ${count(junctions, 'junction')} drop below ${limit}`;
  return `${below} of ${count(junctions, 'junction')} ${below === 1 ? 'drops' : 'drop'} below ${limit}`;
}

/** The same message at many times of a run is one line and a number: EPANET repeats itself at every time step. */
export function grouped(messages: readonly Message[]): { text: string; more: number }[] {
  const groups = new Map<string, { text: string; more: number }>();
  for (const { text } of messages) {
    const same = text.replace(/ at \d+:\d\d(:\d\d)?( hrs)?\.?/, '');
    const group = groups.get(same);
    if (group) group.more += 1;
    else groups.set(same, { text, more: 0 });
  }
  return [...groups.values()];
}
