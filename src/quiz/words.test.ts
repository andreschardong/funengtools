import { describe, expect, it } from 'vitest';
import { createMemory } from './memory';
import { pointsFor, total } from './points';
import {
  choiceName, clue, hundredSentence, remark, result, summary, verdictOn,
} from './words';

const plain = (text: string): string => text.replaceAll('\u00a0', ' ');

describe('points', () => {
  it('go to the right answer and to its neighbours', () => {
    expect([1, 2, 3, 4, 5].map((answer) => pointsFor(answer, 3))).toEqual([0, 1, 2, 1, 0]);
    expect(total([2, 1, 0, 2, 2])).toBe(7);
  });
});

describe('the words of the quiz', () => {
  it('name the answers', () => {
    expect([1, 2, 3, 4, 5].map(choiceName)).toEqual(['2 to 10', '10 to 25', '25 to 50', '50 to 100', '100 or more']);
  });

  it('give the clue', () => {
    expect(plain(clue(31.08, 360))).toBe('In a typical year, the heaviest 6 hours there bring 31.1 mm.');
    expect(plain(clue(15, 60))).toBe('In a typical year, the heaviest hour there brings 15 mm.');
    expect(plain(clue(5.2, 5))).toBe('In a typical year, the heaviest 5 minutes there bring 5.2 mm.');
  });

  it('give the verdict', () => {
    expect(plain(verdictOn(2, 58))).toBe('Right! About a 1-in-58-year storm');
    expect(plain(verdictOn(1, 'over'))).toBe('Close! Rarer than 1 in 200 years');
    expect(plain(verdictOn(0, 2.4))).toBe('No. About once every 2 to 3 years');
    expect(plain(hundredSentence(81.3, 31.1, 360))).toBe('81.3 mm in 6 hours, 2.6 times what a typical year brings.');
  });

  it('put a storm on the scorecard', () => {
    expect(plain(summary(35, 360, 2.4))).toBe('35 mm in 6 hours, 1 in 2 to 3 years');
    expect(plain(summary(9.2, 5, 134))).toBe('9.2 mm in 5 minutes, 1 in 130 years');
    expect(plain(summary(96, 120, 'over'))).toBe('96 mm in 2 hours, over 200 years');
  });

  it('have something to say about every score', () => {
    const said = Array.from({ length: 11 }, (_, score) => remark(score));
    expect(new Set(said).size).toBe(4);
    expect(said[3]).toBe(said[4]);
    expect(said[8]).toBe(said[10]);
  });

  it('copy a result that fits in a message', () => {
    expect(result([2, 1, 0, 2, 2], 'https://example.com/?round=1')).toBe('Can you spot a 100-year storm? 7 out of 10\n🟦🟨⬜🟦🟦\nhttps://example.com/?round=1');
  });
});

describe('the memory of a browser', () => {
  const storage = (saved: string | null = null): Storage => {
    let value = saved;
    return { getItem: () => value, setItem: (_: string, text: string) => { value = text; } } as unknown as Storage;
  };

  it('keeps the answers of every round', () => {
    const store = storage();
    const memory = createMemory(5, () => store);
    expect(memory.read(1)).toEqual([]);
    memory.write(1, [3, 4]);
    memory.write(2, [1, 2, 3, 4, 5]);
    const later = createMemory(5, () => store);
    expect(later.read(1)).toEqual([3, 4]);
    expect(later.done()).toEqual(new Set([2]));
  });

  it('ignores what it cannot have written', () => {
    for (const saved of ['no json', '[]', 'null', '7', '{"1":[9]}', '{"1":"34"}', '{"1":[1,2,3,4,5,1]}', '{"1":[2.5]}']) {
      const memory = createMemory(5, () => storage(saved));
      expect(memory.read(1), saved).toEqual([]);
      expect(memory.done().size).toBe(0);
    }
  });

  it('works for as long as the page where nothing may be kept', () => {
    const memory = createMemory(5, () => { throw new Error('blocked'); });
    memory.write(7, [1, 2, 3, 4, 5]);
    expect(memory.read(7)).toEqual([1, 2, 3, 4, 5]);
    expect(memory.done()).toEqual(new Set([7]));
  });
});
