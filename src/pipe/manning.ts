// Manning's formula for a round pipe: how much water runs through it on a slope, full or partly full.

/** What a pipe is made of decides its roughness and the sizes it comes in. */
export interface Material {
  id: string;
  /** As it reads in the sentence, before "pipe". */
  name: string;
  /** Manning's n for new pipe: Table 4 of Ontario's Design Criteria for Sewers, version 2.0 (May 2023). */
  roughness: number;
  /** Nominal inside diameters in mm. */
  sizes: readonly number[];
}

/** Reinforced concrete pipe as made to CSA A257.2, from 300 mm. Plastic pipe adds the smaller ones. */
const SMOOTH_SIZES = [
  150, 200, 250, 300, 375, 450, 525, 600, 675, 750, 825, 900, 975, 1050, 1200, 1350, 1500, 1650, 1800, 1950, 2100, 2250, 2400, 2550, 2700, 3000,
];
/** Corrugated steel pipe as made to CSA G401. */
const STEEL_SIZES = [
  150, 200, 250, 300, 375, 400, 450, 500, 600, 700, 750, 800, 900, 1000, 1200, 1400, 1500, 1600, 1800, 2000, 2100, 2200, 2400, 2700, 3000, 3300, 3600,
];

export const MATERIALS: readonly Material[] = [
  { id: 'smooth', name: 'concrete or plastic', roughness: 0.013, sizes: SMOOTH_SIZES },
  { id: 'steel', name: 'corrugated steel', roughness: 0.024, sizes: STEEL_SIZES },
  { id: 'paved', name: 'paved-invert steel', roughness: 0.02, sizes: STEEL_SIZES },
];

/** Everything about a pipe that stays the same while the water in it changes. */
export interface Pipe {
  /** Inside diameter in mm. */
  size: number;
  /** Manning's n. */
  roughness: number;
  /** In %. */
  slope: number;
}

const metres = ({ size }: Pipe): number => size / 1000;
const area = (pipe: Pipe): number => (Math.PI / 4) * metres(pipe) ** 2;

/** What the pipe carries when it is full but not under pressure, in L/s. A full pipe's hydraulic radius is D/4. */
export const capacity = (pipe: Pipe): number => (1000 / pipe.roughness) * area(pipe) * (metres(pipe) / 4) ** (2 / 3) * Math.sqrt(pipe.slope / 100);

/** m/s */
export const fullSpeed = (pipe: Pipe): number => capacity(pipe) / 1000 / area(pipe);

// The water in a round pipe fills a circle up to a level. `angle` is how much of the circle the water touches, seen from
// its centre: 0 for a dry pipe and 2π for a full one.
const angleAt = (level: number): number => 2 * Math.acos(1 - 2 * level);
/** How deep the water is, as a share of the pipe's height. */
const levelAt = (angle: number): number => (1 - Math.cos(angle / 2)) / 2;
/** The flow at an angle, as a share of the full pipe's. */
const shareAt = (angle: number): number => (angle <= 0 ? 0 : (angle - Math.sin(angle)) ** (5 / 3) / (2 * Math.PI * angle ** (2 / 3)));
/** The part of the pipe's opening that the water takes up. */
const wetShareAt = (angle: number): number => (angle - Math.sin(angle)) / (2 * Math.PI);

/** The flow at a level from 0 to 1, as a share of what the pipe carries full. */
export const shareOfFull = (level: number): number => shareAt(angleAt(level));

/** Where the two parts of the curve meet: 82 % deep, a round pipe already carries what it does full. */
export const FULL_LEVEL = levelFor(1);

/**
 * How deep a share of the full flow runs, from 0 to 1. Near the top the pipe's wall adds more drag than room, so a pipe
 * carries slightly more when it isn't quite full, and flows near the full one have two levels. This is the lower one.
 */
export function levelFor(share: number): number {
  let [low, high] = [0, 2 * Math.PI * 0.8];
  for (let i = 0; i < 60; i += 1) {
    const middle = (low + high) / 2;
    if (shareAt(middle) < share) low = middle;
    else high = middle;
  }
  return levelAt((low + high) / 2);
}

export interface Fill {
  /** Depth of the water as a share of the pipe's height. */
  level: number;
  /** Depth in mm. */
  depth: number;
  /** m/s */
  speed: number;
  /** The angle of the pipe's wall that the water touches, in radians. */
  angle: number;
}

/** How a flow in L/s runs through a pipe, or null when it is more than the pipe carries full. */
export function fill(pipe: Pipe, flow: number): Fill | null {
  const full = capacity(pipe);
  // The page works with three digits, so a flow that was read off the page as "full" has to fit.
  if (flow > full * (1 + 1e-9)) return null;
  const level = levelFor(Math.min(1, flow / full));
  const angle = angleAt(level);
  return { level, depth: level * pipe.size, speed: flow / 1000 / (area(pipe) * wetShareAt(angle)), angle };
}

/** The smallest size that carries the flow full, or null when none does. */
export const smallestFor = (flow: number, roughness: number, slope: number, sizes: readonly number[]): number | null => sizes
  .find((size) => fill({ size, roughness, slope }, flow)) ?? null;

/** The slope in % on which a size carries the flow full. */
export const slopeFor = (flow: number, size: number, roughness: number): number => (flow / capacity({ size, roughness, slope: 100 })) ** 2 * 100;
