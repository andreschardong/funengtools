// A second look at a model: what SWMM would stop at, what it runs with and warns of, and what it runs with and says
// nothing about though a person would want to know. The checks that have a warning of SWMM's own are made as SWMM makes
// them (link.c, node.c, flowrout.c), in feet and in its order of sums, so the page can say them before a run. The tests
// ask the engine whether it agrees.
import { hasElevationOffsets, isDynamic, isMetric, key, numberOf, rowsOf } from '../../compare/model';
import type { Model, Row, Section } from '../../compare/model';
import { count } from '../../compare/words';
import { balanceIn } from '../results/report';
import { modelOf } from './doc';
import type { Doc } from './doc';
import { aquifersOf, groundwaterOf, restingOn } from './groundwater';
import { lidsOf, spotsFor } from './lids';
import { gaugeStops, roughRain } from './gauges';
import { KIND_NAME, tableHazard, tableProblem, tablesOf, usesOf } from './named';
import { HOME, find, namesOf, optionText, rowOf, troubleOf, write } from './objects';
import { evaporationHazards, evaporationOf, idleRecovery } from './evaporation';
import { hydrographsOf, leakOf, leaksCount, leaksLeftOut, strayLeaks, takersOf } from './rdii';
import { mentionsIn, rulesOf } from './rules';
import type { Table } from './named';
import type { Kind, Ref } from './objects';
import { airOf, lyingOn, packTrouble, snowpacksOf } from './snow';

export const FINDING_KINDS = ['stops', 'run', 'wrong', 'uphill', 'flat', 'gentle', 'steep', 'offset', 'rim', 'crest', 'smaller', 'deadend', 'alone', 'ground', 'never', 'unused'] as const;
export type FindingKind = typeof FINDING_KINDS[number];
/** What each kind of finding is called at the head of its list. The lists come in the order of `FINDING_KINDS`. */
export const FINDING_TITLES: Record<FindingKind, string> = {
  stops: 'SWMM would stop here',
  run: 'From the last run',
  wrong: 'Goes wrong without a word',
  uphill: 'Pipes that run uphill',
  flat: 'Pipes with no fall',
  gentle: 'Pipes below the least slope',
  steep: 'Pipes that fall more than they are long',
  offset: 'Ends set below the bottom of their node',
  rim: 'Rims below the top of what leaves',
  crest: 'Openings below the node they lead to',
  smaller: 'Pipes smaller than what comes in',
  deadend: 'Nodes with no way out',
  alone: 'Nodes with no link',
  ground: 'Ground that nothing runs off',
  never: 'Asked for, and it never happens',
  unused: 'Not used by anything',
};

/** What goes for every finding of a kind, under the head of its list. */
export const FINDING_NOTES: Record<FindingKind, string> = {
  stops: 'SWMM does not run a model that has these.',
  run: 'What SWMM said, or showed, when it ran the model as it is now.',
  wrong: 'SWMM runs with these and has no warning for them, and its numbers are not what the file means.',
  uphill: 'SWMM’s dynamic wave runs such a pipe all the same. Water that runs down it, from its end to its start, has a minus in the results. A pipe that was drawn the wrong way round looks just like this.',
  flat: 'SWMM gives each a fall of 0.001 ft, a third of a millimetre, and says so in its report (warning 04).',
  gentle: 'SWMM works with the least slope in their place, and says so in its report (warning 05).',
  steep: 'SWMM takes the fall over the length for their slope, and says so in its report (warning 08). A length that was never typed in looks just like this.',
  offset: 'SWMM says so in its report (warning 03).',
  rim: 'SWMM says so in its report (warning 02). Water then comes out at the raised rim, not at the depth that the node was given.',
  crest: 'SWMM says so in its report (warning 10).',
  smaller: 'Nothing forbids it. It is a usual place for water to back up.',
  deadend: 'SWMM counts the ways out of a node by how its links are drawn.',
  alone: '',
  ground: 'SWMM does not stop at these and has no warning for them.',
  never: '',
  unused: 'SWMM reads them and does nothing with them.',
};

export interface Finding {
  kind: FindingKind;
  /** The part to show on the map, or nothing where it is about the whole model or a table. */
  ref: Ref | null;
  says: string;
  /** The number of the warning of SWMM that says the same thing in its report. */
  warning?: number;
}

