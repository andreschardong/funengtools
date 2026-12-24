// Snow: the snow packs of a model, the subcatchments that have one, and the air temperature that makes rain into snow.
// The lines are read as SWMM 5.2 reads them (snow.c, climate.c, subcatch.c), and what it would stop at is said in words.
import { isMetric, key, numberOf, rowsOf } from '../../compare/model';
import type { Model, Row } from '../../compare/model';
import { count, list } from '../../compare/words';
import { addRows, changeRows, modelOf, once, replaceRows } from './doc';
import type { Doc } from './doc';
import { seriesFor } from './named';
import { namesOf, rowOf } from './objects';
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

// ---------------------------------------------------------------- snow packs

/** The three kinds of ground that a pack lies on: the part of the paved ground that is plowed, the rest of it, and the open ground. */
export const SURFACES = ['PLOWABLE', 'IMPERVIOUS', 'PERVIOUS'] as const;
export type Surface = typeof SURFACES[number];
export const SURFACE_WORDS: Record<Surface, string> = { PLOWABLE: 'paved ground that is plowed', IMPERVIOUS: 'rest of the paved ground', PERVIOUS: 'open ground' };
/** What a line is about, by the beginning of its second word and in SWMM's own order: IMPERV is asked before PERV. */
function aboutOf(row: Row): Surface | 'REMOVAL' | null {
  const word = key(row[1] ?? '');
  return word.startsWith('PLOWABLE') ? 'PLOWABLE' : word.startsWith('IMPERV') ? 'IMPERVIOUS' : word.startsWith('PERV') ? 'PERVIOUS' : word.startsWith('REMOVAL') ? 'REMOVAL' : null;
}

export const SNOW_FIELDS = ['least', 'most', 'base', 'holds', 'depth', 'water', 'extra'] as const;
/** The numbers of a surface, in the order of its line: least and most melt for each degree, the temperature that melting starts above, the free water that the snow holds, snow and free water at the start, and the part that is plowed or the depth that covers all of the ground. */
export type SnowField = typeof SNOW_FIELDS[number];
export const REMOVAL_FIELDS = ['starts', 'out', 'toImpervious', 'toPervious', 'melts', 'toOther', 'other'] as const;
/** The numbers of plowing: the depth that it starts at, then where the snow goes as parts of it, and the subcatchment that gets the last part. */
export type RemovalField = typeof REMOVAL_FIELDS[number];

export interface Snowpack {
  name: string;
  /** The line of each surface: a later one takes the place of an earlier one. */
  surfaces: ReadonlyMap<Surface, Row>;
  removal: Row | null;
  /** What SWMM would stop at. */
  problem: string | null;
  /** What SWMM runs with and should not: see `hazardOf`. */
  hazard: string | null;
}

/**
 * SWMM (snow.c, snow_plowSnow) sends a part of the plowed snow to "another subcatchment" without asking whether the line
 * names one: with none it reads the subcatchment before the first, which is memory that belongs to something else.
 */
function hazardOf(removal: Row | null): string | null {
  return removal && removal.length < 9 && Number(removal[7]) > 0 ? `A part of its plowed snow, ${removal[7]}, goes to another subcatchment, and it names none. SWMM does not stop at that: it reads memory that is not a subcatchment.` : null;
}

