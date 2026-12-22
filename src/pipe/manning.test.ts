import { describe, expect, it } from 'vitest';
import {
  FULL_LEVEL, MATERIALS, capacity, fill, fullSpeed, levelFor, shareOfFull, slopeFor, smallestFor,
} from './manning';

const FOOT = 0.3048;
const CUBIC_FOOT = 28.316_846_592;
const [smooth, steel] = MATERIALS as [typeof MATERIALS[number], typeof MATERIALS[number]];

describe('a full pipe', () => {
  // FHWA, HEC-22, 4th edition (2024).
  it('carries what example 5.5 says', () => {
    // 1.5 ft across, 3 % slope, n 0.013: 18.1 ft³/s at 10.3 ft/s.
    const pipe = { size: 1500 * FOOT, roughness: 0.013, slope: 3 };
    expect(capacity(pipe) / CUBIC_FOOT).toBeCloseTo(18.1, 0);
    expect(fullSpeed(pipe) / FOOT).toBeCloseTo(10.3, 1);
  });

  it('is the 0.312/n · D^(8/3) · √S of the manuals', () => {
    for (const size of smooth.sizes) {
      expect(capacity({ size, roughness: 0.013, slope: 0.5 }) / ((1000 * 0.312 * (size / 1000) ** (8 / 3) * Math.sqrt(0.005)) / 0.013)).toBeCloseTo(1, 2);
    }
  });
});

describe('the smallest size', () => {
  it('is the one of example 9.1', () => {
    // 0.50 m³/s on 1.5 %, with American pipe of 18, 21 and 24 inches: 21 for n 0.013, and 24 for n 0.017.
    expect(smallestFor(500, 0.013, 1.5, [457, 533, 610])).toBe(533);
    expect(smallestFor(500, 0.017, 1.5, [457, 533, 610])).toBe(610);
    // Its metric twin here is 525 mm.
    expect(smallestFor(500, 0.013, 1.5, smooth.sizes)).toBe(525);
  });

  it('carries the flow, and the next one down does not', () => {
    for (const { sizes, roughness } of MATERIALS) {
      for (const slope of [0.1, 0.5, 1, 4, 15]) {
        for (const flow of [1, 12, 254, 1900, 8000]) {
          const size = smallestFor(flow, roughness, slope, sizes);
          const below = sizes[size === null ? sizes.length - 1 : sizes.indexOf(size) - 1];
          if (size !== null) expect(capacity({ size, roughness, slope })).toBeGreaterThanOrEqual(flow);
          if (below !== undefined) expect(capacity({ size: below, roughness, slope })).toBeLessThan(flow);
        }
      }
    }
  });

  it('is null when no single pipe is big enough', () => {
    expect(smallestFor(1e6, 0.013, 1, smooth.sizes)).toBeNull();
    expect(smallestFor(1e6, 0.024, 1, steel.sizes)).toBeNull();
  });
});

describe('a partly full pipe', () => {
  it('runs as deep as in example 5.5', () => {
    // 1.5 m across, 1 % slope, n 0.016, 0.50 m³/s: 0.30 m deep.
    const water = fill({ size: 1500, roughness: 0.016, slope: 1 }, 500);
    expect((water?.depth ?? 0) / 1000).toBeCloseTo(0.3, 1);
    // The water is then 1.2 m wide.
    expect(1.5 * Math.sin((water?.angle ?? 0) / 2)).toBeCloseTo(1.2, 1);
  });

  it('follows the usual chart for round pipes', () => {
    // Depth, flow and speed as shares of the full pipe's, from the chart in every hydraulics handbook.
    for (const [level, flow, speed] of [[0.1, 0.021, 0.401], [0.25, 0.137, 0.701], [0.5, 0.5, 1], [0.75, 0.912, 1.134], [0.8, 0.978, 1.14]] as const) {
      expect(shareOfFull(level)).toBeCloseTo(flow, 2);
      const pipe = { size: 600, roughness: 0.013, slope: 1 };
      const water = fill(pipe, shareOfFull(level) * capacity(pipe));
      expect(water?.level).toBeCloseTo(level, 6);
      expect((water?.speed ?? 0) / fullSpeed(pipe)).toBeCloseTo(speed, 2);
    }
  });

  it('carries the most when it is 94 % full, 8 % more than full', () => {
    const levels = Array.from({ length: 1000 }, (_, i) => i / 1000);
    const best = levels.reduce((a, b) => (shareOfFull(b) > shareOfFull(a) ? b : a));
    expect(best).toBeCloseTo(0.938, 2);
    expect(shareOfFull(best)).toBeCloseTo(1.076, 2);
  });

  it('is 82 % deep when it carries what it does full', () => {
    expect(FULL_LEVEL).toBeCloseTo(0.82, 2);
    expect(shareOfFull(FULL_LEVEL)).toBeCloseTo(1, 9);
    expect(shareOfFull(1)).toBeCloseTo(1, 9);
  });

  it('gets deeper with every litre', () => {
    let before = 0;
    for (let i = 1; i <= 500; i += 1) {
      const level = levelFor(i / 500);
      expect(level).toBeGreaterThan(before);
      expect(shareOfFull(level)).toBeCloseTo(i / 500, 9);
      before = level;
    }
    expect(levelFor(0)).toBeCloseTo(0, 6);
  });

  it('has no level for more than it carries full', () => {
    const pipe = { size: 450, roughness: 0.013, slope: 1 };
    expect(fill(pipe, capacity(pipe))?.level).toBeCloseTo(FULL_LEVEL, 6);
    expect(fill(pipe, capacity(pipe) * 1.001)).toBeNull();
  });
});

describe('materials', () => {
  it('list their sizes from small to large, once each', () => {
    for (const { sizes } of MATERIALS) expect([...new Set(sizes)].sort((a, b) => a - b)).toEqual(sizes);
  });
});

it('finds the slope on which a size is just big enough', () => {
  const slope = slopeFor(254, 375, 0.013);
  expect(capacity({ size: 375, roughness: 0.013, slope })).toBeCloseTo(254, 6);
  expect(smallestFor(254, 0.013, slope, smooth.sizes)).toBe(375);
});
