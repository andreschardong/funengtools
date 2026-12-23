// Reads the binary results file of SWMM 5.2, laid out as in src/solver/output.c of SWMM 5.2.4: a header, the names, a
// few properties, the lists of saved variables, one record for each report time, and six numbers that say where all of
// that starts. Values are read from the buffer only when asked for, so a large file is not copied.
import { FLOW_UNITS, type FlowUnit, isMetricFlow } from './units';

const MAGIC = 516114522;

export type OutputProblem = 'empty' | 'not-output' | 'truncated' | 'version' | 'run-failed' | 'no-results';

export class OutputError extends Error {
  override name = 'OutputError';
  readonly problem: OutputProblem;
  /** SWMM's own error number, when the run ended with one. */
  readonly swmmCode: number | undefined;

  constructor(problem: OutputProblem, message: string, swmmCode?: number) {
    super(message);
    this.problem = problem;
    this.swmmCode = swmmCode;
  }
}

const NODE_TYPES = ['junction', 'outfall', 'storage', 'divider'] as const;
const LINK_TYPES = ['conduit', 'pump', 'orifice', 'weir', 'outlet'] as const;
const CONCENTRATIONS = ['mg/L', 'ug/L', 'count/L'] as const;

// In the order of their columns. Each pollutant adds one more column after these, except for the system.
const SUBCATCHMENT_VARIABLES = ['rainfall', 'snowDepth', 'evaporation', 'infiltration', 'runoff', 'groundwaterFlow', 'groundwaterElevation', 'soilMoisture'] as const;
const NODE_VARIABLES = ['depth', 'head', 'volume', 'lateralInflow', 'totalInflow', 'flooding'] as const;
const LINK_VARIABLES = ['flow', 'depth', 'velocity', 'volume', 'capacity'] as const;
const SYSTEM_VARIABLES = [
  'temperature', 'rainfall', 'snowDepth', 'infiltration', 'runoff', 'dryWeatherInflow', 'groundwaterInflow', 'rdiiInflow',
  'externalInflow', 'totalInflow', 'flooding', 'outfallFlow', 'storage', 'evaporation', 'potentialEvaporation',
] as const;

export type Kind = 'subcatchment' | 'node' | 'link' | 'system';
export type SubcatchmentVariable = (typeof SUBCATCHMENT_VARIABLES)[number] | `quality:${string}`;
export type NodeVariable = (typeof NODE_VARIABLES)[number] | `quality:${string}`;
export type LinkVariable = (typeof LINK_VARIABLES)[number] | `quality:${string}`;
export type SystemVariable = (typeof SYSTEM_VARIABLES)[number];
export interface VariableOf {
  subcatchment: SubcatchmentVariable;
  node: NodeVariable;
  link: LinkVariable;
  system: SystemVariable;
}

export interface Subcatchment { id: string; area: number }
export interface Node { id: string; type: (typeof NODE_TYPES)[number]; invert: number; maxDepth: number }
export interface Link { id: string; type: (typeof LINK_TYPES)[number]; inOffset: number; outOffset: number; maxDepth: number; length: number }
export interface Pollutant { id: string; units: (typeof CONCENTRATIONS)[number] | '' }

export interface Output {
  /** 52004 for SWMM 5.2.4. */
  version: number;
  flowUnits: FlowUnit;
  metric: boolean;
  /** Only the objects that the [REPORT] section of the model asked to save. */
  subcatchments: readonly Subcatchment[];
  nodes: readonly Node[];
  links: readonly Link[];
  pollutants: readonly Pollutant[];
  variables: { readonly [K in Kind]: readonly VariableOf[K][] };
  /** Seconds. */
  reportStep: number;
  periods: number;
  /** When a period ends, as milliseconds of a UTC clock that reads the model's own time. */
  time(period: number): number;
  value<K extends Kind>(kind: K, index: number, variable: VariableOf[K], period: number): number;
  /** One variable of one object at every report time. The index of the system is 0. */
  series<K extends Kind>(kind: K, index: number, variable: VariableOf[K]): Float32Array;
  /** Every value of one report time, copied into an array of recordLength, for going through the whole file fast. */
  record(period: number, into: Float32Array): void;
  recordLength: number;
  /** Where a value is in a record. */
  column<K extends Kind>(kind: K, index: number, variable: VariableOf[K]): number;
}

/** SWMM counts days from 30 December 1899. */
const millisOf = (days: number): number => Math.round((days - 25569) * 86400) * 1000;

/** Names are the bytes of the .inp file, which is UTF-8 or else most often Windows' western code page. */
function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

