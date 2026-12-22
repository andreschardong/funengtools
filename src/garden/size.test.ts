import { describe, expect, it } from 'vitest';
import data from '../data/stations.json';
import published from '../shared/fixtures/eccc-amounts.json';
import { LONGEST, SHORTEST, gapAt } from '../shared/lengths';
import { parseStations } from '../shared/stations';
import type { Station } from '../shared/stations';
import { momentAt, sidesOf } from './garden';
import {
  hoursToSoak, needFor, needsFor, rainOf, rangeFor, sizeFor, spillFor,
} from './size';
import type { Dip, Rain, Roof } from './size';

const stations = parseStations(data);
const stationOf = (id: string): Station => stations.find((station) => station.id === id) as Station;
const toronto = stationOf('6158355');
const roof: Roof = { area: 120, barrels: 200 };
const LOAM: Dip = { depth: 150, soak: 15 };

/** The same rain in small steps: each drop off the roof goes into the barrels until they are full, and then into the garden. */
function simulate(rain: Rain, { area, barrels }: Roof, { depth: room, soak }: Dip, garden: number, until = rain.minutes): { most: number; depth: number; barrels: number; over: number } {
  const STEPS = 40_000;
  const count = Math.round((STEPS * until) / rain.minutes);
  let [free, depth, most, over] = [barrels, 0, 0, 0];
  for (let i = 0; i < count; i += 1) {
    const off = (area * rain.depth) / STEPS;
    const caught = Math.min(off, free);
    free -= caught;
    depth = Math.max(0, depth + rain.depth / STEPS + (off - caught) / garden - (soak * rain.minutes) / 60 / STEPS);
    most = Math.max(most, depth);
    if (depth > room) {
      over += (depth - room) * garden;
      depth = room;
    }
  }
  return {
    most, depth, barrels: barrels - free, over,
  };
}

/** The same garden with walls that have no end, to see how high the water would get. */
const deepened = (dip: Dip): Dip => ({ ...dip, depth: Infinity });

const CASES: [string, Roof, Dip, string, number][] = [
  ['the example', roof, LOAM, '6158355', 2],
  ['soil that is faster than the rain, with many barrels', { area: 80, barrels: 2000 }, { depth: 100, soak: 60 }, '6158355', 5],
  ['sand without a barrel', { area: 120, barrels: 0 }, { depth: 200, soak: 210 }, '1012710', 25],
  ['clay in a wet place', { area: 200, barrels: 600 }, { depth: 300, soak: 3.3 }, '1014820', 2],
  ['a shallow dip in a rare storm', { area: 60, barrels: 400 }, { depth: 80, soak: 25 }, '1016941', 100],
];

describe('the size for one rain', () => {
  it.each(CASES)('is full to the brim when that rain stops: %s', (_, house, dip, id, years) => {
    const { rain, area } = needFor(house, dip, stationOf(id), years);
    expect(area).toBeGreaterThan(0);
    expect(area).toBeLessThan(Infinity);
    expect(simulate(rain, house, deepened(dip), area).most).toBeCloseTo(dip.depth, 1);
    expect(simulate(rain, house, dip, area).over).toBeLessThan(area * 0.05);
    // A tenth less garden would run over.
    expect(simulate(rain, house, deepened(dip), area * 0.9).most).toBeGreaterThan(dip.depth * 1.05);
  });

  it.each(CASES)('holds rain of every other length too: %s', (_, house, dip, id, years) => {
    const station = stationOf(id);
    const { area } = needFor(house, dip, station, years);
    for (const minutes of [10, 15, 30, 60, 120, 360, 720, 1440]) expect(simulate(rainOf(station, minutes, years), house, deepened(dip), area).most).toBeLessThan(dip.depth + 0.05);
  });

  it('is the guide’s formula, with the garden’s own rain on top', () => {
    // The guide: i × D × the roof ÷ (depth + soak × D). A garden also has to hold what falls on it, and 1/area = 1/guide - 1/roof.
    for (const minutes of [10, 45, 170, 900]) {
      const rain = rainOf(toronto, minutes, 10);
      const guide = (rain.depth * 120) / (150 + (15 * minutes) / 60);
      const { area } = sizeFor(rain, { area: 120, barrels: 0 }, LOAM);
      expect(1 / area).toBeCloseTo(1 / guide - 1 / 120, 10);
      expect(area).toBeGreaterThan(guide);
    }
  });

  it('is none where the barrels hold it, and has no end where the garden’s own rain fills it', () => {
    const rain = { minutes: 60, depth: 20 };
    expect(sizeFor(rain, { area: 50, barrels: 1000 }, LOAM)).toMatchObject({ kept: 1000, full: 60, area: 0 });
    expect(sizeFor(rain, { area: 51, barrels: 1000 }, LOAM).area).toBeGreaterThan(0);
    expect(sizeFor({ minutes: 60, depth: 80 }, roof, { depth: 60, soak: 15 }).area).toBe(Infinity);
    expect(sizeFor({ minutes: 60, depth: 0 }, roof, LOAM).area).toBe(0);
  });
});

