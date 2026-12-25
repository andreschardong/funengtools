// Water quality: the pollutants of a model, the land uses that they build up on and are washed off from, and how much
// of each subcatchment is of each land use. The lines are read as SWMM 5.2 reads them (landuse.c, subcatch.c), and what
// it would stop at is said in words.
import { key, numberOf, rowsOf } from '../../compare/model';
import type { Model, Row } from '../../compare/model';
import { count, list } from '../../compare/words';
import { addRows, changeRows, modelOf, once, replaceRows } from './doc';
import type { Doc } from './doc';
import { seriesFor } from './named';
import { plain } from './tables';
import type { Outcome } from './tables';

const begins = (word: string | undefined, keyword: string): boolean => word !== undefined && key(word).startsWith(keyword);
const same = (a: string | undefined, b: string): boolean => key(a ?? '') === key(b);
/** A number that is typed, as the file gets it. */
function typedNumber(typed: string, least: number | null = 0): { word: string } | { problem: string } {
  const word = plain(typed.trim());
  if (word === '') return { problem: 'It needs a number.' };
  if (numberOf(word) === null) return { problem: `${word} is not a number.` };
  if (least !== null && Number(word) < least) return { problem: `It cannot be below ${least}.` };
  return { word };
}
const NAME = /[\s;"[\]]/;
const nameProblem = (wanted: string, what: string): string | null => (wanted === '' ? `${what} needs a name.` : NAME.test(wanted) ? 'A name is one word, without spaces, semicolons, quotes or square brackets.' : null);

// ---------------------------------------------------------------- pollutants

export const CONCENTRATIONS = ['MG/L', 'UG/L', '#/L'] as const;
export type Concentration = typeof CONCENTRATIONS[number];
export const CONCENTRATION_WORDS: Record<Concentration, string> = { 'MG/L': 'mg/L', 'UG/L': 'µg/L', '#/L': 'count/L' };
/** What the build-up of a pollutant is weighed in, for a model in metric units and in US ones. */
export const massOf = (units: Concentration | null, metric: boolean): string => (units === '#/L' ? 'counts' : units === 'UG/L' ? (metric ? 'kg' : 'lb') : metric ? 'kg' : 'lb');

export interface Pollutant {
  name: string;
  /** The unit as SWMM takes it, or nothing where the line has another word. */
  units: Concentration | null;
  row: Row;
  /** What SWMM would stop at. */
  problem: string | null;
}
export type PollutantField = 'units' | 'rain' | 'groundwater' | 'rdii' | 'decay' | 'snow' | 'with' | 'share' | 'dwf' | 'start';
/** Where each field of a pollutant is on its line. */
const POLLUTANT_AT: Record<PollutantField, number> = { units: 1, rain: 2, groundwater: 3, rdii: 4, decay: 5, snow: 6, with: 7, share: 8, dwf: 9, start: 10 };
/** A line with the words that say nothing where the file left them out. */
const QUIET = ['', 'MG/L', '0.0', '0.0', '0.0', '0.0', 'NO', '*', '0.0', '0.0', '0.0'];

function pollutantProblem(row: Row, names: ReadonlySet<string>): string | null {
  if (row.length < 6) return `Its line has ${count(row.length, 'word')}, and SWMM needs 6.`;
  if (!CONCENTRATIONS.some((unit) => begins(row[1], unit))) return `${row[1]} is no unit that SWMM knows: it is MG/L, UG/L or #/L.`;
  const wrong = [2, 3, 4].find((i) => numberOf(row[i]) === null || Number(row[i]) < 0);
  if (wrong !== undefined) return `Its line has ${row[wrong]} where a concentration that is not below 0 goes.`;
  if (numberOf(row[5]) === null) return `Its line has ${row[5]} where the decay goes.`;
  if (row.length >= 7 && !begins(row[6], 'NO') && !begins(row[6], 'YES')) return `Its line has ${row[6]} where YES or NO goes, for whether it builds up only when there is snow.`;
  if (row.length >= 9 && row[7] !== '*') {
    if (!names.has(key(row[7] ?? ''))) return `It comes with ${row[7]}, which is no pollutant of the model.`;
    if (numberOf(row[8]) === null || Number(row[8]) < 0) return `Its line has ${row[8]} where the share of ${row[7]} goes.`;
  }
  const late = [9, 10].find((i) => row.length > i && (numberOf(row[i]) === null || Number(row[i]) < 0));
  if (late !== undefined) return `Its line has ${row[late]} where a concentration that is not below 0 goes.`;
  return null;
}

/** The pollutants of a model, in the order of the file. */
export const pollutantsOf = (model: Model): readonly Pollutant[] => once(model, 'pollutants', () => {
  const rows = rowsOf(model, 'POLLUTANTS');
  const names = new Set(rows.map((row) => key(row[0] ?? '')));
  const seen = new Set<string>();
  return rows.map((row) => {
    const name = row[0] ?? '';
    const twice = seen.has(key(name));
    seen.add(key(name));
    return {
      name, row,
      units: CONCENTRATIONS.find((unit) => begins(row[1], unit)) ?? null,
      problem: twice ? `Another pollutant has the name ${name} already.` : pollutantProblem(row, names),
    };
  });
});
export const pollutantNamed = (model: Model, name: string): Pollutant | undefined => pollutantsOf(model).find((one) => same(one.name, name));

/** What a field of a pollutant shows. */
export function pollutantValue(pollutant: Pollutant, field: PollutantField): string {
  const word = pollutant.row[POLLUTANT_AT[field]];
  if (field === 'units') return pollutant.units ?? word ?? '';
  if (field === 'snow') return begins(word, 'YES') ? 'YES' : 'NO';
  // SWMM reads the pollutant that this one comes with only when its share follows.
  if (field === 'with') return pollutant.row.length >= 9 && word !== undefined && word !== '*' ? word : '';
  if (field === 'share') return pollutant.row.length >= 9 && pollutant.row[7] !== '*' ? word ?? '0' : '';
  return word ?? '0';
}

export function addPollutant(doc: Doc): { doc: Doc; name: string } {
  const taken = new Set(pollutantsOf(modelOf(doc)).map((one) => key(one.name)));
  let name = 'TSS';
  for (let number = taken.size + 1; taken.has(key(name)); number += 1) name = `Pollutant${number}`;
  return { doc: addRows(doc, 'POLLUTANTS', [[name, ...QUIET.slice(1)]]), name };
}

export function setPollutant(doc: Doc, name: string, field: PollutantField, typed: string): Outcome {
  const model = modelOf(doc);
  const pollutant = pollutantNamed(model, name);
  if (!pollutant) return { problem: `The model has no pollutant ${name}.` };
  let word: string;
  if (field === 'units') {
    const unit = CONCENTRATIONS.find((one) => one === key(typed));
    if (!unit) return { problem: `${typed} is no unit that SWMM knows.` };
    word = unit;
  } else if (field === 'snow') word = begins(typed, 'YES') ? 'YES' : 'NO';
  else if (field === 'with') {
    const other = typed.trim() === '' ? null : pollutantNamed(model, typed.trim());
    if (typed.trim() !== '' && !other) return { problem: `The model has no pollutant ${typed.trim()}.` };
    if (other && same(other.name, name)) return { problem: 'A pollutant cannot come with itself.' };
    word = other?.name ?? '*';
  } else {
    const read = typedNumber(typed, field === 'decay' ? null : 0);
    if ('problem' in read) return read;
    word = read.word;
  }
  const at = POLLUTANT_AT[field];
  const next = [...pollutant.row];
  while (next.length <= at) next.push(QUIET[next.length] ?? '0.0');
  if (next[at] === word && next.length === pollutant.row.length) return doc;
  next[at] = word;
  // The share of the other pollutant goes when the other does.
  if (field === 'with' && word === '*' && next.length > 8) next[8] = '0.0';
  if (field === 'with' && word !== '*' && (numberOf(next[8]) ?? 0) === 0) next[8] = '0.0';
  const written = changeRows(doc, 'POLLUTANTS', (row) => (same(row[0], name) ? next : undefined));
  const problem = pollutant.problem === null ? pollutantNamed(modelOf(written), name)?.problem ?? null : null;
  return problem === null ? written : { problem };
}

/** The names in the formula of a treatment, as SWMM's parser takes them: letters, digits and underscores, begun by no digit. */
const formulaParts = (text: string): string[] => text.split(/([A-Za-z_][A-Za-z0-9_]*)/);
/** A treatment line after its node and its pollutant: R or C and the equals sign, and the formula that follows it. */
function formulaOf(row: Row): { head: string; formula: string } {
  const text = row.slice(2).join(' ');
  const at = text.indexOf('=');
  return at < 0 ? { head: text, formula: '' } : { head: text.slice(0, at + 1), formula: text.slice(at + 1) };
}
/** Whether a formula names a pollutant: its concentration by its name, or what is removed of it as R_ and its name. */
const inFormula = (row: Row, name: string): boolean => formulaParts(formulaOf(row).formula).some((part) => same(part, name) || same(part, `R_${name}`));

/** Where a pollutant is named, apart from its own line and its build-up, wash-off and loads: what keeps it in the model. */
export function pollutantUses(model: Model, name: string): string[] {
  const uses: string[] = [];
  for (const other of pollutantsOf(model)) if (!same(other.name, name) && other.row.length >= 9 && same(other.row[7], name)) uses.push(`${other.name} comes with it`);
  const nodes = (section: 'INFLOWS' | 'DWF' | 'TREATMENT'): string[] => [...new Set(rowsOf(model, section).filter((row) => same(row[1], name) || (section === 'TREATMENT' && inFormula(row, name))).map((row) => row[0] ?? ''))];
  const said = (names: string[]): string => (names.length <= 3 ? list(names) : `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`);
  const [inflows, steady, treated] = [nodes('INFLOWS'), nodes('DWF'), nodes('TREATMENT')];
  if (inflows.length > 0) uses.push(`it comes in at ${said(inflows)}`);
  if (steady.length > 0) uses.push(`the dry-weather flow of ${said(steady)} carries it`);
  if (treated.length > 0) uses.push(`the treatment at ${said(treated)} names it`);
  const lids = [...new Set(rowsOf(model, 'LID_CONTROLS').filter((row) => begins(row[1], 'REMOVALS') && row.slice(2).some((word, i) => i % 2 === 0 && same(word, name))).map((row) => row[0] ?? ''))];
  if (lids.length > 0) uses.push(`the LID control ${said(lids)} takes it out`);
  return uses;
}

/** The pairs of a line of [COVERAGES] or [LOADINGS] without the ones of a name, or nothing where none is left. */
const withoutPair = (row: Row, name: string): readonly string[] | null | undefined => {
  const kept = [row[0] ?? ''];
  for (let i = 1; i < row.length; i += 2) if (!same(row[i], name)) kept.push(row[i] as string, ...(row[i + 1] === undefined ? [] : [row[i + 1] as string]));
  return kept.length === row.length ? undefined : kept.length === 1 ? null : kept;
};
const renamedPair = (row: Row, name: string, wanted: string): readonly string[] | undefined => (row.some((word, i) => i % 2 === 1 && same(word, name)) ? row.map((word, i) => (i % 2 === 1 && same(word, name) ? wanted : word)) : undefined);

/** Takes a pollutant out, with its build-up, its wash-off and what lies on the ground of it. One that something else names stays. */
export function removePollutant(doc: Doc, name: string): Outcome {
  const model = modelOf(doc);
  const pollutant = pollutantNamed(model, name);
  if (!pollutant) return doc;
  const uses = pollutantUses(model, name);
  if (uses.length > 0) return { problem: `${pollutant.name} stays: ${list(uses)}.` };
  let next = changeRows(doc, 'POLLUTANTS', (row) => (same(row[0], name) ? null : undefined));
  for (const section of ['BUILDUP', 'WASHOFF'] as const) next = changeRows(next, section, (row) => (same(row[1], name) ? null : undefined));
  return changeRows(next, 'LOADINGS', (row) => withoutPair(row, name));
}

export function renamePollutant(doc: Doc, name: string, typed: string): Outcome {
  const model = modelOf(doc);
  const pollutant = pollutantNamed(model, name);
  const wanted = typed.trim();
  if (!pollutant) return { problem: `The model has no pollutant ${name}.` };
  if (wanted === pollutant.name) return doc;
  const wrong = nameProblem(wanted, 'A pollutant');
  if (wrong) return { problem: wrong };
  if (key(wanted) === 'FLOW') return { problem: 'FLOW is the water itself in SWMM, so no pollutant can have that name.' };
  if (pollutantsOf(model).some((one) => same(one.name, wanted) && !same(one.name, name))) return { problem: `Another pollutant is called ${wanted} already.` };
  const formulas = [...new Set(rowsOf(model, 'TREATMENT').filter((row) => inFormula(row, name)).map((row) => row[0] ?? ''))];
  if (formulas.length > 0 && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(wanted)) return { problem: `The formula of the treatment at ${list(formulas)} names it, and a name in a formula is letters, digits and underscores.` };
  const at = (index: number) => (row: Row): string[] | undefined => (same(row[index], name) ? row.map((word, i) => (i === index ? wanted : word)) : undefined);
  let next = changeRows(doc, 'POLLUTANTS', (row) => (same(row[0], name) || (row.length >= 9 && same(row[7], name)) ? row.map((word, i) => ((i === 0 || i === 7) && same(word, name) ? wanted : word)) : undefined));
  for (const section of ['BUILDUP', 'WASHOFF', 'INFLOWS', 'DWF'] as const) next = changeRows(next, section, at(1));
  next = changeRows(next, 'LOADINGS', (row) => renamedPair(row, name, wanted));
  next = changeRows(next, 'LID_CONTROLS', (row) => (begins(row[1], 'REMOVALS') && row.slice(2).some((word, i) => i % 2 === 0 && same(word, name)) ? row.map((word, i) => (i >= 2 && i % 2 === 0 && same(word, name) ? wanted : word)) : undefined));
  // A treatment names a pollutant in its formula too: by its name, and as R_ and its name for what is removed of it.
  return changeRows(next, 'TREATMENT', (row) => {
    if (!same(row[1], name) && !inFormula(row, name)) return undefined;
    const { head, formula } = formulaOf(row);
    const renamed = formulaParts(formula).map((part) => (same(part, name) ? wanted : same(part, `R_${name}`) ? `R_${wanted}` : part)).join('');
    return [row[0] ?? '', same(row[1], name) ? wanted : row[1] ?? '', ...`${head}${renamed}`.split(/\s+/).filter((word) => word !== '')];
  });
}

// ---------------------------------------------------------------- land uses

export interface Landuse {
  name: string;
  row: Row;
  problem: string | null;
}
function landuseProblem(row: Row): string | null {
  if (row.length === 1) return null;
  if (row.length < 4) return `Its line has ${count(row.length, 'word')}: SWMM takes the name alone, or the name and the three numbers of street sweeping.`;
  const wrong = [1, 2, 3].find((i) => numberOf(row[i]) === null);
  if (wrong !== undefined) return `Its line has ${row[wrong]} where a number goes.`;
  if (Number(row[2]) < 0 || Number(row[2]) > 1) return `Sweeping picks up ${row[2]} of what lies on it: that part is from 0 to 1.`;
  return null;
}
export const landusesOf = (model: Model): readonly Landuse[] => once(model, 'landuses', () => {
  const seen = new Set<string>();
  return rowsOf(model, 'LANDUSES').map((row) => {
    const name = row[0] ?? '';
    const twice = seen.has(key(name));
    seen.add(key(name));
    return { name, row, problem: twice ? `Another land use has the name ${name} already.` : landuseProblem(row) };
  });
});
export const landuseNamed = (model: Model, name: string): Landuse | undefined => landusesOf(model).find((one) => same(one.name, name));

export function addLanduse(doc: Doc): { doc: Doc; name: string } {
  const taken = new Set(landusesOf(modelOf(doc)).map((one) => key(one.name)));
  let number = taken.size + 1;
  while (taken.has(key(`LandUse${number}`))) number += 1;
  return { doc: addRows(doc, 'LANDUSES', [[`LandUse${number}`, '0', '0', '0']]), name: `LandUse${number}` };
}

export type SweepField = 'every' | 'part' | 'since';
const SWEEP_AT: Record<SweepField, number> = { every: 1, part: 2, since: 3 };
/** One number of street sweeping: days between sweepings, the part that a sweeping can pick up, days since the last one. */
export function setSweeping(doc: Doc, name: string, field: SweepField, typed: string): Outcome {
  const landuse = landuseNamed(modelOf(doc), name);
  if (!landuse) return { problem: `The model has no land use ${name}.` };
  const read = typedNumber(typed);
  if ('problem' in read) return read;
  if (field === 'part' && Number(read.word) > 1) return { problem: 'The part that sweeping can pick up is from 0 to 1.' };
  const next = [landuse.row[0] ?? name, landuse.row[1] ?? '0', landuse.row[2] ?? '0', landuse.row[3] ?? '0', ...landuse.row.slice(4)];
  if (next[SWEEP_AT[field]] === read.word && landuse.row.length >= 4) return doc;
  next[SWEEP_AT[field]] = read.word;
  return changeRows(doc, 'LANDUSES', (row) => (same(row[0], name) ? next : undefined));
}

/** The subcatchments that are of a land use in part. */
export const coveredBy = (model: Model, name: string): string[] => [...new Set(rowsOf(model, 'COVERAGES').filter((row) => row.some((word, i) => i % 2 === 1 && same(word, name))).map((row) => row[0] ?? ''))];

/** Takes a land use out, with its build-up and wash-off and the shares that subcatchments have of it. */
export function removeLanduse(doc: Doc, name: string): Doc {
  let next = changeRows(doc, 'LANDUSES', (row) => (same(row[0], name) ? null : undefined));
  for (const section of ['BUILDUP', 'WASHOFF'] as const) next = changeRows(next, section, (row) => (same(row[0], name) ? null : undefined));
  return changeRows(next, 'COVERAGES', (row) => withoutPair(row, name));
}

export function renameLanduse(doc: Doc, name: string, typed: string): Outcome {
  const model = modelOf(doc);
  const landuse = landuseNamed(model, name);
  const wanted = typed.trim();
  if (!landuse) return { problem: `The model has no land use ${name}.` };
  if (wanted === landuse.name) return doc;
  const wrong = nameProblem(wanted, 'A land use');
  if (wrong) return { problem: wrong };
  if (landusesOf(model).some((one) => same(one.name, wanted) && !same(one.name, name))) return { problem: `Another land use is called ${wanted} already.` };
  let next = doc;
  for (const section of ['LANDUSES', 'BUILDUP', 'WASHOFF'] as const) next = changeRows(next, section, (row) => (same(row[0], name) ? row.map((word, i) => (i === 0 ? wanted : word)) : undefined));
  return changeRows(next, 'COVERAGES', (row) => renamedPair(row, name, wanted));
}

// ---------------------------------------------------------------- build-up and wash-off

export const BUILDUPS = ['NONE', 'POW', 'EXP', 'SAT', 'EXT'] as const;
export type BuildupKind = typeof BUILDUPS[number];
export const WASHOFFS = ['NONE', 'EXP', 'RC', 'EMC'] as const;
export type WashoffKind = typeof WASHOFFS[number];
export interface Buildup { kind: BuildupKind | null; numbers: readonly [string, string, string]; per: 'AREA' | 'CURB'; row: Row | null; problem: string | null }
export interface Washoff { kind: WashoffKind | null; numbers: readonly [string, string, string, string]; row: Row | null; problem: string | null }

/** The line that SWMM goes by for a land use and a pollutant: the last one of the section that names both and has a third word. */
const lineOf = (model: Model, section: 'BUILDUP' | 'WASHOFF', landuse: string, pollutant: string): Row | null => rowsOf(model, section).filter((row) => row.length >= 3 && same(row[0], landuse) && same(row[1], pollutant)).at(-1) ?? null;

export function buildupOf(model: Model, landuse: string, pollutant: string): Buildup {
  const row = lineOf(model, 'BUILDUP', landuse, pollutant);
  if (!row) return { kind: 'NONE', numbers: ['0', '0', '0'], per: 'AREA', row, problem: null };
  const kind = BUILDUPS.find((word) => begins(row[2], word)) ?? null;
  const numbers = [row[3] ?? '0', row[4] ?? '0', row[5] ?? '0'] as const;
  const per = begins(row[6], 'CURB') ? 'CURB' : 'AREA';
  let problem: string | null = null;
  if (kind === null) problem = `${row[2]} is no way of building up that SWMM knows.`;
  else if (kind !== 'NONE') {
    if (row.length < 7) problem = `Its build-up line has ${count(row.length, 'word')}, and SWMM needs 7.`;
    else if (kind !== 'EXT' && numbers.some((word) => numberOf(word) === null || Number(word) < 0)) problem = `Its build-up line has ${numbers.find((word) => numberOf(word) === null || Number(word) < 0)} where a number that is not below 0 goes.`;
    else if (!begins(row[6], 'AREA') && !begins(row[6], 'CURB')) problem = `Its build-up is by ${row[6]}, which is neither AREA nor CURB.`;
    else if (kind === 'POW' && Number(numbers[2]) > 0 && (Number(numbers[2]) < 0.01 || Number(numbers[2]) > 10)) problem = `The power of its build-up is ${numbers[2]}: SWMM takes 0, or a power from 0.01 to 10.`;
    else if (kind === 'EXT') {
      if ([numbers[0], numbers[1]].some((word) => numberOf(word) === null || Number(word) < 0)) problem = 'Its build-up line needs the most that builds up and what the series is multiplied by, neither below 0.';
      else if (!rowsOf(model, 'TIMESERIES').some((series) => same(series[0], numbers[2]))) problem = `Its build-up follows the time series ${numbers[2]}, which the model has not.`;
    }
  }
  return { kind, numbers, per, row, problem };
}

export function washoffOf(model: Model, landuse: string, pollutant: string): Washoff {
  const row = lineOf(model, 'WASHOFF', landuse, pollutant);
  if (!row) return { kind: 'NONE', numbers: ['0', '0', '0', '0'], row, problem: null };
  const kind = WASHOFFS.find((word) => begins(row[2], word)) ?? null;
  const numbers = [row[3] ?? '0', row[4] ?? '0', row[5] ?? '0', row[6] ?? '0'] as const;
  let problem: string | null = null;
  if (kind === null) problem = `${row[2]} is no way of washing off that SWMM knows.`;
  else if (kind !== 'NONE') {
    if (row.length < 5) problem = `Its wash-off line has ${count(row.length, 'word')}, and SWMM needs 5.`;
    else if (row.slice(3, 7).some((word) => numberOf(word) === null)) problem = `Its wash-off line has ${row.slice(3, 7).find((word) => numberOf(word) === null)} where a number goes.`;
    else if (Number(numbers[0]) < 0) problem = 'The coefficient of its wash-off is below 0.';
    else if (Number(numbers[1]) < -10 || Number(numbers[1]) > 10) problem = `The exponent of its wash-off is ${numbers[1]}: SWMM takes one from -10 to 10.`;
    else if ([numbers[2], numbers[3]].some((word) => Number(word) < 0 || Number(word) > 100)) problem = 'What sweeping or a BMP takes out of it is a percentage, from 0 to 100.';
  }
  return { kind, numbers, row, problem };
}

/** What SWMM would stop at in the build-up and wash-off of a land use, for each pollutant that has such a thing. */
export const landuseTrouble = (model: Model, landuse: string): string[] => pollutantsOf(model).flatMap(({ name }) => {
  const [up, off] = [buildupOf(model, landuse, name).problem, washoffOf(model, landuse, name).problem];
  return [...(up ? [`${name}: ${up}`] : []), ...(off ? [`${name}: ${off}`] : [])];
});
/**
 * The lines that SWMM stops at for what they name: build-up and wash-off of a land use or a pollutant that the model has
 * not, and shares and loads of a subcatchment that are not pairs of a known name and a number.
 */
export const strayLines = (model: Model): string[] => once(model, 'quality-stray', () => {
  const subcatchments = new Set(rowsOf(model, 'SUBCATCHMENTS').map((row) => key(row[0] ?? '')));
  const functions = (['BUILDUP', 'WASHOFF'] as const).flatMap((section) => rowsOf(model, section).flatMap((row) => {
    // SWMM reads nothing from a line of two words.
    if (row.length < 3) return [];
    const what = section === 'BUILDUP' ? 'build-up' : 'wash-off';
    if (!landuseNamed(model, row[0] ?? '')) return [`A ${what} line is for the land use ${row[0]}, which the model has not.`];
    if (!pollutantNamed(model, row[1] ?? '')) return [`A ${what} line of ${row[0]} is for ${row[1]}, which is no pollutant of the model.`];
    return [];
  }));
  const pairs = (['COVERAGES', 'LOADINGS'] as const).flatMap((section) => rowsOf(model, section).flatMap((row) => {
    const what = section === 'COVERAGES' ? 'land use' : 'pollutant';
    const lines = section === 'COVERAGES' ? 'land uses' : 'starting loads';
    if (row.length < 3) return [`A line of the ${lines} of ${row[0]} has ${count(row.length, 'word')}, and SWMM needs 3.`];
    if (!subcatchments.has(key(row[0] ?? ''))) return [`A line of ${lines} is for ${row[0]}, which is no subcatchment of the model.`];
    for (let i = 1; i < row.length; i += 2) {
      const known = section === 'COVERAGES' ? landuseNamed(model, row[i] as string) : pollutantNamed(model, row[i] as string);
      if (!known) return [`${row[0]} has the ${what} ${row[i]}, which the model has not.`];
      if (row[i + 1] === undefined) return [`${row[0]} has the ${what} ${row[i]} with no number after it.`];
      if (numberOf(row[i + 1]) === null) return [`${row[0]} has ${row[i + 1]} where the number of ${row[i]} goes.`];
    }
    return [];
  }));
  return [...functions, ...pairs];
});

const pair = (landuse: string, pollutant: string) => (row: Row): boolean => row.length >= 3 && same(row[0], landuse) && same(row[1], pollutant);
/** Writes the one line of a land use and a pollutant, and refuses what makes a sound line one that SWMM stops at. */
function writeLine(doc: Doc, section: 'BUILDUP' | 'WASHOFF', landuse: string, pollutant: string, words: readonly string[]): Outcome {
  const model = modelOf(doc);
  const [use, of] = [landuseNamed(model, landuse), pollutantNamed(model, pollutant)];
  if (!use || !of) return { problem: use ? `The model has no pollutant ${pollutant}.` : `The model has no land use ${landuse}.` };
  const problemOf = (now: Model): string | null => (section === 'BUILDUP' ? buildupOf(now, landuse, pollutant) : washoffOf(now, landuse, pollutant)).problem;
  const written = replaceRows(doc, section, pair(landuse, pollutant), [[use.name, of.name, ...words]]);
  const problem = problemOf(model) === null ? problemOf(modelOf(written)) : null;
  return problem === null ? written : { problem };
}

export type BuildupField = 'kind' | 'c1' | 'c2' | 'c3' | 'per';
export function setBuildup(doc: Doc, landuse: string, pollutant: string, field: BuildupField, typed: string): Outcome {
  const model = modelOf(doc);
  const now = buildupOf(model, landuse, pollutant);
  let [kind, numbers, per]: [string, string[], string] = [now.kind ?? 'NONE', [...now.numbers], now.per];
  if (field === 'kind') {
    const wanted = BUILDUPS.find((word) => word === key(typed));
    if (!wanted) return { problem: `${typed} is no way of building up that SWMM knows.` };
    if (wanted === kind) return doc;
    // A build-up that follows a time series has the name of one as its third number, and the others have a number there.
    if (wanted === 'EXT') {
      const offered = seriesFor(doc, 'other');
      if (offered[0] === undefined) return { problem: 'It would follow a time series, and the model has none that is free for it. Make one in the Data tab: the series of a rain gauge or of the evaporation cannot be used.' };
      numbers = [numberOf(numbers[0]) === null ? '0' : numbers[0] as string, '1', offered[0]];
    } else {
      if (kind === 'EXT' || numberOf(numbers[2]) === null) numbers = [numbers[0] as string, wanted === 'SAT' ? '0' : numbers[1] as string, '0'];
      // A power of 0 is no build-up over the days, and a half-time of 0 is all of it at once: 1 is the plain start.
      if ((wanted === 'POW' || wanted === 'SAT') && numberOf(numbers[2]) === 0) numbers[2] = '1';
    }
    kind = wanted;
  } else if (field === 'per') per = begins(typed, 'CURB') ? 'CURB' : 'AREA';
  else {
    const at = { c1: 0, c2: 1, c3: 2 }[field];
    if (kind === 'EXT' && field === 'c3') {
      const series = rowsOf(model, 'TIMESERIES').find((row) => same(row[0], typed.trim()))?.[0];
      if (series === undefined) return { problem: `The model has no time series ${typed.trim()}.` };
      numbers[at] = series;
    } else {
      const read = typedNumber(typed);
      if ('problem' in read) return read;
      numbers[at] = read.word;
    }
  }
  return writeLine(doc, 'BUILDUP', landuse, pollutant, [kind, ...numbers, per]);
}

export type WashoffField = 'kind' | 'c1' | 'c2' | 'sweep' | 'bmp';
export function setWashoff(doc: Doc, landuse: string, pollutant: string, field: WashoffField, typed: string): Outcome {
  const now = washoffOf(modelOf(doc), landuse, pollutant);
  let kind: string = now.kind ?? 'NONE';
  const numbers = [...now.numbers];
  if (field === 'kind') {
    const wanted = WASHOFFS.find((word) => word === key(typed));
    if (!wanted) return { problem: `${typed} is no way of washing off that SWMM knows.` };
    if (wanted === kind) return doc;
    // An event mean concentration has no exponent, and SWMM reads one all the same.
    if (kind === 'NONE' && wanted !== 'EMC' && (numberOf(numbers[1]) ?? 0) === 0) numbers[1] = '1';
    kind = wanted;
  } else {
    const read = typedNumber(typed, field === 'c2' ? null : 0);
    if ('problem' in read) return read;
    numbers[{ c1: 0, c2: 1, sweep: 2, bmp: 3 }[field]] = read.word;
  }
  return writeLine(doc, 'WASHOFF', landuse, pollutant, [kind, ...numbers]);
}

// ---------------------------------------------------------------- what a subcatchment has

/** The pairs of [COVERAGES] or [LOADINGS] of a subcatchment by the name of the land use or the pollutant: the last one counts. */
function pairsOf(model: Model, section: 'COVERAGES' | 'LOADINGS', subcatchment: string): Map<string, { name: string; value: string }> {
  const found = new Map<string, { name: string; value: string }>();
  for (const row of rowsOf(model, section)) {
    if (!same(row[0], subcatchment)) continue;
    for (let i = 1; i + 1 < row.length; i += 2) found.set(key(row[i] as string), { name: row[i] as string, value: row[i + 1] as string });
  }
  return found;
}
/** How much of a subcatchment is of a land use, in percent, or nothing where the file does not say. */
export const coverOf = (model: Model, subcatchment: string, landuse: string): string => pairsOf(model, 'COVERAGES', subcatchment).get(key(landuse))?.value ?? '';
/** How much of a pollutant lies on a subcatchment at the start, or nothing where the file does not say. */
export const loadOf = (model: Model, subcatchment: string, pollutant: string): string => pairsOf(model, 'LOADINGS', subcatchment).get(key(pollutant))?.value ?? '';

function setPair(doc: Doc, section: 'COVERAGES' | 'LOADINGS', subcatchment: string, name: string, word: string | null): Doc {
  const pairs = pairsOf(modelOf(doc), section, subcatchment);
  if (word === null) pairs.delete(key(name));
  else pairs.set(key(name), { name, value: word });
  // One pair a line, as EPA's own program writes them.
  return replaceRows(doc, section, (row) => same(row[0], subcatchment), [...pairs.values()].map((one) => [subcatchment, one.name, one.value]));
}

/** The share of a subcatchment that is of a land use. Empty or 0 takes the land use out of it. */
export function setCover(doc: Doc, subcatchment: string, landuse: string, typed: string): Outcome {
  const model = modelOf(doc);
  const use = landuseNamed(model, landuse);
  if (!use) return { problem: `The model has no land use ${landuse}.` };
  if (typed.trim() === '') return setPair(doc, 'COVERAGES', subcatchment, use.name, null);
  const read = typedNumber(typed);
  if ('problem' in read) return read;
  if (Number(read.word) > 100) return { problem: 'A share is from 0 to 100 percent.' };
  if (read.word === coverOf(model, subcatchment, landuse)) return doc;
  const others = [...pairsOf(model, 'COVERAGES', subcatchment).values()].filter((one) => !same(one.name, landuse)).reduce((sum, one) => sum + (numberOf(one.value) ?? 0), 0);
  // SWMM runs with more than all of a subcatchment, and counts the pollutants of the surplus as well.
  if (others + Number(read.word) > 100.0001) return { problem: `With ${read.word}% the land uses of ${subcatchment} come to ${Math.round((others + Number(read.word)) * 100) / 100}%, more than all of it.` };
  return setPair(doc, 'COVERAGES', subcatchment, use.name, Number(read.word) === 0 ? null : read.word);
}

/** What lies on a subcatchment of a pollutant when the run starts. Empty or 0 leaves it to the dry days before the run. */
export function setLoad(doc: Doc, subcatchment: string, pollutant: string, typed: string): Outcome {
  const model = modelOf(doc);
  const of = pollutantNamed(model, pollutant);
  if (!of) return { problem: `The model has no pollutant ${pollutant}.` };
  if (typed.trim() === '') return setPair(doc, 'LOADINGS', subcatchment, of.name, null);
  const read = typedNumber(typed);
  if ('problem' in read) return read;
  if (read.word === loadOf(model, subcatchment, pollutant)) return doc;
  return setPair(doc, 'LOADINGS', subcatchment, of.name, Number(read.word) === 0 ? null : read.word);
}
