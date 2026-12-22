// Addresses that take an answer from one tool to the next.
import { CUBIC } from './words';

/** "How rare was that storm?" for a depth in mm and a duration in minutes at a station. */
export const stormAt = (depth: number, minutes: number, station: string): string => `/how-rare-was-that-storm/?mm=${depth}&min=${minutes}&station=${station}`;

/** "How big a pipe does it need?" for a flow in L/s, on a slope in % if one is known. */
export function pipeFor(flow: number, slope?: number): string {
  const [value, unit] = flow < CUBIC ? [flow, ''] : [flow / 1000, '&unit=m3'];
  return `/how-big-a-pipe/?flow=${Number(value.toPrecision(3))}${unit}${slope === undefined ? '' : `&slope=${slope}`}`;
}

/** The sites that "How big a pond does it need?" takes, in hectares: from a roof of 10 m² to the most for which Toronto accepts its method. */
export const POND_SITE = { least: 0.001, most: 40 } as const;

/** "How big a pond does it need?" for a site in hectares, what is on it and its runoff coefficient, or null for one it does not take. */
export function pondFor({
  hectares, surface, coefficient, station, years,
}: { hectares: number; surface: string; coefficient: number; station: string; years: number }): string | null {
  if (hectares < POND_SITE.least || hectares > POND_SITE.most) return null;
  return `/how-big-a-pond/?years=${years}&station=${station}&area=${Number(hectares.toPrecision(4))}&of=${surface}&c=${Number(coefficient.toFixed(2))}`;
}
