// Addresses that take an answer from one tool to the next.
import { CUBIC } from './words';

/** "How big a pipe does it need?" for a flow in L/s, on a slope in % if one is known. */
export function pipeFor(flow: number, slope?: number): string {
  const [value, unit] = flow < CUBIC ? [flow, ''] : [flow / 1000, '&unit=m3'];
  return `/how-big-a-pipe/?flow=${Number(value.toPrecision(3))}${unit}${slope === undefined ? '' : `&slope=${slope}`}`;
}
