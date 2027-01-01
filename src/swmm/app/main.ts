// Builds a SWMM model on a map, runs it in the page and shows where the water went: the worst first, on the map and
// through time.
import { differencesOf, movedOnMap } from '../../compare/diff';
import type { Difference } from '../../compare/diff';
import { flowUnits, isMetric, key, looksLikeModel, numberOf, parseModel, rowsOf } from '../../compare/model';
import type { Model } from '../../compare/model';
import { count, list } from '../../compare/words';
import { byId, h, retype, s, typingOf } from '../../shared/dom';
import type { Child } from '../../shared/dom';
import { digits, numeral } from '../../shared/numbers';
import { BLANK_NAME, blank } from '../edit/blank';
import { modelOf, parseDoc, replaceRows, writeDoc } from '../edit/doc';
import type { Doc } from '../edit/doc';
import { NAMES, factsOf, fieldsOf, modelFields } from '../edit/fields';
import { addArea, addGage, addLink, addNode, areaOf, familyOf, find, lengthOf, measure, nameProblem, namesOf, perArea, place, remove, removeMany, rename, reverse, rowOf, sameRef, setBends, setCell, setOutline, troubleOf, write } from '../edit/objects';
import { seriesFor } from '../edit/named';
import { bendIsStraight, cornerIsStraight, pulled } from '../edit/handles';
import type { Grip } from '../edit/handles';
import { joinPipes, joinable, measurePipes, splitPipe } from '../edit/pipes';
import { stillNamed } from '../edit/rules';
import { setSlope, slopeOf } from '../edit/slopes';
import type { Family, Kind, Rain, Ref, Removed } from '../edit/objects';
import { CRASHED } from '../engine/result';
import { runModel, startEngines } from '../engine/run';
import type { RunResult } from '../engine/run';
import { compareRuns } from '../results/compare';
import type { Comparison } from '../results/compare';
import { OutputError, readOutput } from '../results/read';
import type { Output } from '../results/read';
import { readReport } from '../results/report';
import type { Report } from '../results/report';
import { summarize } from '../results/summary';
import type { Summary } from '../results/summary';
import { toSI, volumePerSecond } from '../results/units';
import type { FlowUnit } from '../results/units';
import { draw } from './chart';
import { between, canCloser, shifted, showing, zoomed } from './span';
import type { Span } from './span';
import type { Drawn, Line, Strip } from './chart';
import { EXAMPLE, EXAMPLE_NAME } from './example';
import { LayerError, around, cornersOfPicture, drawingMatrix, drawingOf, laid as carried, layerFileOf, pictureMatrix, readDxf, readGeoJson, readShapefile, readWorld, stemOf, worldOver } from './layers';
import type { Drawing, Ground, LayerFile, Shapes, World } from './layers';
import { MEASURED, MeasuredError, fitOf, measuredOf, nearest, readMeasured, startOf } from './measured';
import type { MeasuredOf, MeasuredSeries } from './measured';
import { byKind, countOfKind, countsOf, groundOf, joined, partsIn, toggled } from './group';
import { drawMap, fit } from './map';
import { mapFile } from './mapfile';
import type { Column } from './mapfile';
import type { Draft, DrawnMap, Marks, Tint, View } from './map';
import { filesOf, networkOf } from './network';
import type { Box, LinkKind, Network, Point } from './network';
import { fieldRow, fillPanel } from './panel';
import { placeAt, placeText, pointOf, readPlace, readSpot, spotOf, spotText, tileUrl, tilesOf, zonesOf } from './place';
import type { Place } from './place';
import { watchData } from './data';
import type { DataForm } from './data';
import { watchLids } from './lids';
import type { LidForm } from './lids';
import { watchAquifers } from './groundwater';
import type { AquiferForm } from './groundwater';
import { watchSnow } from './snow';
import type { SnowForm } from './snow';
import { watchHydrographs } from './rdii';
import type { HydrographForm } from './rdii';
import { watchQuality } from './quality';
import type { QualityForm } from './quality';
import { watchAudit } from './audit';
import { canFix, fixTool, leaveFix, reportOf } from './cheapest';
import type { FixHost } from './cheapest';
import { sizingTool } from './sizing';
import type { SizingHost } from './sizing';
import type { AuditPane } from './audit';
import { watchRules } from './rules';
import type { RulesForm } from './rules';
import { watchSheet } from './sheet';
import type { Sheet } from './sheet';
import { drawSide } from './profile';
import type { DrawnSide } from './profile';
import { below, fullest, routeOf, through, wayDown, webOf } from './route';
import type { Edge, Route, Web } from './route';
import { MEASURES, THEMED, TONES, atTime, classesOf, measureOf, ofModel, ofRun, tonesOf } from './theme';
import { TIMED, themedOf, together } from './together';
import type { TogetherStrip } from './together';
import type { Classes, Measure, Themed, UnitOf } from './theme';
import { framesOf } from './wet';
import type { Frame, Frames } from './wet';
import { alignerOf, differenceText, familyOfPart, headlineOf, moveOf, partName, signed, span, valueOf } from './versus';
import type { Units } from './versus';

type Shown = 'node' | 'link' | 'subcatchment';
type Chosen = { kind: 'system' } | { kind: Shown; index: number };
type Tool = 'select' | 'several' | 'junction' | 'outfall' | 'storage' | LinkKind | 'subcatchment' | 'gage';

interface Project {
  name: string;
  doc: Doc;
  /** The other files that came with the model, by name. */
  files: Map<string, Uint8Array>;
  example: boolean;
  /** Changed here, or brought back from an earlier visit: worth keeping for the next one. */
  touched: boolean;
  /** What the coordinates mean, when somebody said so: a street map can then lie behind the model. */
  place: Place | null;
}
interface Done {
  output: Output;
  summary: Summary;
  marks: Marks;
  indexOf: Record<Shown, Map<string, number>>;
}
/** A run that finished, of the model as it was then. */
interface Outcome {
  doc: Doc;
  result: RunResult;
  report: Report;
  /** Null when SWMM stopped, or wrote nothing that can be shown. */
  done: Done | null;
  trouble: string;
}
type Ran = Outcome & { done: Done };
/** The version that the model is compared with: kept from this page, or read from a file. */
/** A version of the model that was kept: to compare with, and to come back to. */
interface Version {
  id: number;
  /** As the page calls it in the middle of a sentence. */
  name: string;
  doc: Doc;
  /** Null until SWMM has run it. */
  outcome: Outcome | null;
  runner: AbortController | null;
}
/** A run of pipes of the last run of the model, from the side. */
interface Profile {
  of: Ran;
  web: Web;
  from: string;
  edges: Edge[];
  route: Route;
  /** The highest water at each stop of the run. */
  highest: Float64Array;
  /** The same of the version before, and the comparison that it was read from. */
  before: Float64Array | null;
  against: Against | null;
}
/** What is different between that version and the last run of the model. */
interface Against {
  was: Ran;
  now: Ran;
  found: Comparison;
  differences: Difference[];
  /** Parts that only have another place on the map. */
  moved: number;
  /** What flooded and ran full before, with the volumes in the units of the run that is shown. */
  marks: Marks;
}

const FLOW: Record<FlowUnit, string> = { CFS: 'cfs', GPM: 'gpm', MGD: 'MGD', CMS: 'm³/s', LPS: 'L/s', MLD: 'ML/d' };
/** More rows than this in a list, or names in a menu, help nobody. */
const ROWS = 10;
const MENU = 3000;
const ZOOM = 1.6;
/** Where the model in the making is kept between visits, in this browser only. */
const KEPT = 'swmm-web.model';
/** And the versions of it that were kept. The second name is of when there could be only one. */
const KEPT_VERSIONS = 'swmm-web.versions';
const KEPT_BASE = 'swmm-web.base';
/** What the coordinates of a file mean, by its name, so that it is asked once. */
const KEPT_PLACES = 'swmm-web.places';
/** Each one holds the whole results file of its run. */
const VERSIONS = 6;
/** Parts of the model in the list of what is different. */
const CHANGES = 8;
const UNDOS = 200;
/** A run that takes longer than this many seconds is not started behind somebody's back. */
const PATIENCE = 3;

let project: Project | null = null;
let past: Doc[] = [];
let future: Doc[] = [];
let selected: Ref | null = null;
/** The parts that are taken together, when there are two or more. One part alone is `selected`. */
let group: Ref[] = [];
/** What the chart of several parts shows of each kind, and the colour that each part has in it. */
const sharedPicks: Record<Themed, string> = { link: 'flow', node: 'depth', area: 'peak' };
let sharedSlots: Record<Themed, ReadonlyMap<string, number>> = { link: new Map(), node: new Map(), area: new Map() };
/** A file of measurements: what it is of, and a series for each part that it names. They stay until the page is closed. */
interface MeasuredFile { id: number; name: string; what: MeasuredOf; series: MeasuredSeries[]; elapsed: boolean }
let measuredFiles: MeasuredFile[] = [];
let measuredSeq = 0;
/** The measurements of the part in the chart, each with the run's own numbers of the same thing. */
interface MeasuredShown { file: MeasuredFile; what: MeasuredOf; unit: string; times: Float64Array; values: Float64Array; computed: Float32Array }
/** Whether the chart shows several parts now: the numbers are beside their names then. */
let sharing = false;
/** The line among them that stands out, as the chart knows it. */
let raised: string | null = null;
/** A name in that chart with its number: of the whole run, or of the time under the pointer. */
let sharedRows: { head: HTMLElement; value: HTMLElement; values: Float32Array; whole: string; unit: string; name: string; timed: string }[] = [];
let tool: Tool = 'select';
/** The node that a link is being drawn from. */
let chain: string | null = null;
/** The corners so far of the subcatchment being drawn. */
let corners: Point[] = [];
/** Where the mouse is while something is being drawn. */
let hover: Point | null = null;
/** The cross of the arrow keys, which shows while the keyboard is on the map. */
let cross: Point | null = null;
let keyed = false;
/** A bend of a link or a corner of an outline that is being pulled, or the whole of an outline: from where, and where to. */
interface Pull { part: Ref; grip: Grip; from: Point; at: Point }
/** A node, a gauge, a bend or a corner on its way to a new place. */
let moving: { ref: Ref; at: Point } | Pull | null = null;
/** Lengths and areas come from the map. */
let measured = true;
let message = '';
let view: View | null = null;
/** The view is the one that shows everything, and stays so when the page changes size. */
let whole = true;
let outcome: Outcome | null = null;
let versions: Version[] = [];
/** The one of them that the model on the map is compared with. */
let base: Version | null = null;
let versionsMade = 0;
let versionsRunning = false;
let against: Against | null = null;
let runner: AbortController | null = null;
/** The model of the run under way, when the page began that run by itself. Nobody asked for it. */
let unasked: Doc | null = null;
/**
 * A file came for the model after the results on the page, so those are of the model without it. The next run that
 * ends is with it.
 */
let refiled = false;
/** A run that somebody is watching: the page says what it does. */
let watched = false;
let auto = true;
let pending = 0;
let map: DrawnMap | null = null;
let chart: Drawn | null = null;
let strips: Strip[] = [];
let cursor = -1;
/** A closer look at a stretch of the run in the chart, or the whole run. It stays while the runs have the same report times. */
let stretch: Span | null = null;
let stretchOf = '';
/** The run of pipes that is drawn from the side, kept while the model still has it. */
let wanted: { from: string; edges: Edge[] } | null = null;
let profile: Profile | null = null;
let side: DrawnSide | null = null;
/** The report time of the water in that picture, and whether the visitor chose it. */
let shownTime = 0;
let timed = false;
/** The stop of the run under the pointer. */
let stopped = -1;
let playing = 0;
/** Whether the map shows the water of that time, and not what the whole run did. */
let mapTimed = false;
let frames: { of: Done; network: Network; at: Frames } | null = null;
/** A screen wide enough for the desk: the map between two panels, with a drawer under it. */
const wide = matchMedia('(min-width: 1100px)');
const touch = matchMedia('(pointer: coarse)');

// ---------------------------------------------------------------- words and numbers

const unitsOf = ({ flowUnits, metric }: Output): Units => ({
  flow: FLOW[flowUnits], depth: metric ? 'm' : 'ft', volume: metric ? 'm³' : 'ft³', rain: metric ? 'mm' : 'in', speed: metric ? 'm/s' : 'ft/s',
});
const amount = (value: number, unit: string): string => `${digits(value, 3)} ${unit}`;
const percent = (share: number): string => `${numeral(share * 100, 0)}%`;
/** The part of the rain that leaked in, as fine as SWMM's report has it, which is to a tenth of a percent. */
const leakedPart = (share: number): string => (share < 0.001 ? 'less than 0.1%' : `${digits(share * 100, 3)}%`);
const moment = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** The clock on the wall, for when a version was kept. */
const byName = <T extends { id: string }>(rows: readonly T[] | null): Map<string, T> => new Map((rows ?? []).map((row) => [key(row.id), row]));
const show = (id: string, on: boolean): void => {
  byId(id).hidden = !on;
};
const tap = (): string => (touch.matches ? 'Tap' : 'Click');
const lower = (kind: Kind): string => NAMES[kind].toLowerCase();
const baseOf = (name: string): string => name.replace(/ \(example\)$/, '').replace(/\.[^.]+$/, '') || 'model';

const networks = new WeakMap<Doc, Network>();
function networkNow(): Network {
  const { doc } = project as Project;
  let network = networks.get(doc);
  if (!network) {
    network = networkOf(modelOf(doc));
    networks.set(doc, network);
  }
  return network;
}
const modelNow = (): Model => modelOf((project as Project).doc);
const fresh = (): boolean => outcome !== null && project !== null && outcome.doc === project.doc;
const mapWord = (model: Model, word: string): readonly string[] => rowsOf(model, 'MAP').find(([first]) => key(first ?? '') === word)?.slice(1) ?? [];

// ---------------------------------------------------------------- the files

function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** The files a model names and did not get. */
const missingOf = ({ doc, files }: Project): string[] => {
  const have = new Set([...files.keys()].map(key));
  return filesOf(modelOf(doc)).filter((name) => !have.has(key(name)));
};

async function load(chosenFiles: Iterable<File>): Promise<void> {
  const files = [...chosenFiles];
  if (files.length === 0) return;
  byId('problem').textContent = '';
  const given = await Promise.all(files.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })));
  // Drawings and pictures are for behind the map, and not files of the model.
  const read = given.filter(({ name }) => layerFileOf(name) === null);
  const behind = given.filter(({ name }) => layerFileOf(name) !== null);
  if (read.length === 0) {
    await addLayers(behind);
    return;
  }
  // The model is the first file that reads as one. A file named .inp is tried before the others.
  const order = [...read].sort((a, b) => Number(/\.inp$/i.test(b.name)) - Number(/\.inp$/i.test(a.name)));
  const found = order.map((file) => {
    if (file.bytes.length > 200e6) return null;
    const text = decode(file.bytes);
    return looksLikeModel(parseModel(text)) ? { file, text } : null;
  }).find((candidate) => candidate !== null);
  const others = read.filter((file) => file !== found?.file);
  if (found) {
    open(found.file.name, found.text, new Map(others.map(({ name, bytes }) => [name, bytes])), false, true);
    const models = others.filter(({ name }) => /\.inp$/i.test(name));
    if (models.length) byId('problem').textContent = `One model at a time: this is ${found.file.name}. To see what is different in ${list(models.map(({ name }) => name))}, press Compare with a file.`;
  } else if (project && !project.example) {
    // More files for the model that is already here.
    for (const { name, bytes } of others) project.files.set(name, bytes);
    refiled = true;
    // What a search for the cheapest fix said was said without these files.
    leaveFix();
    void run(true);
    // A version that did not run may have waited for the same file.
    for (const version of versions) {
      if (version.outcome?.done) continue;
      version.runner?.abort(new DOMException('Replaced', 'AbortError'));
      [version.runner, version.outcome] = [null, null];
    }
    compared();
    void runVersions();
  } else {
    byId('problem').textContent = `${read.length === 1 ? `${read[0]?.name} is not` : 'None of these is'} a SWMM model. The page needs an .inp file, with [OPTIONS], [JUNCTIONS] and the rest.`;
  }
  // After the model: a picture that comes with its model lies where the model says.
  if (behind.length) await addLayers(behind);
}

/** Puts a model on the page: one that was dropped in, the example, an empty one or the one from the last visit. */
function open(name: string, text: string, files: Map<string, Uint8Array>, example: boolean, byHand: boolean, touched = false, where: Place | null = null): void {
  runner?.abort(new DOMException('Replaced', 'AbortError'));
  runner = null;
  // A search for the cheapest fix goes with its model too.
  leaveFix();
  // A run that the page was watching went with its model: the page is the new model's to fill, also where the new
  // model is an empty map and nothing runs.
  watched = false;
  show('running', false);
  clearTimeout(pending);
  // The versions that were kept belong to the model they were kept from.
  for (const version of versions) version.runner?.abort(new DOMException('Replaced', 'AbortError'));
  [versions, base, against] = [[], null, null];
  keepVersions();
  byId('compare-problem').textContent = '';
  project = { name, doc: parseDoc(text), files, example, touched, place: where ?? placesKept().get(name) ?? null };
  byId('place-problem').textContent = '';
  stopPlaying();
  [wanted, profile, side, timed, stopped, mapTimed, frames] = [null, null, null, false, -1, false, null];
  group = [];
  [past, future, selected, tool, chain, corners, hover, cross, moving, outcome, view, whole, message, cursor] = [[], [], null, 'select', null, [], null, null, null, null, null, true, '', -1];
  const units = key(mapWord(modelNow(), 'UNITS')[0] ?? '');
  // A map in metres or feet can be measured. One in degrees, or in nobody knows what, cannot.
  measured = units === 'METERS' || units === 'FEET';
  byId('problem').textContent = '';
  byId('desk').classList.remove('has-run');
  showName();
  keepSoon();
  refresh();
  showVersus();
  if (troubleOf(modelNow()).length === 0) void run(byHand);
  else {
    showState();
    if (byHand) byId('verdict').focus();
  }
}

const useExample = (byHand: boolean): void => open(EXAMPLE_NAME, EXAMPLE, new Map(), true, byHand);

// ---------------------------------------------------------------- changes, and taking them back

let keeper = 0;
function keepSoon(): void {
  clearTimeout(keeper);
  keeper = window.setTimeout(() => {
    try {
      const text = project?.touched ? writeDoc(project.doc) : '';
      // A browser keeps a few megabytes for a site. A model larger than that is the owner's to save.
      if (project && text !== '' && text.length < 2e6) localStorage.setItem(KEPT, JSON.stringify({ name: project.name, text, example: project.example, place: project.place }));
      else localStorage.removeItem(KEPT);
    } catch {
      // No room, or a browser that keeps nothing: the model is still on the page.
    }
  }, 300);
}
function kept(): { name: string; text: string; example: boolean; place: Place | null } | null {
  try {
    const found: unknown = JSON.parse(localStorage.getItem(KEPT) ?? 'null');
    if (typeof found !== 'object' || found === null) return null;
    const { name, text, example, place: where } = found as Record<string, unknown>;
    return typeof name === 'string' && typeof text === 'string' && looksLikeModel(parseModel(text)) ? { name, text, example: example === true, place: readPlace(where) } : null;
  } catch {
    return null;
  }
}

/** What was said about the coordinates of the files that were here before, by file name. */
function placesKept(): Map<string, Place> {
  try {
    const found: unknown = JSON.parse(localStorage.getItem(KEPT_PLACES) ?? '{}');
    if (typeof found !== 'object' || found === null) return new Map();
    // A map, because a file may be called constructor.inp for all the page knows.
    return new Map(Object.entries(found).flatMap(([name, where]) => {
      const read = readPlace(where);
      return read ? [[name, read] as const] : [];
    }));
  } catch {
    return new Map();
  }
}

/** Says what the coordinates of the model mean, or takes it back. The streets follow. */
function setPlace(next: Place | null): void {
  if (!project) return;
  const was = project.place;
  project.place = next;
  const units = key(mapWord(modelNow(), 'UNITS')[0] ?? '');
  // Nobody measures a pipe on a map in degrees, and a zone is in metres: a model in feet gets no lengths from it.
  if (next?.system === 'degrees' || (next && !isMetric(modelNow()))) measured = false;
  else if (was?.system === 'degrees' || (was && !isMetric(modelNow()))) measured = units === 'METERS' || units === 'FEET';
  byId('place-problem').textContent = '';
  keepSoon();
  // The example and an empty map are not somebody's file to remember.
  if (!project.example && project.name !== BLANK_NAME) {
    try {
      const all = placesKept();
      all.delete(project.name);
      if (next) all.set(project.name, next);
      // The thirty files that were told last.
      for (const name of [...all.keys()].slice(0, Math.max(all.size - 30, 0))) all.delete(name);
      localStorage.setItem(KEPT_PLACES, JSON.stringify(Object.fromEntries(all)));
    } catch {
      // A browser that keeps nothing asks again next time.
    }
  }
  refresh();
}

/** Takes a change of the model: it can be undone, and SWMM runs again when that is quick. */
function apply(next: Doc, note = ''): void {
  if (!project) return;
  if (next === project.doc) {
    if (note) say(note);
    return;
  }
  past.push(project.doc);
  if (past.length > UNDOS) past.shift();
  future = [];
  project.doc = next;
  changed(note);
}

function changed(note: string): void {
  if (!project) return;
  project.touched = true;
  // The map stays as it is under the hand that is drawing on it. The All button shows everything again.
  whole = false;
  // What was selected may be gone, or go by another name.
  if (selected) selected = find(modelNow(), familyOf(selected.kind), selected.id);
  if (group.length) {
    const model = modelNow();
    const still = group.flatMap((ref) => find(model, familyOf(ref.kind), ref.id) ?? []);
    // A part that was just drawn or moved is the one in hand, and the handful is let go.
    [group, selected] = selected ? [[], selected] : still.length === 1 ? [[], still[0] as Ref] : [still, null];
  }
  if (chain !== null && !find(modelNow(), 'node', chain)) chain = null;
  message = note;
  keepSoon();
  clearTimeout(pending);
  // Undo, Redo or a kept version brought back the model that the results on the page are of, while the page ran the
  // model in between by itself. That run has nothing to say any more: its results would take the place of these.
  // The page begins it again if its model comes back. A run that somebody asked for is theirs, and goes on.
  const gone = auto && runner !== null && unasked !== null && unasked !== project.doc && fresh() && !refiled;
  const onStop = gone && byId('running').contains(document.activeElement);
  if (gone) {
    runner?.abort(new DOMException('Replaced', 'AbortError'));
    runner = null;
    watched = false;
    show('running', false);
  } else runSoon();
  refresh();
  showState();
  showChosen();
  // The Stop button went with its run: whoever had the keyboard there is taken to the results.
  if (onStop) byId('verdict').focus();
}

function step(from: Doc[], to: Doc[], word: string): void {
  const doc = from.pop();
  if (!project || doc === undefined) return;
  to.push(project.doc);
  project.doc = doc;
  [chain, corners] = [null, []];
  changed(`${word}.`);
}
const undo = (): void => step(past, future, 'Taken back');
const redo = (): void => step(future, past, 'Done again');

// ---------------------------------------------------------------- the run

/** Runs the model in a moment, where the box says so and the results on the page are not of it. */
function runSoon(): void {
  clearTimeout(pending);
  if (auto && !fresh() && troubleOf(modelNow()).length === 0) pending = window.setTimeout(() => void run(false), 450);
}

async function run(byHand: boolean): Promise<void> {
  if (!project) return;
  clearTimeout(pending);
  runner?.abort(new DOMException('Replaced', 'AbortError'));
  const mine = new AbortController();
  runner = mine;
  // Where the keyboard is when the run is asked for. Its result takes the keyboard only from there.
  const asker = document.activeElement;
  const { doc, files, name } = project;
  unasked = byHand ? null : doc;
  const bar = byId<HTMLProgressElement>('progress');
  bar.value = 0;
  // The page says what a run does when somebody asked for it, or when it takes a while. A quick run after a change
  // only swaps the numbers.
  const watch = (): void => {
    watched = true;
    show('running', true);
    byId('stage').textContent = 'SWMM is running';
    byId('verdict').textContent = `Running ${name.replace(/ \(example\)$/, '')}`;
    byId('more').textContent = '';
    byId('against').textContent = '';
    byId('warnings').replaceChildren();
  };
  watched = false;
  const slow = byHand ? 0 : window.setTimeout(watch, 700);
  if (byHand) watch();
  let result: RunResult;
  try {
    result = await runModel(writeDoc(doc), {
      files,
      saveAll: true,
      signal: mine.signal,
      onProgress: (share) => {
        if (runner !== mine) return;
        bar.value = share;
        byId('stage').textContent = `SWMM is running: ${percent(share)}`;
      },
    });
  } catch {
    clearTimeout(slow);
    // Stopped. A newer run may have taken over, and then the page is its to fill.
    if (runner !== mine) return;
    runner = null;
    watched = false;
    show('running', false);
    byId('verdict').textContent = 'Stopped';
    byId('more').textContent = 'The run was stopped before SWMM finished. Press Run SWMM to start it again.';
    byId('against').textContent = '';
    byId('verdict').focus();
    return;
  }
  clearTimeout(slow);
  if (runner !== mine) return;
  runner = null;
  watched = false;
  show('running', false);
  const had = fresh();
  finish(doc, result);
  if (result.seconds > PATIENCE && auto) {
    auto = false;
    byId<HTMLInputElement>('auto').checked = false;
  }
  // The page had the results of the model that is on it, and these are of another one: somebody went back to that
  // model while a run of this one went on. No change is left to start a run, so the end of this one does.
  if (had) runSoon();
  // Whoever asked and waited is taken to the result. Whoever went on meanwhile, into a field of the form say, is
  // left there: a number that is half typed must not lose its keyboard to a run that ends.
  const at = document.activeElement;
  if (byHand && (at === asker || at === null || at === document.body || !at.isConnected)) byId('verdict').focus();
}

