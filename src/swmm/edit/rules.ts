// The control rules of a model, read the way SWMM reads them and changed a line at a time, so that the notes and the
// spacing of every other line stay as their author wrote them. What a clause may say is taken from the source of SWMM
// 5.2 (controls.c): a word is a keyword when it begins with the keyword's letters.
import { key, numberOf, rowsOf, words } from '../../compare/model';
import type { Model } from '../../compare/model';
import { addLines, modelOf } from './doc';
import type { Doc } from './doc';
import { HOME, find } from './objects';
import type { Family, Kind } from './objects';
import { curvesOf, seriesNames } from './tables';
import type { Outcome } from './tables';

/** The words that begin a line of a rule, in the order in which SWMM tries them. */
const KEYWORDS = ['RULE', 'IF', 'AND', 'OR', 'THEN', 'ELSE', 'PRIORITY'] as const;
type Keyword = typeof KEYWORDS[number];
export const SUBJECTS = ['GAGE', 'NODE', 'LINK', 'CONDUIT', 'PUMP', 'ORIFICE', 'WEIR', 'OUTLET', 'SIMULATION'] as const;
export type Subject = typeof SUBJECTS[number];
/** The kinds of link that an action can be taken on. */
export const ACTED = ['CONDUIT', 'PUMP', 'ORIFICE', 'WEIR', 'OUTLET'] as const;
export type Acted = typeof ACTED[number];
/** Every attribute, in SWMM's order: TIMEOPEN is tried before TIME, and DAYOFYEAR before DAY. */
const ATTRIBUTES = [
  'DEPTH', 'MAXDEPTH', 'HEAD', 'VOLUME', 'INFLOW', 'FLOW', 'FULLFLOW', 'FULLDEPTH', 'STATUS', 'SETTING', 'LENGTH', 'SLOPE', 'VELOCITY', 'TIMEOPEN', 'TIMECLOSED',
  'TIME', 'DATE', 'CLOCKTIME', 'DAYOFYEAR', 'DAY', 'MONTH',
] as const;
export const RELATIONS = ['=', '<>', '<', '<=', '>', '>='] as const;
export type Relation = typeof RELATIONS[number];

const PIPE = ['FLOW', 'DEPTH', 'VELOCITY', 'STATUS', 'FULLFLOW', 'FULLDEPTH', 'LENGTH', 'SLOPE', 'TIMEOPEN', 'TIMECLOSED'];
const GATE = ['SETTING', 'FLOW', 'TIMEOPEN', 'TIMECLOSED'];
/** What a condition can ask of each kind of thing. A rain gauge has its intensity and its depth over the past 1 to 48 hours. */
export const ASKS: Record<Subject, readonly string[]> = {
  GAGE: ['INTENSITY', '1-HR_DEPTH', '3-HR_DEPTH', '6-HR_DEPTH', '12-HR_DEPTH', '24-HR_DEPTH', '48-HR_DEPTH'],
  NODE: ['DEPTH', 'HEAD', 'VOLUME', 'INFLOW', 'MAXDEPTH'],
  LINK: PIPE, CONDUIT: PIPE,
  PUMP: ['STATUS', 'SETTING', 'FLOW', 'TIMEOPEN', 'TIMECLOSED'],
  ORIFICE: GATE, WEIR: GATE, OUTLET: GATE,
  SIMULATION: ['TIME', 'CLOCKTIME', 'DATE', 'MONTH', 'DAY', 'DAYOFYEAR'],
};
const FAMILY: Record<Subject, Family | null> = { GAGE: 'gage', NODE: 'node', LINK: 'link', CONDUIT: 'link', PUMP: 'link', ORIFICE: 'link', WEIR: 'link', OUTLET: 'link', SIMULATION: null };
const KIND: Record<Acted, Kind> = { CONDUIT: 'conduit', PUMP: 'pump', ORIFICE: 'orifice', WEIR: 'weir', OUTLET: 'outlet' };
const A: Record<Kind, string> = {
  junction: 'a junction', outfall: 'an outfall', storage: 'a storage', divider: 'a divider', conduit: 'a conduit', pump: 'a pump', orifice: 'an orifice', weir: 'a weir',
  outlet: 'an outlet', subcatchment: 'a subcatchment', gage: 'a rain gauge',
};
const NAMED: Record<Family, string> = { node: 'node', link: 'link', gage: 'rain gauge', subcatchment: 'subcatchment' };

