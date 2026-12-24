// The compiled engine against EPA's own EPANET 2.2 for Windows. fixtures/ has models with the .rpt and .out files that EPA's
// runepanet.exe made of them; its README says where each one comes from.
import { readFileSync } from 'node:fs';
import {
  afterEach, describe, expect, it, vi,
} from 'vitest';
import { runCore } from './core';
import type { CoreOptions } from './core';
import { CRASHED } from './result';
import type { RunResult } from './result';
import { runModel } from './run';

const bytesOf = (name: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
const textOf = (name: string): string => new TextDecoder().decode(bytesOf(name));
const wasmBinary = new Uint8Array(readFileSync(new URL('./epanet.wasm', import.meta.url)));
const run = (inp: string, options: CoreOptions = {}): Promise<RunResult> => runCore(inp, { ...options, engine: { wasmBinary } });
const runFixture = (name: string, options?: CoreOptions): Promise<RunResult> => run(textOf(`${name}.inp`), { name: `${name}.inp`, ...options });
/** The report without the times of the run. */
const untimed = (report: string): string => report.replaceAll(/\w{3} \w{3} [ \d]\d \d\d:\d\d:\d\d \d{4}/g, '<time>');

const NODE_VARIABLES = ['demand', 'head', 'pressure', 'node quality'];
const LINK_VARIABLES = ['flow', 'velocity', 'headloss', 'link quality', 'status', 'setting', 'reaction rate', 'friction factor'];

/** A .out file is its head, the energy of each pump, the periods, and an end of 28 bytes. */
function partsOf(out: ArrayBuffer): { head: Uint8Array; periods: number; warning: number; variables: Map<string, number[]> } {
  const view = new DataView(out);
  const [nodes, tanks, links, pumps] = [2, 3, 4, 5].map((i) => view.getInt32(4 * i, true)) as [number, number, number, number];
  const end = out.byteLength - 28;
  const head = 884 + 36 * nodes + 52 * links + 8 * tanks;
  const variables = new Map<string, number[]>();
  const take = (name: string, from: number, count: number): void => {
    const values = variables.get(name) ?? [];
    for (let i = 0; i < count; i++) values.push(view.getFloat32(from + 4 * i, true));
    variables.set(name, values);
  };
  for (let pump = 0; pump < pumps; pump++) take('energy', head + 28 * pump + 4, 6);
  take('energy', head + 28 * pumps, 1);
  let at = head + 28 * pumps + 4;
  while (at < end) {
    for (const name of NODE_VARIABLES) { take(name, at, nodes); at += 4 * nodes; }
    for (const name of LINK_VARIABLES) { take(name, at, links); at += 4 * links; }
  }
  take('reactions', end, 4);
  return { head: new Uint8Array(out, 0, head), periods: view.getInt32(end + 16, true), warning: view.getInt32(end + 20, true), variables };
}

/** The largest difference of each variable, as a share of its largest value. */
function sharesOf(result: RunResult, name: string): Record<string, number> {
  const [ours, theirs] = [partsOf(result.output as ArrayBuffer), partsOf(bytesOf(`${name}.out`).buffer)];
  expect(ours.head).toEqual(theirs.head);
  expect([ours.periods, ours.warning]).toEqual([theirs.periods, theirs.warning]);
  return Object.fromEntries([...theirs.variables].map(([variable, values]) => {
    const mine = ours.variables.get(variable) as number[];
    expect(mine).toHaveLength(values.length);
    const [largest, difference] = [values.map(Math.abs), values.map((value, i) => Math.abs(value - (mine[i] as number)))].map((all) => all.reduce((a, b) => Math.max(a, b), 0)) as [number, number];
    return [variable, difference && difference / largest];
  }));
}

describe('the engine', () => {
  it('gives the bytes of EPA’s program', async () => {
    const shares: number[] = [];
    const result = await runFixture('zone', { onProgress: (share) => shares.push(share) });
    expect(result).toMatchObject({ ok: true, code: 0 });
    expect(untimed(result.report)).toBe(untimed(textOf('zone.rpt')));
    expect(new Uint8Array(result.output as ArrayBuffer)).toEqual(bytesOf('zone.out'));
    expect(shares.at(-1)).toBe(1);
    expect(shares).toEqual(shares.toSorted((a, b) => a - b));
  });

  // The last digits differ, because the C library of Windows rounds pow() in its own way. engine-epanet/README.md has more
  // networks, and says why the friction factor of a pipe with almost no flow is left out here.
  it.each([
    ['Net1', 1e-7, 1e-7],
    ['Net2', 1e-4, 2e-3],
    ['Net3', 2e-5, 1e-6],
  ])('gives the report and the numbers of EPA’s example %s', async (name, hydraulics, quality) => {
    const result = await runFixture(name);
    expect(result).toMatchObject({ ok: true, code: 0 });
    expect(untimed(result.report)).toBe(untimed(textOf(`${name}.rpt`)));
    for (const [variable, share] of Object.entries(sharesOf(result, name))) {
      if (variable === 'friction factor') continue;
      expect(share, variable).toBeLessThanOrEqual(/quality|reaction/.test(variable) ? quality : hydraulics);
    }
  });

  it('prints a number halfway between two decimals as EPA’s program does', async () => {
    const result = await runFixture('halves');
    expect(result).toMatchObject({ ok: true, code: 0 });
    expect(untimed(result.report)).toBe(untimed(textOf('halves.rpt')));
    expect(new Uint8Array(result.output as ArrayBuffer)).toEqual(bytesOf('halves.out'));
  });

  it('finds the file of the hydraulics by its name, whatever folder and capitals the model writes', async () => {
    const result = await runFixture('saved', { files: new Map([['zone.hyd', bytesOf('zone.hyd')]]) });
    expect(result).toMatchObject({ ok: true, code: 0 });
    expect(untimed(result.report)).toBe(untimed(textOf('saved.rpt')));
    expect(new Uint8Array(result.output as ArrayBuffer)).toEqual(bytesOf('saved.out'));
    const alone = await runFixture('saved');
    expect(alone).toMatchObject({ ok: false, code: 305, output: null });
    expect(alone.report).toContain('Error 305: cannot open hydraulics file');
  });

  it('warns and gives results where EPA’s program does', async () => {
    const result = await runFixture('dry');
    expect(result).toMatchObject({ ok: true, code: 6 });
    expect(untimed(result.report)).toBe(untimed(textOf('dry.rpt')));
    expect(new Uint8Array(result.output as ArrayBuffer)).toEqual(bytesOf('dry.out'));
  });

  it('stops where EPA’s program stops', async () => {
    const result = await runFixture('lost');
    expect(result).toMatchObject({ ok: false, code: 200, output: null });
    expect(untimed(result.report)).toBe(untimed(textOf('lost.rpt')));
  });

  it('reads text as Windows does', async () => {
    const windows = `${textOf('zone.inp').replaceAll('\n', '\r\n')}\x1a[PIPES]\r\nnonsense`;
    const result = await run(windows, { name: 'C:\\Water Models\\zone.inp' });
    expect(new Uint8Array(result.output as ArrayBuffer)).toEqual(bytesOf('zone.out'));
  });

  it('keeps every letter of a name', async () => {
    const result = await run(textOf('zone.inp').replaceAll('Tower', 'Château'));
    expect(result.report).toContain('Tank Château is filling');
    expect(result.report).toContain('Input Data File ................... model.inp');
  });

  it('stops where a value would overwrite the memory beside it, as EPA’s program does', async () => {
    const result = await run(textOf('zone.inp').replace('24:00', '24:00:00:07'));
    expect(result).toMatchObject({ ok: false, code: CRASHED, output: null });
    expect(result.report).toContain('E P A N E T');
    expect(result.report).toContain('longer than EPANET has room for');
  });

  it('says so when the results are too large, before the run', async () => {
    const seconds = textOf('zone.inp').replace('24:00', '500000:00').replace('Report Timestep    1:00', 'Report Timestep    0:00:01');
    const result = await run(seconds);
    expect(result).toMatchObject({ ok: false, code: CRASHED, output: null });
    expect(result.report).toMatch(/its results take \d+ MB/);
    expect(result.seconds).toBeLessThan(5);
  });

  it('makes room for exactly the results', async () => {
    const sizes: number[] = [];
    const statistic = textOf('zone.inp').replace('[TIMES]', '[TIMES]\n Statistic Average\n Report Start 3:00');
    for (const inp of [textOf('zone.inp'), textOf('zone.inp').replace('[TIMES]', '[TIMES]\n Report Start 3:30'), statistic, textOf('dry.inp')]) {
      const { output } = await runCore(inp, { engine: { wasmBinary, onStep: (_, size) => sizes.push(size) } });
      expect(new Set(sizes.splice(0))).toEqual(new Set([(output as ArrayBuffer).byteLength]));
    }
  });

  it('starts every run from nothing', async () => {
    const [first] = [await runFixture('zone'), await runFixture('lost')];
    const again = await runFixture('zone');
    expect(new Uint8Array(again.output as ArrayBuffer)).toEqual(new Uint8Array(first.output as ArrayBuffer));
  });
});

describe('the thread', () => {
  /** Stands in for the browser's worker, which Node does not have. */
  class FakeWorker extends EventTarget {
    static last: FakeWorker;
    postMessage = vi.fn();
    terminate = vi.fn();
    constructor() {
      super();
      FakeWorker.last = this;
    }
  }
  const start = (options?: Parameters<typeof runModel>[1]): Promise<RunResult> => {
    vi.stubGlobal('Worker', FakeWorker);
    return runModel('', options);
  };
  afterEach(() => vi.unstubAllGlobals());

  it('ends with the run', async () => {
    const onProgress = vi.fn();
    const promise = start({ onProgress });
    const result: RunResult = { ok: true, code: 0, report: '', output: null, seconds: 1 };
    FakeWorker.last.dispatchEvent(new MessageEvent('message', { data: { share: 0.5 } }));
    FakeWorker.last.dispatchEvent(new MessageEvent('message', { data: { result } }));
    expect(await promise).toEqual(result);
    expect(onProgress).toHaveBeenCalledExactlyOnceWith(0.5);
    expect(FakeWorker.last.terminate).toHaveBeenCalledOnce();
  });

  it('hands over the model with its name and its files', () => {
    const files = new Map([['zone.hyd', new Uint8Array(1)]]);
    void start({ name: 'zone.inp', files });
    expect(FakeWorker.last.postMessage).toHaveBeenCalledExactlyOnceWith({ inp: '', name: 'zone.inp', files });
  });

  it('ends when the page has had enough', async () => {
    const control = new AbortController();
    const promise = start({ signal: control.signal });
    control.abort();
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(FakeWorker.last.terminate).toHaveBeenCalledOnce();
    await expect(start({ signal: control.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('answers when it breaks', async () => {
    const promise = start();
    FakeWorker.last.dispatchEvent(new Event('error', { cancelable: true }));
    expect(await promise).toMatchObject({ ok: false, code: CRASHED, output: null });
    expect((await promise).report).toContain('The EPANET engine stopped');
    expect(FakeWorker.last.terminate).toHaveBeenCalledOnce();
  });
});