function packProblem(rows: readonly Row[], model: Model): string | null {
  const surfaces = new Map<Surface, Row>();
  let removal: Row | null = null;
  for (const row of rows) {
    if (row.length < 8) return `A line of it has ${count(row.length, 'word')}, and SWMM needs ${aboutOf(row) === 'REMOVAL' ? 8 : 9}.`;
    const about = aboutOf(row);
    if (about === null) return `A line of it is about ${row[1]}, and SWMM knows PLOWABLE, IMPERVIOUS, PERVIOUS and REMOVAL.`;
    const numbers = about === 'REMOVAL' ? 6 : 7;
    if (row.length < numbers + 2) return `Its ${key(row[1] ?? '')} line has ${count(row.length, 'word')}, and SWMM needs ${numbers + 2}.`;
    const wrong = row.slice(2, numbers + 2).find((word) => numberOf(word) === null);
    if (wrong !== undefined) return `Its ${key(row[1] ?? '')} line has ${wrong} where a number goes.`;
    if (about === 'REMOVAL') {
      if (row.length >= 9 && !namesOf(model, 'subcatchment').some((name) => same(name, row[8] as string))) return `Its plowed snow goes to ${row[8]}, which is no subcatchment of the model.`;
      removal = row;
    } else surfaces.set(about, row);
  }
  // What SWMM checks once all is read (snow_validateSnowmelt): one error for all of it.
  for (const surface of SURFACES) {
    const row = surfaces.get(surface);
    if (!row) continue;
    if (Number(row[2]) > Number(row[3])) return `On the ${SURFACE_WORDS[surface]} its least melt, ${row[2]}, is above its most, ${row[3]}.`;
    if (Number(row[5]) < 0 || Number(row[5]) > 1) return `On the ${SURFACE_WORDS[surface]} the free water that the snow holds is ${row[5]}, and it is a part from 0 to 1.`;
  }
  const plowed = surfaces.get('PLOWABLE');
  if (plowed && (Number(plowed[8]) < 0 || Number(plowed[8]) > 1)) return `The part of the paved ground that is plowed is ${plowed[8]}, and it is from 0 to 1.`;
  if (removal) {
    const sum = removal.slice(3, 8).reduce((total, word) => total + Number(word), 0);
    if (sum > 1.01) return `The parts that its plowed snow goes to come to ${Number(sum.toFixed(3))}, more than all of it.`;
  }
  return null;
}

/** The snow packs of the model, in the order that the file first names them. */
export const snowpacksOf = (model: Model): readonly Snowpack[] => once(model, 'snowpacks', () => {
  const lines = new Map<string, { name: string; rows: Row[] }>();
  for (const row of rowsOf(model, 'SNOWPACKS')) {
    if (row[0] === undefined) continue;
    const found = lines.get(key(row[0])) ?? { name: row[0], rows: [] };
    found.rows.push(row);
    lines.set(key(row[0]), found);
  }
  return [...lines.values()].map(({ name, rows }) => {
    const surfaces = new Map<Surface, Row>();
    let removal: Row | null = null;
    for (const row of rows) {
      const about = aboutOf(row);
      if (about === 'REMOVAL') removal = row;
      else if (about !== null) surfaces.set(about, row);
    }
    return { name, surfaces, removal, problem: packProblem(rows, model), hazard: hazardOf(removal) };
  });
});
export const snowpackNamed = (model: Model, name: string): Snowpack | undefined => snowpacksOf(model).find((one) => same(one.name, name));
/** A number of a surface as its line has it, or 0 where the pack has no line for the surface: that is what SWMM takes. */
export const snowValue = (pack: Snowpack, surface: Surface, field: SnowField): string => pack.surfaces.get(surface)?.[SNOW_FIELDS.indexOf(field) + 2] ?? '0';
/** A number of the plowing as its line has it. The subcatchment is empty where none is named. */
export const removalValue = (pack: Snowpack, field: RemovalField): string => pack.removal?.[REMOVAL_FIELDS.indexOf(field) + 2] ?? (field === 'other' ? '' : '0');

/** The subcatchments that have a snow pack: the ninth word of their line. */
export const lyingOn = (model: Model, pack: string): string[] => rowsOf(model, 'SUBCATCHMENTS').filter((row) => same(row[8], pack)).map((row) => row[0] ?? '');
/** The snow pack of a subcatchment, or nothing. */
export const packOf = (model: Model, subcatchment: string): string => rowOf(model, 'SUBCATCHMENTS', subcatchment)?.[8] ?? '';

/** What SWMM stops at in the line of a subcatchment that names a pack: one that the model has not. */
export function packTrouble(model: Model, subcatchment: string): string | null {
  const named = packOf(model, subcatchment);
  return named !== '' && !snowpackNamed(model, named) ? `Its snow pack is ${named}, which the model has not.` : null;
}

