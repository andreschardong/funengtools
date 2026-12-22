import { describe, expect, it } from 'vitest';
import {
  durationAdjective, durationName, kilometres, millimetres, percent,
} from '../shared/words';
import { shownYears } from './rarity';
import {
  headline, mapSummary, oneYear, overMortgage, rangeSentence, rankIn, rankSentence, readDepth, shortAnswer, typedDepth,
} from './words';

/** Non-breaking spaces read as plain ones here. */
const plain = (text: string): string => text.replaceAll('\u00a0', ' ');

describe('headline', () => {
  it.each([
    ['under', 'An ordinary storm'],
    [2, 'About once every 2 years'],
    [2.05, 'About once every 2 years'],
    [2.4, 'About once every 2 to 3 years'],
    [3, 'About once every 3 years'],
    [4.5, 'About once every 4 to 5 years'],
    [4.92, 'About a 1-in-5-year storm'],
    [5, 'About a 1-in-5-year storm'],
    [43.3, 'About a 1-in-43-year storm'],
    [99.4, 'About a 1-in-99-year storm'],
    [99.6, 'About a 1-in-100-year storm'],
    [104.9, 'About a 1-in-100-year storm'],
    [134, 'About a 1-in-130-year storm'],
    [200, 'About a 1-in-200-year storm'],
    ['over', 'Rarer than 1 in 200 years'],
  ] as const)('says %s years as "%s"', (period, expected) => {
    expect(plain(headline(period))).toBe(expected);
  });

  it('never shows more than 200 years', () => {
    expect(shownYears(200)).toBe(200);
    expect(shownYears(199.9)).toBe(200);
  });
});

describe('odds', () => {
  it('match the headline when worked out by hand', () => {
    // 1 in 43 is 2.3 %; over 25 years, 1 - (42/43)^25 is 44 %.
    expect(plain(oneYear(43.3, 120))).toBe('there’s a 2.3% chance of 2-hour rain this heavy at this station.');
    expect(plain(overMortgage(43.3))).toBe('it’s 44%.');
  });

  it('cover both ends without inventing a number', () => {
    expect(oneYear('under', 15)).toBe('there’s more than a 50% chance of 15-minute rain this heavy at this station.');
    expect(oneYear('over', 90)).toBe('there’s less than a 0.5% chance of 1.5-hour rain this heavy at this station.');
    expect(overMortgage('under')).toBe('it’s all but certain.');
    expect(overMortgage('over')).toBe('it’s less than 12%.');
  });

  it.each([[0.5, '50%'], [0.4167, '42%'], [0.1, '10%'], [0.0996, '10%'], [0.0994, '9.9%'], [1 / 12, '8.3%'], [0.01, '1%'], [1 / 130, '0.8%'], [0.005, '0.5%'], [0.994, 'over 99%'], [0.99, '99%']])('writes %d as %s', (share, expected) => {
    expect(percent(share)).toBe(expected);
  });
});

describe('shortAnswer', () => {
  it.each([['under', 'Under 2 years'], [2.4, 'About 1 in 2 to 3 years'], [3, 'About 1 in 3 years'], [43.3, 'About 1 in 43 years'], [152, 'About 1 in 150 years'], ['over', 'Over 200 years']] as const)('says %s as "%s"', (period, expected) => {
    expect(shortAnswer(period)).toBe(expected);
  });
});

describe('rangeSentence', () => {
  it.each([
    [[21.3, 113], 'With 77 years of data, the 95% range runs from 21 to 110 years.'],
    [['under', 4.4], 'With 77 years of data, the 95% range runs from under 2 to 4 years.'],
    [[61, 'over'], 'With 77 years of data, the 95% range runs from 61 to over 200 years.'],
    [['under', 'over'], 'With 77 years of data, the 95% range runs from under 2 to over 200 years.'],
    [['over', 'over'], 'With 77 years of data, the 95% range is entirely over 200 years.'],
    [['under', 'under'], 'With 77 years of data, the 95% range is entirely under 2 years.'],
  ] as const)('%j', (range, expected) => {
    expect(plain(rangeSentence(range, 77))).toBe(expected);
  });
});

