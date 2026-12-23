// What changed between two runs of a model. Objects are matched by name, as SWMM reads names: whatever the capitals.
// Each quantity comes from the same place for both runs: the report's summary table when both reports have it, which
// covers every routing step, and else the values at the report times in the results file. Subcatchment runoff volumes
// (and peaks in CMS) come from the results file first, as the report rounds them to two decimals of a large unit.
// Everything is given in the flow units of the run before; a run in other units is converted, never refused.
import type { Output } from './read';
import type { Report } from './report';
import { type Peak, summarize, type Summary } from './summary';
import { type FlowUnit, type Measure, toSI } from './units';

export interface Run {
  output: Output;
  report?: Report;
  /** Of this output, when it was made already: it takes a pass through the whole file. */
  summary?: Summary;
}

export type ObjectKind = 'subcatchment' | 'node' | 'link';
export type Source = 'report' | 'results';

export interface Change {
  key: string;
  label: string;
  measure: Measure | 'percent';
  before: number;
  after: number;
  difference: number;
  /** Of the value before; null when that is zero. */
  percent: number | null;
  /** False for a difference that is only numerical noise. */
  changed: boolean;
  source: Source;
  /** When the peak came, in minutes from the start of reporting. */
  timeBefore?: number;
  timeAfter?: number;
}

export interface ObjectChange {
  kind: ObjectKind;
  id: string;
  type: string;
  /** Only when the two runs have different kinds of thing under this name. */
  typeBefore?: string;
  changes: Change[];
  changed: boolean;
  /** How much it matters; the list is sorted by it. */
  score: number;
  /** The heaviest of its flags, and the change that says most about it. */
  flag: FlagType | null;
  lead: Change | null;
}

export type FlagType =
  | 'newly-flooded' | 'no-longer-flooded'
  | 'newly-surcharged-link' | 'no-longer-surcharged-link'
  | 'newly-surcharged-node' | 'no-longer-surcharged-node'
  | 'outfall-peak' | 'outfall-volume';

/** For flooding the values are flood volumes, for surcharge they are hours, for an outfall the peak or the volume. */
export interface Flag { type: FlagType; kind: ObjectKind; id: string; before: number; after: number }

export interface Comparison {
  /** The units of every number here. */
  flowUnits: FlowUnit;
  convertedFrom: FlowUnit | null;
  notes: string[];
  flags: Flag[];
  /** Every object that is in both runs, the most important first. */
  objects: ObjectChange[];
  added: { kind: ObjectKind; id: string }[];
  removed: { kind: ObjectKind; id: string }[];
  system: Change[];
  continuity: Change[];
  warnings: { added: string[]; removed: string[] };
}

// A difference is noise unless it is more than 1% of the larger value and more than the floor below, in SI units. The
// floors are a little above what the report rounds to (0.01 ft or in, 0.001 m³/s, 0.001 million gallons, 0.01 h) and what
// SWMM's own solver tolerances move; 1% covers the three figures of the report's inflow volumes. Continuity errors are
// percentages already and count from 0.1 of a point.
const RELATIVE = 0.01;
const FLOOR: Readonly<Record<Measure, number>> = { flow: 0.001, volume: 4, length: 0.01, velocity: 0.01, rain: 0.26, area: 0, hours: 0.05, ratio: 0.01 };
const CONTINUITY_FLOOR = 0.1;

const FULL_HOURS = 0.01;

const WEIGHT: Readonly<Record<string, number>> = { floodVolume: 3, peakFlooding: 3, hoursFlooded: 2, outfallPeak: 2.5, outfallVolume: 2.5, peakFlow: 1.5, peakRunoff: 1.5 };
const FLAG_SCORE: Readonly<Record<FlagType, number>> = {
  'newly-flooded': 100, 'no-longer-flooded': 80, 'newly-surcharged-link': 60, 'outfall-peak': 50, 'outfall-volume': 45,
  'newly-surcharged-node': 40, 'no-longer-surcharged-link': 30, 'no-longer-surcharged-node': 20,
};

/** The quantity that each flag is about. A flood too small for the report to give it a volume still has a rate and a time. */
const FLOOD = ['floodVolume', 'peakFlooding', 'hoursFlooded'];
const FLAG_KEYS: Readonly<Record<FlagType, readonly string[]>> = {
  'newly-flooded': FLOOD, 'no-longer-flooded': FLOOD, 'newly-surcharged-link': ['hoursSurcharged'], 'no-longer-surcharged-link': ['hoursSurcharged'],
  'newly-surcharged-node': ['hoursSurcharged'], 'no-longer-surcharged-node': ['hoursSurcharged'], 'outfall-peak': ['outfallPeak'], 'outfall-volume': ['outfallVolume'],
};

