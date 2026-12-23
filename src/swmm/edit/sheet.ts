// Every part of one kind as a table: the same fields as the form of one part, a row a part, and a value that goes into
// many rows at once.
import { key, numberOf, rowsOf } from '../../compare/model';
import type { Model } from '../../compare/model';
import type { Doc } from './doc';
import { fieldsOf } from './fields';
import type { Field } from './fields';
import { HOME, cell, setCells } from './objects';
import type { Kind, Ref } from './objects';
import { plain } from './tables';

export const KINDS: readonly Kind[] = ['junction', 'outfall', 'storage', 'divider', 'conduit', 'pump', 'orifice', 'weir', 'outlet', 'subcatchment', 'gage'];
/** "11 pipes" needs more than an s for some of them. */
export const PLURALS: Record<Kind, string> = {
  junction: 'Junctions', outfall: 'Outfalls', storage: 'Storage units', divider: 'Dividers', conduit: 'Pipes', pump: 'Pumps', orifice: 'Orifices', weir: 'Weirs', outlet: 'Outlets',
  subcatchment: 'Subcatchments', gage: 'Rain gauges',
};
/** A value that needs the model read again for every row is not typed into more rows than this at once. */
export const SLOW = 400;

/** The parts of one kind, in the order of the file. A name that comes twice is one part, as it is for SWMM. */
export function refsOf(model: Model, kind: Kind): Ref[] {
  const seen = new Set<string>();
  return rowsOf(model, HOME[kind]).flatMap(([id]) => {
    if (id === undefined || seen.has(key(id))) return [];
    seen.add(key(id));
    return [{ kind, id }];
  });
}

/** What a row of the table has: the fields of the form without the place on the map, and without tables of their own. */
export const cellsOf = (doc: Doc, ref: Ref): Field[] => fieldsOf(doc, ref)
  .filter(({ title }) => title !== 'Place on the map')
  .flatMap(({ fields }) => fields.filter(({ type }) => type !== 'table'));

export interface Column {
  id: string;
  /** "Height / Diameter" when rows of different shapes call the same number differently. */
  label: string;
  unit: string;
  type: Field['type'];
  /** One word of one row: the table can sort by it. */
  at: { section: NonNullable<Field['at']>['section']; index: number } | null;
}

/** The columns that some rows need, in the order in which they first come. */
export function columnsOf(rows: readonly (readonly Field[])[]): Column[] {
  const columns = new Map<string, { labels: string[]; unit: string; type: Field['type']; at: Column['at'] }>();
  for (const fields of rows) {
    for (const { id, label, unit, type, at } of fields) {
      const column = columns.get(id);
      if (!column) columns.set(id, { labels: [label], unit: unit ?? '', type, at: at ? { section: at.section, index: at.index } : null });
      else {
        if (!column.labels.includes(label) && column.labels.length < 3) column.labels.push(label);
        if (!at) column.at = null;
        // A name in one row and a number in another: only what both take can be typed for both.
        if (column.type !== type) column.type = 'text';
      }
    }
  }
  return [...columns].map(([id, { labels, unit, type, at }]) => ({ id, label: labels.join(' / '), unit, type, at }));
}

/** The word of a column in every row of a kind, for sorting thousands of rows without a form for each. */
export function wordsOf(model: Model, kind: Kind, at: NonNullable<Column['at']>): Map<string, string> {
  const words = new Map<string, string>();
  for (const row of rowsOf(model, at.section)) {
    const name = key(row[0] ?? '');
    if (!words.has(name)) words.set(name, row[at.index] ?? '');
  }
  // What the file leaves out is what SWMM takes for it.
  for (const { id } of refsOf(model, kind)) if (!words.has(key(id))) words.set(key(id), cell(model, at.section, id, at.index));
  return words;
}

/** What was typed for a field, as the field takes it: one of its choices as the file spells it, or the text itself. */
function taken(field: Field, typed: string): string | { problem: string } {
  if (field.type !== 'choice') return typed;
  const found = (field.choices ?? []).find(([value]) => key(value) === key(typed.trim()));
  return found ? found[0] : { problem: typed.trim() === '' ? 'It needs one of the choices.' : `${typed.trim()} is not one of the choices.` };
}

