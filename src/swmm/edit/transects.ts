// Transects: the cross-sections of ditches, creeks and other channels that are no pipe, in the HEC-2 lines that SWMM
// reads. NC gives Manning's n of the left bank, the right bank and the channel; X1 begins a transect with its name and
// the stations of its banks; GR gives the ground as pairs of elevation and station. They are read here as SWMM 5.2
// reads them (transect.c), which is not in every word what its manual says: the X1 line has two zeros before the three
// factors, not three, and a transect is finished only by the NC line of the next one or by the section that begins
// after the transects, so a file may not end with them.
import { key, misreadNumber, numberOf, numberRead, rowsOf, words } from '../../compare/model';
import type { Model } from '../../compare/model';
import { addLines, lastSectionOf, modelOf, notLast, once, setLines } from './doc';
import type { Doc } from './doc';
import { plain } from './tables';
import type { Outcome } from './tables';

export interface Transect {
  name: string;
  /** Manning's n of the left bank, the right bank and the channel between them, as SWMM has them when it reads this transect. */
  rough: readonly [string, string, string];
  /** The stations where the left bank ends and where the right bank begins. */
  banks: readonly [string, string];
  /** The length of the channel over that of its banks, what the stations are multiplied by, and what is added to the elevations. 0 leaves them as they are. */
  factors: readonly [string, string, string];
  /** Station and elevation of each point of the ground, from left to right for somebody who looks downstream. */
  points: readonly (readonly [station: string, elevation: string])[];
  /** What SWMM would stop at, or would get wrong without a word. */
  problem: string | null;
}

/** SWMM takes a line by the letters that its first word begins with. */
const begins = (word: string | undefined, keyword: string): boolean => word !== undefined && key(word).startsWith(keyword);
/** The most stations that SWMM keeps for one transect. */
const MOST = 1500;
/** The number that SWMM reads in a word, or NaN. */
const valueOf = (word: string | undefined): number => (word === undefined ? null : numberRead(word)) ?? NaN;
/** Whether a word is no number to SWMM, or another one than stands there. */
const isWrong = (word: string): boolean => numberRead(word) === null || misreadNumber(word) !== null;

interface Read { transects: Transect[]; /** Lines that are no part of a transect as SWMM reads them. */ stray: string[] }

