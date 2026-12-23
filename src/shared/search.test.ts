import { describe, expect, it } from 'vitest';
import data from '../data/stations.json';
import townRows from '../data/towns.json';
import { createPlaceSearch, fold } from './search';
import type { Match } from './search';
import {
  distanceKm, labelOf, nearestStation, parseStations, parseTowns, recordLength,
} from './stations';
import type { Station } from './stations';
import { PROVINCES } from './words';

const stations = parseStations(data);
const towns = parseTowns(townRows);
const search = createPlaceSearch(stations, recordLength);
search.addTowns(towns);

const said = (match: Match): string => (match.kind === 'station'
  ? labelOf(match.station)
  : `${labelOf(match.town)} > ${labelOf(match.nearest.station)}`);
const find = (text: string): string[] => search.find(text).map(said);

describe('fold', () => {
  it.each([["St. John's A", 'st johns a'], ["Val-d'Or", 'val dor'], ['Montréal', 'montreal'], ['Hudson Bay (AUT)', 'hudson bay aut'], ['  Trois-Rivières ', 'trois rivieres']])('%s -> %s', (text, expected) => {
    expect(fold(text)).toBe(expected);
  });
});

describe('search', () => {
  it('puts the longest record first among names that start alike', () => {
    const found = find('toronto');
    expect(found[0]).toBe('Toronto City, ON');
    expect(found.length).toBeLessThanOrEqual(11);
    expect(found.every((name) => name.includes('Toronto'))).toBe(true);
  });

  it('finds a station by its full label, as the field shows it', () => {
    for (const station of stations) {
      const [first] = search.find(labelOf(station));
      expect(first?.kind === 'station' ? first.station.id : first, labelOf(station)).toBe(station.id);
    }
  });

  it.each([
    ['saint john', 'Saint John, NB'],
    ['st johns', "St John's A, NL"],
    ['saint johns', "St John's A, NL"],
    ["st. john's", "St John's A, NL"],
    ['val d or', "Val-d'Or, QC"],
    ['valdor', "Val-d'Or, QC"],
    ['cornwall', 'Cornwall, ON'],
    ['quebec jean', 'Quebec Jean Lesage Intl, QC'],
    ['montréal mirabel', 'Montreal Mirabel Intl A, QC'],
    ['6158355', 'Toronto City, ON'],
    ['quebec city', 'Québec City, QC > Quebec, QC'],
    ['Québec City, QC', 'Québec City, QC > Quebec, QC'],
    ['mcgee', undefined],
  ])('"%s" finds %s first', (text, expected) => {
    expect(find(text)[0]).toBe(expected);
  });

  it('matches while a word is still being typed', () => {
    for (const typed of ['s', 'sa', 'sai', 'sain', 'saint', 'saint j', 'saint jo']) expect(find(typed).length, typed).toBeGreaterThan(0);
  });

  it('leads from a town with no station to the closest one', () => {
    const [first] = search.find('mississauga');
    expect(first?.kind).toBe('town');
    if (first?.kind !== 'town') return;
    expect(labelOf(first.town)).toBe('Mississauga, ON');
    expect(first.nearest.km).toBeLessThan(20);
    expect(first.nearest).toEqual(nearestStation(stations, first.town));
  });

  it('leaves out a town whose closest station is already listed', () => {
    const matches = search.find('halifax');
    const listed = new Set(matches.flatMap((match) => (match.kind === 'station' ? [match.station.id] : [])));
    for (const match of matches) if (match.kind === 'town') expect(listed.has(match.nearest.station.id)).toBe(false);
  });

  it('lists a province by name or code', () => {
    expect(search.find('nunavut').every((match) => match.kind === 'station' && match.station.province === 'NU')).toBe(true);
    expect(find('yt').length).toBeGreaterThan(0);
  });

  it('finds nothing for nothing', () => {
    expect(search.find('')).toEqual([]);
    expect(search.find(' - ')).toEqual([]);
    expect(search.find('zzzz')).toEqual([]);
  });
});

describe('the data that ships', () => {
  it('has unique, readable station names', () => {
    expect(new Set(stations.map(labelOf)).size).toBe(stations.length);
    for (const { name } of stations) {
      expect(name).toMatch(/^[A-Z0-9][A-Za-z0-9 '().,-]*$/);
      expect(name).not.toMatch(/ {2}|\b[A-Z]{7,}\b| $/);
    }
  });

  it('has every station and town inside Canada and in a known province', () => {
    for (const place of [...stations, ...towns]) {
      expect(PROVINCES[place.province], labelOf(place)).toBeDefined();
      expect(place.lat, labelOf(place)).toBeGreaterThan(41.6);
      expect(place.lat, labelOf(place)).toBeLessThan(83.2);
      expect(place.lon, labelOf(place)).toBeGreaterThan(-141.1);
      expect(place.lon, labelOf(place)).toBeLessThan(-52.5);
    }
  });

  it('has 10 to 100 years of data behind every station', () => {
    for (const station of stations) {
      expect(recordLength(station)).toBeGreaterThanOrEqual(10);
      expect(recordLength(station)).toBeLessThanOrEqual(station.lastYear - station.firstYear + 1);
    }
  });

  it('refuses a file made for other durations', () => {
    expect(() => parseStations({ durations: [5, 10], stations: [] })).toThrow('other durations');
  });
});

describe('distance', () => {
  it('matches known distances between cities', () => {
    const toronto = { lat: 43.6532, lon: -79.3832 };
    const montreal = { lat: 45.5019, lon: -73.5674 };
    const vancouver = { lat: 49.2827, lon: -123.1207 };
    expect(distanceKm(toronto, montreal)).toBeCloseTo(504, -1);
    expect(distanceKm(toronto, vancouver) / 3359).toBeCloseTo(1, 2);
    expect(distanceKm(toronto, toronto)).toBe(0);
  });

  it('can skip stations that do not fit', () => {
    const toronto = stations.find((station) => station.id === '6158355') as Station;
    expect(nearestStation(stations, toronto)?.station).toBe(toronto);
    expect(nearestStation(stations, toronto, (station) => station !== toronto)?.km).toBeGreaterThan(0);
    expect(nearestStation(stations, toronto, () => false)).toBeNull();
  });
});
