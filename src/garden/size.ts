// How big a rain garden has to be for the rain from a roof: every length of rain is tried, and the one that needs the most ground
// counts.
import { toReduced } from '../shared/gumbel';
import { PERIODS, curveFor } from '../shared/idf';
import type { DepthCurve } from '../shared/idf';
import { LONGEST, highest } from '../shared/lengths';
import { intensityOf } from '../shared/runoff';
import type { Station } from '../shared/stations';

export interface Roof {
  /** m², as seen from above. One millimetre of rain on each is a litre. */
  area: number;
  /** Litres that go into rain barrels before the garden gets any. */
  barrels: number;
}

export interface Dip {
  /** mm of water that the garden holds. */
  depth: number;
  /** mm/h that the soil under it soaks up. */
  soak: number;
}

/** Rain of one length. */
export interface Rain {
  minutes: number;
  /** mm */
  depth: number;
}

/** What one rain does. */
export interface Size {
  rain: Rain;
  /** Litres that run off the roof. */
  shed: number;
  /** Litres of those that the barrels keep. */
  kept: number;
  /** Minutes until the barrels are full, or as long as it rains if they never are. Without barrels it is 0. */
  full: number;
  /** mm that soak into the garden while it rains. */
  soaked: number;
  /** Litres from the roof that each square metre of the garden can take. Less than 0 where its own rain is already too much. */
  takes: number;
  /** m² of level bottom. Infinity where no garden is big enough. */
  area: number;
}

export function sizeFor(rain: Rain, roof: Roof, dip: Dip): Size {
  const shed = roof.area * rain.depth;
  const kept = Math.min(shed, roof.barrels);
  const full = shed > 0 ? (rain.minutes * kept) / shed : 0;
  // Until the barrels are full the garden gets only the rain that falls on it, and can't soak up more than that.
  const soaked = (dip.soak * (rain.minutes - full) + Math.min(dip.soak, intensityOf(rain.depth, rain.minutes)) * full) / 60;
  const takes = dip.depth + soaked - rain.depth;
  const left = shed - kept;
  let area = 0;
  if (left > 0) area = takes > 0 ? left / takes : Infinity;
  return {
    rain, shed, kept, full, soaked, takes, area,
  };
}

/** Which line of a curve to read: the most likely depth, or an end of its 95 % confidence band. */
type Line = 'depth' | 'lower' | 'upper';

export const rainOf = ({ fits }: Pick<Station, 'fits'>, minutes: number, years: number, line: Line = 'depth'): Rain => ({
  minutes, depth: Math.max(0, (curveFor(fits, minutes) as DepthCurve)[line](toReduced(years))),
});

/**
 * The rain that needs the biggest garden, at a station that has data for every duration, and that garden. Where the barrels hold every
 * rain, it is the longest one, which fills them the most.
 */
export function needFor(roof: Roof, dip: Dip, station: Pick<Station, 'fits'>, years: number, line: Line = 'depth'): Size {
  const sizes = new Map<number, Size>();
  const at = (minutes: number): Size => {
    let size = sizes.get(minutes);
    if (!size) {
      size = sizeFor(rainOf(station, minutes, years, line), roof, dip);
      sizes.set(minutes, size);
    }
    return size;
  };
  const worst = at(highest((minutes) => at(minutes).area));
  return worst.area > 0 ? worst : at(LONGEST);
}

/** The square metres that ECCC's 95 % confidence limits for the rain leave open. */
export const rangeFor = (roof: Roof, dip: Dip, station: Pick<Station, 'fits'>, years: number): readonly [number, number] => [
  needFor(roof, dip, station, years, 'lower').area, needFor(roof, dip, station, years, 'upper').area,
];

export interface StormSize {
  years: number;
  size: Size;
}

/** The same roof in each of ECCC's storms, from 2 to 200 years. */
export const needsFor = (roof: Roof, dip: Dip, station: Pick<Station, 'fits'>): StormSize[] => PERIODS
  .map((years) => ({ years, size: needFor(roof, dip, station, years) }));

/** Litres that run over a garden of `area` m² in its worst rain of a storm, and all that the roof sheds in that rain. */
export function spillFor(area: number, roof: Roof, dip: Dip, station: Pick<Station, 'fits'>, years: number): { spill: number; shed: number } {
  const at = (minutes: number): { spill: number; shed: number } => {
    const { shed, kept, takes } = sizeFor(rainOf(station, minutes, years), roof, dip);
    return { spill: Math.max(0, shed - kept - area * takes), shed };
  };
  return at(highest((minutes) => at(minutes).spill));
}

/** Hours until the water in a full garden is gone. */
export const hoursToSoak = ({ depth, soak }: Dip): number => depth / soak;