/** Types a value into one field of one part, as the form of that part would. */
export function setOne(doc: Doc, ref: Ref, id: string, typed: string): Doc | { problem: string } {
  const field = cellsOf(doc, ref).find((own) => own.id === id);
  if (!field) return { problem: `${ref.id} has no such number.` };
  const value = taken(field, typed);
  return typeof value === 'string' ? field.set(doc, value) : value;
}

export type How = 'set' | 'add' | 'times';
/** `same` counts the parts whose number stays as it is: nothing times anything is nothing. */
export interface Typed { doc: Doc; changed: number; skipped: number; same: number }

/** A number without the tail that adding and multiplying leave behind: 0.013 × 1.1 is 0.0143. */
const tidy = (value: number): string => String(Number(value.toPrecision(10)));

/**
 * Types one value into the same field of several parts: into all that have the field, or into none when one of them
 * refuses it. The value is what the field gets, what is added to its number, or what the number is multiplied by. A part
 * of another shape or type may not have the field at all, and is passed over.
 */
export function setMany(doc: Doc, refs: readonly Ref[], id: string, typed: string, how: How = 'set'): Typed | { problem: string } {
  const having = refs.flatMap((ref) => {
    const field = cellsOf(doc, ref).find((own) => own.id === id);
    return field ? [{ ref, field }] : [];
  });
  if (having.length === 0) return { problem: 'None of these parts has that.' };
  const by = how === 'set' ? null : numberOf(plain(typed.trim()));
  if (how !== 'set' && by === null) return { problem: typed.trim() === '' ? 'It needs a number.' : `${typed.trim()} is not a number.` };
  // What each part gets. A part with no number there has nothing to add to.
  let same = 0;
  const wanted = having.flatMap(({ ref, field }) => {
    if (by === null) return [{ ref, field, value: typed }];
    const now = numberOf(field.value);
    if (now === null || field.type !== 'number') return [];
    const next = how === 'add' ? now + by : now * by;
    // A number that stays as it is needs no checking. A natural channel has roughness 0 in its row, because SWMM takes
    // the roughness of its transect, and that 0 must not stop the change for every other pipe.
    if (next === now) {
      same += 1;
      return [];
    }
    return [{ ref, field, value: tidy(next) }];
  });
  if (wanted.length === 0 && same === 0) return { problem: 'None of these parts has a number there.' };
  const skipped = refs.length - wanted.length - same;
  if (wanted.length === 0) return { doc, changed: 0, skipped, same };
  const named = (ref: Ref, problem: string): { problem: string } => ({ problem: wanted.length === 1 || by === null ? problem : `${ref.id}: ${problem}` });

  if (wanted.every(({ field }) => field.at)) {
    // One pass through the section, whatever the count.
    const words = new Map<string, string>();
    let section = HOME[refs[0]?.kind ?? 'junction'];
    let index = 0;
    for (const { ref, field, value } of wanted) {
      const at = field.at as NonNullable<Field['at']>;
      const choice = taken(field, value);
      if (typeof choice !== 'string') return named(ref, choice.problem);
      const read = at.read(choice);
      if ('problem' in read) return named(ref, read.problem);
      words.set(ref.id, read.word);
      [section, index] = [at.section, at.index];
    }
    return { doc: setCells(doc, section, index, words), changed: wanted.length, skipped, same };
  }
  if (wanted.length > SLOW) return { problem: `This one changes more than one number of a part, and the page takes it for ${SLOW} parts at a time. ${wanted.length.toLocaleString('en-CA')} are ticked.` };
  let now = doc;
  for (const { ref, value } of wanted) {
    const next = setOne(now, ref, id, value);
    if ('problem' in next) return named(ref, next.problem);
    now = next;
  }
  return { doc: now, changed: wanted.length, skipped, same };
}
