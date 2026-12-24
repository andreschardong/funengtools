// Reads the binary results file of EPANET 2.2, laid out as in src/output.c: the sizes and names of the network, the
// energy that each pump used, one record for each report time, and an epilog with the number of records. A record is
// one variable after another, each for every node or link. Values are read from the buffer only when asked for, so a
// large file is not copied.
import { FLOW_UNITS, type FlowUnit, isMetricFlow, type LinkType, PRESSURE_UNITS, type PressureUnit } from './units';

const MAGIC = 516114521;
// The fixed widths of output.c: TITLELEN + 1, MAXFNAME + 1 and MAXID + 1.
const TITLE_BYTES = 80;
const FILE_NAME_BYTES = 260;
const ID_BYTES = 32;
const PROLOG_BYTES = 15 * 4 + 3 * TITLE_BYTES + 2 * FILE_NAME_BYTES + 2 * ID_BYTES;
const EPILOG_BYTES = 7 * 4;

export type OutputProblem = 'empty' | 'not-output' | 'truncated' | 'version' | 'no-results';

export class OutputError extends Error {
  override name = 'OutputError';
  readonly problem: OutputProblem;

  constructor(problem: OutputProblem, message: string) {
    super(message);
    this.problem = problem;
  }
}

const LINK_TYPES: readonly LinkType[] = ['cvpipe', 'pipe', 'pump', 'prv', 'psv', 'pbv', 'fcv', 'tcv', 'gpv'];
const QUALITY_TYPES = ['none', 'chemical', 'age', 'trace'] as const;
const STATISTICS = ['none', 'average', 'minimum', 'maximum', 'range'] as const;

// In the order they are in a record.
const NODE_VARIABLES = ['demand', 'head', 'pressure', 'quality'] as const;
const LINK_VARIABLES = ['flow', 'velocity', 'headloss', 'quality', 'status', 'setting', 'reactionRate', 'friction'] as const;

/** What the numbers of the status of a link mean (StatusType in src/types.h). Up to 2 the link is closed. */
export const LINK_STATUS = [
  'closed because cannot deliver head', 'temporarily closed', 'closed', 'open', 'active',
  'open but exceeds maximum flow', 'open but cannot deliver flow', 'open but cannot deliver pressure',
] as const;

export type Kind = 'node' | 'link';
export type NodeVariable = (typeof NODE_VARIABLES)[number];
export type LinkVariable = (typeof LINK_VARIABLES)[number];
export interface VariableOf {
  node: NodeVariable;
  link: LinkVariable;
}

export interface Node {
  id: string;
  type: 'junction' | 'reservoir' | 'tank';
  elevation: number;
  /** Cross-section of a tank in ft², whatever the units of the model: EPANET writes it unconverted. 0 otherwise. */
  area: number;
}
export interface Link {
  id: string;
  type: LinkType;
  /** Indexes into nodes. */
  from: number;
  to: number;
  /** ft or m; 0 for pumps and valves. */
  length: number;
  /** in or mm; 0 for pumps. */
  diameter: number;
}
export interface PumpEnergy {
  /** Index into links. */
  link: number;
  /** Percent of the run that the pump was on. */
  percentOnline: number;
  averageEfficiency: number;
  /** kWh for each million US gallons, or for each m³ in SI. */
  energyPerVolume: number;
  averageKw: number;
  peakKw: number;
  costPerDay: number;
}

