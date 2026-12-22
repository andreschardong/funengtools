import { describe, expect, it } from 'vitest';
import {
  EXAMPLE, NEIGHBOURS, SIZES, readQuestion, writeQuestion,
} from './state';
import type { Question } from './state';

const known = (id: string): boolean => ['6158355', '1012055'].includes(id);

describe('the address', () => {
  it('opens the street it was written for', () => {
    const question: Question = {
      years: 25, station: '1012055', area: '1.5', slope: '0.4', surface: 'townhouses', size: 600,
    };
    expect(writeQuestion(question)).toBe('?years=25&station=1012055&ha=1.5&of=townhouses&mm=600&slope=0.4');
    expect(readQuestion(writeQuestion(question) as string, known)).toEqual(question);
    expect(readQuestion(writeQuestion(EXAMPLE) as string, known)).toEqual(EXAMPLE);
  });

  it('is not written while a part of it is not a number', () => {
    for (const broken of [{ area: '' }, { area: '11' }, { slope: 'x' }, { slope: '0' }]) expect(writeQuestion({ ...EXAMPLE, ...broken })).toBeNull();
  });

  it.each(['', '?', '?years=&station=&ha=&of=&mm=&slope=', '?years=7&station=__proto__&ha=-1&of=constructor&mm=451&slope=0', '?ha=1e9&mm=NaN&of=rail&slope=<b>'])('falls back to the example for "%s"', (search) => {
    expect(readQuestion(search, known)).toEqual(EXAMPLE);
  });

  it('keeps the parts it understands', () => {
    expect(readQuestion('?ha=0,5&mm=900&slope=nonsense', known)).toEqual({ ...EXAMPLE, area: '0.5', size: 900 });
  });
});

describe('the choices', () => {
  it('are surfaces and pipes that exist, with the example among them', () => {
    expect(NEIGHBOURS.every((surface) => surface?.typical > 0)).toBe(true);
    expect(NEIGHBOURS.map(({ id }) => id)).toContain(EXAMPLE.surface);
    expect(SIZES).toContain(EXAMPLE.size);
  });
});