/** What SWMM made of a model, read from the two files that it wrote. */
function outcomeOf(doc: Doc, result: RunResult): Outcome {
  const report = readReport(result.report);
  let output: Output | null = null;
  let trouble = '';
  if (result.ok && result.output) {
    try {
      output = readOutput(result.output);
    } catch (error) {
      if (!(error instanceof OutputError)) throw error;
      trouble = error.message;
    }
  }
  if (!output) return { doc, result, report, done: null, trouble };
  const summary = summarize(output);
  const flooded = new Map<string, number>();
  if (report.nodeFlooding) for (const { id, floodVolume, hours } of report.nodeFlooding) flooded.set(key(id), Math.max(floodVolume, hours > 0 ? 1e-9 : 0));
  else for (const { id, floodVolume } of summary.nodes) if (floodVolume > 0) flooded.set(key(id), floodVolume);
  const full = new Set<string>(report.conduitSurcharge
    ? report.conduitSurcharge.filter(({ hoursBothEnds }) => hoursBothEnds > 0).map(({ id }) => key(id))
    : summary.links.filter(({ hoursFull }) => hoursFull > 0).map(({ id }) => key(id)));
  const indexOf = {
    node: new Map(output.nodes.map(({ id }, i) => [key(id), i])),
    link: new Map(output.links.map(({ id }, i) => [key(id), i])),
    subcatchment: new Map(output.subcatchments.map(({ id }, i) => [key(id), i])),
  };
  return { doc, result, report, done: { output, summary, marks: { flooded, full }, indexOf }, trouble };
}

function finish(doc: Doc, result: RunResult): void {
  byId<HTMLDetailsElement>('report-part').open = false;
  byId('report').textContent = '';
  outcome = outcomeOf(doc, result);
  // A run that ends here began after the last file came: that one ended every run before it.
  refiled = false;
  if (outcome.done) {
    cursor = -1;
    showTiles();
    showWorst(outcome);
    fillPick(outcome.done);
  }
  routeAgain();
  showVersus();
  showState();
  showProfile();
  showChosen();
  refresh();
  // A report that is being read stays open, with what the new run says.
  showDrawer();
}

// ---------------------------------------------------------------- the version to compare with

const ran = (one: Outcome | null | undefined): one is Ran => one?.done != null;

/** What the last run of the model did differently. Null while one of the two has nothing to show, or they are the same model. */
function againstNow(): Against | null {
  const [was, now] = [base?.outcome, outcome];
  if (!ran(was) || !ran(now) || was.doc === now.doc) return null;
  if (against?.was !== was || against.now !== now) {
    const [old, model] = [modelOf(was.doc), modelOf(now.doc)];
    const volumes = toSI('volume', was.done.output.flowUnits) / toSI('volume', now.done.output.flowUnits);
    against = {
      was, now,
      found: compareRuns({ output: was.done.output, report: was.report, summary: was.done.summary }, { output: now.done.output, report: now.report, summary: now.done.summary }),
      differences: differencesOf(old, model),
      moved: movedOnMap(old, model),
      marks: { flooded: new Map([...was.done.marks.flooded].map(([name, volume]) => [name, volume * volumes])), full: was.done.marks.full },
    };
  }
  return against;
}

function keepVersions(): void {
  try {
    localStorage.removeItem(KEPT_BASE);
    // As many as fit, the first ones first: a browser keeps a few megabytes for a site.
    const texts: { name: string; text: string }[] = [];
    let room = 3e6;
    for (const { name, doc } of versions) {
      const text = writeDoc(doc);
      room -= text.length;
      if (room < 0) break;
      texts.push({ name, text });
    }
    if (texts.length) localStorage.setItem(KEPT_VERSIONS, JSON.stringify({ versus: base ? versions.indexOf(base) : -1, versions: texts }));
    else localStorage.removeItem(KEPT_VERSIONS);
  } catch {
    // As for the model itself: it is still on the page.
  }
}
function keptVersions(): { versus: number; versions: { name: string; text: string }[] } {
  const none = { versus: -1, versions: [] };
  const one = (found: unknown): { name: string; text: string }[] => {
    if (typeof found !== 'object' || found === null) return [];
    const { name, text } = found as Record<string, unknown>;
    return typeof name === 'string' && typeof text === 'string' && looksLikeModel(parseModel(text)) ? [{ name, text }] : [];
  };
  try {
    const found: unknown = JSON.parse(localStorage.getItem(KEPT_VERSIONS) ?? 'null');
    if (typeof found !== 'object' || found === null) {
      // What a visit before this page kept more than one left behind.
      const old = one(JSON.parse(localStorage.getItem(KEPT_BASE) ?? 'null'));
      return old.length ? { versus: 0, versions: old } : none;
    }
    const { versus, versions: list } = found as Record<string, unknown>;
    if (!Array.isArray(list)) return none;
    const read = list.slice(0, VERSIONS).map(one);
    // One that cannot be read takes its place in the count with it: the one to compare with is told by its place.
    const at = typeof versus === 'number' && read[versus]?.length ? read.slice(0, versus).flat().length : -1;
    return { versus: at, versions: read.flat() };
  } catch {
    return none;
  }
}

/** The version to compare with came, went or finished its run: everything that shows it is made again. */
function compared(): void {
  if (outcome?.done) showTiles();
  showVersus();
  showState();
  showProfile();
  showChosen();
  refresh();
}

/** Picks the version that the model on the map is compared with, or none. */
function setBase(next: Version | null): void {
  [base, against] = [next, null];
  byId('compare-problem').textContent = '';
  keepVersions();
  compared();
}

/** One more version to keep. The first is also the one to compare with, and so is one that was asked for by name. */
function addVersion(name: string, doc: Doc, known: Outcome | null, versus: boolean): Version | null {
  if (versions.length >= VERSIONS) {
    byId('compare-problem').textContent = `${count(VERSIONS, 'version')} are kept, and that is the most. Remove one first.`;
    return null;
  }
  versionsMade += 1;
  const version: Version = { id: versionsMade, name, doc, outcome: known, runner: null };
  versions = [...versions, version];
  setBase(versus || base === null ? version : base);
  void runVersions();
  return version;
}

/** Runs the versions that have no results yet, one after the other and quietly: the page is about the model on the map. */
async function runVersions(): Promise<void> {
  if (versionsRunning) return;
  versionsRunning = true;
  // One that fails for a reason of its own is not tried again and again.
  const tried = new Set<Version>();
  const next = (): Version | undefined => versions.find((version) => version.outcome === null && !tried.has(version));
  try {
    for (let own = next(); own && project; own = next()) {
      const mine = new AbortController();
      own.runner = mine;
      let result: RunResult | null = null;
      try {
        result = await runModel(writeDoc(own.doc), { files: project.files, saveAll: true, signal: mine.signal });
      } catch {
        // Stopped: it was removed, or it is to run again with other files.
      }
      if (own.runner !== mine) continue;
      own.runner = null;
      if (result) own.outcome = outcomeOf(own.doc, result);
      else tried.add(own);
      if (versions.includes(own)) compared();
    }
  } finally {
    versionsRunning = false;
  }
}

/** "Version 3" for the third, or one more than the largest number that such a name has. */
function versionName(): string {
  const numbers = versions.map(({ name }) => Number(/^Version (\d+)$/.exec(name)?.[1] ?? 0));
  return `Version ${Math.max(versions.length, ...numbers) + 1}`;
}

/** Keeps the model as it is now, to see later what a change did. */
function keep(): void {
  if (!project) return;
  if (addVersion(versionName(), project.doc, fresh() ? outcome : null, false)) byId('compare-state').focus();
}

function removeVersion(version: Version): void {
  version.runner?.abort(new DOMException('Removed', 'AbortError'));
  version.runner = null;
  versions = versions.filter((other) => other !== version);
  setBase(base === version ? null : base);
}

function renameVersion(version: Version, name: string): void {
  const clean = name.replace(/\s+/g, ' ').trim().slice(0, 40);
  const same = clean === '' || clean === version.name;
  if (!same) version.name = clean;
  // The field shows the name as it was taken, or the one before when it was none.
  for (const field of byId('versions').querySelectorAll<HTMLInputElement>(`[data-key="name:${version.id}"]`)) field.value = version.name;
  if (same) return;
  keepVersions();
  compared();
}

/** The versions that were kept with what SWMM made of each, and the model on the map beside them. */
function showVersions(): void {
  const body = byId('versions');
  show('versions-part', versions.length > 0 && project !== null);
  if (versions.length === 0 || !project) {
    body.replaceChildren();
    return;
  }
  const { doc } = project;
  const here = versions.find((version) => version.doc === doc) ?? null;
  const heads = ['Compare', 'Version', 'Water out of nodes', 'Pipes that ran full', 'Peak at the outfalls', 'Left at the outfalls', 'Open or remove'];
  const figures = (one: Outcome | null, waiting: string): string[] => {
    if (!one) return [waiting, '–', '–', '–'];
    if (!ran(one)) return ['does not run', '–', '–', '–'];
    const { unit, floods, floodVolume, full, conduits, peakOut, volumeOut } = figuresOf(one);
    return [floods ? `${amount(floodVolume, unit.volume)} out of ${count(floods, 'node')}` : 'none', `${numeral(full, 0)} of ${numeral(conduits, 0)}`, amount(peakOut, unit.flow), amount(volumeOut, unit.volume)];
  };
  const numbers = (cells: string[]): HTMLElement[] => cells.map((cell, i) => h('td', { role: 'cell', 'data-head': heads[i + 2] }, cell));
  // Whoever is typing a name, or stands on a button, stays there while the table is made again.
  const held = body.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
  const typed = held instanceof HTMLInputElement && held.type === 'text' ? held.value : null;
  body.setAttribute('role', 'table');
  body.replaceChildren(
    h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, ...heads.map((head, i) => h('th', { scope: 'col', role: 'columnheader', class: i === heads.length - 1 ? 'visually-hidden' : null }, head)))),
    h('tbody', { role: 'rowgroup' },
      ...versions.map((version) => h('tr', { role: 'row', class: version === base ? 'is-base' : null },
        h('td', { role: 'cell' }, h('input', { type: 'radio', name: 'versus', 'data-key': `versus:${version.id}`, 'aria-label': `Compare with ${version.name}`, checked: version === base })),
        h('th', { scope: 'row', role: 'rowheader' },
          h('input', { class: 'version-name', type: 'text', value: version.name, maxlength: 40, 'data-key': `name:${version.id}`, 'aria-label': `Name of ${version.name}`, autocomplete: 'off', spellcheck: 'false' }),
          version === here ? h('span', { class: 'on-map' }, 'on the map') : null),
        ...numbers(figures(version.outcome, version.runner || versionsRunning ? 'SWMM is running it' : 'not run')),
        h('td', { role: 'cell' },
          h('button', { class: 'text-button', type: 'button', 'data-key': `open:${version.id}`, 'aria-label': `Open ${version.name} on the map`, disabled: version === here }, 'Open'), ' ',
          h('button', { class: 'text-button', type: 'button', 'data-key': `remove:${version.id}`, 'aria-label': `Remove ${version.name}` }, 'Remove')))),
      here ? null : h('tr', { role: 'row', class: 'is-now' },
        h('td', { role: 'cell' }),
        h('th', { scope: 'row', role: 'rowheader' }, 'The model on the map'),
        ...numbers(figures(fresh() ? outcome : null, 'not run yet')),
        h('td', { role: 'cell' }))));
  const again = held?.dataset['key'] ? body.querySelector<HTMLElement>(`[data-key="${held.dataset['key']}"]`) : null;
  if (again instanceof HTMLInputElement && typed !== null) again.value = typed;
  if (again && !(again as HTMLButtonElement).disabled) again.focus();
  byId('versions-note').textContent = `The dot picks the one that the page compares with. They stay in this browser until you remove them or open another model.${versions.length >= VERSIONS ? ` ${count(VERSIONS, 'version')} is the most.` : ''}`;
}

function watchVersions(): void {
  const body = byId('versions');
  const versionOf = (target: EventTarget | null): [string, Version] | null => {
    const [what, id] = (target as Element | null)?.closest<HTMLElement>('[data-key]')?.dataset['key']?.split(':') ?? [];
    const version = versions.find((one) => String(one.id) === id);
    return what && version ? [what, version] : null;
  };
  body.addEventListener('change', (event) => {
    const [what, version] = versionOf(event.target) ?? [];
    if (!version) return;
    if (what === 'versus') setBase(version);
    if (what === 'name') renameVersion(version, (event.target as HTMLInputElement).value);
  });
  body.addEventListener('keydown', (event) => {
    const input = event.target as HTMLInputElement;
    if (!input.classList.contains('version-name')) return;
    const [, version] = versionOf(input) ?? [];
    // Enter keeps the name, and Escape the one before.
    if (event.key === 'Escape' && version) input.value = version.name;
    if (event.key === 'Enter' && version) renameVersion(version, input.value);
  });
  body.addEventListener('click', (event) => {
    const [what, version] = versionOf(event.target) ?? [];
    if (!version || !(event.target as Element).closest('button')) return;
    if (what === 'open') {
      apply(version.doc, `The map shows ${version.name} again. Undo brings your changes back.`);
      byId('compare-state').focus();
    }
    if (what === 'remove') {
      removeVersion(version);
      say(`${version.name} was removed.`);
      byId('compare-state').focus();
    }
  });
}

async function loadBase(file: File | undefined): Promise<void> {
  if (!file || !project) return;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const text = bytes.length > 200e6 ? '' : decode(bytes);
  if (!looksLikeModel(parseModel(text))) {
    byId('compare-problem').textContent = `${file.name} is not a SWMM model, so there is nothing to compare with.`;
    return;
  }
  if (addVersion(file.name, parseDoc(text), null, true)) byId('compare-state').focus();
}

/** The sentence under the verdict: what the model does differently from the version it is compared with. */
function againstText(): string {
  if (!base || !ran(outcome)) return '';
  if (!base.outcome) return `SWMM is running ${base.name} to compare with.`;
  if (!ran(base.outcome)) return `There is nothing to compare with: ${base.name} does not run.`;
  const found = againstNow();
  if (!found) return `This is ${base.name}. Change the model, and the page says what the change did.`;
  const told = headlineOf(found.found, unitsOf(found.was.done.output));
  return told ? `Against ${base.name}: ${told}.` : `Same as ${base.name}: no number moved by more than 1%.`;
}

/** A name that picks its part on the map, or only a name when the part is not on it. */
const pickOf = (family: Family | null, id: string, text: string): HTMLElement => (family
  ? h('button', { class: 'pick', type: 'button', 'data-kind': family, 'data-id': id, 'aria-pressed': 'false' }, text)
  : h('strong', null, text));

/** The panel that says what is different, in the model and in what SWMM made of it. */
function showVersus(): void {
  const on = base !== null && ran(outcome);
  const found = on ? againstNow() : null;
  show('versus', on);
  if (!base || !on) return;
  byId('versus-title').textContent = `Against ${base.name}`;
  show('versus-cols', found !== null);
  if (!found) {
    byId('versus-notes').replaceChildren();
    byId('versus-lead').textContent = !base.outcome ? 'SWMM is running that version.'
      : !ran(base.outcome) ? `That version does not run, so there is nothing to compare with. ${errorsOf(base.outcome.result.report)[0] || base.outcome.trouble || lastLineOf(base.outcome.result.report)}`
        : 'The model on the map is that version. Change something, and what the change did shows here.';
    return;
  }
  const { found: { objects, notes }, differences, moved, was, now } = found;
  const unit = unitsOf(was.done.output);
  const model = modelOf(now.doc);
  byId('versus-notes').replaceChildren(...notes.map((text) => h('li', null, text)));

  const drawn = moved ? `${count(moved, 'part')} only moved on the map, and SWMM does not calculate with the map.` : '';
  byId('changes').replaceChildren(...(differences.length
    ? differences.slice(0, CHANGES).map((difference) => {
      const { kind, name, how } = difference;
      return h('li', null, pickOf(how === 'removed' ? null : familyOfPart(kind), name, `${partName(kind)} ${name}`), ` ${differenceText(difference, model)}`);
    })
    : [h('li', null, 'Nothing that SWMM calculates with.')]));
  byId('changes-more').textContent = [differences.length > CHANGES ? `And ${count(differences.length - CHANGES, 'more part')} of the model.` : '', drawn].filter(Boolean).join(' ');

  const told = objects.filter(({ changed }) => changed);
  table('moved', ['Part', 'What', 'Before', 'Now', 'Change'], told.slice(0, ROWS).map(({ kind, id, lead, flag, type, typeBefore }) => ({
    kind, id,
    cells: lead ? [lead.label, valueOf(lead, lead.before, unit), valueOf(lead, lead.after, unit), moveOf(lead, flag, unit)] : ['Kind', typeBefore ?? type, type, 'another kind'],
  })), told.length, 'that changed by more than 1%.');
  byId('versus-lead').textContent = told.length
    ? 'The numbers of SWMM’s two reports, the largest change first. Pick a name to see it on the map and in the chart.'
    : 'No number of SWMM’s two reports moved by more than 1%.';
}

/** SWMM's errors, each with the line of the model that it prints under them. */
function errorsOf(report: string): string[] {
  const lines = report.split(/\r?\n/).map((line) => line.trim());
  return lines.flatMap((line, i) => {
    if (!/^ERROR \d+/.test(line)) return [];
    const quoted = line.endsWith(':') ? lines.slice(i + 1).find((next) => next !== '') : undefined;
    return [quoted ? `${line} ${quoted}` : line];
  });
}
const lastLineOf = (report: string): string => report.trim().split(/\r?\n/).findLast((line) => line.trim() !== '')?.trim() ?? '';

/** Nodes that were drawn and never given a level: all of them at the same one. */
function flat(model: Model): boolean {
  const levels = (['JUNCTIONS', 'OUTFALLS', 'STORAGE', 'DIVIDERS'] as const).flatMap((section) => rowsOf(model, section).map(([, level]) => numberOf(level ?? '')));
  return levels.length > 1 && levels.every((level) => level === levels[0]);
}

/** The line that names the model. It is there from the moment the model is opened: a long run is of this model, and not of the one before it. */
function showName(): void {
  if (project) byId('loaded').textContent = `Model: ${[project.name, ...project.files.keys()].join(', ')}${project.touched ? '. It is kept in this browser, so a reload does not lose it.' : ''}`;
}

/** What stands over everything: how the model did, or why there is nothing to say about it yet. */
function showState(): void {
  if (!project) return;
  const model = modelNow();
  const trouble = troubleOf(model);
  const current = fresh();
  const needs = missingOf(project);
  showName();
  byId('needs').textContent = needs.length ? `This model reads ${list(needs)}, which ${needs.length === 1 ? 'is' : 'are'} not here. Drop ${needs.length === 1 ? 'it' : 'them'} in as well.` : '';
  byId('desk').classList.toggle('has-run', outcome?.done != null && (current || trouble.length === 0));
  byId('desk').classList.toggle('is-stale', !current);
  byId<HTMLButtonElement>('save-report').disabled = !outcome;
  byId<HTMLButtonElement>('save-results').disabled = !outcome?.result.output;
  show('report-part', outcome !== null);
  showVersions();
  byId('compare-state').textContent = base ? `Comparing with ${base.name}.`
    : versions.length ? 'Not comparing with any version. Pick one in the table to see what is different.'
      : 'Trying a larger pipe or a pond? Keep this version first, and the page says what the change did.';
  // What is on the map and was not changed since is kept already.
  byId<HTMLButtonElement>('keep').disabled = versions.some((version) => version.doc === project?.doc);
  show('forget', base !== null);
  if (watched) return;
  byId('against').textContent = current ? againstText() : '';
  const [verdict, more, warnings] = [byId('verdict'), byId('more'), byId('warnings')];
  if (current && outcome) {
    const { result, report, done } = outcome;
    warnings.replaceChildren(
      ...errorsOf(result.report).slice(0, 8).map((text) => h('li', { class: 'is-error' }, text)),
      ...(project.example && !project.touched ? [h('li', { class: 'is-note' }, 'Maple Court is invented. Its sewers were sized for a smaller storm, so it floods on purpose.')] : []),
      ...(done && flat(model) ? [h('li', { class: 'is-note' }, 'Every node sits at the same level, so no pipe has a fall. Give each node its invert level.')] : []),
      ...report.warnings.slice(0, 3).map((text) => h('li', null, text)),
      ...(report.warnings.length > 3 ? [h('li', null, `And ${count(report.warnings.length - 3, 'more warning')} in SWMM’s report.`)] : []),
    );
    if (done) {
      const floods = done.marks.flooded.size;
      const conduits = done.output.links.filter(({ type }) => type === 'conduit').length;
      verdict.textContent = floods ? `${count(floods, 'node')} ${floods === 1 ? 'floods' : 'flood'}` : 'Nothing floods';
      const pipes = conduits ? `${done.marks.full.size === 0 ? 'No pipe ran' : `${numeral(done.marks.full.size, 0)} of ${count(conduits, 'pipe')} ran`} full. ` : '';
      more.textContent = `${pipes}SWMM took ${digits(result.seconds, 2)} s.${report.warnings.length ? ` It has ${count(report.warnings.length, 'warning')}.` : ''}`;
    } else {
      const crashed = result.code === CRASHED;
      verdict.textContent = result.ok ? 'SWMM ran, but there is nothing to show' : crashed ? 'The SWMM engine gave up' : 'SWMM stopped at an error';
      more.textContent = result.ok ? outcome.trouble : crashed ? lastLineOf(result.report) : report.errors.length ? `SWMM says what is wrong, and its whole report is ${wide.matches ? 'under Report' : 'at the foot of the page'}.` : lastLineOf(result.report);
    }
  } else if (trouble.length) {
    const empty = namesOf(model, 'node').length === 0;
    verdict.textContent = empty ? 'An empty map' : 'Not ready to run yet';
    more.textContent = empty ? `Pick Junction over the map and ${tap().toLowerCase()} where the first manhole goes. Then an outfall, and a pipe between them.` : 'SWMM would stop at this:';
    warnings.replaceChildren(...(empty ? [] : trouble.map((text) => h('li', { class: 'is-note' }, text))));
  } else if (!auto || runner === null) {
    verdict.textContent = 'The model changed';
    more.textContent = 'Press Run SWMM to see what it does now.';
    warnings.replaceChildren();
  }
  // Otherwise a run is on its way, and what the page says stays until it is here.
}

// ---------------------------------------------------------------- what came out

/** A run in the few numbers of the tiles. They are those of SWMM's report, wherever it has them. */
function figuresOf({ report, done: { output, summary, marks } }: Ran) {
  const outfalls = report.outfallLoading;
  const errors = ([['runoff', report.continuity.runoff], ['flow routing', report.continuity.routing]] as const).filter((entry): entry is [typeof entry[0], number] => entry[1] !== null);
  const worst = errors.toSorted((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
  return {
    unit: unitsOf(output),
    floods: marks.flooded.size,
    floodVolume: report.nodeFlooding ? report.nodeFlooding.reduce((sum, { floodVolume: volume }) => sum + volume, 0) : summary.system.floodVolume,
    full: marks.full.size,
    conduits: output.links.filter(({ type }) => type === 'conduit').length,
    longest: report.conduitSurcharge?.reduce<{ id: string; hoursBothEnds: number } | null>((most, row) => (row.hoursBothEnds > (most?.hoursBothEnds ?? 0) ? row : most), null) ?? null,
    outfalls: outfalls?.length ?? 0,
    peakOut: outfalls?.length ? Math.max(...outfalls.map(({ maxFlow }) => maxFlow)) : summary.system.outfallFlow.value,
    volumeOut: outfalls?.length ? outfalls.reduce((sum, { volume }) => sum + volume, 0) : summary.system.outfallVolume,
    worst,
    other: errors.find((entry) => entry !== worst),
  };
}

function showTiles(): void {
  if (!ran(outcome)) return;
  const { unit, floods, floodVolume, full, conduits, longest, outfalls, peakOut, volumeOut, worst, other } = figuresOf(outcome);
  // The same numbers of the version that this one is compared with, each under its own.
  const was = againstNow() ? figuresOf((against as Against).was) : null;
  const bad = worst !== undefined && Math.abs(worst[1]) > 10;
  const tile = (name: string, value: string, unitText: string, under: string, before: string | null, isBad = false): HTMLElement => h('div', { class: isBad ? 'tile is-bad' : 'tile' },
    h('p', { class: 'tile-name' }, name),
    // The blank is for whoever copies the number or has it read out.
    h('p', { class: 'tile-main' }, h('strong', null, value), ` ${unitText}`),
    h('p', { class: 'tile-other' }, under),
    before === null ? null : h('p', { class: 'tile-before' }, `Before: ${before}`));
  byId('tiles').classList.toggle('is-versus', was !== null);
  byId('tiles').replaceChildren(
    tile('Flooding', floods ? digits(floodVolume, 3) : '0', unit.volume, floods ? `out of ${count(floods, 'node')}` : 'every node held',
      was && (was.floods ? `${amount(was.floodVolume, was.unit.volume)} out of ${count(was.floods, 'node')}` : 'none')),
    tile('Pipes that ran full', numeral(full, 0), `of ${numeral(conduits, 0)}`, longest ? `longest: ${longest.id}, ${span(longest.hoursBothEnds)}` : full ? 'at the report times' : 'room to spare',
      was && `${numeral(was.full, 0)} of ${numeral(was.conduits, 0)}`),
    tile(outfalls > 1 ? 'Largest outfall peak' : 'Peak at the outfall', digits(peakOut, 3), unit.flow, `${amount(volumeOut, unit.volume)} left in all`,
      was && `${amount(was.peakOut, was.unit.flow)}, ${amount(was.volumeOut, was.unit.volume)}`),
    tile('Continuity error', worst ? signed(worst[1], 1) : '–', '%', bad ? 'over 10%: don’t trust this run' : worst ? `${worst[0]}${other ? `; ${other[0]} ${signed(other[1], 1)}%` : ''}` : 'not in the report',
      was && (was.worst ? `${signed(was.worst[1], 1)}%` : 'not in the report'), bad),
  );
}

/** A table whose first column picks a part of the model, or names what a row is about. */
function table(id: string, heads: string[], rows: { kind?: Shown; id: string; cells: string[] }[], total: number, more: string): void {
  // The roles are said out loud because a phone lays some of these tables out as lines, and a table
  // that is not drawn as one stops being read as one in some browsers.
  const body = rows.map(({ kind, id: name, cells }) => h('tr', { role: 'row' },
    h('th', { scope: 'row', role: 'rowheader' }, kind ? pickOf(kind, name, name) : name),
    ...cells.map((cell) => h('td', { role: 'cell' }, cell))));
  byId(id).setAttribute('role', 'table');
  byId(id).replaceChildren(
    h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, ...heads.map((head, i) => h('th', { scope: 'col', role: 'columnheader', class: i ? null : 'visually-hidden' }, head)))),
    h('tbody', { role: 'rowgroup' }, ...body));
  byId(`${id}-more`).textContent = total > rows.length ? `And ${count(total - rows.length, 'more', 'more')} ${more}` : '';
  show(`${id}-part`, rows.length > 0);
}

