import { describe, expect, it } from 'vitest';
import { NB } from '../shared/words';
import { answerFor } from './answer';
import type { Answer, Held } from './answer';
import { HOLDINGS } from './kinds';
import type { Kind } from './kinds';
import { roomIn } from './need';
import type { Need, Rain } from './need';
import {
  clockName, deepSentence, depthName, emptySentence, headline, holeName, holeSentence, landSentence, leaveSentence, pictureSentence, puddleCount, rainName, rainSentence, rangeSentence, readArea, readDepth, readFlow, sideName, volumeName, waitName,
} from './words';

const plain = (text: string): string => text.replaceAll(NB, ' ');
const unlucky = (text: string): string[] => text.match(/NaN|undefined|Infinity|null|(?<![\d.,])[01] (?:hours|minutes|days|metres|puddles|bathtubs)\b/g) ?? [];

/** A storm with an even rain that is easy to follow. */
function answerTo(kind: Kind, depth: number, {
  inflow, release, minutes = 60, years = 100,
}: { inflow: number; release: number; minutes?: number; years?: number }): Answer {
  const rain: Rain = {
    minutes, depth: 54, intensity: (54 * 60) / minutes, inflow,
  };
  const shape = { ...HOLDINGS[kind].shape, depth };
  const room = roomIn(rain, release, shape);
  const need: Need = {
    years, coefficient: 0.5, release, peak: inflow * 2, worst: room && { rain, room },
  };
  return answerFor(need, kind, shape);
}
const heldIn = (answer: Answer): Answer & { held: Held } => answer as Answer & { held: Held };
const pond = heldIn(answerTo('pond', 1.5, { inflow: 700, release: 250 }));

describe('amounts', () => {
  it('have units that fit their size', () => {
    expect([0.123, 12.34, 1694.4, 23_456].map((volume) => plain(volumeName(volume)))).toEqual(['0.123 m³', '12.3 m³', '1,690 m³', '23,500 m³']);
    expect([0.034, 0.5, 0.994, 0.996, 1.25, 1.5].map((depth) => plain(depthName(depth)))).toEqual(['3 cm', '50 cm', '99 cm', '1 m', '1.25 m', '1.5 m']);
    expect([7.24, 9.94, 9.96, 58.2, 279.4].map((side) => plain(sideName(side)))).toEqual(['7.2 m', '9.9 m', '10 m', '58 m', '279 m']);
    expect([52.4, 99.4, 99.6, 324, 1440].map((mm) => plain(holeName(mm)))).toEqual(['52 mm', '99 mm', '10 cm', '32 cm', '1.4 m']);
  });

  it('tell the time', () => {
    expect([10, 53, 60, 79, 119, 120, 750, 1440].map((minutes) => plain(rainName(minutes)))).toEqual(['10 minutes', '53 minutes', '1 hour', '79 minutes', '119 minutes', '2 hours', '12.5 hours', '24 hours']);
    expect([0.2, 1.2, 52.4, 59.8, 61, 89.4, 90, 210, 600, 2849, 2880, 14_500].map((minutes) => plain(waitName(minutes)))).toEqual(['1 minute', '1 minute', '52 minutes', '1 hour', '61 minutes', '89 minutes', '1.5 hours', '3.5 hours', '10 hours', '47 hours', '2 days', '10 days']);
    expect([0, 0.99, 53.9, 60, 130, 1439, 1440, 1700].map((minutes) => plain(clockName(minutes)))).toEqual(['0 min', '0 min', '53 min', '1 h 0 min', '2 h 10 min', '23 h 59 min', '1 d 0 h', '1 d 4 h']);
  });
});

