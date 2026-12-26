// The control rules of a model, read the way SWMM reads them and changed a line at a time, so that the notes and the
// spacing of every other line stay as their author wrote them. What a clause may say is taken from the source of SWMM
// 5.2 (controls.c): a word is a keyword when it begins with the keyword's letters.
import { MOST_WORDS, flowUnits, isMetric, key, misreadNumber, numberOf, numberRead, plainPart, rowsOf, wholeWords, words } from '../../compare/model';
import type { Model } from '../../compare/model';
import { FOUR_DIGITS, dayRead, hoursRead, misreadTime, momentOf, yearSays } from '../../compare/rain';
import { MOST_BYTES, addLines, below, longLine, modelOf } from './doc';
import type { Doc } from './doc';
import { readFormula } from './formula';
import { HOME, escaped, find, usedGauges } from './objects';
import type { Family, Kind } from './objects';
import { linesOf, seriesNamed } from './tables';
import type { Outcome } from './tables';
import { unitsOf } from './units';
import type { Units } from './units';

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
const ASKS: Record<Subject, readonly string[]> = {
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
/** The kinds of link that have what others do not. SWMM lets a rule look at it all the same, has no value there, and never takes the condition for true. */
const ONLY: Partial<Record<string, readonly Kind[]>> = {
  STATUS: ['conduit', 'pump'], SETTING: ['pump', 'orifice', 'weir'], VELOCITY: ['conduit'], FULLFLOW: ['conduit'], FULLDEPTH: ['conduit'], LENGTH: ['conduit'], SLOPE: ['conduit'],
};
const hasValue = (kind: Kind | undefined, ask: string): boolean => kind === undefined || (ONLY[ask]?.includes(kind) ?? true);

/** One side of a comparison: what is looked at. The run as a whole has no name. */
export interface Side { subject: Subject; id: string; ask: string }
export interface Condition { left: Side; relation: Relation; /** A value, or another thing to look at, in SWMM's words. */ right: string }
export interface Action { subject: Acted; id: string; what: 'STATUS' | 'SETTING'; /** ON, 0.5, CURVE C1, TIMESERIES T1 or PID 1 0 0. */ value: string }
/** A part of the model that a line of the rules names, whether the model has it or not. */
export interface Mention { family: Family; id: string; isThere: boolean }
/** What is found out about a line while it is read. */
interface Said {
  /** What SWMM would stop at. */
  problem: string | null;
  /** What SWMM takes for something else than stands there, and says nothing of. */
  hazard: string | null;
  /** What else it takes so. The page says it once the first is put right. */
  also: string[];
  /** The parts of the model that it names. */
  names: Mention[];
}
export interface Clause extends Said {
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
  /** Whether its problem is a series that a rain gauge reads as well. SWMM stops at the gauge then, and the page says it there too. */
  isShared: boolean;
}
export interface Rule {
  name: string;
  at: number;
  /** Its last line. */
  end: number;
  clauses: Clause[];
  priority: string;
  priorityAt: number | null;
  /** What SWMM would stop at in the rule as a whole. */
  problems: string[];
  /** What SWMM takes its priority for, where that is something else than stands there. */
  hazard: string | null;
  /** Why the rule never does anything. SWMM runs with it all the same. */
  idle: string | null;
}
/** A named value or a formula of named values, which a condition can look at. The page shows them as text. */
export interface Named extends Said { at: number; kind: 'VARIABLE' | 'EXPRESSION'; name: string; text: string }
export interface Rules {
  rules: Rule[];
  named: Named[];
  /** Lines that SWMM stops at before it has read a clause: those that belong to no rule, and those that are too long. */
  stray: { at: number; text: string; problem: string }[];
  /** How many places SWMM would stop at. */
  problems: number;
  /** How many more it takes for something else than stands there. */
  hazards: number;
}

const begins = <T extends string>(word: string | undefined, among: readonly T[]): T | null => (word === undefined ? null : among.find((one) => key(word).startsWith(one)) ?? null);
const quoted = (word: string): string => (word === '' || /[ \t;]/.test(word) ? `"${word}"` : word);
const list = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} or ${names.at(-1) as string}`);

interface Place { part: number; line: number }
/** Every line of the rules. A file may have the section more than once, and SWMM reads them as one. */
function placesOf(doc: Doc): Place[] {
  return doc.parts.flatMap((part, i) => (part.name === 'CONTROLS' ? part.lines.map((_, line) => ({ part: i, line })) : []));
}
const lineAt = (doc: Doc, { part, line }: Place): string => doc.parts[part]?.lines[line] ?? '';
/** The lines of the rules, as the file has them. */
export const ruleLines = (doc: Doc): string[] => placesOf(doc).map((place) => lineAt(doc, place));

/** The links that SWMM asks the kind of when a rule acts on them. It takes any other for a conduit, and one that it has not come to yet as well. */
const GATES = ['PUMP', 'ORIFICE', 'WEIR', 'OUTLET'] as const;
/** The rules below the pumps and the gates, where SWMM knows what they act on. EPA's program writes them there. */
const settled = (doc: Doc): Doc => GATES.reduce((next, kind) => below(next, 'CONTROLS', HOME[KIND[kind]]), doc);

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

/** Blanks that are letters to SWMM, such as one that does not break. They look like any other. */
const ODD_BLANKS = /[^\S \t\r\n]+/g;
/** A text with plain blanks for such ones. */
const plainBlanks = (text: string): string => text.replace(/[^\S \t\r\n]/g, ' ');
/** A word without such blanks at its ends. */
const bare = (word: string): string => word.replace(/^[^\S \t\r\n]+|[^\S \t\r\n]+$/g, '');
/** A word up to the first of such blanks in it, and what stands behind that. */
function parted(word: string): [own: string, behind: string] {
  const at = word.search(ODD_BLANKS);
  return at > 0 ? [word.slice(0, at), word.slice(at).trim()] : [word, ''];
}
/** What the page says, without the blanks at the ends of a word that it quotes. */
const clean = (says: string): string => plainBlanks(says).replace(/“ +| +”/g, (quote) => quote.trim());
/** What to say of such blanks in a line, or in a word of it: between which words the first one is, and how many more there are. */
function oddBlanks(text: string, isToBlame: boolean): string {
  const [first, ...more] = [...text.matchAll(ODD_BLANKS)] as [RegExpExecArray, ...RegExpExecArray[]];
  const wordsIn = (part: string): string[] => plainBlanks(part).replaceAll('"', ' ').trim().split(/\s+/);
  const [left, right] = [wordsIn(text.slice(0, first.index)).at(-1), wordsIn(text.slice(first.index + first[0].length))[0]];
  const where = !left ? `before “${right ?? ''}”` : !right ? `behind “${left}”` : `between “${left}” and “${right}”`;
  const others = more.length > 0 ? ` The line has ${more.length} more of them.` : '';
  return `The blank ${where} is one that does not break, as web pages have them, and SWMM takes it for a letter.${others}${isToBlame ? ` Type ${more.length > 0 ? 'them' : 'it'} again.` : ''}`;
}

const nothing = (): Said => ({ problem: null, hazard: null, also: [], names: [] });
const stop = (said: Said, says: string): null => {
  said.problem ??= clean(says);
  return null;
};
const warn = (said: Said, says: string | null): void => {
  if (says === null) return;
  if (said.hazard === null) said.hazard = clean(says);
  else said.also.push(clean(says));
};
/** What a message is about, whatever the word that it quotes. */
const aboutWhat = (problem: string): string => problem.replace(/“[^”]*”/g, '');
/**
 * Reads a line, and says of what SWMM stops at there what a person can see: a blank that does not break makes one word of
 * two, or another word of one. Such blanks are to blame where the line is right with plain ones in their place, and where
 * a word is nothing else, “” in what is said: SWMM stops there, or takes it for 0. Where something else is wrong as well,
 * that comes first.
 */
function asSeen<T extends { problem: string | null; hazard?: string | null }>(line: string, readIt: (toks: readonly string[]) => T): T {
  const said = readIt(wholeWords(line));
  const code = line.split(';', 1)[0] as string;
  if (plainBlanks(code) === code) return said;
  if (said.problem === null) return said.hazard?.includes('“”') ? { ...said, hazard: oddBlanks(code, true) } : said;
  const { problem } = readIt(wholeWords(plainBlanks(code)));
  if (problem === null || said.problem.includes('“”')) return { ...said, problem: oddBlanks(code, true) };
  return { ...said, problem: aboutWhat(problem) === aboutWhat(said.problem) ? problem : `${said.problem} ${oddBlanks(code, false)}` };
}

const short = (text: string): string => (text.length > 40 ? `${text.slice(0, 40).trimEnd()}…` : text);
/** AM or PM at the end of a time. */
const HALF = /(?:^|[^a-z])([ap])\.?\s?m\.?$/i;
/**
 * The time of day that AM or PM makes of the hours that SWMM reads, where that is another one: six in the evening is 18:00
 * to it. Only of hours, or of hours and minutes with a colon: it takes 6.30 PM for 6:18, and that is not half past six.
 */
function timeOfDay(word: string, hours: number): number | null {
  const half = /^\d+(?::\d\d){0,2}\s*[ap]/i.test(word) ? HALF.exec(word)?.[1]?.toLowerCase() : undefined;
  return half === 'p' && hours < 12 ? hours + 12 : half === 'a' && hours >= 12 && hours < 13 ? hours - 12 : null;
}
/** What to say of a time of which SWMM leaves out the end. */
function cutTime(word: string, hours: number, ask: string): string {
  const isHalf = HALF.test(word);
  const meant = ask === 'CLOCKTIME' ? timeOfDay(word, hours) : null;
  const instead = meant !== null ? `Write ${momentOf(meant, false)}`
    : ask === 'TIME' && isHalf ? 'TIME is the hours since the start of the run, and the time of day is CLOCKTIME'
      : ask === 'CLOCKTIME' && isHalf ? 'It counts the hours of a day up to 24: 1:30 PM is 13:30, and 12:30 AM is 0:30'
        : 'Write hours as a number, 1.5, or as hours and minutes, 1:30';
  return `SWMM takes “${short(word)}” for ${momentOf(hours, false)} and leaves out the rest of it. ${instead}.`;
}

/** What to say of a number that is another one to SWMM. With a blank that does not break before it, it is 0. */
const otherNumber = (word: string): string | null => (/^[^\S \t\r\n]/.test(word) ? oddBlanks(word, true) : misreadNumber(word));

type Value = Pick<Said, 'problem' | 'hazard'>;
const FINE: Value = { problem: null, hazard: null };
/** What SWMM makes of a value beside something that is a status, a time, a date or a number (getPremiseValue in controls.c). */
function valueOf(word: string, ask: string): Value {
  const number = numberRead(word);
  const within = (low: number, high: number): boolean => number !== null && number >= low && number <= high;
  const stops = (words: string): Value => ({ problem: `“${word}” ${words}`, hazard: null });
  const runs = (hazard: string | null): Value => ({ problem: null, hazard });
  switch (ask) {
    case 'STATUS': return begins(word, ['OFF', 'ON', 'CLOSED', 'OPEN']) ? runs(null) : stops('is not a status. A pump is ON or OFF, a conduit OPEN or CLOSED.');
    case 'TIME': case 'CLOCKTIME': case 'TIMEOPEN': case 'TIMECLOSED': {
      const hours = hoursRead(word);
      if (hours === null) return stops('is not a time. Write hours as a number, 1.5, or as hours and minutes, 1:30.');
      // SWMM takes 1.5 for a number only where nothing at all stands behind it, and for the first hour otherwise.
      const own = plainPart(word);
      if (own !== word && hours !== hoursRead(own)) return runs(/^\s/.test(word.slice(own.length)) ? oddBlanks(word, true) : cutTime(word, hours, ask));
      return runs(misreadTime(word, hours, null) === null && (ask === 'CLOCKTIME' || !HALF.test(word)) ? null : cutTime(word, hours, ask));
    }
    case 'DATE': {
      const day = dayRead(word);
      return day === null ? stops('is not a date. Write month/day/year, as in 7/1/2026.') : runs(day < FOUR_DIGITS ? yearSays(word, day) : null);
    }
    case 'DAY': return within(1, 7) ? runs(otherNumber(word)) : stops('is not a day of the week: a number from 1, Sunday, to 7, Saturday.');
    case 'MONTH': return within(1, 12) ? runs(otherNumber(word)) : stops('is not a month: a number from 1 to 12.');
    case 'DAYOFYEAR': {
      // SWMM puts a year behind the first six letters and looks for a date there: 7/1/2026 is a day of the year 20, and 1.5 the fifth of January.
      const [read, meant] = [`${word.slice(0, 6)}/1947`, `${/^\w+[-/]\d+/.exec(word)?.[0] ?? ''}/1947`].map(dayOfYear);
      if (read === null) return within(1, 365) ? runs(otherNumber(word)) : stops('is not a day of the year: month/day, as in 7/1, or a number from 1 to 365.');
      return runs(read === meant ? null : `SWMM takes “${word}” for day ${read} of the year. Write month/day, as in 7/1, or a whole number from 1 to 365.`);
    }
    default: return number === null ? stops('is not a number.') : runs(otherNumber(word));
  }
}
/** The day of its year that a date is to SWMM, from 1 on. */
function dayOfYear(date: string): number | null {
  const day = dayRead(date);
  if (day === null) return null;
  const first = new Date(day * 3_600_000);
  first.setUTCMonth(0, 1);
  return day / 24 - first.getTime() / 86_400_000 + 1;
}

/** The unit of what a condition asks for, as the page writes it, or nothing where it has none. */
export function unitOf(ask: string, units: Units): string {
  if (['DEPTH', 'HEAD', 'MAXDEPTH', 'FULLDEPTH', 'LENGTH'].includes(ask)) return units.length;
  if (['INFLOW', 'FLOW', 'FULLFLOW'].includes(ask)) return units.flow;
  if (ask === 'VOLUME') return units.metric ? 'm³' : 'ft³';
  if (ask === 'VELOCITY') return `${units.length}/s`;
  if (ask === 'INTENSITY') return units.rate;
  if (ask.endsWith('-HR_DEPTH')) return units.depth;
  return ['TIME', 'TIMEOPEN', 'TIMECLOSED'].includes(ask) ? 'h' : '';
}
/** How an author may write the unit of a number behind it, in a model in metres and in one in feet. */
const WRITTEN: readonly (readonly [asks: RegExp, metric: RegExp, feet: RegExp])[] = [
  [/-HR_DEPTH$/, /^mm$/i, /^in(ch(es)?)?$/i], [/^INTENSITY$/, /^mm\/h(r|our)?$/i, /^in\/h(r|our)?$/i], [/DEPTH$|^HEAD$|^LENGTH$/, /^m(et(er|re)s?)?$/i, /^(ft|feet)$/i],
  [/^VELOCITY$/, /^m\/s$/i, /^(ft\/s|fps)$/i], [/^VOLUME$/, /^m3$/i, /^(ft3|cf)$/i],
];
const FLOWS: Partial<Record<string, RegExp>> = {
  CFS: /^(cfs|ft3\/s)$/i, GPM: /^(gpm|gal\/min)$/i, MGD: /^mgd$/i, CMS: /^(cms|m3\/s)$/i, LPS: /^l(ps|\/s)$/i, MLD: /^ml(d|\/d(ay)?)$/i,
};
/** Whether what stands behind a value changes nothing: its own unit, or behind a time of day AM before noon and PM after it. */
function isIdle(model: Model, ask: string, value: string, rest: string): boolean {
  const unit = rest.replace(/\.$/, '').replace(/\^3|³/, '3').replace(/sec$/i, 's');
  if (WANTS[ask] === 'a time') return /^h(rs?|ours?)?$/i.test(unit) || (ask === 'CLOCKTIME' && ((hoursRead(value) ?? 0) < 12 ? /^a\.? ?m$/i : /^p\.? ?m$/i).test(unit));
  if (ask.endsWith('FLOW')) return FLOWS[flowUnits(model)]?.test(unit) === true;
  return WRITTEN.find(([asks]) => asks.test(ask))?.[isMetric(model) ? 1 : 2].test(unit) === true;
}
/** Words without the note at their end that # and // begin in other programs. */
const unnoted = (text: string): string => text.replace(/(?:^|\s)(?:#|\/\/).*$/s, '').trimEnd();
/** What to say of the words at the end of a line, which SWMM passes over. What begins with a sign was to be reckoned with. */
function leftOver(text: string, ends: string, reckons = ' A line that begins with EXPRESSION reckons with named values.'): string | null {
  const rest = unnoted(text);
  return rest === '' ? null : `SWMM leaves out “${short(rest)}”: ${ends}.${/^[-+*/^]/.test(rest) ? reckons : ''}`;
}
/** The same behind the value of a condition. One word there is meant as a part of it: 30 min are thirty hours to SWMM, and 20 mm are twenty metres. */
function behindValue(model: Model, ask: string, value: string, rest: string): string | null {
  if (rest === '' || isIdle(model, ask, value, rest)) return null;
  if (HALF.test(rest) || /^[^-+*/^\s]\S*$/.test(rest)) {
    const hours = WANTS[ask] === 'a time' ? hoursRead(value) : null;
    if (hours !== null) return cutTime(`${value} ${rest}`, hours, ask);
    const unit = unitOf(ask, unitsOf(model));
    if (numberOf(value) !== null) return `SWMM takes “${short(`${value} ${rest}`)}” for ${value}${unit && ` ${unit}`}: it leaves out what stands behind a number${unit && ', and reads that in the units of the model'}.`;
  }
  return leftOver(rest, 'a condition ends with its value');
}

/** What SWMM wants where it takes the hours of past rain for another attribute. */
const WANTS: Partial<Record<string, string>> = {
  STATUS: 'a status', TIMEOPEN: 'a time', TIMECLOSED: 'a time', TIME: 'a time', CLOCKTIME: 'a time', DATE: 'a date', DAYOFYEAR: 'a day of the year', DAY: 'a day of the week', MONTH: 'a month',
};
/**
 * The same beside what a condition looks at. SWMM keeps the hours of past rain where it keeps the place of an attribute in
 * its list, and mixes the two up when it reads the value: the rain of 8 hours wants a status, and that of 15 hours a time.
 */
function valueBeside(word: string, ask: string): Value {
  const hours = /^(\d+)-HR_DEPTH$/.exec(ask)?.[1];
  if (hours === undefined) return valueOf(word, ask);
  const taken = ATTRIBUTES[Number(hours)] ?? 'DEPTH';
  const wanted = WANTS[taken];
  const { problem, hazard } = valueOf(word, taken);
  if (wanted === undefined) return { problem, hazard };
  const says = `SWMM takes what stands beside the rain of ${hours} hours for ${wanted},`;
  const instead = 'Ask for the rain of 12 or 24 hours.';
  if (problem !== null) return { problem: `${says} and stops at “${word}”. ${instead}`, hazard: null };
  return { problem: null, hazard: hazard !== null || (wanted === 'a time' && hoursRead(word) !== 0) ? `${says} and does not compare the rain with “${word}”. ${instead}` : null };
}

/** Why SWMM has no rain of a gauge for a rule, where it has none. */
function noRain(model: Model, id: string): string | null {
  if (!usedGauges(model).has(key(id))) return `No subcatchment takes its rain from ${id}, and for a rule SWMM takes the rain of such a gauge for 0, all through the run.`;
  return rowsOf(model, 'SUBCATCHMENTS').length > 0 ? null
    : `The model has no subcatchment, and without one SWMM does not move the rain on for a rule: ${id} has the rain of the start of the run all through it, and 0 for the past hours.`;
}

const INCOMPLETE = 'The condition is not complete. It reads: what to look at, a comparison, and a value.';

/**
 * Reads what a condition looks at, from the word at `n`, or nothing where it cannot be read. `at` is the place of its last
 * word. A name that the model does not have is said, and the rest is read all the same. `isNamed` says whether it is what
 * a named value looks at.
 */
function readSide(model: Model, toks: readonly string[], n: number, said: Said, isNamed = false): { side: Side; at: number } | null {
  const subject = begins(toks[n], SUBJECTS);
  if (!subject) return stop(said, `SWMM does not know “${toks[n] ?? ''}” as a thing to look at. It takes ${list(SUBJECTS)}.`);
  const family = FAMILY[subject];
  let id = '';
  let kind: Kind | undefined;
  let at = n;
  if (family) {
    at += 1;
    const name = toks[at];
    if (name === undefined) return stop(said, INCOMPLETE);
    const found = find(model, family, name);
    id = found?.id ?? name;
    kind = found?.kind;
    said.names.push({ family, id, isThere: found !== null });
    if (!found) stop(said, `The model has no ${NAMED[family]} “${name}”.`);
    else if (family === 'gage') warn(said, noRain(model, id));
  }
  at += 1;
  const word = toks[at];
  if (word === undefined) return stop(said, INCOMPLETE);
  if (subject === 'GAGE') {
    if (key(word).startsWith('INTENSITY')) return { side: { subject, id, ask: 'INTENSITY' }, at };
    const hours = Number.parseInt(plainPart(word), 10);
    if (!(hours >= 1 && hours <= 48)) return stop(said, `A rain gauge has its INTENSITY and its depth over the past 1 to 48 hours, as in 6-HR_DEPTH. “${word}” is neither.`);
    // SWMM reads the number and nothing behind it.
    if (!/^\+?\d+[-_\s]?(h|$)/i.test(word)) warn(said, `SWMM takes “${word}” for the rain of the past ${hours === 1 ? 'hour' : `${hours} hours`}. It has the depth over whole hours, as in 6-HR_DEPTH.`);
    return { side: { subject, id, ask: `${hours}-HR_DEPTH` }, at };
  }
  const ask = begins(word, ATTRIBUTES);
  if (!ask || !ASKS[subject].includes(ask)) return stop(said, `${subject === 'SIMULATION' ? 'The run' : `${subject[0]}${subject.slice(1).toLowerCase()}`} has no ${key(bare(word)) || '“”'} to look at. It has ${list(ASKS[subject])}.`);
  if (kind !== undefined && !hasValue(kind, ask)) warn(said, `SWMM has no ${ask} for ${A[kind]}${isNamed ? '. A condition on the value never holds, and a formula takes it for −10,000,000,000.' : ', so a condition on it never holds.'}`);
  if (ask === 'TIME' && /DAY|CLOCK/i.test(word)) warn(said, `SWMM takes “${word}” for TIME, the hours since the start of the run. The time of day is CLOCKTIME.`);
  if (ask === 'DAY' && /MONTH|YEAR/i.test(word)) warn(said, `SWMM takes “${word}” for DAY, the day of the week. ${/YEAR/i.test(word) ? 'The day of the year is DAYOFYEAR.' : 'It has no day of the month.'}`);
  return { side: { subject, id, ask }, at };
}

/** A named value or a formula as the lines below its own know it. */
interface Known {
  readonly kind: 'named value' | 'formula';
  readonly name: string;
  /** What SWMM looks for at the beginning of a word: it keeps 32 letters of a name. */
  readonly start: string;
  /** What it looks at, which says how a value beside it is read. Nothing where its own line is wrong. */
  readonly ask: string | null;
}
/** The first one whose name a word begins with. SWMM asks for no more than that. */
function knownAs(known: readonly Known[], word: string): Known | undefined {
  const own = key(word);
  return known.find(({ start }) => start !== '' && own.startsWith(start));
}
/** What to say where that is another name than the word. */
function takenFor(word: string, { kind, name }: Known): string | null {
  if (key(bare(word)) === key(bare(name))) return null;
  return `SWMM takes “${word}” for the ${kind} ${name}${key(word).startsWith(key(name)) ? `, because the word begins with that name. Give ${name} another name.` : ': it keeps 32 letters of a name, and the two are alike up to there. Give one of them a name that differs sooner.'}`;
}

/** What to say of a word that would be the name of a value, but for a blank that nobody sees at an end of that name in its own line. */
function almostKnown(known: readonly Known[], word: string): string | null {
  const own = known.find(({ name }) => name !== bare(name) && key(bare(name)) === key(bare(word)));
  return own ? `In the line of the ${own.kind} ${bare(own.name)}, the blank ${/^\s/.test(own.name) ? 'before' : 'behind'} the name is one that does not break, as web pages have them, and SWMM takes it for a letter. Type it again there.` : null;
}

const NEXT = (word: string): string => `“${word}” begins another clause, and a clause has a line of its own.`;

function readCondition(model: Model, toks: readonly string[], values: readonly Known[], formulas: readonly Known[]): Said & { condition: Condition | null } {
  const said = nothing();
  const done = (condition: Condition | null): Said & { condition: Condition | null } => ({ ...said, condition });
  const [, first] = toks;
  if (first === undefined || toks.length < 4) {
    stop(said, INCOMPLETE);
    return done(null);
  }
  let n = 1;
  let left: Side | null = null;
  // SWMM looks among the formulas, then among the named values, and only then for a thing of the model.
  const known = knownAs(formulas, first) ?? knownAs(values, first);
  const taken = known ? takenFor(first, known) : null;
  if (!known) {
    // PUMP is the kind of link to SWMM, whatever a value is called, and the name of one only right before a comparison.
    const almost = begins(first, SUBJECTS) && !RELATIONS.includes(toks[2] as Relation) ? null : almostKnown([...formulas, ...values], first);
    if (almost !== null) stop(said, almost);
    const read = readSide(model, toks, 1, said);
    if (!read) return done(null);
    ({ side: left, at: n } = read);
  }
  const ask = known ? known.ask : (left as Side).ask;
  warn(said, taken);
  const [relation, value] = [toks[n + 1], toks[n + 2]];
  if (relation === undefined || value === undefined) {
    stop(said, INCOMPLETE);
    return done(null);
  }
  const isRelation = RELATIONS.includes(relation as Relation);
  const condition = left && isRelation ? { left, relation: relation as Relation, right: toks.slice(n + 2).map(quoted).join(' ') } : null;
  if (!isRelation) {
    // A name that hides a thing to look at, as N does NODE, is why SWMM looks for the comparison in the wrong place.
    stop(said, (begins(first, SUBJECTS) ? taken : null) ?? `“${relation}” is not a comparison. SWMM takes ${list(RELATIONS)}.`);
    return done(condition);
  }
  let end = n + 3;
  /** What SWMM reads the value beside, where it is one, and the words behind it. */
  let beside: string | null = null;
  let [own, behind] = [value, ''];
  const other = knownAs(values, value);
  if (other) warn(said, takenFor(value, other));
  else if (begins(value, SUBJECTS)) {
    const read = readSide(model, toks, n + 2, said);
    if (!read) return done(condition);
    end = read.at + 1;
  } else if (ask !== null) {
    beside = ask;
    const { problem, hazard } = valueBeside(value, ask);
    if (problem !== null) {
      // The name is to blame only where the value would be right beside what was meant.
      const meant = [...formulas, ...values].find(({ name }) => key(name) === key(first))?.ask ?? ask;
      stop(said, almostKnown(values, value) ?? (begins(first, SUBJECTS) ? null : valueBeside(value, meant).problem) ?? taken ?? problem);
    }
    // A number ends at a blank that does not break as at any other. A time does not, and is another one because of it.
    [own, behind] = parted(value);
    warn(said, WANTS[ask] === 'a time' ? hazard : valueBeside(own, ask).hazard);
  }
  const rest = unnoted([behind, ...toks.slice(end)].join(' ').trim());
  if (begins(toks[end], KEYWORDS)) stop(said, NEXT(toks[end] as string));
  else warn(said, beside === null ? leftOver(rest, 'a condition ends with its value') : behindValue(model, beside, own, rest));
  return done(condition);
}

const ACTION = 'The action is not complete. It reads: the kind of link, its name, STATUS or SETTING, an equals sign, and the value.';

/** What SWMM makes of a setting: a number, a curve, a time series or the three numbers of a PID controller. */
function settingOf(model: Model, subject: Acted, value: readonly string[]): Value & { isShared?: boolean } {
  const [first, ...rest] = value as [string, ...string[]];
  const stops = (problem: string): Value => ({ problem, hazard: null });
  const type = begins(first, ['CURVE', 'TIMESERIES', 'PID']);
  if (type === 'CURVE') {
    if (rest[0] === undefined) return stops('CURVE is followed by the name of a curve.');
    return linesOf(model, 'CURVES', rest[0]).length > 0 ? FINE : stops(`The model has no curve “${rest[0]}”.`);
  }
  if (type === 'TIMESERIES') {
    if (rest[0] === undefined) return stops('TIMESERIES is followed by the name of a time series.');
    if (seriesNamed(model, rest[0]) === undefined) return stops(`The model has no time series “${rest[0]}”.`);
    // SWMM stops at a series that is the rain of a gauge in use and something else as well.
    const gauge = rowsOf(model, 'RAINGAGES').find((row) => key(row[4] ?? '') === 'TIMESERIES' && key(row[5] ?? '') === key(rest[0] as string) && usedGauges(model).has(key(row[0] as string)));
    return gauge ? { ...stops(`${rest[0]} is the rain of ${gauge[0] as string}, and SWMM does not let a rule use the series of a rain gauge.`), isShared: true } : FINE;
  }
  if (type === 'PID') {
    if (rest.length < 3 || rest.slice(0, 3).some((word) => numberRead(word) === null)) return stops('PID is followed by three numbers: the gain, the integral time and the derivative time, both in minutes.');
    return { problem: null, hazard: rest.slice(0, 3).map(otherNumber).find((says) => says !== null) ?? null };
  }
  const number = numberRead(first);
  if (number === null) return stops(`“${first}” is not a setting: a number, CURVE and a name, TIMESERIES and a name, or PID and three numbers.`);
  return subject !== 'PUMP' && (number < 0 || number > 1) ? stops(`The setting of ${A[KIND[subject]]} goes from 0, shut, to 1, fully open. “${first}” is outside that.`) : { problem: null, hazard: otherNumber(first) };
}

/** `isLater` says whether the file has a link only further down than the rules. */
function readAction(model: Model, toks: readonly string[], isLater: (link: string) => boolean): Said & Pick<Clause, 'action' | 'isShared'> {
  const said = nothing();
  const done = (action: Action | null, isShared = false): Said & Pick<Clause, 'action' | 'isShared'> => ({ ...said, action, isShared });
  if (toks.length < 6) {
    stop(said, ACTION);
    return done(null);
  }
  const subject = begins(toks[1], SUBJECTS);
  if (!subject || !(ACTED as readonly string[]).includes(subject)) {
    stop(said, `An action is taken on a CONDUIT, a PUMP, an ORIFICE, a WEIR or an OUTLET, and “${toks[1] as string}” is none of them.`);
    return done(null);
  }
  const acted = subject as Acted;
  const found = find(model, 'link', toks[2] as string);
  const id = found?.id ?? toks[2] as string;
  said.names.push({ family: 'link', id, isThere: found !== null });
  if (!found) stop(said, `The model has no link “${id}”.`);
  else if (found.kind !== KIND[acted]) {
    stop(said, `${id} is ${A[found.kind]}, not ${A[KIND[acted]]}.`);
    return done(null);
  }
  const what = begins(toks[3], ATTRIBUTES);
  const value = toks.slice(5);
  let isShared = false;
  if (acted === 'CONDUIT') {
    if (what !== 'STATUS') stop(said, 'A conduit can only be opened and closed: STATUS = OPEN or CLOSED.');
    else if (!begins(value[0], ['CLOSED', 'OPEN'])) stop(said, `A conduit is OPEN or CLOSED, not “${value[0] as string}”.`);
  } else if (acted === 'PUMP' && what === 'STATUS') {
    if (!begins(value[0], ['OFF', 'ON'])) stop(said, `A pump is ON or OFF, not “${value[0] as string}”.`);
  } else if (what === 'SETTING') {
    const setting = settingOf(model, acted, value);
    isShared = said.problem === null && setting.isShared === true;
    if (setting.problem !== null) stop(said, setting.problem);
    warn(said, setting.hazard);
  } else stop(said, acted === 'PUMP' ? 'A pump takes STATUS = ON or OFF, or a SETTING.' : `${A[KIND[acted]][0]?.toUpperCase()}${A[KIND[acted]].slice(1)} takes a SETTING, from 0, shut, to 1, fully open.`);
  const end = begins(value[0], ['CURVE', 'TIMESERIES']) ? 7 : begins(value[0], ['PID']) ? 9 : 6;
  if (begins(toks[end], KEYWORDS)) stop(said, NEXT(toks[end] as string));
  else {
    const behind = said.hazard === null ? parted(toks[end - 1] ?? '')[1] : '';
    warn(said, leftOver([behind, ...toks.slice(end)].join(' ').trim(), 'an action ends with its value', ' SWMM does not reckon there.'));
  }
  if (isLater(id)) stop(said, `The rules stand above ${id} in the file, and there SWMM does not know yet that it is ${A[KIND[acted]]}. The next change to the rules puts them below it.`);
  return done(what === 'STATUS' || what === 'SETTING' ? { subject: acted, id, what, value: value.map(quoted).join(' ') } : null, isShared);
}

/** Reads the line of a named value: what it looks at, for the conditions beside it, or nothing where it is wrong. */
function readVariable(model: Model, toks: readonly string[]): Said & { ask: string | null } {
  const said = nothing();
  const [, name, sign] = toks;
  let read: ReturnType<typeof readSide> = null;
  if (name === undefined || sign === undefined || toks.length < 5 || (toks.length < 6 && !begins(toks[3], ['SIMULATION']))) stop(said, 'A named value reads: VARIABLE, its name, an equals sign, and what it looks at.');
  else if ((ATTRIBUTES as readonly string[]).includes(key(name))) stop(said, `${name} is a word of SWMM's own, and cannot be the name of a value.`);
  else if (!sign.startsWith('=')) stop(said, `An equals sign goes after the name, not “${sign}”.`);
  else read = readSide(model, toks, 3, said, true);
  if (read) warn(said, leftOver(toks.slice(read.at + 1).join(' '), 'a named value is one thing to look at'));
  return { ...said, ask: read?.side.ask ?? null };
}