/** A foot in metres, and SWMM's least fall of a conduit in feet (MIN_DELTA_Z in link.c). */
const FOOT = 0.3048;
const LEAST_FALL = 0.001;
/** SWMM's generic small value (consts.h), which is the height of a link that has no shape. */
const TINY = 1e-6;

/** The shapes whose first size is their whole height. SWMM turns some into feet by a division and the rest by a product, and the two can differ in the last digit. */
const DIVIDED = new Set(['CIRCULAR', 'FORCE_MAIN', 'EGG', 'HORSESHOE', 'GOTHIC', 'CATENARY', 'SEMIELLIPTICAL', 'BASKETHANDLE', 'SEMICIRCULAR']);
const TIMES = new Set(['FILLED_CIRCULAR', 'RECT_CLOSED', 'RECT_OPEN', 'RECT_TRIANGULAR', 'RECT_ROUND', 'MODBASKETHANDLE', 'TRAPEZOIDAL', 'TRIANGULAR', 'PARABOLIC', 'POWER', 'CUSTOM']);

/** A model's lengths in feet, by SWMM's own two ways of getting there. */
function feetOf(model: Model): { times: (value: number) => number; over: (value: number) => number; back: (value: number) => number } {
  const ucf = isMetric(model) ? FOOT : 1;
  return { times: (value) => value * (1 / ucf), over: (value) => value / ucf, back: (value) => value * ucf };
}

/** The height of a link in feet, or nothing where the file alone does not give it. */
function heightOf(model: Model, link: string): number | null {
  const shape = rowOf(model, 'XSECTIONS', link);
  const [name, size] = [key(shape?.[1] ?? ''), numberOf(shape?.[2])];
  if (size === null || size <= 0) return null;
  const feet = feetOf(model);
  return DIVIDED.has(name) ? feet.over(size) : TIMES.has(name) ? feet.times(size) : null;
}

/** The bottom of a node in feet. */
function bottomOf(model: Model, node: string | undefined): number | null {
  const ref = node === undefined ? null : find(model, 'node', node);
  const level = ref ? numberOf(rowOf(model, HOME[ref.kind], ref.id)?.[1]) : null;
  return level === null ? null : feetOf(model).times(level);
}

/**
 * The height of an end over the bottom of its node, in feet, as SWMM takes it: a level below the node is the bottom, and
 * SWMM warns of it. `exact` says how SWMM turned the word into feet.
 */
function heightAt(model: Model, word: string | undefined, bottom: number, exact: 'times' | 'over', conduit: boolean): { height: number; below: number } {
  const feet = feetOf(model);
  if (hasElevationOffsets(model)) {
    const level = word === undefined || word.startsWith('*') ? null : numberOf(word);
    if (level === null) return { height: 0, below: 0 };
    const offset = feet[exact](level) - bottom;
    if (offset >= 0) return { height: offset, below: 0 };
    return offset >= -LEAST_FALL ? { height: 0, below: 0 } : { height: 0, below: -offset };
  }
  const offset = feet[exact](numberOf(word ?? '0') ?? 0);
  // Only a conduit is looked at for a height below 0.
  return conduit && offset < 0 ? { height: 0, below: -offset } : { height: offset, below: 0 };
}

/** A conduit as SWMM lays it (conduit_validate and conduit_getSlope in link.c). Lengths are in feet. */
export interface Laid {
  id: string;
  from: string;
  to: string;
  /** The heights of its two ends over the bottoms of their nodes. */
  heights: readonly [number, number];
  /** The levels of its two ends. */
  levels: readonly [number, number];
  /** How far each end was set below its node, before SWMM took the bottom. */
  below: readonly [number, number];
  length: number;
  /** Less fall than SWMM's least, which it then takes. */
  flat: boolean;
  /** As much fall as length. */
  steep: boolean;
  /** Below the least slope of the options, which SWMM then takes. */
  gentle: boolean;
  /** The start lower than the end. */
  uphill: boolean;
  /** The slope that SWMM works with, without its sign. */
  slope: number;
}

