// SWMM's flow units, and what one of each is in SI.

export const FLOW_UNITS = ['CFS', 'GPM', 'MGD', 'CMS', 'LPS', 'MLD'] as const;
export type FlowUnit = (typeof FLOW_UNITS)[number];

export const isMetricFlow = (unit: FlowUnit): boolean => unit === 'CMS' || unit === 'LPS' || unit === 'MLD';

const FOOT = 0.3048;
const CUBIC_FOOT = FOOT ** 3;
const GALLON = 0.003785411784;

const CUBIC_METRES_A_SECOND: Readonly<Record<FlowUnit, number>> = {
  CFS: CUBIC_FOOT, GPM: GALLON / 60, MGD: (GALLON * 1e6) / 86400, CMS: 1, LPS: 0.001, MLD: 1000 / 86400,
};

/** What a number can measure. Volumes are in ft³ or m³, depths and velocities in ft or m, rain in inches or mm. */
export type Measure = 'flow' | 'volume' | 'length' | 'velocity' | 'rain' | 'area' | 'hours' | 'ratio';

/** The number that turns a value with these flow units into SI (m³/s, m³, m, m/s, mm, ha). */
export function toSI(measure: Measure, unit: FlowUnit): number {
  const metric = isMetricFlow(unit);
  switch (measure) {
    case 'flow': return CUBIC_METRES_A_SECOND[unit];
    case 'volume': return metric ? 1 : CUBIC_FOOT;
    case 'length':
    case 'velocity': return metric ? 1 : FOOT;
    case 'rain': return metric ? 1 : 25.4;
    case 'area': return metric ? 1 : 0.40468564224;
    default: return 1;
  }
}

/** Turns a flow into ft³ or m³ a second, the volume units of the same system. */
export const volumePerSecond = (unit: FlowUnit): number => toSI('flow', unit) / toSI('volume', unit);
