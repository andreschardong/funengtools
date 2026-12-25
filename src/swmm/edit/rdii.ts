// Rain that finds its way into a sewer through joints, cracks and wrong connections, which SWMM calls RDII. A unit
// hydrograph is the rain gauge that it answers to and up to three answers to that rain, a short one, a medium one and a
// long one, each a triangle: the share of the rain that it brings (R), the hours to its peak (T) and how many times
// longer it falls than it rises (K). A node takes water by one, from the rain on an area. The lines are read as SWMM
// 5.2 reads them (rdii.c), and what it would stop at is said in words. A change is made on the line that it is about, and
// the other lines of the file stay as their author wrote them.
import { key, numberOf, rowsOf } from '../../compare/model';
import type { Model, Row } from '../../compare/model';
import { count, list } from '../../compare/words';
import { addRows, below, changeRows, modelOf, once, rowsNamed, swapRows } from './doc';
import type { Doc, Rows } from './doc';
import { newGaugeStop } from './gauges';
import { namesOf, optionText, usedGauges } from './objects';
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
const few = (names: readonly string[]): string => (names.length <= 3 ? list(names) : `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`);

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

/** What one line of a unit hydrograph says. */
interface Line {
  readonly row: Row;
  /** The rain gauge, on a line of two words. */
  readonly gauge: string | null;
  /** The month of its responses, 0 for January, or nothing for all months. */
  readonly month: number | null;
  /** Its response, or all three on a line as an older SWMM wrote it. None on the line of the gauge or on one that SWMM stops at. */
  readonly shapes: readonly (readonly [Response, Shape])[];
  /** What SWMM stops at when it reads the line. */
  readonly wrong: string | null;
}

export interface Hydrograph {
  name: string;
  /** The rain gauge that it answers to. Empty where no line says: SWMM takes the first gauge of the model then. */
  gauge: string;
  /** The responses of every month that has none of its own: short, medium and long. Nothing where no line gives one. */
  all: Shapes;
  /** The months that have a response of their own, 0 for January, and which of the three. */
  own: ReadonlyMap<number, Shapes>;
  /** Its lines in the order of the file. */
  lines: readonly Line[];
  /** What SWMM would stop at. */
  problem: string | null;
  /** What SWMM stops at once a node takes water by a unit hydrograph, whether one does now or not. */
  fault: string | null;
  /** Responses that bring a share of the rain, and that SWMM leaves out without a word: they have no time to their peak, or no end. */
  idle: string | null;
  /** Responses that fall for a time below 0, which SWMM breaks off before their peak without a word. */
  cut: string | null;
  /** Why SWMM does not have it answer to the rain of a gauge, where it does not. SWMM has no word for that either. */
  still: string | null;
}

/** Why SWMM works no rain into inflow in this model, whatever takes some, or nothing where it does. */
export const leaksLeftOut = (model: Model): string | null => once(model, 'rdii:out', () => {
  if (begins(optionText(model, 'IGNORE_RAINFALL'), 'YES')) return 'the options say to leave the rain out (IGNORE_RAINFALL)';
  if (begins(optionText(model, 'IGNORE_RDII'), 'YES')) return 'the options say to leave such inflow out (IGNORE_RDII)';
  // The last line for such a file counts, and none without the name of a file on it (iface_readFileParams).
  const file = rowsOf(model, 'FILES').findLast((row) => row.length >= 3 && begins(row[1], 'RDII'));
  return file && begins(file[0], 'USE') ? `such inflow comes from the file ${file[2]}, made earlier` : null;
});
/** Whether SWMM works rain into inflow at all: a node takes some, and nothing says to leave it out. */
export const leaksCount = (model: Model): boolean => rowsOf(model, 'RDII').length > 0 && leaksLeftOut(model) === null;

const monthOf = (word: string): number => MONTH_WORDS.findIndex((month) => key(word.slice(0, 3)) === key(month));
const responseOf = (word: string): number => ['SHORT', 'MEDIUM', 'LONG'].findIndex((type) => begins(word, type));
const where = (month: number | null): string => (month === null ? '' : ` in ${MONTH_NAMES[month]}`);

