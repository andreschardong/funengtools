// The example that the page opens with, through the engine itself: what the page says about it has to be true.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runCore } from '../engine/core';
import { parseModel } from '../model/model';
import { readOutput } from '../results/read';
import { readReport } from '../results/report';
import { summarize } from '../results/summary';
import { EXAMPLE } from './example';
import { networkOf } from './network';
import { findingsOf, headline } from './verdict';
import { timeText } from './words';

describe('the example model', () => {
  it('runs clean and sags on the ridge at the morning peak', async () => {
    const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/epanet.wasm', import.meta.url)));
    const result = await runCore(EXAMPLE, { engine: { wasmBinary } });
    expect([result.ok, result.code]).toEqual([true, 0]);
    expect(readReport(result.report)).toEqual({ errors: [], warnings: [], finished: true, halted: false });
    const output = readOutput(result.output as ArrayBuffer);
    expect([output.nodes.length, output.links.length, output.periods, output.flowUnits, output.pressureUnits]).toEqual([14, 15, 97, 'LPS', 'METERS']);
    const summary = summarize(output);
    const findings = findingsOf(output, summary, 28, () => true);
    expect(headline(findings, '28 m')).toBe('2 of 12 junctions drop below 28 m');
    expect(findings.lows.slice(0, 2).map(({ id, time }) => [id, timeText(time)])).toEqual([['Ridge', '7:15'], ['J11', '7:15']]);
    expect(findings.lows[0]?.value).toBeCloseTo(16.5, 1);
    expect(findings.fasts[0]?.id).toBe('P12');
    // The tower neither empties nor runs over.
    const [tower] = summary.tanks;
    expect(tower?.minLevel.value).toBeGreaterThan(1.2);
    expect(tower?.maxLevel.value).toBeLessThan(5.8);
  }, 60_000);

  it('has a place on the map for every part', () => {
    const { nodes, links, unplaced } = networkOf(parseModel(EXAMPLE));
    expect([nodes.length, links.length, unplaced]).toEqual([14, 15, []]);
  });
});