export interface Output {
  /** 20012 for EPANET 2.2, which keeps the number of 2.0 so that older programs read it. */
  version: number;
  flowUnits: FlowUnit;
  pressureUnits: PressureUnit;
  metric: boolean;
  quality: {
    type: (typeof QUALITY_TYPES)[number];
    /** As the file has it: the chemical's name, "AGE" or "% from". */
    name: string;
    units: string;
    /** Index into nodes of the node that is traced, or null. */
    traceNode: number | null;
  };
  /** Not 'none' when [TIMES] asked for one value over the whole run; the file then holds one record. */
  statistic: (typeof STATISTICS)[number];
  title: readonly string[];
  /** In the file's order, which is junctions first and then tanks and reservoirs. Match a model's by id. */
  nodes: readonly Node[];
  links: readonly Link[];
  /** demandCharge is the peak kW times its price. A report of EPANET 2.2 multiplies it by the price a second time. */
  energy: { pumps: readonly PumpEnergy[]; demandCharge: number };
  /** Average rates over the run, in mass an hour. */
  reactions: { bulk: number; wall: number; tank: number; source: number };
  /** EPANET's last warning, 1 to 6, or 0 for none. */
  warning: number;
  /** Seconds, as the three below. */
  duration: number;
  reportStart: number;
  reportStep: number;
  periods: number;
  variables: { readonly [K in Kind]: readonly VariableOf[K][] };
  /** Seconds from the start of the run. */
  time(period: number): number;
  /** The setting of a pipe with the D-W formula is its roughness in feet, even in an SI model. */
  value<K extends Kind>(kind: K, index: number, variable: VariableOf[K], period: number): number;
  /** One variable of one node or link at every report time. */
  series<K extends Kind>(kind: K, index: number, variable: VariableOf[K]): Float32Array;
  /** Every value of one report time, copied into an array of recordLength, for going through the whole file fast. */
  record(period: number, into: Float32Array): void;
  recordLength: number;
  /** Where a value is in a record. */
  column<K extends Kind>(kind: K, index: number, variable: VariableOf[K]): number;
}

/** Names are the bytes of the .inp file, which is UTF-8 or else most often Windows' western code page. */
function decode(bytes: Uint8Array): string {
  const end = bytes.indexOf(0);
  const text = end < 0 ? bytes : bytes.subarray(0, end);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(text);
  } catch {
    return new TextDecoder('windows-1252').decode(text);
  }
}