/** What SWMM takes from one line (rdii_readUnitHydParams). */
function readLine(row: Row): Line {
  const line = { row, gauge: null, month: null, shapes: [], wrong: null };
  const stops = (words: string): Line => ({ ...line, wrong: `One of its lines has ${words}` });
  if (row.length === 2) return { ...line, gauge: row[1] as string };
  if (row.length < 6) return stops(`${count(row.length, 'word')}, and SWMM needs 6.`);
  const month = monthOf(row[1] as string);
  if (month < 0 && !begins(row[1], 'ALL')) return stops(`${row[1]} where a month or ALL goes.`);
  const k = responseOf(row[2] as string);
  // The way an older SWMM wrote them: the three responses on one line, and one loss at the start for all three.
  const isOld = k < 0;
  if (isOld && row.length < 11) return stops(`${count(row.length, 'word')}. With no SHORT, MEDIUM or LONG as its third word, SWMM needs 11.`);
  const wrong = row.slice(isOld ? 2 : 3, isOld ? 14 : 9).find((word) => numberOf(word) === null);
  if (wrong !== undefined) return stops(`${wrong} where a number goes.`);
  const shape = (at: number, lost: number): Shape => [row[at] as string, row[at + 1] as string, row[at + 2] as string, row[lost] ?? '0', row[lost + 1] ?? '0', row[lost + 2] ?? '0'];
  return { ...line, month: month < 0 ? null : month, shapes: isOld ? ([0, 1, 2] as const).map((i) => [i, shape(2 + 3 * i, 11)] as const) : [[k as Response, shape(3, 6)]] };
}
/** Whether a line has a response, for whatever month. */
const has = ({ shapes }: Line, k: Response): boolean => shapes.some(([one]) => one === k);

/** What the lines of one unit hydrograph say, read in their order: a later line takes the place of an earlier one. */
function read(name: string, rows: readonly Row[], model: Model): Hydrograph {
  const lines = rows.map(readLine);
  const all: [Shape | null, Shape | null, Shape | null] = [null, null, null];
  const own = new Map<number, [Shape | null, Shape | null, Shape | null]>();
  for (const { month, shapes } of lines) {
    for (const [k, shape] of shapes) {
      if (month !== null) {
        const three = own.get(month) ?? [null, null, null];
        three[k] = shape;
        own.set(month, three);
        continue;
      }
      // A line for all months is a line for each of them: what a month had of its own before it is gone.
      all[k] = shape;
      for (const [m, three] of own) {
        three[k] = null;
        if (three.every((one) => one === null)) own.delete(m);
      }
    }
  }
  const gauges = namesOf(model, 'gage');
  const isGauge = (word: string): boolean => gauges.some((one) => same(one, word));
  const gauge = lines.findLast((line) => line.gauge !== null)?.gauge ?? '';
  const made = { name, gauge, all, own, lines };
  const wrong = lines.map((line) => line.wrong ?? (line.gauge === null || isGauge(line.gauge) ? null : `It answers to the rain gauge ${line.gauge}, which the model has not.`)).find((words) => words !== null) ?? null;
  const fault = faultOf(made);
  // SWMM moves on the rain of the gauges that something uses, and a unit hydrograph counts for that only with a line for
  // its gauge, below the gauge's own.
  const heard = gauge === '' ? gauges[0] : gauge;
  const still = heard === undefined ? 'No line says which rain gauge it answers to, and the model has none. SWMM runs all the same, and takes for the rain whatever stands in its memory there.'
    : !isGauge(heard) || usedGauges(model).has(key(heard)) ? null
    : `${gauge === '' ? `No line says which rain gauge it answers to. SWMM takes ${heard} then, the first of the model, and does not count that as a use of it`
      : `The file has the unit hydrographs above the rain gauges, and SWMM forgets at the line of ${heard} that one of them uses it`}: with nothing else that uses ${heard}, its rain stands still all through the run.`;
  return { ...made, problem: wrong ?? (leaksCount(model) ? fault : null), fault, idle: idleOf(made), cut: cutOf(made), still };
}

/** The response of a month as SWMM has it: the month's own, or the one of all months. */
export const shapeOf = (hydrograph: Pick<Hydrograph, 'all' | 'own'>, month: number | null, k: Response): Shape | null => (month === null ? null : hydrograph.own.get(month)?.[k]) ?? hydrograph.all[k];

