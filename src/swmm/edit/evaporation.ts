// How water evaporates in a model ([EVAPORATION]): at a steady rate, at a rate for each month, as a time series says, or
// by a climate file. With it, whether anything evaporates while it rains, and a pattern for how fast the ground dries.
// The lines are read as SWMM 5.2 reads them (climate.c). What it would stop at is said in words, and so is what it runs
// with and gets wrong.
import { isMetric, key, numberOf, rowsOf } from '../../compare/model';
import type { Model, Row } from '../../compare/model';
import { count } from '../../compare/words';
import { addRows, changeRows, modelOf, once } from './doc';
import type { Doc } from './doc';
import { ONE_PLACE, clashOf, patternsOf, seriesFor } from './named';
import { usedGauges } from './objects';
import { dateAndTime, freeName, plain, readingsOf, runOf, seriesNamed, seriesRead, setSeries } from './tables';
import type { Outcome, Point, RunTime } from './tables';

const same = (a: string | undefined, b: string): boolean => key(a ?? '') === key(b);
const begins = (word: string | undefined, start: string): boolean => key(word ?? '').startsWith(start);

export const EVAPORATION_KINDS = ['CONSTANT', 'MONTHLY', 'TIMESERIES', 'TEMPERATURE', 'FILE'] as const;
export type EvaporationKind = typeof EVAPORATION_KINDS[number];
/** The words that a line can begin with, in the order in which SWMM tries them. */
const WORDS = [...EVAPORATION_KINDS, 'RECOVERY', 'DRY_ONLY'] as const;
type Word = typeof WORDS[number];
const wordOf = (row: Row): Word | undefined => WORDS.find((word) => begins(row[0], word));
const wayOf = (row: Row): EvaporationKind | undefined => EVAPORATION_KINDS.find((word) => word === wordOf(row));

export interface Evaporation {
  /** The way of the last line that says one. With none SWMM takes a steady 0. */
  kind: EvaporationKind;
  /** The steady rate, where it is one. Empty otherwise. */
  rate: string;
  /** Twelve numbers, January first: the rates of the months, or what the readings of a climate file are multiplied by. Empty where the way has none. */
  months: readonly string[];
  /** The time series that it follows, where it follows one. */
  series: string;
  /** Whether nothing evaporates from the ground while it rains. */
  dryOnly: boolean;
  /** The pattern that says how fast the ground dries month by month, or nothing. */
  recovery: string;
  /** What SWMM would stop at. */
  problem: string | null;
}

/** What SWMM would stop at in one line. It reads the lines that a later one takes the place of as well. */
function troubleIn(model: Model, row: Row): string | null {
  const word = wordOf(row);
  const [first, second] = row as readonly [string, string | undefined];
  if (word === undefined) return `A line of the evaporation begins with ${first}, which is no word that SWMM knows there.`;
  if (word === 'TEMPERATURE') return null;
  if (word === 'RECOVERY') {
    if (second === undefined) return 'The line for how fast the ground dries names no pattern.';
    return patternsOf(model).some((one) => same(one.name, second)) ? null : `How fast the ground dries follows the pattern ${second}, which the model has not.`;
  }
  if (word === 'DRY_ONLY') {
    if (second === undefined) return 'The line for evaporation while it rains says neither YES nor NO.';
    return same(second, 'YES') || same(second, 'NO') ? null : `The line for evaporation while it rains says ${second}, which is neither YES nor NO.`;
  }
  if (second === undefined) return `The line ${first} of the evaporation has nothing after that word.`;
  if (word === 'CONSTANT') return numberOf(second) === null ? `The evaporation is ${second}, which is not a number.` : null;
  if (word === 'TIMESERIES') {
    if (seriesNamed(model, second) === undefined) return `The evaporation follows the time series ${second}, which the model has not.`;
    // SWMM looks at the series of the gauges that something uses, and at no other (gage_validate in gage.c).
    const isRain = rowsOf(model, 'RAINGAGES').some((gauge) => begins(gauge[4], 'TIMESERIES') && same(gauge[5], second) && usedGauges(model).has(key(gauge[0] ?? '')));
    return isRain ? `The evaporation follows the time series ${second}, which is the rain of a gauge, and SWMM stops at a series that is both.` : null;
  }
  // Twelve numbers: the rates of the months, or what a climate file's readings are multiplied by.
  const wrong = row.slice(1, 13).find((one) => numberOf(one) === null);
  if (row.length < 13) return `The line ${first} of the evaporation has ${count(row.length - 1, 'number')}, and SWMM needs 12.`;
  return wrong === undefined ? null : `The line ${first} of the evaporation has ${wrong} where a number goes.`;
}