describe('the answer', () => {
  it('says how much, or that nothing has to wait', () => {
    expect(plain(headline(pond))).toMatch(/^About [\d,]+ cubic metres$/);
    expect(plain(headline(answerTo('pond', 1.5, { inflow: 100, release: 1, minutes: 1440 })))).toMatch(/^At least [\d,]+ cubic metres$/);
    expect((['pond', 'tank', 'lot'] as const).map((kind) => headline(answerTo(kind, 1.5, { inflow: 100, release: 100 })))).toEqual(['No pond needed', 'No tank needed', 'Nothing to hold back']);
    expect(plain(headline({ ...pond, held: { ...pond.held, room: { ...pond.held.room, volume: 1.001 } } }))).toBe('About 1 cubic metre');
  });

  it.each([
    // An NHL rink has 1,517 m² of ice, and boards of 1.07 m.
    [0.003, 'that fills less than one bathtub of 150 litres.'],
    [0.15, 'that fills 1 bathtub of 150 litres.'],
    [0.9, 'that fills 6 bathtubs of 150 litres.'],
    [15.1, 'that fills 101 bathtubs of 150 litres.'],
    [15.2, 'poured into an NHL rink, it would stand 1 cm deep.'],
    [758, 'poured into an NHL rink, it would stand 50 cm deep.'],
    [1618, 'that fills an NHL rink to the top of its boards.'],
    [2427, 'that fills 1.5 NHL rinks to the top of their boards.'],
    [19_400, 'that fills 12 NHL rinks to the top of their boards.'],
  ])('is something to picture: %d m³', (volume, expected) => {
    expect(plain(pictureSentence({ ...pond.held, room: { ...pond.held.room, volume } }))).toBe(expected);
  });
});

