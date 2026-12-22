// The storm on the page, kept in the address so a link opens the same one.
import { OFFERED_DURATIONS } from '../shared/rarity';
import { readDepth } from './words';

export interface Storm {
  /** As typed, so that editing is never interrupted by reformatting. */
  depth: string;
  minutes: number;
  /** ECCC climate ID. */
  station: string;
}

/** Toronto City has one of the longest records in Canada. */
export const EXAMPLE: Storm = { depth: '60', minutes: 120, station: '6158355' };

/** Reads the address. Anything missing or not understood falls back to the example. */
export function readStorm(search: string, isStation: (id: string) => boolean): Storm {
  const params = new URLSearchParams(search);
  const depth = readDepth(params.get('mm') ?? '');
  const minutes = Number(params.get('min'));
  const station = params.get('station') ?? '';
  return {
    depth: depth.ok ? String(depth.mm) : EXAMPLE.depth,
    minutes: (OFFERED_DURATIONS as readonly number[]).includes(minutes) ? minutes : EXAMPLE.minutes,
    station: isStation(station) ? station : EXAMPLE.station,
  };
}

/** The address for a storm, or null while the depth is not a number. */
export function writeStorm({ depth, minutes, station }: Storm): string | null {
  const read = readDepth(depth);
  if (!read.ok) return null;
  return `?${new URLSearchParams({ mm: String(read.mm), min: String(minutes), station })}`;
}
