// How much room a site needs: every length of rain is tried, and the one that needs the most room counts.
import { toReduced } from '../shared/gumbel';
import { PERIODS, curveFor } from '../shared/idf';
import type { DepthCurve } from '../shared/idf';
import { SHORTEST, highest } from '../shared/lengths';
import { flowOf, intensityOf, raised } from '../shared/runoff';
import type { Station } from '../shared/stations';
import { roomFor } from './storage';
import type { Room, Shape } from './storage';

/** Runoff coefficient of a field: what Mississauga counts with for land before it was built on. */
export const FIELD = 0.25;

/** What the outlet may let out. */
export type Release =
  /** As much as a field would send off in a 2-year storm: Toronto's rule. */
  | { kind: 'field2' }
  /** As much as a field would send off in the same storm. */
  | { kind: 'field' }
  /** Litres a second. */
  | { kind: 'flow'; flow: number }
  /** Litres a second from each hectare. */
  | { kind: 'rate'; flow: number };

export interface Site {
  hectares: number;
  coefficient: number;
  /** Whether a rare storm gets a higher coefficient. */
  raise: boolean;
}

/** Rain of one length. */
export interface Rain {
  minutes: number;
  /** mm */
  depth: number;
  /** mm/h */
  intensity: number;
  /** Litres a second that the site sends off. */
  inflow: number;
}

export interface Need {
  /** Return period of the storm, in years. */
  years: number;
  coefficient: number;
  /** Litres a second that may leave. */
  release: number;
  /** The most that the site sends off, in litres a second. */
  peak: number;
  /** The rain that needs the most room and the room it needs, or null when all of it may leave at once. */
  worst: { rain: Rain; room: Room } | null;
}

/** Which line of a curve to read: the most likely depth, or an end of its 95 % confidence band. */
type Line = 'depth' | 'lower' | 'upper';

export function rainOf(curve: DepthCurve, minutes: number, years: number, { hectares, coefficient }: Pick<Site, 'hectares' | 'coefficient'>, line: Line = 'depth'): Rain {
  const depth = Math.max(0, curve[line](toReduced(years)));
  const intensity = intensityOf(depth, minutes);
  return {
    minutes, depth, intensity, inflow: flowOf(coefficient, intensity, hectares),
  };
}

/** Litres a second that may leave in a storm of so many years. `curve` is the station's for the shortest rain. */
export function releaseFor(release: Release, hectares: number, years: number, curve: DepthCurve): number {
  if (release.kind === 'flow') return release.flow;
  if (release.kind === 'rate') return release.flow * hectares;
  const storm = release.kind === 'field2' ? 2 : years;
  return rainOf(curve, SHORTEST, storm, { hectares, coefficient: raised(FIELD, storm) }).inflow;
}

/** Cubic metres by the quick rule: what comes in above the release, for as long as it rains. */
export const quickVolume = (inflow: number, release: number, minutes: number): number => (Math.max(0, inflow - release) * minutes * 60) / 1000;

/** The room that one rain needs, or null when all of it may leave at once. */
export const roomIn = ({ inflow, minutes }: Rain, release: number, shape: Shape): Room | null => (inflow > release ? roomFor(inflow, release, minutes, shape) : null);

/** The room for one storm, at a station that has data for every duration. */
export function needFor(site: Site, { fits }: Pick<Station, 'fits'>, years: number, release: Release, shape: Shape, line: Line = 'depth'): Need {
  const coefficient = site.raise ? raised(site.coefficient, years) : site.coefficient;
  const rains = new Map<number, Rain>();
  const rainAt = (minutes: number): Rain => {
    let rain = rains.get(minutes);
    if (!rain) {
      rain = rainOf(curveFor(fits, minutes) as DepthCurve, minutes, years, { hectares: site.hectares, coefficient }, line);
      rains.set(minutes, rain);
    }
    return rain;
  };
  const most = releaseFor(release, site.hectares, years, curveFor(fits, SHORTEST) as DepthCurve);
  const rain = rainAt(highest((minutes) => roomIn(rainAt(minutes), most, shape)?.volume ?? 0));
  const needed = roomIn(rain, most, shape);
  return {
    years,
    coefficient,
    release: most,
    peak: rainAt(SHORTEST).inflow,
    worst: needed && { rain, room: needed },
  };
}

/** The cubic metres that ECCC's 95 % confidence limits for the rain leave open. What may leave stays the same. */
export const rangeFor = (site: Site, station: Pick<Station, 'fits'>, years: number, release: Release, shape: Shape): readonly [number, number] => {
  const at = (line: Line): number => needFor(site, station, years, release, shape, line).worst?.room.volume ?? 0;
  return [at('lower'), at('upper')];
};

/** The same site in each of ECCC's storms, from 2 to 200 years. */
export const needsFor = (site: Site, station: Pick<Station, 'fits'>, release: Release, shape: Shape): Need[] => PERIODS
  .map((years) => needFor(site, station, years, release, shape));