/** A new pack on all three kinds of ground: melting starts at freezing, and nothing is plowed away. */
export function addSnowpack(doc: Doc): { doc: Doc; name: string } {
  const model = modelOf(doc);
  const taken = new Set(snowpacksOf(model).map((one) => key(one.name)));
  let n = taken.size + 1;
  while (taken.has(key(`Snow${n}`))) n += 1;
  const name = `Snow${n}`;
  // In millimetres an hour for each degree Celsius, or inches an hour for each degree Fahrenheit.
  const [least, most, base] = isMetric(model) ? ['0.05', '0.1', '0'] : ['0.001', '0.002', '32'];
  return { doc: addRows(doc, 'SNOWPACKS', SURFACES.map((surface) => [name, surface, least, most, base, '0.1', '0', '0', '0'])), name };
}

/** Puts the lines of a pack in place of those that it has, and refuses what makes a sound pack one that SWMM stops at. */
function write(doc: Doc, pack: Snowpack, about: Surface | 'REMOVAL', words: readonly string[]): Outcome {
  const mine = (row: Row): boolean => same(row[0], pack.name) && aboutOf(row) === about;
  const has = rowsOf(modelOf(doc), 'SNOWPACKS').some(mine);
  let first = true;
  // One line for each kind of ground: where the file has two, the later one counted, and it stays alone.
  const next = has ? changeRows(doc, 'SNOWPACKS', (row) => {
    if (!mine(row)) return undefined;
    const keep = first;
    first = false;
    return keep ? [...words] : null;
  }) : addRows(doc, 'SNOWPACKS', [[...words]]);
  const problem = pack.problem === null ? snowpackNamed(modelOf(next), pack.name)?.problem ?? null : null;
  return problem === null ? next : { problem };
}

export function setSnow(doc: Doc, name: string, surface: Surface, field: SnowField, typed: string): Outcome {
  const pack = snowpackNamed(modelOf(doc), name);
  if (!pack) return { problem: `The model has no snow pack ${name}.` };
  const read = typedNumber(typed);
  if ('problem' in read) return read;
  const now = pack.surfaces.get(surface);
  const words = now ? [...now] : [pack.name, surface, '0', '0', '0', '0', '0', '0', '0'];
  while (words.length < 9) words.push('0');
  const at = SNOW_FIELDS.indexOf(field) + 2;
  if (now && words[at] === read.word && words.length === now.length) return doc;
  words[at] = read.word;
  return write(doc, pack, surface, words);
}

export function setRemoval(doc: Doc, name: string, field: RemovalField, typed: string): Outcome {
  const model = modelOf(doc);
  const pack = snowpackNamed(model, name);
  if (!pack) return { problem: `The model has no snow pack ${name}.` };
  const words = pack.removal ? [...pack.removal] : [pack.name, 'REMOVAL', '0', '0', '0', '0', '0', '0'];
  while (words.length < 8) words.push('0');
  if (field === 'other') {
    const wanted = typed.trim();
    if (wanted === '') {
      if (Number(words[7]) > 0) return { problem: `A part of the plowed snow, ${words[7]}, goes there. Set that part to 0 first.` };
      words.length = 8;
    } else {
      const found = namesOf(model, 'subcatchment').find((one) => same(one, wanted));
      if (found === undefined) return { problem: `The model has no subcatchment ${wanted}.` };
      words[8] = found;
    }
  } else {
    const read = typedNumber(typed);
    if ('problem' in read) return read;
    if (Number(read.word) < 0) return { problem: 'It cannot be below 0.' };
    if (field === 'toOther' && Number(read.word) > 0 && words.length < 9) return { problem: 'Say first which subcatchment gets it.' };
    words[REMOVAL_FIELDS.indexOf(field) + 2] = read.word;
  }
  if (pack.removal && words.length === pack.removal.length && words.every((word, i) => word === pack.removal?.[i])) return doc;
  return write(doc, pack, 'REMOVAL', words);
}