/** How the file says that water evaporates: a later line takes the place of an earlier one, as SWMM reads them. */
export const evaporationOf = (model: Model): Evaporation => once(model, 'evaporation', () => {
  const rows = rowsOf(model, 'EVAPORATION');
  const last = (wanted: Word): Row | undefined => rows.findLast((row) => wordOf(row) === wanted);
  const way = rows.findLast((row) => wayOf(row) !== undefined);
  const kind = (way && wayOf(way)) ?? 'CONSTANT';
  const dry = rows.findLast((row) => wordOf(row) === 'DRY_ONLY' && (same(row[1], 'YES') || same(row[1], 'NO')));
  // Read to the end, SWMM looks for the climate file that two of the ways need.
  const lost = (kind === 'FILE' || kind === 'TEMPERATURE') && !hasClimateFile(model) ? 'The evaporation comes from a climate file, and the model names none.' : null;
  return {
    kind,
    rate: kind === 'CONSTANT' ? (way ? way[1] ?? '' : '0') : '',
    months: way && (kind === 'MONTHLY' || kind === 'FILE') ? way.slice(1, 13) : [],
    series: kind === 'TIMESERIES' ? way?.[1] ?? '' : '',
    dryOnly: same(dry?.[1], 'YES'),
    recovery: last('RECOVERY')?.[1] ?? '',
    problem: rows.reduce<string | null>((found, row) => found ?? troubleIn(model, row), null) ?? lost,
  };
});
const hasClimateFile = (model: Model): boolean => rowsOf(model, 'TEMPERATURE').some((row) => begins(row[0], 'FILE'));

/** What the rates stand in where that is a file, which the page does not read, or null. */
export function fileOfRates(model: Model): string | null {
  const { kind, series } = evaporationOf(model);
  if (kind === 'FILE' || kind === 'TEMPERATURE') return 'the climate file';
  return kind === 'TIMESERIES' && seriesRead(model, series).file !== null ? `the file of ${series}` : null;
}

/** What the file asks for and SWMM never does: it takes a pattern of any kind for how fast the ground dries, and heeds one of twelve months alone (climate.c). */
export function idleRecovery(model: Model): string | null {
  const { recovery } = evaporationOf(model);
  const type = patternsOf(model).find((one) => same(one.name, recovery))?.type;
  return type === undefined || type === 'MONTHLY' ? null : `How fast the ground dries follows the pattern ${recovery}, which is not one of twelve months, so SWMM does nothing with it.`;
}

// ---------------------------------------------------------------- the rates of a run

/** An hour in milliseconds. */
const HOUR = 3_600_000;

/** A rate of evaporation, and the moment of the run that it holds from in hours since 1970. */
export interface Stretch { at: number; rate: number }

/**
 * The rates that a run has by the readings of a series, as SWMM goes through them (climate_initState, setEvap and
 * setNextEvapDate in climate.c). Once the run is under way each reading holds from its time until the next one. At the
 * start SWMM does not look for the reading that holds then: it begins with the first of the series, whenever that is, or
 * where that is from before the day of the start with the first reading from that day on, and it takes one step from there.
 */