/** Reads the line of a formula of named values. It can have those that stand above it. */
function readExpression(toks: readonly string[], values: readonly Known[]): Said {
  const said = nothing();
  if (toks.length < 4) {
    stop(said, 'A formula reads: EXPRESSION, its name, an equals sign, and the formula.');
    return said;
  }
  const text = toks.slice(3, MOST_WORDS).join(' ').trimEnd();
  let taken: string | null = null;
  const { stops, rest, isInside } = readFormula(text, (word) => {
    const known = knownAs(values, word);
    if (known) taken ??= takenFor(word, known);
    return known !== undefined;
  });
  const [unknown] = /^(?:[\p{L}_][\p{L}\p{M}\w]*|.)/su.exec(rest) ?? [];
  const wrong = misnamed(text, values) ?? (unknown === undefined ? null : almostKnown(values, unknown));
  // A note behind # is one in other programs, and nothing is lost with it.
  const isNote = !isInside && /^#/.test(rest) && /\s$/.test(text.slice(0, text.length - rest.length));
  if (stops) stop(said, wrong ?? (unknown === undefined ? whyNoFormula(text) : whyUnknown(unknown)));
  else if (bare(toks[2] as string) !== '=') warn(said, `SWMM passes over “${toks[2] as string}”: the formula begins two words after its name. Put an equals sign there, with a blank on both sides.`);
  else if (wrong !== null) warn(said, wrong);
  else if (unknown !== undefined && !isNote) {
    warn(said, /\s/.test(unknown) ? oddBlanks(text, true) : isInside ? `SWMM does not know “${unknown}” in the formula. It takes it for the end of the brackets, and can leave out what stands behind them.`
      : `SWMM reads the formula only up to “${unknown}”, which it does not know, and leaves out the rest.`);
  } else if (toks.length > MOST_WORDS) warn(said, `SWMM reads ${MOST_WORDS} words of a line and leaves out the rest of the formula. Without the blanks between its parts it is one word.`);
  else warn(said, taken);
  return said;
}
/** What to say of a formula with a named value by a name that SWMM reads there only in part: Level-2 is Level less 2 to it. */
function misnamed(text: string, values: readonly Known[]): string | null {
  const own = values.find(({ name }) => !/^(?:[a-z_]\w*)?$/i.test(bare(name)) && new RegExp(`(?:^|[^\\p{L}\\p{M}\\w])${escaped(name)}(?![\\p{L}\\p{M}\\w.])`, 'iu').test(text));
  return own ? `In a formula SWMM knows a value only by a name of the letters A to Z, digits and _ that begins with no digit. Give ${own.name} another name.` : null;
}
/** Why SWMM stops at a formula of which it knows every sign and word. */
const whyNoFormula = (text: string): string => (/\) *-\d/.test(text) ? 'SWMM takes a minus right before a number for its sign, and then has two numbers with nothing between them. Put a blank after the minus that follows the bracket.'
  : 'SWMM cannot read the formula. Look at its brackets, and at the signs between its parts.');
