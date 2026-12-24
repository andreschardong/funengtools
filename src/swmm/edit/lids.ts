// LID controls: rain gardens, permeable pavement, green roofs and the other ways of holding rain where it falls. A
// control is a design by its layers ([LID_CONTROLS]), and it is put into subcatchments in a number of units of a size
// ([LID_USAGE]). Both are read here as SWMM 5.2 reads them (lid.c), and what it would stop at is said in words.
import { isMetric, key, numberOf, rowsOf } from '../../compare/model';
import type { Model, Row } from '../../compare/model';
import { count, list } from '../../compare/words';
import { addRows, changeRows, modelOf, once, replaceRows } from './doc';
import type { Doc } from './doc';
import { plain } from './tables';
import type { Outcome } from './tables';

export const LID_KINDS = ['BC', 'RG', 'GR', 'IT', 'PP', 'RB', 'RD', 'VS'] as const;
export type LidKind = typeof LID_KINDS[number];
export const KIND_WORDS: Record<LidKind, string> = {
  BC: 'Bio-retention cell', RG: 'Rain garden', GR: 'Green roof', IT: 'Infiltration trench', PP: 'Permeable pavement', RB: 'Rain barrel', RD: 'Rooftop disconnection', VS: 'Vegetative swale',
};
export type Layer = 'SURFACE' | 'PAVEMENT' | 'SOIL' | 'STORAGE' | 'DRAIN' | 'DRAINMAT';
/** SWMM takes a line by the word that its second word begins with, in this order: DRAINMAT stands before DRAIN. */
const LINE_WORDS = ['SURFACE', 'SOIL', 'STORAGE', 'PAVEMENT', 'DRAINMAT', 'DRAIN', 'REMOVALS'] as const;
export const LAYER_WORDS: Record<Layer, string> = { SURFACE: 'Surface', PAVEMENT: 'Pavement', SOIL: 'Soil', STORAGE: 'Storage', DRAIN: 'Drain', DRAINMAT: 'Drainage mat' };

/** The layers of each kind, from the top down. */
export const LAYERS: Record<LidKind, readonly Layer[]> = {
  BC: ['SURFACE', 'SOIL', 'STORAGE', 'DRAIN'], RG: ['SURFACE', 'SOIL'], GR: ['SURFACE', 'SOIL', 'DRAINMAT'], IT: ['SURFACE', 'STORAGE', 'DRAIN'],
  PP: ['SURFACE', 'PAVEMENT', 'SOIL', 'STORAGE', 'DRAIN'], RB: ['STORAGE', 'DRAIN'], RD: ['SURFACE', 'DRAIN'], VS: ['SURFACE'],
};
/** The layers that a kind may leave out: SWMM takes a thickness of 0 as no layer. */
const SPARE: Partial<Record<LidKind, readonly Layer[]>> = { BC: ['STORAGE', 'DRAIN'], IT: ['DRAIN'], PP: ['SOIL', 'DRAIN'] };
/** The layers whose thickness SWMM stops without (validateLidProc in lid.c). */
const NEEDED: Partial<Record<LidKind, readonly Layer[]>> = { BC: ['SOIL'], RG: ['SOIL'], GR: ['SOIL', 'DRAINMAT'], PP: ['PAVEMENT'], IT: ['STORAGE'] };