interface Reading { value: number; time?: number }
type Table = ReadonlyMap<string, Reading> | null;

interface Quantity {
  key: string;
  label: string;
  measure: Measure;
  /** Only for some objects. */
  applies?: (type: string) => boolean;
  report?: (report: Report) => Table;
  results?: (side: Side) => Table;
  /** True when the report rounds this too far in these units, so the results file is read instead if it has it. */
  coarse?: (unit: FlowUnit) => boolean;
  /** A report table that lists only the objects where something happened: the others are zero. */
  sparse?: boolean;
}

interface Side {
  run: Run;
  summary: Summary;
  /** Minutes from the start of reporting. */
  minutes: (time: number) => number;
  objects: Record<ObjectKind, Map<string, { id: string; type: string }>>;
}

const key = (id: string): string => id.toUpperCase();

/** When reporting starts: one step before the first report time. */
const startOf = (output: Output): number => output.time(0) - output.reportStep * 1000;
/** The report calls an open conduit a channel, and one without a shape a dummy. The results file calls both conduits. */
const typeOf = (type: string): string => (/^(channel|dummy)$/i.test(type) ? 'conduit' : type.toLowerCase());

function sideOf(run: Run): Side {
  const { output, report } = run;
  const start = startOf(output);
  const objects: Side['objects'] = { subcatchment: new Map(), node: new Map(), link: new Map() };
  const add = (kind: ObjectKind, rows: readonly { id: string; type?: string }[] | null | undefined) => {
    for (const { id, type = '' } of rows ?? []) {
      if (!objects[kind].has(key(id))) objects[kind].set(key(id), { id, type: typeOf(type) });
    }
  };
  add('subcatchment', output.subcatchments);
  add('node', output.nodes);
  add('link', output.links);
  add('subcatchment', report?.subcatchmentRunoff);
  add('node', report?.nodeDepth);
  add('link', report?.linkFlow);
  return { run, summary: run.summary ?? summarize(output), minutes: (time) => (time - start) / 60000, objects };
}

function fromRows<T extends { id: string }>(rows: readonly T[] | null, value: (row: T) => number | null, time?: (row: T) => number): Table {
  if (!rows) return null;
  const table = new Map<string, Reading>();
  for (const row of rows) {
    const read = value(row);
    if (read !== null) table.set(key(row.id), { value: read, time: time?.(row) });
  }
  return table;
}

const results = <T extends { id: string }>(pick: (summary: Summary) => readonly T[], value: (row: T) => number | Peak) =>
  ({ summary, minutes }: Side): Table => new Map(pick(summary).map((row) => {
    const read = value(row);
    return [key(row.id), typeof read === 'number' ? { value: read } : { value: read.value, time: minutes(read.time) }];
  }));

const ofSubcatchments = (s: Summary) => s.subcatchments;
const ofNodes = (s: Summary) => s.nodes;
const ofLinks = (s: Summary) => s.links;
const outfall = (type: string) => type === 'outfall';
const inland = (type: string) => type !== 'outfall';

