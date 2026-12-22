// Addresses that take an answer from one tool to the next.
import { CUBIC } from './words';

/** "How rare was that storm?" for a depth in mm and a duration in minutes at a station. */
export const stormAt = (depth: number, minutes: number, station: string): string => `/how-rare-was-that-storm/?mm=${depth}&min=${minutes}&station=${station}`;

/** "How big a pipe does it need?" for a flow in L/s, on a slope in % if one is known. */
export function pipeFor(flow: number, slope?: number): string {
  const [value, unit] = flow < CUBIC ? [flow, ''] : [flow / 1000, '&unit=m3'];
  return `/how-big-a-pipe/?flow=${Number(value.toPrecision(3))}${unit}${slope === undefined ? '' : `&slope=${slope}`}`;
}
