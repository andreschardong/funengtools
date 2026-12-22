// The visitor's answers, kept in this browser so that a round goes on where it was left. Nothing is sent anywhere.
const KEY = 'can-you-spot-a-100-year-storm';

export interface Memory {
  /** The answers given in a round so far, as rarity classes. */
  read: (round: number) => number[];
  write: (round: number, answers: readonly number[]) => void;
  /** The rounds with all their answers. */
  done: () => Set<number>;
}

type Kept = Record<string, unknown>;

/** `store` is a function because just naming localStorage fails where a browser blocks it. */
export function createMemory(length: number, store: () => Storage = () => localStorage): Memory {
  /** What was written in this visit, for browsers that keep nothing. */
  let kept: Kept = {};
  const load = (): Kept => {
    try {
      const saved: unknown = JSON.parse(store().getItem(KEY) ?? '{}');
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) kept = saved as Kept;
    } catch {
      // Blocked or damaged: go on with what is known.
    }
    return kept;
  };
  const valid = (value: unknown): number[] => (Array.isArray(value) && value.length <= length && value.every((answer) => Number.isInteger(answer) && answer >= 1 && answer <= 5) ? value : []);

  return {
    read: (round) => valid(load()[round]),
    write(round, answers) {
      kept = { ...load(), [round]: answers };
      try {
        store().setItem(KEY, JSON.stringify(kept));
      } catch {
        // Then the round lasts as long as the page.
      }
    },
    done: () => new Set(Object.entries(load()).filter(([, answers]) => valid(answers).length === length).map(([round]) => Number(round))),
  };
}