/** One side of a comparison: what is looked at. The run as a whole has no name. */
export interface Side { subject: Subject; id: string; ask: string }
export interface Condition { left: Side; relation: Relation; /** A value, or another thing to look at, in SWMM's words. */ right: string }
export interface Action { subject: Acted; id: string; what: 'STATUS' | 'SETTING'; /** ON, 0.5, CURVE C1, TIMESERIES T1 or PID 1 0 0. */ value: string }
export interface Clause {
  /** The line of the rules that it is. */
  at: number;
  part: 'if' | 'then' | 'else';
  /** How a condition hangs on the ones before it. The first of a rule has none, and neither has an action. */
  join: 'AND' | 'OR' | null;
  /** The clause as written, without its keyword and its note. */
  text: string;
  /** Its parts, where the form has fields for them. */
  condition: Condition | null;
  action: Action | null;
  /** What SWMM would stop at. */
  problem: string | null;
}
export interface Rule {
  name: string;
  at: number;
  /** Its last line. */
  end: number;
  clauses: Clause[];
  priority: string;
  priorityAt: number | null;
  /** What is wrong with the rule as a whole. */
  problems: string[];
}
/** A named value or a formula of named values, which a condition can look at. The page shows them as text. */
export interface Named { at: number; kind: 'VARIABLE' | 'EXPRESSION'; name: string; text: string; problem: string | null }
export interface Rules {
  rules: Rule[];
  named: Named[];
  /** Lines that belong to no rule. */
  stray: { at: number; text: string; problem: string }[];
  /** How many places SWMM would stop at. */
  problems: number;
}

