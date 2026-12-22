import { expect, it } from 'vitest';
import { radiusFor } from './drawing';
import { MATERIALS, fullSpeed } from '../shared/manning';
import { sizesAround, waterPath } from './sizes';
import { flattestFor } from './slope';

it('shows seven sizes with the answer and the one being tried among them', () => {
  for (const { sizes } of MATERIALS) {
    for (const needed of [...sizes, null]) {
      expect(sizesAround(sizes, needed, null)).toHaveLength(7);
      if (needed !== null) expect(sizesAround(sizes, needed, null)).toContain(needed);
      for (const chosen of sizes) {
        const around = sizesAround(sizes, needed, chosen);
        expect(around).toHaveLength(7);
        expect(around).toContain(chosen);
      }
    }
  }
  expect(sizesAround(MATERIALS[0]?.sizes ?? [], 450, null)).toEqual([300, 375, 450, 525, 600, 675, 750]);
  // Trying one of the seven leaves the others where they are.
  expect(sizesAround(MATERIALS[0]?.sizes ?? [], 450, 750)).toEqual([300, 375, 450, 525, 600, 675, 750]);
});

it('draws the water as the lower part of a circle', () => {
  expect(waterPath(Math.PI)).toBe('M-1 0A1 1 0 0 0 1 0Z');
  // More than half full, the arc goes the long way round.
  expect(waterPath(Math.PI * 1.5)).toBe('M-0.7071 -0.7071A1 1 0 1 0 0.7071 -0.7071Z');
});

it('draws every size within its plate, bigger ones bigger', () => {
  const sizes = [...new Set(MATERIALS.flatMap((material) => material.sizes))].sort((a, b) => a - b);
  const radii = sizes.map(radiusFor);
  expect(radii.every((radius, i) => radius > (radii[i - 1] ?? 0) && radius >= 104 && radius <= 142.001)).toBe(true);
});

it('finds the flattest slope that keeps a pipe clean', () => {
  // The usual table for 0.75 m/s and n = 0.013: 0.18 % for 450 mm.
  const slope = flattestFor(450, 0.013, 0.75);
  expect(slope).toBeCloseTo(0.175, 3);
  expect(fullSpeed({ size: 450, roughness: 0.013, slope })).toBeCloseTo(0.75, 9);
});
