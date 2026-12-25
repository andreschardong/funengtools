// The tables of a model, time series and curves, as text with one reading a line: what a person types, or pastes from a
// spreadsheet.
import { MOST_WORDS, key, numberOf, numberRead, optionOf, rowsOf } from '../../compare/model';
import type { Model, Row } from '../../compare/model';
import { FOUR_DIGITS, dayOf, dayRead, hoursOf, hoursRead, midnightOf, readSeries, startOf, yearSays } from '../../compare/rain';
import type { SeriesRead } from '../../compare/rain';
import { asCut, changeRows, modelOf, once, onceIn, replaceRows, rowsNamed } from './doc';
import type { Doc } from './doc';

export type Outcome = Doc | { problem: string };

/** A word that looks like a date, as 07/01/2026 or JUL-01-2026. Whether there is such a day is for `dayOf` to say. */
const isDate = (word: string): boolean => /^(\d{1,2}|[a-z]{3})[/-]\d{1,2}[/-]\d{4}$/i.test(word);
/** "12,5" is twelve and a half to somebody whose spreadsheet writes it that way. */
export const plain = (word: string): string => (/^[-+]?\d*,\d+$/.test(word) ? word.replace(',', '.') : word);
const named = (name: string) => (row: Row): boolean => key(row[0] ?? '') === key(name);

/** The lines of a time series, a curve or a pattern. */
export const linesOf = (model: Model, section: 'TIMESERIES' | 'CURVES' | 'PATTERNS', name: string): readonly Row[] => rowsNamed(model, section).get(key(name)) ?? [];
/** The name of a time series as the last of its lines writes it, or nothing where the model has no such series. */
export const seriesNamed = (model: Model, name: string): string | undefined => linesOf(model, 'TIMESERIES', name).at(-1)?.[0];
export const seriesNames = (model: Model): readonly string[] => onceIn(model, 'TIMESERIES', 'names', () => [...rowsNamed(model, 'TIMESERIES').values()].map((rows) => rows.at(-1)?.[0] as string));

/** A time series as SWMM reads it. */
export const seriesRead = (model: Model, name: string): SeriesRead => onceIn(model, 'TIMESERIES', `read:${key(name)}`, () => readSeries(linesOf(asCut(model), 'TIMESERIES', name)));

/** A time series as lines of a time and a value, with a date before them where the file has one. Or the file it reads. */
export const seriesOf = (model: Model, name: string): { text: string } | { file: string } => onceIn(model, 'TIMESERIES', `text:${key(name)}`, () => {
  const lines: string[] = [];
  // A date that a line ends with goes for the reading that the next line begins with.
  let date: string | null = null;
  for (const row of linesOf(model, 'TIMESERIES', name)) {
    // Of more files than one SWMM reads the last.
    if (key(row[1] ?? '') === 'FILE') return { file: seriesRead(model, name).file ?? '' };
    for (let i = 1; i < row.length; i += 2) {
      const word = row[i] as string;
      if (isDate(word) || dayRead(word) !== null) {
        date = word;
        i += 1;
      }
      if (i >= row.length) break;
      lines.push([date, row[i], row[i + 1] ?? ''].filter((one) => one !== null).join('  '));
      date = null;
    }
  }
  return { text: lines.join('\n') };
});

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
    if (date !== null && dayOf(date) === null) return { problem: `${at}: ${date} is not a date. Write it as month/day/year, such as 07/01/2026.` };
    if (hoursOf(time) === null) return { problem: `${at}: ${time} is not a time. Write 0:10, or 0.25 for a quarter of an hour.` };
    if (numberOf(value) === null) return { problem: `${at}: ${value} is not a number.` };
    rows.push([name, ...(date === null ? [] : [date]), time, value]);
  }
  if (rows.length === 0) return { problem: 'A series needs at least one reading.' };
  const next = replaceRows(doc, 'TIMESERIES', named(name), rows);
  const problem = seriesProblem(modelOf(next), name);
  return problem === null ? next : { problem };
}

