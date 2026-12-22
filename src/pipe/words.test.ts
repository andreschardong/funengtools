import { describe, expect, it } from 'vitest';
import { NB } from '../shared/words';
import { fill, slopeFor } from '../shared/manning';
import type { Fill, Pipe } from '../shared/manning';
import {
  depthSentence, headline, limitSentence, otherWays, overflowSentence, readFlow, readMetres, readRoughness, readSlope, roomSentence, speedSentence,
} from './words';

const plain = (text: string): string => text.replaceAll(NB, ' ');
const pipe: Pipe = { size: 450, roughness: 0.013, slope: 1 };
const smaller: Pipe = { ...pipe, size: 375 };

describe('the answer', () => {
  it.each([
    [450, null, 'It needs a 450 mm pipe'],
    [450, 450, 'It needs a 450 mm pipe'],
    [450, 375, 'A 375 mm pipe is too small'],
    [450, 1050, 'A 1050 mm pipe has room to spare'],
    [null, null, 'Too much for one pipe'],
    [null, 3000, 'A 3000 mm pipe is too small'],
  ])('for a smallest size of %s and a choice of %s', (smallest, chosen, expected) => {
    expect(plain(headline(smallest, chosen))).toBe(expected);
  });
});

describe('the facts', () => {
  it('describe a pipe that fits', () => {
    const water = fill(pipe, 254) as Fill;
    expect(plain(depthSentence(water))).toBe('The water is 331 mm deep, 74% of the pipe’s height.');
    expect(plain(speedSentence(water))).toBe('2 m/s, about as fast as a jog.');
    expect(plain(limitSentence(pipe))).toBe('Full, it runs at 1.8 m/s, within the 0.75 to 6 m/s that Ontario asks for.');
    expect(plain(roomSentence(pipe, 254))).toBe('Full, the pipe carries 285 L/s, which leaves room for 12% more water.');
    expect(plain(roomSentence(pipe, 100))).toBe('Full, the pipe carries 285 L/s, which is 2.85 times this flow.');
    expect(plain(roomSentence(pipe, 285))).toContain('leaves room for hardly any more water.');
  });

  it('describe a pipe that is too small', () => {
    expect(plain(overflowSentence(smaller, 254))).toBe('Full, the pipe carries 175 L/s. The other 78.7 L/s backs up.');
  });

  it.each([
    [0.4, 'a stroll'], [1.3, 'a walk'], [2.5, 'a jog'], [4, 'a run'], [9, 'a sprint'], [14, 'faster than any sprinter'],
  ])('compare %d m/s with people', (speed, expected) => {
    expect(speedSentence({ level: 0.5, depth: 1, speed, angle: 1 })).toContain(expected);
  });

  it.each([
    [0.1, 'at least 0.75 m/s'], [1, 'within the 0.75 to 6 m/s'], [8, 'protection against erosion'], [20, 'over Ontario’s limit of 6 m/s'],
  ])('compare the speed on a %d%% slope with Ontario’s limits', (slope, expected) => {
    expect(plain(limitSentence({ ...pipe, slope }))).toContain(expected);
  });
});

describe('what else would do', () => {
  const ways = (...args: Parameters<typeof otherWays>): string => {
    const found = otherWays(...args);
    return found ? plain(`${found.title} ${found.text}`) : '';
  };

  it('is the next size down on a steeper slope', () => {
    expect(ways(pipe, 254, 450, 375)).toBe('One size smaller? A 375 mm pipe would do on a 2.1% slope.');
    expect(slopeFor(254, 375, 0.013)).toBeCloseTo(2.1, 2);
    // Nothing is smaller, or it would have to be steeper than any pipe is laid.
    expect(ways(pipe, 254, 450, null)).toBe('');
    expect(ways({ ...pipe, slope: 19 }, 1200, 450, 375)).toBe('');
  });

  it('is the smallest size for a pipe with room to spare', () => {
    expect(ways({ ...pipe, size: 900 }, 254, 450, 375)).toBe('Something smaller? The smallest that fits is 450 mm.');
  });

  it('is a slope, a bigger pipe or more of them for one that is too small', () => {
    expect(ways(smaller, 254, 450, 375)).toBe('What would work? This pipe on a 2.1% slope, or a 450 mm pipe on this one.');
    expect(ways({ ...pipe, size: 150 }, 254, 450, 375)).toBe('What would work? A 450 mm pipe on this slope.');
    expect(ways({ ...pipe, size: 3000 }, 1e5, null, null)).toBe('What would work? This pipe on a 4.96% slope, or 3 of these pipes side by side.');
    // 0.3117 ÷ 0.013 × 3^(8/3) × √0.01 is 44.88 m³/s, and 100,000 of those take 2,227.96 pipes.
    expect(ways({ ...pipe, size: 3000 }, 1e8, null, null)).toBe('What would work? 2,228 of these pipes side by side.');
  });
});

describe('what is typed', () => {
  it.each([['254', 254], ['1.24 m³/s', 1.24], ['1,240 L/s', 1240], ['0,5', 0.5]])('reads the flow "%s"', (text, value) => {
    expect(readFlow(text)).toEqual({ ok: true, value });
  });

  it('explains what it cannot use', () => {
    const problems = [readFlow(''), readFlow('lots'), readFlow('0'), readFlow('1e99'), readFlow('999999999'), readRoughness(''), readRoughness('0.5'), readRoughness('n'), readSlope(''), readSlope('0'), readSlope('120'), readSlope('flat')]
      .map((read) => (read.ok ? 'no problem' : read.problem));
    expect(new Set(problems).size).toBeGreaterThan(9);
    expect(problems).not.toContain('no problem');
    expect(problems.every((problem) => problem.endsWith('.'))).toBe(true);
  });

  it('reads a roughness, a slope and metres', () => {
    expect([readRoughness('.013'), readRoughness('0,024'), readSlope('0.5 %'), readSlope('2')]).toEqual([0.013, 0.024, 0.5, 2].map((value) => ({ ok: true, value })));
    expect([readMetres('80 m'), readMetres('0.5'), readMetres('0'), readMetres('')]).toEqual([80, 0.5, null, null]);
  });
});
