// On files that EPA's own EPANET 2.2 wrote: see fixtures/README.md.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LINK_STATUS, type Output, OutputError, readOutput } from './read';

const bytesOf = (name: string): ArrayBuffer => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url))).buffer;
const out = (name: string): Output => readOutput(bytesOf(`${name}.out`));

const problemOf = (buffer: ArrayBuffer): string => {
  try {
    readOutput(buffer);
  } catch (error) {
    if (error instanceof OutputError) return error.problem;
    throw error;
  }
  return 'none';
};

const nodeOf = (run: Output, id: string): number => run.nodes.findIndex((node) => node.id === id);
const linkOf = (run: Output, id: string): number => run.links.findIndex((link) => link.id === id);

/** The rows of the node and link tables of a report, with the number of their report time. */
function tablesOf(name: string) {
  const rows: { kind: 'node' | 'link'; hour: number; id: string; values: number[] }[] = [];
  let table: { kind: 'node' | 'link'; hour: number } | null = null;
  for (const line of readFileSync(new URL(`./fixtures/${name}.rpt`, import.meta.url), 'utf8').split('\n')) {
    const heading = /(Node|Link) Results at (\d+):00:00 hrs/.exec(line);
    if (heading) table = { kind: heading[1] === 'Node' ? 'node' : 'link', hour: Number(heading[2]) };
    const row = /^ {2}(\S+)((?:\s+-?\d+\.\d\d){3,4})(?:\s+\w+)?$/.exec(line);
    if (table && row) rows.push({ ...table, id: row[1] as string, values: (row[2] as string).trim().split(/\s+/).map(Number) });
  }
  return rows;
}