export type Unit = 'depth' | 'rate' | 'percent' | 'hours' | 'days' | '';
export interface Value {
  label: string;
  unit: Unit;
  /** What a new layer starts with, in metric units and in US ones. */
  start: readonly [string, string];
  /** The kinds that this number means something for. All of them, where nothing is said. */
  only?: readonly LidKind[];
  hint?: string;
  /** SWMM reads the line without it. */
  spare?: boolean;
}
const NOT_BARREL: readonly LidKind[] = ['BC', 'RG', 'GR', 'IT', 'PP', 'RD', 'VS'];
/** The numbers of each layer in the order of its line, after the name of the control and the word of the layer. */
export const VALUES: Record<Layer, readonly Value[]> = {
  SURFACE: [
    { label: 'Depth that water can stand', unit: 'depth', start: ['150', '6'], hint: 'To the top of the berm or the kerb.' },
    { label: 'Part of that room taken up by plants', unit: '', start: ['0', '0'], hint: 'From 0 to less than 1.' },
    { label: 'Roughness (Manning’s n)', unit: '', start: ['0.1', '0.1'], hint: 'With 0 here or as the slope, water above that depth is gone within one time step.' },
    { label: 'Slope of the surface', unit: 'percent', start: ['1', '1'] },
    { label: 'Side slope, run to rise', unit: '', start: ['5', '5'], only: ['VS'] },
  ],
  PAVEMENT: [
    { label: 'Thickness', unit: 'depth', start: ['150', '6'] },
    { label: 'Void ratio', unit: '', start: ['0.15', '0.15'], hint: 'Voids over solids.' },
    { label: 'Part that is solid paver', unit: '', start: ['0', '0'], hint: '0 for pavement that is porous all over.' },
    { label: 'Permeability', unit: 'rate', start: ['2500', '100'] },
    { label: 'Clogging factor', unit: '', start: ['0', '0'], hint: 'How many times its voids it treats before it is clogged. 0 for no clogging.' },
    { label: 'Days between cleanings', unit: 'days', start: ['0', '0'], spare: true, hint: '0 for never.' },
    { label: 'Part restored by a cleaning', unit: '', start: ['0', '0'], spare: true, hint: 'From 0 to 1.' },
  ],
  SOIL: [
    { label: 'Thickness', unit: 'depth', start: ['300', '12'] },
    { label: 'Porosity', unit: '', start: ['0.5', '0.5'] },
    { label: 'Field capacity', unit: '', start: ['0.2', '0.2'], hint: 'Below the porosity.' },
    { label: 'Wilting point', unit: '', start: ['0.1', '0.1'], hint: 'Below the field capacity.' },
    { label: 'Conductivity', unit: 'rate', start: ['12.7', '0.5'] },
    { label: 'Conductivity slope', unit: '', start: ['10', '10'] },
    { label: 'Suction head', unit: 'depth', start: ['88.9', '3.5'] },
  ],
  STORAGE: [
    { label: 'Thickness', unit: 'depth', start: ['300', '12'] },
    { label: 'Void ratio', unit: '', start: ['0.75', '0.75'], hint: 'Voids over solids.' },
    { label: 'Seepage into the ground', unit: 'rate', start: ['12.7', '0.5'], only: NOT_BARREL, hint: '0 for a lined bottom.' },
    { label: 'Clogging factor', unit: '', start: ['0', '0'], only: NOT_BARREL, hint: '0 for no clogging.' },
    { label: 'Covered', unit: '', start: ['YES', 'YES'], only: ['RB'], spare: true },
  ],
  DRAIN: [
    { label: 'Flow coefficient', unit: '', start: ['0', '0'], hint: '0 for no drain.' },
    { label: 'Flow exponent', unit: '', start: ['0.5', '0.5'], only: ['BC', 'IT', 'PP', 'RB'] },
    { label: 'Height of the drain above the bottom', unit: 'depth', start: ['0', '0'], only: ['BC', 'IT', 'PP', 'RB'] },
    { label: 'Dry hours before the barrel drains', unit: 'hours', start: ['6', '6'], only: ['RB'] },
    { label: 'Opens when the water stands', unit: 'depth', start: ['0', '0'], only: ['BC', 'IT', 'PP', 'RB'], spare: true, hint: '0 for a drain that is always open.' },
    { label: 'Closes when it is down to', unit: 'depth', start: ['0', '0'], only: ['BC', 'IT', 'PP', 'RB'], spare: true },
  ],
  DRAINMAT: [
    { label: 'Thickness', unit: 'depth', start: ['75', '3'] },
    { label: 'Void part', unit: '', start: ['0.5', '0.5'] },
    { label: 'Roughness (Manning’s n)', unit: '', start: ['0.1', '0.1'] },
  ],
};
/** How many numbers SWMM needs on the line of a layer. */
const FEWEST: Record<Layer, number> = { SURFACE: 5, PAVEMENT: 5, SOIL: 7, STORAGE: 4, DRAIN: 4, DRAINMAT: 3 };

export interface Lid {
  name: string;
  /** The kind as SWMM takes it, or nothing where no line says it. */
  kind: LidKind | null;
  layers: ReadonlyMap<Layer, readonly string[]>;
  /** The lines of pollutant removals, which this page keeps as they are. */
  removals: readonly Row[];
  /** What SWMM would stop at. */
  problem: string | null;
}

const begins = (word: string | undefined, keyword: string): boolean => word !== undefined && key(word).startsWith(keyword);
const amount = (word: string | undefined): number => numberOf(word) ?? 0;