const read = (model: Model): Read => once(model, 'transects', () => {
  const transects: { name: string; rough: [string, string, string]; banks: [string, string]; factors: [string, string, string]; points: [string, string][]; problems: string[]; closed: boolean }[] = [];
  const stray: string[] = [];
  // The three numbers that SWMM carries from one NC line to the next: zero on a line keeps what there was.
  let rough: [string, string, string] = ['0', '0', '0'];
  const positive = (word: string | undefined): boolean => valueOf(word) > 0;
  /** SWMM works a transect out when it comes to the next NC line, and leaves the n of the channel multiplied by the root of the meander factor: an NC line with 0 for the channel then keeps that number, not the one of the file. */
  const close = (one: (typeof transects)[number] | undefined): void => {
    if (!one || one.closed) return;
    one.closed = true;
    const meander = numberRead(one.factors[0]) ?? 0;
    if (meander !== 0 && meander !== 1 && one.points.length >= 2 && positive(rough[2])) rough = [rough[0], rough[1], String(valueOf(rough[2]) * Math.sqrt(meander))];
  };
  for (const row of rowsOf(model, 'TRANSECTS')) {
    const now = transects.at(-1);
    if (begins(row[0], 'NC')) {
      close(now);
      const wrong = row.length < 4 ? 'An NC line has three numbers.' : [1, 2, 3].map((i) => row[i] as string).find((word) => isWrong(word) || valueOf(word) < 0);
      if (wrong !== undefined) {
        stray.push(`${row.join(' ')}: ${row.length < 4 ? wrong : `${wrong} is not a number that Manning's n can be.`}`);
        continue;
      }
      const channel = positive(row[3]) ? row[3] as string : rough[2];
      const left = positive(row[1]) ? row[1] as string : rough[0];
      const right = positive(row[2]) ? row[2] as string : rough[1];
      rough = [positive(left) ? left : channel, positive(right) ? right : channel, channel];
    } else if (begins(row[0], 'X1')) {
      const problems: string[] = [];
      if (now && !now.closed) now.problems.push(`No NC line stands between it and ${row[1] ?? 'the next one'}, and SWMM works a transect out only when it comes to the NC line after it.`);
      if (row.length < 10) problems.push('Its X1 line has fewer than ten words: its name, the number of stations, the two bank stations, two zeros and three factors.');
      const wrong = row.slice(2, 10).find(isWrong);
      if (wrong !== undefined) problems.push(`Its X1 line has ${wrong} where a number goes.`);
      transects.push({ name: row[1] ?? '', rough, banks: [row[3] ?? '0', row[4] ?? '0'], factors: [row[7] ?? '0', row[8] ?? '0', row[9] ?? '0'], points: [], problems, closed: false });
    } else if (begins(row[0], 'GR')) {
      if (!now) {
        stray.push(`${row.join(' ')}: a GR line before any X1 line belongs to no transect.`);
        continue;
      }
      if (now.closed) now.problems.push('An NC line stands between its X1 line and a GR line, where SWMM has worked it out already.');
      const numbers = row.slice(1);
      if (numbers.length % 2 > 0) now.problems.push('One of its GR lines has an odd count of numbers: they are pairs of elevation and station.');
      const wrong = numbers.find(isWrong);
      if (wrong !== undefined) now.problems.push(`One of its GR lines has ${wrong} where a number goes.`);
      for (let i = 0; i + 1 < numbers.length; i += 2) now.points.push([numbers[i + 1] as string, numbers[i] as string]);
    } else stray.push(`${row.join(' ')}: SWMM knows NC, X1 and GR lines here.`);
  }
  const names = transects.map((one) => key(one.name));
  return {
    stray,
    transects: transects.map(({ name, rough: own, banks, factors, points, problems }, at) => {
      if (names.indexOf(key(name)) !== at) problems.unshift(`Another transect has the name ${name} already.`);
      const unfinished = lastSectionOf(model) === 'TRANSECTS' && at === transects.length - 1;
      const stations = points.map(([station]) => valueOf(station));
      const elevations = points.map(([, elevation]) => valueOf(elevation));
      const back = stations.findIndex((station, i) => i > 0 && station < (stations[i - 1] as number));
      const problem = problems[0]
        ?? (points.length < 2 ? 'It has fewer than two stations.'
          : points.length >= MOST ? `It has ${points.length.toLocaleString('en-CA')} stations, and SWMM keeps fewer than ${MOST.toLocaleString('en-CA')}.`
            : back > 0 ? `Station ${back + 1} is at ${stations[back]}, before the ${stations[back - 1]} of the one at its left. The stations go from left to right.`
              : !positive(own[2]) ? 'The channel has no roughness: Manning\'s n is more than 0.'
                : valueOf(banks[0]) > valueOf(banks[1]) ? `The left bank ends at ${banks[0]}, after the right bank begins at ${banks[1]}.`
                  : Math.min(...elevations) >= Math.max(...elevations) ? 'All its stations are at one elevation, so it has no depth.'
                    : unfinished ? 'The file ends with its transects, and SWMM works the last of them out only when another section begins after it. A change made here moves the transects up in the file.'
                      : null);
      return { name, rough: own, banks, factors, points, problem };
    }),
  };
});

/** The transects of a model, in the order of the file. */
export const transectsOf = (model: Model): readonly Transect[] => read(model).transects;
export const transectNamed = (model: Model, name: string): Transect | undefined => transectsOf(model).find((one) => key(one.name) === key(name));
/** The lines of the section that belong to no transect, each with what is wrong with it. */
export const strayOf = (model: Model): readonly string[] => read(model).stray;

/** The lines of one transect as EPA's own program writes them: an NC line before every X1, and five stations on a GR line. */
function linesOf({ name, rough, banks, factors, points }: Transect): string[] {
  const cell = (word: string): string => word.padEnd(10);
  const lines = [
    `NC ${rough.map(cell).join(' ')}`.trimEnd(),
    `X1 ${name.padEnd(17)} ${[String(points.length), banks[0], banks[1], '0.0', '0.0', ...factors].map((word) => word.padEnd(8)).join(' ')}`.trimEnd(),
  ];
  for (let i = 0; i < points.length; i += 5) lines.push(`GR ${points.slice(i, i + 5).flatMap(([station, elevation]) => [cell(elevation), cell(station)]).join(' ')}`.trimEnd());
  return lines;
}

/** The notes of the file that stand before a transect, by its name: they stay with it when the section is written again. */
function notesOf(doc: Doc): Map<string, string[]> {
  const notes = new Map<string, string[]>();
  let waiting: string[] = [];
  for (const part of doc.parts) {
    if (part.name !== 'TRANSECTS') continue;
    for (const line of part.lines) {
      const text = line.trim();
      if (text.startsWith(';')) {
        if (!text.startsWith(';;') && text !== ';') waiting.push(line);
        continue;
      }
      const row = words(line);
      if (begins(row[0], 'X1') && waiting.length > 0) notes.set(key(row[1] ?? ''), waiting);
      if (begins(row[0], 'X1') || begins(row[0], 'GR')) waiting = [];
    }
  }
  return notes;
}

/**
 * Writes the whole section from its transects, in the layout of EPA's own program: an NC line before every transect,
 * so that none depends on the one before it. The page does not do that to a section with lines it could not read.
 */
function write(doc: Doc, transects: readonly Transect[]): Outcome {
  const stray = strayOf(modelOf(doc));
  if (stray.length > 0) return { problem: `The transects of this file have a line that the page cannot read, so it leaves them alone. ${stray[0]}` };
  const notes = notesOf(doc);
  return notLast(setLines(doc, 'TRANSECTS', [';;Transect data in the HEC-2 format', ...transects.flatMap((one) => [';', ...(notes.get(key(one.name)) ?? []), ...linesOf(one)])]), 'TRANSECTS');
}

const typedNumber = (typed: string, what: string): { word: string } | { problem: string } => {
  const word = plain(typed.trim());
  return numberOf(word) === null ? { problem: word === '' ? `${what} needs a number.` : `${word} is not a number.` } : { word };
};

/** One transect with something about it changed. What SWMM would stop at is said and not written. */
function change(doc: Doc, name: string, next: (now: Transect) => Transect): Outcome {
  const all = transectsOf(modelOf(doc));
  const at = all.findIndex((one) => key(one.name) === key(name));
  if (at < 0) return { problem: `The model has no transect ${name}.` };
  const had = all[at] as Transect;
  const wanted = next(had);
  const same = (a: Transect, b: Transect): boolean => JSON.stringify([a.rough, a.banks, a.factors, a.points]) === JSON.stringify([b.rough, b.banks, b.factors, b.points]);
  if (same(wanted, had)) return doc;
  const written = write(doc, all.map((one, i) => (i === at ? wanted : one)));
  if ('problem' in written) return written;
  // A change that makes a sound transect one that SWMM stops at is not written. One that was wrong already can be mended a field at a time.
  const problem = had.problem === null ? transectNamed(modelOf(written), name)?.problem ?? null : null;
  return problem === null ? written : { problem };
}

/** Manning's n of the left bank (0), the right bank (1) or the channel (2). */
export function setRoughness(doc: Doc, name: string, which: 0 | 1 | 2, typed: string): Outcome {
  const read = typedNumber(typed, 'The roughness');
  if ('problem' in read) return read;
  if (Number(read.word) <= 0) return { problem: 'Manning\'s n is more than 0.' };
  return change(doc, name, (now) => ({ ...now, rough: now.rough.map((word, i) => (i === which ? read.word : word)) as [string, string, string] }));
}

/** The station where the left bank ends (0) or where the right bank begins (1). */
export function setBank(doc: Doc, name: string, which: 0 | 1, typed: string): Outcome {
  const read = typedNumber(typed, 'A bank');
  if ('problem' in read) return read;
  return change(doc, name, (now) => ({ ...now, banks: now.banks.map((word, i) => (i === which ? read.word : word)) as [string, string] }));
}

/** The ground of a transect as lines of a station and an elevation, typed or pasted from a spreadsheet. */
export function setStations(doc: Doc, name: string, text: string): Outcome {
  const points: [string, string][] = [];
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    const found = line.trim().split(/[\s;]+/).filter((word) => word !== '').map(plain);
    if (found.length === 0) continue;
    if (found.length !== 2) return { problem: `Line ${i + 1} has ${found.length === 1 ? 'one number' : `${found.length} words`}. Each line is the station, then the elevation.` };
    const wrong = found.find((word) => numberOf(word) === null);
    if (wrong !== undefined) return { problem: `Line ${i + 1}: ${wrong} is not a number.` };
    points.push(found as [string, string]);
  }
  return change(doc, name, (now) => ({ ...now, points }));
}

