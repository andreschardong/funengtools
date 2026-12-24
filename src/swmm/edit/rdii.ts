// Rain that finds its way into a sewer through joints, cracks and wrong connections, which SWMM calls RDII. A unit
// hydrograph is the rain gauge that it answers to and up to three answers to that rain, a short one, a medium one and a
// long one, each a triangle: the share of the rain that it brings (R), the hours to its peak (T) and how many times
// longer it falls than it rises (K). A node takes water by one, from the rain on an area. The lines are read as SWMM
// 5.2 reads them (rdii.c), and what it would stop at is said in words.
import { key, numberOf, rowsOf } from '../../compare/model';
import type { Model, Row } from '../../compare/model';
import { count, list } from '../../compare/words';
import { changeRows, modelOf, once, replaceRows } from './doc';
import type { Doc } from './doc';
import { namesOf, optionText } from './objects';
import { plain } from './tables';
import type { Outcome } from './tables';

const same = (a: string | undefined, b: string): boolean => key(a ?? '') === key(b);
const begins = (word: string | undefined, start: string): boolean => key(word ?? '').startsWith(start);
const NAME = /[\s;"[\]]/;
/** A number that is typed, as the file gets it. */
function typedNumber(typed: string): { word: string } | { problem: string } {
  const word = plain(typed.trim());
  if (word === '') return { problem: 'It needs a number.' };
  return numberOf(word) === null ? { problem: `${word} is not a number.` } : { word };
}

// ---------------------------------------------------------------- unit hydrographs

export const RESPONSES = ['short', 'medium', 'long'] as const;
export type Response = 0 | 1 | 2;
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;
/** The words that the file gets: SWMM reads the first three letters of a month, and takes capitals as it finds them. */
const MONTH_WORDS = MONTH_NAMES.map((name) => name.slice(0, 3));
const RESPONSE_WORDS = ['Short', 'Medium', 'Long'] as const;
export const SHAPE_FIELDS = ['r', 't', 'k', 'dmax', 'drec', 'd0'] as const;
export type ShapeField = typeof SHAPE_FIELDS[number];
/** One response as the file has it: R, T and K, then the rain that is lost before any comes in: at most, back in a day, lost at the start. */
export type Shape = readonly [string, string, string, string, string, string];
export type Shapes = readonly [Shape | null, Shape | null, Shape | null];

export interface Hydrograph {
  name: string;
  /** The rain gauge that it answers to. Empty where no line says: SWMM takes the first gauge of the model then. */
  gauge: string;
  /** The responses of every month that has none of its own: short, medium and long. Nothing where no line gives one. */
  all: Shapes;
  /** The months that have a response of their own, 0 for January, and which of the three. */
  own: ReadonlyMap<number, Shapes>;
  /** What SWMM would stop at. */
  problem: string | null;
  /** What SWMM stops at once a node takes water by a unit hydrograph, whether one does now or not. */
  fault: string | null;
  /** Responses that bring a share of the rain and have no time to their peak: SWMM leaves them out without a word. */
  idle: string | null;
}

/** Whether SWMM works rain into inflow at all: a node takes some, the model does not say to leave it, and no file gives it ready made. */
export const leaksCount = (model: Model): boolean => once(model, 'rdii:counts', () => rowsOf(model, 'RDII').length > 0
  && !begins(optionText(model, 'IGNORE_RDII'), 'YES')
  && !rowsOf(model, 'FILES').some((row) => begins(row[0], 'USE') && begins(row[1], 'RDII')));

const monthOf = (word: string): number => MONTH_WORDS.findIndex((month) => key(word.slice(0, 3)) === key(month));
const responseOf = (word: string): number => ['SHORT', 'MEDIUM', 'LONG'].findIndex((type) => begins(word, type));
const where = (month: number | null): string => (month === null ? '' : ` in ${MONTH_NAMES[month]}`);

/** What the lines of one unit hydrograph say, read in their order: a later line takes the place of an earlier one. */
function read(name: string, rows: readonly Row[], model: Model): Hydrograph {
  let gauge = '';
  let problem: string | null = null;
  const all: [Shape | null, Shape | null, Shape | null] = [null, null, null];
  const own = new Map<number, [Shape | null, Shape | null, Shape | null]>();
  const stop = (words: string): void => {
    problem ??= words;
  };
  const put = (month: number, k: number, shape: Shape): void => {
    if (month >= 0) {
      const three = own.get(month) ?? [null, null, null];
      three[k] = shape;
      own.set(month, three);
      return;
    }
    // A line for all months is a line for each of them: what a month had of its own before it is gone.
    all[k] = shape;
    for (const [m, three] of own) {
      three[k] = null;
      if (three.every((one) => one === null)) own.delete(m);
    }
  };
  for (const row of rows) {
    if (row.length === 2) {
      gauge = row[1] as string;
      if (!namesOf(model, 'gage').some((one) => same(one, gauge))) stop(`It answers to the rain gauge ${gauge}, which the model has not.`);
      continue;
    }
    if (row.length < 6) {
      stop(`One of its lines has ${count(row.length, 'word')}, and SWMM needs 6.`);
      continue;
    }
    const month = monthOf(row[1] as string);
    if (month < 0 && !begins(row[1], 'ALL')) {
      stop(`One of its lines has ${row[1]} where a month or ALL goes.`);
      continue;
    }
    const k = responseOf(row[2] as string);
    const numbers = (from: number, to: number): string | undefined => row.slice(from, to).find((word) => numberOf(word) === null);
    if (k < 0) {
      // The way an older SWMM wrote them: the three responses on one line, and one loss at the start for all three.
      if (row.length < 11) {
        stop(`One of its lines has ${count(row.length, 'word')}. With no SHORT, MEDIUM or LONG as its third word, SWMM needs 11.`);
        continue;
      }
      const wrong = numbers(2, 14);
      if (wrong !== undefined) {
        stop(`One of its lines has ${wrong} where a number goes.`);
        continue;
      }
      const lost = [row[11] ?? '0', row[12] ?? '0', row[13] ?? '0'] as const;
      for (const i of [0, 1, 2]) put(month, i, [row[2 + 3 * i] as string, row[3 + 3 * i] as string, row[4 + 3 * i] as string, ...lost]);
      continue;
    }
    const wrong = numbers(3, 9);
    if (wrong !== undefined) {
      stop(`One of its lines has ${wrong} where a number goes.`);
      continue;
    }
    put(month, k, [row[3] as string, row[4] as string, row[5] as string, row[6] ?? '0', row[7] ?? '0', row[8] ?? '0']);
  }
  const made = { name, gauge, all, own };
  const fault = faultOf(made, model);
  return { ...made, problem: problem ?? (leaksCount(model) ? fault : null), fault, idle: idleOf(made) };
}

/** The response of a month as SWMM has it: the month's own, or the one of all months. */
export const shapeOf = (hydrograph: Pick<Hydrograph, 'all' | 'own'>, month: number | null, k: Response): Shape | null => (month === null ? null : hydrograph.own.get(month)?.[k]) ?? hydrograph.all[k];

/** The seconds to the peak and to the end of a response, as SWMM cuts them to whole seconds. No end is no response. */
const timesOf = (shape: Shape): { peak: number; base: number } => {
  const [t, k] = [Number(shape[1]), Number(shape[2])];
  return { peak: Math.trunc(t * 3600), base: Math.trunc(t * (1 + k) * 3600) };
};

/** What SWMM checks before it works rain into inflow (validateRdii), in its own order, a month at a time. */
function faultOf(hydrograph: Pick<Hydrograph, 'gauge' | 'all' | 'own'>, model: Model): string | null {
  if (hydrograph.gauge === '' && namesOf(model, 'gage').length === 0) return 'No line gives it a rain gauge, and the model has none.';
  // The months that differ from one another are the ones with numbers of their own, and one for all the rest.
  const months: (number | null)[] = [...[...hydrograph.own.keys()].sort((a, b) => a - b), ...(hydrograph.own.size < 12 ? [null] : [])];
  for (const month of months) {
    let sum = 0;
    for (const k of [0, 1, 2] as const) {
      const shape = shapeOf(hydrograph, month, k);
      if (!shape || timesOf(shape).base === 0) continue;
      if (timesOf(shape).peak < 0) return `The time to the peak of its ${RESPONSES[k]} response is below 0${where(month)}.`;
      if (Number(shape[0]) < 0) return `Its ${RESPONSES[k]} response brings a share of the rain below 0${where(month)}.`;
      sum += Number(shape[0]);
    }
    if (sum > 1.01) return `Its responses bring ${Number(sum.toFixed(4))} of the rain between them${where(month)}, and SWMM stops above 1.01.`;
  }
  return null;
}

function idleOf(hydrograph: Pick<Hydrograph, 'all' | 'own'>): string | null {
  const found: string[] = [];
  const months: (number | null)[] = [null, ...[...hydrograph.own.keys()].sort((a, b) => a - b)];
  for (const month of months) {
    for (const k of [0, 1, 2] as const) {
      const shape = month === null ? hydrograph.all[k] : hydrograph.own.get(month)?.[k] ?? null;
      if (shape && Number(shape[0]) !== 0 && timesOf(shape).base === 0) found.push(`the ${RESPONSES[k]} one${where(month)}`);
    }
  }
  return found.length === 0 ? null : `SWMM leaves out ${list(found.slice(0, 3))}${found.length > 3 ? ` and ${found.length - 3} more` : ''}: a response with no time to its peak is no response.`;
}

/** The unit hydrographs of the model, in the order in which the file first names them. */
export const hydrographsOf = (model: Model): readonly Hydrograph[] => once(model, 'hydrographs', () => {
  const lines = new Map<string, { name: string; rows: Row[] }>();
  for (const row of rowsOf(model, 'HYDROGRAPHS')) {
    if (row[0] === undefined) continue;
    const one = lines.get(key(row[0])) ?? { name: row[0], rows: [] };
    one.rows.push(row);
    lines.set(key(row[0]), one);
  }
  return [...lines.values()].map(({ name, rows }) => read(name, rows, model));
});
export const hydrographNamed = (model: Model, name: string): Hydrograph | undefined => hydrographsOf(model).find((one) => same(one.name, name));
/** A number of a response as its line has it, or nothing where there is no such response. */
export const shapeValue = (hydrograph: Hydrograph, month: number | null, k: Response, field: ShapeField): string => shapeOf(hydrograph, month, k)?.[SHAPE_FIELDS.indexOf(field)] ?? '';
/** The share of the rain that the responses of a month bring between them: the ones that SWMM counts. */
export function shareOf(hydrograph: Hydrograph, month: number | null): number {
  return ([0, 1, 2] as const).reduce<number>((sum, k) => {
    const shape = shapeOf(hydrograph, month, k);
    return shape && timesOf(shape).base !== 0 ? sum + (Number(shape[0]) || 0) : sum;
  }, 0);
}
/** The hours after the rain at which a response ends: T × (1 + K). Nothing where it has no time to its peak. */
export function endOf(hydrograph: Hydrograph, month: number | null, k: Response): number | null {
  const shape = shapeOf(hydrograph, month, k);
  if (!shape) return null;
  const hours = Number(shape[1]) * (1 + Number(shape[2]));
  return Number.isFinite(hours) && hours > 0 ? hours : null;
}

const mine = (name: string) => (row: Row): boolean => same(row[0], name);
/** The lines of a unit hydrograph as the page writes them: its gauge, then all months, then the months with their own. */
function linesOf({ name, gauge, all, own }: Pick<Hydrograph, 'name' | 'gauge' | 'all' | 'own'>): string[][] {
  // The three of the loss are left out where there is none, as a file without them has it.
  const words = (shape: Shape): string[] => (shape.slice(3).every((word) => numberOf(word) === 0) ? shape.slice(0, 3) : [...shape]);
  const rows: string[][] = gauge === '' ? [] : [[name, gauge]];
  all.forEach((shape, k) => shape && rows.push([name, 'All', RESPONSE_WORDS[k] as string, ...words(shape)]));
  for (const month of [...own.keys()].sort((a, b) => a - b)) {
    (own.get(month) as Shapes).forEach((shape, k) => shape && rows.push([name, MONTH_WORDS[month] as string, RESPONSE_WORDS[k] as string, ...words(shape)]));
  }
  return rows;
}

/** The lines of a changed unit hydrograph in place of the ones it had, unless SWMM would now stop at what it ran before. */
function rewritten(doc: Doc, before: Hydrograph, after: Pick<Hydrograph, 'name' | 'gauge' | 'all' | 'own'>): Outcome {
  const lines = linesOf(after);
  // A unit hydrograph is its lines: with none left it would be gone, and the nodes that take water by it with it.
  if (lines.length === 0) return { problem: 'That would leave nothing of it. Remove it instead.' };
  const next = replaceRows(doc, 'HYDROGRAPHS', mine(before.name), lines);
  const fault = before.fault === null ? hydrographNamed(modelOf(next), before.name)?.fault ?? null : null;
  return fault === null ? next : { problem: fault };
}

/** A new unit hydrograph on the first rain gauge of the model, with three responses of one hundredth of the rain each. */
export function addHydrograph(doc: Doc): { doc: Doc; name: string } | { problem: string } {
  const model = modelOf(doc);
  const gauge = namesOf(model, 'gage')[0];
  if (gauge === undefined) return { problem: 'A unit hydrograph answers to the rain of a gauge, and the model has none yet. Put a rain gauge on the map first.' };
  const taken = new Set(hydrographsOf(model).map((one) => key(one.name)));
  let n = taken.size + 1;
  while (taken.has(key(`UH${n}`))) n += 1;
  const name = `UH${n}`;
  const rows = [[name, gauge], [name, 'All', 'Short', '0.01', '1', '2'], [name, 'All', 'Medium', '0.01', '4', '2'], [name, 'All', 'Long', '0.01', '12', '3']];
  return { doc: replaceRows(doc, 'HYDROGRAPHS', mine(name), rows), name };
}

/** The rain gauge whose rain a unit hydrograph answers to. */
export function setHydrographGauge(doc: Doc, name: string, typed: string): Outcome {
  const model = modelOf(doc);
  const hydrograph = hydrographNamed(model, name);
  if (!hydrograph) return { problem: `The model has no unit hydrograph ${name}.` };
  const gauge = namesOf(model, 'gage').find((one) => same(one, typed.trim()));
  if (gauge === undefined) return { problem: `The model has no rain gauge ${typed.trim()}.` };
  if (gauge === hydrograph.gauge) return doc;
  // The line of the gauge is changed where there is one, and comes first where there is none. The other lines stay as they are.
  const rows = rowsOf(model, 'HYDROGRAPHS').filter(mine(hydrograph.name));
  return replaceRows(doc, 'HYDROGRAPHS', mine(hydrograph.name), rows.some((row) => row.length === 2)
    ? rows.map((row) => (row.length === 2 ? [row[0] as string, gauge] : row))
    : [[hydrograph.name, gauge], ...rows]);
}

/**
 * Sets one number of one response, for all months or for one month. A month that has no numbers of its own gets them
 * with the first one typed: the ones of all months, and the one that was typed. An empty share takes the response out:
 * for all months there is none then, and a month goes back to what all months have.
 */
export function setShape(doc: Doc, name: string, month: number | null, k: Response, field: ShapeField, typed: string): Outcome {
  const model = modelOf(doc);
  const hydrograph = hydrographNamed(model, name);
  if (!hydrograph) return { problem: `The model has no unit hydrograph ${name}.` };
  const at = SHAPE_FIELDS.indexOf(field);
  const here = month === null ? hydrograph.all[k] : hydrograph.own.get(month)?.[k] ?? null;
  const all: [Shape | null, Shape | null, Shape | null] = [...hydrograph.all];
  const own = new Map([...hydrograph.own].map(([m, three]) => [m, [...three] as [Shape | null, Shape | null, Shape | null]]));
  const put = (shape: Shape | null): void => {
    if (month === null) all[k] = shape;
    else {
      const three = own.get(month) ?? [null, null, null];
      three[k] = shape;
      if (three.every((one) => one === null)) own.delete(month);
      else own.set(month, three);
    }
  };
  if (typed.trim() === '' && field === 'r') {
    if (!here) return doc;
    put(null);
  } else {
    // The three of the loss are 0 where nothing is typed, as they are where a line leaves them out.
    const read = typed.trim() === '' && at >= 3 ? { word: '0' } : typedNumber(typed);
    if ('problem' in read) return read;
    if (at === 0 && Number(read.word) < 0) return { problem: 'A share of the rain is not below 0.' };
    if (at === 1 && Number(read.word) < 0) return { problem: 'A time to the peak is not below 0.' };
    if (at >= 3 && Number(read.word) < 0) return { problem: 'It is not below 0.' };
    // What the month has already, of its own or of all months, is no change.
    const shown = shapeOf(hydrograph, month, k);
    if (shown && shown[at] === read.word) return doc;
    const from = shown ?? (['0', '0', '0', '0', '0', '0'] as const);
    put(from.map((word, i) => (i === at ? read.word : word)) as unknown as Shape);
  }
  return rewritten(doc, hydrograph, { name: hydrograph.name, gauge: hydrograph.gauge, all, own });
}

/** Takes from a month the responses of its own: it has the ones of all months again. */
export function likeAllMonths(doc: Doc, name: string, month: number): Outcome {
  const hydrograph = hydrographNamed(modelOf(doc), name);
  if (!hydrograph) return { problem: `The model has no unit hydrograph ${name}.` };
  if (!hydrograph.own.has(month)) return doc;
  const own = new Map(hydrograph.own);
  own.delete(month);
  return rewritten(doc, hydrograph, { name: hydrograph.name, gauge: hydrograph.gauge, all: hydrograph.all, own });
}

// ---------------------------------------------------------------- the nodes that take water by one

export interface Leak {
  row: Row;
  hydrograph: string;
  /** The area whose rain it is, as the line has it. */
  area: string;
  /** What SWMM would stop at. */
  problem: string | null;
}

function leakProblem(row: Row, model: Model): string | null {
  if (row.length < 3) return `Its line for the rain that leaks in has ${count(row.length, 'word')}, and SWMM needs 3.`;
  if (!hydrographNamed(model, row[1] as string)) return `It takes water by the unit hydrograph ${row[1]}, which the model has not.`;
  const area = numberOf(row[2]);
  if (area === null) return `Its line for the rain that leaks in has ${row[2]} where the area goes.`;
  return area < 0 ? 'The area whose rain leaks in is below 0.' : null;
}

/** The rain that leaks in at a node: the last line with its name, as SWMM has a later line take the place of an earlier one. */
export function leakOf(model: Model, node: string): Leak | undefined {
  return once(model, `leak:${key(node)}`, () => {
    const row = rowsOf(model, 'RDII').filter((one) => same(one[0], node)).at(-1);
    return row === undefined ? undefined : { row, hydrograph: row[1] ?? '', area: row[2] ?? '', problem: leakProblem(row, model) };
  });
}
/** The nodes that take water by a unit hydrograph. */
export const takersOf = (model: Model, name: string): string[] => namesOf(model, 'node').filter((node) => same(leakOf(model, node)?.hydrograph, name));
/** Lines of [RDII] for a node that the model has not: SWMM stops at the first. */
export const strayLeaks = (model: Model): string[] => {
  const nodes = new Set(namesOf(model, 'node').map(key));
  return [...new Set(rowsOf(model, 'RDII').map((row) => row[0] ?? '').filter((node) => !nodes.has(key(node))))];
};

/** Sets what leaks in at a node. Picking a unit hydrograph where there was none writes the line, and picking none takes it out. */
export function setLeak(doc: Doc, node: string, field: 'hydrograph' | 'area', typed: string): Outcome {
  const model = modelOf(doc);
  const id = namesOf(model, 'node').find((one) => same(one, node));
  if (id === undefined) return { problem: `The model has no node ${node}.` };
  const now = leakOf(model, id);
  const wanted = typed.trim();
  if (field === 'hydrograph') {
    if (wanted === '') return now ? changeRows(doc, 'RDII', (row) => (mine(id)(row) ? null : undefined)) : doc;
    const hydrograph = hydrographNamed(model, wanted);
    if (!hydrograph) return { problem: `The model has no unit hydrograph ${wanted}.` };
    if (now && now.hydrograph === hydrograph.name) return doc;
    // An area of 0 brings nothing: the field under this one is where it is typed.
    const next = replaceRows(doc, 'RDII', mine(id), [[id, hydrograph.name, now && numberOf(now.area) !== null ? now.area : '0']]);
    // With the first node that takes water, SWMM checks every unit hydrograph of the model, used or not.
    const stops = hydrographsOf(modelOf(next)).find((one) => one.problem !== null && hydrographNamed(model, one.name)?.problem === null);
    return stops ? { problem: `SWMM would stop at the unit hydrograph ${stops.name} then. ${stops.problem}` } : next;
  }
  if (!now) return { problem: `${id} takes water by no unit hydrograph yet.` };
  const read = typedNumber(typed);
  if ('problem' in read) return read;
  if (Number(read.word) < 0) return { problem: 'An area is not below 0.' };
  if (read.word === now.area) return doc;
  return replaceRows(doc, 'RDII', mine(id), [[id, now.hydrograph, read.word]]);
}

// ---------------------------------------------------------------- names

export function removeHydrograph(doc: Doc, name: string): Outcome {
  const model = modelOf(doc);
  const hydrograph = hydrographNamed(model, name);
  if (!hydrograph) return doc;
  const takers = takersOf(model, hydrograph.name);
  if (takers.length > 0) return { problem: `${list(takers.slice(0, 3))}${takers.length > 3 ? ` and ${takers.length - 3} more` : ''} ${takers.length === 1 ? 'takes' : 'take'} water by ${hydrograph.name}. Take ${takers.length === 1 ? 'it' : 'them'} off it first, in the form of the node.` };
  return changeRows(doc, 'HYDROGRAPHS', (row) => (mine(hydrograph.name)(row) ? null : undefined));
}

export function renameHydrograph(doc: Doc, name: string, typed: string): Outcome {
  const model = modelOf(doc);
  const hydrograph = hydrographNamed(model, name);
  const wanted = typed.trim();
  if (!hydrograph) return { problem: `The model has no unit hydrograph ${name}.` };
  if (wanted === hydrograph.name) return doc;
  if (wanted === '') return { problem: 'A unit hydrograph needs a name.' };
  if (NAME.test(wanted)) return { problem: 'A name is one word, without spaces, semicolons, quotes or square brackets.' };
  if (hydrographsOf(model).some((one) => one !== hydrograph && same(one.name, wanted))) return { problem: `Another unit hydrograph is called ${wanted} already.` };
  const renamed = changeRows(doc, 'HYDROGRAPHS', (row) => (mine(hydrograph.name)(row) ? [wanted, ...row.slice(1)] : undefined));
  return changeRows(renamed, 'RDII', (row) => (same(row[1], hydrograph.name) ? [row[0] as string, wanted, ...row.slice(2)] : undefined));
}