/** What SWMM stops at when it reads the line of a layer. */
function lineProblem(layer: Layer, numbers: readonly string[], model: Model): string | null {
  const words = LAYER_WORDS[layer].toLowerCase();
  if (numbers.length < FEWEST[layer]) return `Its ${words} line has ${count(numbers.length, 'number')}, and SWMM needs ${FEWEST[layer]}.`;
  // A drain can name a curve as its ninth word, and a rain barrel says YES or NO as the last word of its storage.
  const checked = layer === 'DRAIN' ? numbers.slice(0, 6) : layer === 'STORAGE' ? numbers.slice(0, 4) : layer === 'PAVEMENT' ? numbers.slice(0, 7) : numbers.slice(0, FEWEST[layer]);
  const wrong = checked.find((word) => numberOf(word) === null || Number(word) < 0);
  if (wrong !== undefined) return `Its ${words} line has ${wrong} where a number that is not below 0 goes.`;
  if (layer === 'SURFACE' && amount(numbers[1]) >= 1) return 'Plants take up all the room at its surface: that part is below 1.';
  if (layer === 'PAVEMENT' && amount(numbers[6]) > 1) return 'A cleaning restores more than all of its pavement: that part is from 0 to 1.';
  if (layer === 'DRAIN' && numbers[6] !== undefined && !rowsOf(model, 'CURVES').some((row) => key(row[0] ?? '') === key(numbers[6] as string))) return `Its drain follows the curve ${numbers[6]}, which the model has not.`;
  return null;
}

/** What SWMM stops at once it has read every line of a control (validateLidProc in lid.c). */
function designProblem(kind: LidKind, layers: ReadonlyMap<Layer, readonly string[]>): string | null {
  const of = (layer: Layer, index: number): number => amount(layers.get(layer)?.[index]);
  const missing = (NEEDED[kind] ?? []).find((layer) => of(layer, 0) <= 0);
  if (missing) return `A ${KIND_WORDS[kind].toLowerCase()} needs a ${LAYER_WORDS[missing].toLowerCase()} with a thickness.`;
  if (kind === 'PP') {
    if (of('PAVEMENT', 3) <= 0) return 'Its pavement lets no water through: the permeability is more than 0.';
    if (of('PAVEMENT', 1) <= 0) return 'Its pavement has no voids: the void ratio is more than 0.';
    if (of('PAVEMENT', 2) > 1) return 'More than all of its pavement is solid paver: that part is from 0 to 1.';
  }
  if (of('SOIL', 0) > 0) {
    if (of('SOIL', 1) <= 0) return 'Its soil has no pores: the porosity is more than 0.';
    if (of('SOIL', 2) >= of('SOIL', 1)) return `The field capacity of its soil, ${layers.get('SOIL')?.[2]}, is not below its porosity, ${layers.get('SOIL')?.[1]}.`;
    if (of('SOIL', 3) >= of('SOIL', 2)) return `The wilting point of its soil, ${layers.get('SOIL')?.[3]}, is not below its field capacity, ${layers.get('SOIL')?.[2]}.`;
    if (of('SOIL', 4) <= 0) return 'Its soil lets no water through: the conductivity is more than 0.';
  }
  if (of('STORAGE', 0) > 0 && of('STORAGE', 1) <= 0) return 'Its storage has no voids: the void ratio is more than 0.';
  if (of('DRAIN', 4) > 0 && of('DRAIN', 4) <= of('DRAIN', 5)) return `Its drain opens at ${layers.get('DRAIN')?.[4]} and closes at ${layers.get('DRAIN')?.[5]}: it closes below where it opens.`;
  if (kind === 'VS' && (of('SURFACE', 0) <= 0 || of('SURFACE', 2) <= 0 || of('SURFACE', 3) <= 0)) return 'A swale needs a depth, a roughness and a slope, each more than 0.';
  return null;
}