const begins = <T extends string>(word: string | undefined, among: readonly T[]): T | null => (word === undefined ? null : among.find((one) => key(word).startsWith(one)) ?? null);
const quoted = (word: string): string => (word === '' || /[\s;]/.test(word) ? `"${word}"` : word);
const list = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} or ${names.at(-1) as string}`);

interface Place { part: number; line: number }
/** Every line of the rules. A file may have the section more than once, and SWMM reads them as one. */
function placesOf(doc: Doc): Place[] {
  return doc.parts.flatMap((part, i) => (part.name === 'CONTROLS' ? part.lines.map((_, line) => ({ part: i, line })) : []));
}
const lineAt = (doc: Doc, { part, line }: Place): string => doc.parts[part]?.lines[line] ?? '';
/** The lines of the rules, as the file has them. */
export const ruleLines = (doc: Doc): string[] => placesOf(doc).map((place) => lineAt(doc, place));

/** Takes lines out at a place and puts others there. */
function splice(doc: Doc, at: number, count: number, ...lines: string[]): Doc {
  const places = placesOf(doc);
  const from = places[at];
  if (!from) return addLines(doc, 'CONTROLS', lines);
  const parts = [...doc.parts];
  // The lines to take out may run over the end of one section into the next of the same name.
  let left = count;
  let put = lines;
  for (let i = at; left > 0 || put.length > 0;) {
    const place = places[i];
    if (!place) break;
    const part = parts[place.part] as typeof parts[number];
    const here = Math.min(left, part.lines.length - place.line);
    parts[place.part] = { ...part, lines: part.lines.toSpliced(place.line, here, ...put) };
    left -= here;
    put = [];
    i += Math.max(here, 1);
    if (here === 0) break;
  }
  return { ...doc, parts };
}

const noteOf = (line: string): string => {
  const at = line.indexOf(';');
  return at < 0 ? '' : line.slice(at);
};
const indentOf = (line: string): string => /^\s*/.exec(line)?.[0] ?? '';
/** A line with another keyword or other words, with the space before it and the note after it kept. */
const lineWith = (line: string, keyword: string, text: string): string => `${indentOf(line)}${keyword} ${text}${noteOf(line) && `  ${noteOf(line)}`}`;

// ---------------------------------------------------------------- reading

type Known = { variables: Map<string, string | null>; expressions: Set<string> };

/** What is wrong with a value for an attribute, as SWMM reads values: a status, a time, a date or a number. */
function valueProblem(word: string, ask: string | null): string | null {
  const number = numberOf(word);
  const within = (low: number, high: number): boolean => number !== null && number >= low && number <= high;
  switch (ask) {
    case 'STATUS': return begins(word, ['OFF', 'ON', 'CLOSED', 'OPEN']) ? null : `“${word}” is not a status. A pump is ON or OFF, a conduit OPEN or CLOSED.`;
    case 'TIME': case 'CLOCKTIME': case 'TIMEOPEN': case 'TIMECLOSED':
      return number !== null || /^\d+(:\d+){1,2}$/.test(word) ? null : `“${word}” is not a time. Write hours as a number, 1.5, or as hours and minutes, 1:30.`;
    case 'DATE': return /^(\d{1,2}|[a-z]{3})[/-]\d{1,2}[/-]\d{4}$/i.test(word) ? null : `“${word}” is not a date. Write month/day/year, as in 7/1/2026.`;
    case 'DAY': return within(1, 7) ? null : `“${word}” is not a day of the week: a number from 1, Sunday, to 7, Saturday.`;
    case 'MONTH': return within(1, 12) ? null : `“${word}” is not a month: a number from 1 to 12.`;
    case 'DAYOFYEAR': return within(1, 365) || /^(\d{1,2}|[a-z]{3})[/-]\d{1,2}$/i.test(word) ? null : `“${word}” is not a day of the year: month/day, as in 7/1, or a number from 1 to 365.`;
    default: return number === null ? `“${word}” is not a number.` : null;
  }
}

const INCOMPLETE = 'The condition is not complete. It reads: what to look at, a comparison, and a value.';

/** Reads what a condition looks at, from the word at `n`. `at` is the place of its last word. */
function readSide(model: Model, toks: readonly string[], n: number): { side: Side; at: number } | { problem: string } {
  const subject = begins(toks[n], SUBJECTS);
  if (!subject) return { problem: `SWMM does not know “${toks[n] ?? ''}” as a thing to look at. It takes ${list(SUBJECTS)}.` };
  const family = FAMILY[subject];
  let id = '';
  let at = n;
  if (family) {
    at += 1;
    const name = toks[at];
    if (name === undefined) return { problem: INCOMPLETE };
    const found = find(model, family, name);
    if (!found) return { problem: `The model has no ${NAMED[family]} “${name}”.` };
    id = found.id;
  }
  at += 1;
  const word = toks[at];
  if (word === undefined) return { problem: INCOMPLETE };
  if (subject === 'GAGE') {
    if (key(word).startsWith('INTENSITY')) return { side: { subject, id, ask: 'INTENSITY' }, at };
    const hours = Number.parseInt(word, 10);
    return hours >= 1 && hours <= 48 ? { side: { subject, id, ask: `${hours}-HR_DEPTH` }, at } : { problem: `A rain gauge has its INTENSITY and its depth over the past 1 to 48 hours, as in 6-HR_DEPTH. “${word}” is neither.` };
  }
  const ask = begins(word, ATTRIBUTES);
  if (!ask || !ASKS[subject].includes(ask)) return { problem: `${subject === 'SIMULATION' ? 'The run' : `${subject[0]}${subject.slice(1).toLowerCase()}`} has no ${key(word)} to look at. It has ${list(ASKS[subject])}.` };
  return { side: { subject, id, ask }, at };
}

function readCondition(model: Model, toks: readonly string[], known: Known): { condition: Condition | null; problem: string | null } {
  if (toks.length < 4) return { condition: null, problem: INCOMPLETE };
  let n = 1;
  let left: Side | null = null;
  let ask: string | null = null;
  const first = key(toks[1] as string);
  if (known.expressions.has(first)) ask = null;
  else if (known.variables.has(first)) ask = known.variables.get(first) ?? null;
  else {
    const read = readSide(model, toks, 1);
    if ('problem' in read) return { condition: null, problem: read.problem };
    ({ side: left, at: n } = read);
    ask = left.ask;
  }
  const relation = toks[n + 1];
  if (relation === undefined || toks[n + 2] === undefined) return { condition: null, problem: INCOMPLETE };
  const right = toks.slice(n + 2);
  const condition = left && RELATIONS.includes(relation as Relation) ? { left, relation: relation as Relation, right: right.map(quoted).join(' ') } : null;
  if (!RELATIONS.includes(relation as Relation)) return { condition, problem: `“${relation}” is not a comparison. SWMM takes ${list(RELATIONS)}.` };
  let end = n + 3;
  if (!known.variables.has(key(right[0] as string))) {
    if (begins(right[0], SUBJECTS)) {
      const other = readSide(model, toks, n + 2);
      if ('problem' in other) return { condition, problem: other.problem };
      end = other.at + 1;
    } else {
      const problem = valueProblem(right[0] as string, ask);
      if (problem) return { condition, problem };
    }
  }
  if (begins(toks[end], KEYWORDS)) return { condition, problem: `“${toks[end] as string}” begins another clause, and a clause has a line of its own.` };
  return { condition, problem: null };
}

const ACTION = 'The action is not complete. It reads: the kind of link, its name, STATUS or SETTING, an equals sign, and the value.';

/** What is wrong with a setting: a number, a curve, a time series or the three numbers of a PID controller. */
function settingProblem(model: Model, subject: Acted, value: readonly string[]): string | null {
  const [first, ...rest] = value as [string, ...string[]];
  const type = begins(first, ['CURVE', 'TIMESERIES', 'PID']);
  if (type === 'CURVE') {
    if (rest[0] === undefined) return 'CURVE is followed by the name of a curve.';
    return curvesOf(model).some((curve) => key(curve.name) === key(rest[0] as string)) ? null : `The model has no curve “${rest[0]}”.`;
  }
  if (type === 'TIMESERIES') {
    if (rest[0] === undefined) return 'TIMESERIES is followed by the name of a time series.';
    if (!seriesNames(model).some((name) => key(name) === key(rest[0] as string))) return `The model has no time series “${rest[0]}”.`;
    // SWMM stops at a series that is the rain of a gauge and something else as well.
    const gauge = rowsOf(model, 'RAINGAGES').find((row) => key(row[4] ?? '') === 'TIMESERIES' && key(row[5] ?? '') === key(rest[0] as string));
    return gauge ? `${rest[0]} is the rain of ${gauge[0] as string}, and SWMM does not let a rule use the series of a rain gauge.` : null;
  }
  if (type === 'PID') return rest.length >= 3 && rest.slice(0, 3).every((word) => numberOf(word) !== null) ? null : 'PID is followed by three numbers: the gain, the integral time and the derivative time, both in minutes.';
  const number = numberOf(first);
  if (number === null) return `“${first}” is not a setting: a number, CURVE and a name, TIMESERIES and a name, or PID and three numbers.`;
  return subject !== 'PUMP' && (number < 0 || number > 1) ? `The setting of ${A[KIND[subject]]} goes from 0, shut, to 1, fully open. ${first} is outside that.` : null;
}

function readAction(model: Model, toks: readonly string[]): { action: Action | null; problem: string | null } {
  if (toks.length < 6) return { action: null, problem: ACTION };
  const subject = begins(toks[1], SUBJECTS);
  if (!subject || !(ACTED as readonly string[]).includes(subject)) return { action: null, problem: `An action is taken on a CONDUIT, a PUMP, an ORIFICE, a WEIR or an OUTLET, and “${toks[1] as string}” is none of them.` };
  const acted = subject as Acted;
  const found = find(model, 'link', toks[2] as string);
  if (!found) return { action: null, problem: `The model has no link “${toks[2] as string}”.` };
  if (found.kind !== KIND[acted]) return { action: null, problem: `${found.id} is ${A[found.kind]}, not ${A[KIND[acted]]}.` };
  const what = begins(toks[3], ATTRIBUTES);
  const value = toks.slice(5);
  const action = what === 'STATUS' || what === 'SETTING' ? { subject: acted, id: found.id, what, value: value.map(quoted).join(' ') } as Action : null;
  let problem: string | null = null;
  if (acted === 'CONDUIT') {
    if (what !== 'STATUS') problem = 'A conduit can only be opened and closed: STATUS = OPEN or CLOSED.';
    else if (!begins(value[0], ['CLOSED', 'OPEN'])) problem = `A conduit is OPEN or CLOSED, not “${value[0] as string}”.`;
  } else if (acted === 'PUMP' && what === 'STATUS') {
    if (!begins(value[0], ['OFF', 'ON'])) problem = `A pump is ON or OFF, not “${value[0] as string}”.`;
  } else if (what === 'SETTING') problem = settingProblem(model, acted, value);
  else problem = acted === 'PUMP' ? 'A pump takes STATUS = ON or OFF, or a SETTING.' : `${A[KIND[acted]][0]?.toUpperCase()}${A[KIND[acted]].slice(1)} takes a SETTING, from 0, shut, to 1, fully open.`;
  if (problem) return { action, problem };
  const end = begins(value[0], ['CURVE', 'TIMESERIES']) ? 7 : begins(value[0], ['PID']) ? 9 : 6;
  if (what === 'SETTING' && begins(toks[end], KEYWORDS)) return { action, problem: `“${toks[end] as string}” begins another clause, and a clause has a line of its own.` };
  return { action, problem: null };
}

const ORDER = 'It is out of place: a rule goes RULE, IF, THEN, and then ELSE and PRIORITY if it has them.';

function read(doc: Doc): Rules {
  const model = modelOf(doc);
  const known: Known = { variables: new Map(), expressions: new Set() };
  const rules: Rule[] = [];
  const named: Named[] = [];
  const stray: Rules['stray'] = [];
  const names = new Set<string>();
  let rule: Rule | null = null;
  let state: Keyword | null = null;
  ruleLines(doc).forEach((line, at) => {
    const toks = words(line);
    if (toks.length === 0) return;
    const head = toks[0] as string;
    const text = line.split(';', 1)[0]?.trim().slice(head.length).trim() ?? '';
    const kind = begins(head, ['VARIABLE', 'EXPRESSION']);
    if (kind) {
      let problem: string | null = null;
      if (kind === 'VARIABLE') {
        if (toks.length < 5 || (toks.length < 6 && !begins(toks[3], ['SIMULATION']))) problem = 'A named value reads: VARIABLE, its name, an equals sign, and what it looks at.';
        else if ((ATTRIBUTES as readonly string[]).includes(key(toks[1] as string))) problem = `${toks[1] as string} is a word of SWMM's own, and cannot be the name of a value.`;
        else if (toks[2] !== '=') problem = `An equals sign goes after the name, not “${toks[2] as string}”.`;
        else {
          const side = readSide(model, toks, 3);
          if ('problem' in side) ({ problem } = side);
          else known.variables.set(key(toks[1] as string), side.side.ask);
        }
        if (problem && toks[1] !== undefined) known.variables.set(key(toks[1]), null);
      } else if (toks.length < 4) problem = 'A formula reads: EXPRESSION, its name, an equals sign, and the formula.';
      else known.expressions.add(key(toks[1] as string));
      named.push({ at, kind, name: toks[1] ?? '', text, problem });
      return;
    }
    const keyword = begins(head, KEYWORDS);
    if (!keyword) {
      stray.push({ at, text: line.trim(), problem: `SWMM does not know “${head}” at the start of a line of a rule. A line begins with ${list(KEYWORDS)}.` });
      return;
    }
    if (keyword === 'RULE') {
      const name = toks[1] ?? '';
      rule = { name, at, end: at, clauses: [], priority: '', priorityAt: null, problems: [] };
      if (name === '') rule.problems.push('The rule has no name.');
      else if (names.has(key(name))) rule.problems.push(`Another rule is called ${name} already.`);
      if (toks.length > 2) rule.problems.push(`The name of a rule is one word, and “${toks.slice(1).join(' ')}” is ${toks.length - 1}.`);
      names.add(key(name));
      rules.push(rule);
      state = 'RULE';
      return;
    }
    if (!rule) {
      stray.push({ at, text: line.trim(), problem: 'This line stands before any rule. A rule begins with RULE and its name.' });
      return;
    }
    rule.end = at;
    if (keyword === 'PRIORITY') {
      const ok = state === 'THEN' || state === 'ELSE';
      rule.priority = toks[1] ?? '';
      rule.priorityAt = at;
      if (!ok) rule.problems.push(`The line PRIORITY: ${ORDER[0]?.toLowerCase()}${ORDER.slice(1)}`);
      else if (numberOf(toks[1]) === null) rule.problems.push(`The priority “${toks[1] ?? ''}” is not a number.`);
      else if (toks.length > 2) rule.problems.push('A priority is one number.');
      state = 'PRIORITY';
      return;
    }
    // A clause is a condition while the rule is at its IF, and an action after THEN and ELSE.
    const ordered = keyword === 'IF' ? state === 'RULE' : keyword === 'THEN' ? state === 'IF' : keyword === 'ELSE' ? state === 'THEN' : keyword === 'OR' ? state === 'IF' : state === 'IF' || state === 'THEN' || state === 'ELSE';
    const part: Clause['part'] = keyword === 'IF' || keyword === 'OR' ? 'if' : keyword === 'THEN' ? 'then' : keyword === 'ELSE' ? 'else' : state === 'THEN' ? 'then' : state === 'ELSE' ? 'else' : 'if';
    if (ordered && keyword !== 'AND' && keyword !== 'OR') state = keyword;
    const { condition, action, problem } = part === 'if' ? { ...readCondition(model, toks, known), action: null } : { ...readAction(model, toks), condition: null };
    rule.clauses.push({ at, part, join: keyword === 'AND' && part === 'if' ? 'AND' : keyword === 'OR' ? 'OR' : null, text, condition, action, problem: ordered ? problem : ORDER });
  });
  for (const one of rules) {
    if (!one.clauses.some((clause) => clause.part === 'if')) one.problems.push('The rule has no condition yet: a line that begins with IF.');
    else if (!one.clauses.some((clause) => clause.part === 'then')) one.problems.push('The rule does nothing yet: it has no line that begins with THEN.');
  }
  const problems = stray.length + named.filter((one) => one.problem).length + rules.reduce((sum, one) => sum + one.problems.length + one.clauses.filter((clause) => clause.problem).length, 0);
  return { rules, named, stray, problems };
}

