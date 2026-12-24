// Groundwater: the aquifers of a model, and the subcatchments that sit on one and trade water with a node through it.
// The lines are read as SWMM 5.2 reads them (gwater.c), and what it would stop at is said in words.
import { isMetric, key, numberOf, rowsOf } from '../../compare/model';
import type { Model, Row } from '../../compare/model';
import { count, list } from '../../compare/words';
import { addRows, changeRows, modelOf, once, replaceRows } from './doc';
import type { Doc } from './doc';
import { patternsOf } from './named';
import { HOME, namesOf, rowOf } from './objects';
import { plain } from './tables';
import type { Outcome } from './tables';

const same = (a: string | undefined, b: string): boolean => key(a ?? '') === key(b);
const NAME = /[\s;"[\]]/;
/** A number that is typed, as the file gets it. */
function typedNumber(typed: string): { word: string } | { problem: string } {
  const word = plain(typed.trim());
  if (word === '') return { problem: 'It needs a number.' };
  return numberOf(word) === null ? { problem: `${word} is not a number.` } : { word };
}

// ---------------------------------------------------------------- aquifers

export interface Aquifer {
  name: string;
  row: Row;
  /** What SWMM would stop at. */
  problem: string | null;
}
export const AQUIFER_FIELDS = ['porosity', 'wilting', 'capacity', 'conductivity', 'conductSlope', 'tensionSlope', 'upperEvap', 'lowerEvapDepth', 'loss', 'bottom', 'table', 'moisture', 'pattern'] as const;
export type AquiferField = typeof AQUIFER_FIELDS[number];
/** Where each field of an aquifer is on its line: the name first, then twelve numbers and a pattern that may follow. */
const AQUIFER_AT = Object.fromEntries(AQUIFER_FIELDS.map((field, i) => [field, i + 1])) as Record<AquiferField, number>;

/** What SWMM checks once all is read (gwater_validateAquifer), in its own order. One error for all of them, so the words say which. */
function soilProblem(row: Row, model: Model): string | null {
  const [porosity, wilting, capacity, conductivity, conductSlope, tensionSlope, upperEvap, lowerEvapDepth, , bottom, table, moisture] = row.slice(1, 13).map(Number) as [number, number, number, number, number, number, number, number, number, number, number, number];
  if (porosity <= 0) return 'Its porosity is not above 0.';
  if (capacity >= porosity) return `Its field capacity, ${row[3]}, is not below its porosity, ${row[1]}.`;
  if (wilting >= capacity) return `Its wilting point, ${row[2]}, is not below its field capacity, ${row[3]}.`;
  if (conductivity <= 0) return 'Its conductivity is not above 0.';
  if (conductSlope < 0) return 'Its conductivity slope is below 0.';
  if (tensionSlope < 0) return 'Its tension slope is below 0.';
  if (upperEvap < 0) return 'The part of the evaporation that its upper zone gives is below 0.';
  if (lowerEvapDepth < 0) return 'The depth that evaporation reaches down to is below 0.';
  if (table < bottom) return `Its water table, at ${row[11]}, is below its bottom, at ${row[10]}.`;
  if (moisture > porosity) return `The moisture of its upper zone, ${row[12]}, is above its porosity, ${row[1]}.`;
  if (moisture < wilting) return `The moisture of its upper zone, ${row[12]}, is below its wilting point, ${row[2]}.`;
  if (row.length > 13 && patternsOf(model).find((one) => same(one.name, row[13] as string))?.type !== 'MONTHLY') return `Its evaporation follows the pattern ${row[13]}, which is not one of twelve months.`;
  return null;
}

function aquiferProblem(row: Row, model: Model): string | null {
  if (row.length < 13) return `Its line has ${count(row.length, 'word')}, and SWMM needs 13.`;
  const wrong = row.slice(1, 13).find((word) => numberOf(word) === null);
  if (wrong !== undefined) return `Its line has ${wrong} where a number goes.`;
  if (row.length > 13 && !patternsOf(model).some((one) => same(one.name, row[13] as string))) return `Its evaporation follows the pattern ${row[13]}, which the model has not.`;
  return soilProblem(row, model);
}

/** The aquifers of the model, in the order of the file. */
export const aquifersOf = (model: Model): readonly Aquifer[] => once(model, 'aquifers', () => {
  const seen = new Set<string>();
  return rowsOf(model, 'AQUIFERS').filter((row) => row[0] !== undefined).map((row) => {
    const name = row[0] as string;
    const again = seen.has(key(name));
    seen.add(key(name));
    return { name, row, problem: again ? `Another aquifer has the name ${name} already.` : aquiferProblem(row, model) };
  });
});
export const aquiferNamed = (model: Model, name: string): Aquifer | undefined => aquifersOf(model).find((one) => same(one.name, name));
/** A value of an aquifer as its line has it. The pattern is empty where no pattern follows. */
export const aquiferValue = (aquifer: Aquifer, field: AquiferField): string => aquifer.row[AQUIFER_AT[field]] ?? '';

/** A new aquifer: a loam, ten units of it under the lowest ground of the model, with the water table half way up. */
export function addAquifer(doc: Doc): { doc: Doc; name: string } {
  const model = modelOf(doc);
  const taken = new Set(aquifersOf(model).map((one) => key(one.name)));
  let n = taken.size + 1;
  while (taken.has(key(`Aquifer${n}`))) n += 1;
  const name = `Aquifer${n}`;
  const metric = isMetric(model);
  // The lowest invert of the model, so that the aquifer lies under the pipes and not above them.
  const inverts = (['JUNCTIONS', 'OUTFALLS', 'STORAGE', 'DIVIDERS'] as const).flatMap((section) => rowsOf(model, section).map((row) => numberOf(row[1]))).filter((one): one is number => one !== null);
  const low = inverts.length > 0 ? Math.min(...inverts) : 0;
  const deep = metric ? 3 : 10;
  const round = (value: number): string => String(Number(value.toFixed(2)));
  const words = [name, '0.46', '0.13', '0.23', metric ? '30' : '1.2', '10', metric ? '4.5' : '15', '0.35', metric ? '4' : '14', metric ? '0.05' : '0.002', round(low - deep), round(low - deep / 2), '0.3'];
  return { doc: addRows(doc, 'AQUIFERS', [words]), name };
}

/** Sets one value of an aquifer, and refuses what makes a sound aquifer one that SWMM stops at. */
export function setAquifer(doc: Doc, name: string, field: AquiferField, typed: string): Outcome {
  const model = modelOf(doc);
  const aquifer = aquiferNamed(model, name);
  if (!aquifer) return { problem: `The model has no aquifer ${name}.` };
  const words = [...aquifer.row];
  if (field === 'pattern') {
    const wanted = typed.trim();
    if (wanted === '') words.length = Math.min(words.length, 13);
    else {
      const pattern = patternsOf(model).find((one) => same(one.name, wanted));
      if (!pattern) return { problem: `The model has no pattern ${wanted}.` };
      if (pattern.type !== 'MONTHLY') return { problem: `${pattern.name} is not a pattern of twelve months.` };
      while (words.length < 13) words.push('0');
      words[13] = pattern.name;
    }
  } else {
    const read = typedNumber(typed);
    if ('problem' in read) return read;
    while (words.length < 13) words.push('0');
    words[AQUIFER_AT[field]] = read.word;
  }
  if (words.every((word, i) => word === aquifer.row[i]) && words.length === aquifer.row.length) return doc;
  const next = changeRows(doc, 'AQUIFERS', (row) => (row === aquifer.row ? words : undefined));
  const problem = aquifer.problem === null ? aquiferNamed(modelOf(next), name)?.problem ?? null : null;
  if (problem !== null) return { problem };
  // A subcatchment on it whose ground the water table would now be above.
  const drowned = aquifer.problem === null ? rowsOf(modelOf(next), 'SUBCATCHMENTS').map((row) => row[0] ?? '').find((id) => groundwaterOf(model, id)?.problem === null && (groundwaterOf(modelOf(next), id)?.problem ?? null) !== null) : undefined;
  return drowned === undefined ? next : { problem: `That puts the water table above the ground of ${drowned}, which is at ${groundwaterOf(model, drowned)?.row[3]}.` };
}

/** The subcatchments that sit on an aquifer. */
export const restingOn = (model: Model, aquifer: string): string[] => rowsOf(model, 'SUBCATCHMENTS').map((row) => row[0] ?? '').filter((id) => same(groundwaterOf(model, id)?.aquifer, aquifer));

export function removeAquifer(doc: Doc, name: string): Outcome {
  const model = modelOf(doc);
  const aquifer = aquiferNamed(model, name);
  if (!aquifer) return doc;
  const on = restingOn(model, aquifer.name);
  if (on.length > 0) return { problem: `${aquifer.name} is under ${list(on.slice(0, 3))}${on.length > 3 ? ` and ${on.length - 3} more` : ''}. Take ${on.length === 1 ? 'it' : 'them'} off it first, in the form of the subcatchment.` };
  return changeRows(doc, 'AQUIFERS', (row) => (same(row[0], aquifer.name) ? null : undefined));
}

export function renameAquifer(doc: Doc, name: string, typed: string): Outcome {
  const model = modelOf(doc);
  const aquifer = aquiferNamed(model, name);
  const wanted = typed.trim();
  if (!aquifer) return { problem: `The model has no aquifer ${name}.` };
  if (wanted === aquifer.name) return doc;
  if (wanted === '') return { problem: 'An aquifer needs a name.' };
  if (NAME.test(wanted)) return { problem: 'A name is one word, without spaces, semicolons, quotes or square brackets.' };
  if (aquifersOf(model).some((one) => one !== aquifer && same(one.name, wanted))) return { problem: `Another aquifer is called ${wanted} already.` };
  const renamed = changeRows(doc, 'AQUIFERS', (row) => (same(row[0], aquifer.name) ? [wanted, ...row.slice(1)] : undefined));
  return changeRows(renamed, 'GROUNDWATER', (row) => (same(row[1], aquifer.name) ? [row[0] as string, wanted, ...row.slice(2)] : undefined));
}

// ---------------------------------------------------------------- the groundwater under a subcatchment

export interface Groundwater {
  row: Row;
  aquifer: string;
  node: string;
  /** What SWMM would stop at. */
  problem: string | null;
}
export const GROUNDWATER_FIELDS = ['aquifer', 'node', 'ground', 'a1', 'b1', 'a2', 'b2', 'a3', 'fixed', 'threshold', 'bottom', 'table', 'moisture'] as const;
export type GroundwaterField = typeof GROUNDWATER_FIELDS[number];
/** Where each field is on the line of a subcatchment, whose name is first. The last four may be left out, or be a star. */
const GROUNDWATER_AT = Object.fromEntries(GROUNDWATER_FIELDS.map((field, i) => [field, i + 1])) as Record<GroundwaterField, number>;
const OPTIONAL: readonly GroundwaterField[] = ['threshold', 'bottom', 'table', 'moisture'];
const NODES = ['junction', 'outfall', 'storage', 'divider'] as const;
const nodeNamed = (model: Model, name: string): string | undefined => namesOf(model, 'node').find((one) => same(one, name));

function groundwaterProblem(row: Row, model: Model): string | null {
  if (row.length < 11) return `Its groundwater line has ${count(row.length, 'word')}, and SWMM needs 11.`;
  const aquifer = aquiferNamed(model, row[1] as string);
  if (!aquifer) return `It sits on the aquifer ${row[1]}, which the model has not.`;
  if (nodeNamed(model, row[2] as string) === undefined) return `Its groundwater goes to ${row[2]}, which is no node of the model.`;
  const wrong = row.slice(3, 10).find((word) => numberOf(word) === null) ?? row.slice(10, 14).find((word) => !word.startsWith('*') && numberOf(word) === null);
  if (wrong !== undefined) return `Its groundwater line has ${wrong} where a number goes.`;
  // The water table at the start is its own, or the aquifer's where the line has a star or nothing.
  const own = row[12] !== undefined && !row[12].startsWith('*');
  const table = own ? row[12] as string : aquifer.row[11];
  if (numberOf(table) !== null && Number(row[3]) < Number(table)) return `Its ground, at ${row[3]}, is below the water table${own ? '' : ` of ${aquifer.name}`}, at ${table}.`;
  return null;
}

/** The groundwater of a subcatchment: the last line with its name, as SWMM has a later line take the place of an earlier one. */
export function groundwaterOf(model: Model, subcatchment: string): Groundwater | undefined {
  return once(model, `groundwater:${key(subcatchment)}`, () => {
    const row = rowsOf(model, 'GROUNDWATER').filter((one) => same(one[0], subcatchment)).at(-1);
    return row === undefined ? undefined : { row, aquifer: row[1] ?? '', node: row[2] ?? '', problem: groundwaterProblem(row, model) };
  });
}
/** A value of the line as it is, empty where the line has a star or nothing: the aquifer's own value counts there. */
export function groundwaterValue(groundwater: Groundwater, field: GroundwaterField): string {
  const word = groundwater.row[GROUNDWATER_AT[field]] ?? '';
  return OPTIONAL.includes(field) && word.startsWith('*') ? '' : word;
}
/** The formulas of [GWF] that take the place of the numbers, as the file has them. */
export const flowFormulas = (model: Model, subcatchment: string): { lateral: string | null; deep: string | null } => {
  const of = (word: string): string | null => rowsOf(model, 'GWF').filter((row) => same(row[0], subcatchment) && key(row[1] ?? '').startsWith(word)).at(-1)?.slice(2).join(' ') ?? null;
  return { lateral: of('LAT'), deep: of('DEEP') };
};

/** Sets one value of the groundwater of a subcatchment. Picking an aquifer where there was none writes the line, and picking none takes it out. */
export function setGroundwater(doc: Doc, subcatchment: string, field: GroundwaterField, typed: string): Outcome {
  const model = modelOf(doc);
  const id = rowOf(model, 'SUBCATCHMENTS', subcatchment)?.[0];
  if (id === undefined) return { problem: `The model has no subcatchment ${subcatchment}.` };
  const now = groundwaterOf(model, id);
  const wanted = typed.trim();
  const mine = (row: Row): boolean => same(row[0], id);
  if (field === 'aquifer' && wanted === '') return now ? replaceRows(doc, 'GROUNDWATER', mine, []) : doc;
  let words: string[];
  if (!now) {
    if (field !== 'aquifer') return { problem: `${id} sits on no aquifer yet.` };
    const aquifer = aquiferNamed(model, wanted);
    if (!aquifer) return { problem: `The model has no aquifer ${wanted}.` };
    // Its water goes where its runoff goes, if that is a node, and its ground is the rim of that node or just above the water table.
    const outlet = rowOf(model, 'SUBCATCHMENTS', id)?.[2] ?? '';
    const node = nodeNamed(model, outlet) ?? namesOf(model, 'node')[0];
    if (node === undefined) return { problem: 'Groundwater goes to a node, and the model has none yet.' };
    const kind = NODES.find((one) => rowOf(model, HOME[one], node) !== undefined);
    const home = kind === undefined ? undefined : rowOf(model, HOME[kind], node);
    const rim = (numberOf(home?.[1]) ?? 0) + (kind === 'outfall' ? 0 : numberOf(home?.[2]) ?? 0);
    const table = numberOf(aquifer.row[11]) ?? 0;
    const ground = Math.max(rim, table + (isMetric(model) ? 1 : 3));
    words = [id, aquifer.name, node, String(Number(ground.toFixed(2))), '0', '0', '0', '0', '0', '0', '*'];
  } else {
    words = [...now.row];
    const at = GROUNDWATER_AT[field];
    if (field === 'aquifer') {
      const aquifer = aquiferNamed(model, wanted);
      if (!aquifer) return { problem: `The model has no aquifer ${wanted}.` };
      words[at] = aquifer.name;
    } else if (field === 'node') {
      const node = nodeNamed(model, wanted);
      if (node === undefined) return { problem: `The model has no node ${wanted}.` };
      words[at] = node;
    } else if (OPTIONAL.includes(field) && wanted === '') {
      // A star for what is left to the aquifer, and no stars at the end of the line beyond the eleven words that SWMM needs.
      while (words.length <= at) words.push('*');
      words[at] = '*';
      while (words.length > 11 && (words.at(-1) as string).startsWith('*')) words.pop();
    } else {
      const read = typedNumber(typed);
      if ('problem' in read) return read;
      while (words.length <= at) words.push(words.length < 10 ? '0' : '*');
      words[at] = read.word;
    }
    if (words.length === now.row.length && words.every((word, i) => word === now.row[i])) return doc;
  }
  const next = replaceRows(doc, 'GROUNDWATER', mine, [words]);
  const problem = !now || now.problem === null ? groundwaterOf(modelOf(next), id)?.problem ?? null : null;
  return problem === null ? next : { problem };
}