export function ratesBy(readings: readonly Point[], { day, start, end }: RunTime): Stretch[] {
  const [first] = readings;
  if (!first) return [];
  let place = 0;
  let next = first;
  const goOn = (moment: number): void => {
    if (next.x > moment) return;
    next = { x: Infinity, y: next.y };
    for (place += 1; place < readings.length && (readings[place] as Point).x <= end; place += 1) {
      if ((readings[place] as Point).x < moment) continue;
      next = readings[place] as Point;
      return;
    }
  };
  if (next.x < day) goOn(day);
  let rate = next.y;
  goOn(next.x);
  // SWMM's clock is a thousandth of a second ahead (getDateTime in swmm5.c), so that a reading for the start itself has
  // passed. If that one step does not come to it, it never holds.
  const now = start + 1 / HOUR;
  if (now >= next.x) rate = next.y;
  goOn(now);
  const found: Stretch[] = [{ at: start, rate }];
  for (; next.x < end; goOn(next.x)) found.push({ at: next.x, rate: next.y });
  return found;
}

/** The months of a run, January as 0, each from when it begins until it ends there. */
function monthsOf({ start, end }: RunTime): { month: number; from: number; to: number }[] {
  const [first, last] = [new Date(start * HOUR), new Date(end * HOUR)];
  const many = (last.getUTCFullYear() - first.getUTCFullYear()) * 12 + last.getUTCMonth() - first.getUTCMonth();
  const beginning = (i: number): number => Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + i, 1) / HOUR;
  return Array.from({ length: many + 1 }, (_, i) => ({ month: (first.getUTCMonth() + i) % 12, from: Math.max(beginning(i), start), to: Math.min(beginning(i + 1), end) }))
    .filter(({ from, to }, i) => i === 0 || from < to);
}
const twelveOf = ({ months }: Evaporation): number[] | null => (months.length === 12 && months.every((one) => numberOf(one) !== null) ? months.map(Number) : null);

/** The rates of the run by the lines of the file, without what [ADJUSTMENTS] adds. 0 where they stand in a file of their own, which the page does not read. */
function ratesOf(model: Model): Stretch[] {
  const now = evaporationOf(model);
  const run = runOf(model);
  const twelve = twelveOf(now);
  if (now.kind === 'MONTHLY' && twelve) return monthsOf(run).map(({ month, from }) => ({ at: from, rate: twelve[month] as number }));
  const read = now.kind === 'TIMESERIES' ? ratesBy(readingsOf(model, now.series), run) : [];
  return read.length > 0 ? read : [{ at: run.start, rate: now.kind === 'CONSTANT' ? numberOf(now.rate) ?? 0 : 0 }];
}
/** The same rates without the changes that change nothing. */
const joined = (rates: readonly Stretch[]): Stretch[] => rates.filter(({ rate }, i) => i === 0 || rate !== (rates[i - 1] as Stretch).rate);
const equal = (a: readonly Stretch[], b: readonly Stretch[]): boolean => a.length === b.length && a.every(({ at, rate }, i) => at === b[i]?.at && rate === b[i].rate);

/** The mean of the rates between two moments, each counted for as long as it holds. */
function meanOf(rates: readonly Stretch[], from: number, to: number): number {
  if (to <= from) return rates.findLast(({ at }) => at <= from)?.rate ?? 0;
  return rates.reduce((sum, { at, rate }, i) => sum + rate * Math.max(Math.min(rates[i + 1]?.at ?? to, to) - Math.max(at, from), 0), 0) / (to - from);
}

/** What the file adds to the evaporation in each month ([ADJUSTMENTS]). */
const addedOf = (model: Model): number[] => {
  const row = rowsOf(model, 'ADJUSTMENTS').findLast((one) => begins(one[0], 'EVAP') && one.length >= 13);
  return Array.from({ length: 12 }, (_, i) => numberOf(row?.[i + 1]) ?? 0);
};
const addsInRun = (model: Model): boolean => monthsOf(runOf(model)).some(({ month }) => addedOf(model)[month] !== 0);
const PILES_UP = 'where the evaporation follows a time series SWMM adds that again at every step, so that the rate climbs or falls from each reading to the next';