describe('record', () => {
  const record = { years: [1990, 1991, 1992, 1993, 1994], maxima: [20, null, 45.5, 31, 45.5] };

  it('counts the years with more and names the first year of the most', () => {
    expect(rankIn(record, 30)).toEqual({
      higher: 3, total: 4, most: 45.5, mostYear: 1992,
    });
    expect(rankIn({ years: [1990], maxima: [null] }, 30)).toBeNull();
  });

  it.each([
    [50, 'it would beat all 4 years. The most so far is'],
    [45.5, 'it ties the most in 4 years:'],
    [30, '3 of 4 years had more. The most was'],
    [5, 'all 4 years had more. The most was'],
  ])('%d mm: %s', (depth, expected) => {
    expect(rankSentence(rankIn(record, depth) as NonNullable<ReturnType<typeof rankIn>>, depth)).toBe(expected);
  });

  it('uses the singular for one year', () => {
    expect(rankSentence({
      higher: 1, total: 77, most: 87, mostYear: 2018,
    }, 60)).toBe('only 1 of 77 years had more:');
  });
});

describe('units', () => {
  it('names durations', () => {
    expect([5, 45, 60, 90, 120, 1440].map((m) => plain(durationName(m)))).toEqual(['5 minutes', '45 minutes', '1 hour', '1.5 hours', '2 hours', '24 hours']);
    expect([5, 60, 90, 1440].map(durationAdjective)).toEqual(['5-minute', '1-hour', '1.5-hour', '24-hour']);
  });

  it('names depths and distances', () => {
    expect(plain(millimetres(61.27))).toBe('61.3 mm');
    expect(plain(millimetres(60))).toBe('60 mm');
    expect(plain(millimetres(1825))).toBe('1,825 mm');
    expect([0.4, 3.4, 128.6].map((km) => plain(kilometres(km)))).toEqual(['less than 1 km', '3 km', '129 km']);
  });
});

describe('readDepth', () => {
  it.each([
    ['60', 60], [' 60.5 ', 60.5], ['60 mm', 60], ['60MM', 60], ['60 mm.', 60], ['.5', 0.5], ['7.', 7], ['1825', 1825],
    // A decimal comma, as in French.
    ['60,5', 60.5], ['60,25 mm', 60.25], ['0,125', 0.13], ['1,00', 1],
    // A thousand, the English and the French way.
    ['1,000', 1000], ['1,825 mm', 1825], ['1,234.5', 1234.5], ['1 000', 1000], ['1\u202f000', 1000], ['1\u00a0234.5', 1234.5],
    // To a hundredth of a millimetre, which is all the page shows.
    ['60.25', 60.25], ['60.254', 60.25], ['0.04', 0.04],
  ])('reads "%s" as %d', (text, mm) => {
    expect(readDepth(text)).toEqual({ ok: true, mm });
  });

  it('shows every digit it calculates with', () => {
    for (const text of ['60', '60.5', '60.25', '60.254', '0.04', '1,234.56']) {
      const read = readDepth(text);
      if (!read.ok) throw new Error(read.problem);
      expect(Number(plain(typedDepth(read.mm)).replace(' mm', '').replace(',', '')), text).toBe(read.mm);
    }
    expect(plain(mapSummary(60.25, 120, [1, 0, 0, 0, 0, 2]))).toMatch(/^60\.25 mm in 2 hours /);
  });

  it.each([
    ['', 'Type how much it rained'],
    ['   ', 'Type how much it rained'],
    ['abc', 'isn’t a number'],
    ['1e3', 'isn’t a number'],
    ['-5', 'isn’t a number'],
    ['1,00,000', 'isn’t a number'],
    ['1,000,5', 'isn’t a number'],
    ['60 5', 'isn’t a number'],
    ['.', 'isn’t a number'],
    ['0', 'above 0'],
    ['0.004', 'above 0'],
    ['1826', 'No place on Earth'],
    ['1,000,000', 'No place on Earth'],
  ])('explains what is wrong with "%s"', (text, expected) => {
    const read = readDepth(text);
    expect(read.ok).toBe(false);
    expect(read.ok ? '' : read.problem).toContain(expected);
  });
});
