import { describe, expect, it } from 'vitest';
import { shownYears } from './rarity';
import { headline, rangeSentence } from './rarity-words';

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
