// The water from the first drop until it is gone again.
import type { Room, Shape } from './storage';

/** A moment: minutes since the rain began, and the depth of the water as a share of the most it gets, from 0 to 1. */
export interface Level {
  minutes: number;
  share: number;
}

export interface History {
  /** While it rains, until the room is full. */
  filling: readonly Level[];
  /** After the rain, until the water is gone. */
  emptying: readonly Level[];
}

/** What the outlet lets out at a share of the depth, as a share of the release. */
export const lettingOut = (share: number, steady: boolean): number => (steady ? Number(share > 0) : Math.sqrt(share));

const STEPS = 60;

/**
 * The way up while it rains and the way down after, for a room that is just full when the rain stops. The time is added up slice
 * by slice. The slices are thinner near the bottom, where a hole with little water over it takes its time.
 */
export function historyOf({ volume, depth, bottom }: Room, { slope, length, steady }: Shape, inflow: number, release: number): History {
  const area = (share: number): number => (bottom + 2 * slope * share * depth) * (length * bottom + 2 * slope * share * depth);
  /** Minutes that each slice takes, from the square of i to that of i + 1 steps, when so many litres a second are left over in it. */
  const times = (left: (share: number) => number): number[] => Array.from({ length: STEPS }, (_, i) => {
    const [from, to, middle] = [(i / STEPS) ** 2, ((i + 1) / STEPS) ** 2, ((i + 0.5) / STEPS) ** 2];
    // On a parking lot the water is a flat pyramid upside down, so its volume goes with the cube of the depth.
    const size = steady ? volume * (to ** 3 - from ** 3) : area(middle) * (to - from) * depth;
    return (size * 1000) / left(middle) / 60;
  });
  const up = times((share) => inflow - release * lettingOut(share, steady));
  const down = times((share) => release * lettingOut(share, steady)).reverse();
  const run = (start: number, steps: readonly number[], shareAfter: (i: number) => number): Level[] => {
    let minutes = start;
    return [{ minutes, share: shareAfter(0) }, ...steps.map((time, i) => {
      minutes += time;
      return { minutes, share: shareAfter(i + 1) };
    })];
  };
  const filling = run(0, up, (i) => (i / STEPS) ** 2);
  return { filling, emptying: run(filling.at(-1)?.minutes ?? 0, down, (i) => ((STEPS - i) / STEPS) ** 2) };
}

/** The share of the depth at a minute between two levels, read off a straight line. */
export function shareAt(levels: readonly Level[], minutes: number): number {
  const after = levels.findIndex((level) => level.minutes >= minutes);
  if (after < 0) return levels.at(-1)?.share ?? 0;
  const [a, b] = [levels[Math.max(0, after - 1)] as Level, levels[after] as Level];
  return b.minutes > a.minutes ? a.share + ((minutes - a.minutes) / (b.minutes - a.minutes)) * (b.share - a.share) : b.share;
}
