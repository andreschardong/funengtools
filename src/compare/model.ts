// Reads a SWMM input file (.inp) the way SWMM does: sections by the start of their name, words split at blanks unless
// they are in quotes, comments after a semicolon, and names in any mix of capitals.

/** The sections as SWMM looks for them. A longer word may follow: "[JUNC" also reads [JUNCTIONS]. */
const SECTIONS = {
  TITLE: 'TITLE', OPTION: 'OPTIONS', FILE: 'FILES', RAINGAGE: 'RAINGAGES', TEMPERATURE: 'TEMPERATURE', EVAP: 'EVAPORATION',
  SUBCATCHMENT: 'SUBCATCHMENTS', SUBAREA: 'SUBAREAS', INFIL: 'INFILTRATION', AQUIFER: 'AQUIFERS', GROUNDWATER: 'GROUNDWATER',
  SNOWPACK: 'SNOWPACKS', JUNC: 'JUNCTIONS', OUTFALL: 'OUTFALLS', STORAGE: 'STORAGE', DIVIDER: 'DIVIDERS', CONDUIT: 'CONDUITS',
  PUMP: 'PUMPS', ORIFICE: 'ORIFICES', WEIR: 'WEIRS', OUTLET: 'OUTLETS', XSECT: 'XSECTIONS', TRANSECT: 'TRANSECTS', LOSS: 'LOSSES',
  CONTROL: 'CONTROLS', POLLUT: 'POLLUTANTS', LANDUSE: 'LANDUSES', BUILDUP: 'BUILDUP', WASHOFF: 'WASHOFF', COVERAGE: 'COVERAGES',
  INFLOW: 'INFLOWS', DWF: 'DWF', PATTERN: 'PATTERNS', RDII: 'RDII', HYDROGRAPH: 'HYDROGRAPHS', LOADING: 'LOADINGS',
  TREATMENT: 'TREATMENT', CURVE: 'CURVES', TIMESERIES: 'TIMESERIES', REPORT: 'REPORT', COORDINATE: 'COORDINATES', VERTICES: 'VERTICES',
  POLYGON: 'POLYGONS', LABEL: 'LABELS', SYMBOL: 'SYMBOLS', BACKDROP: 'BACKDROP', TAG: 'TAGS', PROFILE: 'PROFILES', MAP: 'MAP',
  LID_CONTROL: 'LID_CONTROLS', LID_USAGE: 'LID_USAGE', GW_FLOW: 'GWF', GWF: 'GWF', ADJUSTMENT: 'ADJUSTMENTS', EVENT: 'EVENTS',
  STREET: 'STREETS', INLET_USAGE: 'INLET_USAGE', INLET: 'INLETS',
} as const;
export type Section = (typeof SECTIONS)[keyof typeof SECTIONS];

export type Row = readonly string[];

export interface Model {
  sections: ReadonlyMap<Section, readonly Row[]>;
  /** Sections this page does not know, which SWMM would stop at too. */
  unknown: readonly string[];
}

/** What SWMM compares names by. */
export const key = (name: string): string => name.toUpperCase();

/** SWMM takes no more words than this from a line, and says nothing of the others (MAXTOKS in consts.h). */
export const MOST_WORDS = 40;
const split = (line: string, taken: (word: string) => string): string[] => [...(line.split(';', 1)[0] as string).matchAll(/"([^"]*)"?|[^ \t\r\n]+/g)].map(([word, quoted]) => quoted ?? taken(word));
/**
 * The words of a line. No blanks but these four part two words for SWMM (SEPSTR in consts.h): one that does not break is a
 * letter to it. At the end of a number or of a keyword that counts for nothing, and is left out here.
 */
export const words = (line: string): string[] => split(line, (word) => word.trimEnd() || word);
/** The same words with such a blank at their ends, where it counts: SWMM finds no name by a word that has one. */
export const wholeWords = (line: string): string[] => split(line, (word) => word);

/** SWMM takes the first section whose name the word starts with, in this order, but INLET would hide INLET_USAGE. */
const STARTS = Object.entries(SECTIONS).sort(([a], [b]) => b.length - a.length);

/** The section that a word such as "[JUNC" opens, or null when SWMM would not know it. */
export function sectionOf(first: string): Section | null {
  const name = key(first.slice(1));
  return STARTS.find(([start]) => name.startsWith(start))?.[1] ?? null;
}

export function parseModel(text: string): Model {
  const sections = new Map<Section, Row[]>();
  const unknown: string[] = [];
  let rows: Row[] | null = null;
  for (const line of text.split(/\r\n|\n|\r/)) {
    const row = words(line);
    const [first] = row;
    if (first === undefined) continue;
    if (first.startsWith('[')) {
      const found = sectionOf(first);
      if (found) {
        rows = sections.get(found) ?? [];
        sections.set(found, rows);
      } else {
        rows = null;
        unknown.push(first);
      }
    } else rows?.push(row);
  }
  return { sections, unknown };
}

/** A model is recognized by its parts, not by the name of its file. */
export const looksLikeModel = ({ sections }: Model): boolean => sections.has('OPTIONS') || sections.has('JUNCTIONS') || sections.has('SUBCATCHMENTS');

export const rowsOf = (model: Model, section: Section): readonly Row[] => model.sections.get(section) ?? [];

export function optionOf(model: Model, name: string): string {
  // SWMM reads the options from the top, so a later line wins.
  return key(rowsOf(model, 'OPTIONS').findLast(([option]) => option !== undefined && key(option) === name)?.[1] ?? '');
}

const METRIC = ['CMS', 'LPS', 'MLD'];
export const isMetric = (model: Model): boolean => METRIC.includes(optionOf(model, 'FLOW_UNITS'));
export const flowUnits = (model: Model): string => optionOf(model, 'FLOW_UNITS') || 'CFS';
/** SWMM runs dynamic wave unless the file asks for another method. */
export const isDynamic = (model: Model): boolean => ['', 'DYNWAVE', 'DW'].includes(optionOf(model, 'FLOW_ROUTING')) || optionOf(model, 'ROUTING_MODEL') === 'DYNWAVE';
export const hasElevationOffsets = (model: Model): boolean => optionOf(model, 'LINK_OFFSETS') === 'ELEVATION';

/** The number a word stands for, or null when it is not one. */
export function numberOf(word: string | undefined): number | null {
  if (word === undefined || !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(word)) return null;
  return Number(word);
}
/** What SWMM reads of a number: all before the first letter or sign beyond ASCII. It has no word for the rest (getDouble in input.c). */
export const plainPart = (word: string): string => word.replace(/[^\0-\x7f].*/s, '');
/** A number of the file as SWMM takes it, or nothing where it stops: 5° is 5, and a word with nothing before such a sign is 0. */
export function numberRead(word: string): number | null {
  const own = plainPart(word);
  return own === '' ? 0 : numberOf(own);
}
/** What to say of a word of which SWMM leaves out the end. */
export function leavesOut(word: string, read: string, rest: string): string {
  const [sign = ''] = rest;
  return `SWMM takes ${word} for ${read}${plainPart(sign) === '' ? `: it reads no further than the ${/\s/.test(sign) ? 'blank' : sign}` : ', and leaves out the rest of the word'}.`;
}
/** The same of a number that is another one to SWMM than to a person: −5 with the minus sign of a text program is 0, and 1 000 with a blank that does not break is 1. */
export function misreadNumber(word: string): string | null {
  const own = plainPart(word);
  const number = own === word ? null : numberRead(word);
  const rest = word.slice(own.length);
  return number === null || (own !== '' && !/\d/.test(rest)) ? null : leavesOut(word, String(number), rest);
}