const reads = new WeakMap<Doc, Rules>();
/** The rules of a model, with what SWMM would stop at. */
export function rulesOf(doc: Doc): Rules {
  let found = reads.get(doc);
  if (!found) reads.set(doc, found = read(doc));
  return found;
}

// ---------------------------------------------------------------- what a clause can say in this model

export const conditionText = ({ left, relation, right }: Condition): string => `${left.subject}${left.subject === 'SIMULATION' ? '' : ` ${quoted(left.id)}`} ${left.ask} ${relation} ${right}`;
export const actionText = ({ subject, id, what, value }: Action): string => `${subject} ${quoted(id)} ${what} = ${value}`;

const FIRST: Record<Subject, readonly Kind[]> = {
  GAGE: ['gage'], NODE: ['storage', 'junction', 'divider', 'outfall'], LINK: ['conduit', 'pump', 'orifice', 'weir', 'outlet'], CONDUIT: ['conduit'], PUMP: ['pump'], ORIFICE: ['orifice'],
  WEIR: ['weir'], OUTLET: ['outlet'], SIMULATION: [],
};
/** The names that a kind of thing can have in this model, the likeliest first: a rule on a node is mostly about a pond. */
export const namesFor = (model: Model, subject: Subject): string[] => FIRST[subject].flatMap((kind) => rowsOf(model, HOME[kind]).flatMap(([name]) => (name === undefined ? [] : [name])));