export function removeSnowpack(doc: Doc, name: string): Outcome {
  const model = modelOf(doc);
  const pack = snowpackNamed(model, name);
  if (!pack) return doc;
  const on = lyingOn(model, pack.name);
  if (on.length > 0) return { problem: `${pack.name} lies on ${list(on.slice(0, 3))}${on.length > 3 ? ` and ${on.length - 3} more` : ''}. Take it off ${on.length === 1 ? 'that' : 'those'} first, in the form of the subcatchment.` };
  return changeRows(doc, 'SNOWPACKS', (row) => (same(row[0], pack.name) ? null : undefined));
}

export function renameSnowpack(doc: Doc, name: string, typed: string): Outcome {
  const model = modelOf(doc);
  const pack = snowpackNamed(model, name);
  const wanted = typed.trim();
  if (!pack) return { problem: `The model has no snow pack ${name}.` };
  if (wanted === pack.name) return doc;
  if (wanted === '') return { problem: 'A snow pack needs a name.' };
  if (NAME.test(wanted)) return { problem: 'A name is one word, without spaces, semicolons, quotes or square brackets.' };
  if (snowpacksOf(model).some((one) => one !== pack && same(one.name, wanted))) return { problem: `Another snow pack is called ${wanted} already.` };
  const renamed = changeRows(doc, 'SNOWPACKS', (row) => (same(row[0], pack.name) ? [wanted, ...row.slice(1)] : undefined));
  return changeRows(renamed, 'SUBCATCHMENTS', (row) => (same(row[8], pack.name) ? [...row.slice(0, 8), wanted, ...row.slice(9)] : undefined));
}

/** Gives a subcatchment a snow pack, or none. */
export function setPack(doc: Doc, subcatchment: string, typed: string): Outcome {
  const model = modelOf(doc);
  const row = rowOf(model, 'SUBCATCHMENTS', subcatchment);
  if (!row) return { problem: `The model has no subcatchment ${subcatchment}.` };
  const wanted = typed.trim();
  if (wanted === '') return row.length > 8 ? replaceRows(doc, 'SUBCATCHMENTS', (one) => one === row, [row.slice(0, 8)]) : doc;
  const pack = snowpackNamed(model, wanted);
  if (!pack) return { problem: `The model has no snow pack ${wanted}.` };
  if (row[8] === pack.name) return doc;
  if (row.length < 8) return { problem: `The line of ${row[0]} has ${count(row.length, 'word')}, and a snow pack is its ninth.` };
  return replaceRows(doc, 'SUBCATCHMENTS', (one) => one === row, [[...row.slice(0, 8), pack.name]]);
}

// ---------------------------------------------------------------- the air

export const MELT_FIELDS = ['divide', 'weight', 'ratio', 'elevation', 'latitude', 'correction'] as const;
/** The six numbers of the SNOWMELT line: the temperature that rain is snow below, how much yesterday's cold counts, how fast a cold pack warms, the height above the sea, the latitude, and minutes between the clock and the sun. */
export type MeltField = typeof MELT_FIELDS[number];
/** What SWMM takes where the file has no SNOWMELT line (project.c): snow below 34 °F, which is 1.11 °C, then 0.5 and 0.6, sea level, 40 degrees north. */
const MELT_DEFAULTS: Record<'metric' | 'us', readonly string[]> = { metric: ['1.11', '0.5', '0.6', '0', '40', '0'], us: ['34', '0.5', '0.6', '0', '40', '0'] };

export interface Air {
  /** Where the air temperature comes from: a time series, a climate file, or nowhere, and then it is 70 °F all through. */
  source: 'series' | 'file' | 'none';
  /** The name of the series or of the file. */
  name: string;
  /** The SNOWMELT line, or nothing where SWMM takes its own numbers. */
  melt: Row | null;
  /** What SWMM would stop at. */
  problem: string | null;
}
const begins = (row: Row, word: string): boolean => key(row[0] ?? '').startsWith(word);

