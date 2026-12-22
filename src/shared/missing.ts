import { h } from './dom';
import type { Child } from './dom';
import { DURATIONS, curveFor } from './idf';
import { labelOf, nearestStation } from './stations';
import type { Station } from './stations';
import { durationName, kilometres } from './words';

/** For a station without data for a duration: what it does have, and the closest station that can answer. */
export function whatIsMissing({
  station, minutes, stations, otherwise, isUsable = (other) => curveFor(other.fits, minutes) !== null, onUse,
}: {
  station: Station;
  minutes: number;
  stations: readonly Station[];
  /** What else the visitor can do, if anything: "choose another duration" */
  otherwise?: string;
  /** Whether another station can answer, for a tool that needs more than this one duration. */
  isUsable?: (station: Station) => boolean;
  onUse: (station: Station) => void;
}): Child[] {
  const has = DURATIONS.filter((duration) => curveFor(station.fits, duration));
  const shortest = has[0];
  const all = has.length === DURATIONS.filter((duration) => duration >= (shortest ?? 0)).length;
  const coverage = shortest !== undefined && all && shortest > minutes
    ? `ECCC’s analysis there starts at ${durationName(shortest)}. `
    : 'ECCC’s analysis there skips this duration. ';
  const next = nearestStation(stations, station, isUsable);
  if (!next) return [coverage];
  const button = h('button', { type: 'button', class: 'text-button' }, `Use ${labelOf(next.station)}`);
  button.addEventListener('click', () => onUse(next.station));
  return [coverage, button, ` instead, ${kilometres(next.km)} away${otherwise ? `, or ${otherwise}` : ''}.`];
}
