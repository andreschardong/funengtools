import { expect, it } from 'vitest';
import { build } from './build';
import { readOutput } from './read';
import { summarize } from './summary';

it('takes peaks and totals from the report times', () => {
  const flows = [0.5, 2, 1];
  const out = readOutput(build({
    nodes: ['N'], links: ['C'],
    value: (kind, _, column, period) => {
      if (kind === 'node') return column === 4 || column === 5 ? (flows[period] as number) : 0;
      if (kind === 'link') return column === 0 ? -(flows[period] as number) : column === 4 ? (period ? 1 : 0.5) : 0;
      return 0;
    },
  }));
  const { nodes: [node], links: [link] } = summarize(out);
  expect(node?.inflow).toEqual({ value: 2, time: out.time(1) });
  expect(node?.floodVolume).toBe(3.5 * 600);
  expect(node?.hoursFlooded).toBe(0.5);
  expect(link?.flow).toEqual({ value: 2, time: out.time(1) });
  expect(link?.hoursFull).toBeCloseTo(1 / 3);
});
