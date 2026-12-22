import { describe, expect, it } from 'vitest';
import { historyOf, shareAt } from './history';
import { quickVolume } from './need';
import {
  holeFor, minutesToEmpty, throughHole,
} from './outlet';
import { filling, roomFor, volumeOf } from './storage';
import type { Room, Shape } from './storage';

const POND: Shape = { depth: 1.5, slope: 4, length: 3, steady: false };
const TANK: Shape = { depth: 1.5, slope: 0, length: 3, steady: false };
const LOT: Shape = { depth: 0.25, slope: 0, length: 1, steady: true };

/** How full a room gets, by following the water in small steps of time instead of slices of depth. */
function simulate(inflow: number, release: number, minutes: number, shape: Shape, room: Room): number {
  const depthOf = (volume: number): number => {
    let [low, high] = [0, room.depth * 3];
    for (let i = 0; i < 50; i += 1) {
      const middle = (low + high) / 2;
      if (volumeOf({ ...shape, depth: middle }, room.bottom) < volume) low = middle;
      else high = middle;
    }
    return low;
  };
  const steps = 4000;
  const seconds = (minutes * 60) / steps;
  const change = (volume: number): number => (inflow - (shape.steady ? release : release * Math.sqrt(depthOf(volume) / room.depth))) / 1000;
  let volume = 0;
  for (let i = 0; i < steps; i += 1) volume += change(volume + (change(volume) * seconds) / 2) * seconds;
  return volume / room.volume;
}

describe('the time to fill', () => {
  it('is the integral it says, for small and large releases', () => {
    for (const m of [1, 3, 5]) {
      for (const r of [0, 0.001, 0.1, 0.499999, 0.5, 0.9, 0.999]) {
        // Simpson's rule, on slices that get thinner towards u = 1, where the integrand is steep.
        const n = 20_000;
        const at = (s: number): number => {
          const u = 1 - (1 - s) ** 3;
          return ((u ** m) / (1 - r * u)) * 3 * (1 - s) ** 2;
        };
        let sum = at(0) + at(1);
        for (let i = 1; i < n; i += 1) sum += (i % 2 ? 4 : 2) * at(i / n);
        expect(filling(m, r) / (sum / (3 * n)), `${m} ${r}`).toBeCloseTo(1, 7);
      }
    }
  });
});

describe('the room for a storm', () => {
  it('is just full when the rain stops', () => {
    for (const shape of [POND, TANK, LOT, { ...POND, slope: 3, length: 1 }]) {
      for (const [inflow, release, minutes] of [[726, 261.4, 53], [50, 48, 600], [3000, 5, 10], [44, 20, 1440]] as const) {
        const room = roomFor(inflow, release, minutes, shape);
        expect(simulate(inflow, release, minutes, shape, room), `${JSON.stringify(shape)} ${inflow} ${release} ${minutes}`).toBeCloseTo(1, 3);
        expect(room.depth).toBeLessThanOrEqual(shape.depth);
      }
    }
  });

  it('has a formula of its own when the walls are straight', () => {
    for (const [inflow, release] of [[100, 60], [100, 99], [100, 3]] as const) {
      const r = release / inflow;
      const { volume, bottom } = roomFor(inflow, release, 40, TANK);
      expect(volume).toBeCloseTo((inflow * 40 * 60 * r ** 2) / 2000 / (-Math.log(1 - r) - r), 6);
      expect(volume).toBeCloseTo(3 * bottom ** 2 * 1.5, 6);
    }
  });

  it('is what the quick rule says on a parking lot, and more everywhere else', () => {
    const quick = quickVolume(726, 261.4, 53);
    expect(roomFor(726, 261.4, 53, LOT).volume).toBeCloseTo(quick, 6);
    expect(roomFor(726, 261.4, 53, POND).volume).toBeGreaterThan(quick * 1.05);
    expect(roomFor(726, 261.4, 53, TANK).volume).toBeGreaterThan(roomFor(726, 261.4, 53, POND).volume);
    // Never as much as when half of the release counts, which is Ottawa's rule for tanks.
    expect(roomFor(726, 261.4, 53, TANK).volume).toBeLessThan(quickVolume(726, 261.4 / 2, 53));
  });

  it('comes to a point before it is deep, where little water meets gentle sides', () => {
    const small = roomFor(60, 20, 20, POND);
    expect(small.bottom).toBe(0);
    expect(small.depth).toBeLessThan(1.5);
    expect(small.volume).toBeCloseTo((4 / 3) * 16 * small.depth ** 3, 9);
    expect(simulate(60, 20, 20, POND, small)).toBeCloseTo(1, 3);
    // The same just above and below the size where it gets a flat bottom.
    const volumes = Array.from({ length: 40 }, (_, i) => roomFor(60 + i * 5, 20, 20, POND).volume);
    for (let i = 1; i < volumes.length; i += 1) expect((volumes[i] as number) / (volumes[i - 1] as number)).toBeGreaterThan(1);
  });
});