export function laidOf(model: Model, row: Row): Laid | null {
  const [id, from, to] = row;
  if (id === undefined || from === undefined || to === undefined || row.length < 7) return null;
  const feet = feetOf(model);
  const [first, second, long] = [bottomOf(model, from), bottomOf(model, to), numberOf(row[3])];
  if (first === null || second === null || long === null || long <= 0) return null;
  const [start, end] = [heightAt(model, row[5], first, 'times', true), heightAt(model, row[6], second, 'times', true)];
  const length = feet.times(long);
  const levels = [start.height + first, end.height + second] as const;
  let fall = Math.abs(levels[0] - levels[1]);
  const flat = fall < LEAST_FALL;
  if (flat) fall = LEAST_FALL;
  const steep = fall >= length;
  let slope = steep ? fall / length : fall / Math.sqrt(length * length - fall * fall);
  const least = (numberOf(optionText(model, 'MIN_SLOPE')) ?? 0) * (1 / 100);
  const gentle = least > 0 && slope < least;
  if (gentle) slope = least;
  // With a least slope and a wave that only runs downhill, SWMM keeps the slope it has put in, whichever way the pipe runs.
  const uphill = gentle && !isDynamic(model) ? false : levels[0] < levels[1];
  return { id, from, to, heights: [start.height, end.height], levels, below: [start.below, end.below], length, flat, steep, gentle, uphill, slope };
}

/** An orifice, a weir or an outlet: where its opening starts, in feet over the bottom of the node it leaves. */
interface Opening { id: string; kind: Kind; from: string; to: string; height: number; below: number; lower: number | null }
const OPENINGS: readonly (readonly [Section, Kind, number, 'times' | 'over'])[] = [['ORIFICES', 'orifice', 4, 'over'], ['WEIRS', 'weir', 4, 'times'], ['OUTLETS', 'outlet', 3, 'over']];
function openingsOf(model: Model): Opening[] {
  return OPENINGS.flatMap(([section, kind, at, exact]) => rowsOf(model, section).flatMap((row) => {
    const [id, from, to] = row;
    const bottom = bottomOf(model, from);
    if (id === undefined || from === undefined || to === undefined || bottom === null) return [];
    const { height, below } = heightAt(model, row[at], bottom, exact, false);
    const next = bottomOf(model, to);
    // SWMM's test, in its own order of sums: the bottom of the first node and the height, against the bottom of the second.
    return [{ id, kind, from, to, height, below, lower: next !== null && bottom + height < next ? next - bottom : null }];
  }));
}

const LINKS: readonly Section[] = ['CONDUITS', 'PUMPS', 'ORIFICES', 'WEIRS', 'OUTLETS'];
const begins = (word: string | undefined, keyword: string): boolean => word !== undefined && key(word).startsWith(keyword);
const some = (names: readonly string[]): string => `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`;

