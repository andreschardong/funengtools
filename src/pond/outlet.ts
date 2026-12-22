// The hole that holds the water back, and how long the water takes to get through it.
import type { Room, Shape } from './storage';

/** m/s² */
const GRAVITY = 9.81;
/** How much of what a hole could let out gets through one cut in a plate: Mississauga's number for its orifice plates. */
export const PLATE = 0.6;
/** Smaller holes clog. This is the smallest that Mississauga and most other places in Ontario accept, in mm. */
export const SMALLEST_HOLE = 75;

/** Litres a second through a round hole with this diameter in mm, under so many metres of water over its middle. */
export const throughHole = (size: number, head: number): number => PLATE * (Math.PI / 4) * (size / 1000) ** 2 * Math.sqrt(2 * GRAVITY * head) * 1000;

/** The diameter in mm of the round hole that lets out this many litres a second under so many metres of water. */
export const holeFor = (release: number, head: number): number => Math.sqrt(release / throughHole(1, head));

/** Minutes until the water is gone, from full, when no more comes in. */
export function minutesToEmpty({ volume, depth, bottom }: Room, { slope, length, steady }: Shape, release: number): number {
  if (steady) return (volume * 1000) / release / 60;
  // Each slice of depth takes its area over what the hole lets out there, which is the root of its share of the depth.
  const slices = depth * (2 * length * bottom ** 2 + (4 / 3) * slope * (1 + length) * depth * bottom + (8 / 5) * slope ** 2 * depth ** 2);
  return (slices * 1000) / release / 60;
}