describe('the quick rule', () => {
  it('gives the numbers of stormwater reports filed with the City of Ottawa', () => {
    // Site plan application D07-12-24-0138, table for the 5-year storm: 36.6 L/s may leave.
    expect(quickVolume(103.8, 36.6, 10)).toBeCloseTo(40.3, 1);
    expect(quickVolume(70, 36.6, 20)).toBeCloseTo(40.1, 1);
    expect(quickVolume(53.7, 36.6, 30)).toBeCloseTo(30.8, 1);
    // Site plan application D07-12-19-0145, table 7-7: the 5-year storm, and the 100-year storm.
    expect(quickVolume(49.68, 28.07, 10)).toBeCloseTo(12.967, 2);
    expect(quickVolume(98.67, 60.07, 10)).toBeCloseTo(23.163, 2);
    expect(quickVolume(66.29, 60.07, 20)).toBeCloseTo(7.46, 2);
    // Where less comes in than may leave, nothing has to wait.
    expect(quickVolume(25.7, 28.07, 30)).toBe(0);
  });
});

describe('the outlet', () => {
  it('lets out what it was made for', () => {
    // 0.6 of the area times the speed that water gets from falling 1.5 m.
    expect(throughHole(100, 1.5)).toBeCloseTo(0.6 * Math.PI * 0.05 ** 2 * Math.sqrt(2 * 9.81 * 1.5) * 1000, 9);
    expect(throughHole(holeFor(261.4, 1.5), 1.5)).toBeCloseTo(261.4, 9);
    expect(holeFor(261.4, 1.5)).toBeCloseTo(319.8, 1);
  });

  it('empties a tank in the time that Ontario’s manual gives', () => {
    // Equation 4.10: t = 2 A (√h1 - √h2) / (C A0 √2g), from full to empty.
    const room = roomFor(300, 40, 60, TANK);
    const hole = holeFor(40, 1.5) / 1000;
    const seconds = (2 * 3 * room.bottom ** 2 * Math.sqrt(1.5)) / (0.6 * (Math.PI / 4) * hole ** 2 * Math.sqrt(2 * 9.81));
    expect(minutesToEmpty(room, TANK, 40)).toBeCloseTo(seconds / 60, 6);
  });

  it('empties a parking lot at its full rate', () => {
    expect(minutesToEmpty(roomFor(300, 40, 60, LOT), LOT, 40)).toBeCloseTo((300 - 40) * 60 / 40, 9);
  });
});

describe('the water from the first drop to the last', () => {
  it('is highest when the rain stops, and gone when it should be', () => {
    for (const shape of [POND, TANK, LOT]) {
      for (const [inflow, release, minutes] of [[726, 261.4, 53], [60, 20, 20], [44, 20, 1440]] as const) {
        const room = roomFor(inflow, release, minutes, shape);
        const { filling: up, emptying: down } = historyOf(room, shape, inflow, release);
        expect((up.at(-1)?.minutes ?? 0) / minutes).toBeCloseTo(1, 2);
        expect(up.at(-1)?.share).toBe(1);
        expect(((down.at(-1)?.minutes ?? 0) - (down[0]?.minutes ?? 0)) / minutesToEmpty(room, shape, release)).toBeCloseTo(1, 2);
        expect(down.at(-1)?.share).toBe(0);
        for (const [levels, way] of [[up, 1], [down, -1]] as const) {
          for (let i = 1; i < levels.length; i += 1) {
            expect((levels[i]?.minutes ?? 0) - (levels[i - 1]?.minutes ?? 0)).toBeGreaterThan(0);
            expect(way * ((levels[i]?.share ?? 0) - (levels[i - 1]?.share ?? 0))).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it('can be read at any minute', () => {
    const levels = [{ minutes: 0, share: 0 }, { minutes: 10, share: 0.5 }, { minutes: 30, share: 1 }];
    expect([0, 5, 10, 20, 30, 40].map((minutes) => shareAt(levels, minutes))).toEqual([0, 0.25, 0.5, 0.75, 1, 1]);
  });
});
