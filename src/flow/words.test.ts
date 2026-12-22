import { describe, expect, it } from 'vitest';
import { NB, flowName } from '../shared/words';
import type { Peak } from '../shared/runoff';
import { readCoefficient } from '../shared/runoff-words';
import type { Surface } from '../shared/surfaces';
import { SURFACES } from '../shared/surfaces';
import {
  headline, picture, rainSentence, raiseSentence, rangeSentence, readArea, readMetres, readMinutes, readSlope, shareSentence,
} from './words';

const plain = (text: string): string => text.replaceAll(NB, ' ');
const surface = (id: string): Surface => SURFACES.get(id) as Surface;
const peak: Peak = {
  years: 10, depth: 19.07, intensity: 114.42, coefficient: 0.4, flow: 254.3, range: [225.4, 283.2],
};

describe('flows', () => {
  it.each([
    [0.0352, '0.0352 L/s', 'About 0.0352 litres a second'],
    [6.04, '6.04 L/s', 'About 6.04 litres a second'],
    [254.3, '254 L/s', 'About 254 litres a second'],
    [999.4, '999 L/s', 'About 999 litres a second'],
    [999.6, '1 m³/s', 'About 1 cubic metre a second'],
    [1, '1 L/s', 'About 1 litre a second'],
    [1243, '1.24 m³/s', 'About 1.24 cubic metres a second'],
    [118_200, '118 m³/s', 'About 118 cubic metres a second'],
  ])('writes %d litres a second as "%s"', (flow, name, line) => {
    expect(plain(flowName(flow))).toBe(name);
    expect(plain(headline(flow))).toBe(line);
  });

  it.each([
    [0.05, 'that fills a 10-litre bucket every 3 minutes.'],
    [2, 'that fills a 10-litre bucket every 5 seconds.'],
    [6, 'that fills a 150-litre bathtub every 25 seconds.'],
    [148, 'that fills a 150-litre bathtub every second.'],
    [150, 'that fills a 150-litre bathtub every second.'],
    [254, 'that fills 1.7 bathtubs of 150 litres every second.'],
    [2990, 'that fills 19.9 bathtubs of 150 litres every second.'],
    [3000, 'that fills an Olympic pool every 14 minutes.'],
    [100_000, 'that fills an Olympic pool every 25 seconds.'],
  ])('pictures %d litres a second', (flow, expected) => {
    expect(plain(picture(flow))).toBe(expected);
  });
});

describe('the sentences of the answer', () => {
  it('name the rain, the share and the range', () => {
    expect(plain(rainSentence(peak, 10, 'Toronto City'))).toBe('falls at 114 mm/h, the hardest 10-minute rain in 10 years on average at Toronto City.');
    expect(shareSentence(0.4, [surface('homes')])).toBe('40% runs off at the peak. That share is the runoff coefficient C, usually 0.3 to 0.5 for single-family homes.');
    expect(shareSentence(0.35, [surface('field-flat')])).toContain('usually 0.22 on sand, 0.35 on loam and 0.55 on clay for flat fields.');
    expect(shareSentence(0.05, [surface('water')])).toBe('5% runs off at the peak. That share is the runoff coefficient C, usually 0.05 for lakes and wetlands.');
    expect(shareSentence(1, [surface('roof'), surface('park')])).toBe('all of it runs off at the peak. That share is the runoff coefficient C, averaged over the 2 surfaces by their area.');
    expect(plain(rangeSentence(peak, 77))).toBe('With 77 years of data, the rain alone leaves room for 225 to 283 L/s. The coefficients and the minutes are estimates on top of that.');
    expect(plain(rangeSentence({ ...peak, range: [950, 1180] }, 77))).toContain('for 950 L/s to 1.18 m³/s.');
    expect([25, 50, 100, 200].map((years) => /\d+%/.exec(raiseSentence(years))?.[0])).toEqual(['10%', '20%', '25%', '25%']);
  });
});

describe('what is typed', () => {
  it.each([['2', 2], ['2,5', 2.5], ['1,250 m²', 1250], ['0.5 ha', 0.5], ['3 acres', 3]])('reads the area "%s"', (text, value) => {
    expect(readArea(text, 10_000, 'ha')).toEqual({ ok: true, value });
  });

  it.each([['', 'Type the area'], ['big', 'isn’t an area'], ['0', 'above 0'], ['20000', 'far too big']])('explains the area "%s"', (text, expected) => {
    const read = readArea(text, 10_000, 'ha');
    expect(read.ok ? '' : read.problem).toContain(expected);
  });

  it.each([['.4', 0.4], ['0,35', 0.35], ['1', 1]])('reads the coefficient "%s"', (text, value) => {
    expect(readCoefficient(text)).toEqual({ ok: true, value });
  });

  it.each([['', 'from 0.01 to 1'], ['0', 'from 0.01 to 1'], ['40', 'more than 1'], ['x', 'isn’t a runoff coefficient']])('explains the coefficient "%s"', (text, expected) => {
    const read = readCoefficient(text);
    expect(read.ok ? '' : read.problem).toContain(expected);
  });

  it.each([['10', 10], ['12.4 min', 12], ['1,440', 1440], ['4.6', 5]])('reads the minutes "%s"', (text, value) => {
    expect(readMinutes(text)).toEqual({ ok: true, value });
  });

  it.each([['', 'how many minutes'], ['4', 'starts at 5'], ['2000', 'stops at 24 hours'], ['ten', 'isn’t a number']])('explains the minutes "%s"', (text, expected) => {
    const read = readMinutes(text);
    expect(read.ok ? '' : read.problem).toContain(expected);
  });

  it('reads a distance and a slope, or gives nothing', () => {
    expect([readMetres('150'), readMetres('1,200 m'), readMetres('0'), readMetres(''), readMetres('far')]).toEqual([150, 1200, null, null, null]);
    expect([readSlope('2'), readSlope('0,5 %'), readSlope('0'), readSlope('200')]).toEqual([2, 0.5, null, null]);
  });
});
