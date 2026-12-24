import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readOutput } from './read';
import { summarize } from './summary';

const out = (name: string) => readOutput(new Uint8Array(readFileSync(new URL(`./fixtures/${name}.out`, import.meta.url))).buffer);

describe('the extremes of a run', () => {
  const run = out('Net1');
  const summary = summarize(run);

  it('agrees with each series on its own', () => {
    summary.nodes.forEach((node, i) => {
      const pressure = run.series('node', i, 'pressure');
      const head = run.series('node', i, 'head');
      expect(node.minPressure).toEqual({ value: Math.min(...pressure), time: pressure.indexOf(Math.min(...pressure)) * 3600 });
      expect(node.maxPressure).toEqual({ value: Math.max(...pressure), time: pressure.indexOf(Math.max(...pressure)) * 3600 });
      expect([node.minHead.value, node.maxHead.value]).toEqual([Math.min(...head), Math.max(...head)]);
    });
    summary.links.forEach((link, i) => {
      for (const variable of ['flow', 'velocity', 'headloss'] as const) {
        const values = [...run.series('link', i, variable)].map(Math.abs);
        expect(link[variable]).toEqual({ value: Math.max(...values), time: values.indexOf(Math.max(...values)) * 3600 });
      }
    });
  });

  it('takes flow and a pump\'s head without their sign', () => {
    // Pipe 110 runs against its direction while the tank fills: -748.58 gpm in the report at 1:00.
    expect(summary.links.find(({ id }) => id === '110')?.flow.value).toBeGreaterThan(700);
    expect(summary.links.find(({ id }) => id === '9')?.headloss.value).toBeGreaterThan(200);
  });

  it('gives the range of the level of each tank', () => {
    expect(summary.tanks.map(({ id }) => id)).toEqual(['2']);
    const [tank] = summary.tanks;
    // The model starts the tank at 120 ft, and the report switches the pump at its limits of 110 and 140.
    expect(tank?.minLevel.value).toBeGreaterThanOrEqual(109.9);
    expect(tank?.minLevel.value).toBeLessThanOrEqual(120);
    expect(tank?.maxLevel.value).toBeGreaterThan(135);
    expect(tank?.maxLevel.value).toBeLessThanOrEqual(140.01);
  });

  it('adds up the demands of the junctions', () => {
    // At 0:00 the pattern is 1.0 on the demands of the model, and at 2:00 it is 1.2.
    expect(summary.totalDemand).toHaveLength(25);
    expect(summary.totalDemand[0]).toBeCloseTo(1100, 2);
    expect(summary.totalDemand[2]).toBeCloseTo(1320, 2);
  });
});
