// The extremes of a run, from the values at the report times. EPANET solves at more times than it reports (when a
// control switches a pump, or a tank fills), so a true extreme can fall between two report times and not show here.
import type { Kind, Link, Node, Output, VariableOf } from './read';

export interface Peak {
  value: number;
  /** As Output.time(), of the first time the value is reached. */
  time: number;
}

export interface NodeSummary { id: string; type: Node['type']; minPressure: Peak; maxPressure: Peak; minHead: Peak; maxHead: Peak }
/** All three are without their sign, which only says the direction; a pump's head loss is the head it adds. */
export interface LinkSummary { id: string; type: Link['type']; flow: Peak; velocity: Peak; headloss: Peak }
/** Levels are above the bottom of the tank, in ft or m. */
export interface TankSummary { id: string; minLevel: Peak; maxLevel: Peak }
export interface Summary {
  nodes: NodeSummary[];
  links: LinkSummary[];
  /** Reservoirs are not among them. */
  tanks: TankSummary[];
  /** The demands of all junctions together at each report time, emitters and inflows (negative) included. */
  totalDemand: Float64Array;
}

// One pass through the file in its own order, which is many times faster on a large one than a series at a time.
function scan(out: Output) {
  const length = out.recordLength;
  const unsigned = new Uint8Array(length);
  out.links.forEach((_, i) => {
    for (const variable of ['flow', 'velocity', 'headloss'] as const) unsigned[out.column('link', i, variable)] = 1;
  });
  const junctions = out.nodes.flatMap(({ type }, i) => (type === 'junction' ? [out.column('node', i, 'demand')] : []));
  const low = new Float64Array(length).fill(Infinity);
  const high = new Float64Array(length).fill(-Infinity);
  const lowAt = new Int32Array(length);
  const highAt = new Int32Array(length);
  const totalDemand = new Float64Array(out.periods);
  const record = new Float32Array(length);
  for (let period = 0; period < out.periods; period++) {
    out.record(period, record);
    for (let i = 0; i < length; i++) {
      const value = unsigned[i] ? Math.abs(record[i] as number) : (record[i] as number);
      if (value < (low[i] as number)) {
        low[i] = value;
        lowAt[i] = period;
      }
      if (value > (high[i] as number)) {
        high[i] = value;
        highAt[i] = period;
      }
    }
    for (const i of junctions) totalDemand[period] = (totalDemand[period] as number) + (record[i] as number);
  }
  const extreme = (values: Float64Array, periods: Int32Array) => <K extends Kind>(kind: K, index: number, variable: VariableOf[K]): Peak => {
    const i = out.column(kind, index, variable);
    return { value: values[i] as number, time: out.time(periods[i] as number) };
  };
  return { min: extreme(low, lowAt), max: extreme(high, highAt), totalDemand };
}

export function summarize(out: Output): Summary {
  const { min, max, totalDemand } = scan(out);
  return {
    nodes: out.nodes.map(({ id, type }, i) => ({
      id,
      type,
      minPressure: min('node', i, 'pressure'),
      maxPressure: max('node', i, 'pressure'),
      minHead: min('node', i, 'head'),
      maxHead: max('node', i, 'head'),
    })),
    links: out.links.map(({ id, type }, i) => ({
      id,
      type,
      flow: max('link', i, 'flow'),
      velocity: max('link', i, 'velocity'),
      headloss: max('link', i, 'headloss'),
    })),
    tanks: out.nodes.flatMap(({ id, type, elevation }, i) => {
      if (type !== 'tank') return [];
      const level = ({ value, time }: Peak): Peak => ({ value: value - elevation, time });
      return [{ id, minLevel: level(min('node', i, 'head')), maxLevel: level(max('node', i, 'head')) }];
    }),
    totalDemand,
  };
}
