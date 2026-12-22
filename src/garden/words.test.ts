import { describe, expect, it } from 'vitest';
import data from '../data/stations.json';
import { gapAt } from '../shared/lengths';
import { parseStations } from '../shared/stations';
import type { Station } from '../shared/stations';
import { NB } from '../shared/words';
import { holeSentence, readIn, soakFrom } from './hole';
import {
  needFor, needsFor, rangeFor, spillFor,
} from './size';
import type { Dip, Roof } from './size';
import { SOILS } from './soils';
import {
  areaName, biggerThan, drySentence, headline, lengthName, overflowSentence, pictureSentence, rainSentence, rangeSentence, readDeep, readRoof,
  readSoak, soilSentence, thumbSentence, waterSentence,
} from './words';
import type { Answer } from './words';

const plain = (text: string): string => text.replaceAll(NB, ' ');
const stations = parseStations(data);
const toronto = stations.find(({ id }) => id === '6158355') as Station;
const LOAM: Dip = { depth: 150, soak: 15 };
const answerTo = ({ area = 120, barrels = 200 }: Partial<Roof> = {}, dip = LOAM, years = 2, station = toronto): Answer => {
  const roof = { area, barrels };
  return {
    years, roof, dip, size: needFor(roof, dip, station, years),
  };
};
const example = answerTo();
/** An answer of any size, whatever rain it takes. */
const sized = (area: number): Answer => ({ ...example, size: { ...example.size, area } });

describe('amounts', () => {
  it('are as exact as an estimate should be', () => {
    expect([0.034, 0.5, 8.34, 20.97, 99.4, 99.6, 5627].map((area) => plain(areaName(area, 'm2')))).toEqual(['0.03 m²', '0.5 m²', '8.3 m²', '21 m²', '99 m²', '99.6 m²', '5,630 m²']);
    expect(plain(areaName(20.97, 'ft2'))).toBe('226 ft²');
    expect([[4.58, 'm2'], [4.58, 'ft2'], [4, 'ft2'], [2, 'ft2']].map(([side, unit]) => plain(lengthName(side as number, unit as 'm2')))).toEqual(['4.6 m', '15 ft', '13 ft', '6.6 ft']);
  });
});

describe('the answer', () => {
  it('says how much, or that there is none', () => {
    expect(plain(headline(example, 'm2'))).toBe('About 21 m² of rain garden');
    expect(plain(headline(example, 'ft2'))).toBe('About 226 ft² of rain garden');
    expect(headline(sized(0), 'm2')).toBe('No garden needed');
    expect(headline(sized(Infinity), 'm2')).toBe('No garden is big enough');
    // In soil this slow the longest rain that ECCC has data for needs the most.
    expect(plain(headline(answerTo({}, { depth: 150, soak: 0.5 }), 'm2'))).toMatch(/^At least \d+ m² of rain garden$/);
  });

  it.each([
    [0.5, 'a small corner of a parking spot'],
    [1.5, 'about a tenth of a parking spot'],
    [2.9, 'about a fifth of a parking spot'],
    [4.9, 'about a third of a parking spot'],
    [7.2, 'about half a parking spot'],
    [9.7, 'about two thirds of a parking spot'],
    [14.5, 'about one parking spot'],
    [21, 'about 1.4 parking spots'],
    [150, 'about 10 parking spots'],
  ])('pictures %d m² as %s', (area, picture) => {
    expect(plain(pictureSentence(sized(area), 'm2'))).toContain(`that’s ${picture}. If it’s square, its bottom is `);
  });
});

