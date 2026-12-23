// Peaks and totals of a run, from the values at the report times.
//
// These are not the numbers of the .rpt file. SWMM builds its summary tables at every routing step, often seconds long.
// The .out file only has the state at each report time, interpolated between two routing steps (or the mean over the
// report step, with "AVERAGES YES" in [REPORT]). So:
// - a peak here is at most the peak of the report, and lower when the true peak falls between two report times;
// - volumes and hours are each value times the report step, which can come out higher or lower;
// - a node that floods only between two report times does not show as flooded here at all.
// "Reported Max Depth" in the Node Depth Summary of the report is the same number as the peak depth here.
// Use readReport() for the peaks an engineer quotes.
import type { Kind, Link, Node, Output, VariableOf } from './read';
import { volumePerSecond } from './units';

export interface Peak {
  value: number;
  /** As Output.time(), of the first time the peak is reached. */
  time: number;
}

export interface SubcatchmentSummary { id: string; runoff: Peak; runoffVolume: number; rainfall: number; infiltration: number }
export interface NodeSummary {
  id: string;
  type: Node['type'];
  depth: Peak;
  head: Peak;
  lateralInflow: Peak;
  inflow: Peak;
  inflowVolume: number;
  flooding: Peak;
  floodVolume: number;
  hoursFlooded: number;
}
export interface LinkSummary {
  id: string;
  type: Link['type'];
  /** Flow and velocity are without their sign, which only says the direction. */
  flow: Peak;
  velocity: Peak;
  depth: Peak;
  /** Share of the full cross-section of a conduit; the setting of a pump or regulator. */
  capacity: Peak;
  hoursFull: number;
}
export interface SystemSummary {
  runoff: Peak;
  inflow: Peak;
  flooding: Peak;
  outfallFlow: Peak;
  runoffVolume: number;
  inflowVolume: number;
  floodVolume: number;
  outfallVolume: number;
  rainfall: number;
}
export interface Summary {
  subcatchments: SubcatchmentSummary[];
  nodes: NodeSummary[];
  links: LinkSummary[];
  system: SystemSummary;
}

const FULL = 0.999;

// One pass through the file in its own order, which is many times faster on a large one than a series at a time.
function scan(out: Output) {
  const length = out.recordLength;
  // Flow and velocity of a link are compared without their sign.
  const unsigned = new Uint8Array(length);
  out.links.forEach((_, i) => {
    unsigned[out.column('link', i, 'flow')] = 1;
    unsigned[out.column('link', i, 'velocity')] = 1;
  });
  const peaks = new Float64Array(length).fill(-Infinity);
  const at = new Int32Array(length);
  const sums = new Float64Array(length);
  const wet = new Uint32Array(length);
  const full = new Uint32Array(length);
  const record = new Float32Array(length);
  for (let period = 0; period < out.periods; period++) {
    out.record(period, record);
    for (let i = 0; i < length; i++) {
      const value = unsigned[i] ? Math.abs(record[i] as number) : (record[i] as number);
      if (value > (peaks[i] as number)) {
        peaks[i] = value;
        at[i] = period;
      }
      sums[i] = (sums[i] as number) + value;
      if (value > 0) wet[i] = (wet[i] as number) + 1;
      if (value >= FULL) full[i] = (full[i] as number) + 1;
    }
  }
  return {
    peak: <K extends Kind>(kind: K, index: number, variable: VariableOf[K]): Peak => {
      const i = out.column(kind, index, variable);
      return { value: peaks[i] as number, time: out.time(at[i] as number) };
    },
    sum: <K extends Kind>(kind: K, index: number, variable: VariableOf[K]): number => sums[out.column(kind, index, variable)] as number,
    wet: <K extends Kind>(kind: K, index: number, variable: VariableOf[K]): number => wet[out.column(kind, index, variable)] as number,
    full: <K extends Kind>(kind: K, index: number, variable: VariableOf[K]): number => full[out.column(kind, index, variable)] as number,
  };
}

export function summarize(out: Output): Summary {
  const toVolume = out.reportStep * volumePerSecond(out.flowUnits);
  const hours = out.reportStep / 3600;
  const { peak, sum, wet, full } = scan(out);
  const system = (variable: VariableOf['system']) => peak('system', 0, variable);
  const total = (variable: VariableOf['system']) => sum('system', 0, variable);

  return {
    subcatchments: out.subcatchments.map(({ id }, i) => ({
      id,
      runoff: peak('subcatchment', i, 'runoff'),
      runoffVolume: sum('subcatchment', i, 'runoff') * toVolume,
      rainfall: sum('subcatchment', i, 'rainfall') * hours,
      infiltration: sum('subcatchment', i, 'infiltration') * hours,
    })),
    nodes: out.nodes.map(({ id, type }, i) => ({
      id,
      type,
      depth: peak('node', i, 'depth'),
      head: peak('node', i, 'head'),
      lateralInflow: peak('node', i, 'lateralInflow'),
      inflow: peak('node', i, 'totalInflow'),
      inflowVolume: sum('node', i, 'totalInflow') * toVolume,
      flooding: peak('node', i, 'flooding'),
      floodVolume: sum('node', i, 'flooding') * toVolume,
      hoursFlooded: wet('node', i, 'flooding') * hours,
    })),
    links: out.links.map(({ id, type }, i) => ({
      id,
      type,
      flow: peak('link', i, 'flow'),
      velocity: peak('link', i, 'velocity'),
      depth: peak('link', i, 'depth'),
      capacity: peak('link', i, 'capacity'),
      hoursFull: type === 'conduit' ? full('link', i, 'capacity') * hours : 0,
    })),
    system: {
      runoff: system('runoff'),
      inflow: system('totalInflow'),
      flooding: system('flooding'),
      outfallFlow: system('outfallFlow'),
      runoffVolume: total('runoff') * toVolume,
      inflowVolume: total('totalInflow') * toVolume,
      floodVolume: total('flooding') * toVolume,
      outfallVolume: total('outfallFlow') * toVolume,
      rainfall: total('rainfall') * hours,
    },
  };
}