/** What the file alone says, before any run. */
export function auditOf(doc: Doc): Finding[] {
  const model = modelOf(doc);
  const found: Finding[] = [];
  const say = (kind: FindingKind, ref: Ref | null, says: string, warning?: number): void => {
    found.push(warning === undefined ? { kind, ref, says } : { kind, ref, says, warning });
  };
  // What SWMM would stop at: the page's own first look, and the lines that the Data tab marks.
  for (const says of troubleOf(model)) say('stops', null, says);
  if (namesOf(model, 'node').length === 0) return found;

  const feet = feetOf(model);
  const unit = isMetric(model) ? 'm' : 'ft';
  const dynamic = isDynamic(model);
  const shown = (inFeet: number): string => `${write(feet.back(inFeet), 3)} ${unit}`;
  const level = (inFeet: number): string => write(feet.back(inFeet), 3);

  const called = ({ kind, name }: Table): string => `${KIND_NAME[kind].charAt(0).toUpperCase()}${KIND_NAME[kind].slice(1)} ${name}`;
  for (const table of tablesOf(model)) {
    const problem = tableProblem(model, table);
    const hazard = problem === null ? tableHazard(model, table) : null;
    if (problem !== null) say('stops', null, `${called(table)}: ${problem}`);
    if (hazard !== null) say('wrong', null, `${called(table)}: ${hazard}`);
  }
  for (const pack of snowpacksOf(model)) if (pack.problem) say('stops', null, `Snow pack ${pack.name}: ${pack.problem}`);
  const air = airOf(model);
  if (air.problem) say('stops', null, air.problem);
  const evaporation = evaporationOf(model);
  if (evaporation.problem) say('stops', null, evaporation.problem);
  for (const says of evaporationHazards(doc)) say('wrong', null, says);
  for (const { gauge, says, byEvaporation } of gaugeStops(doc)) if (!byEvaporation || evaporation.problem === null) say('stops', { kind: 'gage', id: gauge }, says);
  for (const aquifer of aquifersOf(model)) if (aquifer.problem) say('stops', null, `Aquifer ${aquifer.name}: ${aquifer.problem}`);
  for (const lid of lidsOf(model)) if (lid.problem) say('stops', null, `LID control ${lid.name}: ${lid.problem}`);
  for (const hydrograph of hydrographsOf(model)) if (hydrograph.problem) say('stops', null, `Unit hydrograph ${hydrograph.name}: ${hydrograph.problem}`);
  for (const node of namesOf(model, 'node')) {
    const leak = leakOf(model, node);
    if (leak?.problem) say('stops', find(model, 'node', node) ?? null, `${node}: ${leak.problem}`);
  }
  for (const node of strayLeaks(model)) say('stops', null, `A line gives the rain that leaks in at ${node}, which is no node of the model.`);
  // A unit hydrograph that SWMM works with and does not take as the file means it. Whether SWMM has the rain of a gauge as
  // it falls is the same for all that answer to it.
  const rains = namesOf(model, 'gage');
  const rough = new Set<string>();
  for (const { name, gauge, problem, still, cut } of hydrographsOf(model)) {
    if (problem !== null || takersOf(model, name).length === 0 || !leaksCount(model)) continue;
    const heard = rains.find((one) => key(one) === key(gauge)) ?? rains[0];
    if (still !== null) {
      say('wrong', null, `Unit hydrograph ${name}: ${still} ${heard === undefined ? 'Put a rain gauge on the map.' : 'The Data tab has a button for it.'}`);
    } else if (heard !== undefined && !rough.has(heard)) {
      rough.add(heard);
      const rain = roughRain(doc, heard);
      if (rain !== null) say('wrong', { kind: 'gage', id: heard }, rain);
    }
    if (cut) say('wrong', null, `Unit hydrograph ${name}: ${cut}`);
  }
  // The control rules: a rule can name a part that is gone, and be otherwise to SWMM than to a person. A series that a gauge
  // reads as well is said of the gauge, above.
  const { rules, named, stray } = rulesOf(doc);
  for (const { text, problem } of stray) say('stops', null, `${text === '' ? 'Control rules:' : `The control rules have the line “${text}”.`} ${problem}`);
  for (const { kind, name, problem, hazard } of named) {
    const says = problem ?? hazard;
    const about = name === '' ? `The control rules have the line “${kind}”.` : `${kind === 'VARIABLE' ? 'Named value' : 'Formula'} ${name}:`;
    if (says !== null) say(problem === null ? 'wrong' : 'stops', null, `${about} ${says}`);
  }
  for (const rule of rules) {
    const about = rule.name === '' ? 'A control rule' : `Control rule ${rule.name}`;
    const stops = [...rule.problems, ...rule.clauses.flatMap(({ problem, isShared }) => (problem === null || isShared ? [] : [problem]))];
    const others = [rule.hazard, ...rule.clauses.map(({ problem, hazard }) => (problem === null ? hazard : null))].filter((says) => says !== null);
    for (const says of new Set(stops)) say('stops', null, `${about}: ${says}`);
    for (const says of new Set(others)) say('wrong', null, `${about}: ${says}`);
    if (rule.idle !== null) say('never', null, `${about}: ${rule.idle}`);
  }
  for (const [id] of rowsOf(model, 'SUBCATCHMENTS')) {
    if (id === undefined) continue;
    const ref: Ref = { kind: 'subcatchment', id };
    const under = groundwaterOf(model, id);
    if (under?.problem) say('stops', ref, `${id}: ${under.problem}`);
    const pack = packTrouble(model, id);
    if (pack) say('stops', ref, `${id}: ${pack}`);
  }

  // The links at each node, as they are drawn: SWMM counts the ways out of a node by that, whichever way the water runs.
  const leaving = new Map<string, string[]>();
  const arriving = new Map<string, string[]>();
  const put = (map: Map<string, string[]>, node: string | undefined, link: string): void => {
    if (node !== undefined) map.set(key(node), [...(map.get(key(node)) ?? []), link]);
  };
  for (const section of LINKS) {
    for (const row of rowsOf(model, section)) {
      if (row[0] === undefined) continue;
      put(leaving, row[1], row[0]);
      put(arriving, row[2], row[0]);
    }
  }
  const out = (node: string): string[] => leaving.get(key(node)) ?? [];
  const into = (node: string): string[] => arriving.get(key(node)) ?? [];

  // The rim that a node needs for the tops of its links, as link_validate raises it.
  const needs = new Map<string, { depth: number; link: string }>();
  const raise = (node: string, depth: number, link: string): void => {
    const now = needs.get(key(node));
    if (!now || depth > now.depth) needs.set(key(node), { depth, link });
  };

  const pipes = rowsOf(model, 'CONDUITS').flatMap((row) => laidOf(model, row) ?? []);
  const round = (link: string): number | null => (key(rowOf(model, 'XSECTIONS', link)?.[1] ?? '') === 'CIRCULAR' ? numberOf(rowOf(model, 'XSECTIONS', link)?.[2]) : null);
  const dummy = (link: string): boolean => key(rowOf(model, 'XSECTIONS', link)?.[1] ?? '') === 'DUMMY';
  for (const pipe of pipes) {
    const { id } = pipe;
    const ref: Ref = { kind: 'conduit', id };
    for (const [at, node] of [[0, pipe.from], [1, pipe.to]] as const) {
      if (pipe.below[at] > 0) say('offset', ref, `The end of ${id} at ${node} is set ${shown(pipe.below[at])} below the bottom of the node. SWMM takes the bottom.`, 3);
    }
    if (pipe.flat) say('flat', ref, `${id} is flat: both ends at ${level(pipe.levels[0])}.`, 4);
    // flowrout.c: a wave that only runs downhill stops at a pipe whose start is the lower end, by however little.
    if (pipe.uphill && !dynamic && !dummy(id)) say('stops', ref, `${id} runs uphill, from ${level(pipe.levels[0])} to ${level(pipe.levels[1])}. SWMM runs that only with its dynamic wave.`);
    else if (pipe.uphill && !pipe.flat) say('uphill', ref, `${id} starts at ${level(pipe.levels[0])} and ends at ${level(pipe.levels[1])}, ${shown(pipe.levels[1] - pipe.levels[0])} higher.`);
    if (pipe.steep) say('steep', ref, `${id} falls ${shown(Math.abs(pipe.levels[0] - pipe.levels[1]))} and is ${shown(pipe.length)} long.`, 8);
    if (pipe.gentle) say('gentle', ref, `${id} has less than the least slope of the options, ${optionText(model, 'MIN_SLOPE')}%.`, 5);
    const height = heightOf(model, id);
    if (height !== null) {
      raise(pipe.from, pipe.heights[0] + height, id);
      raise(pipe.to, pipe.heights[1] + height, id);
    }
    // A pipe that is smaller than one that ends where it starts. Round pipes only: the sizes of other shapes do not compare.
    const own = round(id);
    if (own !== null && !pipe.uphill) {
      const larger = into(pipe.from).filter((other) => rowOf(model, 'CONDUITS', other) !== undefined).map((other) => ({ name: other, size: round(other) ?? 0 })).filter((other) => other.size > own + 1e-9).sort((a, b) => b.size - a.size)[0];
      if (larger) say('smaller', ref, `${id} is ${own} ${unit} across and takes the water of ${larger.name}, which is ${larger.size} ${unit}.`);
    }
  }

  for (const opening of openingsOf(model)) {
    const ref: Ref = { kind: opening.kind, id: opening.id };
    if (opening.below > 0) say('offset', ref, `The opening of ${opening.id} is set ${shown(opening.below)} below the bottom of ${opening.from}. SWMM takes the bottom.`, 3);
    if (opening.lower !== null) say('crest', ref, `The opening of ${opening.id} lies ${shown(opening.lower - opening.height)} below the bottom of ${opening.to}, the node it leads to.${dynamic ? ' SWMM raises it to that.' : ''}`, 10);
    if (!dynamic && find(model, 'node', opening.from)?.kind !== 'storage') say('stops', ref, `${opening.id} leaves ${opening.from}, which is no storage node. SWMM runs that only with its dynamic wave.`);
    // A bottom orifice raises no rim, and an outlet has no height to speak of.
    if (opening.kind === 'orifice' && begins(rowOf(model, 'ORIFICES', opening.id)?.[3], 'BOTTOM')) continue;
    const height = opening.kind === 'outlet' ? TINY : heightOf(model, opening.id);
    // With its dynamic wave SWMM has raised a low opening before it looks at the rim.
    if (height !== null) raise(opening.from, (dynamic && opening.lower !== null ? opening.lower : opening.height) + height, opening.id);
  }

  for (const id of namesOf(model, 'node')) {
    const ref = find(model, 'node', id);
    if (!ref) continue;
    const row = rowOf(model, HOME[ref.kind], id);
    const [leaves, ends] = [out(id), into(id)];
    if (ref.kind === 'outfall') {
      // flowrout.c: an outfall has one link, whichever way it is drawn; with a wave that only runs downhill, none that leaves it.
      if (leaves.length + ends.length > 1) say('stops', ref, `${id} has ${count(leaves.length + ends.length, 'link')}: ${some([...ends, ...leaves])}. SWMM stops at an outfall with more than one.`);
      else if (!dynamic && leaves.length > 0) say('stops', ref, `${leaves[0]} leaves the outfall ${id}. SWMM runs that only with its dynamic wave.`);
    } else if (!dynamic && leaves.length > (ref.kind === 'divider' ? 2 : 1) && ref.kind !== 'storage') {
      say('stops', ref, `${count(leaves.length, 'link')} leave ${id}: ${some(leaves)}. SWMM runs that only with its dynamic wave.`);
    }
    if (leaves.length + ends.length === 0) {
      say('alone', ref, ref.kind === 'outfall' || ref.kind === 'storage' ? `No link starts or ends at ${id}.`
        : `No link starts or ends at ${id}. ${dynamic ? 'Water that is put into it can only rise there.' : 'SWMM takes the water that is put into it out of the model, as at an outfall, and says nothing.'}`);
    } else if (leaves.length === 0 && ref.kind !== 'outfall') {
      say('deadend', ref, `${count(ends.length, 'link')} ${ends.length === 1 ? 'ends' : 'end'} at ${id} and none starts there. ${ref.kind === 'storage' ? 'It can only fill.'
        : dynamic ? 'Water that gets there can go back up a pipe or out at the top, and nowhere else.' : 'SWMM takes the water that gets there out of the model, as at an outfall, and says nothing.'}`);
    }
    // node_validate: the rim goes up to the top of the highest link, and SWMM says so where the node had a depth of its own.
    const need = needs.get(key(id));
    const depth = numberOf(row?.[2]);
    const raised = ref.kind === 'junction' || (ref.kind === 'storage' && (numberOf(row?.[begins(row?.[4], 'TABULAR') ? 6 : 8]) ?? 0) > 0);
    if (need && raised && depth !== null && depth > 0 && need.depth > feet.times(depth)) {
      // A node just as deep as its pipe is high: SWMM turns the two into feet in two ways, and they can differ in the last digit.
      say('rim', ref, shown(need.depth) === `${write(depth, 3)} ${unit}` ? `${id} is ${write(depth, 3)} ${unit} deep, which is just the top of ${need.link}. In SWMM’s feet the top comes out a hair higher, and it raises the rim by that.`
        : `${id} is ${write(depth, 3)} ${unit} deep, and the top of ${need.link} is ${shown(need.depth)} over its bottom. SWMM raises the rim to that.`, 2);
    }
  }

  // Ground with no width or no slope: SWMM lets nothing run off it, and says nothing.
  for (const row of rowsOf(model, 'SUBCATCHMENTS')) {
    const id = row[0];
    if (id === undefined) continue;
    const [width, slope] = [numberOf(row[5]), numberOf(row[6])];
    const what = width !== null && width <= 0 ? 'a width of 0' : slope !== null && slope <= 0 ? 'a slope of 0' : null;
    if (what) say('ground', { kind: 'subcatchment', id }, `${id} has ${what}, so nothing runs off it: the rain stays where it fell.`);
  }

  // What the model asks for and never sees happen.
  if (air.source === 'none' && snowpacksOf(model).some((pack) => lyingOn(model, pack.name).length > 0)) {
    say('never', null, 'Snow packs lie on the ground and the air follows no temperature, so nothing ever falls as snow. The Data tab has the air, under Snow packs.');
  }
  for (const pack of snowpacksOf(model)) if (pack.hazard) say('never', null, `Snow pack ${pack.name}: ${pack.hazard}`);
  const drying = idleRecovery(model);
  if (drying !== null) say('never', null, drying);
  // Rain that leaks in and brings nothing: an area of 0, a response with no time to its peak, a model that says to leave it out.
  const leaking = namesOf(model, 'node').filter((node) => leakOf(model, node)?.problem === null);
  for (const node of leaking) if (numberOf(leakOf(model, node)?.area) === 0) say('never', find(model, 'node', node) ?? null, `${node} takes the rain that leaks in from an area of 0, which brings nothing.`);
  for (const hydrograph of hydrographsOf(model)) if (hydrograph.idle && takersOf(model, hydrograph.name).length > 0) say('never', null, `Unit hydrograph ${hydrograph.name}: ${hydrograph.idle}`);
  const leftOut = leaksLeftOut(model);
  if (leaking.length > 0 && leftOut) say('never', null, `Nodes take rain that leaks in, and ${leftOut}: the unit hydrographs do nothing in this run.`);
  const builds = rowsOf(model, 'BUILDUP').some((row) => row.length >= 3 && !begins(row[2], 'NONE'));
  if (builds && (numberOf(optionText(model, 'DRY_DAYS')) ?? 0) <= 0 && rowsOf(model, 'LOADINGS').length === 0) {
    say('never', null, 'Pollutants build up on the ground, and the run starts after 0 dry days with nothing on the ground: there is nothing yet to wash off. The form of the model has the dry days before the run.');
  }

  // What the model has and nothing uses.
  const gauges = new Set(rowsOf(model, 'SUBCATCHMENTS').map((row) => key(row[1] ?? '')));
  // A unit hydrograph answers to a gauge as well: the one that it names, or the first of the model where it names none.
  const answered = new Set(hydrographsOf(model).map((one) => key(one.gauge === '' ? namesOf(model, 'gage')[0] ?? '' : one.gauge)));
  // Of one that only a rule looks at it is said above what that comes to.
  for (const { family, id } of mentionsIn(doc)) if (family === 'gage') answered.add(key(id));
  for (const id of namesOf(model, 'gage')) if (!gauges.has(key(id)) && !answered.has(key(id))) say('unused', { kind: 'gage', id }, `No subcatchment takes its rain from ${id}${hydrographsOf(model).length > 0 ? ', and no unit hydrograph answers to it' : ''}.`);
  for (const hydrograph of hydrographsOf(model)) if (takersOf(model, hydrograph.name).length === 0) say('unused', null, `No node takes water by the unit hydrograph ${hydrograph.name}.`);
  for (const aquifer of aquifersOf(model)) if (restingOn(model, aquifer.name).length === 0) say('unused', null, `No subcatchment sits on the aquifer ${aquifer.name}.`);
  for (const pack of snowpacksOf(model)) if (lyingOn(model, pack.name).length === 0) say('unused', null, `No subcatchment has the snow pack ${pack.name}.`);
  for (const lid of lidsOf(model)) if (spotsFor(model, lid.name).length === 0) say('unused', null, `No subcatchment has the LID control ${lid.name}.`);
  for (const table of tablesOf(model)) if (usesOf(doc, table.kind, table.name).length === 0) say('unused', null, `Nothing uses the ${KIND_NAME[table.kind]} ${table.name}.`);
  return found;
}