const read = (model: Model): readonly Lid[] => once(model, 'lids', () => {
  const made = new Map<string, { name: string; kind: LidKind | null; layers: Map<Layer, readonly string[]>; removals: Row[]; problems: string[] }>();
  for (const row of rowsOf(model, 'LID_CONTROLS')) {
    const name = row[0] ?? '';
    const lid = made.get(key(name)) ?? { name, kind: null, layers: new Map<Layer, readonly string[]>(), removals: [], problems: [] };
    made.set(key(name), lid);
    if (row.length < 2) {
      lid.problems.push('One of its lines is its name and nothing else.');
      continue;
    }
    const kind = LID_KINDS.find((word) => begins(row[1], word));
    if (kind) {
      lid.kind = kind;
      continue;
    }
    const line = LINE_WORDS.find((word) => begins(row[1], word));
    if (line === undefined) lid.problems.push(`One of its lines begins with ${row[1]}, which is no kind of control and no layer.`);
    else if (line === 'REMOVALS') lid.removals.push(row);
    else {
      lid.layers.set(line, row.slice(2));
      const problem = lineProblem(line, row.slice(2), model);
      if (problem) lid.problems.push(problem);
    }
  }
  return [...made.values()].map(({ name, kind, layers, removals, problems }) => ({
    name, kind, layers, removals,
    problem: problems[0] ?? (kind === null ? 'No line says what kind of control it is.' : designProblem(kind, layers)),
  }));
});

/** The LID controls of a model, in the order of the file. */
export const lidsOf = (model: Model): readonly Lid[] => read(model);
export const lidNamed = (model: Model, name: string): Lid | undefined => lidsOf(model).find((one) => key(one.name) === key(name));

/** A layer as a new control has it, in the units of the model. */
const startOf = (layer: Layer, metric: boolean): string[] => VALUES[layer].filter((value) => !value.spare).map((value) => value.start[metric ? 0 : 1]);

/** Whether SWMM takes a rain barrel as covered: only a word that begins with YES says so (readStorageData in lid.c). */
export const isCovered = (lid: Lid): boolean => begins(lid.layers.get('STORAGE')?.[4], 'YES');

/** The lines of a control: its kind, then its layers from the top down, then what else the file had for it. */
function rowsFor({ name, kind, layers, removals }: Pick<Lid, 'name' | 'kind' | 'layers' | 'removals'>): string[][] {
  const order: readonly Layer[] = ['SURFACE', 'PAVEMENT', 'SOIL', 'STORAGE', 'DRAIN', 'DRAINMAT'];
  return [
    ...(kind === null ? [] : [[name, kind]]),
    ...order.flatMap((layer) => (layers.has(layer) ? [[name, layer, ...(layers.get(layer) as readonly string[])]] : [])),
    ...removals.map((row) => [name, ...row.slice(1)]),
  ];
}
const write = (doc: Doc, was: string, lid: Pick<Lid, 'name' | 'kind' | 'layers' | 'removals'>): Doc => replaceRows(doc, 'LID_CONTROLS', (row) => key(row[0] ?? '') === key(was), rowsFor(lid));

/** One number of a layer. A layer that the file has no line for gets one, with the rest as a new control has it. */
export function setLidValue(doc: Doc, name: string, layer: Layer, index: number, typed: string): Outcome {
  const model = modelOf(doc);
  const lid = lidNamed(model, name);
  const value = VALUES[layer][index];
  if (!lid || !value) return { problem: `The model has no LID control ${name}.` };
  let word = plain(typed.trim());
  if (layer === 'STORAGE' && index === 4) word = begins(word, 'YES') ? 'YES' : 'NO';
  else if (numberOf(word) === null) return { problem: word === '' ? 'It needs a number.' : `${word} is not a number.` };
  else if (Number(word) < 0) return { problem: 'It cannot be below 0.' };
  const now = [...(lid.layers.get(layer) ?? startOf(layer, isMetric(model)))];
  // A number past the end of the line needs the ones before it.
  while (now.length < index) now.push(VALUES[layer][now.length]?.start[isMetric(model) ? 0 : 1] ?? '0');
  if (now[index] === word) return doc;
  now[index] = word;
  const layers = new Map(lid.layers).set(layer, now);
  const written = write(doc, name, { ...lid, layers });
  // What makes a sound control one that SWMM stops at is not written. One that was wrong already is mended a number at a time.
  const problem = lid.problem === null ? lidNamed(modelOf(written), name)?.problem ?? null : null;
  return problem === null ? written : { problem };
}