/** Why it stops at one with a sign or a word that it does not know. */
const whyUnknown = (unknown: string): string => (/[\p{L}_]/u.test(unknown) ? `“${unknown}” is no function of SWMM, and no named value that stands above the formula.`
  : `SWMM does not know “${unknown}” in a formula. Between numbers, named values and functions it takes brackets and + - * / ^.`);

/** The first word of a line, without the next one where a blank that does not break makes one of the two. */
const firstOf = (head: string): string => /^\S+(?=[^\S \t\r\n]+\S)/.exec(head)?.[0] ?? head;
/** A text without the blanks at its ends that SWMM takes for blanks. */
const trimmed = (text: string): string => text.replace(/^[ \t]+|[ \t]+$/g, '');
const outOfPlace = (keyword: Keyword): string => `${keyword} is out of place: a rule goes RULE, IF, THEN, and then ELSE and PRIORITY if it has them.`;

function read(doc: Doc): Rules {
  const model = modelOf(doc);
  const values: Known[] = [];
  const formulas: Known[] = [];
  /** The last section of the file that has a pump or a gate, by its name. */
  let homes: ReadonlyMap<string, number> | null = null;
  const isBelow = (id: string, part: number): boolean => {
    homes ??= new Map(doc.parts.flatMap(({ name, lines }, i) => (GATES.some((kind) => HOME[KIND[kind]] === name) ? lines.flatMap((line) => words(line).slice(0, 1).map((own) => [key(own), i] as const)) : [])));
    return (homes.get(key(id)) ?? -1) > part;
  };
  const rules: Rule[] = [];
  const named: Named[] = [];
  const stray: Rules['stray'] = [];
  const names = new Set<string>();
  let rule: Rule | null = null;
  let state: Keyword | null = null;
  placesOf(doc).forEach((place, at) => {
    const line = lineAt(doc, place);
    const bytes = longLine(line);
    if (bytes !== null) stray.push({ at, text: short(line.trim()), problem: `It has ${bytes.toLocaleString('en-CA')} characters, as SWMM counts them. SWMM takes ${MOST_BYTES.toLocaleString('en-CA')} of a line, and the rest for a line of its own. Make it shorter, or break its note into two lines.` });
    const toks = wholeWords(line);
    if (toks.length === 0) return;
    const head = toks[0] as string;
    const text = trimmed(trimmed(line.split(';', 1)[0] as string).slice(firstOf(head).length));
    const kind = begins(head, ['VARIABLE', 'EXPRESSION']);
    if (kind) {
      const name = toks[1] ?? '';
      const { ask, ...said } = asSeen(line, (own) => (kind === 'VARIABLE' ? readVariable(model, own) : { ...readExpression(own, values), ask: 'NUMBER' }));
      const own: Known = { kind: kind === 'VARIABLE' ? 'named value' : 'formula', name, start: key(name).slice(0, 32), ask };
      if (names.has(`${kind} ${key(name)}`)) warn(said, `Another ${own.kind} is called ${name} already, and SWMM looks no further than the first.`);
      names.add(`${kind} ${key(name)}`);
      (kind === 'VARIABLE' ? values : formulas).push(own);
      named.push({ at, kind, name, text, ...said });
      return;
    }
    const keyword = begins(head, KEYWORDS);
    if (!keyword) {
      const isEmpty = plainBlanks(line.split(';', 1)[0] as string).trim() === '';
      const problem = !isEmpty ? asSeen(line, ([word]) => ({ problem: word === undefined || begins(word, KEYWORDS) || begins(word, ['VARIABLE', 'EXPRESSION']) ? null : clean(`SWMM does not know “${word}” at the start of a line of a rule. A line begins with ${list(KEYWORDS)}.`) })).problem
        : noteOf(line) === '' ? 'The line looks empty, and has a blank that does not break, as web pages have them. SWMM takes it for a word. Take the line out.'
          : 'The blank before the note is one that does not break, as web pages have them, and SWMM takes it for a word. Take it out.';
      stray.push({ at, text: line.trim(), problem: problem ?? '' });
      return;
    }
    if (keyword === 'RULE') {
      const name = toks[1] ?? '';
      const { problem } = asSeen(line, ([, own = '', ...others]) => {
        const says = [
          ...(own === '' ? ['The rule has no name.'] : names.has(`RULE ${key(own)}`) ? [`Another rule is called ${own} already.`] : []),
          ...(others.length > 0 ? [`The name of a rule is one word, and “${[own, ...others].join(' ')}” is ${others.length + 1}.`] : []),
        ];
        return { problem: says.length > 0 ? clean(says.join(' ')) : null };
      });
      rule = { name, at, end: at, clauses: [], priority: '', priorityAt: null, problems: problem === null ? [] : [problem], hazard: null, idle: null };
      names.add(`RULE ${key(name)}`);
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
      const { problem, hazard } = asSeen(line, ([, number, ...more]) => ({
        problem: !ok ? outOfPlace(keyword) : number === undefined || numberRead(number) === null ? clean(`The priority “${number ?? ''}” is not a number.`) : more.length > 0 ? 'A priority is one number.' : null,
        hazard: number === undefined ? null : otherNumber(number),
      }));
      if (problem === null) rule.hazard = hazard;
      else rule.problems.push(problem);
      state = 'PRIORITY';
      return;
    }
    // A clause is a condition while the rule is at its IF, and an action after THEN and ELSE.
    const ordered = keyword === 'IF' ? state === 'RULE' : keyword === 'THEN' ? state === 'IF' : keyword === 'ELSE' ? state === 'THEN' : keyword === 'OR' ? state === 'IF' : state === 'IF' || state === 'THEN' || state === 'ELSE';
    const part: Clause['part'] = keyword === 'IF' || keyword === 'OR' ? 'if' : keyword === 'THEN' ? 'then' : keyword === 'ELSE' ? 'else' : state === 'THEN' ? 'then' : state === 'ELSE' ? 'else' : 'if';
    if (ordered && keyword !== 'AND' && keyword !== 'OR') state = keyword;
    const said = part === 'if' ? { ...asSeen(line, (own) => readCondition(model, own, values, formulas)), action: null, isShared: false }
      : { ...asSeen(line, (own) => readAction(model, own, (link) => isBelow(link, place.part))), condition: null };
    if (!ordered) Object.assign(said, { problem: outOfPlace(keyword), isShared: false });
    rule.clauses.push({ at, part, join: keyword === 'AND' && part === 'if' ? 'AND' : keyword === 'OR' ? 'OR' : null, text, ...said });
  });
  for (const one of rules) {
    if (!one.clauses.some((clause) => clause.part === 'if')) one.idle = 'The rule has no condition yet: a line that begins with IF.';
    else if (!one.clauses.some((clause) => clause.part === 'then')) one.idle = 'The rule does nothing yet: it has no line that begins with THEN.';
  }
  const lines: readonly Said[] = [...named, ...rules.flatMap((one) => one.clauses)];
  return {
    rules, named, stray,
    problems: stray.length + lines.filter((one) => one.problem !== null).length + rules.reduce((sum, one) => sum + one.problems.length, 0),
    hazards: lines.filter((one) => one.problem === null && one.hazard !== null).length + rules.filter((one) => one.hazard !== null).length,
  };
}

