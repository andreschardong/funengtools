import { describe, expect, it } from 'vitest';
import data from '../data/stations.json';
import published from '../shared/fixtures/eccc-amounts.json';
import { PERIODS, curveFor } from '../shared/idf';
import type { DepthCurve } from '../shared/idf';
import { parseStations } from '../shared/stations';
import type { Station } from '../shared/stations';
import { HOLDINGS, deepestPuddle, footprintOf } from './kinds';
import type { Kind } from './kinds';
import {
  LONGEST, SHORTEST, gapAt, needFor, needsFor, quickVolume, rainOf, rangeFor, releaseFor, roomIn,
} from './need';
import type { Release, Site } from './need';
import { volumeOf } from './storage';
import type { Shape } from './storage';

const stations = parseStations(data);
const stationOf = (id: string): Station => stations.find((station) => station.id === id) as Station;
const toronto = stationOf('6158355');
const site: Site = { hectares: 5, coefficient: 0.68, raise: true };
const shapeOf = (kind: Kind, depth: number): Shape => ({ ...HOLDINGS[kind].shape, depth });
const POND = shapeOf('pond', 1.5);
const curveOf = (station: Station, minutes: number): DepthCurve => curveFor(station.fits, minutes) as DepthCurve;

describe('what may leave', () => {
  const curve = curveOf(toronto, SHORTEST);
  // ECCC's own table for 10 minutes, in mm. A field sends off a quarter of it, and one millimetre an hour on a hectare is 1/0.36 L/s.
  const tenMinutes = (published as unknown as Record<string, number[][]>)['6158355']?.[1] as number[];
  const byHand = (depth: number, coefficient: number): number => (coefficient * depth * 6 * 5) / 0.36;

  it('is what a field sent off by ECCC’s table', () => {
    expect(releaseFor({ kind: 'field2' }, 5, 100, curve)).toBeCloseTo(byHand(tenMinutes[0] as number, 0.25), 0);
    expect(releaseFor({ kind: 'field2' }, 5, 5, curve)).toBe(releaseFor({ kind: 'field2' }, 5, 100, curve));
  });

  it('grows with the storm when the rule is the same storm, and so does the share that runs off', () => {
    expect(releaseFor({ kind: 'field' }, 5, 2, curve)).toBe(releaseFor({ kind: 'field2' }, 5, 100, curve));
    expect(releaseFor({ kind: 'field' }, 5, 10, curve)).toBeCloseTo(byHand(tenMinutes[2] as number, 0.25), 0);
    // A quarter more for the 100-year storm.
    expect(releaseFor({ kind: 'field' }, 5, 100, curve)).toBeCloseTo(byHand(tenMinutes[5] as number, 0.3125), 0);
  });

  it('is what the visitor sets', () => {
    expect(releaseFor({ kind: 'flow', flow: 42 }, 5, 100, curve)).toBe(42);
    expect(releaseFor({ kind: 'rate', flow: 42 }, 5, 100, curve)).toBe(210);
  });
});

describe('the rain that needs the most room', () => {
  const FIELD2: Release = { kind: 'field2' };
  const cases: [string, Kind, number, Site, Release, number][] = [
    ['6158355', 'pond', 1.5, site, FIELD2, 100],
    ['6158355', 'lot', 0.25, { ...site, hectares: 0.5, coefficient: 0.88 }, FIELD2, 100],
    ['1012710', 'tank', 2, site, { kind: 'rate', flow: 5 }, 25],
    ['1014820', 'pond', 3, { ...site, coefficient: 0.4 }, { kind: 'field' }, 200],
    ['1016941', 'tank', 1.2, site, { kind: 'flow', flow: 12 }, 2],
  ];

  it.each(cases)('is found among all lengths of rain: %s, %s %d m deep', (id, kind, depth, place, release, years) => {
    const station = stationOf(id);
    const shape = shapeOf(kind, depth);
    const need = needFor(place, station, years, release, shape);
    // Every minute from the shortest to the longest, without the shortcut.
    let [most, length] = [0, 0];
    for (let minutes = SHORTEST; minutes <= LONGEST; minutes += 1) {
      const rain = rainOf(curveOf(station, minutes), minutes, years, { hectares: place.hectares, coefficient: need.coefficient });
      const volume = roomIn(rain, need.release, shape)?.volume ?? 0;
      if (volume > most) [most, length] = [volume, minutes];
    }
    expect(most).toBeGreaterThan(0);
    expect(need.worst?.rain.minutes).toBe(length);
    expect(need.worst?.room.volume).toBeCloseTo(most, 6);
  });

  it('is what the page says for the example', () => {
    const need = needFor(site, toronto, 100, FIELD2, POND);
    expect(need.worst?.rain.minutes).toBe(53);
    expect(need.worst?.room.volume).toBeCloseTo(1694, 0);
    expect(need.coefficient).toBeCloseTo(0.85, 10);
    expect(need.peak / need.release).toBeCloseTo(7.4, 1);
  });

  it('needs more room than the quick rule says, and less than the rule that counts half of the release', () => {
    // Ottawa counts with half of the release for storage under the ground.
    for (const years of PERIODS) {
      const { worst, release, coefficient } = needFor(site, toronto, years, FIELD2, POND);
      const byRule = (out: number): number => Math.max(...Array.from({ length: LONGEST - SHORTEST + 1 }, (_, i) => {
        const minutes = SHORTEST + i;
        return quickVolume(rainOf(curveOf(toronto, minutes), minutes, years, { hectares: 5, coefficient }).inflow, out, minutes);
      }));
      expect(worst?.room.volume).toBeGreaterThan(byRule(release));
      expect(worst?.room.volume).toBeLessThan(byRule(release / 2));
    }
  });

  it('needs no room when all of it may leave', () => {
    const park = needFor({ hectares: 5, coefficient: 0.18, raise: true }, toronto, 2, { kind: 'field' }, POND);
    expect(park.worst).toBeNull();
    expect(park.peak).toBeLessThan(park.release);
  });

  it('grows with the storm', () => {
    const rooms = needsFor(site, toronto, FIELD2, POND).map(({ worst }) => worst?.room.volume as number);
    expect(rooms).toHaveLength(PERIODS.length);
    expect(rooms).toEqual([...rooms].sort((a, b) => a - b));
  });
});