function meltProblem(row: Row): string | null {
  if (row.length < 7) return `The SNOWMELT line has ${count(row.length, 'word')}, and SWMM needs 7.`;
  const wrong = row.slice(1, 7).find((word) => numberOf(word) === null);
  if (wrong !== undefined) return `The SNOWMELT line has ${wrong} where a number goes.`;
  const [weight, ratio, latitude] = [Number(row[2]), Number(row[3]), Number(row[5])];
  if (weight < 0 || weight > 1) return `How much the cold of the days before counts is ${row[2]}, and it is from 0 to 1.`;
  if (ratio < 0 || ratio > 1) return `How fast a cold pack warms is ${row[3]}, and it is from 0 to 1.`;
  if (latitude <= -89.99 || latitude >= 89.99) return `The latitude is ${row[5]}, and it is between -90 and 90.`;
  return null;
}

/** The air of the model as [TEMPERATURE] has it. Of two lines that say where the temperature comes from, the later counts. */
export const airOf = (model: Model): Air => once(model, 'air', () => {
  const rows = rowsOf(model, 'TEMPERATURE');
  const from = rows.filter((row) => begins(row, 'TIMESERIES') || begins(row, 'FILE')).at(-1);
  const melt = rows.filter((row) => begins(row, 'SNOWMELT')).at(-1) ?? null;
  const source = from === undefined ? 'none' : begins(from, 'TIMESERIES') ? 'series' : 'file';
  const missing = source === 'series' && !rowsOf(model, 'TIMESERIES').some((row) => same(row[0], from?.[1] ?? ''));
  return {
    source, name: from?.[1] ?? '', melt,
    problem: from !== undefined && from.length < 2 ? 'The line of the air temperature names nothing.' : missing ? `The air temperature follows the time series ${from?.[1]}, which the model has not.` : melt ? meltProblem(melt) : null,
  };
});
/** A number of the snow melt as the file has it, or as SWMM takes it where the file says nothing. */
export const meltValue = (model: Model, field: MeltField): string => airOf(model).melt?.[MELT_FIELDS.indexOf(field) + 1] ?? (MELT_DEFAULTS[isMetric(model) ? 'metric' : 'us'][MELT_FIELDS.indexOf(field)] as string);

/** Has the air temperature follow a time series, or none. A climate file is kept as the file has it. */
export function setAirSeries(doc: Doc, typed: string): Outcome {
  const model = modelOf(doc);
  const air = airOf(model);
  const wanted = typed.trim();
  if (air.source === 'file') return { problem: 'The file takes the temperature from a climate file, and that is kept.' };
  const mine = (row: Row): boolean => begins(row, 'TIMESERIES');
  if (wanted === '') return air.source === 'none' ? doc : changeRows(doc, 'TEMPERATURE', (row) => (mine(row) ? null : undefined));
  if (same(air.name, wanted)) return doc;
  const series = seriesFor(doc, 'other').find((one) => same(one, wanted));
  if (series === undefined) return { problem: rowsOf(model, 'TIMESERIES').some((row) => same(row[0], wanted)) ? `${wanted} is the series of a rain gauge, and SWMM stops when anything else uses that.` : `The model has no time series ${wanted}.` };
  return air.source === 'series' ? changeRows(doc, 'TEMPERATURE', (row) => (mine(row) ? [row[0] as string, series, ...row.slice(2)] : undefined)) : addRows(doc, 'TEMPERATURE', [['TIMESERIES', series]]);
}

/** Sets one number of the snow melt, and writes the line with SWMM's own numbers where the file had none. */
export function setMelt(doc: Doc, field: MeltField, typed: string): Outcome {
  const model = modelOf(doc);
  const air = airOf(model);
  const read = typedNumber(typed);
  if ('problem' in read) return read;
  const at = MELT_FIELDS.indexOf(field) + 1;
  if (meltValue(model, field) === read.word) return doc;
  const words = air.melt ? [...air.melt] : ['SNOWMELT', ...MELT_DEFAULTS[isMetric(model) ? 'metric' : 'us']];
  while (words.length < 7) words.push('0');
  words[at] = read.word;
  const sound = air.melt === null || meltProblem(air.melt) === null;
  const problem = sound ? meltProblem(words) : null;
  if (problem !== null) return { problem };
  return air.melt ? changeRows(doc, 'TEMPERATURE', (row) => (row === air.melt ? words : undefined)) : addRows(doc, 'TEMPERATURE', [words]);
}