const reads = new WeakMap<Doc, Rules>();
/** The rules of a model, with what SWMM would stop at. */
export function rulesOf(doc: Doc): Rules {
  let found = reads.get(doc);
  if (!found) reads.set(doc, found = read(doc));
  return found;
}

/** The parts of the model that the rules and their named values name. */
export const mentionsIn = (doc: Doc): readonly Mention[] => {
  const { rules, named } = rulesOf(doc);
  return [...named, ...rules.flatMap((rule) => rule.clauses)].flatMap(({ names }) => names);
};
/** Whether a rule, or a named value that a rule can look at, names a part of the model. */
export const isNamedIn = (doc: Doc, family: Family, id: string): boolean => mentionsIn(doc).some((one) => one.family === family && key(one.id) === key(id));
/** What the rules still name that was in one model and is not in the next, and the rules and named values that do. SWMM stops at each. */
export function stillNamed(before: Doc, after: Doc): { parts: string[]; rules: string[]; values: string[] } {
  const model = modelOf(before);
  const parts = new Map<string, string>();
  const isGone = ({ family, id, isThere }: Mention): boolean => {
    const was = isThere ? null : find(model, family, id);
    if (was) parts.set(`${family} ${key(id)}`, was.id);
    return was !== null;
  };
  const { rules, named } = rulesOf(after);
  // Every name is looked at, and not only the first that is gone, so that all of the parts are there to say.
  const hasGone = (names: readonly Mention[]): boolean => names.filter(isGone).length > 0;
  const values = named.filter(({ names }) => hasGone(names)).map(({ name }) => name);
  const acting = rules.filter(({ clauses }) => hasGone(clauses.flatMap(({ names }) => names))).map(({ name }) => name);
  return { parts: [...parts.values()], rules: acting, values };
}

