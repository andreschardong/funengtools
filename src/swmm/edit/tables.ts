// The tables of a model, time series and curves, as text with one reading a line: what a person types, or pastes from a
// spreadsheet.
import { key, numberOf, rowsOf } from '../../compare/model';
import type { Model, Row } from '../../compare/model';
import { modelOf, once, replaceRows } from './doc';
import type { Doc } from './doc';

export type Outcome = Doc | { problem: string };

const isDate = (word: string): boolean => /^\d{1,2}[/-]\d{1,2}[/-]\d{4}$/.test(word);
const isTime = (word: string): boolean => numberOf(word) !== null || /^\d+:\d{1,2}(:\d{1,2})?$/.test(word);
/** "12,5" is twelve and a half to somebody whose spreadsheet writes it that way. */
export const plain = (word: string): string => (/^[-+]?\d*,\d+$/.test(word) ? word.replace(',', '.') : word);
const named = (name: string) => (row: Row): boolean => key(row[0] ?? '') === key(name);

export const seriesNames = (model: Model): readonly string[] => once(model, 'series', () => [...new Map(rowsOf(model, 'TIMESERIES').map(([name]) => [key(name ?? ''), name ?? ''])).values()]);

/** A time series as lines of a time and a value, with a date before them where the file has one. Or the file it reads. */
export function seriesOf(model: Model, name: string): { text: string } | { file: string } {
  const lines: string[] = [];
  for (const row of rowsOf(model, 'TIMESERIES').filter(named(name))) {
    if (key(row[1] ?? '') === 'FILE') return { file: row[2] ?? '' };
    for (let i = 1; i < row.length;) {
      const date = isDate(row[i] as string) ? row[i] as string : null;
      if (date !== null) i += 1;
      if (i >= row.length) break;
      lines.push([date, row[i], row[i + 1] ?? ''].filter((word) => word !== null).join('  '));
      i += 2;
    }
  }
  return { text: lines.join('\n') };
}

const wordsOf = (line: string): string[] => line.trim().split(/[\s;]+/).filter((word) => word !== '').map(plain);

export function setSeries(doc: Doc, name: string, text: string): Outcome {
  const rows: string[][] = [];
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    const found = wordsOf(line);
    if (found.length === 0) continue;
    const at = `Line ${i + 1}`;
    if (found.length !== 2 && found.length !== 3) return { problem: `${at} has ${found.length === 1 ? 'one word' : `${found.length} words`}. A reading is a time and a value, such as 0:10 12.5.` };
    const date = found.length === 3 ? found[0] as string : null;
    const [time, value] = found.slice(-2) as [string, string];
    if (date !== null && !isDate(date)) return { problem: `${at}: ${date} is not a date. Write it as month/day/year, such as 07/01/2026.` };
    if (!isTime(time)) return { problem: `${at}: ${time} is not a time. Write 0:10, or 0.25 for a quarter of an hour.` };
    if (numberOf(value) === null) return { problem: `${at}: ${value} is not a number.` };
    rows.push([name, ...(date === null ? [] : [date]), time, value]);
  }
  if (rows.length === 0) return { problem: 'A series needs at least one reading.' };
  const next = replaceRows(doc, 'TIMESERIES', named(name), rows);
  const problem = orderProblem(seriesPoints(modelOf(next), name), 'series');
  return problem === null ? next : { problem };
}

export interface Point { x: number; y: number }

/** The readings of a series as hours from the start of its first day, and their values. Nothing for one that is read from a file. */
export function seriesPoints(model: Model, name: string): Point[] {
  const series = seriesOf(model, name);
  if ('file' in series) return [];
  let day = 0;
  let first: number | null = null;
  return series.text.split('\n').flatMap((line) => {
    const words = line.split(/\s+/);
    const [time, value] = words.slice(-2) as [string, string];
    if (words.length === 3) {
      const [month, date, year] = (words[0] as string).split(/[/-]/).map(Number) as [number, number, number];
      const at = Date.UTC(year, month - 1, date) / 3_600_000;
      first ??= at;
      day = at - first;
    }
    const parts = time.split(':').map(Number);
    const hours = parts.length === 1 ? Number(time) : (parts[0] ?? 0) + (parts[1] ?? 0) / 60 + (parts[2] ?? 0) / 3600;
    return numberOf(value) === null || !Number.isFinite(hours) ? [] : [{ x: day + hours, y: Number(value) }];
  });
}