/** Another kind for a control: the layers that the kind has not go, and the ones it needs come as a new control has them. */
export function setLidKind(doc: Doc, name: string, wanted: string): Outcome {
  const model = modelOf(doc);
  const lid = lidNamed(model, name);
  const kind = LID_KINDS.find((word) => word === key(wanted));
  if (!lid || !kind) return { problem: `SWMM knows no LID control of the kind ${wanted}.` };
  if (lid.kind === kind) return doc;
  const layers = new Map<Layer, readonly string[]>();
  for (const layer of LAYERS[kind]) {
    const had = lid.layers.get(layer);
    if (had) layers.set(layer, had);
    // A barrel that never empties and a roof whose downspouts take nothing are no use: each starts with a drain that does.
    else if (layer === 'DRAIN' && kind === 'RB') layers.set(layer, ['1', '0.5', '0', '6']);
    else if (layer === 'DRAIN' && kind === 'RD') layers.set(layer, [isMetric(model) ? '100' : '4', '0.5', '0', '6']);
    else if (!(SPARE[kind] ?? []).includes(layer) || layer === 'STORAGE') layers.set(layer, startOf(layer, isMetric(model)));
  }
  // SWMM takes a barrel as open to the rain unless its storage line ends with YES.
  const storage = layers.get('STORAGE');
  if (kind === 'RB' && storage && storage.length < 5) layers.set('STORAGE', [...storage, 'YES']);
  return write(doc, name, { ...lid, kind, layers });
}

/** A new control that SWMM takes as it stands: a bio-retention cell, in the units of the model. */
export function addLid(doc: Doc): { doc: Doc; name: string } {
  const model = modelOf(doc);
  const taken = new Set(lidsOf(model).map((one) => key(one.name)));
  let number = taken.size + 1;
  while (taken.has(key(`LID${number}`))) number += 1;
  const name = `LID${number}`;
  const layers = new Map<Layer, readonly string[]>((['SURFACE', 'SOIL', 'STORAGE'] as const).map((layer) => [layer, startOf(layer, isMetric(model))]));
  return { doc: addRows(doc, 'LID_CONTROLS', rowsFor({ name, kind: 'BC', layers, removals: [] })), name };
}

// ---------------------------------------------------------------- where a control is put

/** One line of [LID_USAGE]: a control in a subcatchment, with its place among the lines of the section. */
export interface Spot { at: number; subcatchment: string; lid: string; row: Row }
export const spotsOf = (model: Model): readonly Spot[] => once(model, 'lid-spots', () => rowsOf(model, 'LID_USAGE').map((row, at) => ({ at, subcatchment: row[0] ?? '', lid: row[1] ?? '', row })));
export const spotsFor = (model: Model, lid: string): readonly Spot[] => spotsOf(model).filter((spot) => key(spot.lid) === key(lid));

export type SpotField = 'subcatchment' | 'units' | 'area' | 'width' | 'wet' | 'paved' | 'rest' | 'back' | 'drain';
/** Where each field of a spot is on its line. */
const AT: Record<SpotField, number> = { subcatchment: 0, units: 2, area: 3, width: 4, wet: 5, paved: 6, back: 7, drain: 9, rest: 10 };
/** A line as long as SWMM needs it, with the words that say nothing where the file left them out. */
const filled = (row: Row, to: number): string[] => {
  const next = [...row];
  const quiet = ['', '', '1', '0', '0', '0', '0', '0', '*', '*', '0'];
  while (next.length <= to) next.push(quiet[next.length] ?? '0');
  return next;
};
export const spotValue = (spot: Spot, field: SpotField): string => {
  const word = spot.row[AT[field]] ?? (field === 'drain' ? '*' : '0');
  return field === 'drain' ? (word === '*' ? '' : word) : field === 'back' ? (amount(word) > 0 ? '1' : '0') : word;
};

const subcatchmentRow = (model: Model, name: string): Row | undefined => rowsOf(model, 'SUBCATCHMENTS').find((row) => key(row[0] ?? '') === key(name));
/** The ground of a subcatchment in the square metres or square feet that the area of a unit is in. */
const groundOf = (model: Model, name: string): number | null => {
  const area = numberOf(subcatchmentRow(model, name)?.[3]);
  return area === null ? null : area * (isMetric(model) ? 10_000 : 43_560);
};

