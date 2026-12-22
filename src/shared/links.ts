// Addresses that take an answer from one tool to the next.
import { CUBIC } from './words';

/** "How big a pipe does it need?" for a flow in L/s. */
export function pipeFor(flow: number): string {
  const [value, unit] = flow < CUBIC ? [flow, ''] : [flow / 1000, '&unit=m3'];
  return `/how-big-a-pipe/?flow=${Number(value.toPrecision(3))}${unit}`;
}