describe('what that means', () => {
  it('says why that much may leave', () => {
    const rest = ' With nothing to hold it back, the site would send off up to 1.4 m³/s, 5.6 times as much.';
    expect(plain(leaveSentence(pond, { kind: 'field2' }))).toBe(`250 L/s, as much as this land sent off as a field in a 2-year storm.${rest}`);
    expect(plain(leaveSentence(pond, { kind: 'field' }))).toBe(`250 L/s, as much as this land sent off as a field in the same storm.${rest}`);
    expect(plain(leaveSentence(pond, { kind: 'flow', flow: 250 }))).toBe(`250 L/s, as you set it.${rest}`);
    expect(plain(leaveSentence(pond, { kind: 'rate', flow: 50 }))).toBe(`250 L/s, or 50 L/s for each hectare.${rest}`);
    expect(plain(leaveSentence(answerTo('pond', 1.5, { inflow: 50, release: 250 }), { kind: 'field2' }))).toBe('250 L/s, as much as this land sent off as a field in a 2-year storm. The site sends off no more than 100 L/s, so nothing has to wait.');
  });

  it('says how much land it takes', () => {
    expect(plain(landSentence(pond, 5))).toMatch(/^When it’s full, the water is \d+ m long and \d+ m wide\. With a dry edge 30 cm higher all around, the pond takes \d(\.\d)?% of the site\.$/);
    expect(plain(landSentence(heldIn(answerTo('tank', 2, { inflow: 70, release: 26 })), 0.5))).toMatch(/^If it’s square, it’s (\d+(\.\d)? m) by \1 inside\. It can lie under a lawn or a parking lot, so it takes none\.$/);
    // So little water that a pond with these sides comes to a point.
    const tiny = heldIn(answerTo('pond', 1.5, { inflow: 4, release: 1.5, minutes: 30 }));
    expect(plain(landSentence(tiny, 0.03))).toMatch(/^So little water comes to a point before it’s 1\.5 m deep\. At its deepest, \d+ cm, the water is/);
    const lot = (inflow: number, hectares: number): string => plain(landSentence(heldIn(answerTo('lot', 0.25, { inflow, release: 26, minutes: 45 })), hectares));
    expect(lot(96, 0.5)).toMatch(/^4 puddles up to 25 m across, each over its own catch basin, on asphalt with a 2% slope\. They cover \d+% of the site\.$/);
    // (40 − 26) L/s for 45 minutes are 37.8 m³. The puddle with that much is 22.5 m across and 22.5 cm deep.
    expect(lot(40, 0.5)).toBe('One puddle 22 m across, on asphalt with a 2% slope. So little water gets only 22 cm deep. It covers 10% of the site.');
    // 52.1 m³ fill one of the full depth.
    expect(lot(26 + 52.1 / 2.7, 0.5)).toBe('One puddle 25 m across, on asphalt with a 2% slope. It covers 13% of the site.');
    expect(lot(96, 0.1)).toMatch(/They cover more than the whole site, so a parking lot can’t hold it all\.$/);
  });

  it('counts a last puddle only when there is something in it', () => {
    expect([0.2, 1, 1.04, 1.06, 3.63, 34.05, 34.06].map(puddleCount)).toEqual([1, 1, 1, 2, 4, 34, 35]);
  });

  it('says which rain fills it', () => {
    const start = (minutes: string): string => `The hardest ${minutes} in 100 years on average, with 54 mm of rain.`;
    const of = (minutes: number): string => plain(rainSentence(pond, { ...pond.held, rain: { ...pond.held.rain, minutes } }));
    expect(of(53)).toBe(`${start('53 minutes')} Shorter rain is harder but brings less. Longer rain brings more, but more of it gets away while it falls.`);
    expect(of(60)).toMatch(/^The hardest hour in 100 years on average, with 54 mm of rain\./);
    expect(of(10)).toBe(`${start('10 minutes')} Longer rain is gentler, and the outlet keeps up with it better.`);
    expect(of(1440)).toBe(`${start('24 hours')} So little may leave that longer rain would need even more room, but ECCC’s data stops there. Take the answer as the least it needs.`);
  });

  it('says what hole lets it out', () => {
    expect(plain(holeSentence(pond, pond.held))).toBe('One 31 cm across, at the bottom. It lets out 250 L/s when the water is 1.5 m deep, and less when it’s lower.');
    const small = heldIn(answerTo('pond', 1.5, { inflow: 700, release: 5 }));
    // 0.6 × π/4 × 0.075² × √(2 × 9.81 × 1.5) = 14.4 L/s
    expect(plain(holeSentence(small, small.held))).toBe('One only 44 mm across, and holes that small clog. Most cities in Ontario take none under 75 mm. That one lets out 14.4 L/s, 2.9 times what may leave.');
    const shallow = heldIn(answerTo('pond', 0.3, { inflow: 700, release: 250 }));
    expect(plain(holeSentence(shallow, shallow.held))).toBe('No round one. It would have to be 47 cm across, more than the water is deep. This takes a wide opening, such as a weir.');
    const lot = heldIn(answerTo('lot', 0.25, { inflow: 96, release: 26 }));
    expect(plain(holeSentence(lot, lot.held))).toBe('One 10 cm across, 1.2 m under the asphalt. That deep, it lets out nearly its full 26 L/s as soon as there’s a puddle.');
    const big = heldIn(answerTo('lot', 0.25, { inflow: 9000, release: 1000 }));
    expect(plain(holeSentence(big, big.held))).toBe('It would have to be 63 cm across, too big for one catch basin. Several would have to share the work.');
  });

  it('says when it is empty', () => {
    expect(plain(emptySentence(pond, { ...pond.held, empty: 186 }))).toBe('About 3.1 hours after the rain stops. If the next storm comes sooner, part of the room is still taken.');
    const lot = heldIn(answerTo('lot', 0.25, { inflow: 96, release: 26, minutes: 45 }));
    expect(plain(emptySentence(lot, { ...lot.held, empty: 120 }))).toBe('About 2 hours after the rain stops. That’s 2.8 hours of water on the asphalt in all. Ontario’s guide says it’s usually kept under an hour.');
    expect(plain(emptySentence(lot, { ...lot.held, empty: 12 }))).toBe('About 12 minutes after the rain stops. That’s 57 minutes of water on the asphalt in all. By Ontario’s guide it’s usually kept under an hour, and this is.');
  });

  it('says whether it may be that deep', () => {
    expect([1.5, 2, 2.01, 3, 3.01].map((depth) => /^By Ontario|^Only in|^Not by/.exec(deepSentence('pond', depth))?.[0])).toEqual(['By Ontario', 'By Ontario', 'Only in', 'Only in', 'Not by']);
    expect([0.25, 0.26, 0.3, 0.31].map((depth) => /^Mississauga|^Not in|^Ontario/.exec(deepSentence('lot', depth))?.[0])).toEqual(['Mississauga', 'Not in', 'Not in', 'Ontario']);
    expect(deepSentence('tank', 5)).toMatch(/^Yes, if/);
  });

  it('says how far off it may be', () => {
    expect(plain(rangeSentence([1342, 2071], 77))).toBe('With 77 years of data, the rain alone makes it anywhere from 1,340 to 2,070 m³. How much of it runs off is an estimate on top of that.');
    expect(plain(rangeSentence([0, 71], 12))).toContain('anywhere from nothing to 71 m³.');
  });

  it('never has a number that is none, whatever is asked', () => {
    for (const kind of ['pond', 'tank', 'lot'] as const) {
      for (const depth of kind === 'lot' ? [0.05, 0.25, 0.5] : [0.3, 1.5, 5]) {
        for (const inflow of [0.02, 1, 100, 30_000]) {
          for (const share of [0.0001, 0.3, 0.999, 1.5]) {
            for (const minutes of [10, 61, 1440]) {
              const answer = answerTo(kind, depth, { inflow, release: inflow * share, minutes });
              const said = [headline(answer), leaveSentence(answer, { kind: 'field2' }), deepSentence(kind, depth)];
              if (answer.held) {
                const { held } = answer;
                said.push(pictureSentence(held), landSentence({ ...answer, held }, 2), rainSentence(answer, held), holeSentence(answer, held), emptySentence(answer, held));
              }
              expect(unlucky(plain(said.join(' ')))).toEqual([]);
            }
          }
        }
      }
    }
  });
});