describe('what that means', () => {
  it('says which rain counts', () => {
    expect(plain(rainSentence(example))).toBe('The hardest 2.8 hours in 2 years on average, with 30 mm of rain. Shorter rain is harder but brings less. Longer rain brings more, but more of it soaks in while it falls.');
    expect(plain(rainSentence(answerTo({}, { depth: 50, soak: 500 })))).toMatch(/^The hardest 10 minutes .* the soil keeps up with it better\.$/);
    expect(plain(rainSentence(answerTo({}, { depth: 150, soak: 0.5 })))).toMatch(/^The hardest 24 hours .* the least it needs\.$/);
    const moresby = stations.find(({ id }) => id === '10551R8') as Station;
    expect(plain(rainSentence(answerTo({}, { depth: 50, soak: 3.3 }, 200, moresby)))).toMatch(/bring \d+ mm of rain to the garden itself\. It holds 50 mm and soaks up \d+ mm in that time, so it’s full before the roof adds a drop\./);
  });

  it('says what the barrels do', () => {
    const bare = needFor({ area: 120, barrels: 0 }, LOAM, toronto, 2).area;
    expect(plain(waterSentence(example, bare))).toBe('The roof sheds 3,600 litres of it. A barrel that starts empty is full after 9 minutes, and makes the garden only 5% smaller.');
    expect(plain(waterSentence(answerTo({ barrels: 2000 }), bare))).toMatch(/Barrels that start empty are full after [\d.]+ hours, and make the garden \d\d% smaller\.$/);
    expect(plain(waterSentence(answerTo({ barrels: 0 }), bare))).toMatch(/^The roof sheds 3,5\d0 litres of it, about as much as 18 rain barrels hold\.$/);
    const shedding = (shed: number): string => plain(waterSentence({ ...answerTo({ barrels: 0 }), size: { ...example.size, shed } }, bare)).split(', ')[1] as string;
    expect([92, 201, 310].map(shedding)).toEqual(['less than one rain barrel holds.', 'about as much as one rain barrel holds.', 'about as much as 1.6 rain barrels hold.']);
    expect(plain(waterSentence(answerTo({ area: 10, barrels: 1000 }), 2))).toBe('The hardest 24 hours in 2 years on average bring 471 litres off the roof. Barrels that start empty hold 1,000 litres.');
    expect(plain(waterSentence(answerTo({ area: 4, barrels: 200 }), 2))).toMatch(/A barrel that starts empty holds 200 litres\.$/);
  });

  it('says when it is dry, and how deep it may be where that takes too long', () => {
    expect(plain(drySentence(LOAM))).toBe('About 10 hours after the rain stops. The Toronto region’s guide allows up to a day, because mosquitoes take longer than that to breed.');
    expect(plain(drySentence({ depth: 150, soak: 6.25 }))).toMatch(/^About 24 hours/);
    expect(plain(drySentence({ depth: 150, soak: 3.3 }))).toMatch(/^Not until about 45 hours after .* a dip of 7\.9 cm or less\.$/);
  });

  it('says whether the soil is fast enough', () => {
    expect(SOILS.map(({ soak }) => soilSentence({ depth: 150, soak }).split('.')[0])).toEqual(['Yes', 'Yes', 'Yes', 'Yes', 'Not on its own']);
  });

  it('says what a rarer storm does', () => {
    expect([2, 50, 100, 200].map(biggerThan)).toEqual([100, 100, 200, null]);
    expect(plain(overflowSentence(100, { spill: 6078, shed: 9480 }))).toBe('In a 100-year storm, about 6,100 of the roof’s 9,500 litres run over the edge. Lay a path of stones for it, away from every house.');
    expect(overflowSentence(null)).toContain('A rarer one can still come');
  });

  it('checks it against a rule of thumb', () => {
    expect(plain(thumbSentence(example))).toContain('This garden is 17%.');
    expect(plain(thumbSentence(sized(130)))).toContain('bigger than the roof itself.');
  });

  it('says how far off it may be', () => {
    expect(plain(rangeSentence([18.8, 23.2], 76, 25.1, 'm2'))).toBe('With 76 years of data, the rain alone makes it anywhere from 19 to 23 m². And if your soil soaks up only half as much, it has to be 25 m².');
    expect(plain(rangeSentence([0, 2.31], 12, Infinity, 'm2'))).toBe('With 12 years of data, the rain alone makes it anywhere from nothing to 2.3 m². And if your soil soaks up only half as much, no garden is big enough.');
    expect(plain(rangeSentence([90, Infinity], 12, Infinity, 'm2'))).toContain('from 90 m² to more than any garden can take.');
  });

  it('never has a number that is none, whatever is asked', () => {
    const unlucky = (text: string): string[] => text.match(/NaN|undefined|Infinity|null|(?<![\d.,])[01] (?:hours|minutes|days|barrels|litres|parking spots)\b|(?<![\d.,])0 (?:m²|ft²|mm|m|ft)\b/g) ?? [];
    const complete = stations.filter((station) => gapAt(station) === null).filter((_, i) => i % 230 === 0);
    let count = 0;
    for (const station of complete) for (const area of [2, 45, 120, 8000]) for (const barrels of [0, 200, 2000]) for (const depth of [50, 150, 450]) for (const soak of [0.5, 3.3, 15, 210, 500]) for (const years of [2, 100, 200]) {
      const dip = { depth, soak };
      const answer = answerTo({ area, barrels }, dip, years, station);
      const { size, roof } = answer;
      const sentences = [headline(answer, 'm2'), headline(answer, 'ft2'), drySentence(dip), soilSentence(dip)];
      if (size.area === 0) sentences.push(waterSentence(answer, 0));
      else sentences.push(rainSentence(answer));
      if (size.area > 0 && size.area < Infinity) {
        const bigger = biggerThan(years);
        sentences.push(
          pictureSentence(answer, 'm2'), pictureSentence(answer, 'ft2'), thumbSentence(answer),
          waterSentence(answer, needFor({ ...roof, barrels: 0 }, dip, station, years).area),
          overflowSentence(bigger, bigger === null ? undefined : spillFor(size.area, roof, dip, station, bigger)),
          rangeSentence(rangeFor(roof, dip, station, years), 20, needFor(roof, { ...dip, soak: soak / 2 }, station, years).area, 'm2'),
        );
      }
      for (const sentence of sentences) expect(unlucky(plain(sentence)), sentence).toEqual([]);
      count += sentences.length;
    }
    expect(count).toBeGreaterThan(5000);
    expect(needsFor(example.roof, example.dip, toronto)).toHaveLength(7);
  });
});

