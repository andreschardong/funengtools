// Water on a street. The pipe under it takes what it can carry, and the rest runs along the curbs.

/** A local street in cross-section, in metres. Both sides are the same, and heights start at the gutter, the low line at the curb. */
export const STREET = {
  /** From the gutter to the crown, the high line in the middle of the road: half of 8.5 m. */
  half: 4.25,
  /** Every surface rises 2% away from the gutter. */
  crossSlope: 0.02,
  curb: 0.15,
  /** Sidewalk and grass, from the curb to the front yards. The whole street is 20 m wide. */
  boulevard: 5.75,
  yard: 6,
} as const;

/** Manning's n of rough asphalt (FHWA, HEC-22, table 5.3) and of grass (table 4.4). */
const ASPHALT = 0.016;
const GRASS = 0.05;

/** How high the crown, the front yards and the houses are above the gutter, in metres. */
export const CROWN = STREET.half * STREET.crossSlope;
export const YARDS = STREET.curb + STREET.boulevard * STREET.crossSlope;
export const HOUSES = YARDS + STREET.yard * STREET.crossSlope;

/** Water deeper than this is no longer a street. */
export const DEEPEST = 0.5;

interface Strip {
  /** Depths of the water at the two ends, in metres. */
  deep: number;
  shallow: number;
  roughness: number;
}

/** The parts of one side of the street that are under water. */
function stripsAt(depth: number): Strip[] {
  const strips = [{ deep: depth, shallow: Math.max(0, depth - CROWN), roughness: ASPHALT }];
  if (depth > STREET.curb) strips.push({ deep: depth - STREET.curb, shallow: Math.max(0, depth - HOUSES), roughness: GRASS });
  return strips;
}

/**
 * What a strip carries, in m³/s, on a street that falls `slope` %. Shallow water feels only the ground, so each bit of
 * width carries depth^(5/3) √S ÷ n, and these add up to 3/8 ÷ the cross slope. For water that ends before the crown
 * this is HEC-22's gutter formula 5.2, which writes the 3/8 as 0.376.
 */
const flowOf = ({ deep, shallow, roughness }: Strip, slope: number): number => (0.375 * (deep ** (8 / 3) - shallow ** (8 / 3)) * Math.sqrt(slope / 100)) / (STREET.crossSlope * roughness);
const areaOf = ({ deep, shallow }: Strip): number => (deep ** 2 - shallow ** 2) / (2 * STREET.crossSlope);

/** What the whole street carries when the water is `depth` metres deep at both curbs, in L/s. */
export const streetFlow = (depth: number, slope: number): number => 2000 * stripsAt(depth).reduce((sum, strip) => sum + flowOf(strip, slope), 0);

export interface Water {
  /** At the curbs, in metres. */
  depth: number;
  /** On the road, in m/s. */
  speed: number;
  /** How far the water reaches from each curb towards the middle of the road, in metres. */
  spread: number;
}

/** How a flow in L/s runs down the street, or null when it would be deeper than DEEPEST. */
export function waterFor(flow: number, slope: number): Water | null {
  if (flow <= 0) return { depth: 0, speed: 0, spread: 0 };
  if (flow > streetFlow(DEEPEST, slope)) return null;
  let [low, high] = [0, DEEPEST];
  for (let i = 0; i < 50; i += 1) {
    const middle = (low + high) / 2;
    if (streetFlow(middle, slope) < flow) low = middle;
    else high = middle;
  }
  const depth = (low + high) / 2;
  const road = stripsAt(depth)[0] as Strip;
  return { depth, speed: flowOf(road, slope) / areaOf(road), spread: Math.min(STREET.half, depth / STREET.crossSlope) };
}

/**
 * How deep a child of 20 kg can stand in water of a speed in m/s, in metres: table 18 of Toronto's Design Criteria for
 * Sewers and Watermains (July 2026), read on straight lines between its rows. Null when the water is faster than the table.
 */
export function standingDepth(speed: number): number | null {
  const table = [[0.5, 0.8], [1, 0.32], [2, 0.21], [3, 0.09]] as const;
  if (speed <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i += 1) {
    const [[fromSpeed, fromDepth], [toSpeed, toDepth]] = [table[i - 1] as readonly [number, number], table[i] as readonly [number, number]];
    if (speed <= toSpeed) return fromDepth + ((toDepth - fromDepth) * (speed - fromSpeed)) / (toSpeed - fromSpeed);
  }
  return null;
}
