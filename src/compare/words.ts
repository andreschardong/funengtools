// How the page says what it found.
import { numeral } from '../shared/numbers';
import type { Difference } from './diff';
import type { Finding, Item } from './checks';
import { KINDS, plural, unitText } from './parts';
import type { Kind, Unit } from './parts';
import type { Model } from './model';

export const count = (number: number, one: string, many = `${one}s`): string => `${number.toLocaleString('en-CA')} ${number === 1 ? one : many}`;

/** "a, b and c" */
export const list = (parts: readonly string[]): string => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);

const ofKind = (kind: Kind, number: number): string => {
  const name = number === 1 ? kind : plural(kind);
  return `${number.toLocaleString('en-CA')} ${/^(LID|RDII)/.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1)}`;
};

/** "3 conduits, 1 junction and 2 options" */
export function summaryOf(differences: readonly Difference[]): string {
  const counts = new Map<Kind, number>();
  for (const { kind } of differences) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  return list(KINDS.filter((kind) => counts.has(kind)).map((kind) => ofKind(kind, counts.get(kind) as number)));
}

export const valueText = (text: string | null, unit: Unit, model: Model): string => {
  if (text === null) return 'none';
  const suffix = unitText(unit, model);
  if (!suffix || !/^[-+.\d]/.test(text)) return text;
  return suffix === '%' ? `${text}%` : `${text} ${suffix}`;
};

export function percentText(percent: number | null): string {
  if (percent === null) return '';
  if (Math.abs(percent) >= 1000) return `× ${numeral(percent / 100 + 1, 0)}`;
  const rounded = numeral(Math.abs(percent), Math.abs(percent) < 10 ? 1 : 0);
  return `${percent < 0 ? '−' : '+'}${rounded}%`;
}

export const titleOf = ({ one, many, items }: Finding): string => count(items.length, one, many);

/** The same trouble with the same part, whatever its numbers. */
const same = (id: string, { kind, name }: Item): string => `${id}\n${kind}\n${name.toUpperCase()}`;
/** The items of `now` that the older version did not have yet. */
export function freshOf(before: readonly Finding[] | null, now: readonly Finding[]): Set<Item> {
  if (!before) return new Set();
  const known = new Set(before.flatMap(({ id, items }) => items.map((item) => same(id, item))));
  return new Set(now.flatMap(({ id, items }) => items.filter((item) => !known.has(same(id, item)))));
}