function showWorst({ report, done }: Outcome): void {
  if (!done) return;
  const { output, summary, marks } = done;
  const unit = unitsOf(output);
  const floods = report.nodeFlooding
    ? report.nodeFlooding.map(({ id, floodVolume, hours }) => ({ id, volume: floodVolume, hours }))
    : summary.nodes.filter(({ floodVolume }) => floodVolume > 0).map(({ id, floodVolume, hoursFlooded }) => ({ id, volume: floodVolume, hours: hoursFlooded }));
  floods.sort((a, b) => b.volume - a.volume || b.hours - a.hours);
  table('floods', ['Node', `Volume (${unit.volume})`, 'For'], floods.slice(0, ROWS).map(({ id, volume, hours }) => ({ kind: 'node', id, cells: [digits(volume, 3), span(hours)] })), floods.length, 'in the report.');
  // The way to the tool that looks for the cheapest fix, where the model has pipes for it.
  show('floods-fix', canFix(modelNow()));

  const ratios = byName(report.linkFlow);
  const fulls = report.conduitSurcharge
    ? report.conduitSurcharge.filter(({ hoursBothEnds }) => hoursBothEnds > 0).map(({ id, hoursBothEnds }) => ({ id, hours: hoursBothEnds, ratio: ratios.get(key(id))?.flowRatio ?? null }))
    : summary.links.filter(({ hoursFull }) => hoursFull > 0).map(({ id, hoursFull }) => ({ id, hours: hoursFull, ratio: null }));
  fulls.sort((a, b) => b.hours - a.hours || (b.ratio ?? 0) - (a.ratio ?? 0));
  table('fulls', ['Pipe', 'Full for', 'Peak, of its full flow'], fulls.slice(0, ROWS).map(({ id, hours, ratio }) => ({ kind: 'link', id, cells: [span(hours), ratio === null ? '–' : percent(ratio)] })), fulls.length, 'in the report.');

  const outfalls = report.outfallLoading
    ? report.outfallLoading.map(({ id, maxFlow, volume }) => ({ id, peak: maxFlow, volume }))
    : summary.nodes.filter(({ type }) => type === 'outfall').map(({ id, inflow, inflowVolume }) => ({ id, peak: inflow.value, volume: inflowVolume }));
  outfalls.sort((a, b) => b.volume - a.volume);
  table('outfalls', ['Outfall', `Peak (${unit.flow})`, `Volume (${unit.volume})`], outfalls.slice(0, ROWS).map(({ id, peak, volume }) => ({ kind: 'node', id, cells: [digits(peak, 3), digits(volume, 3)] })), outfalls.length, 'in the report.');
  byId('worst-lead').textContent = marks.flooded.size + marks.full.size + outfalls.length
    ? 'The numbers of SWMM’s own report. Pick a name to see it on the map and in the chart.'
    : 'Nothing flooded, no pipe ran full and the model has no outfall. A quiet day.';
}

/** The menu of everything that can be shown. A model with thousands of parts lists the ones that matter. */
function fillPick({ output, marks }: Done): void {
  const total = output.nodes.length + output.links.length + output.subcatchments.length;
  const all = total <= MENU;
  const group = (label: string, kind: Shown, names: readonly { id: string }[], keep: (name: string, index: number) => boolean): HTMLOptGroupElement | null => {
    const options = names.flatMap(({ id }, index) => (all || keep(key(id), index) ? [h('option', { value: `${kind}:${index}` }, id)] : []));
    return options.length ? h('optgroup', { label: all ? label : `${label} (the ones to look at)` }, ...options) : null;
  };
  byId('pick').replaceChildren(...[
    h('option', { value: 'system' }, 'The whole model'),
    group('Nodes', 'node', output.nodes, (name, i) => marks.flooded.has(name) || output.nodes[i]?.type !== 'junction'),
    group('Links', 'link', output.links, (name) => marks.full.has(name)),
    group('Subcatchments', 'subcatchment', output.subcatchments, () => false),
  ].filter((part) => part !== null));
}

// ---------------------------------------------------------------- one part through the run

/** What the chart shows: the part that is selected, when the last run knows it. */
function chosenNow(): Chosen {
  const done = outcome?.done;
  if (!done || !selected) return { kind: 'system' };
  const family = familyOf(selected.kind);
  const index = family === 'gage' ? undefined : done.indexOf[family].get(key(selected.id));
  return index === undefined || family === 'gage' ? { kind: 'system' } : { kind: family, index };
}
const nameOf = ({ output }: Done, part: Exclude<Chosen, { kind: 'system' }>): string => (part.kind === 'node' ? output.nodes : part.kind === 'link' ? output.links : output.subcatchments)[part.index]?.id ?? '';

/** One part of a run: what the chart draws of it, and the numbers over the chart. */
function partOf({ report, done }: Ran, chosen: Chosen): { title: string; facts: [string, string][]; strips: Strip[] } {
  const { output, summary } = done;
  const unit = unitsOf(output);
  const line = (name: string, values: ArrayLike<number>, look: Line['look'] = 'line', tone: Line['tone'] = 'ink'): Line => ({ name, values, look, tone });
  let title: string;
  let facts: [string, string][];
  let strips: Strip[];
  if (chosen.kind === 'system') {
    const { system } = summary;
    // SWMM's report counts every routing step, so its totals are the ones to quote. Its runoff volumes are too rounded.
    const rows = byName(report.subcatchmentRunoff);
    const area = output.subcatchments.reduce((sum, { area: own }) => sum + own, 0);
    const rain = rows.size === output.subcatchments.length && area > 0 ? output.subcatchments.reduce((sum, { id, area: own }) => sum + (rows.get(key(id))?.precipitation ?? 0) * own, 0) / area : system.rainfall;
    const flood = report.nodeFlooding ? report.nodeFlooding.reduce((sum, { floodVolume }) => sum + floodVolume, 0) : system.floodVolume;
    const out = report.outfallLoading?.length ? report.outfallLoading.reduce((sum, { volume }) => sum + volume, 0) : system.outfallVolume;
    title = 'The whole model through the run';
    facts = [['Rain', amount(rain, unit.rain)], ['Ran off', amount(system.runoffVolume, unit.volume)], ['Came out of nodes', flood > 0 ? amount(flood, unit.volume) : 'nothing'], ['Left by the outfalls', amount(out, unit.volume)]];
    // The rain that leaked into the sewers, where unit hydrographs brought any.
    if (report.leaked && report.leaked.volume > 0) facts.splice(2, 0, ['Leaked into the sewers', `${amount(report.leaked.volume, unit.volume)}, ${leakedPart(report.leaked.share)} of the rain there`]);
    // What evaporated, where any did: from the surface and the aquifers as depths like the rain, from the rest as a volume.
    const { surface, aquifers, network } = report.evaporated;
    const depths: [string, string][] = [];
    if (surface !== null && surface > 0) depths.push(['Evaporated from the surface', amount(surface, unit.rain)]);
    if (aquifers !== null && aquifers > 0) depths.push(['Evaporated from the aquifers', `${amount(aquifers, unit.rain)} over them`]);
    facts.splice(1, 0, ...depths);
    if (network !== null && network > 0) facts.push(['Evaporated from ponds and open channels', amount(network, unit.volume)]);
    strips = [
      { title: `Rain (${unit.rain}/h)`, hanging: true, lines: [line('Rain', output.series('system', 0, 'rainfall'), 'bars', 'water')] },
      { title: `Flow (${unit.flow})`, lines: [line('Flooding', output.series('system', 0, 'flooding'), 'area', 'water'), line('Runoff', output.series('system', 0, 'runoff')), line('Out of the outfalls', output.series('system', 0, 'outfallFlow'), 'line', 'second')] },
    ];
  } else if (chosen.kind === 'subcatchment') {
    const { index } = chosen;
    const id = nameOf(done, chosen);
    const row = byName(report.subcatchmentRunoff).get(key(id));
    const own = summary.subcatchments[index];
    title = `Subcatchment ${id}`;
    facts = [
      ['Rain', amount(row?.precipitation ?? own?.rainfall ?? 0, unit.rain)],
      ['Ran off', amount(own?.runoffVolume ?? 0, unit.volume)],
      ['Peak runoff', amount(row?.peakRunoff ?? own?.runoff.value ?? 0, unit.flow)],
      ...(row ? [['Share of the rain that ran off', percent(row.coefficient)] as [string, string]] : []),
    ];
    strips = [
      { title: `Rain (${unit.rain}/h)`, hanging: true, lines: [line('Rain', output.series('subcatchment', index, 'rainfall'), 'bars', 'water')] },
      { title: `Runoff (${unit.flow})`, lines: [line('Runoff', output.series('subcatchment', index, 'runoff'))] },
    ];
    // The snow that lies on it, where it has a snow pack and the air was cold: SWMM writes 0 where it has none.
    const snow = output.series('subcatchment', index, 'snowDepth');
    if (Array.prototype.some.call(snow, (value: number) => value !== 0)) strips.push({ title: `Snow on it (${unit.rain})`, lines: [line('Snow', snow)] });
    // The ground under it, where it sits on an aquifer: SWMM writes 0 for both where it does not.
    const [seeping, table] = [output.series('subcatchment', index, 'groundwaterFlow'), output.series('subcatchment', index, 'groundwaterElevation')];
    if (Array.prototype.some.call(table, (value: number) => value !== 0) || Array.prototype.some.call(seeping, (value: number) => value !== 0)) {
      strips.push({ title: `From the ground to its node (${unit.flow})`, lines: [line('From the ground', seeping)] }, { title: `Water table (${unit.depth})`, lines: [line('Water table', table)] });
    }
  } else if (chosen.kind === 'node') {
    const { index } = chosen;
    const id = nameOf(done, chosen);
    const node = output.nodes[index];
    const own = summary.nodes[index];
    const depth = byName(report.nodeDepth).get(key(id));
    const inflow = byName(report.nodeInflow).get(key(id));
    const flood = byName(report.nodeFlooding).get(key(id));
    const rim = node && node.maxDepth > 0 ? node.maxDepth : null;
    title = `${{ junction: 'Node', outfall: 'Outfall', storage: 'Storage', divider: 'Divider' }[node?.type ?? 'junction']} ${id}`;
    facts = [
      ['Deepest', `${digits(depth?.maxDepth ?? own?.depth.value ?? 0, 3)}${rim === null ? '' : ` of ${digits(rim, 3)}`} ${unit.depth}`],
      ['Peak inflow', amount(inflow?.inflow ?? own?.inflow.value ?? 0, unit.flow)],
      ['Came out', flood || (own && own.floodVolume > 0) ? amount(flood?.floodVolume ?? own?.floodVolume ?? 0, unit.volume) : 'nothing'],
      ...(flood || (own && own.hoursFlooded > 0) ? [['Flooded for', span(flood?.hours ?? own?.hoursFlooded ?? 0)] as [string, string]] : []),
    ];
    strips = [
      { title: `Depth (${unit.depth})`, lines: [line('Depth', output.series('node', index, 'depth'), 'area', 'ink')], ...(rim === null ? {} : { level: { value: rim, label: node?.type === 'storage' ? 'top' : 'rim' } }) },
      { title: `Flow (${unit.flow})`, lines: [line('Flooding', output.series('node', index, 'flooding'), 'area', 'water'), line('Inflow', output.series('node', index, 'totalInflow'))] },
    ];
  } else {
    const { index } = chosen;
    const id = nameOf(done, chosen);
    const link = output.links[index];
    const own = summary.links[index];
    const flow = byName(report.linkFlow).get(key(id));
    const surcharge = byName(report.conduitSurcharge).get(key(id));
    const conduit = link?.type === 'conduit';
    title = `${{ conduit: 'Pipe', pump: 'Pump', orifice: 'Orifice', weir: 'Weir', outlet: 'Outlet' }[link?.type ?? 'conduit']} ${id}`;
    const fullest = flow?.depthRatio ?? (conduit ? own?.capacity.value : null) ?? null;
    facts = [
      ['Peak flow', amount(flow?.flow ?? own?.flow.value ?? 0, unit.flow)],
      ...(flow?.velocity !== null && flow?.velocity !== undefined ? [['Fastest', amount(flow.velocity, unit.speed)] as [string, string]] : []),
      ...(fullest === null ? [] : [['Fullest', `${percent(Math.min(fullest, 1))} of its height`] as [string, string]]),
      ...(conduit ? [['Full for', surcharge && surcharge.hoursBothEnds > 0 ? span(surcharge.hoursBothEnds) : 'never'] as [string, string]] : []),
    ];
    // The sign of a flow only says which way it goes.
    const flows = output.series('link', index, 'flow').map(Math.abs);
    strips = [
      { title: `Flow (${unit.flow})`, lines: [line('Flow', flows)] },
      conduit
        ? { title: 'How full (%)', lines: [line('How full', output.series('link', index, 'capacity').map((share) => share * 100), 'area', 'ink')], level: { value: 100, label: 'full' } }
        : { title: `Depth (${unit.depth})`, lines: [line('Depth', output.series('link', index, 'depth'), 'area', 'ink')] },
    ];
  }
  // What the water carries there: a strip for each pollutant of the run.
  if (chosen.kind !== 'system') {
    for (const { id, units } of output.pollutants) {
      const values = chosen.kind === 'subcatchment' ? output.series('subcatchment', chosen.index, `quality:${id}`) : chosen.kind === 'node' ? output.series('node', chosen.index, `quality:${id}`) : output.series('link', chosen.index, `quality:${id}`);
      strips.push({ title: `${id} (${units === 'ug/L' ? 'µg/L' : units})`, lines: [line(id, values)] });
    }
  }
  return { title, facts, strips };
}

/** The same part of the version before, as dashed lines on the same strips. Empty when it cannot be drawn on them. */
function dashesOf(found: Against, chosen: Chosen, shown: readonly Strip[]): Line[][] {
  const { was, now } = found;
  const place = alignerOf(now.done.output, was.done.output);
  // Lines of other units would be lines of something else.
  if (!place || was.done.output.flowUnits !== now.done.output.flowUnits) return [];
  const index = chosen.kind === 'system' ? 0 : was.done.indexOf[chosen.kind].get(key(nameOf(now.done, chosen)));
  if (index === undefined) return [];
  const old = partOf(was, chosen.kind === 'system' ? chosen : { kind: chosen.kind, index }).strips;
  return shown.map((strip, i) => (old[i]?.title === strip.title
    ? (old[i] as Strip).lines.filter(({ look }) => look !== 'bars').map(({ name, values, tone }) => ({ name: `${name} before`, values: place(values), look: 'dashes' as const, tone }))
    : []));
}

/** The numbers of the selected part in both versions, under its chart. */
function showBeside(chosen: Chosen): void {
  const found = againstNow();
  // The whole model has its tiles for this.
  if (!found || chosen.kind === 'system') {
    show('beside-part', false);
    return;
  }
  const id = nameOf(found.now.done, chosen);
  const part = found.found.objects.find((one) => one.kind === chosen.kind && key(one.id) === key(id));
  const unit = unitsOf(found.was.done.output);
  byId('beside-title').textContent = `${id} against ${(base as Version).name}`;
  table('beside', ['What', 'Before', 'Now', 'Change'], (part?.changes ?? []).map((change) => ({
    id: change.label,
    cells: [valueOf(change, change.before, unit), valueOf(change, change.after, unit), moveOf(change, change === part?.lead ? part.flag : null, unit)],
  })), 0, '');
  show('beside-part', true);
  show('beside-scroll', part !== undefined);
  byId('beside-more').textContent = part ? '' : 'That version does not have this part.';
}

// ---------------------------------------------------------------- measured values beside the computed

/** The measurements of the part in the chart: dots in the strip of what they are of. A strip is added where the chart has none of it. */
function putMeasured({ done }: Ran, chosen: Exclude<Chosen, { kind: 'system' }>, into: Strip[]): MeasuredShown[] {
  const { output } = done;
  const units = unitsOf(output);
  const id = nameOf(done, chosen);
  const of: Themed = chosen.kind === 'subcatchment' ? 'area' : chosen.kind;
  const shown: MeasuredShown[] = [];
  for (const file of measuredFiles) {
    const { what } = file;
    const series = what.of === of ? file.series.find(({ name }) => key(name) === key(id)) : undefined;
    if (!series) continue;
    const unit = { flow: units.flow, length: units.depth, speed: units.speed }[what.unit];
    // Flooding is in the strip of a node's flows already.
    const title = `${what.id === 'node-flooding' ? 'Flow' : what.short} (${unit})`;
    const raw = output.series(chosen.kind, chosen.index, what.variable as never) as Float32Array;
    const computed = what.unsigned ? raw.map(Math.abs) : raw;
    const values = what.unsigned ? series.values.map(Math.abs) : series.values;
    let at = into.findIndex((strip) => strip.title === title);
    if (at < 0) at = into.push({ title, lines: [{ name: what.short, values: computed, look: 'line', tone: 'ink' }] }) - 1;
    const strip = into[at] as Strip;
    into[at] = { ...strip, points: [...(strip.points ?? []), { name: `Measured ${what.short.toLowerCase()}`, times: series.times, values }] };
    shown.push({ file, what, unit, times: series.times, values, computed });
  }
  return shown;
}

/** A day and a time with its year: for measurements that are of another year than the run. */
const stamp = (at: number): string => new Date(at).toISOString().slice(0, 16).replace('T', ' ');
/** "8% more", "12% less" or "the same": the computed against the measured. */
function comparedTo(computed: number, measured: number): string {
  if (!(Math.abs(measured) > 0)) return computed === measured ? 'the same' : '';
  const share = ((computed - measured) / Math.abs(measured)) * 100;
  return Math.abs(share) < 0.5 ? 'the same' : `${numeral(Math.abs(share), Math.abs(share) < 10 ? 1 : 0)}% ${share > 0 ? 'more' : 'less'}`;
}

/** Under the chart: the files of measurements, and how the run fits those of the part in the chart. */
function showFit(shown: readonly MeasuredShown[], id: string, { done }: Ran): void {
  const { output } = done;
  const run = { periods: output.periods, time: (period: number): number => output.time(period) };
  const rows: { id: string; cells: string[] }[] = [];
  const notes: string[] = [];
  for (const { file, what, unit, times, values, computed } of shown) {
    const fit = fitOf(times, values, { ...run, values: computed });
    const own = shown.length > 1 ? `${file.name}, ` : '';
    const label = (text: string): string => (own ? `${own}${text}` : `${text.slice(0, 1).toUpperCase()}${text.slice(1)}`);
    if (!fit) {
      notes.push(`${file.name}: none of its ${count(times.length, 'value')} for ${id} ${times.length === 1 ? 'lies' : 'lie'} in the run, which goes from ${stamp(output.time(0))} to ${stamp(output.time(output.periods - 1))}. ${times.length === 1 ? 'It is of' : 'They go from'} ${stamp(times[0] as number)}${times.length === 1 ? '' : ` to ${stamp(times[times.length - 1] as number)}`}.`);
      continue;
    }
    const later = Math.round((fit.computed.at - fit.measured.at) / 60_000);
    rows.push(
      { id: label(`peak ${what.short.toLowerCase()}`), cells: [amount(fit.measured.peak, unit), amount(fit.computed.peak, unit), comparedTo(fit.computed.peak, fit.measured.peak)] },
      { id: label('time of the peak'), cells: [moment.format(fit.measured.at), moment.format(fit.computed.at), later === 0 ? 'the same' : `${span(Math.abs(later) / 60)} ${later > 0 ? 'later' : 'sooner'}`] },
    );
    if (what.volume && fit.measured.sum !== null && fit.computed.sum !== null) {
      const volume = (sum: number): number => (sum / 1000) * volumePerSecond(output.flowUnits);
      rows.push({ id: label('volume'), cells: [amount(volume(fit.measured.sum), unitsOf(output).volume), amount(volume(fit.computed.sum), unitsOf(output).volume), comparedTo(fit.computed.sum, fit.measured.sum)] });
    }
    notes.push(`${own.replace(/, $/, ': ')}${count(fit.count, 'value')} compared${fit.outside ? `, and ${numeral(fit.outside, 0)} outside the run left out` : ''}. ${fit.nse === null ? '' : `Nash–Sutcliffe ${numeral(fit.nse, 2).replace('-', '−')}, where 1 is a perfect fit and 0 is no better than the mean of the measurements. `}The root mean square error is ${amount(fit.rmse, unit)}.`);
  }
  byId('fit-title').textContent = `${id}: the run against the measurements`;
  table('fit', ['What', 'Measured', 'Computed', 'Computed is'], rows, 0, '');
  byId('fit-note').textContent = notes.join(' ');
  show('fit-part', shown.length > 0);
  show('fit-scroll', rows.length > 0);
  showMeasuredList();
}

/** What a file of measurements holds, with names that show their part in the chart. */
function measuredNote(file: MeasuredFile): (Node | string)[] {
  const model = modelNow();
  const family: Family = file.what.of === 'area' ? 'subcatchment' : file.what.of;
  const [found, lost] = [file.series.filter(({ name }) => find(model, family, name)), file.series.filter(({ name }) => !find(model, family, name))];
  const total = file.series.reduce((sum, { times }) => sum + times.length, 0);
  const some = found.slice(0, 8);
  return [
    `${count(total, 'value')}${found.length ? ' for ' : '.'}`,
    ...some.flatMap(({ name }, i) => [i ? ', ' : '', pickOf(family, name, name)]),
    found.length > some.length ? ` and ${numeral(found.length - some.length, 0)} more.` : found.length ? '.' : '',
    lost.length ? ` Not a ${{ link: 'link', node: 'node', subcatchment: 'subcatchment' }[family]} of this model: ${list(lost.slice(0, 4).map(({ name }) => name))}${lost.length > 4 ? ` and ${numeral(lost.length - 4, 0)} more` : ''}.` : '',
    file.elapsed ? ' Its times count from the start of the run.' : '',
  ];
}

let measuredListed = '';
function showMeasuredList(): void {
  show('measured-part', measuredFiles.length > 0 || byId('measured-problem').textContent !== '');
  const all = byId('measured-files');
  all.hidden = measuredFiles.length === 0;
  // A menu that is changed keeps the keyboard: the rows are written again only when a file comes or goes.
  const told = measuredFiles.map(({ id }) => id).join(' ');
  if (told !== measuredListed) {
    measuredListed = told;
    all.replaceChildren(...measuredFiles.map((file) => {
      const menu = h('select', { id: `measured-what-${file.id}`, 'aria-label': `What ${file.name} measures` }, ...MEASURED.map(({ id, name }) => h('option', { value: id }, name)));
      menu.value = file.what.id;
      menu.addEventListener('change', () => {
        file.what = measuredOf(menu.value) ?? file.what;
        cursor = -1;
        showChosen();
      });
      const remove = h('button', { class: 'edit', type: 'button', 'aria-label': `Remove ${file.name}` }, 'Remove');
      remove.addEventListener('click', () => {
        measuredFiles = measuredFiles.filter((kept) => kept !== file);
        cursor = -1;
        showChosen();
        byId('measured-file').focus();
      });
      return h('li', { class: 'layer measured-file', 'data-file': String(file.id) }, h('span', { class: 'layer-name' }, file.name), remove, menu, h('span', { class: 'layer-note' }));
    }));
  }
  if (!project) return;
  for (const file of measuredFiles) {
    const note = all.querySelector<HTMLElement>(`[data-file="${file.id}"] .layer-note`);
    const parts = measuredNote(file);
    const told = parts.map((part) => (typeof part === 'string' ? part : part.textContent)).join('');
    // A name in it that was pressed keeps the keyboard: the words are written again only when they change.
    if (!note || note.dataset['told'] === told) continue;
    note.dataset['told'] = told;
    note.replaceChildren(...parts);
  }
}

/** Files of measurements that were picked. A table that names no part goes to the part in the chart. */
async function addMeasured(files: readonly File[]): Promise<void> {
  if (!project || !ran(outcome)) return;
  const [model, chosen, { done }] = [modelNow(), chosenNow(), outcome];
  const start = startOf(model);
  const problems: string[] = [];
  for (const file of files) {
    try {
      if (file.size > 30e6) throw new MeasuredError('It is over 30 MB, which is more than the page takes of measurements.');
      const read = readMeasured(await file.text(), start);
      const alone = chosen.kind === 'system' ? null : nameOf(done, chosen);
      const series = read.series.flatMap((one) => (one.name !== '' ? [one] : alone !== null ? [{ ...one, name: alone }] : []));
      if (series.length === 0) throw new MeasuredError('It names no part. Show the part in the chart first and add the file then: its values go to that part.');
      // What it is of: the kind of part that most of its names are, and for a table without a name the kind in the chart.
      const families = ['link', 'node', 'subcatchment'] as const;
      const named = (family: Family): number => series.filter(({ name }) => find(model, family, name)).length;
      const family = read.series.every(({ name }) => name === '') && chosen.kind !== 'system' ? chosen.kind : families.reduce((best, one) => (named(one) > named(best) ? one : best));
      const what = MEASURED.find(({ of }) => of === (family === 'subcatchment' ? 'area' : family)) as MeasuredOf;
      // The same file again takes the place of the one before.
      measuredFiles = [...measuredFiles.filter((kept) => kept.name !== file.name), { id: (measuredSeq += 1), name: file.name, what, series, elapsed: read.elapsed }];
    } catch (error) {
      if (!(error instanceof MeasuredError)) throw error;
      problems.push(`${file.name}: ${error.message}`);
    }
  }
  byId('measured-problem').textContent = problems.join(' ');
  cursor = -1;
  showChosen();
  showMeasuredList();
}

function watchMeasured(): void {
  const input = byId<HTMLInputElement>('measured-file');
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])];
    input.value = '';
    void addMeasured(files);
  });
}

