import { describe, expect, it } from 'vitest';
import { SOILS, soakOf } from './soils';
import {
  EXAMPLE, MOST_BARRELS, readQuestion, writeQuestion,
} from './state';
import type { Question } from './state';

const known = (id: string): boolean => ['6158355', '1012055'].includes(id);
const read = (search: string): Question => readQuestion(search, known);

describe('the address', () => {
  it('opens on the example when it says nothing', () => {
    expect(read('')).toEqual(EXAMPLE);
    expect(EXAMPLE.soak).toBe(String(soakOf(EXAMPLE.soil)));
  });

  it.each<Question>([
    EXAMPLE,
    {
      years: 100, station: '1012055', roof: '1500', unit: 'ft2', barrels: 0, deep: '30', soil: 'clay', soak: '3.3',
    },
    {
      years: 5, station: '6158355', roof: '87.5', unit: 'm2', barrels: MOST_BARRELS, deep: '7.5', soil: 'tested', soak: '24',
    },
  ])('brings back the same garden %#', (question) => {
    expect(read(writeQuestion(question) as string)).toEqual(question);
  });

  it('says in full what is asked, and the unit only when it is not the usual one', () => {
    expect(writeQuestion(EXAMPLE)).toBe('?years=2&station=6158355&roof=120&barrels=1&deep=15&soil=loam&soak=15');
    expect(writeQuestion({ ...EXAMPLE, roof: '1,300', unit: 'ft2' })).toContain('&roof=1300&unit=ft2&');
  });

  it('is not written while a number is missing', () => {
    for (const part of ['roof', 'deep', 'soak'] as const) expect(writeQuestion({ ...EXAMPLE, [part]: '' })).toBeNull();
  });

  it.each([
    '?years=3&station=nowhere&roof=-4&unit=m3&barrels=11&deep=200&soil=concrete&soak=0',
    '?years=&station=&roof=&unit=&barrels=&deep=&soil=&soak=',
    '?barrels=1.5&roof=NaN&unit=toString&soil=constructor&soak=Infinity',
    // Soil that was tested means nothing without its number.
    '?soil=tested',
  ])('falls back to the example for what it can’t read: %s', (search) => {
    expect(read(search)).toEqual(EXAMPLE);
  });

  it('gives a soil its own speed when it comes without one', () => {
    for (const { id, soak } of SOILS) expect(read(`?soil=${id}`)).toEqual({ ...EXAMPLE, soil: id, soak: String(soak) });
  });

  it('does not mix the example’s roof with another unit', () => {
    expect(read('?roof=1&unit=ft2')).toEqual(EXAMPLE);
  });
});
