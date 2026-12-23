// What is different between two versions of a model.
import { key, numberOf, rowsOf } from './model';
import type { Model } from './model';
import { DRAWING, KINDS, partsOf } from './parts';
import type { Kind, Part, Unit, Value } from './parts';

export interface Change {
  label: string;
  /** Null where that version has no such value. */
  before: string | null;
  after: string | null;
  unit: Unit;
  /** How far a number moved, in percent of what it was, or null where that says nothing. */
  percent: number | null;
}

export interface Difference {
  kind: Kind;
  name: string;
  /** The name it had, when it only got a new one. */
  was: string | null;
  how: 'added' | 'removed' | 'changed' | 'renamed';
  changes: readonly Change[];
}

/** What SWMM takes when the end of a line is left out. */
const LEFT_OUT = ['', '*', '0', 'NO'];
const LEFT_OUT_OF: Record<string, string> = { Barrels: '1', Routed: '100', 'Clogged': '0', 'Units factor': '1', 'Scale factor': '1', 'Snow factor': '1' };

function saysNothing(label: string, value: Value): boolean {
  const number = numberOf(value.text);
  return LEFT_OUT.includes(number === null ? key(value.text) : String(number)) || (LEFT_OUT_OF[label] !== undefined && number === Number(LEFT_OUT_OF[label]));
}

/** "0.013" and ".0130" are the same, and so are "Circular" and "CIRCULAR". */
export function sameText(a: string, b: string): boolean {
  if (a === b) return true;
  const [first, second] = [numberOf(a), numberOf(b)];
  if (first !== null && second !== null) return first === second;
  if (/\s/.test(a) && /\s/.test(b)) {
    const [left, right] = [a.split(/\s+/), b.split(/\s+/)];
    return left.length === right.length && left.every((word, i) => sameText(word, right[i] as string));
  }
  return key(a) === key(b);
}

const isRow = (label: string): boolean => label.startsWith('Row ');
/** Rows as text in which equal rows are equal. */
const plain = (text: string): string => text.split(/\s+/).map((word) => numberOf(word) ?? key(word)).join(' ');

/** A list that got a row in the middle has one more row, and not a change in every row after it. */
function compareRows(before: Part, after: Part): Change[] {
  const rows = ({ values }: Part): string[] => [...values].filter(([label]) => isRow(label)).map(([, { text }]) => text);
  const [old, now] = [rows(before), rows(after)];
  if (old.map(plain).join('\n') === now.map(plain).join('\n')) return [];
  const left = (from: readonly string[], other: readonly string[]): string[] => {
    const counts = new Map<string, number>();
    for (const row of other) counts.set(plain(row), (counts.get(plain(row)) ?? 0) + 1);
    return from.filter((row) => {
      const count = counts.get(plain(row)) ?? 0;
      counts.set(plain(row), count - 1);
      return count <= 0;
    });
  };
  const [gone, fresh] = [left(old, now), left(now, old)];
  const show = (rowsShown: readonly string[], all: readonly string[]): string => {
    if (!rowsShown.length) return `${all.length} ${all.length === 1 ? 'row' : 'rows'}`;
    return `${rowsShown.slice(0, 3).join('; ')}${rowsShown.length > 3 ? ` and ${rowsShown.length - 3} more` : ''}`;
  };
  if (!gone.length && !fresh.length) return [{ label: 'Order of the rows', before: 'as it was', after: 'different', unit: '', percent: null }];
  return [{ label: `Rows (${old.length} before, ${now.length} after)`, before: show(gone, old), after: show(fresh, now), unit: '', percent: null }];
}

function compareParts(before: Part, after: Part): Change[] {
  const changes: Change[] = [];
  for (const label of new Set([...before.values.keys(), ...after.values.keys()])) {
    if (isRow(label)) continue;
    const [old, now] = [before.values.get(label), after.values.get(label)];
    if (old && now ? sameText(old.text, now.text) : saysNothing(label, (old ?? now) as Value)) continue;
    const [from, to] = [numberOf(old?.text), numberOf(now?.text)];
    changes.push({
      label,
      before: old?.text || null,
      after: now?.text || null,
      unit: (now ?? old)?.unit ?? '',
      // An elevation has no meaningful percentage: it depends on where zero is.
      percent: from && to !== null && !/elevation|level|offset/i.test(label) ? ((to - from) / Math.abs(from)) * 100 : null,
    });
  }
  return [...changes, ...compareRows(before, after)];
}