/** The kinds of thing that a condition can look at in this model, and that an action can be taken on. */
export function subjectsOf(model: Model): { conditions: Subject[]; actions: Acted[] } {
  const has = (subject: Subject): boolean => subject === 'SIMULATION' || namesFor(model, subject).length > 0;
  return { conditions: (['NODE', 'LINK', 'PUMP', 'ORIFICE', 'WEIR', 'OUTLET', 'GAGE', 'SIMULATION'] as const).filter(has), actions: (['PUMP', 'ORIFICE', 'WEIR', 'OUTLET', 'CONDUIT'] as const).filter(has) };
}

const startOf = (model: Model): string => rowsOf(model, 'OPTIONS').findLast(([option]) => key(option ?? '') === 'START_DATE')?.[1] ?? '1/1/2004';
/** A value that an attribute can be compared with, to start from. */
const valueFor = (model: Model, { subject, ask }: Side): string => (ask === 'STATUS' ? (subject === 'PUMP' ? 'ON' : 'OPEN') : ask === 'CLOCKTIME' ? '12:00' : ask === 'DATE' ? startOf(model) : ask === 'DAY' || ask === 'MONTH' || ask === 'DAYOFYEAR' ? '1' : '0');

/**
 * A condition that SWMM takes, as near as can be to the one that is wanted: a name of the kind of thing it looks at,
 * something that this kind has, and a value that can be compared with it. So a change to one of its fields never leaves
 * a clause that stops the run.
 */