/** The ground of a transect as text, a station and an elevation a line. */
export const stationsText = (transect: Transect): string => transect.points.map(([station, elevation]) => `${station}  ${elevation}`).join('\n');

/** A new transect at the end of the section, that SWMM takes as it stands: a ditch with a flat bottom, in the units of the model. */
export function addTransect(doc: Doc, metric: boolean): { doc: Doc; name: string } {
  const all = transectsOf(modelOf(doc));
  const taken = new Set(all.map((one) => key(one.name)));
  let number = all.length + 1;
  while (taken.has(key(`Transect${number}`))) number += 1;
  const name = `Transect${number}`;
  const points: [string, string][] = metric ? [['0', '1.5'], ['3', '0'], ['5', '0'], ['8', '1.5']] : [['0', '5'], ['10', '0'], ['16', '0'], ['26', '5']];
  // Its own NC line before it: the lines above stay as they are, and none of them reaches into it.
  return { doc: notLast(addLines(doc, 'TRANSECTS', [';', ...linesOf({ name, rough: ['0.05', '0.05', '0.03'], banks: [points[0]?.[0] ?? '0', points.at(-1)?.[0] ?? '0'], factors: ['0.0', '0.0', '0.0'], points, problem: null })]), 'TRANSECTS'), name };
}

/** Takes a transect out of the section. */
export const removeTransect = (doc: Doc, name: string): Outcome => write(doc, transectsOf(modelOf(doc)).filter((one) => key(one.name) !== key(name)));

/** Another name on the X1 line of a transect. The pipes that have it as their shape are for the caller to follow. */
export const renameTransect = (doc: Doc, name: string, wanted: string): Outcome => write(doc, transectsOf(modelOf(doc)).map((one) => (key(one.name) === key(name) ? { ...one, name: wanted } : one)));
