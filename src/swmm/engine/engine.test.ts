// The compiled engine against EPA's own SWMM 5.2.4 for Windows. fixtures/ has models written for this test, with the .rpt and
// .out files that EPA's runswmm.exe made of them (the reports as UTF-8 and without the times at the end).
import { readFileSync } from 'node:fs';
import {
  afterEach, describe, expect, it, vi,
} from 'vitest';
import { runCore } from './core';
import type { Files } from './core';
import { CRASHED } from './result';
import type { RunResult } from './result';
import { runModel, withAllResults } from './run';
import { readOutput } from '../results/read';

const bytesOf = (name: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
const textOf = (name: string): string => new TextDecoder().decode(bytesOf(name));
const wasmBinary = new Uint8Array(readFileSync(new URL('./swmm.wasm', import.meta.url)));
const run = (inp: string, files?: Files, onProgress?: (share: number) => void): Promise<RunResult> => runCore(inp, files, onProgress, { wasmBinary });
const untimed = (report: string): string => report.slice(0, report.indexOf('  Analysis begun on'));

/** A .out file ends with where its parts start, and every period is a date and 4-byte numbers. */
function numbersOf(out: ArrayBuffer): { head: Uint8Array; periods: number; dates: number[]; values: number[] } {
  const view = new DataView(out);
  const end = out.byteLength - 24;
  const [start, periods] = [view.getInt32(end + 8, true), view.getInt32(end + 12, true)];
  const size = (end - start) / periods;
  const [dates, values]: [number[], number[]] = [[], []];
  for (let at = start; at < end; at += size) {
    dates.push(view.getFloat64(at, true));
    for (let i = at + 8; i < at + size; i += 4) values.push(view.getFloat32(i, true));
  }
  return { head: new Uint8Array(out, 0, start), periods, dates, values };
}
function expectSameNumbers(result: RunResult, name: string): void {
  const [ours, theirs] = [numbersOf(result.output as ArrayBuffer), numbersOf(bytesOf(name).buffer)];
  expect(ours.head).toEqual(theirs.head);
  expect(ours.dates).toEqual(theirs.dates);
  expect(ours.values).toHaveLength(theirs.values.length);
  // Seven digits is what a 4-byte number holds; the last one depends on the compiler.
  const worst = Math.max(...theirs.values.map((value, i) => Math.abs((ours.values[i] as number) - value) / Math.max(Math.abs(value), 1e-6)));
  expect(worst).toBeLessThan(1e-6);
}

describe('the engine', () => {
  it('gives the report and the numbers of EPA’s program', async () => {
    const shares: number[] = [];
    const result = await run(textOf('pond.inp'), undefined, (share) => shares.push(share));
    expect(result).toMatchObject({ ok: true, code: 0 });
    expect(untimed(result.report)).toBe(textOf('pond.rpt'));
    expectSameNumbers(result, 'pond.out');
    expect(shares.at(-1)).toBe(1);
    expect(shares).toEqual(shares.toSorted((a, b) => a - b));
  });

  it('finds a rain file by its name, whatever folder and capitals the model writes', async () => {
    const windows = new TextEncoder().encode(textOf('field.dat').replaceAll('\n', '\r\n'));
    for (const files of [new Map([['field.dat', bytesOf('field.dat')]]), new Map([['Field.Dat', windows]])]) {
      const result = await run(textOf('ditch.inp'), files);
      expect(untimed(result.report)).toBe(textOf('ditch.rpt'));
      expectSameNumbers(result, 'ditch.out');
    }
  });

  it('stops where EPA’s program stops', async () => {
    const result = await run(textOf('lost.inp'));
    expect(result).toMatchObject({ ok: false, code: 200, output: null });
    expect(untimed(result.report)).toBe(textOf('lost.rpt'));
    const alone = await run(textOf('ditch.inp'));
    expect(alone).toMatchObject({ ok: false, code: 317, output: null });
    expect(alone.report).toContain('ERROR 317: cannot open rainfall data file C:\\Rain Data\\2023\\FIELD.DAT.');
  });

  it('saves the results of every object when asked, and changes nothing else', async () => {
    const some = textOf('pond.inp').replace(/^(SUBCATCHMENTS) ALL/m, '$1 NONE').replace(/^(NODES +)ALL/m, '$1J1 Pond').replace(/^(LINKS +)ALL/m, '$1P1');
    const counts = ({ output }: RunResult): number[] => {
      const { subcatchments, nodes, links } = readOutput(output as ArrayBuffer);
      return [subcatchments.length, nodes.length, links.length];
    };
    const [plain, all] = [await run(some), await run(withAllResults(some))];
    expect(counts(plain)).toEqual([0, 2, 1]);
    expect(counts(all)).toEqual([2, 5, 5]);
    expectSameNumbers(all, 'pond.out');
    for (const { report } of [plain, all]) expect(untimed(report)).toBe(textOf('pond.rpt'));
  });

  it('says so when the results are too large, before the run', async () => {
    const centuries = textOf('pond.inp').replace(/^(END_DATE +)\S+/m, '$107/16/2923').replace(/^(REPORT_STEP +)\S+/m, '$100:00:01').replace(/^(ROUTING_STEP +)\S+/m, '$11');
    const result = await run(centuries);
    expect(result).toMatchObject({ ok: false, code: CRASHED, output: null });
    expect(result.report).toMatch(/its results take \d+ MB/);
  });

  it('starts every run from nothing', async () => {
    const [first] = [await run(textOf('pond.inp')), await run(textOf('lost.inp'))];
    const again = await run(textOf('pond.inp'));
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

  it('hands over the model as it is, or with all results', () => {
    void start();
    expect(FakeWorker.last.postMessage).toHaveBeenCalledExactlyOnceWith({ inp: '', files: undefined });
    void start({ saveAll: true });
    expect(FakeWorker.last.postMessage).toHaveBeenCalledExactlyOnceWith({ inp: withAllResults(''), files: undefined });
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
    expect((await promise).report).toContain('The SWMM engine stopped');
    expect(FakeWorker.last.terminate).toHaveBeenCalledOnce();
  });
});