export function fitCondition(model: Model, wanted: Condition): Condition {
  const { subject } = wanted.left;
  const family = FAMILY[subject];
  const id = family === null ? '' : find(model, family, wanted.left.id)?.id ?? namesFor(model, subject)[0] ?? wanted.left.id;
  const ask = ASKS[subject].includes(wanted.left.ask) || (subject === 'GAGE' && /^([1-9]|[1-3]\d|4[0-8])-HR_DEPTH$/.test(wanted.left.ask)) ? wanted.left.ask : ASKS[subject][0] as string;
  const left = { subject, id, ask };
  const right = words(wanted.right);
  const other = right.length > 1 && begins(right[0], SUBJECTS) ? readSide(model, right, 0) : null;
  const fits = right.length > 0 && (other ? !('problem' in other) : valueProblem(right[0] as string, ask) === null);
  return { left, relation: wanted.relation, right: fits ? wanted.right : valueFor(model, left) };
}

/** The same for an action: a link of the kind it names, and a value that this kind takes. */
export function fitAction(model: Model, wanted: Action): Action {
  const { subject } = wanted;
  const found = find(model, 'link', wanted.id);
  const id = found?.kind === KIND[subject] ? found.id : namesFor(model, subject)[0] ?? wanted.id;
  const what = subject === 'CONDUIT' ? 'STATUS' : subject === 'PUMP' ? wanted.what : 'SETTING';
  const value = words(wanted.value);
  const fits = value.length > 0 && (what === 'STATUS' ? begins(value[0], subject === 'PUMP' ? ['OFF', 'ON'] : ['CLOSED', 'OPEN']) !== null : settingProblem(model, subject, value) === null);
  return { subject, id, what, value: fits ? wanted.value : what === 'STATUS' ? (subject === 'PUMP' ? 'ON' : 'OPEN') : '1' };
}

// ---------------------------------------------------------------- changing

const ruleNamed = (doc: Doc, name: string): Rule | undefined => rulesOf(doc).rules.find((rule) => key(rule.name) === key(name));
const KEY: Record<Clause['part'], string> = { if: 'IF', then: 'THEN', else: 'ELSE' };
/** The keyword of a line as its author wrote it: IF, If or if. */
const keywordAt = (doc: Doc, at: number): string => words(ruleLines(doc)[at] ?? '')[0] ?? '';
/** What is typed, with plain blanks for others: one that does not break, as a text program puts between two words, is a letter to SWMM. */
const plainBlanks = (typed: string): string => typed.replace(/[^\S\t\r\n]/g, ' ');
/** A keyword in the letters that the rule already uses. */
const cased = (keyword: string, like: string): string => (like !== '' && like === like.toLowerCase() ? keyword.toLowerCase() : keyword);

/** Other words for a clause. What SWMM would stop at goes nowhere, and is said. */
export function setClause(doc: Doc, at: number, text: string): Outcome {
  const line = ruleLines(doc)[at];
  if (line === undefined || text.trim() === '') return { problem: 'A clause cannot be empty. Take it out with its button.' };
  if (/[;\r\n[\]]/.test(text)) return { problem: 'A clause is one line, without a semicolon or a square bracket.' };
  const next = splice(doc, at, 1, lineWith(line, keywordAt(doc, at), plainBlanks(text).trim()));
  const clause = rulesOf(next).rules.flatMap((rule) => rule.clauses).find((one) => one.at === at);
  return clause?.problem ? { problem: clause.problem } : next;
}

/** AND or OR before a condition that is not the first of its rule. */
export function setJoin(doc: Doc, at: number, join: 'AND' | 'OR'): Doc {
  const line = ruleLines(doc)[at] as string;
  const clause = rulesOf(doc).rules.flatMap((rule) => rule.clauses).find((one) => one.at === at);
  if (!clause || clause.join === null || clause.join === join) return doc;
  return splice(doc, at, 1, lineWith(line, cased(join, keywordAt(doc, at)), clause.text));
}