/** What a warning of SWMM names, to find it on the map. */
const WARNED: Record<number, 'node' | 'link' | 'gage' | 'rule' | null> = { 1: 'gage', 2: 'node', 3: 'link', 4: 'link', 5: 'link', 6: null, 7: null, 8: 'link', 9: 'gage', 10: 'link', 11: 'rule', 12: 'link' };
/** A warning of SWMM in the words of the page. The name it gives goes in for `$`. */
const WARNING_WORDS: Record<number, string> = {
  1: 'SWMM cut its wet-weather step to the interval of the rain gauge $.',
  2: 'SWMM raised the rim of $ to the top of its highest link.',
  3: 'An end of $ was set below the bottom of its node, and SWMM took the bottom.',
  4: '$ had no fall, and SWMM gave it its least.',
  5: 'SWMM gave $ the least slope of the options.',
  6: 'SWMM made the dry-weather step as long as the wet-weather step.',
  7: 'SWMM cut the routing step to the wet-weather step.',
  8: '$ falls more than it is long.',
  9: 'The series of the rain gauge $ has longer intervals than the gauge says.',
  10: 'The opening of $ lies below the bottom of the node it leads to.',
  11: 'The control rule $ compares two things that are not of one kind.',
  12: 'SWMM took the inlet off $: its shape has no room for one.',
};