const QUANTITIES: Readonly<Record<ObjectKind, readonly Quantity[]>> = {
  subcatchment: [
    { key: 'peakRunoff', label: 'Peak runoff', measure: 'flow', report: (r) => fromRows(r.subcatchmentRunoff, (row) => row.peakRunoff), results: results(ofSubcatchments, (s) => s.runoff), coarse: (unit) => unit === 'CMS' },
    { key: 'runoffVolume', label: 'Runoff volume', measure: 'volume', report: (r) => fromRows(r.subcatchmentRunoff, (row) => row.runoffVolume), results: results(ofSubcatchments, (s) => s.runoffVolume), coarse: () => true },
    { key: 'precipitation', label: 'Precipitation', measure: 'rain', report: (r) => fromRows(r.subcatchmentRunoff, (row) => row.precipitation), results: results(ofSubcatchments, (s) => s.rainfall) },
    { key: 'infiltration', label: 'Infiltration', measure: 'rain', report: (r) => fromRows(r.subcatchmentRunoff, (row) => row.infiltration), results: results(ofSubcatchments, (s) => s.infiltration) },
  ],
  node: [
    { key: 'peakDepth', label: 'Peak depth', measure: 'length', report: (r) => fromRows(r.nodeDepth, (row) => row.maxDepth, (row) => row.maxTime), results: results(ofNodes, (n) => n.depth) },
    { key: 'peakInflow', label: 'Peak inflow', measure: 'flow', applies: inland, report: (r) => fromRows(r.nodeInflow, (row) => row.inflow, (row) => row.maxTime), results: results(ofNodes, (n) => n.inflow) },
    { key: 'inflowVolume', label: 'Inflow volume', measure: 'volume', applies: inland, report: (r) => fromRows(r.nodeInflow, (row) => row.inflowVolume), results: results(ofNodes, (n) => n.inflowVolume) },
    { key: 'peakFlooding', label: 'Peak flooding', measure: 'flow', applies: inland, sparse: true, report: (r) => fromRows(r.nodeFlooding, (row) => row.flooding, (row) => row.maxTime), results: results(ofNodes, (n) => n.flooding) },
    { key: 'floodVolume', label: 'Flood volume', measure: 'volume', applies: inland, sparse: true, report: (r) => fromRows(r.nodeFlooding, (row) => row.floodVolume), results: results(ofNodes, (n) => n.floodVolume) },
    { key: 'hoursFlooded', label: 'Flooded for', measure: 'hours', applies: inland, sparse: true, report: (r) => fromRows(r.nodeFlooding, (row) => row.hours), results: results(ofNodes, (n) => n.hoursFlooded) },
    { key: 'hoursSurcharged', label: 'Surcharged for', measure: 'hours', applies: inland, sparse: true, report: (r) => fromRows(r.nodeSurcharge, (row) => row.hours) },
    { key: 'outfallPeak', label: 'Peak outfall flow', measure: 'flow', applies: outfall, report: (r) => fromRows(r.outfallLoading, (row) => row.maxFlow), results: results(ofNodes, (n) => n.inflow) },
    { key: 'outfallVolume', label: 'Outfall volume', measure: 'volume', applies: outfall, report: (r) => fromRows(r.outfallLoading, (row) => row.volume), results: results(ofNodes, (n) => n.inflowVolume) },
  ],
  link: [
    { key: 'peakFlow', label: 'Peak flow', measure: 'flow', report: (r) => fromRows(r.linkFlow, (row) => row.flow, (row) => row.maxTime), results: results(ofLinks, (l) => l.flow) },
    { key: 'peakVelocity', label: 'Peak velocity', measure: 'velocity', report: (r) => fromRows(r.linkFlow, (row) => row.velocity), results: results(ofLinks, (l) => l.velocity) },
    { key: 'depthRatio', label: 'Peak depth over full depth', measure: 'ratio', report: (r) => fromRows(r.linkFlow, (row) => row.depthRatio) },
    { key: 'flowRatio', label: 'Peak flow over full flow', measure: 'ratio', report: (r) => fromRows(r.linkFlow, (row) => row.flowRatio) },
    { key: 'peakDepth', label: 'Peak depth', measure: 'length', results: results(ofLinks, (l) => l.depth) },
    {
      key: 'hoursSurcharged', label: 'Full at an end for', measure: 'hours', applies: (type) => type === 'conduit', sparse: true,
      // The report writes at least 0.01 in every column of a listed conduit, so 0.01 means none.
      report: (r) => fromRows(r.conduitSurcharge, (row) => {
        const hours = Math.max(row.hoursBothEnds, row.hoursUpstream, row.hoursDownstream);
        return hours > FULL_HOURS ? hours : 0;
      }),
      results: results(ofLinks, (l) => l.hoursFull),
    },
  ],
};

function changeOf(quantity: Pick<Quantity, 'key' | 'label'> & { measure: Change['measure'] }, before: Reading, after: Reading, source: Source, unit: FlowUnit): Change {
  const difference = after.value - before.value;
  const { measure } = quantity;
  const floor = measure === 'percent' ? CONTINUITY_FLOOR : FLOOR[measure] / toSI(measure, unit);
  const relative = measure === 'percent' ? 0 : RELATIVE * Math.max(Math.abs(before.value), Math.abs(after.value));
  return {
    key: quantity.key, label: quantity.label, measure, before: before.value, after: after.value, difference,
    percent: before.value === 0 ? null : (difference / Math.abs(before.value)) * 100,
    // The margin keeps a difference of exactly the floor, such as one last digit of the report, on the side of noise.
    changed: Math.abs(difference) > Math.max(floor, relative) * (1 + 1e-6),
    source, timeBefore: before.time, timeAfter: after.time,
  };
}