/** Hours in seconds as SWMM keeps them: whole ones, and in 32 bits, where a time that is too long comes out far below 0. */
const inSeconds = (hours: number): number => (Math.abs(hours * 3600) < 2 ** 31 ? Math.trunc(hours * 3600) : -(2 ** 31));
/** The seconds to the peak and to the end of a response. No end is no response. */
const timesOf = (shape: Shape): { peak: number; base: number } => {
  const [t, k] = [Number(shape[1]), Number(shape[2])];
  return { peak: inSeconds(t), base: inSeconds(t * (1 + k)) };
};
/** The months that differ from one another: the ones with numbers of their own, and one for all the rest. */
const monthsOf = ({ own }: Pick<Hydrograph, 'own'>): (number | null)[] => [...[...own.keys()].sort((a, b) => a - b), ...(own.size < 12 ? [null] : [])];

/** What SWMM checks before it works rain into inflow (validateRdii), in its own order, a month at a time. */
function faultOf(hydrograph: Pick<Hydrograph, 'all' | 'own'>): string | null {
  for (const month of monthsOf(hydrograph)) {
    let sum = 0;
    for (const k of [0, 1, 2] as const) {
      const shape = shapeOf(hydrograph, month, k);
      if (!shape || timesOf(shape).base === 0) continue;
      if (timesOf(shape).peak < 0) return `The time to the peak of its ${RESPONSES[k]} response is ${Number(shape[1]) < 0 ? 'below 0' : 'longer than SWMM can count'}${where(month)}.`;
      if (Number(shape[0]) < 0) return `Its ${RESPONSES[k]} response brings a share of the rain below 0${where(month)}.`;
      sum += Number(shape[0]);
    }
    if (sum > 1.01) return `Its responses bring ${Number(sum.toFixed(4))} of the rain between them${where(month)}, and SWMM stops above 1.01.`;
  }
  return null;
}

/** The responses that bring a share of the rain and that a test picks, by name and month, all months first. */
function sharing({ all, own }: Pick<Hydrograph, 'all' | 'own'>, test: (shape: Shape) => boolean): string[] {
  const months: (number | null)[] = [null, ...[...own.keys()].sort((a, b) => a - b)];
  return months.flatMap((month) => ([0, 1, 2] as const).flatMap((k) => {
    const shape = month === null ? all[k] : own.get(month)?.[k] ?? null;
    return shape && Number(shape[0]) !== 0 && test(shape) ? [`the ${RESPONSES[k]} one${where(month)}`] : [];
  }));
}
const isCut = (shape: Shape): boolean => Number(shape[2]) < 0 && timesOf(shape).peak > 0 && timesOf(shape).base < timesOf(shape).peak;
/** Whether a response goes on for longer than SWMM can count: its end comes out before its start then, and it brings nothing. */
const isEndless = (shape: Shape): boolean => Number(shape[2]) >= 0 && timesOf(shape).peak >= 0 && timesOf(shape).base < 0;
function idleOf(hydrograph: Pick<Hydrograph, 'all' | 'own'>): string | null {
  const none = sharing(hydrograph, (shape) => timesOf(shape).base === 0 && !isCut(shape));
  const endless = sharing(hydrograph, isEndless);
  return [
    ...(none.length === 0 ? [] : [`SWMM leaves out ${few(none)}: a response with no time to its peak is no response.`]),
    ...(endless.length === 0 ? [] : [`SWMM leaves out ${few(endless)}: ${endless.length === 1 ? 'it goes' : 'they go'} on for longer than SWMM can count.`]),
  ].join(' ') || null;
}
function cutOf(hydrograph: Pick<Hydrograph, 'all' | 'own'>): string | null {
  const found = sharing(hydrograph, isCut);
  return found.length === 0 ? null : `A K below 0 breaks a response off before its peak, so ${few(found)} ${found.length === 1 ? 'brings less than its share' : 'bring less than their shares'}, or nothing.`;
}

