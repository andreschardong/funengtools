// The tables that a model keeps under a name of their own: time series, curves, time patterns and transects. Where each is used,
// a new one, another name for one (which every line that uses it follows) and taking one out. The places where SWMM 5.2
// looks a table up by its name are from its source: every call of project_findObject for a series, a curve or a pattern.
import { MOST_WORDS, isMetric, key, misreadNumber, numberOf, numberRead, rowsOf, sectionOf } from '../../compare/model';
import type { Model, Row, Section } from '../../compare/model';
import { count, list } from '../../compare/words';
import { MOST_BYTES, addLines, asCut, changeLines, changeRows, longRows, modelOf, once, onceIn, replaceRows, rowsNamed } from './doc';
import type { Doc } from './doc';
import { escaped } from './objects';
import { rulesOf } from './rules';
import { CURVE_TYPES, curvePoints, curveProblem, curvesOf, linesOf, plain, seriesNamed, seriesNames, seriesPoints, seriesProblem, seriesRead, setCurve, setSeries } from './tables';
import type { Outcome, Point } from './tables';
import { addTransect, removeTransect, setStations, transectNamed, transectsOf } from './transects';

export type TableKind = 'series' | 'curve' | 'pattern' | 'transect';
const HOME = { series: 'TIMESERIES', curve: 'CURVES', pattern: 'PATTERNS', transect: 'TRANSECTS' } as const satisfies Record<TableKind, Section>;
export const KIND_NAME: Record<TableKind, string> = { series: 'time series', curve: 'curve', pattern: 'pattern', transect: 'transect' };
const begins = (word: string | undefined, keyword: string): boolean => word !== undefined && key(word).startsWith(keyword);
const named = (name: string) => (row: Row): boolean => key(row[0] ?? '') === key(name);

export const PATTERN_TYPES = ['MONTHLY', 'DAILY', 'HOURLY', 'WEEKEND'] as const;
export type PatternType = typeof PATTERN_TYPES[number];
/** How many multipliers a pattern of each kind has: one a month, one a day of the week, one an hour. */
export const FACTORS: Record<PatternType, number> = { MONTHLY: 12, DAILY: 7, HOURLY: 24, WEEKEND: 24 };

/** A place where a line of the file names a table: the words of the row that are such names, and what the table is there. */
interface Place { section: Section; at: (row: Row) => readonly number[]; say: (row: Row) => string }
const PLACES: Record<TableKind, readonly Place[]> = {
  series: [
    { section: 'RAINGAGES', at: (row) => (begins(row[4], 'TIMESERIES') ? [5] : []), say: (row) => `the rain of ${row[0]}` },
    { section: 'INFLOWS', at: () => [2], say: (row) => (key(row[1] ?? '') === 'FLOW' ? `the inflow at ${row[0]}` : `the ${row[1]} that comes in at ${row[0]}`) },
    { section: 'OUTFALLS', at: (row) => (begins(row[2], 'TIMESERIES') ? [3] : []), say: (row) => `the water level at ${row[0]}` },
    { section: 'EVAPORATION', at: (row) => (begins(row[0], 'TIMESERIES') ? [1] : []), say: () => 'the evaporation' },
    { section: 'TEMPERATURE', at: (row) => (begins(row[0], 'TIMESERIES') ? [1] : []), say: () => 'the air temperature' },
    { section: 'BUILDUP', at: (row) => (begins(row[2], 'EXT') ? [5] : []), say: (row) => `the build-up of ${row[1]} on ${row[0]}` },
  ],
  curve: [
    { section: 'STORAGE', at: (row) => (begins(row[4], 'TABULAR') ? [5] : []), say: (row) => `the area of ${row[0]}` },
    { section: 'PUMPS', at: () => [3], say: (row) => `the pump ${row[0]}` },
    { section: 'OUTLETS', at: (row) => (begins(row[4], 'TABULAR') ? [5] : []), say: (row) => `the outlet ${row[0]}` },
    { section: 'OUTFALLS', at: (row) => (begins(row[2], 'TIDAL') ? [3] : []), say: (row) => `the tide at ${row[0]}` },
    { section: 'DIVIDERS', at: (row) => (begins(row[3], 'TABULAR') ? [4] : []), say: (row) => `the divider ${row[0]}` },
    { section: 'XSECTIONS', at: (row) => (begins(row[1], 'CUSTOM') ? [3] : []), say: (row) => `the shape of ${row[0]}` },
    { section: 'WEIRS', at: () => [12], say: (row) => `the weir ${row[0]}` },
    { section: 'INLETS', at: (row) => (begins(row[1], 'CUSTOM') ? [2] : []), say: (row) => `the inlet ${row[0]}` },
    { section: 'LID_CONTROLS', at: (row) => (begins(row[1], 'DRAIN') ? [8] : []), say: (row) => `the drain of ${row[0]}` },
  ],
  pattern: [
    { section: 'DWF', at: () => [3, 4, 5, 6], say: (row) => (key(row[1] ?? '') === 'FLOW' ? `the dry-weather flow at ${row[0]}` : `the ${row[1]} in the dry-weather flow at ${row[0]}`) },
    { section: 'INFLOWS', at: () => [7], say: (row) => `the inflow at ${row[0]}` },
    { section: 'EVAPORATION', at: (row) => (begins(row[0], 'RECOVERY') ? [1] : []), say: () => 'how fast the ground dries' },
    { section: 'ADJUSTMENTS', at: (row) => (['N-PERV', 'DSTORE', 'INFIL'].some((word) => begins(row[0], word)) ? [2] : []), say: (row) => `the ${key(row[0] ?? '')} of ${row[1]} by month` },
    { section: 'AQUIFERS', at: () => [13], say: (row) => `the aquifer ${row[0]}` },
  ],
  transect: [
    { section: 'XSECTIONS', at: (row) => (begins(row[1], 'IRREGULAR') ? [2] : []), say: (row) => `the shape of ${row[0]}` },
  ],
};
/** The word that a control rule puts before the name of a table. */
const RULE_WORD: Record<TableKind, string | null> = { series: 'TIMESERIES', curve: 'CURVE', pattern: null, transect: null };