/** The flags that a pair of values raises, if any. */
function flagsOf(kind: ObjectKind, id: string, changes: readonly Change[], unit: FlowUnit): Flag[] {
  const flags: Flag[] = [];
  const of = (name: string) => changes.find((change) => change.key === name);
  const flag = (type: FlagType, change: Change) => flags.push({ type, kind, id, before: change.before, after: change.after });

  const hours = of('hoursFlooded');
  const volume = of('floodVolume');
  if (hours && volume) {
    // The report lists a node with at least 0.01 h, so a sliver of a flood also needs a volume or a rate to count.
    const rate = of('peakFlooding');
    const least = FLOOR.flow / toSI('flow', unit);
    const was = hours.before > FULL_HOURS || volume.before > 0 || (rate?.before ?? 0) > least;
    const is = hours.after > FULL_HOURS || volume.after > 0 || (rate?.after ?? 0) > least;
    if (was !== is) flag(is ? 'newly-flooded' : 'no-longer-flooded', volume);
  }
  const surcharge = of('hoursSurcharged');
  if (surcharge && (surcharge.before > 0) !== (surcharge.after > 0)) {
    const where = kind === 'link' ? 'link' : 'node';
    flag(surcharge.after > 0 ? `newly-surcharged-${where}` : `no-longer-surcharged-${where}`, surcharge);
  }
  const peak = of('outfallPeak');
  if (peak?.changed) flag('outfall-peak', peak);
  const total = of('outfallVolume');
  if (total?.changed) flag('outfall-volume', total);
  return flags;
}