/** The unit hydrographs of the model, in the order in which the file first names them. */
export const hydrographsOf = (model: Model): readonly Hydrograph[] => once(model, 'hydrographs', () => [...rowsNamed(model, 'HYDROGRAPHS').values()].map((rows) => read(rows[0]?.[0] as string, rows, model)));
const byName = (model: Model): ReadonlyMap<string, Hydrograph> => once(model, 'hydrographs:named', () => new Map(hydrographsOf(model).map((one) => [key(one.name), one])));
export const hydrographNamed = (model: Model, name: string): Hydrograph | undefined => byName(model).get(key(name));
/** A number of a response as its line has it, or nothing where there is no such response. */
export const shapeValue = (hydrograph: Hydrograph, month: number | null, k: Response, field: ShapeField): string => shapeOf(hydrograph, month, k)?.[SHAPE_FIELDS.indexOf(field)] ?? '';
/**
 * The step in seconds in which SWMM works a unit hydrograph out (getRainInterval in rdii.c): its wet step, or the shortest
 * rise or fall among the responses of all months where that is less.
 */
const stepOf = (hydrograph: Hydrograph, wetStep: number): number => monthsOf(hydrograph).reduce<number>((least, month) => ([0, 1, 2] as const).reduce<number>((step, k) => {
  const shape = shapeOf(hydrograph, month, k);
  const { peak, base } = shape ? timesOf(shape) : { peak: 0, base: 0 };
  return peak <= 0 ? step : Math.min(step, peak, base > peak ? base - peak : step);
}, least), wetStep);
/** So many steps add up to R, and nobody has to wait while they are counted. */
const MANY_STEPS = 10_000;
/**
 * The share of the rain that a response brings, added up as SWMM does it (getUnitHydConvol in rdii.c): from the height of
 * the triangle in the middle of each step. Over many steps that comes to R. Over a few it is more or less.
 */
function broughtBy(hydrograph: Hydrograph, month: number | null, k: Response, step: number): number {
  const shape = shapeOf(hydrograph, month, k);
  const { peak, base } = shape ? timesOf(shape) : { peak: 0, base: 0 };
  if (!shape || base <= 0) return 0;
  const said = Number(shape[0]) || 0;
  if (base > MANY_STEPS * step) return said * (base < peak ? base / peak : 1);
  // SWMM keeps as much of the rain as the longest of its months asks for, in whole steps.
  const steps = Math.max(...monthsOf(hydrograph).map((m) => {
    const other = shapeOf(hydrograph, m, k);
    return other ? Math.trunc(timesOf(other).base / step) : 0;
  }));
  let sum = 0;
  for (let i = 0; i < steps && (i + 0.5) * step < base; i += 1) {
    const t = (i + 0.5) * step;
    sum += Math.max(t <= peak ? t / peak : 1 - (t - peak) / (base - peak), 0);
  }
  return (said * sum * step * 2) / base;
}
/** What the responses of a month bring in between them, in a run with a wet step of so many seconds. */
export interface Brought {
  /** The share of the rain, as the steps of SWMM bring it. */
  share: number;
  /** The share that their R says, where that is more than a fiftieth off: a response is short beside the steps then. */
  said: number | null;
  /** The step in seconds in which SWMM adds the responses up. */
  step: number;
  /**
   * Whether that step does not go evenly into the wet step. SWMM looks at some of the steps and passes over others then,
   * and more or less comes in by when the rain falls, the most for a short burst of it.
   */
  uneven: boolean;
}
export function broughtIn(hydrograph: Hydrograph, month: number | null, wetStep: number): Brought {
  const step = stepOf(hydrograph, wetStep);
  const share = ([0, 1, 2] as const).reduce<number>((sum, k) => sum + broughtBy(hydrograph, month, k, step), 0);
  const shapes = ([0, 1, 2] as const).map((k) => shapeOf(hydrograph, month, k)).filter((shape) => shape !== null).filter((shape) => timesOf(shape).base > 0);
  const said = shapes.reduce((sum, shape) => sum + (Number(shape[0]) || 0), 0);
  // One that is broken off before its peak has a sentence of its own.
  return { share, said: shapes.some(isCut) || Math.abs(share - said) <= said / 50 ? null : said, step, uneven: share > 0 && wetStep % step !== 0 };
}
/**
 * Whether some of the rain is lost before a response of a month brings any in: its share counts what is left. Nothing is,
 * where as much as can be is lost already when the run starts, whatever month that is in, and none of it ever comes back.
 */
