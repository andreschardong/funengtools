// The lowest and the highest that every number of a run gets, with its sign. summary.ts has the peaks without their
// sign; the table of all parts and the arrows on the map need to know when a pipe runs backwards.
import type { Kind, Output, VariableOf } from '../results/read';

export interface Extremes {
  low: Float64Array;
  high: Float64Array;
  /** The first report time of each, for the values of a record in their order. */
  lowAt: Int32Array;
  highAt: Int32Array;
  /** The lowest pressure of any junction at each report time. Not a number in a model without junctions. */
  lowestPressure: Float64Array;
}

/** One pass through the results in their own order. */
export function extremesOf(output: Output): Extremes {
  const { recordLength: length, periods } = output;
  const [low, high] = [new Float64Array(length).fill(Infinity), new Float64Array(length).fill(-Infinity)];
  const [lowAt, highAt] = [new Int32Array(length), new Int32Array(length)];
  const lowestPressure = new Float64Array(periods).fill(NaN);
  const pressures = output.nodes.flatMap(({ type }, i) => (type === 'junction' ? [output.column('node', i, 'pressure')] : []));
  const record = new Float32Array(length);
  for (let period = 0; period < periods; period += 1) {
    output.record(period, record);
    for (let i = 0; i < length; i += 1) {
      const value = record[i] as number;
      if (value < (low[i] as number)) [low[i], lowAt[i]] = [value, period];
      if (value > (high[i] as number)) [high[i], highAt[i]] = [value, period];
    }
    if (pressures.length) lowestPressure[period] = pressures.reduce((least, column) => Math.min(least, record[column] as number), Infinity);
  }
  return { low, high, lowAt, highAt, lowestPressure };
}

export interface Range { low: number; high: number; lowTime: number; highTime: number }
/** Both ends of one number of one part, with the times in seconds. */
export function rangeOf<K extends Kind>(output: Output, extremes: Extremes, kind: K, index: number, variable: VariableOf[K]): Range {
  const at = output.column(kind, index, variable);
  return {
    low: extremes.low[at] as number,
    high: extremes.high[at] as number,
    lowTime: output.time(extremes.lowAt[at] as number),
    highTime: output.time(extremes.highAt[at] as number),
  };
}

/** The end of a range that is farther from zero: the peak of a number whose sign is only a direction. */
export const farthest = ({ low, high }: Range): number => (Math.abs(low) > Math.abs(high) ? low : high);