/** The words for the parts of a group that have no line in the chart. */
function leftNote({ of, measure, left }: TogetherStrip): string[] {
  const some = (names: readonly string[]): string => `${list(names.slice(0, 4))}${names.length > 4 ? ` and ${numeral(names.length - 4, 0)} more` : ''}`;
  const kinds = { link: 'links', node: 'nodes', area: 'subcatchments' }[of];
  return [
    ...(left.over.length ? [`${some(left.over)} ${left.over.length === 1 ? 'has' : 'have'} no line: eight ${kinds} are as many as one chart keeps apart.`] : []),
    ...(left.without.length ? [`${some(left.without)}: ${measure.id === 'filled' ? 'only a pipe can be full' : measure.id === 'room' ? 'no rim to stay under' : 'nothing to draw'}.`] : []),
    ...(left.missing.length ? [`${some(left.missing)} ${left.missing.length === 1 ? 'is' : 'are'} not in this run: the model changed since.`] : []),
  ];
}

/** Several parts in the chart: a strip for each kind among them, a line and a colour for each part. False when none of them has a line. */
function showShared(run: Ran): boolean {
  const { done, report } = run;
  const { output, summary } = done;
  const found = group.length ? together(group, output, sharedPicks, sharedSlots) : [];
  // The colours stay with their parts for as long as the parts are in the chart.
  sharedSlots = { link: new Map(), node: new Map(), area: new Map(), ...Object.fromEntries(found.map(({ of, lines }) => [of, new Map(lines.map(({ name, slot }) => [key(name), slot]))])) };
  sharing = found.some(({ lines }) => lines.length > 0);
  byId('chart-part').classList.toggle('is-shared', sharing);
  show('shared', sharing);
  sharedRows = [];
  if (!sharing) return false;
  // Measurements are for the chart of one part.
  showFit([], '', run);
  byId('chart-part').classList.remove('is-tall');
  const unit = unitsOf(output);
  const unitOfMeasure = ({ unit: own }: Measure): string => ({ length: unit.depth, flow: unit.flow, speed: unit.speed, rain: unit.rain, percent: '%', area: '', none: '' })[own];
  const markOf = (of: Themed, name: string): string => `${of}:${key(name)}`;
  if (raised !== null && !found.some(({ of, lines }) => lines.some(({ name }) => markOf(of, name) === raised))) raised = null;
  strips = found.filter(({ lines }) => lines.length > 0).map(({ of, measure, lines }) => ({
    title: `${measure.timed?.name ?? measure.name} (${unitOfMeasure(measure)})`,
    lines: lines.map(({ name, slot, values }): Line => ({ name, values, look: 'line', tone: `s${slot}` as Line['tone'], mark: markOf(of, name) })),
    ...(measure.id === 'filled' ? { level: { value: 100, label: 'full' } } : {}),
  }));
  // Many lines in a strip want more height than one line does.
  byId('chart-part').style.setProperty('--strips', String(strips.length));
  byId('chart-title').textContent = `${numeral(group.length, 0)} parts together`;
  byId('facts').replaceChildren();
  byId('chart-legend').replaceChildren();
  for (const of of THEMED) {
    const strip = found.find((one) => one.of === of);
    show(`shared-${of}-box`, strip !== undefined);
    if (!strip) continue;
    const { measure, lines } = strip;
    if (of !== 'area') byId<HTMLSelectElement>(`shared-${of}`).value = measure.id;
    // Each name has its number beside it: of the whole run, as the map is coloured by it, or of the time under the pointer.
    const whole = ofRun(measure, { output, summary, report });
    const head = h('li', { class: 'is-head' }, `${measure.name}:`);
    byId(`shared-${of}-lines`).replaceChildren(...(lines.length ? [head] : []), ...lines.map(({ name, slot, values }) => {
      const mark = markOf(of, name);
      const pick = h('button', { class: 'line-pick', type: 'button', 'aria-pressed': String(raised === mark), title: 'Make this line stand out' }, name);
      pick.dataset['mark'] = mark;
      pick.addEventListener('click', () => {
        raised = raised === mark ? null : mark;
        showRaised();
      });
      const peak = whole.get(key(name));
      const value = h('span', { class: 'line-value' });
      sharedRows.push({ head, value, values, whole: peak === undefined ? '' : amount(peak, unitOfMeasure(measure)), unit: unitOfMeasure(measure), name: measure.name, timed: measure.timed?.name ?? measure.name });
      return h('li', { class: `is-s${slot}` }, pick, ' ', value);
    }));
  }
  byId('shared-note').textContent = found.flatMap(leftNote).join(' ');
  show('beside-part', false);
  const pick = byId<HTMLSelectElement>('pick');
  if (![...pick.options].some((option) => option.value === 'group')) pick.prepend(h('option', { value: 'group' }, 'The parts taken together'));
  pick.value = 'group';
  for (const button of document.querySelectorAll<HTMLButtonElement>('.pick')) {
    button.setAttribute('aria-pressed', 'false');
    button.closest('tr')?.classList.remove('is-chosen');
  }
  drawChart();
  return true;
}

/** The line that stands out among those of several parts, in the chart and beside its name. */
function showRaised(): void {
  chart?.raise(sharing ? raised : null);
  for (const button of document.querySelectorAll<HTMLButtonElement>('.line-pick')) button.setAttribute('aria-pressed', String(button.dataset['mark'] === raised));
}

function showChosen(): void {
  if (!ran(outcome)) return;
  if (showShared(outcome)) return;
  byId('pick').querySelector('option[value="group"]')?.remove();
  const { done } = outcome;
  const chosen = chosenNow();
  const { title, facts, strips: own } = partOf(outcome, chosen);
  const found = againstNow();
  const dashes = found ? dashesOf(found, chosen, own) : [];
  strips = own.map((strip, i) => ({ ...strip, lines: [...strip.lines, ...(dashes[i] ?? [])] }));
  const measured = chosen.kind === 'system' ? [] : putMeasured(outcome, chosen, strips);
  // A third strip wants more height than two have.
  byId('chart-part').style.setProperty('--strips', String(strips.length));
  byId('chart-part').classList.toggle('is-tall', strips.length > 2);
  byId('chart-title').textContent = title;
  byId('facts').replaceChildren(...facts.map(([name, value]) => h('div', null, h('dt', null, name), h('dd', null, value))));
  const lines = strips.flatMap((strip) => strip.lines.filter(({ look }) => look !== 'dashes'));
  byId('chart-legend').replaceChildren(
    ...(lines.length > 2 || measured.length ? lines.map(({ name, look, tone }) => h('li', { class: look === 'bars' ? 'is-bars' : look === 'area' && tone === 'water' ? 'is-water' : tone === 'second' ? 'is-second' : null }, name)) : []),
    ...measured.map(({ file, what }) => h('li', { class: 'is-measured' }, `Measured ${what.short.toLowerCase()}: ${file.name}`)),
    ...(dashes.some((twins) => twins.length) ? [h('li', { class: 'is-before' }, `Dashed: ${(base as Version).name}`)] : []),
  );
  showFit(measured, chosen.kind === 'system' ? '' : nameOf(done, chosen), outcome);
  showBeside(chosen);
  const value = chosen.kind === 'system' ? 'system' : `${chosen.kind}:${chosen.index}`;
  const pick = byId<HTMLSelectElement>('pick');
  // A part of a large model that the menu left out gets its line when it is picked on the map.
  if (![...pick.options].some((option) => option.value === value) && chosen.kind !== 'system') pick.append(h('option', { value }, nameOf(done, chosen)));
  pick.value = value;
  for (const button of document.querySelectorAll<HTMLButtonElement>('.pick')) {
    const on = chosen.kind !== 'system' && button.dataset['kind'] === chosen.kind && key(button.dataset['id'] ?? '') === key(nameOf(done, chosen));
    button.setAttribute('aria-pressed', String(on));
    button.closest('tr')?.classList.toggle('is-chosen', on);
  }
  drawChart();
}

function drawChart(): void {
  const done = outcome?.done;
  const box = byId('chart');
  if (!done) return;
  // A tab that is not open has no picture: it is drawn when the tab opens.
  if (box.clientWidth === 0) {
    chart = null;
    box.replaceChildren();
    return;
  }
  const { output } = done;
  const width = Math.max(Math.floor(box.clientWidth), 260);
  const focused = box.contains(document.activeElement);
  // A closer look belongs to the report times that it was taken of: another run of the same times keeps it.
  const times = `${output.periods} ${output.periods ? output.time(0) : 0} ${output.reportStep}`;
  if (times !== stretchOf) [stretch, stretchOf] = [null, times];
  chart = draw({ strips, periods: output.periods, time: (period) => output.time(period), label: `${byId('chart-title').textContent}: ${strips.map(({ title }) => title).join(' and ')} at every report time. The numbers are in SWMM’s report below.`, number: (value) => digits(value, 3) }, width, wide.matches ? Math.max(Math.floor(box.clientHeight), 170) : (innerWidth >= 700 ? 330 : 230) + Math.max(strips.length - 2, 0) * 130, stretch);
  box.replaceChildren(chart.svg);
  if (focused) chart.svg.focus();
  showRaised();
  showSpan();
  point(cursor);
  markChart();
}

/** The buttons of the closer look: what each can still do. */
function showSpan(): void {
  const periods = outcome?.done?.output.periods ?? 0;
  byId<HTMLButtonElement>('chart-closer').disabled = !canCloser(stretch, periods);
  byId<HTMLButtonElement>('chart-wider').disabled = stretch === null;
  byId<HTMLButtonElement>('chart-earlier').disabled = stretch === null || stretch.from <= 0;
  byId<HTMLButtonElement>('chart-later').disabled = stretch === null || stretch.to >= periods - 1;
  byId<HTMLButtonElement>('chart-whole').disabled = stretch === null;
}

/** Another stretch of the run in the chart, or the whole run again. */
function showStretch(next: Span | null): void {
  if (next === stretch || (next && stretch && next.from === stretch.from && next.to === stretch.to)) return;
  stretch = next;
  drawChart();
}

/** The period that a closer or a wider look is about: the one under the pointer, the one that the pictures show, or the middle. */
function stretchAbout(): number {
  const periods = outcome?.done?.output.periods ?? 0;
  const [from, to] = stretch ? [stretch.from, stretch.to] : [0, Math.max(periods - 1, 0)];
  const within = (period: number): boolean => period >= from && period <= to;
  return within(cursor) ? cursor : ran(outcome) && (profile !== null || (mapTimed && fresh())) && within(shownTime) ? shownTime : (from + to) / 2;
}

/** The dotted line in the chart: the time of the other pictures, while one of them shows a time. */
function markChart(): void {
  chart?.mark(ran(outcome) && (profile !== null || (mapTimed && fresh())) ? Math.min(shownTime, outcome.done.output.periods - 1) : -1);
}

function point(period: number): void {
  const done = outcome?.done;
  cursor = period;
  if (!done || !chart) return;
  chart.point(period);
  // A closer look says what it is of, in fewer words than the whole run has room for.
  const [first, end] = stretch ? [moment.format(done.output.time(stretch.from)), moment.format(done.output.time(stretch.to))] : ['', ''];
  const day = first.slice(0, first.lastIndexOf(', ') + 2);
  const idle = stretch
    ? `The chart shows ${first} to ${day !== '' && end.startsWith(day) ? end.slice(day.length) : end}. ${touch.matches ? 'Touch' : 'Move over'} it to read a value.`
    : `${touch.matches ? 'Touch' : 'Move over'} the chart to read a value.${profile !== null || mapTimed ? ` A ${touch.matches ? 'tap' : 'click'} shows that time in the pictures: the dotted line.` : ''}`;
  if (sharing) {
    for (const { head, value, values, whole, unit, name, timed } of sharedRows) {
      const now = period < 0 ? NaN : values[period] as number;
      head.textContent = `${period < 0 ? name : timed}:`;
      value.textContent = period < 0 ? whole : Number.isNaN(now) ? '' : amount(now, unit);
    }
    byId('reading').textContent = period < 0 ? idle : `${moment.format(done.output.time(period))}: the numbers beside the names are of this time.`;
    return;
  }
  byId('reading').textContent = period < 0
    ? idle
    : `${moment.format(done.output.time(period))}: ${strips.flatMap(({ title, lines, points }) => {
      const unit = /\(([^)]+)\)/.exec(title)?.[1] ?? '';
      return [
        ...lines.filter(({ values }) => !Number.isNaN(values[period] as number)).map(({ name, values }) => `${name.toLowerCase()} ${digits(values[period] as number, 3)} ${unit}`),
        // The measurement of this time, where one lies within half a report step of it.
        ...(points ?? []).flatMap(({ name, times, values }) => {
          const at = nearest(times, done.output.time(period), done.output.reportStep * 500);
          return at < 0 ? [] : [`${name.toLowerCase()} ${digits(values[at] as number, 3)} ${unit}`];
        }),
      ];
    }).join(', ')}`;
}

function watchChart(): void {
  const box = byId('chart');
  // A mouse that is pressed and pulled across the chart takes a stretch of time for a closer look. A finger reads
  // values as it goes, as before: the buttons are for it.
  let pull: { pointer: number; x: number; from: number; far: boolean } | null = null;
  let pulled = false;
  const follow = (event: PointerEvent): void => {
    if (!chart) return;
    const at = chart.indexAt(event.clientX);
    point(at);
    if (!pull || pull.pointer !== event.pointerId) return;
    if (Math.abs(event.clientX - pull.x) > 6) pull.far = true;
    if (pull.far) chart.band(pull.from, at);
  };
  box.addEventListener('pointermove', follow);
  box.addEventListener('pointerdown', (event) => {
    follow(event);
    if (!chart || event.pointerType === 'touch' || event.button !== 0) return;
    pull = { pointer: event.pointerId, x: event.clientX, from: chart.indexAt(event.clientX), far: false };
    box.setPointerCapture(event.pointerId);
  });
  const letGo = (event: PointerEvent, take: boolean): void => {
    if (!pull || pull.pointer !== event.pointerId) return;
    const { from, far } = pull;
    pull = null;
    if (box.hasPointerCapture(event.pointerId)) box.releasePointerCapture(event.pointerId);
    chart?.band(-1, -1);
    if (!far) return;
    // The click that ends the pull is not a click on a time.
    pulled = true;
    setTimeout(() => { pulled = false; });
    const periods = outcome?.done?.output.periods ?? 0;
    if (take && chart) showStretch(between(from, chart.indexAt(event.clientX), periods));
  };
  box.addEventListener('pointerup', (event) => letGo(event, true));
  box.addEventListener('pointercancel', (event) => letGo(event, false));
  box.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'mouse' && !pull) point(-1);
  });
  box.addEventListener('click', (event) => {
    if (!chart || !ran(outcome) || pulled) return;
    stopPlaying();
    setTime(chart.indexAt(event.clientX));
  });
  box.addEventListener('dblclick', () => showStretch(null));
  // A wheel scrolls the page, as everywhere. With Ctrl, or as a pinch on a touchpad, it zooms the time under the pointer.
  box.addEventListener('wheel', (event) => {
    const periods = outcome?.done?.output.periods ?? 0;
    if (!chart || !event.ctrlKey || periods < 2) return;
    event.preventDefault();
    showStretch(zoomed(stretch, periods, chart.indexAt(event.clientX), event.deltaY < 0 ? 0.5 : 2));
  }, { passive: false });
  const press = (id: string, next: () => Span | null, then: string): void => {
    byId(id).addEventListener('click', () => {
      showStretch(next());
      // A button that has done all it can hands the keyboard to one that can do something.
      if (byId<HTMLButtonElement>(id).disabled) byId(then).focus();
    });
  };
  const periodsNow = (): number => outcome?.done?.output.periods ?? 0;
  press('chart-closer', () => zoomed(stretch, periodsNow(), stretchAbout(), 0.5), 'chart-wider');
  press('chart-wider', () => zoomed(stretch, periodsNow(), stretchAbout(), 2), 'chart-closer');
  press('chart-earlier', () => (stretch ? shifted(stretch, periodsNow(), -0.5) : null), 'chart-later');
  press('chart-later', () => (stretch ? shifted(stretch, periodsNow(), 0.5) : null), 'chart-earlier');
  press('chart-whole', () => null, 'chart-closer');
  box.addEventListener('keydown', (event) => {
    const done = outcome?.done;
    if (done && cursor >= 0 && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      stopPlaying();
      setTime(cursor);
      return;
    }
    // Plus and minus look closer and wider, about the time that is being read; 0 is the whole run again.
    if (done && ['+', '=', '-', '0'].includes(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      showStretch(event.key === '0' ? null : zoomed(stretch, done.output.periods, stretchAbout(), event.key === '-' ? 2 : 0.5));
      return;
    }
    if (!done || !['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape'].includes(event.key)) return;
    event.preventDefault();
    const last = done.output.periods - 1;
    const jump = event.shiftKey ? 10 : 1;
    // In a closer look the arrows start from its first time, and Home and End are the ends of the run all the same.
    const start = cursor < 0 || (stretch !== null && (cursor < stretch.from || cursor > stretch.to)) ? (stretch?.from ?? 0) - (event.key === 'ArrowRight' ? jump : 0) : cursor;
    const next = event.key === 'Escape' ? -1 : event.key === 'Home' ? 0 : event.key === 'End' ? last : Math.min(Math.max(start + (event.key === 'ArrowLeft' ? -jump : jump), 0), last);
    // The closer look goes with the time that is read.
    if (stretch && next >= 0) showStretch(showing(stretch, done.output.periods, next));
    point(next);
  });
}

// ---------------------------------------------------------------- the pipes from the side

/**
 * The highest water at some nodes of a run, not a number where the run has no such node. SWMM's report knows what
 * happened between two report times, and rounds it; the results file has every digit of the report times only.
 */
function topsOf({ report, done }: Ran, ids: readonly string[]): Float64Array {
  const told = byName(report.nodeDepth);
  return Float64Array.from(ids, (id) => {
    const index = done.indexOf.node.get(key(id));
    const seen = index === undefined ? NaN : done.output.series('node', index, 'head').reduce((most, head) => Math.max(most, head), -Infinity);
    const said = told.get(key(id))?.maxHGL ?? NaN;
    return Number.isNaN(said) ? seen : Number.isNaN(seen) ? said : Math.max(seen, said);
  });
}
/** A height over the sea, or over whatever the model counts from. */
const level = (value: number, unit: string): string => `${numeral(value, 2)} ${unit}`;

function stopPlaying(): void {
  clearInterval(playing);
  playing = 0;
  for (const id of ['profile-play', 'map-play']) byId(id).textContent = 'Play';
}

/** Moves every picture that shows one time to another one. The map does when it is asked to, and from then on. */
function setTime(period: number, onMap = false): void {
  [shownTime, timed] = [period, true];
  if (onMap && !mapTimed) {
    mapTimed = true;
    showMap();
    point(cursor);
  } else fillMap();
  fillProfile();
  markChart();
}

/** The node to draw the first picture through: where the most water came out, or else the outfall that took the most. */
function worthSeeing({ summary, marks }: Done, web: Web): string | null {
  const joined = (node: string): boolean => web.down.has(node) || web.up.has(node);
  const [worst] = [...marks.flooded].filter(([node]) => joined(node)).sort(([, a], [, b]) => b - a);
  if (worst) return worst[0];
  const [busiest] = summary.nodes.filter(({ id, type }) => type === 'outfall' && joined(key(id))).sort((a, b) => b.inflow.value - a.inflow.value);
  return busiest ? key(busiest.id) : web.down.keys().next().value ?? null;
}

/** The run through a node or a link that says the most about it. */
function runThrough({ output, summary }: Done, web: Web, part: string | Edge): { from: string; edges: Edge[] } {
  const peaks = new Map(summary.links.map(({ id, flow }) => [key(id), flow.value]));
  return through(web, part, output, ({ id }) => peaks.get(key(id)) ?? 0);
}

function setProfile(web: Web, from: string, edges: Edge[]): void {
  if (!ran(outcome)) return;
  const { output } = outcome.done;
  const route = routeOf(modelOf(outcome.doc), output, web, from, edges);
  profile = route ? { of: outcome, web, from, edges, route, highest: topsOf(outcome, route.stops.map(({ id }) => id)), before: null, against: null } : null;
  if (!profile) return;
  wanted = { from, edges };
  stopped = -1;
  if (!timed || shownTime >= output.periods) shownTime = fullest(output, profile.route);
}

/** After a run: the same pipes as before while the model still has them, or else the ones most worth a look. */
function routeAgain(): void {
  stopPlaying();
  profile = null;
  if (!ran(outcome)) return;
  const { done } = outcome;
  const web = webOf(modelOf(outcome.doc), done.output);
  const same = wanted?.edges.map((old) => (web.down.get(old.from) ?? []).find((edge) => key(edge.id) === key(old.id) && edge.to === old.to));
  if (wanted && same && same.every((edge) => edge !== undefined)) setProfile(web, wanted.from, same as Edge[]);
  if (profile) return;
  const start = worthSeeing(done, web);
  if (start === null) return;
  const { from, edges } = runThrough(done, web, start);
  setProfile(web, from, edges);
}

/** The node or link that is selected, when the picture could go through it and does not. */
function offTheRun(): string | Edge | null {
  if (!profile || !selected) return null;
  const { web, route, edges } = profile;
  const family = familyOf(selected.kind);
  const name = key(selected.id);
  if (family === 'node') return (web.down.has(name) || web.up.has(name)) && !route.stops.some(({ id }) => key(id) === name) ? name : null;
  if (family !== 'link' || edges.some(({ id }) => key(id) === name)) return null;
  for (const group of web.down.values()) {
    const edge = group.find(({ id }) => key(id) === name);
    if (edge) return edge;
  }
  return null;
}

function showProfile(): void {
  const on = profile !== null && ran(outcome) && profile.of === outcome;
  show('profile-part', on);
  if (!on || !profile || !ran(outcome)) return;
  const { done } = outcome;
  const { route, web } = profile;
  const unit = unitsOf(done.output).depth;
  const found = againstNow();
  if (profile.against !== found) {
    // Heights in feet beside heights in metres would be a picture of nothing.
    const old = found && found.was.done.output.metric === done.output.metric ? topsOf(found.was, route.stops.map(({ id }) => id)) : null;
    [profile.against, profile.before] = [found, old?.some((one) => !Number.isNaN(one)) ? old : null];
  }
  const { before } = profile;
  const nameOfNode = (node: string): string => done.output.nodes[web.nodes.get(node) as number]?.id ?? node;
  const option = (node: string): HTMLOptionElement => h('option', { value: node }, nameOfNode(node));
  const [first, last] = [route.stops[0] as Route['stops'][number], route.stops.at(-1) as Route['stops'][number]];
  // In the order of the model, and of a large model only the start that is shown and the first few thousand.
  const starts = done.output.nodes.map(({ id }) => key(id)).filter((node) => web.down.has(node));
  const from = byId<HTMLSelectElement>('profile-from');
  from.replaceChildren(...starts.slice(0, MENU).map(option));
  if (![...from.options].some(({ value }) => value === profile?.from)) from.append(option(profile.from));
  from.value = profile.from;
  const to = byId<HTMLSelectElement>('profile-to');
  to.replaceChildren(...[...below(web, profile.from).keys()].slice(0, MENU).map(option));
  if (![...to.options].some(({ value }) => value === key(last.id))) to.append(option(key(last.id)));
  to.value = key(last.id);

  const off = offTheRun();
  show('profile-other', off !== null);
  if (off !== null && selected) byId('profile-through').textContent = `Draw it through ${selected.id} instead`;

  const out = route.stops.filter(({ id }) => done.marks.flooded.has(key(id))).map(({ id }) => id);
  const rooms = route.stops.flatMap(({ id, type, ground }, i) => (type === 'outfall' ? [] : [{ id, room: ground - (profile?.highest[i] as number) }])).sort((a, b) => a.room - b.room);
  byId('profile-least').textContent = out.length
    ? `Water came out at ${out.length > 4 ? `${count(out.length, 'node')} of this run` : list(out)}.`
    : rooms[0] ? `Nowhere on this run did the water reach the ground. It came closest at ${rooms[0].id}: ${level(rooms[0].room, unit)} to spare.` : '';
  byId('profile-legend').replaceChildren(
    h('li', { class: 'is-water' }, 'Water at the time shown'),
    h('li', { class: 'is-second' }, 'Highest in the run'),
    ...(before ? [h('li', { class: 'is-before is-second' }, `Dashed: highest in ${(base as Version).name}`)] : []),
    ...(out.length ? [h('li', { class: 'is-puddle' }, 'Comes out here')] : []),
  );
  table('along', ['Node', `Ground (${unit})`, `Highest water (${unit})`, `Room left (${unit})`, ...(before ? [`Highest before (${unit})`] : [])], route.stops.slice(0, 5 * ROWS).map(({ id, type, ground }, i) => {
    const top = profile?.highest[i] as number;
    const open = type === 'outfall';
    return {
      kind: 'node' as const,
      id,
      cells: [open ? '–' : numeral(ground, 2), numeral(top, 2), open ? '–' : done.marks.flooded.has(key(id)) ? 'none' : numeral(Math.max(ground - top, 0), 2), ...(before ? [Number.isNaN(before[i] as number) ? '–' : numeral(before[i] as number, 2)] : [])],
    };
  }), route.stops.length, 'of this run.');
  byId('profile-lead').dataset['run'] = `From ${first.id} to ${last.id}: ${count(route.reaches.length, route.reaches.every(({ kind }) => kind === 'conduit') ? 'pipe' : 'link')}, ${amount(route.reaches.reduce((sum, { kind, run }) => sum + (kind === 'conduit' ? run : 0), 0), unit)}.`;
  drawProfile();
}

function drawProfile(): void {
  const box = byId('profile');
  if (!profile || !ran(outcome) || profile.of !== outcome) return;
  // Behind another tab there is no picture, and still a time.
  if (box.clientWidth === 0) {
    side = null;
    box.replaceChildren();
    fillProfile();
    return;
  }
  const { done } = outcome;
  const { route } = profile;
  const width = Math.max(Math.floor(box.clientWidth), 260);
  const focused = box.contains(document.activeElement);
  const chosen = selected && familyOf(selected.kind) === 'node' ? route.stops.findIndex(({ id }) => key(id) === key((selected as Ref).id)) : -1;
  const lead = byId('profile-lead');
  side = drawSide({
    route,
    highest: profile.highest,
    before: profile.before,
    chosen,
    wet: new Set(route.stops.flatMap(({ id }, i) => (done.marks.flooded.has(key(id)) ? [i] : []))),
    unit: unitsOf(done.output).depth,
    label: `${lead.dataset['run']} The ground, the pipes and the water in them, seen from the side. The numbers are in the table under the picture.`,
    number: (value, places) => numeral(value, places),
  }, width, wide.matches ? Math.max(Math.floor(box.clientHeight), 190) : width < 520 ? 260 : 340);
  box.replaceChildren(side.svg);
  if (focused) side.svg.focus();
  lead.textContent = `${lead.dataset['run']} Heights are drawn ${numeral(side.stretch, side.stretch < 10 ? 1 : 0)} times larger than lengths.`;
  fillProfile();
}