/** The points of a curve: the first number of each line and the second. */
export const curvePoints = (model: Model, name: string): Point[] => curveOf(model, name).text.split('\n').flatMap((line) => {
  const [x, y] = line.split(/\s+/).map((word) => numberOf(word));
  return x === null || x === undefined || y === null || y === undefined ? [] : [{ x, y }];
});

/**
 * What SWMM stops at in the numbers of a table: the times of a series and the first numbers of a curve go up, each
 * more than the one before (table_validate in table.c).
 */
export function orderProblem(points: readonly Point[], kind: 'series' | 'curve'): string | null {
  const at = points.findIndex((point, i) => i > 0 && point.x <= (points[i - 1] as Point).x);
  if (at < 0) return null;
  return kind === 'series'
    ? `Reading ${at + 1} is not later than reading ${at}. The times of a series go up, and a date before a time says which day it is.`
    : `Line ${at + 1} begins with ${points[at]?.x}, after ${points[at - 1]?.x}. The first numbers of a curve go up.`;
}

export const CURVE_TYPES = ['STORAGE', 'SHAPE', 'DIVERSION', 'TIDAL', 'PUMP1', 'PUMP2', 'PUMP3', 'PUMP4', 'PUMP5', 'RATING', 'CONTROL', 'WEIR'] as const;

/** The curves of a model with their kind, which the file gives once, in the first line of each. */
export const curvesOf = (model: Model): readonly { name: string; type: string }[] => once(model, 'curves', () => {
  const found = new Map<string, { name: string; type: string }>();
  for (const [name, type] of rowsOf(model, 'CURVES')) if (name !== undefined && !found.has(key(name))) found.set(key(name), { name, type: key(type ?? '') });
  return [...found.values()];
});

export function curveOf(model: Model, name: string): { type: string; text: string } {
  const lines: string[] = [];
  let type = '';
  rowsOf(model, 'CURVES').filter(named(name)).forEach((row, i) => {
    const typed = i === 0 && numberOf(row[1]) === null;
    if (typed) type = key(row[1] ?? '');
    for (let at = typed ? 2 : 1; at + 1 < row.length; at += 2) lines.push(`${row[at]}  ${row[at + 1]}`);
  });
  return { type, text: lines.join('\n') };
}

export function setCurve(doc: Doc, name: string, type: string, text: string, [first, second]: readonly [string, string] = ['first number', 'second number']): Outcome {
  const pairs: [string, string][] = [];
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    const found = wordsOf(line);
    if (found.length === 0) continue;
    if (found.length !== 2) return { problem: `Line ${i + 1} has ${found.length === 1 ? 'one number' : `${found.length} words`}. Each line is the ${first}, then the ${second}.` };
    const wrong = found.find((word) => numberOf(word) === null);
    if (wrong !== undefined) return { problem: `Line ${i + 1}: ${wrong} is not a number.` };
    pairs.push(found as [string, string]);
  }
  if (pairs.length === 0) return { problem: 'A curve needs at least one line.' };
  const problem = orderProblem(pairs.map(([x, y]) => ({ x: Number(x), y: Number(y) })), 'curve');
  if (problem !== null) return { problem };
  return replaceRows(doc, 'CURVES', named(name), pairs.map(([x, y], i) => (i === 0 ? [name, type, x, y] : [name, x, y])));
}

/** A name for a new table that no other table of its section has. */
export function freeName(doc: Doc, section: 'CURVES' | 'TIMESERIES', wanted: string): string {
  const taken = new Set(rowsOf(modelOf(doc), section).map(([name]) => key(name ?? '')));
  let name = wanted;
  for (let i = 2; taken.has(key(name)); i += 1) name = `${wanted}${i}`;
  return name;
}