export interface Table { kind: TableKind; name: string; /** The kind of a curve or of a pattern, as the file writes it. */ type: string }

/** The patterns of a model with their kind, which the file gives in the first line of each. */
export const patternsOf = (model: Model): readonly { name: string; type: string }[] => onceIn(model, 'PATTERNS', 'patterns', () => [...rowsNamed(model, 'PATTERNS').values()].map(([first]) => ({ name: first?.[0] as string, type: patternType(first?.[1]) })));
const patternType = (word: string | undefined): string => PATTERN_TYPES.find((one) => begins(word, one)) ?? key(word ?? '');

/** Every table of the model: the time series, then the curves, the patterns and the transects, each in the order of the file. */
export const tablesOf = (model: Model): readonly Table[] => once(model, 'tables', () => [
  ...seriesNames(model).map((name) => ({ kind: 'series' as const, name, type: '' })),
  ...curvesOf(model).map(({ name, type }) => ({ kind: 'curve' as const, name, type })),
  ...patternsOf(model).map(({ name, type }) => ({ kind: 'pattern' as const, name, type })),
  ...transectsOf(model).map(({ name }) => ({ kind: 'transect' as const, name, type: '' })),
]);
export const tableNamed = (model: Model, kind: TableKind, name: string): Table | undefined => tablesOf(model).find((table) => table.kind === kind && key(table.name) === key(name));

/** A pattern as its multipliers, one a line. SWMM reads up to twenty-four and takes 1 for what is missing. */
export function patternOf(model: Model, name: string): { type: string; text: string } {
  const factors: string[] = [];
  let type = '';
  linesOf(model, 'PATTERNS', name).forEach((row, i) => {
    if (i === 0) type = patternType(row[1]);
    factors.push(...row.slice(i === 0 ? 2 : 1));
  });
  return { type, text: factors.slice(0, 24).join('\n') };
}

export function setPattern(doc: Doc, name: string, type: string, text: string): Outcome {
  if (!(PATTERN_TYPES as readonly string[]).includes(type)) return { problem: `A pattern is ${PATTERN_TYPES.slice(0, -1).join(', ')} or ${PATTERN_TYPES.at(-1) as string}, not ${type}.` };
  const wanted = FACTORS[type as PatternType];
  const factors = text.split(/[\s;]+/).filter((word) => word !== '').map(plain);
  const wrong = factors.find((word) => numberOf(word) === null);
  if (wrong !== undefined) return { problem: `${wrong} is not a number.` };
  const each = type === 'MONTHLY' ? 'one for each month' : type === 'DAILY' ? 'one for each day of the week, Sunday first' : 'one for each hour of the day, from midnight';
  if (factors.length !== wanted) return { problem: `This kind of pattern has ${wanted} multipliers, ${each}. Here ${factors.length === 1 ? 'is 1' : `are ${factors.length}`}.` };
  // Six a line, as EPA's program writes the hours of a day.
  const per = wanted === 24 ? 6 : wanted;
  const rows = Array.from({ length: wanted / per }, (_, i) => [name, ...(i === 0 ? [type] : []), ...factors.slice(i * per, (i + 1) * per)]);
  return replaceRows(doc, 'PATTERNS', named(name), rows);
}