describe('what is typed', () => {
  const problemOf = (reading: ReturnType<typeof readArea>): string => (reading.ok ? 'fine' : plain(reading.problem));

  it('is an area of up to 40 ha', () => {
    expect([readArea('5', 'ha'), readArea(' 0,5 ha ', 'ha'), readArea('100,000 m2', 'm2'), readArea('98.8 acres', 'ac')].map((reading) => reading.ok && reading.value)).toEqual([5, 0.5, 100_000, 98.8]);
    expect(problemOf(readArea('40', 'ha'))).toBe('fine');
    expect(problemOf(readArea('41', 'ha'))).toBe('That’s too big for this method. Above 40 ha, Toronto accepts only computer models for storage.');
    expect(problemOf(readArea('9', 'm2'))).toBe('Type an area of at least 10 m².');
    expect(problemOf(readArea('', 'ha'))).toBe('Type how big the site is.');
    expect(problemOf(readArea('big', 'ha'))).toBe('That isn’t an area. Try something like 5.');
  });

  it('is a depth that fits what holds the water', () => {
    expect([readDepth('1.5 m', 'pond'), readDepth('25cm', 'lot')].map((reading) => reading.ok && reading.value)).toEqual([1.5, 25]);
    expect(problemOf(readDepth('6', 'tank'))).toBe('Type a depth from 0.3 to 5 m.');
    expect(problemOf(readDepth('1.5', 'lot'))).toBe('Type a depth from 5 to 50 cm.');
    expect(problemOf(readDepth('', 'pond'))).toBe('Type how deep the water may get.');
    expect(problemOf(readDepth('deep', 'lot'))).toBe('That isn’t a depth. Try something like 25.');
  });

  it('is a flow that empties it', () => {
    expect([readFlow('60'), readFlow('60 L/s'), readFlow('2.5 L/s/ha')].map((reading) => reading.ok && reading.value)).toEqual([60, 60, 2.5]);
    expect(problemOf(readFlow('0'))).toBe('Type a flow of at least 0.1 L/s. With no way out, the water would stay.');
    expect(problemOf(readFlow('100001'))).toBe('Type a flow up to 100,000 L/s.');
    expect(problemOf(readFlow(''))).toBe('Type how many litres a second may leave.');
    expect(problemOf(readFlow('lots'))).toBe('That isn’t a flow. Try something like 100.');
  });
});