describe('the rain that needs the most garden', () => {
  it.each(CASES)('is found among all lengths of rain: %s', (_, house, dip, id, years) => {
    const station = stationOf(id);
    let [most, length] = [0, 0];
    for (let minutes = SHORTEST; minutes <= LONGEST; minutes += 1) {
      const { area } = sizeFor(rainOf(station, minutes, years), house, dip);
      if (area > most) [most, length] = [area, minutes];
    }
    const need = needFor(house, dip, station, years);
    expect(need.rain.minutes).toBe(length);
    expect(need.area).toBe(most);
  });

  it('is what the page says for the example', () => {
    const { rain, shed, full, area } = needFor(roof, LOAM, toronto, 2);
    expect([rain.minutes, Math.round(rain.depth), Math.round(shed / 10) * 10, Math.round(full), Math.round(area)]).toEqual([170, 30, 3600, 9, 21]);
    expect(hoursToSoak(LOAM)).toBe(10);
    // ECCC's own table for the 2-hour rain around it, in mm: 2 years is its first column.
    const hours2 = (published as unknown as Record<string, number[][]>)['6158355']?.[5]?.[0] as number;
    expect(rainOf(toronto, 120, 2).depth).toBeCloseTo(hours2, 0);
  });

  it('is the longest one where the barrels hold them all', () => {
    const need = needFor({ area: 10, barrels: 1000 }, LOAM, toronto, 2);
    expect(need.area).toBe(0);
    expect(need.rain.minutes).toBe(LONGEST);
    expect(need.shed).toBeLessThan(1000);
  });
});

describe('what changes the garden', () => {
  const area = (house: Partial<Roof> = {}, dip: Partial<Dip> = {}, years = 2): number => needFor({ ...roof, ...house }, { ...LOAM, ...dip }, toronto, years).area;

  it('grows with the storm and the roof, and shrinks with barrels, depth and faster soil', () => {
    const sizes = needsFor(roof, LOAM, toronto).map(({ size }) => size.area);
    expect(sizes).toHaveLength(7);
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    expect(area({ area: 240, barrels: 400 })).toBeCloseTo(2 * area(), 6);
    expect(area({ barrels: 0 })).toBeGreaterThan(area());
    expect(area({ barrels: 1000 })).toBeLessThan(area());
    expect(area({}, { depth: 200 })).toBeLessThan(area());
    expect(area({}, { soak: 60 })).toBeLessThan(area());
  });

  it('has the answer between the ends of ECCC’s confidence limits', () => {
    const [low, high] = rangeFor(roof, LOAM, toronto, 2);
    expect(low).toBeLessThan(area());
    expect(high).toBeGreaterThan(area());
  });
});

describe('what runs over', () => {
  it('is nothing in the storm that it is made for, and what a simulation spills in a rarer one', () => {
    const { area } = needFor(roof, LOAM, toronto, 2);
    expect(spillFor(area, roof, LOAM, toronto, 2).spill).toBeCloseTo(0, 6);
    const { spill, shed } = spillFor(area, roof, LOAM, toronto, 100);
    expect(spill).toBeGreaterThan(0);
    expect(spill).toBeLessThan(shed + area * 100);
    let most = 0;
    for (const minutes of [60, 90, 120, 150, 180, 210, 240, 300, 360]) most = Math.max(most, simulate(rainOf(toronto, minutes, 100), roof, LOAM, area).over);
    expect(most / spill).toBeGreaterThan(0.99);
    expect(most / spill).toBeLessThan(1.001);
  });
});

describe('the water while the storm is played', () => {
  it.each(CASES)('is where a simulation has it: %s', (_, house, dip, id, years) => {
    const size = needFor(house, dip, stationOf(id), years);
    for (const share of [0.02, 0.2, 0.5, 0.8, 1]) {
      const minutes = share * size.rain.minutes;
      const step = simulate(size.rain, house, dip, size.area, minutes);
      const moment = momentAt(size, dip, minutes);
      expect(Math.abs(moment.barrels - step.barrels)).toBeLessThan(Math.max(0.5, house.barrels * 0.002));
      expect(Math.abs(moment.depth - step.depth)).toBeLessThan(0.2);
    }
  });

  it('is gone when the soil has had its hours', () => {
    const size = needFor(roof, LOAM, toronto, 2);
    const end = size.rain.minutes + hoursToSoak(LOAM) * 60;
    expect(momentAt(size, LOAM, size.rain.minutes).depth).toBeCloseTo(150, 6);
    expect(momentAt(size, LOAM, (size.rain.minutes + end) / 2).depth).toBeCloseTo(75, 6);
    expect(momentAt(size, LOAM, end)).toEqual({ barrels: 200, depth: 0 });
  });

  it('stays in the barrels, or fills the garden with its own rain', () => {
    const dry = needFor({ area: 10, barrels: 1000 }, LOAM, toronto, 2);
    expect(momentAt(dry, LOAM, dry.rain.minutes)).toEqual({ barrels: dry.shed, depth: 0 });
    const small: Dip = { depth: 50, soak: 3.3 };
    const drowned = needFor({ area: 120, barrels: 0 }, small, stationOf('10551R8'), 200);
    expect(drowned.area).toBe(Infinity);
    expect(momentAt(drowned, small, drowned.rain.minutes).depth).toBeCloseTo(50, 6);
  });
});

it('gives a square garden gentle edges', () => {
  const { bottom, edge, rim } = sidesOf(25, LOAM);
  expect([bottom, edge, rim].map((side) => Number(side.toFixed(6)))).toEqual([5, 0.45, 5.9]);
});

it('has an answer at every station with data for all durations', () => {
  const complete = stations.filter((station) => gapAt(station) === null);
  for (const station of complete) {
    const { area } = needFor(roof, LOAM, station, 2);
    expect(area).toBeGreaterThan(2);
    expect(area).toBeLessThan(120);
  }
});