/** The opposite of a status, and of a setting: shut where it was fully open, and fully open where it was anything less. */
const flipped = (value: string): string => ({ ON: 'OFF', OFF: 'ON', OPEN: 'CLOSED', CLOSED: 'OPEN' }[key(value)] ?? (numberOf(value) === null ? value : numberOf(value) === 1 ? '0' : '1'));
/**
 * The action that a rule most likely wants next. Otherwise, a rule mostly does the opposite of what it does, to the
 * same link. And one more action is about another link: the first pump, gate or weir that this part leaves alone.
 */
function actionFor(model: Model, rule: Rule | undefined, part: 'then' | 'else'): Action | null {
  const used = new Set(rule?.clauses.flatMap((clause) => (clause.part === part && clause.action ? [key(clause.action.id)] : [])));
  if (part === 'else') {
    const mirrored = rule?.clauses.find((clause) => clause.part === 'then' && clause.action && clause.problem === null && !used.has(key(clause.action.id)))?.action;
    if (mirrored) return { ...mirrored, value: flipped(mirrored.value) };
  }
  const { actions } = subjectsOf(model);
  for (const subject of actions) {
    const id = namesFor(model, subject).find((name) => !used.has(key(name)));
    if (id !== undefined) return fitAction(model, { subject, id, what: 'STATUS', value: '' });
  }
  return actions[0] ? fitAction(model, { subject: actions[0], id: '', what: 'STATUS', value: '' }) : null;
}

/** One more condition or action at the end of a part of a rule. */
export function addClause(doc: Doc, name: string, part: Clause['part']): Outcome {
  const rule = ruleNamed(doc, name);
  if (!rule) return { problem: `The model has no rule ${name}.` };
  const model = modelOf(doc);
  let text: string;
  if (part === 'if') text = conditionText(fitCondition(model, { left: { subject: 'SIMULATION', id: '', ask: 'TIME' }, relation: '>', right: '0' }));
  else {
    const action = actionFor(model, rule, part);
    if (!action) return { problem: 'An action is taken on a link, and the model has none yet.' };
    text = actionText(action);
  }
  const own = rule.clauses.filter((clause) => clause.part === part);
  // A part that the rule does not have yet goes where SWMM reads it: IF after RULE, THEN after the conditions, ELSE after the actions.
  const after = own.at(-1)?.at ?? (part === 'if' ? rule.at : part === 'then' ? rule.clauses.findLast((clause) => clause.part === 'if')?.at ?? rule.at : rule.clauses.findLast((clause) => clause.part === 'then')?.at ?? rule.at);
  const lines = ruleLines(doc);
  const like = keywordAt(doc, rule.clauses[0]?.at ?? rule.at);
  const model1 = lines[rule.clauses[0]?.at ?? rule.at] ?? '';
  return splice(doc, after + 1, 0, `${indentOf(model1)}${cased(own.length ? 'AND' : KEY[part], like)} ${text}`);
}

/** Takes a clause out. The one after it becomes the first of its part, and a rule keeps a condition and an action. */
export function removeClause(doc: Doc, at: number): Outcome {
  const rule = rulesOf(doc).rules.find((one) => one.clauses.some((clause) => clause.at === at));
  const clause = rule?.clauses.find((one) => one.at === at);
  if (!rule || !clause) return doc;
  const own = rule.clauses.filter((one) => one.part === clause.part);
  if (own.length === 1 && clause.part !== 'else') return { problem: clause.part === 'if' ? 'A rule keeps one condition. Take the rule out to be rid of it.' : 'A rule keeps one action. Take the rule out to be rid of it.' };
  let next = doc;
  const follower = own[own.indexOf(clause) + 1];
  if (own[0] === clause && follower) next = splice(next, follower.at, 1, lineWith(ruleLines(next)[follower.at] as string, cased(KEY[clause.part], keywordAt(next, follower.at)), follower.text));
  return splice(next, at, 1);
}

/** The priority of a rule, which decides between two rules that want different things of one link. Nothing typed takes the line out. */
export function setPriority(doc: Doc, name: string, typed: string): Outcome {
  const rule = ruleNamed(doc, name);
  if (!rule) return { problem: `The model has no rule ${name}.` };
  const value = typed.trim().replace(',', '.');
  if (value === '') return rule.priorityAt === null ? doc : splice(doc, rule.priorityAt, 1);
  if (numberOf(value) === null) return { problem: `“${typed.trim()}” is not a number. A rule with a higher number wins.` };
  if (rule.priorityAt !== null) return rule.priority === value ? doc : splice(doc, rule.priorityAt, 1, lineWith(ruleLines(doc)[rule.priorityAt] as string, keywordAt(doc, rule.priorityAt), value));
  const last = rule.clauses.at(-1)?.at ?? rule.at;
  return splice(doc, last + 1, 0, `${indentOf(ruleLines(doc)[last] ?? '')}${cased('PRIORITY', keywordAt(doc, last))} ${value}`);
}

