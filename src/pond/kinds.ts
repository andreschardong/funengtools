// The three ways to hold water back that the page knows, and the ground that each one takes.
import type { Room, Shape } from './storage';

export type Kind = 'pond' | 'tank' | 'lot';

export interface Holding {
  /** As it reads in the sentence, after "Hold the water". */
  where: string;
  name: string;
  shape: Omit<Shape, 'depth'>;
  /** What its depth is typed in, how many metres that is, and the usual depth in it. */
  unit: 'm' | 'cm';
  metres: number;
  usual: string;
  /** The depths that the page takes, in that unit. */
  least: number;
  most: number;
  /** Metres from the bottom of the water down to the hole that holds it back. */
  below: number;
}

export const HOLDINGS: Readonly<Record<Kind, Holding>> = {
  // Ontario's guide has the sides of dry ponds go out 4 m for each metre up, and ponds at least three times as long as wide.
  pond: {
    where: 'in a pond', name: 'pond', shape: { slope: 4, length: 3, steady: false }, unit: 'm', metres: 1, usual: '1.5', least: 0.3, most: 5, below: 0,
  },
  tank: {
    where: 'in a tank', name: 'tank', shape: { slope: 0, length: 1, steady: false }, unit: 'm', metres: 1, usual: '1.5', least: 0.3, most: 5, below: 0,
  },
  // Toronto wants at least 1.2 m over the pipe from a catch basin, and 1.5 m where that lies under a road.
  lot: {
    where: 'on a parking lot', name: 'parking lot', shape: { slope: 0, length: 1, steady: true }, unit: 'cm', metres: 0.01, usual: '25', least: 5, most: 50, below: 1.2,
  },
};

export const isKind = (kind: string): kind is Kind => Object.hasOwn(HOLDINGS, kind);

/** A dry edge above the water, in metres: Ontario's guide asks for it around a pond. */
export const DRY_EDGE = 0.3;
/** Metres down for each metre along, on asphalt that drains to a catch basin. */
export const LOT_SLOPE = 0.02;

/** What it looks like from above when it is full, in metres and square metres. */
export interface Footprint {
  /** The water. On a parking lot, one puddle over its catch basin. */
  width: number;
  length: number;
  /** How many of those there are. The last puddle can be a smaller one. */
  count: number;
  /** The ground it takes: a pond with its dry edge, or the asphalt under water. */
  area: number;
}

/** Metres across a puddle. Asphalt that slopes to a catch basin from four sides holds a flat pyramid of water, upside down. */
const puddleAcross = (depth: number): number => (2 * depth) / LOT_SLOPE;
/** Cubic metres in it. */
const puddleHolds = (depth: number): number => (puddleAcross(depth) ** 2 * depth) / 3;

/** How deep a parking lot gets that may be `depth` deep: less, when all of the water fits in one smaller puddle. */
export const deepestPuddle = (volume: number, depth: number): number => depth * Math.min(1, Math.cbrt(volume / puddleHolds(depth)));

export function footprintOf(kind: Kind, { volume, depth, bottom }: Room): Footprint {
  if (kind === 'lot') {
    const side = puddleAcross(depth);
    const count = volume / puddleHolds(depth);
    const full = Math.floor(count + 1e-9);
    // The last puddle has the same sides, only shorter ones.
    return {
      width: side, length: side, count, area: (full + Math.cbrt(Math.max(0, count - full)) ** 2) * side ** 2,
    };
  }
  const { slope, length } = HOLDINGS[kind].shape;
  const across = (height: number): readonly [number, number] => [bottom + 2 * slope * height, length * bottom + 2 * slope * height];
  const [width, long] = across(depth);
  const [outerWidth, outerLength] = across(depth + DRY_EDGE);
  return {
    width, length: long, count: 1, area: outerWidth * outerLength,
  };
}