export function readOutput(buffer: ArrayBuffer): Output {
  const view = new DataView(buffer);
  const size = buffer.byteLength;
  const cut = () => new OutputError('truncated', 'The results file is cut short or damaged.');

  if (size === 0) throw new OutputError('empty', 'The results file is empty: SWMM did not get far enough to write it.');
  if (size < 4 || view.getInt32(0, true) !== MAGIC) throw new OutputError('not-output', 'This is not a SWMM results (.out) file.');
  if (size < 28 + 24 || view.getInt32(size - 4, true) !== MAGIC) {
    throw new OutputError('truncated', 'The results file has no end: the run stopped before SWMM finished it, or the file is cut short.');
  }

  const trailer = size - 24;
  const [outputStart, periods, errorCode] = [8, 12, 16].map((at) => view.getInt32(trailer + at, true)) as [number, number, number];
  if (errorCode !== 0) throw new OutputError('run-failed', `The SWMM run ended with error ${errorCode}. Its report says why.`, errorCode);

  let at = 4;
  const int = (): number => {
    if (at + 4 > trailer) throw cut();
    at += 4;
    return view.getInt32(at - 4, true);
  };
  const float = (): number => {
    if (at + 4 > trailer) throw cut();
    at += 4;
    return view.getFloat32(at - 4, true);
  };
  const count = (): number => {
    const n = int();
    if (n < 0 || n > (trailer - at) / 4) throw cut();
    return n;
  };
  const name = (): string => {
    const length = int();
    if (length < 0 || at + length > trailer) throw cut();
    at += length;
    return decode(new Uint8Array(buffer, at - length, length));
  };
  const skip = (words: number): void => {
    if (words < 0 || at + 4 * words > trailer) throw cut();
    at += 4 * words;
  };

  const version = int();
  if (version < 51000 || version >= 53000) throw new OutputError('version', `Results of SWMM version ${version} are not supported, only 5.1 and 5.2.`);
  const flowUnits = FLOW_UNITS[int()];
  if (!flowUnits) throw cut();

  const counts = [count(), count(), count(), count()] as const;
  const [subcatchmentNames, nodeNames, linkNames, pollutantNames] = counts.map((n) => Array.from({ length: n }, name)) as [string[], string[], string[], string[]];
  const pollutants: Pollutant[] = pollutantNames.map((id) => ({ id, units: CONCENTRATIONS[int()] ?? '' }));

  // Each list of properties starts with how many there are and what they are.
  const properties = (): void => skip(count());
  properties();
  const subcatchments: Subcatchment[] = subcatchmentNames.map((id) => ({ id, area: float() }));
  properties();
  const nodes: Node[] = nodeNames.map((id) => ({ id, type: NODE_TYPES[int()] ?? 'junction', invert: float(), maxDepth: float() }));
  properties();
  const links: Link[] = linkNames.map((id) => ({ id, type: LINK_TYPES[int()] ?? 'conduit', inOffset: float(), outOffset: float(), maxDepth: float(), length: float() }));

  const quality = pollutantNames.map((id) => `quality:${id}` as const);
  const columns = <T extends string>(names: readonly T[]): (T | `quality:${string}`)[] => {
    const saved = count();
    skip(saved);
    if (saved !== names.length + quality.length) throw new OutputError('version', 'The results file saves other variables than SWMM 5.2 does.');
    return [...names, ...quality];
  };
  const subcatchmentColumns = columns(SUBCATCHMENT_VARIABLES);
  const nodeColumns = columns(NODE_VARIABLES);
  const linkColumns = columns(LINK_VARIABLES);
  const systemCount = count();
  skip(systemCount);
  const variables = { subcatchment: subcatchmentColumns, node: nodeColumns, link: linkColumns, system: SYSTEM_VARIABLES.slice(0, systemCount) };

  // The start date (8 bytes) and the step come just before the results.
  if (at + 12 !== outputStart || outputStart > trailer) throw cut();
  const reportStep = view.getInt32(at + 8, true);

  const nodesAt = subcatchments.length * subcatchmentColumns.length;
  const linksAt = nodesAt + nodes.length * nodeColumns.length;
  const systemAt = linksAt + links.length * linkColumns.length;
  const bytes = 8 + 4 * (systemAt + systemCount);
  if (periods < 0 || outputStart + periods * bytes !== trailer) throw cut();
  if (periods === 0) throw new OutputError('no-results', 'The results file holds no report times, so the run has nothing to show.');

  const layout = {
    subcatchment: { start: 0, objects: subcatchments.length },
    node: { start: nodesAt, objects: nodes.length },
    link: { start: linksAt, objects: links.length },
    system: { start: systemAt, objects: 1 },
  };

  function columnOf<K extends Kind>(kind: K, index: number, variable: VariableOf[K]): number {
    const names: readonly string[] = variables[kind];
    const column = names.indexOf(variable);
    const { start, objects } = layout[kind];
    if (column < 0 || !Number.isInteger(index) || index < 0 || index >= objects) throw new RangeError(`No ${variable} of ${kind} ${index} in the results.`);
    return start + index * names.length + column;
  }
  /** Where a value of the first period is. */
  const offsetOf = <K extends Kind>(kind: K, index: number, variable: VariableOf[K]): number => outputStart + 8 + 4 * columnOf(kind, index, variable);

  const inRange = (period: number): number => {
    if (!Number.isInteger(period) || period < 0 || period >= periods) throw new RangeError(`No report time ${period} in the results.`);
    return period;
  };

  return {
    version,
    flowUnits,
    metric: isMetricFlow(flowUnits),
    subcatchments,
    nodes,
    links,
    pollutants,
    variables,
    reportStep,
    periods,
    time: (period) => millisOf(view.getFloat64(outputStart + inRange(period) * bytes, true)),
    value: (kind, index, variable, period) => view.getFloat32(offsetOf(kind, index, variable) + inRange(period) * bytes, true),
    series(kind, index, variable) {
      const first = offsetOf(kind, index, variable);
      const values = new Float32Array(periods);
      for (let period = 0; period < periods; period++) values[period] = view.getFloat32(first + period * bytes, true);
      return values;
    },
    // A copy of the bytes, as the numbers in the file and in every browser are little-endian.
    record(period, into) {
      new Uint8Array(into.buffer, into.byteOffset, into.byteLength).set(new Uint8Array(buffer, outputStart + 8 + inRange(period) * bytes, bytes - 8));
    },
    recordLength: (bytes - 8) / 4,
    column: columnOf,
  };
}
