// The garden on the ground, and the water in it from the first drop until it is gone.
import type { Dip, Size } from './size';

/** Litres in a rain barrel. */
export const BARREL_LITRES = 200;

/** Metres along for each metre up, on the edges of the garden. */
export const EDGE_SLOPE = 3;
/** Metres that a rain garden stays away from every building. */
export const FROM_HOUSE = 4;

/** Sides of a square garden in metres: its level bottom, and all of it with the edges. */
export function sidesOf(area: number, { depth }: Dip): { bottom: number; edge: number; rim: number } {
  const bottom = Math.sqrt(area);
  const edge = (EDGE_SLOPE * depth) / 1000;
  return { bottom, edge, rim: bottom + 2 * edge };
}

/** The water at one moment. */
export interface Moment {
  /** Litres in the barrels. */
  barrels: number;
  /** mm of water in the garden. */
  depth: number;
}

/** What is where so many minutes after the first drop. */
export function momentAt({
  rain, shed, kept, full, area,
}: Size, { depth: most, soak }: Dip, minutes: number): Moment {
  const raining = Math.min(minutes, rain.minutes);
  const barrels = Math.min(kept, (shed * raining) / rain.minutes);
  if (area === 0) return { barrels, depth: 0 };
  /** mm/h */
  const falling = (rain.depth * 60) / rain.minutes;
  const roof = (shed * 60) / rain.minutes / area;
  const own = (Math.max(0, falling - soak) * Math.min(raining, full)) / 60;
  const rising = ((falling + roof - soak) * Math.max(0, raining - full)) / 60;
  const after = (soak * (minutes - raining)) / 60;
  return { barrels, depth: Math.min(most, Math.max(0, own + rising - after)) };
}
