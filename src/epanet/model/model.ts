// Reads an EPANET input file (.inp) the way EPANET 2.2 does (src/input2.c and src/input3.c): sections by their whole
// name in any capitals, words split at blanks unless they start with a quote, comments after a semicolon, keywords by
// the start of a word, and names of nodes and links told apart by their capitals.
import { FLOW_UNITS, type FlowUnit, isMetricFlow, type PressureUnit } from '../results/units';

/** The keywords of SectTxt in EPANET 2.2, without the brackets and without END, which stops the reading. */
const SECTIONS = [
  'TITLE', 'JUNCTIONS', 'RESERVOIRS', 'TANKS', 'PIPES', 'PUMPS', 'VALVES', 'CONTROLS', 'RULES', 'DEMANDS', 'SOURCES', 'EMITTERS',
  'PATTERNS', 'CURVES', 'QUALITY', 'STATUS', 'ROUGHNESS', 'ENERGY', 'REACTIONS', 'MIXING', 'REPORT', 'TIMES', 'OPTIONS',
  'COORDINATES', 'VERTICES', 'LABELS', 'BACKDROP', 'TAGS',
] as const;
export type Section = (typeof SECTIONS)[number];

export type Row = readonly string[];

export interface Model {
  /** The rows of [TITLE] are split into words like any other; title has its lines as they were written. */
  sections: ReadonlyMap<Section, readonly Row[]>;
  title: readonly string[];
  /** Section headings that EPANET does not know. It refuses such a file; their rows are left out here. */
  unknown: readonly string[];
}

/** What EPANET compares names of nodes, links, patterns and curves by: the name itself, capitals and all. */
export const key = (name: string): string => name;

// Only the letters a to z, as EPANET's UCHAR.
const upper = (word: string): string => word.replace(/[a-z]+/g, (letters) => letters.toUpperCase());

/** EPANET's match(): a word stands for a keyword when it starts with all of it, in any capitals. */
export const matches = (word: string | undefined, keyword: string): boolean => word !== undefined && upper(word).startsWith(upper(keyword));

export function words(line: string): string[] {
  // A semicolon starts a comment even between quotes.
  const text = line.split(';', 1)[0] as string;
  return [...text.matchAll(/"([^"]*)"?|[^ \t\r\n]+/g)].map(([word, quoted]) => quoted ?? word);
}

/** The section that a word such as "[PIPES]" opens, or null when EPANET would not know it. A shortened name is not one. */
export function sectionOf(first: string): Section | 'END' | null {
  return [...SECTIONS, 'END' as const].find((name) => matches(first, `[${name}]`)) ?? null;
}

export function parseModel(text: string): Model {
  const sections = new Map<Section, Row[]>();
  const title: string[] = [];
  const unknown: string[] = [];
  let section: Section | null = null;
  for (const line of text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/)) {
    const row = words(line);
    const [first] = row;
    if (first === undefined) continue;
    if (first.startsWith('[')) {
      const found = sectionOf(first);
      if (found === 'END') break;
      section = found;
      if (!found) unknown.push(first);
      else if (!sections.has(found)) sections.set(found, []);
    } else if (section) {
      sections.get(section)?.push(row);
      if (section === 'TITLE') title.push(line);
    }
  }
  return { sections, title, unknown };
}

/** A model is recognized by its parts, not by the name of its file. SWMM has none of these three. */
export const looksLikeModel = ({ sections }: Model): boolean => sections.has('PIPES') || sections.has('RESERVOIRS') || sections.has('TANKS');

export const rowsOf = (model: Model, section: Section): readonly Row[] => model.sections.get(section) ?? [];

/**
 * The word after an option's keywords, such as optionOf(model, 'DEMA', 'MULT'), or '' when the file does not set it.
 * A later line wins. EPANET's own keywords are short: "UNIT", "HEADL", "QUAL", "SPEC".
 */
export function optionOf(model: Model, ...keywords: string[]): string {
  const row = rowsOf(model, 'OPTIONS').findLast((words) => words.length > keywords.length && keywords.every((word, i) => matches(words[i], word)));
  return row?.[keywords.length] ?? '';
}

/** The last value of an option that EPANET takes; it stops at a value it does not know. */
function choiceOf<T>(model: Model, option: string, choices: readonly (readonly [string, T])[], otherwise: T): T {
  return rowsOf(model, 'OPTIONS').reduce((chosen, [name, value]) => {
    if (!matches(name, option)) return chosen;
    const found = choices.find(([word]) => matches(value, word));
    return found ? found[1] : chosen;
  }, otherwise);
}

/** GPM when the file does not say. "SI" means litres a second. */
export const flowUnits = (model: Model): FlowUnit =>
  choiceOf<FlowUnit>(model, 'UNIT', [...FLOW_UNITS.map((unit) => [unit, unit] as const), ['SI', 'LPS']], 'GPM');

export const isMetric = (model: Model): boolean => isMetricFlow(flowUnits(model));

export type HeadLossFormula = 'H-W' | 'D-W' | 'C-M';
export const headLossFormula = (model: Model): HeadLossFormula =>
  choiceOf<HeadLossFormula>(model, 'HEADL', [['H-W', 'H-W'], ['D-W', 'D-W'], ['C-M', 'C-M']], 'H-W');

/** US units always report psi; SI units report metres unless the file asks for kPa. */
export function pressureUnits(model: Model): PressureUnit {
  if (!isMetric(model)) return 'PSI';
  // "PRESSURE EXPONENT" is another option.
  const rows = rowsOf(model, 'OPTIONS').filter(([name, value]) => matches(name, 'PRESSURE') && !matches(value, 'EXP'));
  const set = rows.findLast(([, value]) => ['PSI', 'KPA', 'METERS'].some((word) => matches(value, word)));
  return matches(set?.[1], 'KPA') ? 'KPA' : 'METERS';
}

export interface QualityOption {
  type: 'none' | 'chemical' | 'age' | 'trace';
  /** The chemical's name, else ''. */
  name: string;
  /** Of a chemical, "mg/L" unless the file says other. */
  units: string;
  traceNode: string;
}

export function qualityOf(model: Model): QualityOption {
  const row = rowsOf(model, 'OPTIONS').findLast((words) => matches(words[0], 'QUAL') && words.length > 1);
  const [, first, second] = row ?? [];
  const none = { name: '', units: '', traceNode: '' };
  if (first === undefined || matches(first, 'NONE')) return { type: 'none', ...none };
  if (matches(first, 'AGE')) return { type: 'age', ...none, units: 'hrs' };
  if (matches(first, 'TRACE')) return { type: 'trace', ...none, units: '%', traceNode: second ?? '' };
  // Any other word is the name of a chemical, and so is "Chemical" itself.
  return { type: 'chemical', name: first, units: second ?? 'mg/L', traceNode: '' };
}

/** The number a word stands for, or null when it is not one. */
export function numberOf(word: string | undefined): number | null {
  if (word === undefined || !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(word)) return null;
  return Number(word);
}