export interface Warning { number: number; id: string }
/** The warnings in a report of SWMM, each once. */
export function warningsIn(report: string): Warning[] {
  const seen = new Set<string>();
  const found: Warning[] = [];
  for (const match of report.matchAll(/WARNING (\d+): ([^\r\n]*)/g)) {
    const number = Number(match[1]);
    // The name is the last word of the line, where the warning has one.
    const id = WARNED[number] ? (match[2] ?? '').trim().split(/\s+/).at(-1) ?? '' : '';
    const sign = `${number} ${key(id)}`;
    if (seen.has(sign)) continue;
    seen.add(sign);
    found.push({ number, id });
  }
  return found;
}

/** A balance of SWMM's report, in percent: more than this off and the page says so. */
const OFF = 5;
/** The share of routing steps that SWMM left without an answer, in percent: more than this and the page says so. */
const UNSETTLED = 5;
const BALANCES: readonly (readonly [heading: string, words: string])[] = [['Runoff Quantity Continuity', 'runoff'], ['Flow Routing Continuity', 'flow routing'], ['Groundwater Continuity', 'groundwater']];

/**
 * What the last run adds: the warnings of SWMM that the file did not already give away, a balance of water that does not
 * close, and steps that SWMM left without settling on an answer.
 */
export function auditOfRun(report: string, model: Model, before: readonly Finding[]): Finding[] {
  const found: Finding[] = [];
  const said = new Set(before.flatMap((finding) => (finding.warning === undefined || !finding.ref ? [] : [`${finding.warning} ${key(finding.ref.id)}`])));
  for (const { number, id } of warningsIn(report)) {
    if (said.has(`${number} ${key(id)}`)) continue;
    const family = WARNED[number];
    const ref = family && family !== 'rule' && id !== '' ? find(model, family, id) : null;
    found.push({ kind: 'run', ref, warning: number, says: (WARNING_WORDS[number] ?? `SWMM gave its warning ${number} for $.`).replace('$', id === '' ? 'the model' : id) });
  }
  const lines = report.split(/\r\n|\n|\r/);
  for (const [heading, words] of BALANCES) {
    const error = /Continuity Error \(%\) \.+\s*(-?[\d.]+)/.exec(balanceIn(lines, heading).join('\n'));
    if (error && Math.abs(Number(error[1])) >= OFF) {
      found.push({ kind: 'run', ref: null, says: `The ${words} does not add up: SWMM’s own balance is ${Math.abs(Number(error[1]))}% off. Past some 10% its manual says the results must be questioned. Steps that are too long and pipes that are too short are the usual reasons.` });
    }
  }
  const lost = /% of Steps Not Converging\s*:\s*([\d.]+)/.exec(report);
  if (lost && Number(lost[1]) >= UNSETTLED) found.push({ kind: 'run', ref: null, says: `SWMM left ${Number(lost[1])}% of its routing steps without settling on an answer. A shorter routing step settles more of them.` });
  return found;
}
