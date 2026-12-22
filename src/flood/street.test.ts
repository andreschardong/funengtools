import { describe, expect, it } from 'vitest';
import {
  CROWN, DEEPEST, HOUSES, STREET, YARDS, standingDepth, streetFlow, waterFor,
} from './street';

describe('the street', () => {
  it('has its crown, front yards and houses at these heights', () => {
    expect([CROWN, YARDS, HOUSES].map((height) => Math.round(height * 1000) / 10)).toEqual([8.5, 26.5, 38.5]);
    expect(2 * (STREET.half + STREET.boulevard)).toBe(20);
  });
});

describe('water along a curb', () => {
  // FHWA, HEC-22, 4th edition (2024), example 5.1: a gutter on a 1% grade with a 2% cross slope and n = 0.016.
  it('carries what HEC-22 works out for one side of the street', () => {
    // "The gutter flow given a spread of 2.5 m is 0.040 m³/s."
    expect(streetFlow(2.5 * 0.02, 1) / 2).toBeCloseTo(40, 0);
    // "The spread given a flow rate of 0.051 m³/s is 2.7 m."
    expect(waterFor(2 * 51, 1)?.spread).toBeCloseTo(2.7, 1);
  });

  it('moves at the speed of formula 5.3 while it leaves the middle dry', () => {
    const water = waterFor(200, 1);
    // V = 2 × 0.376 ÷ n × Sx^0.67 × SL^0.5 × T^0.67
    expect(water?.speed).toBeCloseTo((0.752 / 0.016) * 0.02 ** 0.67 * 0.01 ** 0.5 * (water?.spread ?? 0) ** 0.67, 2);
  });

  it.each([0.3, 1, 6])('gives back its own flow at every depth on a %d%% slope', (slope) => {
    for (let centimetres = 0.5; centimetres < 100 * DEEPEST; centimetres += 0.5) {
      const depth = centimetres / 100;
      expect(waterFor(streetFlow(depth, slope), slope)?.depth, `${centimetres} cm`).toBeCloseTo(depth, 6);
    }
  });

  it('carries more with every millimetre, without a jump at the crown, the curb or the houses', () => {
    let before = 0;
    for (let mm = 11; mm < 1000 * DEEPEST; mm += 1) {
      const [low, here, high] = [mm - 1, mm, mm + 1].map((height) => streetFlow(height / 1000, 1)) as [number, number, number];
      expect(here, `${mm} mm`).toBeGreaterThan(low);
      // Each millimetre adds a little more than the one below it, and nowhere much more.
      expect(high - here, `${mm} mm`).toBeLessThan((here - low) * 1.2);
      expect(high - here, `${mm} mm`).toBeGreaterThan(before * 0.8);
      before = high - here;
    }
  });

  it('adds up strip by strip to the same flow', () => {
    // The street cut into strips of 1 mm, each as wide water of an even depth: the definition the closed form stands for.
    const depth = 0.3;
    let sum = 0;
    for (let x = 0.0005; x < STREET.half; x += 0.001) sum += (Math.max(0, depth - x * 0.02) ** (5 / 3) * 0.1 * 0.001) / 0.016;
    for (let x = 0.0005; x < STREET.boulevard + STREET.yard; x += 0.001) sum += (Math.max(0, depth - 0.15 - x * 0.02) ** (5 / 3) * 0.1 * 0.001) / 0.05;
    expect(streetFlow(depth, 1)).toBeCloseTo(2000 * sum, 1);
  });

  it('is dry without water and gives up when there is too much', () => {
    expect(waterFor(0, 1)).toEqual({ depth: 0, speed: 0, spread: 0 });
    expect(waterFor(streetFlow(DEEPEST, 1) * 1.01, 1)).toBeNull();
  });
});

describe('standing in it', () => {
  it.each([[0.2, 0.8], [0.5, 0.8], [1, 0.32], [1.5, 0.265], [2, 0.21], [2.5, 0.15], [3, 0.09]])('at %d m/s a child can stand in %d m', (speed, depth) => {
    expect(standingDepth(speed)).toBeCloseTo(depth, 6);
  });

  it('is not possible in faster water', () => {
    expect(standingDepth(3.01)).toBeNull();
  });
});
