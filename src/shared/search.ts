// Finding a station or a town by typing part of its name.
import { labelOf, nearestStation } from './stations';
import type { Nearest, Place, Station } from './stations';
import { PROVINCES } from './words';

/** Lower case, no accents, no apostrophes, single spaces: "St. John's" -> "st johns" */
export const fold = (text: string): string => text
  .normalize('NFD')
  .replace(/\p{M}/gu, '')
  .toLowerCase()
  .replace(/['’.]/g, '')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

/** The ways a name may be typed: as written, with Saint shortened to St, and with St written out. */
function spellings(name: string): string[] {
  const folded = fold(name);
  return [...new Set([
    folded,
    folded.replace(/\bsainte\b/g, 'ste').replace(/\bsaint\b/g, 'st'),
    folded.replace(/\bste\b/g, 'sainte').replace(/\bst\b/g, 'saint'),
  ])];
}

/** Without spaces, "val d or" and "Val-d'Or" are the same. */
const joined = (folded: string): string => folded.replaceAll(' ', '');

/** One spelling of a name, taken apart once so that typing stays quick. */
interface Spelling {
  text: string;
  words: string[];
  joined: string;
  /** With the province code, which the page shows after the name. */
  labelled: string;
}

interface Entry<T> {
  place: T;
  names: Spelling[];
  /** Words that match but say less than the name: the province and the climate ID. */
  other: string[];
  /** Breaks ties: larger comes first. */
  weight: number;
}

function entryFor<T extends Place>(place: T, weight: number, id = ''): Entry<T> {
  const province = `${place.province} ${PROVINCES[place.province] ?? ''} ${id}`;
  const names = spellings(place.name).map((text) => ({
    text, words: text.split(' '), joined: joined(text), labelled: `${text} ${fold(place.province)}`,
  }));
  return {
    place, names, other: fold(province).split(' '), weight,
  };
}

const starts = (words: readonly string[], word: string): boolean => words.some((candidate) => candidate.startsWith(word));

/** 0 for no match. The whole name scores highest, then its start, then the start of its words, then the province. */
function scoreOf(names: readonly Spelling[], other: readonly string[], query: string, typed: readonly string[], typedJoined: string): number {
  let best = 0;
  for (const name of names) {
    if (name.text === query || name.labelled === query) return 100;
    if (name.text.startsWith(query)) best = Math.max(best, 90);
    else if (name.joined.startsWith(typedJoined)) best = Math.max(best, 80);
    else if (best < 70) {
      const inName = typed.filter((word) => starts(name.words, word)).length;
      if (inName === typed.length) best = 70;
      else if (typed.every((word) => starts(name.words, word) || starts(other, word))) best = Math.max(best, inName > 0 ? 60 : 30);
      else if (query.length >= 3 && name.text.includes(query)) best = Math.max(best, 20);
    }
  }
  return best;
}

function rank<T extends Place>(entries: readonly Entry<T>[], query: string, atLeast: number): T[] {
  const typed = query.split(' ');
  const typedJoined = joined(query);
  return entries
    .map((entry) => ({ entry, score: scoreOf(entry.names, entry.other, query, typed, typedJoined) }))
    .filter(({ score }) => score >= atLeast)
    .sort((a, b) => b.score - a.score || b.entry.weight - a.entry.weight || labelOf(a.entry.place).localeCompare(labelOf(b.entry.place), 'en'))
    .map(({ entry }) => entry.place);
}

export type Match<S extends Place = Station> =
  | { kind: 'station'; station: S }
  | { kind: 'town'; town: Place; nearest: Nearest<S> };

const MOST_STATIONS = 8;
const MOST_TOWNS = 3;

export interface PlaceSearch<S extends Place = Station> {
  /** `accept` says which stations a town may lead to. */
  find: (text: string, accept?: (station: S) => boolean) => Match<S>[];
  /** Towns arrive later than stations, so the page does not wait for them. */
  addTowns: (towns: readonly Place[]) => void;
}

/** Of stations that fit what was typed equally well, the one with the largest `weightOf` comes first. */
export function createPlaceSearch<S extends Place & { id: string }>(stations: readonly S[], weightOf: (station: S) => number): PlaceSearch<S> {
  const stationEntries = stations.map((station) => entryFor(station, weightOf(station), station.id));
  let townEntries: Entry<Place>[] = [];
  return {
    addTowns(towns) {
      townEntries = towns.map((town, i) => entryFor(town, -i));
    },
    find(text, accept) {
      const query = fold(text);
      if (!query) return [];
      const found = rank(stationEntries, query, 1).slice(0, MOST_STATIONS);
      const matches: Match<S>[] = found.map((station) => ({ kind: 'station', station }));
      // A town is only another way to reach its closest station, so it is left out when that station is already listed.
      let towns = 0;
      for (const town of rank(townEntries, query, 60)) {
        if (towns === MOST_TOWNS) break;
        const nearest = nearestStation(stations, town, accept);
        if (!nearest || found.includes(nearest.station)) continue;
        matches.push({ kind: 'town', town, nearest });
        towns += 1;
      }
      return matches;
    },
  };
}