export const losesFirst = (hydrograph: Hydrograph, month: number | null): boolean => ([0, 1, 2] as const).some((k) => {
  const shape = shapeOf(hydrograph, month, k);
  if (!shape || timesOf(shape).base <= 0 || Number(shape[0]) === 0 || Number(shape[3]) <= 0) return false;
  return monthsOf(hydrograph).some((m) => {
    const other = shapeOf(hydrograph, m, k);
    return (Number(other?.[5]) || 0) < Number(shape[3]) || (Number(other?.[4]) || 0) > 0;
  });
});
/** The hours after the rain at which a response ends: T × (1 + K). Nothing where it has no time to its peak. */
export function endOf(hydrograph: Hydrograph, month: number | null, k: Response): number | null {
  const shape = shapeOf(hydrograph, month, k);
  if (!shape) return null;
  const hours = Number(shape[1]) * (1 + Number(shape[2]));
  return Number.isFinite(hours) && hours > 0 ? hours : null;
}

const mine = (name: string) => (row: Row): boolean => same(row[0], name);
/** The words of a response, without the three of the loss where there is none, as a file without them has it. */
const wordsOf = (shape: Shape): readonly string[] => (shape.slice(3).every((word) => numberOf(word) === 0) ? shape.slice(0, 3) : shape);
/** A line with some of its responses, each on a line of its own as SWMM has them today. */
const apart = ({ row, shapes }: Line, keep: (k: Response) => boolean): string[][] => shapes.filter(([k]) => keep(k)).map(([k, shape]) => [row[0] as string, row[1] as string, RESPONSE_WORDS[k], ...wordsOf(shape)]);

/** A line with one number of one response changed. */
function withNumber(line: Line, k: Response, at: number, word: string): Rows {
  const { row, shapes } = line;
  const isOld = shapes.length > 1;
  if (at < 3) return [row.with((isOld ? 2 + 3 * k : 3) + at, word)];
  const changedShapes = shapes.map(([one, shape]) => [one, one === k ? shape.with(at, word) as unknown as Shape : shape] as const);
  // The three responses of an old line have one loss between them. With a loss of its own each needs a line.
  if (isOld) return apart({ ...line, shapes: changedShapes }, () => true);
  const [, shape] = changedShapes[0] as readonly [Response, Shape];
  return [[...row.slice(0, 3), ...(row.length > 9 ? shape : wordsOf(shape)), ...row.slice(9)]];
}

/**
 * Where the line of a new response goes: below the last line that comes before it in the page's own order, which is the
 * gauge, all months and then the months. A line for all months would take the place of what a month has above it.
 */
function beside(lines: readonly Line[], month: number | null, k: Response, words: readonly string[]): (line: Line, i: number) => Rows | undefined {
  const rank = (m: number | null, one: Response): number => (m === null ? one : 3 + 3 * m + one);
  const above = lines.findLastIndex(({ gauge, month: m, shapes: [first] }) => gauge !== null || (first !== undefined && rank(m, first[0]) < rank(month, k)));
  const early = month === null ? lines.findIndex((line) => line.month !== null && has(line, k)) : -1;
  if (above < 0 || (early >= 0 && early < above)) return (line, i) => (i === Math.max(early, 0) ? [words, line.row] : undefined);
  return (line, i) => (i === above ? [line.row, words] : undefined);
}

/**
 * SWMM reads the use of a gauge off the line of a unit hydrograph, and forgets it at the gauge's own: the unit hydrographs
 * go below the gauges where that matters. A gauge that comes into use that way is one that SWMM now checks, and where it
 * would stop at it they stay.
 */
function heeded(doc: Doc): Doc {
  if (!hydrographsOf(modelOf(doc)).some(({ gauge, still }) => gauge !== '' && still !== null)) return doc;
  const moved = below(doc, 'HYDROGRAPHS', 'RAINGAGES');
  return newGaugeStop(doc, moved) === null ? moved : doc;
}

/** What SWMM would stop at once a unit hydrograph has it move on the rain of a gauge: something about a gauge that it passes over until then. */
const stopInUse = (doc: Doc, name: string, gauge: string): string | null => newGaugeStop(doc, below(addRows(doc, 'HYDROGRAPHS', [[name, gauge]]), 'HYDROGRAPHS', 'RAINGAGES'));

