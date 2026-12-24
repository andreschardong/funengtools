// Several parts in one chart: a strip for each kind of part, a line for each part, and a colour that stays with its part.
import { key } from '../../compare/model';
import type { Ref } from '../edit/objects';
import { familyOf } from '../edit/objects';
import type { Output } from '../results/read';
import { MEASURES, throughRun } from './theme';
import type { Measure, Themed } from './theme';

/** As many lines as a strip takes. More colours than this cannot be told apart, and more lines cannot be read. */
export const SERIES = 8;
export const KINDS: readonly Themed[] = ['link', 'node', 'area'];
/** What each kind of part has a line of through a run. */
export const TIMED: Record<Themed, readonly Measure[]> = {
  link: MEASURES.filter(({ of, timed }) => of === 'link' && timed),
  node: MEASURES.filter(({ of, timed }) => of === 'node' && timed),
  area: MEASURES.filter(({ of, timed }) => of === 'area' && timed),
};
/** The kind that a part is drawn as, or null for a rain gauge, which the results know nothing of. */
export const themedOf = ({ kind }: Ref): Themed | null => {
  const family = familyOf(kind);
  return family === 'subcatchment' ? 'area' : family === 'gage' ? null : family;
};

/**
 * The colour of each line, as a number from 1: a part keeps the one it has while it stays in the chart, and a new part
 * takes the first that is free. A part gets none when all are taken. So taking one part out never repaints the others.
 */
export function slotsOf(before: ReadonlyMap<string, number>, names: readonly string[], most = SERIES): Map<string, number> {
  const kept = new Map<string, number>();
  for (const name of names) {
    const slot = before.get(key(name));
    if (slot !== undefined && slot >= 1 && slot <= most && ![...kept.values()].includes(slot)) kept.set(key(name), slot);
  }
  for (const name of names) {
    if (kept.has(key(name))) continue;
    const taken = new Set(kept.values());
    let free = 1;
    while (taken.has(free)) free += 1;
    if (free > most) break;
    kept.set(key(name), free);
  }
  return kept;
}

export interface TogetherLine {
  name: string;
  slot: number;
  values: Float32Array;
}
export interface TogetherStrip {
  of: Themed;
  measure: Measure;
  lines: TogetherLine[];
  /** Parts of this kind that are in the group and have no line, by why: */
  left: {
    /** more of them than a strip takes, */
    over: string[];
    /** a part that has no such number: a pump is never "full", */
    without: string[];
    /** a part that the run knows nothing of: the model changed since. */
    missing: string[];
  };
}

/**
 * The lines of a group of parts: for each kind among them, the chosen measure of each part at every report time.
 * `slots` are the colours that the parts had before; the ones in use now come back in each strip's lines.
 */
export function together(group: readonly Ref[], output: Output, picks: Record<Themed, string>, slots: Record<Themed, ReadonlyMap<string, number>>, most = SERIES): TogetherStrip[] {
  return KINDS.flatMap((of): TogetherStrip[] => {
    const names = group.filter((ref) => themedOf(ref) === of).map(({ id }) => id);
    const measure = TIMED[of].find(({ id }) => id === picks[of]) ?? TIMED[of][0];
    if (names.length === 0 || !measure) return [];
    const known = new Set((of === 'area' ? output.subcatchments : of === 'node' ? output.nodes : output.links).map(({ id }) => key(id)));
    const read = names.map((name) => ({ name, values: throughRun(measure, output, name) }));
    const drawn = read.filter((line): line is { name: string; values: Float32Array } => line.values !== null);
    const given = slotsOf(slots[of], drawn.map(({ name }) => name), most);
    const lines = drawn.flatMap(({ name, values }) => {
      const slot = given.get(key(name));
      return slot === undefined ? [] : [{ name, slot, values }];
    });
    const none = read.filter(({ values }) => values === null).map(({ name }) => name);
    return [{
      of,
      measure,
      lines,
      left: {
        over: drawn.filter(({ name }) => !given.has(key(name))).map(({ name }) => name),
        without: none.filter((name) => known.has(key(name))),
        missing: none.filter((name) => !known.has(key(name))),
      },
    }];
  });
}