const rateUnit = (model: Model): string => (isMetric(model) ? 'mm/day' : 'in/day');
const momentWords = (moment: number): string => dateAndTime(moment).join(' ');

/** Where a run starts with another rate than the readings of its series give for that moment, or null. */
export function startTrouble(model: Model): string | null {
  const { kind, series } = evaporationOf(model);
  const run = runOf(model);
  const readings = kind === 'TIMESERIES' ? readingsOf(model, series) : [];
  const [taken, next] = joined(ratesBy(readings, run));
  const [first, unit] = [readings[0], rateUnit(model)];
  if (!taken || !first) return null;
  const cure = `Let the series begin with a reading for ${momentWords(run.start)}.`;
  if (first.x > run.start) return first.y === 0 ? null : `The first reading of ${series}, ${first.y} ${unit}, is for ${momentWords(first.x)}, and SWMM has that rate from the start of the run on. ${cure}`;
  const right = (readings.findLast(({ x }) => x <= run.start) as Point).y;
  if (right === taken.rate) return null;
  return `The run starts while ${series} says ${right} ${unit}, and SWMM takes ${taken.rate} ${next ? `until ${momentWords(next.at)}` : 'all through'}: it does not look back for the reading that holds at the start. ${cure}`;
}

/** What SWMM runs with and says nothing of, though the run then has another evaporation than anybody meant. */
export function evaporationHazards(doc: Doc): string[] {
  const model = modelOf(doc);
  const now = evaporationOf(model);
  if (now.problem !== null) return [];
  const found: string[] = [];
  const follows = now.kind === 'TIMESERIES';
  // A gauge that nothing uses is not what SWMM stops at, and it goes through the series all the same (gage_initState in gage.c).
  const clash = follows ? clashOf(doc, 'evaporation', now.series) : null;
  if (clash) found.push(`The evaporation follows the time series ${now.series}, which is ${clash.uses} as well. ${ONE_PLACE} Give the evaporation a series of its own.`);
  if (follows && addsInRun(model)) found.push(`The file adds to the evaporation by the month ([ADJUSTMENTS]), and ${PILES_UP}. Put it into the readings of ${now.series}, and take that line out of the file.`);
  // A rate of the file can go below 0 by what is added to it in a month. What a climate file says is not for the page to know.
  const [added, twelve] = [addedOf(model), twelveOf(now)];
  const rates = follows ? ratesOf(model).map(({ rate }) => rate)
    : now.kind === 'CONSTANT' || now.kind === 'MONTHLY' ? monthsOf(runOf(model)).map(({ month }) => (twelve ? twelve[month] as number : numberOf(now.rate) ?? 0) + (added[month] as number)) : [];
  const least = rates.reduce((low, rate) => Math.min(low, rate), 0);
  if (least < 0) found.push(`The evaporation goes down to ${Number(least.toPrecision(6))} ${rateUnit(model)}. SWMM makes water of a rate below 0 and puts it on the ground.`);
  const start = startTrouble(model);
  if (start !== null) found.push(start);
  return found;
}

// ---------------------------------------------------------------- changing it

/**
 * Writes the line that counts among those of one sort, which is the last, and leaves what else is on it: the comment, and
 * its first word where that stays. Lines before it that SWMM would stop at go with the change, for no form shows them.
 */
function writeLine(doc: Doc, isMine: (row: Row) => boolean, words: readonly [string, ...string[]]): Doc {
  const model = modelOf(doc);
  const live = rowsOf(model, 'EVAPORATION').findLast(isMine);
  if (!live) return addRows(doc, 'EVAPORATION', [words]);
  const [first, ...rest] = words;
  return changeRows(doc, 'EVAPORATION', (row) => (row === live ? [wordOf(row) === first ? row[0] as string : first, ...rest] : isMine(row) && troubleIn(model, row) !== null ? null : undefined));
}
const writeWay = (doc: Doc, words: readonly [EvaporationKind, ...string[]]): Doc => writeLine(doc, (row) => wayOf(row) !== undefined, words);
/** A number as the file gets it, with no more digits than say it. */
const written = (value: number): string => String(Number(value.toFixed(4)));