/** A unit hydrograph with some of its lines changed, unless nothing were left of it or SWMM would now stop at what it ran before. */
function changed(doc: Doc, before: Hydrograph, change: (line: Line, i: number) => Rows | undefined): Outcome {
  const at = new Map(before.lines.map((line, i) => [line.row, i]));
  const next = swapRows(doc, 'HYDROGRAPHS', (row) => {
    const i = at.get(row);
    return i === undefined ? undefined : change(before.lines[i] as Line, i);
  });
  const after = hydrographNamed(modelOf(next), before.name);
  // A unit hydrograph is its lines: with none left it would be gone, and the nodes that take water by it with it.
  if (!after) return { problem: 'That would leave nothing of it. Remove it instead.' };
  if (before.fault === null && after.fault !== null) return { problem: after.fault };
  const stop = newGaugeStop(doc, next);
  return stop === null ? heeded(next) : { problem: `SWMM would stop then. ${stop}` };
}

/**
 * A new unit hydrograph with three responses of one hundredth of the rain each. It answers to the first rain gauge that
 * something uses, or to the first that SWMM takes as it is: its line has SWMM check a gauge that it passed over before.
 */
export function addHydrograph(doc: Doc): { doc: Doc; name: string } | { problem: string } {
  const model = modelOf(doc);
  const gauges = namesOf(model, 'gage');
  if (gauges.length === 0) return { problem: 'A unit hydrograph answers to the rain of a gauge, and the model has none yet. Put a rain gauge on the map first.' };
  const taken = new Set(hydrographsOf(model).map((one) => key(one.name)));
  let n = taken.size + 1;
  while (taken.has(key(`UH${n}`))) n += 1;
  const name = `UH${n}`;
  const gauge = gauges.find((one) => usedGauges(model).has(key(one))) ?? gauges.find((one) => stopInUse(doc, name, one) === null);
  if (gauge === undefined) return { problem: `SWMM would stop once a unit hydrograph answers to a rain gauge of this model. ${stopInUse(doc, name, gauges[0] as string) ?? ''}` };
  return { doc: heeded(addRows(doc, 'HYDROGRAPHS', [[name, gauge], [name, 'All', 'Short', '0.01', '1', '2'], [name, 'All', 'Medium', '0.01', '4', '2'], [name, 'All', 'Long', '0.01', '12', '3']])), name };
}

/** The rain gauge whose rain a unit hydrograph answers to. Its line comes first where the file has none. */
export function setHydrographGauge(doc: Doc, name: string, typed: string): Outcome {
  const model = modelOf(doc);
  const hydrograph = hydrographNamed(model, name);
  if (!hydrograph) return { problem: `The model has no unit hydrograph ${name}.` };
  const gauge = namesOf(model, 'gage').find((one) => same(one, typed.trim()));
  if (gauge === undefined) return { problem: `The model has no rain gauge ${typed.trim()}.` };
  const isNamed = hydrograph.lines.some((line) => line.gauge !== null);
  const next = changed(doc, hydrograph, (line, i) => (line.gauge !== null ? [line.row.with(1, gauge)] : !isNamed && i === 0 ? [[hydrograph.name, gauge], line.row] : undefined));
  if ('problem' in next || !hydrographNamed(modelOf(next), hydrograph.name)?.still) return next;
  // Named where SWMM does not heed it, and it would stop at the gauge if it did.
  return { problem: `SWMM would stop then. ${stopInUse(next, hydrograph.name, gauge) ?? ''}` };
}

/** Takes out the lines that SWMM stops at when it reads them. No form shows them. */
export function dropUnread(doc: Doc, name: string): Outcome {
  const hydrograph = hydrographNamed(modelOf(doc), name);
  return hydrograph ? changed(doc, hydrograph, (line) => (line.wrong === null ? undefined : [])) : { problem: `The model has no unit hydrograph ${name}.` };
}

/**
 * Sets one number of one response, for all months or for one month. A month that has no numbers of its own gets them
 * with the first one typed: the ones of all months, and the one that was typed. An empty share takes the response out:
 * for all months there is none then, and a month goes back to what all months have.
 */