/** The rules that set a pump or a gate by a table. */
const rulesWith = (doc: Doc, kind: TableKind, name: string): string[] => {
  const word = RULE_WORD[kind];
  if (word === null) return [];
  return rulesOf(doc).rules.filter((rule) => rule.clauses.some(({ action }) => {
    const [how, which] = action?.value.split(/\s+/) ?? [];
    return begins(how, word) && key(which ?? '') === key(name);
  })).map((rule) => rule.name);
};

/**
 * The sorts of use of a time series that cannot share one. SWMM stops when a gauge in use reads the series of anything
 * else (ERR_RAIN_GAGE_TSERIES in gage.c). It keeps one place in a series for all that follow it (thisEntry in table.c), and
 * the evaporation goes through its readings in another way than the rest, so that sharing one can spoil both. An
 * inflow, a level, a temperature, a build-up and a rule look a moment up, each in its turn, and can share.
 */
export type SeriesUse = 'rain' | 'evaporation' | 'other';
const usersOf = (doc: Doc): ReadonlyMap<string, readonly (readonly [SeriesUse, string])[]> => {
  const model = modelOf(doc);
  return once(model, 'series:users', () => {
    const users = new Map<string, (readonly [SeriesUse, string])[]>();
    const put = (name: string | undefined, use: SeriesUse, says: string): void => {
      const known = users.get(key(name ?? ''));
      if (known) known.push([use, says]);
      else users.set(key(name ?? ''), [[use, says]]);
    };
    for (const { section, at, say } of PLACES.series) for (const row of rowsOf(model, section)) for (const i of at(row)) put(row[i], section === 'RAINGAGES' ? 'rain' : section === 'EVAPORATION' ? 'evaporation' : 'other', say(row));
    for (const rule of rulesOf(doc).rules) {
      for (const { action } of rule.clauses) {
        const [how, which] = action?.value.split(/\s+/) ?? [];
        if (begins(how, 'TIMESERIES')) put(which, 'other', `the rule ${rule.name}`);
      }
    }
    return users;
  });
};
/** The time series that can be picked for a use: those that nothing of another sort has. */
export const seriesFor = (doc: Doc, use: SeriesUse): readonly string[] => once(modelOf(doc), `series:for:${use}`, () => {
  const users = usersOf(doc);
  return seriesNames(modelOf(doc)).filter((name) => (users.get(key(name)) ?? []).every(([other]) => other === use));
});

/** What comes of a series that the evaporation shares with anything else. */
export const ONE_PLACE = 'SWMM keeps one place in a series for all that follow it, and the evaporation and the others move it on for each other, so both can come out wrong.';
/** Why a series cannot be picked for a use, or null: what else it is, such as "the rain of Gauge", and what SWMM makes of that. */
export function clashOf(doc: Doc, use: SeriesUse, name: string): { uses: string; why: string; /** Whether the evaporation alone has it as well. */ byEvaporation: boolean } | null {
  const others = (usersOf(doc).get(key(name)) ?? []).filter(([other]) => other !== use);
  if (others.length === 0) return null;
  const uses = [...new Set(others.map(([, says]) => says))];
  return {
    byEvaporation: others.every(([other]) => other === 'evaporation'),
    uses: uses.length > 4 ? `${uses.slice(0, 3).join(', ')} and ${count(uses.length - 3, 'other thing')}` : list(uses),
    why: use === 'rain' || others.some(([other]) => other === 'rain') ? 'SWMM stops when the series of a rain gauge in use is anything else as well.' : ONE_PLACE,
  };
}
/** How a menu for a use shows the series that the file has there where it is not one to pick: with what else it is, or as one that the model has not. */
export function takenLabel(doc: Doc, use: SeriesUse, name: string): string {
  const clash = seriesNamed(modelOf(doc), name) === undefined ? null : clashOf(doc, use, name);
  return clash ? `${name}, which is ${clash.uses} as well` : `${name} (not in the model)`;
}