/** Sets a steady evaporation, where the file has no other way of saying it. */
export function setEvaporation(doc: Doc, typed: string): Outcome {
  const model = modelOf(doc);
  const word = plain(typed.trim());
  const rate = numberOf(word);
  if (rate === null) return { problem: `${typed.trim() || 'Nothing'} is not a number.` };
  if (rate < 0) return { problem: 'It cannot be below 0.' };
  const now = evaporationOf(model);
  if (now.kind !== 'CONSTANT') return { problem: 'The file says the evaporation another way, and that is kept.' };
  if (now.rate === word) return doc;
  return writeWay(doc, ['CONSTANT', word]);
}

/**
 * Changes the way in which the file says the evaporation, and keeps of the numbers what the new way can say. A steady rate
 * becomes twelve months of it, and twelve months become their mean. A time series gets the rates that the run has; what it
 * says becomes the mean of it in each month of the run, or over the whole of it. A rate below 0 becomes 0 on the way, for
 * the page writes none that SWMM would make water of. So do the rates that stand in a file, which the page does not read.
 */
export function setEvaporationKind(doc: Doc, wanted: string): Outcome {
  const model = modelOf(doc);
  const now = evaporationOf(model);
  const kind = EVAPORATION_KINDS.find((one) => one === key(wanted));
  if (kind === undefined) return { problem: `${wanted} is no way of saying the evaporation.` };
  if (kind === now.kind) return doc;
  const run = runOf(model);
  const rates = joined(ratesOf(model).map(({ at, rate }) => ({ at, rate: Math.max(rate, 0) })));
  const only = rates.length === 1 ? (rates[0] as Stretch).rate : null;
  const mean = only === null ? written(meanOf(rates, run.start, run.end)) : String(only);
  if (kind === 'CONSTANT') {
    const twelve = now.kind === 'MONTHLY' ? twelveOf(now) : null;
    return writeWay(doc, ['CONSTANT', twelve ? written(twelve.reduce((sum, one) => sum + Math.max(one, 0), 0) / 12) : mean]);
  }
  if (kind === 'MONTHLY') {
    if (now.kind === 'CONSTANT' && (numberOf(now.rate) ?? -1) >= 0) return writeWay(doc, ['MONTHLY', ...Array.from({ length: 12 }, () => now.rate)]);
    const spans = monthsOf(run);
    return writeWay(doc, ['MONTHLY', ...Array.from({ length: 12 }, (_, month) => {
      const own = spans.filter((span) => span.month === month);
      const hours = own.reduce((sum, { from, to }) => sum + to - from, 0);
      // A month that the run does not have gets the mean of the run.
      return only !== null || hours === 0 ? mean : written(own.reduce((sum, { from, to }) => sum + meanOf(rates, from, to) * (to - from), 0) / hours);
    })]);
  }
  if (kind === 'TIMESERIES') {
    if (addsInRun(model)) return { problem: `The file adds to the evaporation by the month ([ADJUSTMENTS]), and ${PILES_UP}.` };
    // A series that nothing else uses and that says just this will do. Otherwise the model gets one that does.
    const have = seriesFor(doc, 'evaporation').find((name) => equal(joined(ratesBy(readingsOf(model, name), run)), rates));
    if (have !== undefined) return writeWay(doc, ['TIMESERIES', have]);
    const made = freeName(doc, 'TIMESERIES', 'Evaporation');
    // One rate for the whole run needs no date: such a time counts from the start, wherever that is moved to.
    const readings = only !== null ? [[made, '0:00', String(only)]] : rates.map(({ at, rate }) => [made, ...dateAndTime(at), String(rate)]);
    return writeWay(addRows(doc, 'TIMESERIES', readings), ['TIMESERIES', made]);
  }
  if (!hasClimateFile(model)) return { problem: 'That needs a climate file, and the model names none.' };
  return writeWay(doc, kind === 'FILE' ? ['FILE', ...Array.from({ length: 12 }, () => '1.0')] : ['TEMPERATURE']);
}