export function setShape(doc: Doc, name: string, month: number | null, k: Response, field: ShapeField, typed: string): Outcome {
  const hydrograph = hydrographNamed(modelOf(doc), name);
  if (!hydrograph) return { problem: `The model has no unit hydrograph ${name}.` };
  const { lines } = hydrograph;
  const at = SHAPE_FIELDS.indexOf(field);
  // The line that the numbers stand on: the last one for the month. What it has above the last one for all months is gone.
  const last = lines.findLastIndex((line) => line.month === null && has(line, k));
  const here = month === null ? last : lines.findLastIndex((line, i) => i > last && line.month === month && has(line, k));
  if (typed.trim() === '' && field === 'r') {
    if (here < 0) return doc;
    // The lines go with it that it took the place of, or SWMM would read those.
    const goes = (line: Line, i: number): boolean => has(line, k) && (month === null ? i <= last : i > last && line.month === month);
    return changed(doc, hydrograph, (line, i) => (goes(line, i) ? apart(line, (one) => one !== k) : undefined));
  }
  // The three of the loss are 0 where nothing is typed, as they are where a line leaves them out.
  const read = typed.trim() === '' && at >= 3 ? { word: '0' } : typedNumber(typed);
  if ('problem' in read) return read;
  if (at === 0 && Number(read.word) < 0) return { problem: 'A share of the rain is not below 0.' };
  if (at === 1 && Number(read.word) < 0) return { problem: 'A time to the peak is not below 0.' };
  if (at === 2 && Number(read.word) < 0) return { problem: 'A response does not fall for less than no time: K is not below 0.' };
  if (at >= 3 && Number(read.word) < 0) return { problem: 'It is not below 0.' };
  // What the month has already, of its own or of all months, is no change.
  const shown = shapeOf(hydrograph, month, k);
  if (shown && shown[at] === read.word) return doc;
  const shape = (shown ?? (['0', '0', '0', '0', '0', '0'] as const)).with(at, read.word) as unknown as Shape;
  if (at === 1 && timesOf(shape).peak < 0) return { problem: 'That is longer than SWMM can count.' };
  if ((at === 1 || at === 2) && isEndless(shape)) return { problem: 'It would go on for longer than SWMM can count then.' };
  if (here >= 0) return changed(doc, hydrograph, (line, i) => (i === here ? withNumber(line, k, at, read.word) : undefined));
  return changed(doc, hydrograph, beside(lines, month, k, [hydrograph.name, month === null ? 'All' : MONTH_WORDS[month] as string, RESPONSE_WORDS[k], ...wordsOf(shape)]));
}

/** Takes from a month the responses of its own: it has the ones of all months again. */
export function likeAllMonths(doc: Doc, name: string, month: number): Outcome {
  const hydrograph = hydrographNamed(modelOf(doc), name);
  if (!hydrograph) return { problem: `The model has no unit hydrograph ${name}.` };
  return hydrograph.own.has(month) ? changed(doc, hydrograph, (line) => (line.month === month ? [] : undefined)) : doc;
}

// ---------------------------------------------------------------- the nodes that take water by one

export interface Leak {
  /** The line that counts, which is the last one for the node: SWMM has a later line take the place of an earlier one. */
  row: Row;
  hydrograph: string;
  /** The area whose rain it is, as the line has it. */
  area: string;
  /** What SWMM would stop at, on this line or on an earlier one, which it reads all the same. */
  problem: string | null;
}

function leakProblem(row: Row, model: Model): string | null {
  if (row.length < 3) return `Its line for the rain that leaks in has ${count(row.length, 'word')}, and SWMM needs 3.`;
  if (!hydrographNamed(model, row[1] as string)) return `It takes water by the unit hydrograph ${row[1]}, which the model has not.`;
  const area = numberOf(row[2]);
  if (area === null) return `Its line for the rain that leaks in has ${row[2]} where the area goes.`;
  return area < 0 ? 'The area whose rain leaks in is below 0.' : null;
}

/** The rain that leaks in at each node that has a line for it, by the key of its name. */
const leaksOf = (model: Model): ReadonlyMap<string, Leak> => once(model, 'rdii:leaks', () => new Map([...rowsNamed(model, 'RDII')].map(([node, rows]) => {
  const row = rows.at(-1) as Row;
  const early = rows.slice(0, -1).map((one) => leakProblem(one, model)).find((words) => words !== null);
  const problem = early === undefined ? leakProblem(row, model) : `It has more than one line for the rain that leaks in, and SWMM stops at one before the last. ${early}`;
  return [node, { row, hydrograph: row[1] ?? '', area: row[2] ?? '', problem }];
})));