// ---------------------------------------------------------------- what a clause can say in this model

export const conditionText = ({ left, relation, right }: Condition): string => `${left.subject}${left.subject === 'SIMULATION' ? '' : ` ${quoted(left.id)}`} ${left.ask} ${relation} ${right}`;
export const actionText = ({ subject, id, what, value }: Action): string => `${subject} ${quoted(id)} ${what} = ${value}`;

const FIRST: Record<Subject, readonly Kind[]> = {
  GAGE: ['gage'], NODE: ['storage', 'junction', 'divider', 'outfall'], LINK: ['conduit', 'pump', 'orifice', 'weir', 'outlet'], CONDUIT: ['conduit'], PUMP: ['pump'], ORIFICE: ['orifice'],
  WEIR: ['weir'], OUTLET: ['outlet'], SIMULATION: [],
};
/** The names that a kind of thing can have in this model, the likeliest first: a rule on a node is mostly about a pond, and one on the rain about a gauge in use. */
export function namesFor(model: Model, subject: Subject): string[] {
  const names = FIRST[subject].flatMap((kind) => rowsOf(model, HOME[kind]).flatMap(([name]) => (name === undefined ? [] : [name])));
  // SWMM has rain for a rule only at a gauge that something takes its rain from.
  return subject === 'GAGE' ? names.toSorted((a, b) => Number(usedGauges(model).has(key(b))) - Number(usedGauges(model).has(key(a)))) : names;
}