export function compareRuns(before: Run, after: Run): Comparison {
  const sides = [sideOf(before), sideOf(after)] as const;
  const [a, b] = sides;
  const flowUnits = before.output.flowUnits;
  const convertedFrom = after.output.flowUnits === flowUnits ? null : after.output.flowUnits;
  const factor = (measure: Measure): number => toSI(measure, after.output.flowUnits) / toSI(measure, flowUnits);
  const converted = (reading: Reading, measure: Measure): Reading => ({ ...reading, value: reading.value * factor(measure) });

  const comparison: Comparison = {
    flowUnits, convertedFrom, notes: [], flags: [], objects: [], added: [], removed: [], system: [], continuity: [],
    warnings: { added: [], removed: [] },
  };
  const { notes } = comparison;
  if (convertedFrom) notes.push(`The second run is in ${convertedFrom}. Its numbers are converted to the units of the first, ${flowUnits}.`);
  const [first, second] = [before.output, after.output];
  if (first.reportStep !== second.reportStep) {
    notes.push(`The report steps differ (${first.reportStep} s and ${second.reportStep} s), so numbers taken from the results files are not quite like for like.`);
  }
  const [hoursBefore, hoursAfter] = [first, second].map((out) => (out.periods * out.reportStep) / 3600) as [number, number];
  if (hoursBefore !== hoursAfter) notes.push(`The runs do not report the same length of time (${+hoursBefore.toFixed(2)} h and ${+hoursAfter.toFixed(2)} h), so volumes and hours differ for that reason too.`);
  else if (startOf(first) !== startOf(second)) notes.push('The runs start on different dates.');
  if (!before.report || !after.report) {
    notes.push('Without both reports the peaks are those at the report times, which can miss the true peaks, and only objects saved by [REPORT] are compared.');
  }

  for (const kind of ['subcatchment', 'node', 'link'] as const) {
    const [was, is] = [a.objects[kind], b.objects[kind]];
    // A run that saved nothing of a kind, and has no report, says nothing about what is in its model.
    const silent = sides.filter((side) => side.objects[kind].size === 0 && !side.run.report).length;
    if (silent && (was.size || is.size)) {
      notes.push(`One run saved no ${kind}s, so they are not compared. Add ${kind === 'node' ? 'NODES' : kind === 'link' ? 'LINKS' : 'SUBCATCHMENTS'} ALL to [REPORT].`);
      continue;
    }
    for (const [name, { id }] of is) if (!was.has(name)) comparison.added.push({ kind, id });
    for (const [name, { id }] of was) if (!is.has(name)) comparison.removed.push({ kind, id });

    const found = new Map<string, ObjectChange>();
    for (const [name, object] of is) {
      const old = was.get(name);
      if (!old) continue;
      found.set(name, { kind, id: object.id, type: object.type, ...(old.type === object.type ? {} : { typeBefore: old.type }), changes: [], changed: old.type !== object.type, score: 0, flag: null, lead: null });
    }

    const scales = new Map<string, number>();
    for (const quantity of QUANTITIES[kind]) {
      let source: Source = 'report';
      let tables = sides.map((side) => (side.run.report ? (quantity.report?.(side.run.report) ?? null) : null));
      const coarse = sides.some((side) => quantity.coarse?.(side.run.output.flowUnits));
      if (tables.includes(null) || coarse) {
        const saved = sides.map((side) => quantity.results?.(side) ?? null);
        if (tables.includes(null) || saved.every((table) => table?.size)) [source, tables] = ['results', saved];
      }
      const [oldTable, newTable] = tables;
      if (!oldTable || !newTable) continue;
      const zero = quantity.sparse && source === 'report' ? { value: 0 } : undefined;
      for (const [name, object] of found) {
        if (quantity.applies && !quantity.applies(object.type)) continue;
        const [x, y] = [oldTable.get(name) ?? zero, newTable.get(name) ?? zero];
        if (!x || !y || !Number.isFinite(x.value) || !Number.isFinite(y.value)) continue;
        const change = changeOf(quantity, x, converted(y, quantity.measure), source, flowUnits);
        object.changes.push(change);
        scales.set(quantity.key, Math.max(scales.get(quantity.key) ?? 0, Math.abs(change.before), Math.abs(change.after)));
      }
    }

    for (const object of found.values()) {
      const flags = flagsOf(kind, object.id, object.changes, flowUnits).sort((x, y) => FLAG_SCORE[y.type] - FLAG_SCORE[x.type]);
      comparison.flags.push(...flags);
      // Its flags first, then its largest change against the largest value of that quantity anywhere in the model.
      const moved = object.changes.filter((c) => c.changed);
      const share = moved.map((c) => (WEIGHT[c.key] ?? 1) * Math.abs(c.difference) / (scales.get(c.key) || 1));
      object.changed ||= share.length > 0 || flags.length > 0;
      object.score = Math.max(0, ...flags.map((flag) => FLAG_SCORE[flag.type])) + Math.max(0, ...share);
      object.flag = flags[0]?.type ?? null;
      const about = object.flag ? FLAG_KEYS[object.flag].flatMap((name) => object.changes.filter((c) => c.key === name)) : [];
      object.lead = about.find((c) => c.difference !== 0) ?? about[0] ?? moved[share.indexOf(Math.max(...share))] ?? null;
      comparison.objects.push(object);
    }
  }
  comparison.objects.sort((x, y) => y.score - x.score);
  comparison.flags.sort((x, y) => FLAG_SCORE[y.type] - FLAG_SCORE[x.type] || Math.abs(y.after - y.before) - Math.abs(x.after - x.before));

  const system = [
    ['peakRunoff', 'Peak runoff', 'flow', (s) => s.runoff], ['runoffVolume', 'Runoff volume', 'volume', (s) => s.runoffVolume],
    ['rainfall', 'Rainfall', 'rain', (s) => s.rainfall], ['peakInflow', 'Peak inflow', 'flow', (s) => s.inflow],
    ['inflowVolume', 'Inflow volume', 'volume', (s) => s.inflowVolume], ['peakFlooding', 'Peak flooding', 'flow', (s) => s.flooding],
    ['floodVolume', 'Flood volume', 'volume', (s) => s.floodVolume], ['outfallPeak', 'Peak outfall flow', 'flow', (s) => s.outfallFlow],
    ['outfallVolume', 'Outfall volume', 'volume', (s) => s.outfallVolume],
  ] as const satisfies readonly (readonly [string, string, Measure, (s: Summary['system']) => number | Peak])[];
  for (const [name, label, measure, pick] of system) {
    const [x, y] = sides.map((side): Reading => {
      const read = pick(side.summary.system);
      return typeof read === 'number' ? { value: read } : { value: read.value, time: side.minutes(read.time) };
    }) as [Reading, Reading];
    comparison.system.push(changeOf({ key: name, label, measure }, x, converted(y, measure), 'results', flowUnits));
  }

  if (before.report && after.report) {
    const [x, y] = [before.report, after.report];
    for (const [name, label] of [['runoff', 'Runoff continuity error'], ['routing', 'Flow routing continuity error'], ['groundwater', 'Groundwater continuity error']] as const) {
      const [was, is] = [x.continuity[name], y.continuity[name]];
      if (was !== null && is !== null) comparison.continuity.push(changeOf({ key: name, label, measure: 'percent' }, { value: was }, { value: is }, 'report', flowUnits));
    }
    comparison.warnings = {
      added: y.warnings.filter((warning) => !x.warnings.includes(warning)),
      removed: x.warnings.filter((warning) => !y.warnings.includes(warning)),
    };
  }
  return comparison;
}
