// The example that the page opens with, through the engine itself: what the page says about it has to be true.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runCore } from '../engine/core';
import { withAllResults } from '../engine/run';
import { readOutput } from '../results/read';
import { readReport } from '../results/report';
import { EXAMPLE } from './example';

describe('the example model', () => {
  it('runs clean, floods three manholes and fills most of its pipes', async () => {
    const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
    const result = await runCore(withAllResults(EXAMPLE), new Map(), () => {}, { wasmBinary });
    expect(result.ok).toBe(true);
    const report = readReport(result.report);
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(Math.abs(report.continuity.runoff as number)).toBeLessThan(1);
    expect(Math.abs(report.continuity.routing as number)).toBeLessThan(1);
    expect(report.nodeFlooding?.map(({ id }) => id).sort()).toEqual(['MH1', 'MH2', 'MH5']);
    expect(report.conduitSurcharge?.filter(({ hoursBothEnds }) => hoursBothEnds > 0)).toHaveLength(10);
    // The pond holds: the storm goes out through the orifice and over the weir, not over the bank.
    expect(report.nodeFlooding?.some(({ id }) => id === 'Pond')).toBe(false);
    const output = readOutput(result.output as ArrayBuffer);
    expect([output.nodes.length, output.links.length, output.subcatchments.length, output.periods]).toEqual([13, 13, 10, 180]);
  }, 60_000);
});