/** What SWMM would stop at in the controls of each subcatchment, by its name (lid_readGroupParams and validateLidGroup in lid.c). */
export const spotProblems = (model: Model): ReadonlyMap<string, string> => once(model, 'lid-spot-problems', () => {
  const problems = new Map<string, string>();
  const sums = new Map<string, { name: string; area: number; paved: number; rest: number }>();
  const say = (name: string, words: string): void => {
    if (!problems.has(key(name))) problems.set(key(name), words);
  };
  for (const { subcatchment, lid, row } of spotsOf(model)) {
    const control = lidNamed(model, lid);
    if (row.length < 8) say(subcatchment, `The line that puts ${lid} into ${subcatchment} has ${count(row.length, 'word')}, and SWMM needs 8.`);
    else if (!subcatchmentRow(model, subcatchment)) say(subcatchment, `${lid} is put into ${subcatchment}, which is no subcatchment of the model.`);
    else if (!control) say(subcatchment, `${subcatchment} has the control ${lid}, which the model has not.`);
    else if (!/^[-+]?\d+/.test(row[2] ?? '') || Number.parseInt(row[2] as string, 10) < 0) say(subcatchment, `${row[2]} is no count of units of ${lid} in ${subcatchment}.`);
    if (problems.has(key(subcatchment)) || Number.parseInt(row[2] as string, 10) === 0) continue;
    const wrong = [3, 4, 5, 6, 7].find((i) => numberOf(row[i]) === null || Number(row[i]) < 0);
    if (wrong !== undefined) say(subcatchment, `The line that puts ${lid} into ${subcatchment} has ${row[wrong]} where a number that is not below 0 goes.`);
    else if (amount(row[5]) > 100 || amount(row[6]) > 100 || (row[10] !== undefined && (numberOf(row[10]) === null || amount(row[10]) < 0 || amount(row[10]) > 100))) say(subcatchment, `A percentage of ${lid} in ${subcatchment} is not from 0 to 100.`);
    else if (row[9] !== undefined && row[9] !== '*' && !subcatchmentRow(model, row[9]) && !(['JUNCTIONS', 'OUTFALLS', 'STORAGE', 'DIVIDERS'] as const).some((home) => rowsOf(model, home).some((node) => key(node[0] ?? '') === key(row[9] as string)))) say(subcatchment, `The drain of ${lid} in ${subcatchment} goes to ${row[9]}, which is no node and no subcatchment.`);
    else if (control?.kind === 'VS' && amount(row[4]) <= 0) say(subcatchment, `The swale ${lid} in ${subcatchment} needs a width that is more than 0.`);
    const sum = sums.get(key(subcatchment)) ?? { name: subcatchment, area: 0, paved: 0, rest: 0 };
    sums.set(key(subcatchment), { name: subcatchment, area: sum.area + Number.parseInt(row[2] as string, 10) * amount(row[3]), paved: sum.paved + amount(row[6]), rest: sum.rest + amount(row[10]) });
  }
  for (const { name, area, paved, rest } of sums.values()) {
    const ground = groundOf(model, name);
    const square = isMetric(model) ? 'm²' : 'ft²';
    if (ground !== null && area > 1.001 * ground) say(name, `The LID controls of ${name} cover ${Math.round(area).toLocaleString('en-CA')} ${square}, and it has ${Math.round(ground).toLocaleString('en-CA')} ${square} of ground.`);
    else if (paved > 100.1) say(name, `The LID controls of ${name} take ${paved}% of the water of its roofs and paving, which is more than all of it.`);
    else if (rest > 100.1) say(name, `The LID controls of ${name} take ${rest}% of the water of its open ground, which is more than all of it.`);
  }
  return problems;
});

/** Puts a control into a subcatchment: one unit of a twentieth of its ground at most, that takes a quarter of the water of its roofs and paving. */
export function addSpot(doc: Doc, lid: string, subcatchment: string): Outcome {
  const model = modelOf(doc);
  const row = subcatchmentRow(model, subcatchment);
  const control = lidNamed(model, lid);
  if (!row || !control) return { problem: row ? `The model has no LID control ${lid}.` : 'The model has no subcatchment to put it in.' };
  const metric = isMetric(model);
  const used = spotsOf(model).filter((spot) => key(spot.subcatchment) === key(subcatchment));
  const free = (groundOf(model, subcatchment) ?? 0) - used.reduce((sum, spot) => sum + Number.parseInt(spot.row[2] ?? '0', 10) * amount(spot.row[3]), 0);
  if (free <= 0) return { problem: `${row[0]} has no ground left for another control.` };
  const area = Math.min(metric ? 50 : 500, Math.floor(free / 20) || 1);
  const paved = Math.max(0, Math.min(25, 100 - used.reduce((sum, spot) => sum + amount(spot.row[6]), 0)));
  return addRows(doc, 'LID_USAGE', [[row[0] as string, control.name, '1', String(area), metric ? '5' : '15', '0', String(paved), '0', '*', '*', '0']]);
}