const nameProblem = (doc: Doc, name: string, but?: string): string | null => {
  if (name === '') return 'A rule needs a name.';
  if (/[\s;"[\]]/.test(name)) return 'A name is one word, without spaces, semicolons, quotes or square brackets.';
  return rulesOf(doc).rules.some((rule) => key(rule.name) === key(name) && (but === undefined || key(rule.name) !== key(but))) ? `Another rule is called ${name} already.` : null;
};

export function renameRule(doc: Doc, name: string, typed: string): Outcome {
  const rule = ruleNamed(doc, name);
  const next = typed.trim();
  if (!rule) return { problem: `The model has no rule ${name}.` };
  if (next === rule.name) return doc;
  const problem = nameProblem(doc, next, name);
  return problem ? { problem } : splice(doc, rule.at, 1, lineWith(ruleLines(doc)[rule.at] as string, keywordAt(doc, rule.at), next));
}

/** The next name in the way the model names its rules: after R2 comes R3. */
function newRuleName(doc: Doc): string {
  const { rules } = rulesOf(doc);
  const taken = new Set(rules.map((rule) => key(rule.name)));
  const last = /^(.*?)(\d+)$/.exec(rules.at(-1)?.name ?? '');
  const prefix = last?.[1] ?? 'R';
  let number = last ? Number(last[2]) + 1 : rules.length + 1;
  while (taken.has(key(`${prefix}${number}`))) number += 1;
  return `${prefix}${number}`;
}

/** A new rule at the end, that SWMM takes as it stands: from the start of the run on, the first pump or gate of the model is on or open. */
export function addRule(doc: Doc): { doc: Doc; name: string } | { problem: string } {
  const model = modelOf(doc);
  const action = actionFor(model, undefined, 'then');
  if (!action) return { problem: 'A rule acts on a link: a pump, an orifice, a weir, an outlet or a conduit. The model has none yet.' };
  const name = newRuleName(doc);
  const lines = ruleLines(doc);
  let end = lines.length;
  while (end > 0 && (lines[end - 1] as string).trim() === '') end -= 1;
  const rule = [`RULE ${name}`, `IF ${conditionText({ left: { subject: 'SIMULATION', id: '', ask: 'TIME' }, relation: '>', right: '0' })}`, `THEN ${actionText(action)}`];
  // An empty line sets a rule off from what stands before it.
  const added = end > 0 ? ['', ...rule] : rule;
  return { doc: lines.length === 0 ? addLines(doc, 'CONTROLS', added) : splice(doc, end, 0, ...added), name };
}

/** Takes a rule out, with the note that stands right over it and the empty line that set it off. */
export function removeRule(doc: Doc, name: string): Doc {
  const rule = ruleNamed(doc, name);
  if (!rule) return doc;
  const lines = ruleLines(doc);
  let from = rule.at;
  while (from > 0 && /^\s*;(?!;)/.test(lines[from - 1] as string)) from -= 1;
  let to = rule.end + 1;
  if (from > 0 && (lines[from - 1] as string).trim() === '') from -= 1;
  // The empty line at the end of the section stays: it is what sets the next section off.
  else if (to < lines.length - 1 && (lines[to] as string).trim() === '') to += 1;
  return splice(doc, from, to - from);
}

/** The rules as one text, for what the form has no fields for: named values, formulas and notes. */
export const rulesText = (doc: Doc): string => {
  const lines = ruleLines(doc);
  let end = lines.length;
  while (end > 0 && (lines[end - 1] as string).trim() === '') end -= 1;
  return lines.slice(0, end).join('\n');
};

/** Puts a text in place of all the rules. It is taken as it is typed, but for its blanks: what is wrong with it is said beside the rules. */
export function setRulesText(doc: Doc, typed: string): Outcome {
  const lines = plainBlanks(typed).replace(/\s+$/, '').split(/\r\n|\n|\r/);
  const open = lines.findIndex((line) => words(line)[0]?.startsWith('['));
  if (open >= 0) return { problem: `Line ${open + 1} begins with a square bracket, which would start another section of the file.` };
  if (rulesText(doc) === lines.join('\n')) return doc;
  const places = placesOf(doc);
  if (places.length === 0 && !doc.parts.some((part) => part.name === 'CONTROLS')) return typed.trim() === '' ? doc : addLines(doc, 'CONTROLS', lines);
  // The text goes into the first section of rules, and a second one is emptied.
  let first = true;
  return {
    ...doc,
    parts: doc.parts.map((part) => {
      if (part.name !== 'CONTROLS') return part;
      const next = first ? [...lines, ''] : [];
      first = false;
      return { ...part, lines: next };
    }),
  };
}