/** Puts the water of the time that is shown into the picture. */
function fillProfile(): void {
  if (!profile || !ran(outcome)) return;
  const { output } = outcome.done;
  const period = Math.min(shownTime, output.periods - 1);
  const slider = byId<HTMLInputElement>('profile-time');
  const clock = moment.format(output.time(period));
  slider.max = String(output.periods - 1);
  slider.value = String(period);
  slider.setAttribute('aria-valuetext', clock);
  byId('profile-clock').textContent = clock;
  if (!side) return;
  const { stops } = profile.route;
  side.fill(stops.map(({ node }) => output.value('node', node, 'head', period)), stops.map(({ node }) => output.value('node', node, 'flooding', period)));
  pointStop(stopped);
}

function pointStop(stop: number): void {
  stopped = stop;
  if (!profile || !side || !ran(outcome)) return;
  const { output } = outcome.done;
  const unit = unitsOf(output).depth;
  side.point(stop);
  const at = profile.route.stops[stop];
  if (!at) {
    byId('profile-reading').textContent = `${touch.matches ? 'Touch' : 'Move over'} the picture to read a node${touch.matches ? '' : ', and click to see it on the map'}.`;
    return;
  }
  const period = Math.min(shownTime, output.periods - 1);
  const head = output.value('node', at.node, 'head', period);
  const top = profile.highest[stop] as number;
  const room = at.ground - head;
  byId('profile-reading').textContent = at.type === 'outfall'
    ? `${at.id}: the pipe ends at ${level(at.invert, unit)}. Water at ${level(head, unit)}, highest ${level(top, unit)}.`
    : `${at.id}: ground at ${level(at.ground, unit)}, water at ${level(head, unit)}, ${output.value('node', at.node, 'flooding', period) > 0 || room <= 0 ? 'and coming out' : `${level(room, unit)} under it`}. Highest ${level(top, unit)}.`;
}

function play(onMap: boolean): void {
  if (playing || !ran(outcome)) {
    stopPlaying();
    return;
  }
  const last = outcome.done.output.periods - 1;
  if (last < 1) return;
  const from = shownTime >= last ? 0 : shownTime;
  // By the clock, so that a large model that draws slowly leaves times out and does not take longer. The whole run
  // takes a quarter of a minute at most, and a short one is not over before anybody saw it.
  const each = Math.min(Math.max(last * 60, 6000), 15000) / last;
  const began = performance.now();
  setTime(from, onMap);
  for (const id of ['profile-play', 'map-play']) byId(id).textContent = 'Pause';
  playing = window.setInterval(() => {
    const period = Math.min(from + Math.floor((performance.now() - began) / each), last);
    if (period !== shownTime) setTime(period);
    if (period >= last) stopPlaying();
  }, 50);
}

function watchProfile(): void {
  const box = byId('profile');
  const reroute = (from: string, edges: Edge[] | null): void => {
    if (!profile || !edges || edges.length === 0) return;
    stopPlaying();
    setProfile(profile.web, from, edges);
    showProfile();
    showChosen();
  };
  byId('profile-from').addEventListener('change', (event) => {
    if (!profile || !ran(outcome)) return;
    const from = (event.currentTarget as HTMLSelectElement).value;
    // To where it went before, when the water of the new start gets there. Else down with the most water.
    const end = key((profile.route.stops.at(-1) as Route['stops'][number]).id);
    const down = runThrough(outcome.done, profile.web, from).edges;
    reroute(from, wayDown(below(profile.web, from), from, end) ?? down.slice(down.findIndex((edge) => edge.from === from)));
  });
  byId('profile-to').addEventListener('change', (event) => {
    if (profile) reroute(profile.from, wayDown(below(profile.web, profile.from), profile.from, (event.currentTarget as HTMLSelectElement).value));
  });
  byId('profile-through').addEventListener('click', () => {
    const off = offTheRun();
    if (!profile || !ran(outcome) || off === null) return;
    const { from, edges } = runThrough(outcome.done, profile.web, off);
    reroute(from, edges);
    byId('profile').scrollIntoView({ block: 'nearest' });
  });
  byId('profile-time').addEventListener('input', (event) => {
    stopPlaying();
    setTime(Number((event.currentTarget as HTMLInputElement).value));
  });
  byId('profile-play').addEventListener('click', () => play(false));
  const pick = (stop: number): void => {
    const at = profile?.route.stops[stop];
    if (at && project) select(find(modelNow(), 'node', at.id));
  };
  const follow = (event: PointerEvent): void => {
    if (side) pointStop(side.stopAt(event.clientX));
  };
  box.addEventListener('pointermove', follow);
  box.addEventListener('pointerdown', follow);
  box.addEventListener('pointerleave', (event) => {
    // Not while the keys are moving it: a page that scrolls under a resting mouse leaves too.
    if (event.pointerType === 'mouse' && !box.contains(document.activeElement)) pointStop(-1);
  });
  box.addEventListener('click', (event) => {
    if (side) pick(side.stopAt(event.clientX));
  });
  box.addEventListener('keydown', (event) => {
    if (!profile || !['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape', 'Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    const last = profile.route.stops.length - 1;
    if (event.key === 'Enter' || event.key === ' ') pick(stopped);
    else pointStop(event.key === 'Escape' ? -1 : event.key === 'Home' ? 0 : event.key === 'End' ? last : Math.min(Math.max((stopped < 0 && event.key === 'ArrowRight' ? -1 : stopped < 0 ? last + 1 : stopped) + (event.key === 'ArrowLeft' ? -1 : 1), 0), last));
  });
}

// ---------------------------------------------------------------- the map in the colours of a number

const COLOURS = 'swmm-web.colours';
/** What each kind of part is coloured by: a number of theirs, or nothing. */
const themes: Record<Themed, string> = { link: '', node: '', area: '' };
const PARTS: Record<Themed, { many: string; one: string; plain: string }> = {
  link: { many: 'Links', one: 'link', plain: 'Whether they ran full' },
  node: { many: 'Nodes', one: 'node', plain: 'Whether they flooded' },
  area: { many: 'Subcatchments', one: 'subcatchment', plain: 'Nothing' },
};
/** A number of the parts that are drawn, and the classes that it falls into. */
interface Coloured {
  measure: Measure;
  /** What the numbers are of: the model, or a run of it. */
  from: object;
  network: Network;
  unit: string;
  values: Float64Array;
  /** Null when no part has the number. */
  classes: Classes | null;
  tones: Uint8Array;
  /** The same at one time of the run, where the results have it, in arrays that the next time is put into. */
  timed: { read: (record: Float32Array, into: Float32Array) => void; values: Float32Array; tones: Uint8Array } | null;
}
const coloured: { [K in Themed]: Coloured | null } = { link: null, node: null, area: null };
/** The colours that are on the map. */
let tinted: { [K in Themed]: Tint | null } = { link: null, node: null, area: null };
let record = new Float32Array(0);

const unitOf = (unit: UnitOf, model: Model): string => {
  const metric = isMetric(model);
  return { length: metric ? 'm' : 'ft', flow: FLOW[flowUnits(model) as FlowUnit] ?? '', speed: metric ? 'm/s' : 'ft/s', rain: metric ? 'mm' : 'in', area: metric ? 'ha' : 'ac', percent: '%', none: '' }[unit];
};
/** The report time that the map shows, or null for the whole run. */
const periodNow = (): number | null => (mapTimed && ran(outcome) && fresh() ? Math.min(shownTime, outcome.done.output.periods - 1) : null);

/** The number that a kind of part is coloured by. Null when none is chosen, and for a result while the model is ahead of its run. */
function colourOf(of: Themed): Coloured | null {
  const measure = measureOf(of, themes[of]);
  if (!measure || !project) return null;
  const run = measure.from === 'run' && ran(outcome) && fresh() ? outcome : null;
  if (measure.from === 'run' && !run) return null;
  const [network, model] = [networkNow(), modelNow()];
  const from = run ? run.done : model;
  const kept = coloured[of];
  if (kept && kept.measure === measure && kept.from === from && kept.network === network) return kept;
  const parts: readonly { id: string }[] = of === 'link' ? network.links : of === 'node' ? network.nodes : network.areas;
  const found = run ? ofRun(measure, { output: run.done.output, summary: run.done.summary, report: run.report }) : ofModel(model, measure);
  const values = Float64Array.from(parts, ({ id }) => found.get(key(id)) ?? NaN);
  const classes = classesOf(values, fixed, measure);
  const read = run && classes ? atTime(measure, run.done.output, parts.map(({ id }) => id)) : null;
  const made: Coloured = {
    measure, from, network, unit: unitOf(measure.unit, model), values, classes,
    tones: classes ? tonesOf(values, classes) : new Uint8Array(parts.length),
    timed: read ? { read, values: new Float32Array(parts.length), tones: new Uint8Array(parts.length) } : null,
  };
  coloured[of] = made;
  return made;
}

/** Every edge of a scale with as many decimals as the others: 1.8, 1.9, 2.0. */
const fixed = (value: number, places: number): string => value.toLocaleString('en-CA', { minimumFractionDigits: places, maximumFractionDigits: places });
/** A number beside a name on the map: three digits at least, and the decimals of its scale, so that 103.2 m is not 103. */
function valueText(value: number, places: number): string {
  if (!Number.isFinite(value)) return '';
  const whole = Math.max(Math.floor(Math.log10(Math.abs(value) || 1)) + 1, 1);
  return numeral(value, Math.min(Math.max(places, 3 - whole), 4));
}
/** The colours of one kind of part: of the whole run, or of the time that the map shows where the results have that. */
function tintOf(of: Themed): Tint | null {
  const colour = colourOf(of);
  if (!colour?.classes) return null;
  const period = periodNow();
  const { timed, values } = colour;
  const { places } = colour.classes;
  if (period === null || !timed || !ran(outcome)) return { tones: colour.tones, text: (index) => valueText(values[index] as number, places) };
  const { output } = outcome.done;
  if (record.length !== output.recordLength) record = new Float32Array(output.recordLength);
  output.record(period, record);
  timed.read(record, timed.values);
  tonesOf(timed.values, colour.classes, timed.tones);
  return { tones: timed.tones, text: (index) => valueText(timed.values[index] as number, places) };
}

/** The legend of the colours: the classes of each number, and how many parts are in each. */
function showColours(): void {
  const timedNow = periodNow() !== null;
  for (const of of THEMED) {
    const box = byId(`scale-${of}`);
    const measure = measureOf(of, themes[of]);
    const colour = measure ? colourOf(of) : null;
    const tint = tinted[of];
    const { one } = PARTS[of];
    if (!measure) box.replaceChildren();
    else if (!colour?.classes || !tint) box.replaceChildren(h('p', null, measure.from === 'run' && !(ran(outcome) && fresh()) ? 'Comes with the next run of the model.' : `No ${one} of this model has it.`));
    else {
      const { classes, unit } = colour;
      const counts = new Array<number>(TONES + 1).fill(0);
      for (let i = 0; i < tint.tones.length; i += 1) counts[tint.tones[i] as number] = (counts[tint.tones[i] as number] ?? 0) + 1;
      const row = (tone: number, name: string): HTMLLIElement => h(
        'li', { class: `is-tone-${tone}` }, h('span', { class: 'scale-name' }, name),
        h('span', { class: 'scale-count' }, numeral(counts[tone] ?? 0, 0), h('span', { class: 'visually-hidden' }, ` ${counts[tone] === 1 ? one : `${one}s`}`)),
      );
      // The menu names the number of the whole run. At one time of it the map shows another: what it is then.
      const then = timedNow && colour.timed && measure.timed ? `${measure.timed.name} at the time shown` : '';
      box.replaceChildren(
        h('p', null, then ? `${then}${unit && `, in ${unit}`}, and how many ${one}s` : `${unit ? `In ${unit}, and` : 'And'} how many ${one}s`),
        h('ol', { class: `scale is-${of}` }, ...classes.names.map((text, i) => row(classes.tones[i] as number, text)), ...(counts[0] ? [row(0, 'Without it')] : [])),
      );
    }
  }
}

function watchColours(): void {
  const box = byId<HTMLDetailsElement>('colour-box');
  const keep = (): void => {
    try {
      localStorage.setItem(COLOURS, JSON.stringify({ ...themes, open: box.open }));
    } catch {
      // The colours stay until the page is closed.
    }
  };
  try {
    const kept = JSON.parse(localStorage.getItem(COLOURS) ?? '{}') as Partial<Record<Themed | 'open', unknown>>;
    for (const of of THEMED) {
      const id = kept[of];
      if (typeof id === 'string' && measureOf(of, id)) themes[of] = id;
    }
    // A map in colours that nothing explains is a riddle: the box comes back open with them.
    box.open = kept.open === true || THEMED.some((of) => themes[of] !== '');
  } catch {
    // A browser that keeps nothing starts with the map as it always was.
  }
  box.addEventListener('toggle', () => {
    keep();
    // On the desk the open box lies on the map, and the model keeps out from under it.
    if (whole) showMap();
  });
  for (const of of THEMED) {
    const menu = byId<HTMLSelectElement>(`colour-${of}`);
    const group = (label: string, from: Measure['from']): HTMLOptGroupElement => h('optgroup', { label }, ...MEASURES.filter((one) => one.of === of && one.from === from).map(({ id, name }) => h('option', { value: id }, name)));
    menu.replaceChildren(h('option', { value: '' }, PARTS[of].plain), group('From the run', 'run'), group('From the model', 'model'));
    menu.value = themes[of];
    menu.addEventListener('change', () => {
      themes[of] = menu.value;
      keep();
      showMap();
    });
  }
}

// ---------------------------------------------------------------- the map

/** The ground to show: around everything that has a place, or the sheet that the file gives its map. */
function extent(): Box {
  const sizes = mapWord(modelNow(), 'DIMENSIONS').map((word) => numberOf(word));
  const [minX, minY, maxX, maxY] = sizes;
  const sheet: Box = sizes.length === 4 && minX != null && minY != null && maxX != null && maxY != null && maxX > minX && maxY > minY ? { minX, minY, maxX, maxY } : { minX: 0, minY: 0, maxX: 1000, maxY: 700 };
  const { box } = networkNow();
  // An empty map with a drawing behind it shows the drawing: that is what the model will be drawn over.
  if (!box) return around(layers.filter(({ shown }) => shown).map(layerBox)) ?? sheet;
  // One node, or a few in a row, still need ground around them to draw on.
  const [across, up] = [box.maxX - box.minX, box.maxY - box.minY];
  const least = Math.max(across, up) > 0 ? Math.max(across, up) * 0.4 : (sheet.maxX - sheet.minX) / 2;
  const [padX, padY] = [Math.max(least - across, 0) / 2, Math.max(least - up, 0) / 2];
  return { minX: box.minX - padX, minY: box.minY - padY, maxX: box.maxX + padX, maxY: box.maxY + padY };
}

/** The model with what is being dragged at the place it is dragged to. */
function shownNetwork(): Network {
  const network = networkNow();
  if (!moving) return network;
  const { at } = moving;
  if ('grip' in moving) {
    const { part, grip, from } = moving;
    if (part.kind === 'subcatchment') return { ...network, areas: network.areas.map((own) => (key(own.id) === key(part.id) ? { ...own, outline: pulled(own.outline, grip, at, from) } : own)) };
    return { ...network, links: network.links.map((own) => (key(own.id) === key(part.id) ? { ...own, path: [own.path[0] as Point, ...pulled(own.path.slice(1, -1), grip, at), own.path.at(-1) as Point] } : own)) };
  }
  const id = key(moving.ref.id);
  if (moving.ref.kind === 'gage') return { ...network, gauges: network.gauges.map((gauge) => (key(gauge.id) === id ? { ...gauge, at } : gauge)) };
  return {
    ...network,
    nodes: network.nodes.map((node) => (key(node.id) === id ? { ...node, at } : node)),
    links: network.links.map((link) => (key(link.from) === id || key(link.to) === id ? { ...link, path: [key(link.from) === id ? at : link.path[0] as Point, ...link.path.slice(1, -1), key(link.to) === id ? at : link.path.at(-1) as Point] } : link)),
  };
}

/** A bend or a corner was let go at a new place, or the whole of an outline was. */
function reshape({ part, grip, from, at }: Pull): void {
  if (!project || !map) return;
  // Six pixels off the straight line still count as on it.
  const reach = 6 * map.perPixel;
  if (part.kind === 'subcatchment') {
    const was = networkNow().areas.find(({ id }) => key(id) === key(part.id))?.outline;
    if (!was) return;
    const drawn = pulled(was, grip, at, from);
    // A corner that is left on the line between its neighbours is no corner.
    const gone = grip.kind !== 'whole' && cornerIsStraight(drawn, grip.index, reach);
    if (gone && grip.kind === 'fresh') {
      drawSoon();
      return;
    }
    const outline = gone ? drawn.filter((_, i) => i !== grip.index) : drawn;
    const shaped = setOutline(project.doc, part.id, outline, decimals());
    const again = measured && grip.kind !== 'whole';
    const said = grip.kind === 'whole' ? `${part.id} moved, every corner by as much.`
      : gone ? `${part.id} has a corner less: it lay on the line between its neighbours.`
        : grip.kind === 'fresh' ? `${part.id} has a corner more.` : `The outline of ${part.id} changed.`;
    apply(again ? setCell(shaped, 'SUBCATCHMENTS', part.id, 3, write(areaOf(outline) / perArea(modelNow()), 4)) : shaped, `${said}${again ? ' Its area was measured again.' : ''}`);
    return;
  }
  const path = networkNow().links.find(({ id }) => key(id) === key(part.id))?.path;
  if (!path || path.length < 2) return;
  const drawn = pulled(path.slice(1, -1), grip, at);
  // A bend that is left on the straight line between its neighbours bends nothing.
  const gone = bendIsStraight([path[0] as Point, ...drawn, path.at(-1) as Point], grip.index, reach);
  if (gone && grip.kind === 'fresh') {
    drawSoon();
    return;
  }
  const bent = setBends(project.doc, part.id, gone ? drawn.filter((_, i) => i !== grip.index) : drawn, decimals());
  const again = measured && part.kind === 'conduit';
  const said = gone ? `${part.id} has a bend less: it lay on the straight line between its neighbours.` : grip.kind === 'fresh' ? `${part.id} has a bend more.` : `A bend of ${part.id} moved.`;
  apply(again ? measurePipes(bent, [part.id]).doc : bent, `${said}${again ? ' Its length was measured again.' : ''}`);
}

/** The two boxes about how the map looks: what it is coloured by, and what lies behind it. */
const OVER = ['colour-box', 'key-box'] as const;

/**
 * On the desk the two boxes hang from one corner of the map, so one is open at a time, and the box with the streets and
 * the drawings is shut until it is asked for. Under the map of a narrow screen it is open, where it takes nothing from
 * the map.
 */
function watchBoxes(): void {
  const boxes = OVER.map((id) => byId<HTMLDetailsElement>(id));
  const [, key] = boxes as [HTMLDetailsElement, HTMLDetailsElement];
  key.open = !wide.matches;
  for (const box of boxes) {
    box.addEventListener('toggle', () => {
      if (!wide.matches || !box.open) return;
      for (const other of boxes) if (other !== box) other.open = false;
    });
    // Escape shuts the box that the keyboard is in, and leaves the keyboard on its button.
    box.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !wide.matches || !box.open) return;
      event.stopPropagation();
      box.open = false;
      box.querySelector('summary')?.focus();
    });
  }
  key.addEventListener('toggle', () => {
    // On the desk the open box lies on the map, and the model keeps out from under it.
    if (whole) showMap();
  });
}

/**
 * The view with the whole model in it. On the desk the hint and the zoom buttons lie over the top of the map, so the
 * model keeps out from under them. An empty map has nothing to keep out, and its middle is the place it was started at.
 */
function fitted(width: number, height: number): View {
  const drawn = wide.matches && networkNow().box !== null;
  const over = drawn ? Math.min(44, height / 4) : 0;
  // The open box is 304 px wide, with 8 px beside it. A map of little width gives it less than that, and keeps some room for the model.
  const aside = drawn && OVER.some((id) => byId<HTMLDetailsElement>(id).open) ? Math.min(316, width * 0.45) : 0;
  const one = fit(extent(), width - aside, height - over);
  return { ...one, x: one.x + aside / 2 / one.scale, y: one.y + over / 2 / one.scale };
}

let mapSize = { width: 0, height: 0 };
function showMap(): void {
  if (!project) return;
  const box = byId('map');
  const width = Math.floor(box.clientWidth);
  if (width < 40) return;
  // On the desk the map is as high as its place. Elsewhere the height follows the width only: a phone that hides its
  // address bar would otherwise push the page around.
  const room = Math.max(Math.floor(box.clientHeight), 160);
  if (wide.matches ? width !== mapSize.width || room !== mapSize.height : width !== mapSize.width) mapSize = { width, height: wide.matches ? room : Math.round(Math.min(Math.max(innerHeight * 0.56, 300), 460)) };
  const { height } = mapSize;
  if (whole || !view) view = fitted(width, height);
  const network = shownNetwork();
  const now = frameNow();
  // What the whole run did, or the water of one time: not the two on each other.
  const marks = !now && fresh() ? outcome?.done?.marks ?? null : null;
  tinted = { link: tintOf('link'), node: tintOf('node'), area: tintOf('area') };
  const painted = THEMED.flatMap((of) => (tinted[of] ? [` ${PARTS[of].many} are coloured by ${measureOf(of, themes[of])?.name.toLowerCase() ?? ''}.`] : [])).join('');
  const model = modelNow();
  const units = key(mapWord(model, 'UNITS')[0] ?? '');
  const from = chain === null ? undefined : network.nodes.find(({ id }) => key(id) === key(chain as string))?.at;
  const pointer = hover ?? (keyed ? cross : null);
  const draft: Draft | null = from ? { kind: 'link', from, to: pointer } : corners.length ? { kind: 'area', corners, to: pointer } : null;
  map = drawMap({
    network, marks, before: marks ? againstNow()?.marks ?? null : null, theme: tinted, selected, group, draft, cross: keyed ? cross : null,
    // While lengths come from the map, one unit of it is one metre or one foot, as the flow unit has it.
    // Who said what the coordinates are has said their unit as well.
    unit: project.place ? (project.place.system === 'degrees' ? '°' : 'm') : measured ? (isMetric(model) ? 'm' : 'ft') : units === 'METERS' ? 'm' : units === 'FEET' ? 'ft' : units === 'DEGREES' ? '°' : '',
    label: `Map of the model: ${count(network.nodes.length, 'node')}, ${count(network.links.length, 'link')} and ${count(network.areas.length, 'subcatchment')}.${marks ? ` ${count(marks.flooded.size, 'node')} flooded and ${count(marks.full.size, 'pipe')} ran full; they are listed under Worst first.` : ''}${painted}${group.length ? ` ${countsOf(group)} are taken together.` : ''}`,
  }, view, width, height);
  map.fill(now?.wet ?? null);
  showWhen(now);
  // The streets stay where they are while the drawing over them is made again.
  const old = box.querySelector(':scope > svg');
  if (old) old.replaceWith(map.svg);
  else box.append(map.svg);
  showStreets(box, width, height);
  showLayers(width, height);
  box.classList.toggle('is-drawing', tool !== 'select');
  // With everything in view and nothing in hand, a finger on the map scrolls the page, as it would anywhere else.
  box.classList.toggle('is-still', whole && tool === 'select' && selected === null);
  byId<HTMLButtonElement>('zoom-fit').disabled = whole;
}

const streets = h('div', { class: 'streets', 'aria-hidden': 'true' });
/** The pictures that are on the page, by their address. */
const pictures = new Map<string, HTMLImageElement>();
/** The pictures of the view that is on the screen, and those of them that are still to be asked for. */
let ground = new Map<string, readonly number[]>();
let awaited = '';
let asking = 0;
/** A map that is dragged or zoomed passes many views that nobody looks at: new pictures wait until it stands still. */
const STILL = 150;
const laid = (matrix: readonly number[]): string => `matrix(${matrix.map((number) => number.toFixed(5)).join(',')})`;

/** Lays the street map behind the drawing: the pictures of this view, each over its own part of the map. */
function showStreets(box: HTMLElement, width: number, height: number): void {
  const where = project?.place ?? null;
  const tiles = where && view ? tilesOf(where, view, width, height) : null;
  if (!streets.isConnected) box.prepend(streets);
  box.classList.toggle('has-streets', tiles !== null);
  show('map-credit', tiles !== null);
  ground = new Map((tiles ?? []).map(({ z, x, y, matrix }) => [tileUrl(z, x, y), matrix]));
  // The pictures that are here move with the map at once, and those of another view go.
  for (const [url, picture] of pictures) {
    const matrix = ground.get(url);
    if (matrix) picture.style.transform = laid(matrix);
    else {
      picture.remove();
      pictures.delete(url);
    }
  }
  const missing = [...ground.keys()].filter((url) => !pictures.has(url)).join(' ');
  if (missing !== awaited) {
    clearTimeout(asking);
    awaited = missing;
    if (missing) asking = window.setTimeout(askStreets, STILL);
  }
  showPlaceNote();
}

function askStreets(): void {
  awaited = '';
  for (const [url, matrix] of ground) {
    if (pictures.has(url)) continue;
    const picture = h('img', { alt: '', draggable: 'false', decoding: 'async' });
    // One that does not come is left out, and not asked for again while it is in view.
    picture.addEventListener('error', () => {
      picture.hidden = true;
      showPlaceNote();
    });
    picture.style.transform = laid(matrix);
    pictures.set(url, picture);
    picture.src = url;
    streets.append(picture);
  }
}