/** What there is to ask of a thing by this name. A name that the model does not have leaves all that its kind can have. */
export const asksOf = (model: Model, subject: Subject, id: string): readonly string[] => ASKS[subject].filter((ask) => hasValue(find(model, FAMILY[subject] ?? 'node', id)?.kind, ask));

/** The kinds of thing that a condition can look at in this model, and that an action can be taken on. A rain gauge is one only where SWMM has rain for a rule. */
export function subjectsOf(model: Model): { conditions: Subject[]; actions: Acted[] } {
  const has = (subject: Subject): boolean => subject === 'SIMULATION' || namesFor(model, subject).some((id) => subject !== 'GAGE' || noRain(model, id) === null);
  return { conditions: (['NODE', 'LINK', 'PUMP', 'ORIFICE', 'WEIR', 'OUTLET', 'GAGE', 'SIMULATION'] as const).filter(has), actions: (['PUMP', 'ORIFICE', 'WEIR', 'OUTLET', 'CONDUIT'] as const).filter(has) };
}

const startOf = (model: Model): string => rowsOf(model, 'OPTIONS').findLast(([option]) => key(option ?? '') === 'START_DATE')?.[1] ?? '1/1/2004';
/** A value that an attribute can be compared with, to start from. */
const valueFor = (model: Model, { subject, ask }: Side): string => (ask === 'STATUS' ? (subject === 'PUMP' ? 'ON' : 'OPEN') : ask === 'CLOCKTIME' ? '12:00' : ask === 'DATE' ? startOf(model) : ask === 'DAY' || ask === 'MONTH' || ask === 'DAYOFYEAR' ? '1' : '0');