export function readOutput(buffer: ArrayBuffer): Output {
  const view = new DataView(buffer);
  const size = buffer.byteLength;
  const cut = () => new OutputError('truncated', 'The results file is cut short or damaged.');

  if (size === 0) throw new OutputError('empty', 'The results file is empty: EPANET did not get far enough to write it.');
  if (size < 4 || view.getInt32(0, true) !== MAGIC) throw new OutputError('not-output', 'This is not an EPANET results (.out) file.');
  if (size < PROLOG_BYTES + EPILOG_BYTES || view.getInt32(size - 4, true) !== MAGIC) {
    throw new OutputError('truncated', 'The results file has no end: the run stopped before EPANET finished it, or the file is cut short.');
  }

  const header = Array.from({ length: 15 }, (_, i) => view.getInt32(4 * i, true));
  const [, version, nodeCount, tankCount, linkCount, pumpCount, valveCount, qualityFlag, traceNode, flowFlag, pressureFlag, statisticFlag, reportStart, reportStep, duration] = header as [
    number, number, number, number, number, number, number, number, number, number, number, number, number, number, number,
  ];
  if (version < 20000 || version >= 30000) throw new OutputError('version', `Results of EPANET version ${version} are not supported, only those of EPANET 2.`);
  const flowUnits = FLOW_UNITS[flowFlag];
  const pressureUnits = PRESSURE_UNITS[pressureFlag];
  const qualityType = QUALITY_TYPES[qualityFlag];
  const statistic = STATISTICS[statisticFlag];
  if (!flowUnits || !pressureUnits || !qualityType || !statistic) throw cut();
  if ([nodeCount, tankCount, linkCount, pumpCount, valveCount].some((n) => n < 0) || tankCount > nodeCount || pumpCount + valveCount > linkCount) throw cut();

  const resultsAt = PROLOG_BYTES + nodeCount * (ID_BYTES + 4) + linkCount * (ID_BYTES + 5 * 4) + tankCount * 8 + pumpCount * 7 * 4 + 4;
  const nodeValues = nodeCount * NODE_VARIABLES.length;
  const recordLength = nodeValues + linkCount * LINK_VARIABLES.length;
  const periodBytes = 4 * recordLength;
  const epilogAt = size - EPILOG_BYTES;
  const periods = view.getInt32(epilogAt + 16, true);
  if (periods < 0 || resultsAt + periods * periodBytes !== epilogAt) throw cut();
  if (periods === 0) throw new OutputError('no-results', 'The results file holds no report times, so the run has nothing to show.');

  let at = 15 * 4;
  const text = (bytes: number): string => decode(new Uint8Array(buffer, (at += bytes) - bytes, bytes));
  const int = (): number => view.getInt32((at += 4) - 4, true);
  const float = (): number => view.getFloat32((at += 4) - 4, true);
  const list = <T>(length: number, read: () => T): T[] => Array.from({ length }, read);

  const title = list(3, () => text(TITLE_BYTES));
  while (title.at(-1) === '') title.pop();
  at += 2 * FILE_NAME_BYTES;
  const qualityName = text(ID_BYTES);
  const qualityUnits = text(ID_BYTES);

  const nodeNames = list(nodeCount, () => text(ID_BYTES));
  const linkNames = list(linkCount, () => text(ID_BYTES));
  const from = list(linkCount, int);
  const to = list(linkCount, int);
  const types = list(linkCount, int);
  const tankNodes = list(tankCount, int);
  const tankAreas = list(tankCount, float);
  const elevations = list(nodeCount, float);
  const lengths = list(linkCount, float);
  const diameters = list(linkCount, float);

  const nodes: Node[] = nodeNames.map((id, i) => ({ id, type: 'junction', elevation: elevations[i] as number, area: 0 }));
  // Reservoirs are in the list of tanks too, as tanks with no area. Nodes are counted from 1.
  tankNodes.forEach((number, i) => {
    const node = nodes[number - 1];
    if (!node) throw cut();
    const area = tankAreas[i] as number;
    node.type = area === 0 ? 'reservoir' : 'tank';
    node.area = area;
  });
  const links: Link[] = linkNames.map((id, i) => {
    const type = LINK_TYPES[types[i] as number];
    const [start, end] = [(from[i] as number) - 1, (to[i] as number) - 1];
    if (!type || !nodes[start] || !nodes[end]) throw cut();
    return { id, type, from: start, to: end, length: lengths[i] as number, diameter: diameters[i] as number };
  });

  const pumps: PumpEnergy[] = list(pumpCount, () => ({
    link: int() - 1, percentOnline: float(), averageEfficiency: float(), energyPerVolume: float(), averageKw: float(), peakKw: float(), costPerDay: float(),
  }));
  const demandCharge = float();

  const [bulk, wall, tank, source] = [0, 4, 8, 12].map((offset) => view.getFloat32(epilogAt + offset, true)) as [number, number, number, number];

  const variables = { node: NODE_VARIABLES, link: LINK_VARIABLES };
  const layout = { node: { start: 0, objects: nodeCount }, link: { start: nodeValues, objects: linkCount } };

  function columnOf<K extends Kind>(kind: K, index: number, variable: VariableOf[K]): number {
    const names: readonly string[] = variables[kind];
    const column = names.indexOf(variable);
    const { start, objects } = layout[kind];
    if (column < 0 || !Number.isInteger(index) || index < 0 || index >= objects) throw new RangeError(`No ${variable} of ${kind} ${index} in the results.`);
    return start + column * objects + index;
  }
  /** Where a value of the first period is. */
  const offsetOf = <K extends Kind>(kind: K, index: number, variable: VariableOf[K]): number => resultsAt + 4 * columnOf(kind, index, variable);

  const inRange = (period: number): number => {
    if (!Number.isInteger(period) || period < 0 || period >= periods) throw new RangeError(`No report time ${period} in the results.`);
    return period;
  };

  return {
    version,
    flowUnits,
    pressureUnits,
    metric: isMetricFlow(flowUnits),
    quality: { type: qualityType, name: qualityName, units: qualityUnits, traceNode: qualityType === 'trace' ? traceNode - 1 : null },
    statistic,
    title,
    nodes,
    links,
    energy: { pumps, demandCharge },
    reactions: { bulk, wall, tank, source },
    warning: view.getInt32(epilogAt + 20, true),
    duration,
    reportStart,
    reportStep,
    periods,
    variables,
    time: (period) => reportStart + inRange(period) * reportStep,
    value: (kind, index, variable, period) => view.getFloat32(offsetOf(kind, index, variable) + inRange(period) * periodBytes, true),
    series(kind, index, variable) {
      const first = offsetOf(kind, index, variable);
      const values = new Float32Array(periods);
      for (let period = 0; period < periods; period++) values[period] = view.getFloat32(first + period * periodBytes, true);
      return values;
    },
    // A copy of the bytes, as the numbers in the file and in every browser are little-endian.
    record(period, into) {
      new Uint8Array(into.buffer, into.byteOffset, into.byteLength).set(new Uint8Array(buffer, resultsAt + inRange(period) * periodBytes, periodBytes));
    },
    recordLength,
    column: columnOf,
  };
}