/** Where the middle of the map is, so that a wrong zone shows as a wrong place. */
function showPlaceNote(): void {
  const where = project?.place ?? null;
  const middle = where && view ? spotOf(where, view) : null;
  const lost = [...pictures.values()].some((picture) => picture.hidden);
  const text = !where ? 'A SWMM file does not say where on Earth it is. Say what its coordinates are, and the streets come from OpenStreetMap.'
    : !middle || !byId('map').classList.contains('has-streets') ? `These coordinates are nowhere on Earth as ${placeText(where)}. Another zone, or another system?`
      : `The middle of the map is at ${spotText(middle)}.${lost ? ' Some of the street pictures did not come: OpenStreetMap may be out of reach.' : ''}`;
  const note = byId('place-note');
  if (note.textContent !== text) note.textContent = text;
}

/** The menus of the street map, as the model has them. */
function showPlace(): void {
  if (!project) return;
  const where = project.place;
  // A menu that is open keeps its place: nothing is written into it that it has already.
  const choose = (menu: HTMLSelectElement, value: string): void => {
    if (menu.value !== value) menu.value = value;
  };
  choose(byId<HTMLSelectElement>('place-system'), where?.system ?? '');
  const grid = where && where.system !== 'degrees' ? where : null;
  const zones = byId<HTMLSelectElement>('place-zone');
  show('place-zone-box', grid !== null);
  if (grid && zones.dataset['system'] !== grid.system) {
    zones.replaceChildren(...zonesOf(grid.system).map(([zone, text]) => h('option', { value: zone }, text)));
    zones.dataset['system'] = grid.system;
  }
  if (grid) choose(zones, String(grid.zone));
  const half = byId<HTMLSelectElement>('place-half');
  half.hidden = where?.system !== 'utm';
  if (where?.system === 'utm') choose(half, where.south ? 'south' : 'north');
  // A map with nothing on it yet can start anywhere. Its lengths are then metres.
  const model = modelNow();
  show('place-start', isMetric(model) && ['node', 'subcatchment', 'gage'].every((family) => namesOf(model, family as Family).length === 0));
}

function watchPlace(): void {
  const system = byId<HTMLSelectElement>('place-system');
  const zones = byId<HTMLSelectElement>('place-zone');
  const half = byId<HTMLSelectElement>('place-half');
  system.addEventListener('change', () => {
    // Southern Ontario to start with: the zone is the next thing to pick.
    setPlace(system.value === 'degrees' ? { system: 'degrees' } : system.value === 'utm' ? { system: 'utm', zone: 17, south: false } : system.value === 'mtm' ? { system: 'mtm', zone: 10 } : null);
  });
  const again = (): void => {
    const where = project?.place;
    if (where?.system === 'utm') setPlace({ system: 'utm', zone: Number(zones.value), south: half.value === 'south' });
    if (where?.system === 'mtm') setPlace({ system: 'mtm', zone: Number(zones.value) });
  };
  zones.addEventListener('change', again);
  half.addEventListener('change', again);
  byId<HTMLFormElement>('place-start').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!project) return;
    const spot = readSpot(byId<HTMLInputElement>('place-spot').value);
    const where = spot ? placeAt(spot) : null;
    const middle = spot && where ? pointOf(where, spot) : null;
    if (!spot || !where || !middle) {
      byId('place-problem').textContent = 'That does not read as a latitude and a longitude. Like this: 43.6426, -79.3871';
      return;
    }
    // A sheet a kilometre wide around the place, in the metres of its UTM zone.
    const sheet = [middle.x - 500, middle.y - 350, middle.x + 500, middle.y + 350].map((value) => write(value, 0));
    const named = (word: string) => (row: readonly string[]): boolean => key(row[0] ?? '') === word;
    const next = replaceRows(replaceRows(project.doc, 'MAP', named('DIMENSIONS'), [['DIMENSIONS', ...sheet]]), 'MAP', named('UNITS'), [['UNITS', 'Meters']]);
    setPlace(where);
    measured = true;
    apply(next, `The map is at ${spotText(spot)} now, in the metres of ${placeText(where)}.`);
    // The whole sheet, which is the place that was asked for.
    whole = true;
    refresh();
    byId('map').focus({ preventScroll: true });
  });
}

/** The water of the time that is shown, while the map is asked for it and the results are of the model as it is. */
function frameNow(): Frame | null {
  if (!mapTimed || !ran(outcome) || !fresh()) return null;
  const { done } = outcome;
  const network = networkNow();
  if (frames?.of !== done || frames.network !== network) frames = { of: done, network, at: framesOf(done.output, done.summary, network) };
  return frames.at(Math.min(shownTime, done.output.periods - 1));
}

/** "Jul 1, 00:40: water comes out of 2 nodes, and 5 of 11 pipes are full." */
function wordsOf({ spilling, full, pipes }: Frame): string {
  if (!ran(outcome)) return '';
  const { output } = outcome.done;
  const out = spilling ? `water comes out of ${count(spilling, 'node')}` : 'no water comes out';
  const filled = full ? `${numeral(full, 0)} of ${count(pipes, 'pipe')} ${full === 1 ? 'is' : 'are'} full` : 'no pipe is full';
  return `${moment.format(output.time(Math.min(shownTime, output.periods - 1)))}: ${out}${pipes ? `, and ${filled}` : ''}.`;
}

/** The row under the map that picks a time, the line that says what the map shows, and the legend of that. */
function showWhen(now: Frame | null): void {
  const on = ran(outcome) && outcome.done.output.periods > 1;
  // While the model is ahead of its results the row waits where it is: a page that jumps at every key is no help.
  const stale = !fresh();
  const timedNow = on && mapTimed;
  show('map-when', on);
  show('map-now', on);
  byId('map-now').classList.toggle('is-stale', stale);
  for (const id of ['map-play', 'map-time', 'map-whole']) byId<HTMLButtonElement | HTMLInputElement>(id).disabled = stale;
  const versus = !timedNow && againstNow() !== null;
  for (const item of document.querySelectorAll<HTMLElement>('#map-legend [data-when]')) {
    // What is in the colours of a number shows that number, and not what flooded or ran full.
    const kinds = (item.dataset['of'] ?? '').split(' ').filter(Boolean) as Themed[];
    item.hidden = (item.dataset['when'] === 'now') !== timedNow || ('versus' in item.dataset && !versus) || (kinds.length > 0 && kinds.every((of) => tinted[of] !== null));
  }
  showColours();
  if (!on || stale || !ran(outcome)) return;
  const { output } = outcome.done;
  const slider = byId<HTMLInputElement>('map-time');
  const words = now ? wordsOf(now) : 'The whole run: where water came out, and the pipes that ran full.';
  slider.max = String(output.periods - 1);
  slider.value = String(Math.min(shownTime, output.periods - 1));
  slider.setAttribute('aria-valuetext', words);
  byId('map-now').textContent = words;
  show('map-whole', now !== null);
  // The picture says the same to who cannot see it.
  if (map) map.svg.setAttribute('aria-label', `${(map.svg.getAttribute('aria-label') ?? '').split(' At the time shown: ')[0]}${now ? ` At the time shown: ${words}` : ''}`);
}

/** Puts the water of another time on the map that is drawn. */
function fillMap(): void {
  const now = frameNow();
  map?.fill(now?.wet ?? null);
  // The colours of the whole run are on the map as it was drawn. Those of one time change with the time.
  if (map && periodNow() !== null) {
    for (const of of THEMED) {
      const tint = tinted[of] && coloured[of]?.timed ? tintOf(of) : null;
      if (!tint) continue;
      tinted[of] = tint;
      map.paint(of, tint);
    }
  }
  showWhen(now);
}

function watchWhen(): void {
  byId('map-time').addEventListener('input', (event) => {
    stopPlaying();
    setTime(Number((event.currentTarget as HTMLInputElement).value), true);
  });
  byId('map-play').addEventListener('click', () => play(true));
  byId('map-whole').addEventListener('click', () => {
    stopPlaying();
    mapTimed = false;
    showMap();
    point(cursor);
    markChart();
  });
}

function zoom(by: number, clientX?: number, clientY?: number): void {
  if (!project || !view || !map) return;
  const { width, height } = mapSize;
  const base = fitted(width, height).scale;
  const scale = Math.min(Math.max(view.scale * by, base / 20), base * 400);
  // What is under the pointer stays under it.
  const frame = map.svg.getBoundingClientRect();
  const [px, py] = clientX === undefined || clientY === undefined ? [width / 2, height / 2] : [clientX - frame.left, clientY - frame.top];
  const under = { x: view.x + (px - width / 2) / view.scale, y: view.y - (py - height / 2) / view.scale };
  view = { x: under.x - (px - width / 2) / scale, y: under.y + (py - height / 2) / scale, scale };
  whole = false;
  showMap();
}

/** Brings a part into view when it is not on the map as it is shown. */
function reveal(ref: Ref): void {
  if (!view || !map) return;
  const network = networkNow();
  const family = familyOf(ref.kind);
  const at = family === 'node' ? network.nodes.find(({ id }) => key(id) === key(ref.id))?.at
    : family === 'gage' ? network.gauges.find(({ id }) => key(id) === key(ref.id))?.at
      : family === 'link' ? network.links.find(({ id }) => key(id) === key(ref.id))?.path[0]
        : network.areas.find(({ id }) => key(id) === key(ref.id))?.outline[0];
  if (!at) return;
  const [dx, dy] = [(at.x - view.x) * view.scale, (at.y - view.y) * view.scale];
  if (Math.abs(dx) < mapSize.width / 2 - 20 && Math.abs(dy) < mapSize.height / 2 - 20) return;
  view = { ...view, x: at.x, y: at.y };
  whole = false;
}

/** Takes these parts together. One alone is simply selected, and none is nothing selected. */
function takeTogether(next: Ref[], show = false): void {
  [group, selected] = next.length === 1 ? [[], next[0] as Ref] : [next, null];
  cursor = -1;
  message = group.length && !wide.matches ? `${countsOf(group)} taken together: what to do with them is under the map.` : '';
  const ground = show && group.length ? groundOf(networkNow(), group) : null;
  if (ground && view) {
    // All of them in view, with some ground around them. A handful on one spot keeps the scale of the map.
    const [across, up] = [ground.maxX - ground.minX, ground.maxY - ground.minY];
    const margin = Math.max(across, up) * 0.15;
    const near = fit({ minX: ground.minX - margin, minY: ground.minY - margin, maxX: ground.maxX + margin, maxY: ground.maxY + margin }, mapSize.width, mapSize.height);
    view = Math.max(across, up) > 0 ? near : { ...view, x: near.x, y: near.y };
    whole = false;
  }
  refresh();
  showProfile();
  showChosen();
}

/** What is said of the unit hydrographs that answered to a rain gauge that is gone: SWMM stops at one that still names it, and has one that names none answer to the next gauge. */
function rainlessWords({ unheard, moved }: Removed): string {
  const called = (names: readonly string[]): string => ` The unit ${names.length === 1 ? 'hydrograph' : 'hydrographs'} ${list(names.slice(0, 4))}${names.length > 4 ? ' and others' : ''}`;
  return `${unheard.length === 0 ? '' : `${called(unheard)} answered to that rain and ${unheard.length === 1 ? 'needs' : 'need'} another gauge, from the Data tab.`}${
    moved === null ? '' : `${called(moved.names)} ${moved.names.length === 1 ? 'names' : 'name'} no gauge, so SWMM takes the rain of ${moved.gauge} now, which is the first.`}`;
}

/** What is said of the control rules, and of their named values, that name a part that is gone: SWMM stops at a name that the model does not have. */
function rulesWords(before: Doc, after: Doc): string {
  const { parts, rules, values } = stillNamed(before, after);
  if (parts.length === 0) return '';
  const some = (names: readonly string[]): string => `${list(names.slice(0, 4))}${names.length > 4 ? ' and others' : ''}`;
  const who = [...(rules.length ? [`control ${rules.length === 1 ? 'rule' : 'rules'} ${some(rules.map((name) => name || 'without a name'))}`] : []), ...(values.length ? [`named ${values.length === 1 ? 'value' : 'values'} ${some(values)}`] : [])];
  const one = rules.length + values.length === 1;
  return ` The ${who.join(' and the ')} still ${one ? 'names' : 'name'} ${some(parts)}, so SWMM would stop: change ${one ? 'it' : 'them'} in the Data tab.`;
}

function removeGroup(): void {
  if (!project || group.length < 2) return;
  const gone = group;
  const removed = removeMany(project.doc, gone);
  const { doc, also, left } = removed;
  const ruled = rulesWords(project.doc, doc);
  group = [];
  const dry = left.length ? ` ${list(left.slice(0, 4))}${left.length > 4 ? ' and others' : ''} now ${left.length === 1 ? 'has' : 'have'} no rain or ${left.length === 1 ? 'drains' : 'drain'} to nothing.` : '';
  apply(doc, `${countsOf(gone)} are gone${also.length ? `, and ${count(also.length, 'link')} that ended at their nodes` : ''}.${dry}${rainlessWords(removed)}${ruled} Undo brings them back.`);
  byId('map').focus({ preventScroll: true });
}

/** As many decimals as a pixel of the map is worth. */
const decimals = (): number => Math.min(Math.max(Math.ceil(-Math.log10(map?.perPixel ?? 1)), 0), 8);
const rounded = ({ x, y }: Point): Point => ({ x: Number(x.toFixed(decimals())), y: Number(y.toFixed(decimals())) });

function select(ref: Ref | null, show = false): void {
  selected = ref;
  group = [];
  cursor = -1;
  // On a narrow screen the form is out of sight when a part is picked on the map.
  message = ref && !show && !wide.matches ? `${NAMES[ref.kind]} ${ref.id}: its numbers are under the map.` : '';
  if (ref && show) reveal(ref);
  refresh();
  showProfile();
  showChosen();
}

const HELP: Record<Tool, () => string> = {
  select: () => {
    const lost = project ? networkNow().unplaced : 0;
    // What the handles of the selected part do.
    const held = !selected || group.length ? '' : familyOf(selected.kind) === 'link' ? ' Drag a square to move a bend, a small ring to make one. A bend left on the straight line goes.'
      : selected.kind === 'subcatchment' ? ' Drag a square to move a corner, a small ring to make one, the ring in the middle to move all of it.' : '';
    return `${lost ? `${count(lost, 'part')} of this model ${lost === 1 ? 'has' : 'have'} no place on the map: pick ${lost === 1 ? 'it' : 'them'} from the Show menu. ` : ''}${tap()} a part to see and change its numbers.${held || (touch.matches ? ' Drag the one you picked to move it.' : ' Drag a node to move it.')}`;
  },
  several: () => (group.length ? `${countsOf(group)} taken together. ${tap()} another part to add it, or one of them to let it go.`
    : `${tap()} the parts to take together, one after the other, or drag a box around them. A pipe belongs to a box that has both its ends.`),
  junction: () => `${tap()} the map where the junction goes: a manhole, or any place where pipes meet.`,
  outfall: () => `${tap()} the map where the water leaves the model.`,
  storage: () => `${tap()} the map where the pond or tank goes.`,
  conduit: () => (chain === null ? `${tap()} the node where the pipe starts. Empty ground gets a new junction.` : `From ${chain}: ${tap().toLowerCase()} where the pipe ends. Empty ground gets a new junction.`),
  pump: () => (chain === null ? `${tap()} the node that the pump takes water from.` : `From ${chain}: ${tap().toLowerCase()} the node that it pumps to.`),
  orifice: () => (chain === null ? `${tap()} the node that the orifice lets water out of.` : `From ${chain}: ${tap().toLowerCase()} the node that the water goes to.`),
  weir: () => (chain === null ? `${tap()} the node that the weir lets water out of.` : `From ${chain}: ${tap().toLowerCase()} the node that the water goes to.`),
  outlet: () => (chain === null ? `${tap()} the node that the outlet lets water out of.` : `From ${chain}: ${tap().toLowerCase()} the node that the water goes to.`),
  subcatchment: () => (corners.length === 0 ? `${tap()} the corners of the subcatchment, one after the other.` : corners.length < 3 ? `${count(corners.length, 'corner')}. ${tap()} the next one.` : `${count(corners.length, 'corner')}. ${tap()} the next one, or the first one again to close the outline.`),
  gage: () => `${tap()} the map where the rain gauge goes. It only marks the map: its rain falls on every subcatchment that names it.`,
};
function say(text: string): void {
  message = text;
  byId('map-note').textContent = message || HELP[tool]();
}

function setTool(next: Tool): void {
  [tool, chain, corners, hover, message] = [next, null, [], null, ''];
  refresh();
}

/** Ends what is being drawn. With nothing being drawn, goes back to selecting. */
function endDrawing(): void {
  if (tool === 'subcatchment' && corners.length >= 3) {
    closeArea();
    return;
  }
  if (chain !== null || corners.length) {
    [chain, corners, hover, message] = [null, [], null, ''];
    refresh();
    return;
  }
  setTool('select');
}

/** What the first gauge of a model reads, for the note that says it was made. */
const rainWords = ({ series, madeUp }: Rain): string => (madeUp ? 'with a made-up storm: put in your own' : `with the rain of the time series ${series}`);

function closeArea(): void {
  if (!project) return;
  const made = addArea(project.doc, corners.map(rounded), measured, decimals(), seriesFor(project.doc, 'rain')[0]);
  [corners, hover] = [[], null];
  selected = { kind: 'subcatchment', id: made.id };
  const outlet = rowsOf(modelOf(made.doc), 'SUBCATCHMENTS').find(([id]) => id === made.id)?.[2] ?? '';
  apply(made.doc, `Subcatchment ${made.id} is drawn${outlet ? ` and drains to ${outlet}` : ', and drains to nothing yet'}.${made.rain ? ` The model had no rain, so it got the gauge ${made.rain.gage} ${rainWords(made.rain)}.` : ''}`);
}

/** What a tap on the map does, with the tool that is in hand. */
function tapAt(clientX: number, clientY: number, more = false): void {
  if (!project || !map) return;
  const at = rounded(map.at(clientX, clientY));
  const { doc } = project;
  if (tool === 'several' || (tool === 'select' && more)) {
    // One more for the handful, or one less. Empty ground changes nothing: a slip of the hand must not let go of forty pipes.
    const hit = map.pick(clientX, clientY);
    if (hit) takeTogether(toggled(group.length ? group : selected ? [selected] : [], hit));
    return;
  }
  if (tool === 'select') {
    select(map.pick(clientX, clientY));
    return;
  }
  if (tool === 'junction' || tool === 'outfall' || tool === 'storage') {
    const made = addNode(doc, tool, at, undefined, decimals());
    selected = { kind: tool, id: made.id };
    apply(made.doc, `${NAMES[tool]} ${made.id} is on the map. ${tap()} again for another.`);
    return;
  }
  if (tool === 'gage') {
    const made = addGage(doc, at, decimals(), seriesFor(doc, 'rain')[0]);
    selected = { kind: 'gage', id: made.id };
    apply(made.doc, `Rain gauge ${made.id} is on the map${made.rain ? `, ${rainWords(made.rain)}` : ''}.`);
    return;
  }
  if (tool === 'subcatchment') {
    const near = (corner: Point | undefined, reach: number): boolean => {
      if (!corner || !map) return false;
      const there = map.screen(corner);
      return Math.hypot(there.clientX - clientX, there.clientY - clientY) < reach;
    };
    // The first corner again closes the outline, and so does a second tap on the last one.
    if (corners.length >= 3 && (near(corners[0], 16) || near(corners.at(-1), 7))) closeArea();
    else if (!near(corners.at(-1), 7)) {
      corners = [...corners, at];
      say('');
      refresh();
    }
    return;
  }
  // A link: from one node to the next. A run of pipes goes on from where the last one ended.
  const hit = map.pick(clientX, clientY, 'node');
  const pipe = tool === 'conduit';
  let next = doc;
  let end = hit?.id;
  if (end === undefined) {
    if (!pipe) {
      say(`${NAMES[tool]}s go from one node to another. ${tap()} a node.`);
      return;
    }
    ({ doc: next, id: end } = addNode(next, 'junction', at, chain ?? undefined, decimals()));
  }
  if (chain === null) {
    chain = end;
    if (next !== doc) apply(next, `Junction ${end} is new. Now ${tap().toLowerCase()} where the pipe ends.`);
    else {
      say('');
      refresh();
    }
    return;
  }
  if (key(end) === key(chain)) {
    endDrawing();
    return;
  }
  const places = new Map(networkOf(modelOf(next)).nodes.map(({ id, at: where }) => [key(id), where]));
  const [a, b] = [places.get(key(chain)), places.get(key(end))];
  const length = pipe && measured && a && b ? lengthOf([a, b]) : null;
  const made = addLink(next, tool, chain, end, length);
  const from = chain;
  selected = { kind: tool, id: made.id };
  // A run of pipes goes on from where it is, except at an outfall: nothing leaves one.
  const onward = pipe && find(modelOf(made.doc), 'node', end)?.kind !== 'outfall';
  chain = onward ? end : null;
  const unit = isMetric(modelOf(made.doc)) ? 'm' : 'ft';
  apply(made.doc, `${NAMES[tool]} ${made.id} goes from ${from} to ${end}${length ? `, ${write(length, 1)} ${unit}` : ''}.${onward ? ` ${tap()} on to carry on from ${end}, or press Done.` : ''}`);
}

function watchMap(): void {
  const box = byId('map');
  const down = new Map<number, { x: number; y: number }>();
  type Gesture = { type: 'pan'; view: View } | { type: 'node'; ref: Ref } | { type: 'handle'; part: Ref; grip: Grip; from: Point } | { type: 'pinch'; apart: number; scale: number } | { type: 'box' };
  /** The box that is being dragged around several parts. */
  const band = h('div', { class: 'band', 'aria-hidden': 'true' });
  const showBand = (fromX: number, fromY: number, toX: number, toY: number): void => {
    const frame = box.getBoundingClientRect();
    Object.assign(band.style, { left: `${Math.min(fromX, toX) - frame.left}px`, top: `${Math.min(fromY, toY) - frame.top}px`, width: `${Math.abs(toX - fromX)}px`, height: `${Math.abs(toY - fromY)}px` });
    if (!band.isConnected) box.append(band);
  };
  let gesture: (Gesture & { x: number; y: number; moved: boolean }) | null = null;
  const apartOf = (): number => {
    const [a, b] = [...down.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 1;
  };
  box.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !map || !view) return;
    down.set(event.pointerId, { x: event.clientX, y: event.clientY });
    box.setPointerCapture(event.pointerId);
    const start = { x: event.clientX, y: event.clientY, moved: false };
    if (down.size === 2) {
      gesture = { ...start, type: 'pinch', apart: apartOf(), scale: view.scale, moved: true };
      moving = null;
      return;
    }
    gesture = { ...start, type: 'pan', view };
    // A box around several parts: with the tool for it, or with Shift held down.
    if (tool === 'several' || (tool === 'select' && event.shiftKey && event.pointerType === 'mouse')) {
      gesture = { ...start, type: 'box' };
      return;
    }
    if (tool !== 'select') return;
    // The bends of the selected link and the corners of the selected outline come before what lies under them.
    const handle = selected && group.length === 0 ? map.handle(event.clientX, event.clientY) : null;
    // A node that lies under the middle of an outline is still the node to take hold of.
    if (handle && selected && !(handle.kind === 'whole' && map.pick(event.clientX, event.clientY, 'node'))) {
      gesture = { ...start, type: 'handle', part: selected, grip: { kind: handle.kind, index: handle.index }, from: handle.at };
      return;
    }
    const hit = map.pick(event.clientX, event.clientY);
    // A finger that pans the map must not take a manhole along, so on a touch screen only the selected part moves.
    if (hit && (familyOf(hit.kind) === 'node' || hit.kind === 'gage') && (!touch.matches || sameRef(hit, selected))) gesture = { ...start, type: 'node', ref: hit };
  });
  box.addEventListener('pointermove', (event) => {
    if (!map || !view) return;
    if (down.has(event.pointerId)) down.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (!gesture) {
      // The line that follows the mouse while a pipe or an outline is drawn.
      if (event.pointerType === 'mouse' && (chain !== null || corners.length)) {
        hover = map.at(event.clientX, event.clientY);
        drawSoon();
      }
      return;
    }
    if (gesture.type === 'pinch') {
      if (down.size < 2) return;
      const [a, b] = [...down.values()] as [{ x: number; y: number }, { x: number; y: number }];
      zoom((gesture.scale * apartOf()) / gesture.apart / view.scale, (a.x + b.x) / 2, (a.y + b.y) / 2);
      return;
    }
    const [dx, dy] = [event.clientX - gesture.x, event.clientY - gesture.y];
    if (!gesture.moved && Math.hypot(dx, dy) < (event.pointerType === 'mouse' ? 4 : 9)) return;
    gesture.moved = true;
    if (gesture.type === 'box') {
      showBand(gesture.x, gesture.y, event.clientX, event.clientY);
      return;
    }
    if (gesture.type === 'pan') {
      box.classList.add('is-moving');
      view = { ...gesture.view, x: gesture.view.x - dx / view.scale, y: gesture.view.y + dy / view.scale };
      whole = false;
    } else if (gesture.type === 'node') moving = { ref: gesture.ref, at: rounded(map.at(event.clientX, event.clientY)) };
    else moving = { part: gesture.part, grip: gesture.grip, from: gesture.from, at: rounded(map.at(event.clientX, event.clientY)) };
    drawSoon();
  });
  const end = (event: PointerEvent): void => {
    if (!down.delete(event.pointerId)) return;
    const ended = gesture;
    const moved = moving;
    if (ended?.type === 'pinch' && down.size > 0) return;
    gesture = null;
    moving = null;
    box.classList.remove('is-moving');
    band.remove();
    if (!ended || !project || event.type === 'pointercancel') {
      drawSoon();
      return;
    }
    if (!ended.moved) tapAt(event.clientX, event.clientY, event.shiftKey || event.ctrlKey || event.metaKey);
    else if (ended.type === 'box') {
      if (!map) return;
      const [from, to] = [map.at(ended.x, ended.y), map.at(event.clientX, event.clientY)];
      const found = partsIn(networkNow(), { minX: Math.min(from.x, to.x), minY: Math.min(from.y, to.y), maxX: Math.max(from.x, to.x), maxY: Math.max(from.y, to.y) });
      if (found.length) takeTogether(joined(group.length ? group : selected ? [selected] : [], found));
      else say('No part lies in that box. A pipe needs both its ends in it, and a subcatchment every corner.');
    } else if (moved && 'ref' in moved) {
      const placed = place(project.doc, moved.ref, moved.at, decimals());
      selected = moved.ref;
      apply(measured && moved.ref.kind !== 'gage' ? measure(placed, moved.ref.id) : placed, `${NAMES[moved.ref.kind]} ${moved.ref.id} moved.${measured && moved.ref.kind !== 'gage' ? ' Its pipes were measured again.' : ''}`);
    } else if (moved) reshape(moved);
    else drawSoon();
  };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
  box.addEventListener('pointerleave', () => {
    if (hover) {
      hover = null;
      drawSoon();
    }
  });
  // On the desk nothing scrolls under the map, so the wheel zooms it, as on any map. On a page that scrolls, the wheel
  // is for the page, and the map takes it with Ctrl, or as a pinch on a touchpad.
  box.addEventListener('wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey && !wide.matches) return;
    event.preventDefault();
    // A wheel that counts in lines says 3 for what another says 100 for.
    zoom(Math.exp(-(event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 33 : event.deltaY) / 240), event.clientX, event.clientY);
  }, { passive: false });
  box.addEventListener('keydown', (event) => {
    if (!map || !view || event.ctrlKey || event.metaKey || event.altKey) return;
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
    if (arrow) {
      event.preventDefault();
      keyed = true;
      const far = (event.shiftKey ? 80 : 16) / view.scale;
      cross = rounded({ x: (cross ?? view).x + (arrow[0] as number) * far, y: (cross ?? view).y + (arrow[1] as number) * far });
      // The map follows a cross that walks off it.
      if (Math.abs(cross.x - view.x) * view.scale > mapSize.width / 2 - 24 || Math.abs(cross.y - view.y) * view.scale > mapSize.height / 2 - 24) {
        view = { ...view, x: cross.x, y: cross.y };
        whole = false;
      }
      drawSoon();
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      keyed = true;
      cross ??= rounded({ x: view.x, y: view.y });
      const { clientX, clientY } = map.screen(cross);
      tapAt(clientX, clientY, event.shiftKey);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      if (group.length) takeTogether([]);
      else if (tool === 'select' && selected) select(null);
      else endDrawing();
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      if (group.length) removeGroup();
      else removeSelected();
    } else if (event.key === '+' || event.key === '=') zoom(ZOOM);
    else if (event.key === '-') zoom(1 / ZOOM);
    else if (event.key === '0') fitAll();
  });
  // The cross stays where it was left, so that a trip to the tools and back does not start over from the middle.
  box.addEventListener('focus', () => {
    keyed = box.matches(':focus-visible');
    drawSoon();
  });
  box.addEventListener('blur', () => {
    keyed = false;
    drawSoon();
  });
  byId('to-fix').addEventListener('click', () => {
    if (selected || group.length) select(null);
    // The form of the whole model is on the page with the next frame, and the tool is far down in it.
    requestAnimationFrame(() => {
      const tool = document.querySelector('.fix-tool');
      // On a wide screen the form scrolls by itself, and the page stays where it is.
      const form = byId('props');
      if (tool && wide.matches) form.scrollTop += tool.getBoundingClientRect().top - form.getBoundingClientRect().top;
      else tool?.scrollIntoView({ block: 'start' });
      document.getElementById('find-fix')?.focus({ preventScroll: true });
    });
  });
  byId('zoom-in').addEventListener('click', () => zoom(ZOOM));
  byId('zoom-out').addEventListener('click', () => zoom(1 / ZOOM));
  byId('zoom-fit').addEventListener('click', fitAll);
}
function fitAll(): void {
  whole = true;
  showMap();
}