/**
 * A condition that SWMM takes, as near as can be to the one that is wanted: a name of the kind of thing it looks at,
 * something that this kind has, and a value that can be compared with it. So a change to one of its fields never leaves
 * a clause that stops the run, or one that SWMM takes for something else. `values` are the named values that it can be
 * compared with. `had` is what the page says of the clause already: 500 mm of water that SWMM takes for 500 m stay as they
 * are, and so does the remark.
 */
export function fitCondition(model: Model, wanted: Condition, values: readonly string[] = [], had: readonly string[] = []): Condition {
  const { subject } = wanted.left;
  const family = FAMILY[subject];
  const isFine = (hazard: string | null): boolean => hazard === null || had.includes(clean(hazard));
  const own = family === null ? null : find(model, family, wanted.left.id);
  // A gauge can have the name of the node that the condition was about, and no rain.
  const id = family === null ? '' : own && (family !== 'gage' || isFine(noRain(model, own.id))) ? own.id : namesFor(model, subject)[0] ?? wanted.left.id;
  const asks = asksOf(model, subject, id);
  const ask = asks.includes(wanted.left.ask) || (subject === 'GAGE' && /^([1-9]|[1-3]\d|4[0-8])-HR_DEPTH$/.test(wanted.left.ask)) ? wanted.left.ask : asks[0] as string;
  const left = { subject, id, ask };
  const fitting = (right: string): Condition => ({ left, relation: wanted.relation, right });
  const [first = '', ...more] = words(plainBlanks(wanted.right));
  if (values.some((name) => key(name) === key(first))) return fitting(wanted.right);
  if (more.length > 0 && begins(first, SUBJECTS)) {
    const said = nothing();
    readSide(model, [first, ...more], 0, said);
    return fitting(said.problem === null && isFine(said.hazard) ? wanted.right : valueFor(model, left));
  }
  const behind = more.join(' ');
  const rest = unnoted(behind);
  const note = behind.slice(rest.length).trim();
  const noted = (value: string): Condition => fitting(note === '' ? value : `${value} ${note}`);
  const hours = WANTS[ask] === 'a time' ? hoursRead(first) : null;
  const meant = hours === null ? null : timeOfDay(`${first}${rest && ` ${rest}`}`, hours);
  if (meant !== null) return noted(momentOf(meant, false));
  const { problem, hazard } = valueBeside(first, ask);
  if (first === '' || problem !== null || !isFine(hazard)) return fitting(valueFor(model, left));
  // A unit goes where it is not the one of what is asked now: 0.5 m of water in a pond is a setting of 0.5.
  return isFine(behindValue(model, ask, first, rest)) ? fitting(wanted.right) : noted(first);
}

/** The same for an action: a link of the kind it names, and a value that this kind takes. */
export function fitAction(model: Model, wanted: Action): Action {
  const { subject } = wanted;
  const found = find(model, 'link', wanted.id);
  const id = found?.kind === KIND[subject] ? found.id : namesFor(model, subject)[0] ?? wanted.id;
  const what = subject === 'CONDUIT' ? 'STATUS' : subject === 'PUMP' ? wanted.what : 'SETTING';
  const value = words(wanted.value);
  const fits = value.length > 0 && (what === 'STATUS' ? begins(value[0], subject === 'PUMP' ? ['OFF', 'ON'] : ['CLOSED', 'OPEN']) !== null : settingOf(model, subject, value).problem === null);
  return { subject, id, what, value: fits ? wanted.value : what === 'STATUS' ? (subject === 'PUMP' ? 'ON' : 'OPEN') : '1' };
}