describe('reading a results file', () => {
  it('reads the header, names and properties', () => {
    const run = out('Net1');
    expect([run.version, run.flowUnits, run.pressureUnits, run.metric, run.statistic, run.warning]).toEqual([20012, 'GPM', 'PSI', false, 'none', 0]);
    expect([run.duration, run.reportStart, run.reportStep, run.periods, run.time(12)]).toEqual([86400, 0, 3600, 25, 43200]);
    expect(run.quality).toEqual({ type: 'chemical', name: 'Chlorine', units: 'mg/L', traceNode: null });
    expect(run.title[0]).toBe(' EPANET Example Network 1');
    expect([run.nodes.length, run.links.length]).toEqual([11, 13]);
    expect(run.nodes[nodeOf(run, '2')]).toMatchObject({ type: 'tank', elevation: 850 });
    expect(run.nodes[nodeOf(run, '2')]?.area).toBeCloseTo((Math.PI * 50.5 ** 2) / 4, 2);
    expect(run.nodes[nodeOf(run, '9')]).toMatchObject({ type: 'reservoir', elevation: 800, area: 0 });
    expect(run.links[linkOf(run, '10')]).toEqual({ id: '10', type: 'pipe', from: nodeOf(run, '10'), to: nodeOf(run, '11'), length: 10530, diameter: 18 });
    expect(run.links[linkOf(run, '9')]).toMatchObject({ type: 'pump', length: 0, diameter: 0 });
  });

  it('gives the numbers of the report', () => {
    const run = out('Net1');
    const node = nodeOf(run, '11');
    expect(run.value('node', node, 'pressure', 1)).toBeCloseTo(120.45, 2);
    expect(run.value('node', node, 'head', 1)).toBeCloseTo(987.98, 2);
    expect(run.value('node', node, 'demand', 1)).toBeCloseTo(150, 2);
    expect(run.value('node', node, 'quality', 1)).toBeCloseTo(0.44, 2);
    expect(run.value('link', linkOf(run, '10'), 'flow', 1)).toBeCloseTo(1848.58, 2);
    expect(run.value('link', linkOf(run, '9'), 'headloss', 1)).toBeCloseTo(-206.77, 2);
    expect(run.series('node', node, 'pressure')[12]).toBeCloseTo(126.48, 2);
  });

  it('gives every number of every table of the report', () => {
    for (const name of ['Net1', 'valves']) {
      const run = out(name);
      const rows = tablesOf(name);
      expect(rows).toHaveLength((run.nodes.length + run.links.length) * run.periods);
      for (const { kind, hour, id, values } of rows) {
        const found = kind === 'node'
          ? run.variables.node.map((variable) => run.value('node', nodeOf(run, id), variable, hour))
          : (['flow', 'velocity', 'headloss'] as const).map((variable) => run.value('link', linkOf(run, id), variable, hour));
        // The report has two decimals.
        values.forEach((value, i) => expect(Math.abs((found[i] as number) - value), `${name} ${kind} ${id} at ${hour} h`).toBeLessThan(0.0051));
      }
    }
  });

  it('reads the energy that the pumps used', () => {
    const run = out('Net1');
    const [pump] = run.energy.pumps;
    expect(run.links[pump?.link as number]?.id).toBe('9');
    expect(pump?.percentOnline).toBeCloseTo(57.71, 2);
    expect(pump?.averageEfficiency).toBeCloseTo(75, 2);
    expect(pump?.energyPerVolume).toBeCloseTo(880.42, 1);
    expect(pump?.averageKw).toBeCloseTo(96.25, 2);
    expect(pump?.peakKw).toBeCloseTo(96.71, 2);
    expect(run.energy.demandCharge).toBe(0);
    const small = out('valves');
    expect(small.energy.pumps[0]?.costPerDay).toBeCloseTo(32.19, 2);
    // The peak of 13.78 kW at 2 a kW. The report prints 55.12: EPANET 2.2 multiplies by the price once more there.
    expect(small.energy.demandCharge).toBeCloseTo(27.56, 2);
  });

  it('reads status and settings', () => {
    const net1 = out('Net1');
    const pump = net1.series('link', linkOf(net1, '9'), 'status');
    expect([LINK_STATUS[pump[0] as number], LINK_STATUS[pump[13] as number]]).toEqual(['open', 'closed']);
    const run = out('valves');
    expect([run.pressureUnits, run.quality.type, run.quality.units]).toEqual(['KPA', 'age', 'hrs']);
    expect(run.links.map(({ type }) => type).sort()).toEqual(['cvpipe', 'fcv', 'gpv', 'pipe', 'pipe', 'pipe', 'pipe', 'pipe', 'pipe', 'prv', 'pump', 'tcv']);
    const setting = (id: string) => run.value('link', linkOf(run, id), 'setting', 0);
    expect(setting('PRV1')).toBeCloseTo(25, 4);
    expect(setting('TCV1')).toBeCloseTo(5, 4);
    expect(setting('FCV1')).toBeCloseTo(3, 4);
    expect(setting('GPV1')).toBe(0);
    // 0.25 mm in feet: EPANET does not convert the roughness back.
    expect(setting('P1')).toBeCloseTo(0.25 / 304.8, 8);
    expect(run.value('link', linkOf(run, 'P1'), 'friction', 0)).toBeGreaterThan(0.01);
  });

  it('reads the larger networks', () => {
    const net2 = out('Net2');
    expect([net2.nodes.length, net2.links.length, net2.periods]).toEqual([36, 40, 56]);
    // A tank starts at the level of the model.
    const tank = nodeOf(net2, '26');
    expect(net2.value('node', tank, 'head', 0) - (net2.nodes[tank]?.elevation as number)).toBeCloseTo(56.7, 3);
    const net3 = out('Net3');
    expect([net3.nodes.length, net3.links.length, net3.periods]).toEqual([97, 119, 25]);
    expect(net3.nodes[net3.quality.traceNode as number]?.id).toBe('Lake');
    // As the status lines of the report have them.
    for (const [id, level] of [['1', 13.1], ['2', 23.5], ['3', 29]] as const) {
      const at = nodeOf(net3, id);
      expect(net3.value('node', at, 'head', 0) - (net3.nodes[at]?.elevation as number)).toBeCloseTo(level, 3);
    }
  });

  it('reads one value over the whole run', () => {
    const range = out('range');
    expect([range.statistic, range.periods]).toEqual(['range', 1]);
    expect(range.value('node', nodeOf(range, 'J1'), 'head', 0)).toBeCloseTo(84.44 - 81.52, 1);
  });

  it('copies a record in the order of column()', () => {
    const run = out('Net1');
    const record = new Float32Array(run.recordLength);
    run.record(24, record);
    expect(run.recordLength).toBe(11 * 4 + 13 * 8);
    expect(record[run.column('link', 12, 'friction')]).toBe(run.value('link', 12, 'friction', 24));
    expect(record[run.column('node', 3, 'head')]).toBe(run.value('node', 3, 'head', 24));
    expect(() => run.value('node', 11, 'head', 0)).toThrow(RangeError);
    expect(() => run.value('node', 0, 'head', 25)).toThrow(RangeError);
  });

  it('says what is wrong with a file', () => {
    const good = bytesOf('Net1.out');
    expect(problemOf(new ArrayBuffer(0))).toBe('empty');
    expect(problemOf(new TextEncoder().encode('[TITLE]\n').buffer as ArrayBuffer)).toBe('not-output');
    expect(problemOf(good.slice(0, good.byteLength - 1))).toBe('truncated');
    expect(problemOf(good.slice(0, 100))).toBe('truncated');
    // A record is missing although the end is there.
    const holed = new Uint8Array(good.byteLength - 4);
    holed.set(new Uint8Array(good, 0, good.byteLength - 32));
    holed.set(new Uint8Array(good, good.byteLength - 28), good.byteLength - 32);
    expect(problemOf(holed.buffer)).toBe('truncated');
    const changed = (at: number, value: number): ArrayBuffer => {
      const copy = good.slice(0);
      new DataView(copy).setInt32(at, value, true);
      return copy;
    };
    expect(problemOf(changed(4, 50000))).toBe('version');
    expect(problemOf(changed(8, 1_000_000_000))).toBe('truncated');
    // No records, and an epilog that says so.
    const results = good.byteLength - 28 - 25 * 4 * (11 * 4 + 13 * 8);
    const none = new Uint8Array(results + 28);
    none.set(new Uint8Array(good, 0, results));
    none.set(new Uint8Array(good, good.byteLength - 28), results);
    new DataView(none.buffer).setInt32(results + 16, 0, true);
    expect(problemOf(none.buffer)).toBe('no-results');
  });
});
