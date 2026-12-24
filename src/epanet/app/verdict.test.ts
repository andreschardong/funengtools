import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readOutput } from '../results/read';
import { readReport } from '../results/report';
import { summarize } from '../results/summary';
import { ENOUGH, findingsOf, grouped, headline, limitIn } from './verdict';
import type { Findings } from './verdict';

const file = (name: string) => readFileSync(new URL(`../results/fixtures/${name}`, import.meta.url));
const run = (name: string) => {
  const output = readOutput(new Uint8Array(file(`${name}.out`)).buffer);
  return { output, summary: summarize(output) };
};

describe('the verdict', () => {
  it('finds the junctions under the limit, and leaves tanks and reservoirs out', () => {
    const { output, summary } = run('Net1');
    const found = findingsOf(output, summary, 110, () => true);
    // The nine junctions of Net1. Its reservoir has a pressure of 0 in the results.
    expect(found.junctions).toBe(9);
    expect(found.lows).toHaveLength(9);
    const least = output.nodes.map((_, i) => Math.min(...output.series('node', i, 'pressure'))).slice(0, 9);
    expect(found.lows[0]?.value).toBe(Math.min(...least));
    expect(found.below).toBe(least.filter((value) => value < 110).length);
    expect(found.negative).toBe(0);
  });

  it('counts pressure below zero, and the junctions that use nothing', () => {
    const { output, summary } = run('short');
    const demands = output.nodes.map((_, i) => Math.max(...output.series('node', i, 'demand')));
    const found = findingsOf(output, summary, ENOUGH.KPA, (index) => (demands[index] as number) > 0);
    expect(found.negative).toBeGreaterThan(0);
    expect(found.lows.filter(({ value }) => value < 0)).toHaveLength(found.negative);
    expect(headline(found, '275 kPa')).toBe(`Pressure goes negative at ${found.negative} junction${found.negative === 1 ? '' : 's'}`);
  });

  it('gives a pump no velocity', () => {
    const { output, summary } = run('valves');
    const { fasts } = findingsOf(output, summary, 0, () => true);
    expect(fasts.map(({ id }) => id)).not.toContain('PU1');
    expect(fasts).toHaveLength(output.links.length - 1);
    expect(fasts[0]?.value).toBe(Math.max(...fasts.map(({ value }) => value)));
  });

  it('says it for one junction, for some and for all', () => {
    const say = (below: number, junctions: number, negative = 0): string => headline({ junctions, below, negative, idle: 0, lows: [], fasts: [] } satisfies Findings, '40 psi');
    expect(say(0, 12)).toBe('No junction drops below 40 psi');
    expect(say(1, 12)).toBe('1 of 12 junctions drops below 40 psi');
    expect(say(3, 12)).toBe('3 of 12 junctions drop below 40 psi');
    expect(say(12, 12)).toBe('All 12 junctions drop below 40 psi');
    expect(say(1, 1)).toBe('The only junction drops below 40 psi');
    expect(say(3, 12, 1)).toBe('Pressure goes negative at 1 junction');
  });
});

describe('the pressure that is enough', () => {
  it('has a round default in every unit', () => {
    expect([limitIn(null, 'PSI'), limitIn(null, 'KPA'), limitIn(null, 'METERS')]).toEqual([40, 275, 28]);
    // A default that was kept stays a default.
    expect(limitIn({ value: 40, unit: 'PSI' }, 'METERS')).toBe(28);
  });
  it('keeps what was typed, and converts it for a model in other units', () => {
    expect(limitIn({ value: 20, unit: 'PSI' }, 'PSI')).toBe(20);
    expect(limitIn({ value: 20, unit: 'PSI' }, 'KPA')).toBe(138);
    expect(limitIn({ value: 20, unit: 'PSI' }, 'METERS')).toBe(14.1);
    expect(limitIn({ value: 0, unit: 'PSI' }, 'METERS')).toBe(0);
  });
});

describe('the warnings of EPANET', () => {
  it('says the same warning once, with how often it came again', () => {
    const { warnings } = readReport(file('short.rpt').toString('utf8'));
    expect(grouped(warnings)).toEqual([
      { text: 'WARNING: Negative pressures at 0:00:00 hrs.', more: 4 },
      { text: 'WARNING: Pump PU1 open but exceeds maximum flow at 0:00:00 hrs.', more: 4 },
    ]);
  });
});
