// The few numbers that tell whether two models are still about the same place.
import { key, numberOf, rowsOf } from './model';
import type { Model } from './model';
import { fallOf, gaugesOf, seriesOf } from './rain';
import type { Unit } from './parts';

export interface Total {
  label: string;
  before: number | null;
  after: number | null;
  unit: Unit;
  decimals: number;
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

interface Sums {
  nodes: number;
  links: number;
  length: number;
  subcatchments: number;
  area: number;
  impervious: number | null;
  rain: Map<string, { name: string; depth: number; peak: number }>;
}

export function sumsOf(model: Model): Sums {
  const areas = rowsOf(model, 'SUBCATCHMENTS').map((row) => [numberOf(row[3]) ?? 0, numberOf(row[4]) ?? 0] as const);
  const area = sum(areas.map(([size]) => size));
  const series = seriesOf(model);
  const used = new Set(rowsOf(model, 'SUBCATCHMENTS').map((row) => key(row[1] ?? '')));
  const rain: Sums['rain'] = new Map();
  for (const gauge of gaugesOf(model)) {
    const fall = used.has(key(gauge.name)) ? fallOf(gauge, series) : null;
    if (fall) rain.set(key(gauge.name), { name: gauge.name, depth: fall.depth, peak: fall.peak });
  }
  const count = (...sections: Parameters<typeof rowsOf>[1][]): number => sum(sections.map((section) => rowsOf(model, section).length));
  return {
    nodes: count('JUNCTIONS', 'OUTFALLS', 'STORAGE', 'DIVIDERS'),
    links: count('CONDUITS', 'PUMPS', 'ORIFICES', 'WEIRS', 'OUTLETS'),
    length: sum(rowsOf(model, 'CONDUITS').map((row) => numberOf(row[3]) ?? 0)),
    subcatchments: areas.length,
    area,
    impervious: area ? sum(areas.map(([size, percent]) => size * percent)) / area : null,
    rain,
  };
}

export function totalsOf(before: Model | null, after: Model): Total[] {
  const [old, now] = [before && sumsOf(before), sumsOf(after)];
  const line = (label: string, pick: (sums: Sums) => number | null, unit: Unit = '', decimals = 0): Total => ({
    label, before: old && pick(old), after: pick(now), unit, decimals,
  });
  const gauges = new Map([...(old?.rain ?? []), ...now.rain]);
  // With dozens of gauges the list would hide the rest.
  const shown = [...gauges].slice(0, 4);
  return [
    line('Subcatchments', ({ subcatchments }) => subcatchments),
    line('Total area', ({ area }) => area, 'area', 2),
    line('Impervious, on average', ({ impervious }) => impervious, 'percent', 1),
    line('Nodes', ({ nodes }) => nodes),
    line('Links', ({ links }) => links),
    line('Length of all conduits', ({ length }) => length, 'length', 0),
    ...shown.flatMap(([id, { name }]) => [
      line(`Rain at ${name}`, ({ rain }) => rain.get(id)?.depth ?? null, 'small', 2),
      line(`Hardest rain at ${name}`, ({ rain }) => rain.get(id)?.peak ?? null, 'rate', 1),
    ]),
  ];
}
