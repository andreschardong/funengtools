import { describe, expect, it } from 'vitest';
import { pondFor } from '../shared/links';
import { SURFACE_GROUPS } from '../shared/surfaces';
import { HOLDINGS } from './kinds';
import {
  EXAMPLE, MIX, RELEASES, isTyped, readQuestion, typicalOf, writeQuestion,
} from './state';
import type { Question } from './state';

const known = (id: string): boolean => ['6158355', '1012055'].includes(id);

describe('the address', () => {
  it('opens the pond it was written for', () => {
    const question: Question = {
      years: 25, station: '1012055', area: '12.5', unit: 'ac', surface: MIX.id, coefficient: '0.55', kind: 'lot', depth: '20', release: 'rate', flow: '2.5',
    };
    expect(writeQuestion(question)).toBe('?years=25&station=1012055&area=12.5&unit=ac&of=mix&c=0.55&in=lot&deep=20&out=rate&flow=2.5');
    expect(readQuestion(writeQuestion(question) as string, known)).toEqual(question);
    expect(writeQuestion(EXAMPLE)).toBe('?years=100&station=6158355&area=5&of=townhouses&c=0.68&in=pond&deep=1.5&out=field2');
    expect(readQuestion(writeQuestion(EXAMPLE) as string, known)).toEqual(EXAMPLE);
  });

  it('is not written while a part of it is not a number', () => {
    for (const broken of [{ area: '' }, { area: '41' }, { coefficient: '1.2' }, { depth: '0.2' }, { depth: 'x' }, { release: 'flow', flow: '0' }] as Partial<Question>[]) {
      expect(writeQuestion({ ...EXAMPLE, ...broken })).toBeNull();
    }
    // A flow that is not asked for may be anything.
    expect(writeQuestion({ ...EXAMPLE, flow: 'x' })).not.toBeNull();
  });

  it.each([
    '', '?', '?years=&station=&area=&unit=&of=&c=&in=&deep=&out=&flow=', '?years=7&station=__proto__&area=-1&unit=toString&of=constructor&c=7&in=__proto__&deep=99&out=valueOf&flow=-1', '?area=1e9&c=NaN&deep=<b>',
  ])('falls back to the example for "%s"', (search) => {
    expect(readQuestion(search, known)).toEqual(EXAMPLE);
  });

  it('keeps the parts it understands', () => {
    expect(readQuestion('?area=0,5&of=downtown&in=lot&deep=1.5', known)).toEqual({
      ...EXAMPLE, area: '0.5', surface: 'downtown', coefficient: String(typicalOf('downtown')), kind: 'lot', depth: HOLDINGS.lot.usual,
    });
    // An area in m² that is out of reach cannot become 5 m².
    expect(readQuestion('?area=900000000&unit=m2', known)).toEqual(EXAMPLE);
    // A typed release without its flow would let out nothing.
    expect(readQuestion('?out=flow', known)).toEqual(EXAMPLE);
    expect(readQuestion('?out=flow&flow=60', known)).toEqual({ ...EXAMPLE, release: 'flow', flow: '60' });
  });
});

describe('a site from the runoff tool', () => {
  const from = { surface: 'homes', coefficient: 0.4, station: '1012055', years: 10 };

  it('opens as it was there', () => {
    expect(readQuestion(pondFor({ ...from, hectares: 2 })?.split('?')[1] ?? '', known)).toEqual({
      ...EXAMPLE, years: 10, station: '1012055', area: '2', surface: 'homes', coefficient: '0.4',
    });
    // Three surfaces with an area and a coefficient that need rounding.
    expect(readQuestion(pondFor({ ...from, surface: 'mix', hectares: 0.202_342_8, coefficient: 0.637_2 })?.split('?')[1] ?? '', known)).toEqual({
      ...EXAMPLE, years: 10, station: '1012055', area: '0.2023', surface: MIX.id, coefficient: '0.64',
    });
  });

  it('is not offered when the page would refuse it', () => {
    expect([0.0009, 0.001, 40, 40.1].map((hectares) => pondFor({ ...from, hectares }) === null)).toEqual([true, false, false, true]);
  });
});

describe('the choices', () => {
  it('have a coefficient for every surface', () => {
    const surfaces = SURFACE_GROUPS.flatMap(({ surfaces: group }) => group.map(({ id }) => id));
    for (const id of [...surfaces, MIX.id]) expect(typicalOf(id)).toBeGreaterThan(0);
    expect(surfaces).toContain(EXAMPLE.surface);
    expect(surfaces).not.toContain(MIX.id);
    expect(String(typicalOf(EXAMPLE.surface))).toBe(EXAMPLE.coefficient);
    expect(typicalOf('constructor')).toBeNull();
  });

  it('ask for a flow only where one is needed', () => {
    expect(RELEASES.filter(({ kind }) => isTyped(kind)).map(({ name }) => name)).toEqual(['a flow of', 'a flow per hectare of']);
  });
});