/** The file that a series is read from, on the line that names it. */
export function setSeriesFile(doc: Doc, name: string, typed: string): Outcome {
  const file = typed.trim().replace(/^"(.*)"$/, '$1');
  if (file === '') return { problem: 'It needs the name of a file.' };
  if (/[;"]/.test(file)) return { problem: 'SWMM reads no file name with a quote or a semicolon in it.' };
  return changeRows(doc, 'TIMESERIES', (row) => (named(name)(row) && key(row[1] ?? '') === 'FILE' ? [row[0] as string, row[1] as string, file, ...row.slice(3)] : undefined));
}

/** The time of a run in hours since 1970: the midnight before it, its start and its end. */
export interface RunTime { day: number; start: number; end: number }
export const runOf = (model: Model): RunTime => once(model, 'run', () => {
  const start = startOf(model);
  return { day: midnightOf(model, 'START_DATE'), start, end: Math.max(start, midnightOf(model, 'END_DATE') + (hoursRead(optionOf(model, 'END_TIME')) ?? 0)) };
});

const two = (value: number): string => String(value).padStart(2, '0');
/** A length of time in seconds as the file has it: 0:05, or 0:00:30. */
export const lengthWord = (seconds: number): string => `${Math.floor(seconds / 3600)}:${two(Math.floor(seconds / 60) % 60)}${seconds % 60 === 0 ? '' : `:${two(seconds % 60)}`}`;
/** The same with what its numbers are: "0:05 (hours and minutes)". */
export const lengthSaid = (seconds: number): string => `${lengthWord(seconds)} (${seconds % 60 === 0 ? 'hours and minutes' : 'hours, minutes and seconds'})`;
/** A moment in hours since 1970 as a reading gives it: the date, then the time of that day. */
export function dateAndTime(moment: number): [date: string, time: string] {
  const at = new Date(Math.round(moment * 3600) * 1000);
  const [hour, minute, second] = [at.getUTCHours(), at.getUTCMinutes(), at.getUTCSeconds()];
  return [`${two(at.getUTCMonth() + 1)}/${two(at.getUTCDate())}/${at.getUTCFullYear()}`, `${hour}:${two(minute)}${second === 0 ? '' : `:${two(second)}`}`];
}

export interface Point { x: number; y: number }

/**
 * The readings of a series in hours since 1970. A time without a date is on the day of the last one that has a date, and
 * before any of those it counts from the start of the run (input.c). Nothing for a series that is read from a file.
 */
export const readingsOf = (model: Model, name: string): readonly Point[] => once(model, `readings:${key(name)}`, () => {
  const { file, readings } = seriesRead(model, name);
  const { start } = runOf(model);
  return file === null ? readings.map(({ day, hour, value }) => ({ x: (day ?? start) + hour, y: value })) : [];
});
/** The same in hours from the start of its first day, or from the start of the run where the first reading has no date. */
export const seriesPoints = (model: Model, name: string): readonly Point[] => once(model, `points:${key(name)}`, () => {
  const { file, readings } = seriesRead(model, name);
  const { start } = runOf(model);
  const from = readings[0]?.day ?? start;
  return file === null ? readings.map(({ day, hour, value }) => ({ x: (day ?? start) - from + hour, y: value })) : [];
});

/** The least time between two readings of a series in seconds, as SWMM rounds it. Nothing for fewer than two, or for a file. */
export const leastStep = (model: Model, name: string): number | null => once(model, `step:${key(name)}`, () => {
  const readings = readingsOf(model, name);
  if (readings.length < 2) return null;
  return Math.floor(readings.reduce((least, { x }, i) => (i === 0 ? least : Math.min(least, x - (readings[i - 1] as Point).x)), Infinity) * 3600 + 0.5);
});

/** The first of some points that is not past the one before it, where SWMM stops (table_validate in table.c), or -1. */
const backAt = (points: readonly Point[]): number => points.findIndex((point, i) => i > 0 && point.x <= (points[i - 1] as Point).x);
/** What SWMM stops at in a time series: in one of its lines, or because its times do not go up. With the reason, as far as the words of the two readings tell. */
export const seriesProblem = (model: Model, name: string): string | null => once(model, `series:problem:${key(name)}`, () => {
  const { problem, readings } = seriesRead(model, name);
  const points = readingsOf(model, name);
  const at = problem === null ? backAt(points) : -1;
  const [before, after] = [readings[at - 1], readings[at]];
  if (!before || !after) return problem;
  const isLongGone = (i: number): boolean => (points[i] as Point).x < FOUR_DIGITS;
  const why = after.day !== null && isLongGone(at) && !isLongGone(at - 1) ? yearSays(dateAndTime(after.day)[0], after.day)
    : after.misread && after.misread.moves !== 'later' ? after.misread.says
      : before.misread && before.misread.moves !== 'earlier' ? before.misread.says
        : 'The times of a series go up, and a date before a time says which day it is.';
  return `Reading ${at + 1} is not later than reading ${at}. ${why}`;
});

/** The points of a curve as SWMM reads them: the first number of each pair and the second. */
export const curvePoints = (model: Model, name: string): readonly Point[] => once(model, `curve:points:${key(name)}`, () => pairsOf(linesOf(asCut(model), 'CURVES', name), MOST_WORDS).pairs.flatMap(([first, second]) => {
  const [x, y] = [numberRead(first), numberRead(second)];
  return x === null || y === null ? [] : [{ x, y }];
}));

/** What SWMM stops at in a curve, but for its kind: in one of its lines (table_readCurve in table.c), because its first numbers do not go up, or because they are no shape. */
export const curveProblem = (model: Model, name: string): string | null => once(model, `curve:problem:${key(name)}`, () => {
  const rows = linesOf(asCut(model), 'CURVES', name);
  for (const [i, row] of rows.entries()) {
    if (row.length < 2) return 'One of its lines has 1 word, and SWMM needs 2.';
    const numbers = row.slice(i === 0 ? 2 : 1, MOST_WORDS);
    const wrong = numbers.find((word) => numberRead(word) === null);
    if (wrong !== undefined) return `One of its lines has ${wrong} where a number goes.`;
    if (numbers.length % 2 > 0) return row.length > MOST_WORDS ? `One of its lines has ${row.length} words. SWMM reads ${MOST_WORDS} of a line, and stops at a number without its pair.` : 'One of its lines has a number without its pair.';
  }
  const points = curvePoints(model, name);
  return orderProblem(points) ?? (curveType(rows[0]?.[1]) === 'SHAPE' ? shapeProblem(points) : null);
});
/**
 * What SWMM stops at in the shape of a pipe, which it works out whether a pipe has it or not (shape.c): a width by the
 * depth, both as parts of the full depth. It goes up to the first point at the full depth, and looks at none above it.
 */
function shapeProblem(points: readonly Point[]): string | null {
  const [first] = points;
  if (!first) return 'It has no points, and a shape needs some.';
  if (first.x < 0 || first.x >= 1) return `Its first depth is ${first.x}. The depths of a shape are parts of the full depth, and the first is from 0 to below 1.`;
  const top = points.findIndex(({ x }) => x >= 1);
  const used = top < 0 ? points : points.slice(0, top + 1);
  const narrow = used.find(({ y }) => y < 0);
  if (narrow) return `It has a width of ${narrow.y}. A width is not below 0.`;
  if (first.x === 0 && points.length < 2) return 'It has a width at the bottom and nowhere else. A shape needs another point.';
  return used.every(({ y }) => y === 0) ? 'All its widths are 0, and a shape needs some.' : null;
}

/** What SWMM stops at in the order of a curve. */
function orderProblem(points: readonly Point[]): string | null {
  const at = backAt(points);
  return at < 0 ? null : `Line ${at + 1} begins with ${points[at]?.x}, after ${points[at - 1]?.x}. The first numbers of a curve go up.`;
}

export const CURVE_TYPES = ['STORAGE', 'SHAPE', 'DIVERSION', 'TIDAL', 'PUMP1', 'PUMP2', 'PUMP3', 'PUMP4', 'PUMP5', 'RATING', 'CONTROL', 'WEIR'] as const;

/** The kind of a curve as SWMM takes it from the word after its name: a longer word that begins with one will do. */
const curveType = (word: string | undefined): string => CURVE_TYPES.find((type) => key(word ?? '').startsWith(type)) ?? key(word ?? '');
/** The curves of a model with their kind, which the file gives once, in the first line of each. */
export const curvesOf = (model: Model): readonly { name: string; type: string }[] => onceIn(model, 'CURVES', 'curves', () => [...rowsNamed(model, 'CURVES').values()].map(([first]) => ({ name: first?.[0] as string, type: curveType(first?.[1]) })));

/** The kind of a curve and its numbers two by two, from so many words of each of its lines. */
function pairsOf(rows: readonly Row[], most = Infinity): { type: string; pairs: [string, string][] } {
  const pairs: [string, string][] = [];
  let type = '';
  rows.forEach((row, i) => {
    const typed = i === 0 && numberOf(row[1]) === null;
    if (typed) type = curveType(row[1]);
    for (let at = typed ? 2 : 1; at + 1 < Math.min(row.length, most); at += 2) pairs.push([row[at] as string, row[at + 1] as string]);
  });
  return { type, pairs };
}
/** A curve as its kind and its numbers, two a line, with the ones that SWMM leaves out of a long line as well. */
export function curveOf(model: Model, name: string): { type: string; text: string } {
  const { type, pairs } = pairsOf(linesOf(model, 'CURVES', name));
  return { type, text: pairs.map((pair) => pair.join('  ')).join('\n') };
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
  const points = pairs.map(([x, y]) => ({ x: Number(x), y: Number(y) }));
  const problem = orderProblem(points) ?? (type === 'SHAPE' ? shapeProblem(points) : null);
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