// ---------------------------------------------------------------- changing

/** A rule by its name, or by its place among the rules, which tells two of one name apart. */
function ruleOf(doc: Doc, which: string | number): Rule | undefined {
  const { rules } = rulesOf(doc);
  return typeof which === 'number' ? rules[which] : rules.find((rule) => key(rule.name) === key(which));
}
const KEY: Record<Clause['part'], string> = { if: 'IF', then: 'THEN', else: 'ELSE' };
/** The keyword of a line as its author wrote it: IF, If or if. */
const keywordAt = (doc: Doc, at: number): string => firstOf(words(ruleLines(doc)[at] ?? '')[0] ?? '');
/** A keyword in the letters that the rule already uses. */
const cased = (keyword: string, like: string): string => (like !== '' && like === like.toLowerCase() ? keyword.toLowerCase() : keyword);

const clausesOf = (doc: Doc): Clause[] => rulesOf(doc).rules.flatMap((rule) => rule.clauses);
/** The clause of a line of the rules. */
export const clauseAt = (doc: Doc, at: number): Clause | undefined => clausesOf(doc).find((one) => one.at === at);
/** All that SWMM takes for something else in a clause: what the page says first, and what it says once that is put right. */
export const hazardsOf = (clause: Clause | undefined): string[] => (clause?.hazard ? [clause.hazard, ...clause.also] : []);
/**
 * The file with its rules where SWMM can read them, and the line that a clause has there: a section that moves gets an
 * empty line at its end where it had none, and the lines of the next one move down.
 */
function settledAt(doc: Doc, at: number): { next: Doc; to: number } {
  const next = settled(doc);
  return { next, to: next === doc ? at : clausesOf(next)[clausesOf(doc).findIndex((one) => one.at === at)]?.at ?? -1 };
}
/** The named values that a line of the rules can look at: those that stand above it. */
export const valuesAbove = (doc: Doc, at: number): string[] => rulesOf(doc).named.filter((one) => one.kind === 'VARIABLE' && one.at < at).map(({ name }) => name);

/** Other words for a clause. What SWMM would stop at goes nowhere, and is said, and so is what it would take for something else, unless the clause had that before. */
export function setClause(doc: Doc, at: number, text: string): Outcome {
  const line = ruleLines(doc)[at];
  if (line === undefined || text.trim() === '') return { problem: 'A clause cannot be empty. Take it out with its button.' };
  if (/[;\r\n[\]]/.test(text)) return { problem: 'A clause is one line, without a semicolon or a square bracket.' };
  const plain = plainBlanks(text).trim();
  // The same words again leave the file as it was written.
  if (plain.split(/\s+/).join(' ') === clauseAt(doc, at)?.text.split(/[ \t]+/).join(' ')) return doc;
  const { next, to } = settledAt(doc, at);
  const changed = splice(next, to, 1, lineWith(line, keywordAt(doc, at), plain));
  const clause = clauseAt(changed, to);
  if (clause?.problem) return { problem: clause.problem };
  const had = hazardsOf(clauseAt(doc, at));
  const fresh = hazardsOf(clause).find((says) => !had.includes(says));
  return fresh === undefined ? changed : { problem: fresh };
}

/** AND or OR before a condition that is not the first of its rule. */
export function setJoin(doc: Doc, at: number, join: 'AND' | 'OR'): Doc {
  const line = ruleLines(doc)[at] as string;
  const clause = clauseAt(doc, at);
  if (!clause || clause.join === null || clause.join === join) return doc;
  const { next, to } = settledAt(doc, at);
  return splice(next, to, 1, lineWith(line, cased(join, keywordAt(doc, at)), clause.text));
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
export function addClause(before: Doc, which: string | number, part: Clause['part']): Outcome {
  const doc = settled(before);
  const rule = ruleOf(doc, which);
  if (!rule) return { problem: `The model has no rule ${which}.` };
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
export function removeClause(before: Doc, at: number): Outcome {
  const { next: doc, to } = settledAt(before, at);
  const rule = rulesOf(doc).rules.find((one) => one.clauses.some((clause) => clause.at === to));
  const clause = rule?.clauses.find((one) => one.at === to);
  if (!rule || !clause) return before;
  const own = rule.clauses.filter((one) => one.part === clause.part);
  if (own.length === 1 && clause.part !== 'else') return { problem: clause.part === 'if' ? 'A rule keeps one condition. Take the rule out to be rid of it.' : 'A rule keeps one action. Take the rule out to be rid of it.' };
  let next = doc;
  const follower = own[own.indexOf(clause) + 1];
  if (own[0] === clause && follower) next = splice(next, follower.at, 1, lineWith(ruleLines(next)[follower.at] as string, cased(KEY[clause.part], keywordAt(next, follower.at)), follower.text));
  return splice(next, to, 1);
}

/** The priority of a rule, which decides between two rules that want different things of one link. Nothing typed takes the line out. */
export function setPriority(before: Doc, which: string | number, typed: string): Outcome {
  const doc = settled(before);
  const rule = ruleOf(doc, which);
  if (!rule) return { problem: `The model has no rule ${which}.` };
  const value = typed.trim().replace(',', '.');
  if (value === '') return rule.priorityAt === null ? before : splice(doc, rule.priorityAt, 1);
  if (numberOf(value) === null) return { problem: `“${typed.trim()}” is not a number. A rule with a higher number wins.` };
  if (rule.priorityAt !== null) return rule.priority === value ? before : splice(doc, rule.priorityAt, 1, lineWith(ruleLines(doc)[rule.priorityAt] as string, keywordAt(doc, rule.priorityAt), value));
  const last = rule.clauses.at(-1)?.at ?? rule.at;
  return splice(doc, last + 1, 0, `${indentOf(ruleLines(doc)[last] ?? '')}${cased('PRIORITY', keywordAt(doc, last))} ${value}`);
}

const nameProblem = (doc: Doc, name: string, own: Rule): string | null => {
  if (name === '') return 'A rule needs a name.';
  if (/[\s;"[\]]/.test(name)) return 'A name is one word, without spaces, semicolons, quotes or square brackets.';
  return rulesOf(doc).rules.some((rule) => rule !== own && key(rule.name) === key(name)) ? `Another rule is called ${name} already.` : null;
};

export function renameRule(before: Doc, which: string | number, typed: string): Outcome {
  const doc = settled(before);
  const rule = ruleOf(doc, which);
  const next = typed.trim();
  if (!rule) return { problem: `The model has no rule ${which}.` };
  if (next === rule.name) return before;
  const problem = nameProblem(doc, next, rule);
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
export function addRule(before: Doc): { doc: Doc; name: string } | { problem: string } {
  const doc = settled(before);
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
  return { doc: settled(splice(doc, end, 0, ...added)), name };
}

/** Takes a rule out, with the note that stands right over it and the empty line that set it off. */
export function removeRule(before: Doc, which: string | number): Doc {
  const doc = settled(before);
  const rule = ruleOf(doc, which);
  if (!rule) return before;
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
  if (places.length === 0 && !doc.parts.some((part) => part.name === 'CONTROLS')) return typed.trim() === '' ? doc : settled(addLines(doc, 'CONTROLS', lines));
  // The text goes into the first section of rules, and a second one is emptied.
  let first = true;
  return settled({
    ...doc,
    parts: doc.parts.map((part) => {
      if (part.name !== 'CONTROLS') return part;
      const next = first ? [...lines, ''] : [];
      first = false;
      return { ...part, lines: next };
    }),
  });
}