let drawing = 0;
function drawSoon(): void {
  cancelAnimationFrame(drawing);
  drawing = requestAnimationFrame(showMap);
}

// ---------------------------------------------------------------- the panel beside the map

const GROUPS: readonly (readonly [string, Kind])[] = [
  ['Junctions', 'junction'], ['Outfalls', 'outfall'], ['Storage', 'storage'], ['Dividers', 'divider'], ['Pipes', 'conduit'], ['Pumps', 'pump'], ['Orifices', 'orifice'], ['Weirs', 'weir'],
  ['Outlets', 'outlet'], ['Subcatchments', 'subcatchment'], ['Rain gauges', 'gage'],
];
const SECTION: Record<Kind, Parameters<typeof rowsOf>[1]> = {
  junction: 'JUNCTIONS', outfall: 'OUTFALLS', storage: 'STORAGE', divider: 'DIVIDERS', conduit: 'CONDUITS', pump: 'PUMPS', orifice: 'ORIFICES', weir: 'WEIRS', outlet: 'OUTLETS',
  subcatchment: 'SUBCATCHMENTS', gage: 'RAINGAGES',
};

function removeSelected(): void {
  if (!project || !selected) return;
  const gone = selected;
  const removed = remove(project.doc, gone);
  const { doc, also, left } = removed;
  const ruled = rulesWords(project.doc, doc);
  selected = null;
  apply(doc, `${NAMES[gone.kind]} ${gone.id} is gone${also.length ? `, and with it ${list(also.map(({ id }) => id))}` : ''}.${left.length ? ` ${list(left.slice(0, 4))}${left.length > 4 ? ' and others' : ''} now ${gone.kind === 'gage' ? `${left.length === 1 ? 'has' : 'have'} no rain` : `${left.length === 1 ? 'drains' : 'drain'} to nothing`}.` : ''}${rainlessWords(removed)}${ruled} Undo brings it back.`);
  byId('map').focus({ preventScroll: true });
}

/** What the panel was last made from. */
/** The table of all parts, once the page is listening. */
let sheet: Sheet | null = null;
let rulesForm: RulesForm | null = null;
let dataForm: DataForm | null = null;
let lidForm: LidForm | null = null;
let qualityForm: QualityForm | null = null;
let aquiferForm: AquiferForm | null = null;
let snowForm: SnowForm | null = null;
let hydrographForm: HydrographForm | null = null;
let auditPane: AuditPane | null = null;

/** What the tool that sizes pipes needs of the page: the model, SWMM's report on it, a run of its own, and the change at the end. */
const sizingHost: SizingHost = {
  doc: () => project?.doc ?? null,
  report: () => (fresh() && outcome ? outcome.report : null),
  run: async (next, signal, onProgress) => readReport((await runModel(writeDoc(next), { files: project?.files ?? new Map<string, Uint8Array>(), signal, onProgress })).report),
  apply: (next, note) => apply(next, note),
  say: (note) => say(note),
};
/** And the one that looks for the cheapest way to stop the flooding: engines of its own, which stay loaded from run to run. */
const fixHost: FixHost = {
  doc: () => project?.doc ?? null,
  start: (number) => {
    const engines = startEngines(number, project?.files);
    return { run: async (doc) => {
      const report = await engines.run(writeDoc(doc));
      return report === null ? null : reportOf(report);
    }, stop: engines.stop };
  },
  apply: (next, note) => apply(next, note),
};

let paneled: { doc: Doc; ref: Ref | null; group: Ref[]; measured: boolean } | null = null;
function showPanel(): void {
  if (!project) return;
  const box = byId('props');
  const model = modelNow();
  const { doc } = project;
  // Made again only when it would say something else: a run that ends must not wipe what is being typed.
  if (paneled && paneled.doc === doc && paneled.measured === measured && sameRef(paneled.ref, selected) && paneled.group === group) return;
  const same = paneled !== null && sameRef(paneled.ref, selected) && paneled.group === group;
  paneled = { doc, ref: selected, group, measured };
  // Whoever is typing in the panel keeps their place when it is made again, and what they have typed into a field of
  // the same part since the change that made it so.
  const active = document.activeElement instanceof HTMLElement && box.contains(document.activeElement) ? document.activeElement : null;
  const held = active && active.id ? { id: active.id, typing: same ? typingOf(active) : null } : null;

  const total = GROUPS.reduce((sum, [, kind]) => sum + rowsOf(model, SECTION[kind]).length, 0);
  const menu = h('select', { id: 'find' },
    h('option', { value: '' }, 'The whole model'),
    ...GROUPS.map(([label, kind]) => {
      const names = rowsOf(model, SECTION[kind]).flatMap(([name]) => (name === undefined ? [] : [name]));
      // The menu of a large model leaves out its junctions and pipes; the map has them all.
      const shown = total <= MENU || (kind !== 'junction' && kind !== 'conduit') ? names.slice(0, MENU) : [];
      const here = selected?.kind === kind && !shown.some((name) => key(name) === key(selected?.id ?? '')) ? [selected.id] : [];
      return shown.length + here.length ? h('optgroup', { label }, ...[...here, ...shown].map((name) => h('option', { value: `${kind}:${name}` }, name))) : null;
    }));
  menu.value = selected ? `${selected.kind}:${selected.id}` : '';
  menu.addEventListener('change', () => {
    const [kind, ...rest] = menu.value.split(':');
    select(menu.value === '' ? null : find(modelNow(), familyOf(kind as Kind), rest.join(':')), true);
  });
  const top: Child[] = [h('label', { class: 'control is-inline find' }, h('span', null, 'Show'), menu)];
  const bottom: Child[] = [];

  if (group.length) {
    // Several parts: no form of one part, but what can be done with all of them.
    const toTable = byKind(group).map(([kind, names]) => {
      const button = h('button', { class: 'button is-quiet', type: 'button', 'data-table': kind }, `${countOfKind(kind, names.length)} in the table`);
      button.addEventListener('click', () => {
        sheet?.take(kind, names);
        openPane('table');
        byId('sheet-kind').focus();
      });
      return h('li', null, button);
    });
    // The pipes among them can take their lengths from the map, along their bends.
    const pipes = group.filter((ref) => ref.kind === 'conduit').map((ref) => ref.id);
    const lengths = pipes.length ? h('button', { id: 'group-lengths', class: 'button is-quiet', type: 'button' }, pipes.length === 1 ? 'Its length from the map' : 'Their lengths from the map') : null;
    lengths?.addEventListener('click', () => {
      if (!project) return;
      const { doc: measuredDoc, changed } = measurePipes(project.doc, pipes);
      apply(measuredDoc, changed.length === 0 ? `${pipes.length === 1 ? 'Its length is that' : 'Their lengths are those'} of the map already.`
        : `${count(changed.length, 'pipe')} ${changed.length === 1 ? 'has its length' : 'have their lengths'} from the map now: ${list(changed.slice(0, 4))}${changed.length > 4 ? ' and others' : ''}.`);
    });
    const drop = h('button', { id: 'delete-group', class: 'button is-quiet', type: 'button' }, 'Delete them');
    drop.addEventListener('click', removeGroup);
    const free = h('button', { id: 'let-go', class: 'button is-quiet', type: 'button' }, 'Let go of them');
    free.addEventListener('click', () => {
      takeTogether([]);
      byId('map').focus({ preventScroll: true });
    });
    // A rain gauge has no line: the results know nothing of it.
    const lines = group.some((ref) => themedOf(ref) !== null) ? h('button', { id: 'group-chart', class: 'button is-quiet', type: 'button' }, 'Their lines in one chart') : null;
    lines?.addEventListener('click', () => {
      openPane('chart');
      // The menu at the head of the chart: on a narrow screen the chart is far down the page.
      byId('pick').focus();
    });
    bottom.push(
      h('p', { id: 'group-counts', class: 'group-counts' }, `${countsOf(group)}.`),
      h('p', { class: 'field-hint' }, 'One number for all of them is a job for the table: it opens with these rows ticked, and no others in sight.'),
      h('ul', { class: 'group-kinds' }, ...toTable, lines ? h('li', null, lines) : null, lengths ? h('li', null, lengths) : null),
      // The round pipes among them can get their sizes from SWMM's own peak flows.
      sizingTool(sizingHost, pipes),
      fixTool(fixHost, pipes, false),
      h('p', { class: 'buttons' }, drop, free),
    );
    fillPanel(box, { title: `${numeral(group.length, 0)} parts together`, top, groups: [], facts: [], bottom }, () => (project as Project).doc, (next) => apply(next));
  } else if (selected) {
    const ref = selected;
    top.push(fieldRow('f-name', 'Name', 'text', ref.id, (typed) => {
      if (!project) return null;
      const name = typed.trim();
      const wrong = nameProblem(modelNow(), ref, name);
      if (wrong) return wrong;
      selected = { kind: ref.kind, id: name };
      apply(rename(project.doc, ref, name), `${ref.id} is now ${name}, everywhere the model names it.`);
      return null;
    }));
    const turn = familyOf(ref.kind) === 'link' ? h('button', { id: 'reverse', class: 'button is-quiet', type: 'button' }, 'Turn it around') : null;
    turn?.addEventListener('click', () => {
      if (project) apply(reverse(project.doc, ref), `${NAMES[ref.kind]} ${ref.id} now goes the other way.`);
    });
    // A link with bends can lose them all at once, which is the way to do it without a mouse.
    const bendsNow = familyOf(ref.kind) === 'link' ? Math.max((networkNow().links.find(({ id }) => key(id) === key(ref.id))?.path.length ?? 2) - 2, 0) : 0;
    const straight = bendsNow > 0 ? h('button', { id: 'straighten', class: 'button is-quiet', type: 'button' }, 'Straighten it') : null;
    straight?.addEventListener('click', () => {
      if (!project) return;
      const bare = setBends(project.doc, ref.id, [], decimals());
      const again = measured && ref.kind === 'conduit';
      apply(again ? measurePipes(bare, [ref.id]).doc : bare, `${NAMES[ref.kind]} ${ref.id} is straight now: ${count(bendsNow, 'bend')} gone.${again ? ' Its length was measured again.' : ''}`);
    });
    // Why a tool of the part did nothing, said where the tool is.
    const refused = h('p', { id: 'tool-problem', class: 'field-problem', role: 'alert' });
    // A pipe is made two, with a junction on its line at a distance from its start.
    const pipeRow = ref.kind === 'conduit' ? rowOf(modelNow(), 'CONDUITS', ref.id) : undefined;
    const whole = numberOf(pipeRow?.[3]);
    if (pipeRow && whole !== null && whole > 0) {
      const at = h('input', { id: 'split-at', type: 'text', inputmode: 'decimal', value: write(whole / 2, 2), autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'split-hint' });
      const cut = h('button', { id: 'split-pipe', class: 'button is-quiet', type: 'button' }, 'Split it there');
      const split = (): void => {
        if (!project) return;
        const far = numberOf(at.value.trim().replace(',', '.'));
        const made = far === null ? { problem: 'It needs a number.' } : splitPipe(project.doc, ref.id, far / whole, decimals());
        if ('problem' in made) {
          refused.textContent = far !== null && !(far > 0 && far < whole) ? `Between 0 and ${write(whole, 2)}: the junction goes between the two ends.` : made.problem;
          return;
        }
        selected = { kind: 'junction', id: made.node };
        apply(made.doc, `${ref.id} is two pipes now, ${ref.id} and ${made.pipe}, with the junction ${made.node} between them on the line of the pipe.`);
      };
      cut.addEventListener('click', split);
      at.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') split();
      });
      bottom.push(h('div', { class: 'field pipe-tool' },
        h('label', { for: 'split-at' }, `A junction on it, this far from ${pipeRow[1]}`),
        h('div', { class: 'field-box' }, at, h('span', { class: 'unit' }, isMetric(modelNow()) ? 'm' : 'ft')),
        h('p', { class: 'field-hint', id: 'split-hint' }, 'Its two halves fall as the pipe does now, and its ground lies between the ground of the two ends.'),
        h('p', { class: 'buttons' }, cut),
        refused));
    }
    // A slope for the pipe. Its start stays; its end goes up or down in its node, or the node goes with it.
    const slopeNow = pipeRow && pipeRow.length >= 7 ? slopeOf(modelNow(), ref.id) : null;
    if (pipeRow && slopeNow !== null) {
      const [from, to] = [pipeRow[1] as string, pipeRow[2] as string];
      const said = h('p', { id: 'slope-problem', class: 'field-problem', role: 'alert' });
      const want = h('input', { id: 'slope-to', type: 'text', inputmode: 'decimal', value: write(Math.max(slopeNow, 0), 3), autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'slope-hint' });
      const give = (by: 'end' | 'node'): void => {
        if (!project) return;
        const wanted = numberOf(want.value.trim().replace(',', '.'));
        const made = wanted === null ? { problem: 'It needs a number.' } : setSlope(project.doc, ref.id, wanted, by);
        if ('problem' in made) {
          said.textContent = made.problem;
          return;
        }
        apply(made.doc, made.notes.join(' '));
      };
      const byEnd = h('button', { id: 'slope-end', class: 'button is-quiet', type: 'button' }, 'Move its end');
      const byNode = h('button', { id: 'slope-node', class: 'button is-quiet', type: 'button' }, `Move ${to}`);
      byEnd.addEventListener('click', () => give('end'));
      byNode.addEventListener('click', () => give('node'));
      bottom.push(h('div', { class: 'field pipe-tool' },
        h('label', { for: 'slope-to' }, 'A slope for it'),
        h('div', { class: 'field-box' }, want, h('span', { class: 'unit' }, '%')),
        h('p', { class: 'field-hint', id: 'slope-hint' }, `Its start at ${from} stays where it is. Moving its end changes this pipe alone. Moving ${to} keeps the rim of ${to} and changes every pipe that meets there.`),
        h('p', { class: 'buttons' }, byEnd, byNode),
        said));
    }
    // A round pipe can get its size from SWMM's own peak flow.
    if (ref.kind === 'conduit') bottom.push(sizingTool(sizingHost, [ref.id]));
    // A junction between two pipes can go, and the two are one pipe.
    const join = ref.kind === 'junction' && joinable(modelNow(), ref.id) ? h('button', { id: 'join-pipes', class: 'button is-quiet', type: 'button' }, 'Make its two pipes one') : null;
    join?.addEventListener('click', () => {
      if (!project) return;
      const made = joinPipes(project.doc, ref.id, decimals());
      if ('problem' in made) {
        refused.textContent = made.problem;
        return;
      }
      selected = { kind: 'conduit', id: made.pipe };
      apply(made.doc, `${made.pipe} and ${made.gone} are one pipe now, ${made.pipe}, and ${ref.id} is a bend of it.${made.notes.length ? ` ${made.notes.join(' ')}` : ''}`);
    });
    const drop = h('button', { id: 'delete', class: 'button is-quiet', type: 'button' }, `Delete this ${lower(ref.kind)}`);
    drop.addEventListener('click', removeSelected);
    // What the split tool refuses is said under it; what the other buttons refuse, under them.
    bottom.push(h('p', { class: 'buttons' }, turn, straight, join, drop), refused.isConnected || refused.parentElement ? null : refused);
    fillPanel(box, { title: `${NAMES[ref.kind]} ${ref.id}`, top, groups: fieldsOf(doc, ref), facts: factsOf(doc, ref), bottom }, () => (project as Project).doc, (next) => apply(next));
  } else {
    const fromMap = h('input', { id: 'measured', type: 'checkbox', checked: measured });
    fromMap.addEventListener('change', () => {
      measured = fromMap.checked;
      refresh();
    });
    const unit = isMetric(model) ? ['metre', 'hectares'] : ['foot', 'acres'];
    const parts = GROUPS.map(([label, kind]) => [rowsOf(model, SECTION[kind]).length, label.toLowerCase()] as const).filter(([number]) => number > 0);
    bottom.push(
      h('label', { class: 'check' }, fromMap, ' Take lengths and areas from the map'),
      h('p', { class: 'field-hint' }, `One unit of the map is one ${unit[0]}: a pipe gets its length when it is drawn or its node moves, and a subcatchment its ${unit[1]}.`),
      fixTool(fixHost, rowsOf(model, 'CONDUITS').flatMap(([name]) => (name === undefined ? [] : [name])), true),
      h('p', { class: 'hint counts' }, parts.length ? `In it: ${list(parts.map(([number, label]) => `${numeral(number, 0)} ${number === 1 ? label.replace(/s$/, '') : label}`))}.` : 'Nothing in it yet.'),
    );
    fillPanel(box, { title: 'The model', top, groups: modelFields(doc), facts: [], bottom }, () => (project as Project).doc, (next) => apply(next));
  }
  if (held) {
    const again = document.getElementById(held.id);
    if (again instanceof HTMLElement) {
      again.focus({ preventScroll: true });
      retype(again, held.typing);
    }
  }
}

function showBar(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('.draw-tool')) button.setAttribute('aria-pressed', String(button.dataset['tool'] === tool));
  byId<HTMLButtonElement>('undo').disabled = past.length === 0;
  byId<HTMLButtonElement>('redo').disabled = future.length === 0;
  // The tools that are seldom needed stay folded away, unless one of them is in hand.
  if (['pump', 'orifice', 'weir', 'outlet'].includes(tool)) showOthers(true);
  const done = byId<HTMLButtonElement>('done');
  done.hidden = tool === 'select';
  done.textContent = tool === 'subcatchment' && corners.length >= 3 ? 'Close the outline' : chain !== null || corners.length ? 'Stop here' : 'Done';
  byId('map-note').textContent = message || HELP[tool]();
}

function showOthers(on: boolean): void {
  byId('other-tools').hidden = !on;
  byId('more-tools').setAttribute('aria-expanded', String(on));
}

let refreshing = 0;
/** Draws the map, the panel and the buttons again, once, after whatever is happening has happened. */
function refresh(): void {
  cancelAnimationFrame(refreshing);
  refreshing = requestAnimationFrame(() => {
    showBar();
    showMap();
    showPanel();
    showPlace();
    sheet?.show();
    dataForm?.show();
    lidForm?.show();
    qualityForm?.show();
    aquiferForm?.show();
    snowForm?.show();
    hydrographForm?.show();
    rulesForm?.show();
    auditPane?.show();
  });
}

// ---------------------------------------------------------------- drawings and pictures behind the map

interface ShapeLayer {
  kind: 'shapes';
  id: number;
  name: string;
  shown: boolean;
  shapes: Shapes;
  /** Null while nothing says where the layer goes: it is in degrees and the model is not. */
  drawing: Drawing | null;
  /** The coordinates of the model that the drawing was made for, in a word. */
  made: string;
  group: SVGGElement;
}
interface PictureLayer {
  kind: 'picture';
  id: number;
  name: string;
  shown: boolean;
  address: string;
  width: number;
  height: number;
  world: World;
  /** Whether a world file or the model said where the picture is. Without that it lies over what the map showed. */
  placed: boolean;
  image: SVGImageElement;
}
type Layer = ShapeLayer | PictureLayer;
let layers: Layer[] = [];
let layerCount = 0;
/** What the list of layers says, to write it again only when that changes. */
let layersListed = '';
const under = h('div', { class: 'under', 'aria-hidden': 'true' });
const underDrawing = s('svg', {});
under.append(underDrawing);
/** The inks of the drawings, one after another. */
const LAYER_INKS = 4;

const groundNow = (): Ground => ({ place: project?.place ?? null, box: project ? networkNow().box : null });

/** Makes the drawing of a layer for the coordinates that the model has now. */
function lay(layer: ShapeLayer): void {
  const ground = groundNow();
  // Without a place, a layer in degrees lies as it is over a model in degrees or an empty one, and waits over any other.
  const made = JSON.stringify([ground.place, layer.shapes.degrees && ground.place === null ? carried(layer.shapes, ground) !== null : null]);
  if (made === layer.made) return;
  layer.made = made;
  const found = carried(layer.shapes, ground);
  layer.drawing = found ? drawingOf(found) : null;
  const [lines, dots] = [...layer.group.children];
  lines?.setAttribute('d', layer.drawing?.lines ?? '');
  dots?.setAttribute('d', layer.drawing?.dots ?? '');
}

/** Around a layer on the map, or null while it has no place there. */
function layerBox(layer: Layer): Box | null {
  if (layer.kind === 'shapes') {
    lay(layer);
    return layer.drawing?.box ?? null;
  }
  const corners = cornersOfPicture(layer.world, layer.width, layer.height);
  return { minX: Math.min(...corners.map(({ x }) => x)), minY: Math.min(...corners.map(({ y }) => y)), maxX: Math.max(...corners.map(({ x }) => x)), maxY: Math.max(...corners.map(({ y }) => y)) };
}

/** Lays the drawings and pictures between the streets and the model, at the view of the map. */
function showLayers(width: number, height: number): void {
  // Only while there is something to lay there.
  if (layers.length === 0) under.remove();
  else if (!under.isConnected) streets.after(under);
  underDrawing.setAttribute('viewBox', `0 0 ${width} ${height}`);
  underDrawing.setAttribute('width', String(width));
  underDrawing.setAttribute('height', String(height));
  for (const layer of layers) {
    if (layer.kind === 'shapes') {
      lay(layer);
      layer.group.style.display = layer.shown && layer.drawing ? '' : 'none';
      if (layer.drawing && view) layer.group.setAttribute('transform', drawingMatrix(layer.drawing, view, width, height));
    } else {
      layer.image.style.display = layer.shown ? '' : 'none';
      if (view) layer.image.setAttribute('transform', pictureMatrix(layer.world, view, width, height));
    }
  }
  showLayerList();
}

/** What there is to say about a layer, under its name. */
function layerNote(layer: Layer): string {
  if (layer.kind === 'picture') return layer.placed ? '' : 'Laid over what the map showed. For its true place, add its world file (.pgw or .jgw).';
  if (!layer.drawing) return 'In longitude and latitude. Say what the coordinates of the model are, under Streets behind it, and it falls into place.';
  return layer.shapes.left.length ? `Left out: ${list(layer.shapes.left)}.` : '';
}

function showLayerList(): void {
  // A tick does not write the list again: the box that was ticked keeps the keyboard.
  const told = JSON.stringify(layers.map((layer) => [layer.id, layerNote(layer)]));
  if (told === layersListed) return;
  layersListed = told;
  const all = byId('layers');
  all.hidden = layers.length === 0;
  all.replaceChildren(...layers.map((layer) => {
    const tick = h('input', { type: 'checkbox', id: `layer-${layer.id}` });
    tick.checked = layer.shown;
    tick.addEventListener('change', () => {
      layer.shown = tick.checked;
      refresh();
    });
    const remove = h('button', { class: 'edit', type: 'button', 'aria-label': `Remove ${layer.name}` }, 'Remove');
    remove.addEventListener('click', () => {
      removeLayer(layer);
      byId('layer-files').focus();
    });
    const note = layerNote(layer);
    return h('li', { class: `layer is-ink-${((layer.id - 1) % LAYER_INKS) + 1}` },
      h('label', { for: `layer-${layer.id}` }, tick, layer.kind === 'shapes' && h('span', { class: 'layer-mark' }), h('span', { class: 'layer-name' }, layer.name)),
      remove,
      note && h('span', { class: 'layer-note' }, note));
  }));
}

