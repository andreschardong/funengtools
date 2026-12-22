import { describe, expect, it } from 'vitest';
import {
  EXAMPLE, MOST_PATCHES, largestArea, readSite, writeSite,
} from './state';
import type { Site } from './state';

const known = (id: string): boolean => ['6158355', '1012055'].includes(id);

describe('the address', () => {
  it('opens the site it was written for', () => {
    const site: Site = {
      patches: [{ surface: 'roof', area: '1200', coefficient: '0.9' }, { surface: 'clay-flat', area: '800', coefficient: '0.15' }],
      unit: 'm2', station: '1012055', years: 100, minutes: '7', raise: false,
    };
    expect(writeSite(site)).toBe('?s=1200_roof_0.9&s=800_clay-flat_0.15&unit=m2&years=100&min=7&station=1012055&raise=0');
    expect(readSite(writeSite(site) as string, known)).toEqual(site);
  });

  it('is short for an ordinary site', () => {
    expect(writeSite(EXAMPLE)).toBe('?s=2_homes_0.4&years=10&min=10&station=6158355');
    expect(readSite(writeSite(EXAMPLE) as string, known)).toEqual(EXAMPLE);
  });

  it('is not written while a part of it is not a number', () => {
    const [patch] = EXAMPLE.patches;
    if (!patch) throw new Error('No example');
    for (const broken of [{ minutes: '' }, { patches: [{ ...patch, area: 'x' }] }, { patches: [patch, { ...patch, coefficient: '4' }] }]) {
      expect(writeSite({ ...EXAMPLE, ...broken })).toBeNull();
    }
  });

  it.each(['', '?', '?s=&min=&years=&station=', '?s=2&years=7&min=1&station=__proto__', '?s=2_moon_0.4', '?s=-1_homes_0.4&years=1e9', '?s=<b>_homes_0.4&unit=toString', '?s=2_constructor_0.4'])('falls back to the example for "%s"', (search) => {
    expect(readSite(search, known)).toEqual(EXAMPLE);
  });

  it('keeps the parts it understands', () => {
    // A coefficient that makes no sense becomes the usual one for the surface.
    expect(readSite('?s=3_roof_7&s=nonsense&years=25', known)).toEqual({ ...EXAMPLE, patches: [{ surface: 'roof', area: '3', coefficient: '0.83' }], years: 25 });
    expect(readSite(`?${Array.from({ length: 20 }, () => 's=1_roof_0.9').join('&')}`, known).patches).toHaveLength(MOST_PATCHES);
  });

  it('allows the same largest site in every unit', () => {
    expect([largestArea('ha'), largestArea('m2'), largestArea('ac')]).toEqual([10_000, 100_000_000, 24_711]);
  });

  it('never shares the example with the page', () => {
    const site = readSite('', known);
    (site.patches[0] as { area: string }).area = '9';
    expect(EXAMPLE.patches[0]?.area).toBe('2');
  });
});