/** Sets the twelve numbers of the months: one a line, or with blanks between them. */
export function setEvaporationMonths(doc: Doc, typed: string): Outcome {
  const now = evaporationOf(modelOf(doc));
  if (now.kind !== 'MONTHLY' && now.kind !== 'FILE') return { problem: 'The file says the evaporation another way, and that has no numbers by the month.' };
  const words = typed.trim().split(/[\s;]+/).filter((word) => word !== '').map(plain);
  const wrong = words.find((word) => numberOf(word) === null);
  if (wrong !== undefined) return { problem: `${wrong} is not a number.` };
  if (words.length !== 12) return { problem: `Twelve numbers, one for each month: ${words.length === 0 ? 'there are none' : `there ${words.length === 1 ? 'is' : 'are'} ${words.length}`}.` };
  if (words.some((word) => Number(word) < 0)) return { problem: 'None of them can be below 0.' };
  if (now.months.length === 12 && words.every((word, i) => word === now.months[i])) return doc;
  return writeWay(doc, [now.kind, ...words]);
}

/** Sets the time series that the evaporation follows: one that nothing else uses. */
export function setEvaporationSeries(doc: Doc, typed: string): Outcome {
  const model = modelOf(doc);
  const now = evaporationOf(model);
  if (now.kind !== 'TIMESERIES') return { problem: 'The file says the evaporation another way, and that follows no time series.' };
  const series = seriesNamed(model, typed.trim());
  if (series === undefined) return { problem: `The model has no time series ${typed.trim()}.` };
  if (same(now.series, series)) return doc;
  const clash = clashOf(doc, 'evaporation', series);
  return clash ? { problem: `${series} is ${clash.uses}. ${clash.why}` } : writeWay(doc, ['TIMESERIES', series]);
}

/** Sets the readings of the time series that the evaporation follows. None of them is below 0, which SWMM would make water of. */
export function setEvaporationReadings(doc: Doc, typed: string): Outcome {
  const model = modelOf(doc);
  const known = seriesNamed(model, evaporationOf(model).series);
  if (known === undefined) return { problem: 'The evaporation follows no time series of the model.' };
  const next = setSeries(doc, known, typed);
  if ('problem' in next) return next;
  const wrong = readingsOf(modelOf(next), known).findIndex(({ y }) => y < 0);
  return wrong < 0 ? next : { problem: `Reading ${wrong + 1} is below 0, and SWMM would make water of that.` };
}

/** Whether nothing evaporates from the ground while it rains. Without a line SWMM has water evaporate all the same. */
export function setDryOnly(doc: Doc, yes: boolean): Outcome {
  if (evaporationOf(modelOf(doc)).dryOnly === yes) return doc;
  return writeLine(doc, (row) => wordOf(row) === 'DRY_ONLY', ['DRY_ONLY', yes ? 'YES' : 'NO']);
}

/** The pattern of twelve months that says how fast the ground dries, or none. */
export function setRecovery(doc: Doc, typed: string): Outcome {
  const model = modelOf(doc);
  const wanted = typed.trim();
  const isMine = (row: Row): boolean => wordOf(row) === 'RECOVERY';
  if (wanted === '') return changeRows(doc, 'EVAPORATION', (row) => (isMine(row) ? null : undefined));
  const pattern = patternsOf(model).find((one) => same(one.name, wanted));
  if (!pattern) return { problem: `The model has no pattern ${wanted}.` };
  // SWMM takes a pattern of another kind without a word, and then does nothing with it.
  if (pattern.type !== 'MONTHLY') return { problem: `${pattern.name} is not a pattern of twelve months.` };
  return pattern.name === evaporationOf(model).recovery ? doc : writeLine(doc, isMine, ['RECOVERY', pattern.name]);
}