/** Things of these kinds are told apart by more than their name, so an equal one under another name was renamed. */
const NAMED: readonly Kind[] = ['Rain gauge', 'Subcatchment', 'Conduit', 'Junction', 'Outfall', 'Storage', 'Pump', 'Orifice', 'Weir', 'Outlet', 'Time series', 'Curve', 'Transect'];

const REFERS = ['From', 'To', 'Outlet', 'Rain gauge', 'Time series', 'Transect', 'Pump curve', 'Storage curve', 'Shape curve', 'Water goes to', 'Diverts to'];

export function differencesOf(before: Model, after: Model): Difference[] {
  const [old, now] = [partsOf(before), partsOf(after)];
  const found: Difference[] = [];
  const removed: Part[] = [];
  const added: Part[] = [];
  for (const [id, part] of old) {
    const match = now.get(id);
    if (!match) {
      removed.push(part);
      continue;
    }
    const changes = compareParts(part, match);
    if (changes.length) found.push({ kind: part.kind, name: match.name, was: null, how: 'changed', changes });
  }
  for (const [id, part] of now) if (!old.has(id)) added.push(part);

  const signature = ({ kind, values }: Part): string => `${kind}\n${[...values].map(([label, { text }]) => `${label}=${plain(text)}`).join('\n')}`;
  const waiting = new Map<string, Part[]>();
  for (const part of removed) if (NAMED.includes(part.kind)) waiting.set(signature(part), [...(waiting.get(signature(part)) ?? []), part]);
  const renamed = new Set<Part>();
  for (const part of added) {
    const twins = waiting.get(signature(part));
    // Two equal things that both went away: which of them is this one? Then it is safer to call it new.
    const twin = twins?.length === 1 ? twins[0] : undefined;
    if (twin && !renamed.has(twin)) {
      renamed.add(twin);
      found.push({ kind: part.kind, name: part.name, was: twin.name, how: 'renamed', changes: [] });
    } else found.push({ kind: part.kind, name: part.name, was: null, how: 'added', changes: compareParts({ ...part, values: new Map() }, part) });
  }
  for (const part of removed) if (!renamed.has(part)) found.push({ kind: part.kind, name: part.name, was: null, how: 'removed', changes: compareParts(part, { ...part, values: new Map() }) });

  // A pipe that only follows its maintenance hole to a new name has not changed.
  const names = new Map(found.filter(({ how }) => how === 'renamed').map(({ was, name }) => [key(was as string), key(name)]));
  const follows = ({ label, before: from, after: to }: Change): boolean => REFERS.includes(label) && from !== null && to !== null && names.get(key(from)) === key(to);
  const kept = found
    .map((difference) => (difference.how === 'changed' ? { ...difference, changes: difference.changes.filter((change) => !follows(change)) } : difference))
    .filter(({ how, changes }) => how !== 'changed' || changes.length > 0);

  const order = ['removed', 'added', 'renamed', 'changed'];
  return kept.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || order.indexOf(a.how) - order.indexOf(b.how) || a.name.localeCompare(b.name, 'en', { numeric: true }));
}

/** How many things moved on the map. SWMM does not calculate with the map. */
export function movedOnMap(before: Model, after: Model): number {
  let moved = 0;
  for (const section of DRAWING) {
    const byName = (model: Model): Map<string, string> => {
      const places = new Map<string, string>();
      for (const row of rowsOf(model, section)) places.set(key(row[0] as string), `${places.get(key(row[0] as string)) ?? ''}\n${plain(row.slice(1).join(' '))}`);
      return places;
    };
    const [old, now] = [byName(before), byName(after)];
    for (const [name, place] of now) if (old.has(name) && old.get(name) !== place) moved += 1;
  }
  return moved;
}