describe('how far off it may be', () => {
  it('has the answer between its ends', () => {
    const [low, high] = rangeFor(site, toronto, 100, { kind: 'field2' }, POND);
    const { worst } = needFor(site, toronto, 100, { kind: 'field2' }, POND);
    expect(low).toBeLessThan(worst?.room.volume as number);
    expect(high).toBeGreaterThan(worst?.room.volume as number);
  });

  it('starts at nothing when the least rain could all leave', () => {
    const [low, high] = rangeFor({ hectares: 5, coefficient: 0.26, raise: true }, toronto, 2, { kind: 'field2' }, POND);
    expect(low).toBe(0);
    expect(high).toBeGreaterThan(0);
  });
});

describe('the data it needs', () => {
  it('is every duration from 10 minutes to a day, but not 5 minutes', () => {
    const fit = [1, 1, 30] as unknown as Station['fits'][number];
    const all = Array.from({ length: 9 }, () => fit);
    const without = (missing: number): Station['fits'] => all.map((f, i) => (i === missing ? null : f)) as Station['fits'];
    expect(gapAt({ fits: all as Station['fits'] })).toBeNull();
    expect(gapAt({ fits: without(0) })).toBeNull();
    expect(gapAt({ fits: without(1) })).toBe(10);
    expect(gapAt({ fits: without(5) })).toBe(120);
    expect(gapAt({ fits: without(8) })).toBe(1440);
  });

  it('is there at most stations', () => {
    const complete = stations.filter((station) => gapAt(station) === null);
    expect(complete.length).toBe(686);
    // Every one of them has a curve for every minute that is tried.
    for (const station of complete) for (const minutes of [10, 11, 59, 61, 700, 1440]) expect(curveFor(station.fits, minutes)).not.toBeNull();
  });
});

describe('the ground it takes', () => {
  const room = needFor(site, toronto, 100, { kind: 'field2' }, POND).worst?.room;

  it('holds the volume in a pond', () => {
    const { width, length, area } = footprintOf('pond', room as NonNullable<typeof room>);
    const { bottom, depth, volume } = room as NonNullable<typeof room>;
    expect(width).toBeCloseTo(bottom + 8 * depth, 10);
    expect(length).toBeCloseTo(3 * bottom + 8 * depth, 10);
    // Slices of a millimetre, added up.
    let sum = 0;
    for (let h = 0.0005; h < depth; h += 0.001) sum += (bottom + 8 * h) * (3 * bottom + 8 * h) * 0.001;
    expect(sum).toBeCloseTo(volume, 0);
    expect(volumeOf(POND, bottom)).toBeCloseTo(volume, 6);
    // The dry edge is 0.3 m up a slope of 4 to 1, so 1.2 m more on each side.
    expect(area).toBeCloseTo((width + 2.4) * (length + 2.4), 8);
  });

  it('holds the volume in a tank and in puddles', () => {
    const tank = footprintOf('tank', { volume: 200, depth: 2, bottom: 10 });
    expect([tank.width, tank.length, tank.count]).toEqual([10, 10, 1]);
    // 25 cm deep on a slope of 2 %: 12.5 m to each side. The puddle is a pyramid, which holds a third of its box.
    const lot = footprintOf('lot', { volume: 200, depth: 0.25, bottom: 0 });
    expect(lot.width).toBeCloseTo(25, 10);
    expect(lot.count * ((25 * 25 * 0.25) / 3)).toBeCloseTo(200, 8);
    // Three full ones and one with what is left, whose sides are as much shorter as its depth.
    const [left, side] = [200 - 3 * ((25 * 25 * 0.25) / 3), Math.sqrt(lot.area - 3 * 25 * 25)];
    expect((side ** 2 * (side * 0.01)) / 3).toBeCloseTo(left, 8);
  });
});

it('lets one small puddle be only as deep as its water', () => {
  // 25 cm deep a puddle holds 52.1 m³.
  expect(deepestPuddle(200, 0.25)).toBe(0.25);
  expect(deepestPuddle(52.1, 0.25)).toBeCloseTo(0.25, 3);
  const depth = deepestPuddle(20, 0.25);
  const { width, count, area } = footprintOf('lot', { volume: 20, depth, bottom: 0 });
  expect(count).toBeCloseTo(1, 10);
  expect((width ** 2 * depth) / 3).toBeCloseTo(20, 8);
  expect(area).toBeCloseTo(width ** 2, 6);
  // 2 cm down for each metre in.
  expect((width / 2) * 0.02).toBeCloseTo(depth, 10);
});

it('has a quick rule that is a rectangle', () => {
  // 100 L/s too much for an hour.
  expect(quickVolume(150, 50, 60)).toBe(360);
  expect(quickVolume(40, 50, 60)).toBe(0);
});
