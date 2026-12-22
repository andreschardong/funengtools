// The rational method: the largest flow off a site is the share of the rain that runs off, times how hard it rains, times
// the area. How hard it rains depends on how long the site takes to drain.
import { toReduced } from '../shared/gumbel';
import { PERIODS } from '../shared/idf';
import type { DepthCurve } from '../shared/idf';

/** Part of a site with one kind of surface. */
export interface Part {
  hectares: number;
  /** Runoff coefficient: the share of the rain that runs off at the peak, from 0 to 1. */
  coefficient: number;
}

/**
 * How much more of a rare storm runs off, because the ground is soaked by then. Ontario's Design Chart 1.07 adds 10% for
 * 25 years, 20% for 50 and 25% for 100. It stops there, so 200 years gets what 100 does.
 */
export function raiseFor(years: number): number {
  if (years >= 100) return 1.25;
  if (years >= 50) return 1.2;
  return years >= 25 ? 1.1 : 1;
}

/** A coefficient for a rare storm. No more water can run off than falls. */
export const raised = (coefficient: number, years: number): number => Math.min(1, coefficient * raiseFor(years));

/** One coefficient for the whole site: each part counts by its area. */
export function siteOf(parts: readonly Part[]): Part {
  const hectares = parts.reduce((sum, part) => sum + part.hectares, 0);
  return { hectares, coefficient: parts.reduce((sum, part) => sum + part.coefficient * part.hectares, 0) / hectares };
}

/** mm in a number of minutes to mm in an hour. */
export const intensityOf = (depth: number, minutes: number): number => (depth * 60) / minutes;

/** Litres a second. One millimetre an hour on one hectare is 10,000 litres in 3,600 seconds. */
export const flowOf = (coefficient: number, intensity: number, hectares: number): number => (coefficient * intensity * hectares * 10_000) / 3600;

/** What one storm does at the outlet of a site. */
export interface Peak {
  /** Return period of the storm, in years. */
  years: number;
  /** Rain in mm that falls while the site drains. */
  depth: number;
  /** mm/h */
  intensity: number;
  coefficient: number;
  /** Litres a second. */
  flow: number;
  /** The flows that ECCC's 95 % confidence limits for the rain leave open, in litres a second. */
  range: readonly [number, number];
}

export function peakFor(parts: readonly Part[], curve: DepthCurve, minutes: number, years: number, raise: boolean): Peak {
  const y = toReduced(years);
  const { hectares, coefficient } = siteOf(raise ? parts.map((part) => ({ ...part, coefficient: raised(part.coefficient, years) })) : parts);
  const flowWith = (depth: number): number => flowOf(coefficient, intensityOf(depth, minutes), hectares);
  const depth = curve.depth(y);
  return {
    years,
    depth,
    intensity: intensityOf(depth, minutes),
    coefficient,
    flow: flowWith(depth),
    range: [flowWith(Math.max(0, curve.lower(y))), flowWith(curve.upper(y))],
  };
}

/** The same site in each of ECCC's storms, from 2 to 200 years. */
export const peaksFor = (parts: readonly Part[], curve: DepthCurve, minutes: number, raise: boolean): Peak[] => PERIODS
  .map((years) => peakFor(parts, curve, minutes, years, raise));

/** The rational method is meant for sites smaller than this, in hectares (FHWA, HEC-22, 4th edition, 4.2.2). */
export const LARGEST_SITE = 80;

// ---------------------------------------------------------------- minutes until the far corner drains
/** Minutes by the Airport formula, for a slope in % (Ontario's Design Chart 1.12). */
export const airport = (coefficient: number, metres: number, slope: number): number => (3.26 * (1.1 - coefficient) * Math.sqrt(metres)) / slope ** 0.33;

/** Minutes by the Bransby Williams formula, for a slope in % (Ontario's Design Chart 1.11). */
export const bransbyWilliams = (hectares: number, metres: number, slope: number): number => (0.057 * metres) / (slope ** 0.2 * hectares ** 0.1);

/** Below this coefficient the Airport formula is the usual choice, and from it up Bransby Williams. */
export const HARD_GROUND = 0.4;
