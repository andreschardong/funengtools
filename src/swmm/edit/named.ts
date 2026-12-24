// The tables that a model keeps under a name of their own: time series, curves, time patterns and transects. Where each is used,
// a new one, another name for one (which every line that uses it follows) and taking one out. The places where SWMM 5.2
// looks a table up by its name are from its source: every call of project_findObject for a series, a curve or a pattern.
import { isMetric, key, numberOf, rowsOf } from '../../compare/model';
import type { Model, Row, Section } from '../../compare/model';
import { addLines, changeLines, changeRows, modelOf, once, replaceRows } from './doc';
import type { Doc } from './doc';
import { rulesOf } from './rules';
import { CURVE_TYPES, curvePoints, curvesOf, orderProblem, plain, seriesNames, seriesPoints, setCurve, setSeries } from './tables';
import type { Outcome, Point } from './tables';
import { addTransect, removeTransect, setStations, transectNamed, transectsOf } from './transects';

export type TableKind = 'series' | 'curve' | 'pattern' | 'transect';
const HOME: Record<TableKind, 'TIMESERIES' | 'CURVES' | 'PATTERNS' | 'TRANSECTS'> = { series: 'TIMESERIES', curve: 'CURVES', pattern: 'PATTERNS', transect: 'TRANSECTS' };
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
export const patternsOf = (model: Model): readonly { name: string; type: string }[] => once(model, 'patterns', () => {
  const found = new Map<string, { name: string; type: string }>();
  for (const [name, type] of rowsOf(model, 'PATTERNS')) if (name !== undefined && !found.has(key(name))) found.set(key(name), { name, type: PATTERN_TYPES.find((one) => begins(type, one)) ?? key(type ?? '') });
  return [...found.values()];
});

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
  rowsOf(model, 'PATTERNS').filter(named(name)).forEach((row, i) => {
    if (i === 0) type = PATTERN_TYPES.find((one) => begins(row[1], one)) ?? key(row[1] ?? '');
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
 * The time series that can be picked for a use. SWMM stops when the series of a rain gauge is used by anything else
 * (ERR_RAIN_GAGE_TSERIES in gage.c), so a gauge is offered the series that nothing else uses, and anything else the
 * series that no gauge reads.
 */
export function seriesFor(doc: Doc, use: 'rain' | 'other'): string[] {
  const model = modelOf(doc);
  if (use === 'other') {
    const rain = new Set(rowsOf(model, 'RAINGAGES').filter((row) => begins(row[4], 'TIMESERIES')).map((row) => key(row[5] ?? '')));
    return seriesNames(model).filter((name) => !rain.has(key(name)));
  }
  const others = new Set<string>();
  for (const { section, at } of PLACES.series) if (section !== 'RAINGAGES') for (const row of rowsOf(model, section)) for (const i of at(row)) others.add(key(row[i] ?? ''));
  return seriesNames(model).filter((name) => !others.has(key(name)) && rulesWith(doc, 'series', name).length === 0);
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
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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
    const inRule = new RegExp(`(=\\s*${word}\\S*\\s+)${escaped(table.name)}(?=\\s|$)`, 'gi');
    next = changeLines(next, 'CONTROLS', (line) => {
      const at = line.indexOf(';');
      const [rule, note] = at < 0 ? [line, ''] : [line.slice(0, at), line.slice(at)];
      return `${rule.replace(inRule, `$1${wanted}`)}${note}`;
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
export function pointsOf(model: Model, { kind, name }: Table): Point[] {
  if (kind === 'pattern') return patternOf(model, name).text.split('\n').flatMap((word, i) => (numberOf(word) === null ? [] : [{ x: i, y: Number(word) }]));
  if (kind === 'transect') return (transectNamed(model, name)?.points ?? []).flatMap(([station, elevation]) => (numberOf(station) === null || numberOf(elevation) === null ? [] : [{ x: Number(station), y: Number(elevation) }]));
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

/** What SWMM stops at in the numbers of a table as the file has it. */
export const orderOf = (model: Model, table: Table): string | null => (table.kind === 'pattern' ? null
  : table.kind === 'transect' ? transectNamed(model, table.name)?.problem ?? null
    : orderProblem(pointsOf(model, table), table.kind));

/** The numbers of a table as they were typed or pasted, one reading, one point or one multiplier a line. */
export function setNumbers(doc: Doc, table: Table, text: string, columns?: readonly [string, string]): Outcome {
  if (table.kind === 'transect') return setStations(doc, table.name, text);
  return table.kind === 'series' ? setSeries(doc, table.name, text)
    : table.kind === 'curve' ? setCurve(doc, table.name, table.type || 'STORAGE', text, columns)
      : setPattern(doc, table.name, table.type, text);
}

export { CURVE_TYPES };
