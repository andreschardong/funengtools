// The place in a tool's sentence: a field that finds stations and towns, a button for the visitor's own location, and
// a note under them. The page has them as #station with its #station-list, #locate and #place-note.
import { createCombobox } from './combobox';
import type { Suggestion } from './combobox';
import { byId } from './dom';
import { createPlaceSearch } from './search';
import {
  labelOf, nearestStation, parseTowns, recordLength,
} from './stations';
import type { Nearest, Station } from './stations';
import { PROVINCES, kilometres } from './words';

/** Beyond this the closest gauge says little about the place. */
const FAR_KM = 50;
const closestNote = (place: string, { km }: Nearest): string => (km > FAR_KM
  ? `The closest station to ${place} is ${kilometres(km)} away. Storms can be very different that far apart.`
  : `The closest station to ${place}, ${kilometres(km)} away.`);

export interface PlacePicker {
  /** Puts a station in the sentence, as if it had been chosen there. */
  pick: (station: Station) => void;
}

export function createPlacePicker({ stations, start, onPick }: {
  stations: readonly Station[];
  start: Station;
  onPick: (station: Station) => void;
}): PlacePicker {
  const note = byId('place-note');
  /** Counts the places asked for, so that a location that arrives late can tell that it is no longer wanted. */
  let requests = 0;

  function pick(station: Station, text = ''): void {
    requests += 1;
    field.show(labelOf(station));
    note.textContent = text;
    onPick(station);
  }

  const search = createPlaceSearch(stations, recordLength);
  let townsLoading: Promise<void> | null = null;
  const loadTowns = (): Promise<void> => {
    townsLoading ??= import('../data/towns.json').then((towns) => search.addTowns(parseTowns(towns.default)), () => {
      // Stations still work without towns; try again the next time the field is used.
      townsLoading = null;
    });
    return townsLoading;
  };

  const suggest = (text: string): Suggestion[] => search.find(text).map((match) => {
    if (match.kind === 'station') {
      const { station } = match;
      return {
        title: station.name, detail: `${PROVINCES[station.province]}, ${recordLength(station)} years of data`, pick: () => pick(station),
      };
    }
    const { town, nearest } = match;
    return {
      title: town.name,
      detail: `${PROVINCES[town.province]}, ${kilometres(nearest.km)} from ${nearest.station.name}`,
      pick: () => pick(nearest.station, closestNote(labelOf(town), nearest)),
    };
  });
  const field = createCombobox({
    input: byId<HTMLInputElement>('station'),
    list: byId('station-list'),
    suggest,
    onOpen: loadTowns,
    onType: () => {
      requests += 1;
      note.textContent = '';
    },
  });
  field.show(labelOf(start));

  const locate = byId<HTMLButtonElement>('locate');
  locate.hidden = !('geolocation' in navigator);
  locate.addEventListener('click', () => {
    note.textContent = 'Finding the closest station…';
    requests += 1;
    const request = requests;
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (request !== requests) return;
      const nearest = nearestStation(stations, { lat: coords.latitude, lon: coords.longitude });
      if (nearest) pick(nearest.station, closestNote('you', nearest));
    }, ({ code, PERMISSION_DENIED }) => {
      if (request !== requests) return;
      note.textContent = code === PERMISSION_DENIED
        ? 'Your browser is keeping your location private. Type a town or station instead.'
        : 'Your location isn’t available right now. Type a town or station instead.';
    }, { timeout: 12_000, maximumAge: 600_000 });
  });

  return { pick: (station) => pick(station) };
}