function removeLayer(layer: Layer): void {
  if (layer.kind === 'picture') {
    URL.revokeObjectURL(layer.address);
    layer.image.remove();
  } else layer.group.remove();
  layers = layers.filter((other) => other !== layer);
  refresh();
}

/** A layer that comes again under its name takes the place of the one before it. */
function replaced(name: string): void {
  const old = layers.find((layer) => key(layer.name) === key(name));
  if (old) removeLayer(old);
}

function putShapes(name: string, shapes: Shapes): void {
  replaced(name);
  layerCount += 1;
  const group = s('g', { class: `is-ink-${((layerCount - 1) % LAYER_INKS) + 1}` }, s('path', { class: 'layer-lines', d: '' }), s('path', { class: 'layer-dots', d: '' }));
  underDrawing.append(group);
  const layer: ShapeLayer = { kind: 'shapes', id: layerCount, name, shown: true, shapes, drawing: null, made: '', group };
  lay(layer);
  layers.push(layer);
}

/** Where the model itself says its picture is: [BACKDROP] names a file and the corners of it. */
function backdropWorld(name: string, width: number, height: number): World | null {
  const rows = rowsOf(modelNow(), 'BACKDROP');
  const row = (word: string): readonly string[] | undefined => rows.find(([first]) => key(first ?? '') === word)?.slice(1);
  const file = (row('FILE') ?? []).join(' ').replace(/^"|"$/g, '').split(/[\\/]/).at(-1) ?? '';
  const [minX, minY, maxX, maxY] = (row('DIMENSIONS') ?? []).map((word) => numberOf(word));
  if (key(file) !== key(name) || minX == null || minY == null || maxX == null || maxY == null || maxX <= minX || maxY <= minY) return null;
  return worldOver({ minX, minY, maxX, maxY }, width, height);
}

const PICTURE_TYPES: readonly [RegExp, string][] = [[/\.png$/i, 'image/png'], [/\.jpe?g$/i, 'image/jpeg'], [/\.gif$/i, 'image/gif'], [/\.webp$/i, 'image/webp'], [/\.bmp$/i, 'image/bmp']];

async function putPicture(name: string, bytes: Uint8Array, world: World | null): Promise<void> {
  const type = PICTURE_TYPES.find(([end]) => end.test(name))?.[1] ?? 'image/png';
  const address = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const picture = new Image();
  // Its load event says whether the browser can show it.
  const came = await new Promise<boolean>((resolve) => {
    picture.addEventListener('load', () => resolve(true), { once: true });
    picture.addEventListener('error', () => resolve(false), { once: true });
    picture.src = address;
  });
  if (!came) {
    URL.revokeObjectURL(address);
    throw new LayerError('cannot be shown as a picture by this browser');
  }
  const [width, height] = [picture.naturalWidth, picture.naturalHeight];
  if (!width || !height) {
    URL.revokeObjectURL(address);
    throw new LayerError('is a picture without a size');
  }
  const where = world ?? backdropWorld(name, width, height);
  // With nothing that says where it is, it lies in the middle of what the map shows, in its own proportions.
  const fallback = (): World => {
    const [across, up] = [mapSize.width / (view?.scale ?? 1), mapSize.height / (view?.scale ?? 1)];
    const size = Math.min((across * 0.8) / width, (up * 0.8) / height) || 1;
    const [x, y] = [view?.x ?? 0, view?.y ?? 0];
    return worldOver({ minX: x - (width * size) / 2, minY: y - (height * size) / 2, maxX: x + (width * size) / 2, maxY: y + (height * size) / 2 }, width, height);
  };
  replaced(name);
  layerCount += 1;
  const image = s('image', { href: address, width, height, preserveAspectRatio: 'none' });
  // Pictures lie under the drawings.
  underDrawing.prepend(image);
  layers.push({ kind: 'picture', id: layerCount, name, shown: true, address, width, height, world: where ?? fallback(), placed: where !== null, image });
}

/** Files that are not of the model but for behind it. What cannot be read is said under the list. */
async function addLayers(files: readonly { name: string; bytes: Uint8Array }[]): Promise<void> {
  const problems: string[] = [];
  const alone: string[] = [];
  const all = files.map((file) => ({ ...file, kind: layerFileOf(file.name), stem: stemOf(file.name) }));
  const beside = (stem: string, kind: LayerFile): Uint8Array | undefined => all.find((file) => file.kind === kind && file.stem === stem)?.bytes;
  const empty = project !== null && networkNow().box === null;
  for (const file of all) {
    try {
      if (file.kind === 'geojson' || file.kind === 'dxf' || file.kind === 'shapefile') {
        if (file.bytes.length > 120e6) throw new LayerError('is over 120 MB, which is more than a web page can take in');
        const projection = beside(file.stem, 'projection');
        putShapes(file.name, file.kind === 'geojson' ? readGeoJson(decode(file.bytes)) : file.kind === 'dxf' ? readDxf(decode(file.bytes)) : readShapefile(file.bytes, projection ? decode(projection) : ''));
      } else if (file.kind === 'picture') {
        const numbers = beside(file.stem, 'world');
        const world = numbers ? readWorld(decode(numbers)) : null;
        if (numbers && !world) problems.push(`The world file of ${file.name} should have six numbers, and does not.`);
        await putPicture(file.name, file.bytes, world);
      } else if (file.kind === 'world' && !beside(file.stem, 'picture')) {
        // A world file that comes after its picture puts the picture where it belongs.
        const picture = layers.find((layer): layer is PictureLayer => layer.kind === 'picture' && stemOf(layer.name) === file.stem);
        const world = readWorld(decode(file.bytes));
        if (!world) problems.push(`${file.name} should have six numbers, and does not.`);
        else if (!picture) problems.push(`${file.name} says where a picture is. Add the picture with it.`);
        else [picture.world, picture.placed] = [world, true];
      } else if ((file.kind === 'projection' || file.kind === 'beside') && !beside(file.stem, 'shapefile')) alone.push(file.name);
    } catch (error) {
      if (!(error instanceof LayerError)) throw error;
      problems.push(`${file.name} ${error.message}.`);
    }
  }
  // The files that travel with a shapefile draw nothing by themselves.
  if (alone.length) problems.push(`${list(alone)} ${alone.length === 1 ? 'goes' : 'go'} with a .shp file, which has the shapes. Add them together.`);
  byId('layer-problem').textContent = problems.join(' ');
  // On an empty map the drawing is what there is to look at, and to draw over.
  if (empty && layers.length) whole = true;
  refresh();
}

/** The map as a file for a GIS, with every number that the page can colour a part by. */
function saveMap(): void {
  if (!project) return;
  const model = modelNow();
  const run = ran(outcome) && fresh() ? outcome : null;
  const columns: Column[] = MEASURES.flatMap((measure) => {
    if (measure.from === 'run' && !run) return [];
    const unit = unitOf(measure.unit, model);
    const values = measure.from === 'run' && run ? ofRun(measure, { output: run.done.output, summary: run.done.summary, report: run.report }) : ofModel(model, measure);
    return [{ of: measure.of, name: `${measure.name}${unit && ` (${unit})`}`, values }];
  });
  const file = mapFile(networkNow(), project.place, columns, baseOf(project.name));
  const note = byId('save-map-note');
  if (file.parts === 0) {
    note.textContent = file.left ? 'Nothing was saved: no part of the model is on Earth in the coordinates that Streets behind it was told.' : 'Nothing was saved: the map is empty.';
    return;
  }
  download(`${baseOf(project.name)}.geojson`, [file.text], 'application/geo+json');
  note.textContent = `Saved ${count(file.parts, 'part')}${run ? ', with the results of the run' : ', without results: the model has not run since it changed'}. ${
    file.degrees ? 'The file is in longitude and latitude.' : 'The file has the coordinates of the model as they are: say what they are, under Streets behind it, and the next one is in longitude and latitude.'}${
    file.left ? ` ${count(file.left, 'part')} left out: not on Earth in those coordinates.` : ''}`;
}

function watchLayers(): void {
  const input = byId<HTMLInputElement>('layer-files');
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])];
    input.value = '';
    void load(files);
  });
  byId('save-map').addEventListener('click', saveMap);
}

// ---------------------------------------------------------------- taking it away

function download(name: string, parts: BlobPart[], type: string): void {
  const address = URL.createObjectURL(new Blob(parts, { type }));
  const link = h('a', { href: address, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(address), 60_000);
}
const saveModel = (): void => {
  if (project) download(`${baseOf(project.name)}.inp`, [writeDoc(project.doc)], 'text/plain');
};

// ---------------------------------------------------------------- the drawer under the map

const PANES = ['chart', 'profile', 'table', 'data', 'audit', 'versions', 'report'] as const;
type Pane = typeof PANES[number];
const ROOMS = ['shut', 'half', 'full'] as const;
type Room = typeof ROOMS[number];
/** Where the tab of the drawer and its height are kept between visits. */
const DOCK = 'swmm-web.dock';
/** A picture shares the height with the map. A table and a report are read without it, until somebody says otherwise. */
const ROOMY: Record<Pane, Room> = { chart: 'half', profile: 'half', table: 'full', data: 'half', audit: 'half', versions: 'half', report: 'full' };
/** The tab that is open, how much room each tab gets, and the share of the height of one that has the map over it. */
let drawer: { pane: Pane; rooms: Record<Pane, Room>; share: number } = { pane: 'chart', rooms: { ...ROOMY }, share: 42 };

function drawerKept(): typeof drawer {
  try {
    const { pane, rooms, share } = JSON.parse(localStorage.getItem(DOCK) ?? '{}') as Partial<typeof drawer>;
    // A low window gives the map the whole height, until somebody opens a tab.
    const low = innerHeight < 800;
    return {
      pane: PANES.includes(pane as Pane) ? pane as Pane : 'chart',
      rooms: Object.fromEntries(PANES.map((one) => [one, ROOMS.includes(rooms?.[one] as Room) ? rooms?.[one] : low && one === 'chart' ? 'shut' : ROOMY[one]])) as Record<Pane, Room>,
      share: typeof share === 'number' && share >= 15 && share <= 80 ? share : 42,
    };
  } catch {
    return drawer;
  }
}

/** SWMM's report on the page, once somebody wants to read it: it can be many megabytes. */
function fillReport(): void {
  const report = byId('report');
  if (byId<HTMLDetailsElement>('report-part').open && outcome && report.textContent === '') report.textContent = outcome.result.report.length > 3e6 ? `${outcome.result.report.slice(0, 3e6)}\n\n… The rest is in the file you can download.` : outcome.result.report;
}

/**
 * Shows the drawer as it is set: one tab open, with its share of the height. A narrow screen has no drawer, and what the
 * tabs hold is on the page, one under the other.
 */
function showDrawer(): void {
  const { pane, share } = drawer;
  const room = drawer.rooms[pane];
  const dock = byId('dock');
  dock.dataset['size'] = room;
  dock.style.setProperty('--dock', `${share}%`);
  for (const one of PANES) {
    const tab = byId(`tab-${one}`);
    tab.setAttribute('aria-selected', String(one === pane));
    tab.tabIndex = one === pane ? 0 : -1;
    const box = byId(`pane-${one}`);
    box.classList.toggle('is-on', one === pane);
    if (wide.matches) {
      box.setAttribute('role', 'tabpanel');
      box.setAttribute('aria-labelledby', `tab-${one}`);
    } else {
      box.removeAttribute('role');
      box.removeAttribute('aria-labelledby');
    }
  }
  byId('split').setAttribute('aria-valuenow', String(room === 'shut' ? 0 : room === 'full' ? 100 : Math.round(share)));
  byId<HTMLButtonElement>('dock-less').disabled = room === 'shut';
  byId<HTMLButtonElement>('dock-more').disabled = room === 'full';
  if (!wide.matches || room === 'shut') return;
  // The tab is the button that opens the table, and the report.
  if (pane === 'table') sheet?.open();
  if (pane === 'report' && outcome) {
    byId<HTMLDetailsElement>('report-part').open = true;
    fillReport();
  }
}

/** Another tab, another share of the height, or another room for the tab that is open. */
function setDrawer({ room, ...next }: Partial<Pick<typeof drawer, 'pane' | 'share'>> & { room?: Room }): void {
  drawer = { ...drawer, ...next };
  if (room) drawer.rooms = { ...drawer.rooms, [drawer.pane]: room };
  try {
    localStorage.setItem(DOCK, JSON.stringify(drawer));
  } catch {
    // A browser that keeps nothing still has a drawer.
  }
  showDrawer();
}

/** Opens a tab of the drawer. A tab that was shut opens as it does the first time. */
function openPane(pane: Pane): void {
  setDrawer({ pane });
  if (drawer.rooms[pane] === 'shut') setDrawer({ room: ROOMY[pane] });
}

/** The map back in view, when the drawer has the whole height. */
function showMapAgain(): void {
  if (wide.matches && drawer.rooms[drawer.pane] === 'full') setDrawer({ room: 'half' });
}

function watchDrawer(): void {
  drawer = drawerKept();
  const tabs = byId('tabs');
  tabs.addEventListener('click', (event) => {
    const tab = (event.target as Element).closest<HTMLElement>('.tab');
    if (tab) openPane(tab.dataset['pane'] as Pane);
  });
  tabs.addEventListener('keydown', (event) => {
    const at = PANES.indexOf(drawer.pane);
    const to = event.key === 'ArrowRight' ? (at + 1) % PANES.length : event.key === 'ArrowLeft' ? (at + PANES.length - 1) % PANES.length : event.key === 'Home' ? 0 : event.key === 'End' ? PANES.length - 1 : -1;
    if (to < 0) return;
    event.preventDefault();
    openPane(PANES[to] as Pane);
    byId(`tab-${PANES[to]}`).focus();
  });
  const step = (by: number): void => setDrawer({ room: ROOMS[Math.min(Math.max(ROOMS.indexOf(drawer.rooms[drawer.pane]) + by, 0), ROOMS.length - 1)] as Room });
  byId('dock-less').addEventListener('click', () => step(-1));
  byId('dock-more').addEventListener('click', () => step(1));

  // The bar between the map and the drawer: dragged, or moved with the arrow keys.
  const split = byId('split');
  const shareAt = (clientY: number): number => {
    const { top, height } = (split.parentElement as HTMLElement).getBoundingClientRect();
    return Math.min(Math.max(((top + height - clientY) / Math.max(height, 1)) * 100, 15), 80);
  };
  split.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    split.setPointerCapture(event.pointerId);
    split.classList.add('is-held');
  });
  split.addEventListener('pointermove', (event) => {
    if (!split.hasPointerCapture(event.pointerId)) return;
    drawer = { ...drawer, rooms: { ...drawer.rooms, [drawer.pane]: 'half' }, share: shareAt(event.clientY) };
    showDrawer();
  });
  for (const type of ['pointerup', 'pointercancel']) {
    split.addEventListener(type, () => {
      if (!split.classList.contains('is-held')) return;
      split.classList.remove('is-held');
      setDrawer({});
    });
  }
  split.addEventListener('keydown', (event) => {
    const by = event.key === 'ArrowUp' ? 5 : event.key === 'ArrowDown' ? -5 : 0;
    if (by === 0) return;
    event.preventDefault();
    const room = drawer.rooms[drawer.pane];
    // A low window keeps the drawer as high as one chart, whatever its share says: the keys go on from the height it has.
    const high = (byId('dock').getBoundingClientRect().height / Math.max((split.parentElement as HTMLElement).getBoundingClientRect().height, 1)) * 100;
    const held = high > drawer.share + 1 ? high : drawer.share;
    setDrawer({ room: 'half', share: Math.min(Math.max((room === 'half' ? held : room === 'full' ? 80 : 15) + by, 15), 80) });
  });
  showDrawer();
}

// ---------------------------------------------------------------- the manual

/** What was in use before the manual was opened, and gets the keyboard back when it closes. */
let aboutFrom: HTMLElement | null = null;

/**
 * On the desk the page does not scroll, and the manual is a sheet over it that "How it works" opens. The rest of the
 * page waits until the sheet is closed. On a narrow screen the manual is the foot of the page, and this does nothing.
 */
function showAbout(on: boolean, at: HTMLElement | null = null): void {
  const sheet = byId('about');
  if (on === sheet.classList.contains('is-open') || (on && !wide.matches)) return;
  sheet.classList.toggle('is-open', on);
  for (const under of document.querySelectorAll<HTMLElement>('body > :not(#about)')) under.inert = on;
  if (on) {
    aboutFrom = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-labelledby', 'how-title');
    sheet.tabIndex = -1;
    sheet.scrollTop = 0;
    at?.scrollIntoView({ block: 'start' });
    sheet.focus({ preventScroll: true });
    return;
  }
  for (const name of ['role', 'aria-modal', 'aria-labelledby', 'tabindex']) sheet.removeAttribute(name);
  (aboutFrom?.isConnected ? aboutFrom : byId('about-open')).focus({ preventScroll: true });
  aboutFrom = null;
}

function watchAbout(): void {
  const sheet = byId('about');
  const opener = byId('about-open');
  opener.addEventListener('click', (event) => {
    if (!wide.matches) return;
    event.preventDefault();
    showAbout(true);
  });
  byId('about-close').addEventListener('click', () => showAbout(false));
  addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !sheet.classList.contains('is-open')) return;
    event.preventDefault();
    showAbout(false);
  });
  // A click beside the sheet closes it. The rest of the page does not take that click: it is still waiting.
  document.addEventListener('click', (event) => {
    const target = event.target as Node | null;
    if (sheet.classList.contains('is-open') && target && !sheet.contains(target) && !opener.contains(target)) showAbout(false);
  });
  // A link to one of its headings opens it there, when the page opens and when the address changes on it. An address
  // that no browser can read opens nothing.
  const follow = (): void => {
    let named: HTMLElement | null = null;
    try {
      named = location.hash.length > 1 ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null;
    } catch {
      named = null;
    }
    if (named && sheet.contains(named)) showAbout(true, named);
  };
  addEventListener('hashchange', follow);
  follow();
}

// ---------------------------------------------------------------- the page

byId<HTMLInputElement>('files').addEventListener('change', (event) => {
  const input = event.currentTarget as HTMLInputElement;
  void load(input.files ?? []).then(() => {
    input.value = '';
  });
});
const drop = byId('drop');
for (const type of ['dragenter', 'dragover']) drop.addEventListener(type, () => drop.classList.add('is-over'));
for (const type of ['dragleave', 'drop']) drop.addEventListener(type, () => drop.classList.remove('is-over'));
// A file dropped anywhere on the page is meant for it, and would otherwise open in place of the page.
addEventListener('dragover', (event) => event.preventDefault());
addEventListener('drop', (event) => {
  event.preventDefault();
  if (event.dataTransfer?.files.length) void load(event.dataTransfer.files);
});
byId('example').addEventListener('click', () => useExample(true));
byId('new').addEventListener('click', () => open(BLANK_NAME, blank(true), new Map(), false, true));
byId('save-model').addEventListener('click', saveModel);
byId('save-inp').addEventListener('click', saveModel);
byId('run').addEventListener('click', () => void run(true));
byId<HTMLInputElement>('auto').addEventListener('change', (event) => {
  auto = (event.currentTarget as HTMLInputElement).checked;
  if (auto && project && !fresh() && runner === null && troubleOf(modelNow()).length === 0) void run(false);
});
byId('stop').addEventListener('click', () => runner?.abort(new DOMException('Stopped', 'AbortError')));
byId('keep').addEventListener('click', keep);
byId('base-pick').addEventListener('click', () => byId<HTMLInputElement>('base-file').click());
byId<HTMLInputElement>('base-file').addEventListener('change', (event) => {
  const input = event.currentTarget as HTMLInputElement;
  void loadBase(input.files?.[0]).then(() => {
    input.value = '';
  });
});
byId('forget').addEventListener('click', () => {
  setBase(null);
  byId('compare-state').focus();
});
watchVersions();
watchPlace();
dataForm = watchData({ doc: () => project?.doc ?? null, apply: (next, note) => apply(next, note) });
rulesForm = watchRules({ doc: () => project?.doc ?? null, apply: (next, note) => apply(next, note) });
lidForm = watchLids({ doc: () => project?.doc ?? null, apply: (next, note) => apply(next, note) });
qualityForm = watchQuality({ doc: () => project?.doc ?? null, apply: (next, note) => apply(next, note) });
aquiferForm = watchAquifers({ doc: () => project?.doc ?? null, apply: (next, note) => apply(next, note) });
snowForm = watchSnow({ doc: () => project?.doc ?? null, apply: (next, note) => apply(next, note) });
hydrographForm = watchHydrographs({ doc: () => project?.doc ?? null, apply: (next, note) => apply(next, note) });
auditPane = watchAudit({
  doc: () => project?.doc ?? null,
  report: () => (fresh() && outcome ? outcome.result.report : null),
  select: (ref) => {
    showMapAgain();
    select(ref, true);
  },
});
sheet = watchSheet({
  doc: () => project?.doc ?? null,
  selected: () => selected,
  several: (refs) => {
    takeTogether(refs, true);
    showMapAgain();
    byId('map').focus({ preventScroll: true });
    byId('map').scrollIntoView({ block: 'nearest' });
  },
  apply: (next, note) => apply(next, note),
  select: (ref) => {
    // "Show it on the map" needs the map.
    showMapAgain();
    select(ref, true);
  },
});
byId('tools').addEventListener('click', (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>('.draw-tool');
  if (button) setTool(button.dataset['tool'] as Tool);
});
byId('more-tools').addEventListener('click', () => {
  const on = byId('other-tools').hidden !== false;
  // Folding them away with one of them in hand would hide what the next tap does.
  if (!on && ['pump', 'orifice', 'weir', 'outlet'].includes(tool)) setTool('select');
  showOthers(on);
});
byId('done').addEventListener('click', () => {
  endDrawing();
  byId('map').focus({ preventScroll: true });
});
byId('undo').addEventListener('click', undo);
byId('redo').addEventListener('click', redo);
addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
  // In a field, Ctrl+Z is for what was typed there.
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) return;
  const letter = event.key.toLowerCase();
  if (letter === 'z' && !event.shiftKey) undo();
  else if (letter === 'y' || (letter === 'z' && event.shiftKey)) redo();
  else return;
  event.preventDefault();
});
byId('pick').addEventListener('change', (event) => {
  const done = outcome?.done;
  const [kind, index] = (event.currentTarget as HTMLSelectElement).value.split(':');
  // The parts that are taken together are in the chart already.
  if (kind === 'group') return;
  if (!done || !project || kind === undefined || kind === 'system') {
    select(null);
    return;
  }
  const part = { kind: kind as Shown, index: Number(index) };
  select(find(modelNow(), part.kind as Family, nameOf(done, part)), true);
});
document.addEventListener('click', (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>('.pick');
  if (!button || !project) return;
  showMapAgain();
  // A second press lets go of it.
  select(button.getAttribute('aria-pressed') === 'true' ? null : find(modelNow(), button.dataset['kind'] as Family, button.dataset['id'] ?? ''), true);
});
byId('save-report').addEventListener('click', () => {
  if (outcome && project) download(`${baseOf(project.name)}.rpt`, [outcome.result.report], 'text/plain');
});
byId('save-results').addEventListener('click', () => {
  if (outcome?.result.output && project) download(`${baseOf(project.name)}.out`, [outcome.result.output], 'application/octet-stream');
});
byId<HTMLDetailsElement>('report-part').addEventListener('toggle', fillReport);
watchDrawer();
watchMap();
watchChart();
watchMeasured();
for (const of of ['link', 'node'] as const) {
  const menu = byId<HTMLSelectElement>(`shared-${of}`);
  menu.replaceChildren(...TIMED[of].map(({ id, timed, name }) => h('option', { value: id }, timed?.name ?? name)));
  menu.addEventListener('change', () => {
    sharedPicks[of] = menu.value;
    cursor = -1;
    showChosen();
  });
}
watchProfile();
watchWhen();
watchColours();
watchBoxes();
watchLayers();
watchAbout();
const PICTURES = ['map', 'chart', 'profile'] as const;
let widths = '';
let redraw = 0;
let desk = wide.matches;
/** From the desk to the page with everything one under the other, or back: the drawer and every picture anew. */
function laidOut(): void {
  if (desk === wide.matches) return;
  desk = wide.matches;
  // Off the desk the manual is the foot of the page, and the streets and the drawings are open under the map.
  showAbout(false);
  byId<HTMLDetailsElement>('key-box').open = !desk;
  mapSize = { width: 0, height: 0 };
  widths = '';
  showDrawer();
  showMap();
  drawChart();
  drawProfile();
}
const resized = new ResizeObserver(() => {
  // Drawing changes the height of what is being watched, so it waits for the next frame: a browser complains otherwise.
  cancelAnimationFrame(redraw);
  redraw = requestAnimationFrame(() => {
    // Not every browser says that the window crossed the line, and every one says that the pictures changed size.
    laidOut();
    // On the desk a picture is as high as its place, so a place that grew taller is drawn again too.
    const now = PICTURES.map((id) => `${byId(id).clientWidth}${wide.matches ? `x${byId(id).clientHeight}` : ''}`).join(' ');
    if (now === widths) return;
    widths = now;
    showMap();
    drawChart();
    drawProfile();
  });
});
for (const id of PICTURES) resized.observe(byId(id));
wide.addEventListener('change', laidOut);

const before = kept();
// The versions that were kept come back with the model they were kept for.
const beside = before ? keptVersions() : null;
if (before) open(before.name, before.text, new Map(), before.example, false, true, before.place);
else useExample(false);
if (beside?.versions.length) {
  versions = beside.versions.map(({ name, text }, i) => ({ id: i + 1, name, doc: parseDoc(text), outcome: null, runner: null }));
  versionsMade = versions.length;
  setBase(versions[beside.versus] ?? null);
  void runVersions();
}