/** What a table is used for, in words: "the rain of Gauge", "the pump P1", "the rule Gate". */
export function usesOf(doc: Doc, kind: TableKind, name: string): string[] {
  const model = modelOf(doc);
  const uses = PLACES[kind].flatMap(({ section, at, say }) => rowsOf(model, section).flatMap((row) => (at(row).some((i) => key(row[i] ?? '') === key(name)) ? [say(row)] : [])));
  return [...new Set([...uses, ...rulesWith(doc, kind, name).map((rule) => `the rule ${rule}`)])];
}

const nameProblem = (model: Model, kind: TableKind, name: string, but?: string): string | null => {
  if (name === '') return `A ${KIND_NAME[kind]} needs a name.`;
  if (/[\s;"[\]]/.test(name)) return 'A name is one word, without spaces, semicolons, quotes or square brackets.';
  return tablesOf(model).some((table) => table.kind === kind && key(table.name) === key(name) && (but === undefined || key(table.name) !== key(but))) ? `Another ${KIND_NAME[kind]} is called ${name} already.` : null;
};

/** Another name for a table. Every line that uses it follows, the control rules among them. */
export function renameTable(doc: Doc, kind: TableKind, name: string, typed: string): Outcome {
  const model = modelOf(doc);
  const table = tableNamed(model, kind, name);
  const wanted = typed.trim();
  if (!table) return { problem: `The model has no ${KIND_NAME[kind]} ${name}.` };
  if (wanted === table.name) return doc;
  const problem = nameProblem(model, kind, wanted, name);
  if (problem) return { problem };
  const swap = (indexes: (row: Row) => readonly number[]) => (row: Row): string[] | undefined => {
    const hit = indexes(row).filter((i) => key(row[i] ?? '') === key(name));
    if (hit.length === 0) return undefined;
    const next = [...row];
    for (const i of hit) next[i] = wanted;
    return next;
  };
  // A transect has its name on its X1 line, after that word. The other tables begin every line with theirs.
  let next = kind === 'transect' ? changeRows(doc, 'TRANSECTS', (row) => (begins(row[0], 'X1') && key(row[1] ?? '') === key(name) ? [row[0] as string, wanted, ...row.slice(2)] : undefined))
    : changeRows(doc, HOME[kind], swap(() => [0]));
  for (const { section, at } of PLACES[kind]) next = changeRows(next, section, swap(at));
  const word = RULE_WORD[kind];
  if (word !== null) {
    // SWMM looks past the word between SETTING and the kind of table, whatever it is.
    const inRule = new RegExp(`(\\sSETTING\\S*\\s+\\S+\\s+${word}\\S*\\s+)(?:"${escaped(table.name)}"|${escaped(table.name)}(?=\\s|$))`, 'gi');
    next = changeLines(next, 'CONTROLS', (line) => {
      const at = line.indexOf(';');
      const [rule, note] = at < 0 ? [line, ''] : [line.slice(0, at), line.slice(at)];
      return `${rule.replace(inRule, (_all, how: string) => `${how}${wanted}`)}${note}`;
    });
  }
  return next;
}

/** Takes a table out. One that is still used stays, and what uses it is said: SWMM would stop at the name. */
export function removeTable(doc: Doc, kind: TableKind, name: string): Outcome {
  const table = tableNamed(modelOf(doc), kind, name);
  if (!table) return doc;
  const uses = usesOf(doc, kind, name);
  if (uses.length > 0) {
    const shown = uses.slice(0, 3);
    return { problem: `${table.name} is ${shown.length < 2 ? shown.join('') : `${shown.slice(0, -1).join(', ')} and ${shown.at(-1) as string}`}${uses.length > 3 ? `, and ${uses.length - 3} more` : ''}. Give ${uses.length === 1 ? 'that' : 'those'} another ${KIND_NAME[kind]} first.` };
  }
  return kind === 'transect' ? removeTransect(doc, table.name) : changeRows(doc, HOME[kind], (row) => (named(name)(row) ? null : undefined));
}

const STARTS: Record<TableKind, string> = { series: 'Series', curve: 'Curve', pattern: 'Pattern', transect: 'Transect' };
/** A new table at the end of its section, that SWMM takes as it stands: two readings, two points, twenty-four ones, or a ditch. */
export function addTable(doc: Doc, kind: TableKind): { doc: Doc; name: string } {
  const model = modelOf(doc);
  if (kind === 'transect') return addTransect(doc, isMetric(model));
  const taken = new Set(tablesOf(model).filter((table) => table.kind === kind).map((table) => key(table.name)));
  let number = taken.size + 1;
  while (taken.has(key(`${STARTS[kind]}${number}`))) number += 1;
  const name = `${STARTS[kind]}${number}`;
  const lines = kind === 'series' ? [`${name}  0:00  0`, `${name}  1:00  0`]
    : kind === 'curve' ? [`${name}  CONTROL  0  0`, `${name}  1  1`]
      : [`${name}  HOURLY  ${Array.from({ length: 6 }, () => '1.0').join(' ')}`, ...Array.from({ length: 3 }, () => `${name}  ${Array.from({ length: 6 }, () => '1.0').join(' ')}`)];
  return { doc: addLines(doc, HOME[kind], lines), name };
}

/** The numbers of a table, for a picture of it: times in hours for a series, the two numbers of a curve, the place in the day, week or year for a pattern. */
export function pointsOf(model: Model, { kind, name }: Table): readonly Point[] {
  const pointOf = (x: number | null, y: number | null): Point[] => (x === null || y === null ? [] : [{ x, y }]);
  if (kind === 'pattern') return patternOf(model, name).text.split('\n').flatMap((word, i) => pointOf(i, word === '' ? null : numberRead(word)));
  if (kind === 'transect') return (transectNamed(model, name)?.points ?? []).flatMap(([station, elevation]) => pointOf(numberRead(station), numberRead(elevation)));
  return kind === 'curve' ? curvePoints(model, name) : seriesPoints(model, name);
}

/** Another kind for a curve: the word after its name in its first line. The numbers stay. */
export function setCurveType(doc: Doc, name: string, type: string): Outcome {
  if (!(CURVE_TYPES as readonly string[]).includes(type)) return { problem: `SWMM has no curve of the kind ${type}.` };
  let first = true;
  return changeRows(doc, 'CURVES', (row) => {
    if (!named(name)(row) || !first) return undefined;
    first = false;
    // A first line that begins with a number has no kind yet, and gets one.
    return numberOf(row[1]) === null ? [row[0] as string, type, ...row.slice(2)] : [row[0] as string, type, ...row.slice(1)];
  });
}

/** Another kind for a pattern. It gets as many multipliers as the kind has: the ones it had, then 1.0. */
export function setPatternType(doc: Doc, name: string, type: string): Outcome {
  if (!(PATTERN_TYPES as readonly string[]).includes(type)) return { problem: `SWMM has no pattern of the kind ${type}.` };
  const had = patternOf(modelOf(doc), name).text.split('\n').filter((word) => word !== '');
  const wanted = FACTORS[type as PatternType];
  return setPattern(doc, name, type, Array.from({ length: wanted }, (_, i) => had[i] ?? '1.0').join('\n'));
}

/** The words that SWMM reads a number in: those of a curve after its kind, and of a pattern the first twenty-four (inflow_readDwfPattern in inflow.c). */
const numbersIn = (rows: readonly Row[], kind: 'curve' | 'pattern'): readonly string[] => rows.flatMap((row, i) => row.slice(i === 0 ? 2 : 1, MOST_WORDS)).slice(0, kind === 'pattern' ? 24 : undefined);
/** What SWMM stops at in the lines of a pattern. */
function patternProblem(model: Model, name: string): string | null {
  const rows = linesOf(asCut(model), 'PATTERNS', name);
  if (rows.some((row) => row.length < 2)) return 'One of its lines has 1 word, and SWMM needs 2.';
  const wrong = numbersIn(rows, 'pattern').find((word) => numberRead(word) === null);
  return wrong === undefined ? null : `One of its lines has ${wrong} where a number goes.`;
}
/** What SWMM stops at in the lines of a table alone, the rest of a line that is too long for it among them. */
const ownProblem = (model: Model, table: Table): string | null => {
  const { kind, name } = table;
  const read = asCut(model);
  const type = read === model ? table.type : tableNamed(read, kind, name)?.type ?? '';
  const kinds: readonly string[] | null = kind === 'curve' ? CURVE_TYPES : kind === 'pattern' ? PATTERN_TYPES : null;
  if (kinds !== null && !kinds.includes(type)) return `Its first line gives no kind that SWMM knows${type === '' ? '' : `: ${type}`}. Pick one.`;
  return kind === 'series' ? seriesProblem(model, name) : kind === 'curve' ? curveProblem(model, name) : kind === 'pattern' ? patternProblem(model, name) : transectNamed(model, name)?.problem ?? null;
};
/** The sections in which SWMM reads over any line. */
const UNREAD: readonly Section[] = ['TITLE', 'MAP', 'COORDINATES', 'VERTICES', 'POLYGONS', 'SYMBOLS', 'LABELS', 'BACKDROP', 'TAGS', 'PROFILES'];
/**
 * A line of a table that is too long for SWMM. It takes the rest for a line of its own, which is one of a table by the
 * name of whatever word that begins with, or the head of a section that the lines below are in then.
 */
const cutShort = (model: Model, { kind, name }: Table): { says: string; stops: boolean } | null => once(model, `cut:${kind}:${key(name)}`, () => {
  if (kind === 'transect') return null;
  const all = longRows(model, HOME[kind]);
  const long = all.size === 0 ? [] : linesOf(model, HOME[kind], name).flatMap((row) => all.get(row) ?? []);
  if (long.length === 0) return null;
  // What is wrong in a table that the file has as well is said there.
  const read = asCut(model);
  const ends = long.map(({ bytes, rest, isLast }) => {
    const says = (end: string, stops: boolean): { says: string; stops: boolean } => ({
      says: `One of its lines has ${bytes.toLocaleString('en-CA')} characters, as SWMM counts them. It takes ${MOST_BYTES.toLocaleString('en-CA')} of a line, and the rest for a line of its own${end}.`, stops,
    });
    for (const [i, [first = '']] of rest.entries()) {
      const section = first.startsWith('[') ? sectionOf(first) : HOME[kind];
      if (section === null) return says(', at which it stops', true);
      if (section !== HOME[kind]) return isLast && i === rest.length - 1 ? says('', false) : says(', which begins another section to it with the lines below', !UNREAD.includes(section));
      const made = first.startsWith('[') || tableNamed(model, kind, first) ? undefined : tableNamed(read, kind, first);
      if (made && ownProblem(read, made) !== null) return says(', at which it stops', true);
    }
    return says('', false);
  });
  return ends.find(({ stops }) => stops) ?? ends[0] ?? null;
});
/** What SWMM stops at in a table as the file has it, whether anything uses it or not: at a kind that it does not know, in its numbers, or in what it makes of a line that is too long. */
export const tableProblem = (model: Model, table: Table): string | null => once(model, `problem:${table.kind}:${key(table.name)}`, () => {
  const long = cutShort(model, table);
  return ownProblem(model, table) ?? (long?.stops ? long.says : null);
});
/** What SWMM reads in a table in another way than its author meant, without a word. */
export function tableHazard(model: Model, table: Table): string | null {
  const { kind, name } = table;
  const long = cutShort(model, table);
  if (long) return long.says;
  if (kind === 'transect') return null;
  if (kind !== 'series') {
    const misread = onceIn(model, HOME[kind], `misread:${kind}:${key(name)}`, () => numbersIn(linesOf(model, HOME[kind], name), kind).map(misreadNumber).find((says) => says !== null));
    if (misread != null) return misread;
    if (kind === 'pattern') return null;
  } else {
    const { misread, loose, file } = seriesRead(model, name);
    if (file !== null) return null;
    if (misread !== null) return misread;
    if (loose !== null) {
      return loose.date === null || loose.time.includes(':') ? `One of its lines ends with ${loose.time}, which is a time to SWMM. It leaves that out, as no value follows.`
        : `SWMM takes the ${loose.time} after ${loose.date} for a time, and leaves it out, as no value follows. A time goes between a date and a value, as in ${loose.date} 0:00 ${loose.time}.`;
    }
  }
  const wide = linesOf(model, HOME[kind], name).find((row) => row.length > MOST_WORDS);
  return wide === undefined ? null : `One of its lines has ${wide.length} words. SWMM reads ${MOST_WORDS} of a line, and leaves the rest out without a word.`;
}

/** The numbers of a table as they were typed or pasted, one reading, one point or one multiplier a line. */
export function setNumbers(doc: Doc, table: Table, text: string, columns?: readonly [string, string]): Outcome {
  if (table.kind === 'transect') return setStations(doc, table.name, text);
  return table.kind === 'series' ? setSeries(doc, table.name, text)
    : table.kind === 'curve' ? setCurve(doc, table.name, table.type || 'STORAGE', text, columns)
      : setPattern(doc, table.name, table.type, text);
}

export { CURVE_TYPES };