export function setSpot(doc: Doc, at: number, field: SpotField, typed: string): Outcome {
  const model = modelOf(doc);
  const spot = spotsOf(model)[at];
  if (!spot) return { problem: 'That line is gone.' };
  let word = plain(typed.trim());
  if (field === 'subcatchment') {
    const row = subcatchmentRow(model, word);
    if (!row) return { problem: `The model has no subcatchment ${word}.` };
    word = row[0] as string;
  } else if (field === 'drain') {
    word = word === '' ? '*' : word;
  } else if (field === 'units') {
    if (!/^\d+$/.test(word)) return { problem: 'The units are counted: 1, 2, 3.' };
  } else if (field === 'back') {
    word = word === '1' ? '1' : '0';
  } else if (numberOf(word) === null) return { problem: word === '' ? 'It needs a number.' : `${word} is not a number.` };
  else if (Number(word) < 0) return { problem: 'It cannot be below 0.' };
  else if ((field === 'wet' || field === 'paved' || field === 'rest') && Number(word) > 100) return { problem: 'A percentage is from 0 to 100.' };
  const next = filled(spot.row, AT[field]);
  if (next[AT[field]] === word && next.length === spot.row.length) return doc;
  next[AT[field]] = word;
  let i = -1;
  const written = changeRows(doc, 'LID_USAGE', () => {
    i += 1;
    return i === at ? next : undefined;
  });
  // A change that makes SWMM stop where it ran is not written.
  const [before, after] = [spotProblems(model), spotProblems(modelOf(written))];
  const fresh = [key(spot.subcatchment), key(next[0] as string)].flatMap((name) => (after.has(name) && !before.has(name) ? [after.get(name) as string] : []));
  return fresh[0] === undefined ? written : { problem: fresh[0] };
}

export function removeSpot(doc: Doc, at: number): Doc {
  let i = -1;
  return changeRows(doc, 'LID_USAGE', () => {
    i += 1;
    return i === at ? null : undefined;
  });
}

/** Takes a control out of the model. One that a subcatchment has stays, and the page says where it is. */
export function removeLid(doc: Doc, name: string): Outcome {
  const model = modelOf(doc);
  const lid = lidNamed(model, name);
  if (!lid) return doc;
  const places = [...new Set(spotsFor(model, name).map((spot) => spot.subcatchment))];
  if (places.length > 0) return { problem: `${lid.name} is in ${places.length <= 3 ? list(places) : `${places.slice(0, 3).join(', ')} and ${places.length - 3} more`}. Take it out of ${places.length === 1 ? 'that' : 'those'} first.` };
  return changeRows(doc, 'LID_CONTROLS', (row) => (key(row[0] ?? '') === key(name) ? null : undefined));
}

/** Another name for a control, on its own lines and where subcatchments have it. */
export function renameLid(doc: Doc, name: string, typed: string): Outcome {
  const model = modelOf(doc);
  const lid = lidNamed(model, name);
  const wanted = typed.trim();
  if (!lid) return { problem: `The model has no LID control ${name}.` };
  if (wanted === lid.name) return doc;
  if (wanted === '') return { problem: 'An LID control needs a name.' };
  if (/[\s;"[\]]/.test(wanted)) return { problem: 'A name is one word, without spaces, semicolons, quotes or square brackets.' };
  if (lidsOf(model).some((one) => key(one.name) === key(wanted) && key(one.name) !== key(name))) return { problem: `Another LID control is called ${wanted} already.` };
  const swap = (at: number) => (row: Row): string[] | undefined => (key(row[at] ?? '') === key(name) ? row.map((word, i) => (i === at ? wanted : word)) : undefined);
  return changeRows(changeRows(doc, 'LID_CONTROLS', swap(0)), 'LID_USAGE', swap(1));
}

/** How much of a subcatchment a spot covers, in the unit of its area and as a part of the ground. */
export function coverOf(model: Model, spot: Spot): { area: number; part: number | null } {
  const area = Number.parseInt(spot.row[2] ?? '0', 10) * amount(spot.row[3]);
  const ground = groundOf(model, spot.subcatchment);
  return { area, part: ground === null || ground <= 0 ? null : area / ground };
}