export const leakOf = (model: Model, node: string): Leak | undefined => leaksOf(model).get(key(node));
/** The nodes that take water by each unit hydrograph, by the key of its name. */
const takers = (model: Model): ReadonlyMap<string, readonly string[]> => once(model, 'rdii:takers', () => {
  const found = new Map<string, string[]>();
  for (const node of namesOf(model, 'node')) {
    const leak = leakOf(model, node);
    if (!leak) continue;
    const nodes = found.get(key(leak.hydrograph)) ?? [];
    nodes.push(node);
    found.set(key(leak.hydrograph), nodes);
  }
  return found;
});
/** The nodes that take water by a unit hydrograph. */
export const takersOf = (model: Model, name: string): readonly string[] => takers(model).get(key(name)) ?? [];
/** Lines of [RDII] for a node that the model has not: SWMM stops at the first. */
export const strayLeaks = (model: Model): string[] => {
  const nodes = new Set(namesOf(model, 'node').map(key));
  return [...new Set(rowsOf(model, 'RDII').map((row) => row[0] ?? '').filter((node) => !nodes.has(key(node))))];
};

/**
 * Sets what leaks in at a node. Picking a unit hydrograph where there was none writes the line, and picking none takes it
 * out. A change is made on the line that counts, and the ones before it, which count for nothing, go.
 */
export function setLeak(doc: Doc, node: string, field: 'hydrograph' | 'area', typed: string): Outcome {
  const model = modelOf(doc);
  const id = namesOf(model, 'node').find((one) => same(one, node));
  if (id === undefined) return { problem: `The model has no node ${node}.` };
  const now = leakOf(model, id);
  const write = (hydrograph: string, area: string): Doc => (now ? changeRows(doc, 'RDII', (row) => (row === now.row ? [row[0] as string, hydrograph, area, ...row.slice(3)] : mine(id)(row) ? null : undefined)) : addRows(doc, 'RDII', [[id, hydrograph, area]]));
  const wanted = typed.trim();
  if (field === 'hydrograph') {
    if (wanted === '') return now ? changeRows(doc, 'RDII', (row) => (mine(id)(row) ? null : undefined)) : doc;
    const hydrograph = hydrographNamed(model, wanted);
    if (!hydrograph) return { problem: `The model has no unit hydrograph ${wanted}.` };
    if (now && now.hydrograph === hydrograph.name) return doc;
    if (namesOf(model, 'gage').length === 0) return { problem: `The model has no rain gauge that ${hydrograph.name} could answer to. Put one on the map first.` };
    // An area of 0 brings nothing: the field under this one is where it is typed.
    const next = write(hydrograph.name, now && numberOf(now.area) !== null ? now.area : '0');
    // With the first node that takes water, SWMM checks every unit hydrograph of the model, used or not.
    const stops = hydrographsOf(modelOf(next)).find((one) => one.problem !== null && hydrographNamed(model, one.name)?.problem === null);
    return stops ? { problem: `SWMM would stop at the unit hydrograph ${stops.name} then. ${stops.problem}` } : next;
  }
  if (!now) return { problem: `${id} takes water by no unit hydrograph yet.` };
  const read = typedNumber(typed);
  if ('problem' in read) return read;
  if (Number(read.word) < 0) return { problem: 'An area is not below 0.' };
  if (read.word === now.area) return doc;
  return write(now.hydrograph, read.word);
}

// ---------------------------------------------------------------- names

export function removeHydrograph(doc: Doc, name: string): Outcome {
  const model = modelOf(doc);
  const hydrograph = hydrographNamed(model, name);
  if (!hydrograph) return doc;
  const nodes = takersOf(model, hydrograph.name);
  if (nodes.length > 0) return { problem: `${few(nodes)} ${nodes.length === 1 ? 'takes' : 'take'} water by ${hydrograph.name}. Take ${nodes.length === 1 ? 'it' : 'them'} off it first, in the form of the node.` };
  // A line of a node that a later one took the place of can name it still. SWMM would stop there without it.
  const rest = changeRows(doc, 'RDII', (row) => (same(row[1], hydrograph.name) ? null : undefined));
  const next = changeRows(rest, 'HYDROGRAPHS', (row) => (mine(hydrograph.name)(row) ? null : undefined));
  // A gauge on the same series as the one that it had can be the first of them now, and SWMM checks that.
  const stop = newGaugeStop(doc, next);
  return stop === null ? next : { problem: `SWMM would stop then. ${stop}` };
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