describe('what is typed', () => {
  it('is a roof that one garden can take', () => {
    expect(readRoof('120 m²', 'm2')).toEqual({ ok: true, value: 120 });
    expect(readRoof('1,300 sq ft', 'ft2')).toEqual({ ok: true, value: 1300 });
    expect(readRoof('', 'm2')).toEqual({ ok: false, problem: 'Type how big the roof is.' });
    expect(readRoof('big', 'm2')).toMatchObject({ ok: false });
    expect(plain((readRoof('1', 'm2') as { problem: string }).problem)).toBe('Type a roof of at least 2 m².');
    expect(plain((readRoof('21', 'ft2') as { problem: string }).problem)).toBe('Type a roof of at least 22 ft².');
    expect(readRoof('22', 'ft2').ok).toBe(true);
    expect(readRoof('8000', 'm2').ok).toBe(true);
    expect(plain((readRoof('8100', 'm2') as { problem: string }).problem)).toContain('stops at 8,000 m².');
    expect(plain((readRoof('90000', 'ft2') as { problem: string }).problem)).toContain('stops at 86,000 ft².');
  });

  it('is a dip and a speed that make sense', () => {
    expect(readDeep('15 cm')).toEqual({ ok: true, value: 15 });
    expect(['', '4', '46', 'x'].map((text) => readDeep(text).ok)).toEqual([false, false, false, false]);
    expect(readSoak('3,3 mm/h')).toEqual({ ok: true, value: 3.3 });
    expect(['', '0.4', '501', 'x'].map((text) => readSoak(text).ok)).toEqual([false, false, false, false]);
  });
});

describe('the hole', () => {
  it('says how much of its speed to count on', () => {
    expect(soakFrom(60, 60)).toBe(24);
    expect(soakFrom(200, 720)).toBe(6.7);
    expect(soakFrom(1, 1440)).toBeNull();
    expect(soakFrom(1000, 5)).toBe(500);
    expect(plain(holeSentence(60, 60))).toBe('That’s 60 mm an hour. The Toronto region’s guide divides a test like this by at least 2.5, to be safe. So count on 24 mm an hour.');
    expect(plain(holeSentence(1, 1440))).toContain('for days.');
  });

  it('takes millimetres and minutes', () => {
    const drop = { least: 1, most: 1000 };
    expect(['60', '60 mm', '12,5', '0', '1001', '', 'x'].map((text) => readIn(text, drop))).toEqual([60, 60, 12.5, null, null, null, null]);
  });
});
