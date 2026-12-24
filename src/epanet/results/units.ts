// EPANET's flow and pressure units, and the unit of each result for them. The flow unit decides whether a model is in
// US or SI units, as in adjustdata() and initunits() of EPANET 2.2 (src/input1.c).

// Both lists are in the order of the numbers that the results file holds.
export const FLOW_UNITS = ['CFS', 'GPM', 'MGD', 'IMGD', 'AFD', 'LPS', 'LPM', 'MLD', 'CMH', 'CMD'] as const;
export type FlowUnit = (typeof FLOW_UNITS)[number];
export const PRESSURE_UNITS = ['PSI', 'KPA', 'METERS'] as const;
export type PressureUnit = (typeof PRESSURE_UNITS)[number];

export const isMetricFlow = (unit: FlowUnit): boolean => FLOW_UNITS.indexOf(unit) >= FLOW_UNITS.indexOf('LPS');

const FLOW_LABELS: Readonly<Record<FlowUnit, string>> = {
  CFS: 'cfs', GPM: 'gpm', MGD: 'mgd', IMGD: 'Imgd', AFD: 'a-f/d', LPS: 'L/s', LPM: 'L/min', MLD: 'ML/d', CMH: 'm³/h', CMD: 'm³/d',
};
const PRESSURE_LABELS: Readonly<Record<PressureUnit, string>> = { PSI: 'psi', KPA: 'kPa', METERS: 'm' };

export type LinkType = 'cvpipe' | 'pipe' | 'pump' | 'prv' | 'psv' | 'pbv' | 'fcv' | 'tcv' | 'gpv';
export const isPipe = (type: LinkType): boolean => type === 'pipe' || type === 'cvpipe';

export type Variable =
  | 'demand' | 'head' | 'pressure' | 'quality'
  | 'flow' | 'velocity' | 'headloss' | 'status' | 'setting' | 'reactionRate' | 'friction'
  | 'elevation' | 'level' | 'length' | 'diameter' | 'volume' | 'power';

export interface UnitContext {
  flowUnits: FlowUnit;
  /** Only SI models have a choice: US models are always in psi. */
  pressureUnits?: PressureUnit;
  /** What the results file calls it, such as "mg/L", "hrs" or "% from". */
  qualityUnits?: string;
  /** Head loss and setting mean other things for each type of link. */
  linkType?: LinkType;
}

/** The unit as text, or '' for a number that has none. */
export function unitOf(variable: Variable, { flowUnits, pressureUnits, qualityUnits = '', linkType = 'pipe' }: UnitContext): string {
  const metric = isMetricFlow(flowUnits);
  const length = metric ? 'm' : 'ft';
  const pressure = !metric ? 'psi' : PRESSURE_LABELS[pressureUnits === 'KPA' ? 'KPA' : 'METERS'];
  switch (variable) {
    case 'demand':
    case 'flow': return FLOW_LABELS[flowUnits];
    case 'head':
    case 'elevation':
    case 'level':
    case 'length': return length;
    case 'pressure': return pressure;
    case 'quality': return qualityUnits;
    case 'velocity': return metric ? 'm/s' : 'ft/s';
    // A pipe's loss is for each 1000 of its length. A pump's or valve's is the whole change of head.
    case 'headloss': return isPipe(linkType) ? `${length}/1000 ${length}` : length;
    case 'setting':
      if (linkType === 'prv' || linkType === 'psv' || linkType === 'pbv') return pressure;
      // The roughness of a pipe, a pump's speed and a loss coefficient are shown as bare numbers. See read.ts for D-W.
      return linkType === 'fcv' ? FLOW_LABELS[flowUnits] : '';
    case 'reactionRate': return qualityUnits ? `${qualityUnits}/d` : '';
    case 'diameter': return metric ? 'mm' : 'in';
    case 'volume': return metric ? 'm³' : 'ft³';
    case 'power': return metric ? 'kW' : 'hp';
    default: return '';
  }
}

const FOOT = 0.3048;
const CUBIC_FOOT = FOOT ** 3;
const US_GALLON = 0.003785411784;
const IMPERIAL_GALLON = 0.00454609;
const ACRE_FOOT = 43560 * CUBIC_FOOT;
const DAY = 86400;

const CUBIC_METRES_A_SECOND: Readonly<Record<FlowUnit, number>> = {
  CFS: CUBIC_FOOT, GPM: US_GALLON / 60, MGD: (US_GALLON * 1e6) / DAY, IMGD: (IMPERIAL_GALLON * 1e6) / DAY, AFD: ACRE_FOOT / DAY,
  LPS: 0.001, LPM: 0.001 / 60, MLD: 1000 / DAY, CMH: 1 / 3600, CMD: 1 / DAY,
};

export type Measure = 'flow' | 'length' | 'velocity' | 'diameter' | 'volume' | 'power';

/** The number that turns a value with these flow units into SI (m³/s, m, m/s, mm, m³, kW). */
export function toSI(measure: Measure, unit: FlowUnit): number {
  const metric = isMetricFlow(unit);
  switch (measure) {
    case 'flow': return CUBIC_METRES_A_SECOND[unit];
    case 'length':
    case 'velocity': return metric ? 1 : FOOT;
    case 'diameter': return metric ? 1 : 25.4;
    case 'volume': return metric ? 1 : CUBIC_FOOT;
    case 'power': return metric ? 1 : 0.7457;
  }
}
