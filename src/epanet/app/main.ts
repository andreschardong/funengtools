// Runs an EPANET model in the page and shows where the pressure is too low: in words, on the map and through time.
import { byId, h } from '../../shared/dom';
import { digits, numeral, readNumber } from '../../shared/numbers';
import { CRASHED } from '../engine/result';
import { runModel } from '../engine/run';
import type { RunResult } from '../engine/run';
import { looksLikeModel, parseModel, pressureUnits } from '../model/model';
import type { Model } from '../model/model';
import { LINK_STATUS, OutputError, readOutput } from '../results/read';
import type { Output } from '../results/read';
import { readReport } from '../results/report';
import type { Report } from '../results/report';
import { summarize } from '../results/summary';
import type { Summary } from '../results/summary';
import { isPipe, unitOf } from '../results/units';
import type { PressureUnit, Variable } from '../results/units';
import { draw } from './chart';
import type { Drawn, Line, Strip } from './chart';
import { watchDrawer } from './drawer';
import type { Drawer } from './drawer';
import { EXAMPLE, EXAMPLE_NAME } from './example';
import { extremesOf, farthest, rangeOf } from './extremes';
import type { Extremes } from './extremes';
import { KINDS, factsOf, wholeOf } from './facts';
import type { Fact } from './facts';
import { drawMap, fit } from './map';
import type { DrawnMap, Paint, Ref, Tint, View } from './map';
import { networkOf } from './network';
import type { LinkKind, Network, NodeKind, Point } from './network';
import { watchSheet } from './table';
import type { Sheet } from './table';
import { MEASURES, THEMED, TONES, atTime, classesOf, measureOf, ofRun, placesOf, tonesOf } from './theme';
import type { Classes, Measure, Themed } from './theme';
import { findingsOf, grouped, headline, limitIn } from './verdict';
import type { Findings, Limit } from './verdict';
import { STILL, amount, count, momentText, short, startClock, timeText } from './words';

interface Project {
  name: string;
  text: string;
  model: Model;
  network: Network;
  /** What every part is, by its name, those without a place on the map too. */
  kinds: { node: Map<string, NodeKind>; link: Map<string, LinkKind> };
  /** The other files that came with the model, by name. */
  files: Map<string, Uint8Array>;
  example: boolean;
  /** The time of day at the start of the run, in seconds. */
  start: number;
}
interface Done {
  output: Output;
  summary: Summary;
  extremes: Extremes;
  indexOf: Record<Themed, Map<string, number>>;
}
interface Outcome {
  result: RunResult;
  report: Report;
  /** Null when EPANET stopped, or wrote nothing that can be shown. */
  done: Done | null;
  trouble: string;
}

/** More rows than this in a list, or names in a menu, help nobody. */
const ROWS = 6;
const MENU = 3000;
const ZOOM = 1.6;
/** What is kept between visits, in this browser only. */
const KEPT_LIMIT = 'epanet-web.pressure';
const KEPT_COLOURS = 'epanet-web.colours';

let project: Project | null = null;
let outcome: Outcome | null = null;
let findings: Findings | null = null;
let selected: Ref | null = null;
let runner: AbortController | null = null;
/** The pressure that is enough, as the visitor typed it. Null until then. */
let typed: Limit | null = null;
let view: View | null = null;
/** The view is the one that shows everything, and stays so when the page changes size. */
let whole = true;
/** The cross of the arrow keys, which shows while the keyboard is on the map. */
let cross: Point | null = null;
let keyed = false;
let map: DrawnMap | null = null;
let chart: Drawn | null = null;
let strips: Strip[] = [];
/** The report time under the pointer in the chart. */
let cursor = -1;
/** The report time of the slider, and whether the map shows it and not the whole run. */
let shownTime = 0;
let timed = false;
let playing = 0;
let sheet: Sheet | null = null;
let drawer: Drawer | null = null;
/** A screen wide enough for the desk: the map between two panels, with a drawer under it. */
const wide = matchMedia('(min-width: 1100px)');
const touch = matchMedia('(pointer: coarse)');

// ---------------------------------------------------------------- words and numbers

const show = (id: string, on: boolean): void => {
  byId(id).hidden = !on;
};
const tap = (): string => (touch.matches ? 'Tap' : 'Click');
const baseOf = (name: string): string => name.replace(/ \(example\)$/, '').replace(/\.[^.]+$/, '') || 'model';
const doneNow = (): Done | null => outcome?.done ?? null;
/** The report time that the map shows, or null for the whole run. */
const periodNow = (): number | null => {
  const done = doneNow();
  return timed && done ? Math.min(shownTime, done.output.periods - 1) : null;
};
const at = (seconds: number): string => momentText(seconds, project?.start ?? 0);
const unitNow = (): PressureUnit => doneNow()?.output.pressureUnits ?? (project ? pressureUnits(project.model) : 'METERS');
const limitNow = (): number => limitIn(typed, unitNow());
const limitText = (): string => {
  const done = doneNow();
  return `${numeral(limitNow(), 4)}${done ? ` ${unitOf('pressure', done.output)}` : ''}`;
};

// ---------------------------------------------------------------- the files

function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Why a file is not a model that this page runs. */
function refusal(name: string, model: Model | null): string {
  if (/\.net$/i.test(name)) return `${name} is a project of EPANET’s Windows program, which only that program reads. Open it there, choose File, Export, Network, and drop in the .inp file that it writes.`;
  if (model?.unknown.some((heading) => /^\[(CONDUITS|SUBCATCHMENTS|OUTFALLS)/i.test(heading))) return `${name} is a SWMM model, for storm sewers. It belongs on the sister page, swmm-web.funengtools.com.`;
  return `${name} is not an EPANET model. The page needs an .inp file, with [JUNCTIONS], [PIPES] and the rest.`;
}

async function load(chosen: Iterable<File>): Promise<void> {
  const files = [...chosen];
  const [first] = files;
  if (!first) return;
  byId('problem').textContent = '';
  const read = await Promise.all(files.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })));
  // The model is the first file that reads as one. A file named .inp is tried before the others.
  const order = [...read].sort((a, b) => Number(/\.inp$/i.test(b.name)) - Number(/\.inp$/i.test(a.name)));
  let refused: Model | null = null;
  for (const file of order) {
    if (file.bytes.length > 200e6 || /\.net$/i.test(file.name)) continue;
    const text = decode(file.bytes);
    const model = parseModel(text);
    if (looksLikeModel(model)) {
      open(file.name, text, model, new Map(read.filter((one) => one !== file).map(({ name, bytes }) => [name, bytes])), false, true);
      const models = read.filter((one) => one !== file && /\.inp$/i.test(one.name));
      if (models.length) byId('problem').textContent = `One model at a time: this is ${file.name}.`;
      return;
    }
    refused ??= model;
  }
  byId('problem').textContent = files.length === 1 ? refusal(first.name, refused) : 'None of these files is an EPANET model. The page needs an .inp file, with [JUNCTIONS], [PIPES] and the rest.';
}

/** Puts a model on the page and runs it. */
function open(name: string, text: string, model: Model, files: Map<string, Uint8Array>, example: boolean, byHand: boolean): void {
  const network = networkOf(model);
  const kinds: Project['kinds'] = { node: new Map(), link: new Map() };
  for (const { id, kind } of [...network.nodes, ...network.links, ...network.unplaced]) {
    if (kind === 'junction' || kind === 'reservoir' || kind === 'tank') kinds.node.set(id, kind);
    else kinds.link.set(id, kind);
  }
  project = { name, text, model, network, kinds, files, example, start: startClock(model) };
  stopPlaying();
  [outcome, findings, selected, view, whole, cross, cursor, shownTime, timed] = [null, null, null, null, true, null, -1, 0, false];
  byId('problem').textContent = '';
  byId('loaded').textContent = `Model: ${name}`;
  fillFind();
  showRun();
  void run(byHand);
}
const useExample = (byHand: boolean): void => open(EXAMPLE_NAME, EXAMPLE, parseModel(EXAMPLE), new Map(), true, byHand);

// ---------------------------------------------------------------- the run

async function run(byHand: boolean): Promise<void> {
  if (!project) return;
  runner?.abort(new DOMException('Replaced', 'AbortError'));
  const mine = new AbortController();
  runner = mine;
  const { name, text, files } = project;
  const file = name.replace(/ \(example\)$/, '');
  const bar = byId<HTMLProgressElement>('progress');
  bar.value = 0;
  const watch = (): void => {
    show('running', true);
    byId('stage').textContent = 'EPANET is running';
    byId('verdict').textContent = `Running ${file}`;
    byId('more').textContent = '';
    byId('warnings').replaceChildren();
  };
  // The first run of a visit is over before anybody could read what it says while it runs.
  const slow = byHand ? 0 : window.setTimeout(watch, 700);
  if (byHand) watch();
  let result: RunResult;
  try {
    result = await runModel(text, {
      name: file,
      files,
      signal: mine.signal,
      onProgress: (share) => {
        if (runner !== mine) return;
        bar.value = share;
        byId('stage').textContent = `EPANET is running: ${numeral(share * 100, 0)}%`;
      },
    });
  } catch {
    clearTimeout(slow);
    // Stopped. A newer run may have taken over, and then the page is its to fill.
    if (runner !== mine) return;
    runner = null;
    show('running', false);
    byId('verdict').textContent = 'Stopped';
    byId('more').textContent = 'The run was stopped before EPANET finished. Press Run EPANET to start it again.';
    byId('verdict').focus();
    return;
  }
  clearTimeout(slow);
  if (runner !== mine) return;
  runner = null;
  show('running', false);
  outcome = outcomeOf(result);
  [cursor, shownTime] = [-1, Math.min(shownTime, Math.max((outcome.done?.output.periods ?? 1) - 1, 0))];
  showRun();
  if (byHand) byId('verdict').focus();
}

/** What EPANET made of the model, read from the two files that it wrote. */
function outcomeOf(result: RunResult): Outcome {
  const report = readReport(result.report);
  if (!result.ok || !result.output) return { result, report, done: null, trouble: '' };
  try {
    const output = readOutput(result.output);
    const indexOf = { node: new Map(output.nodes.map(({ id }, i) => [id, i])), link: new Map(output.links.map(({ id }, i) => [id, i])) };
    return { result, report, done: { output, summary: summarize(output), extremes: extremesOf(output), indexOf }, trouble: '' };
  } catch (error) {
    if (!(error instanceof OutputError)) throw error;
    return { result, report, done: null, trouble: error.message };
  }
}

/** Everything on the page that a run fills, or empties when there is none. */
function showRun(): void {
  const done = doneNow();
  byId('desk').classList.toggle('has-run', done !== null);
  byId<HTMLDetailsElement>('report-part').open = false;
  byId('report').textContent = '';
  show('report-part', outcome !== null);
  byId<HTMLButtonElement>('save-report').disabled = !outcome;
  byId<HTMLButtonElement>('save-results').disabled = !outcome?.result.output;
  showLimit();
  judge();
  showParts();
  drawer?.show();
}

/** What depends on the pressure that is enough. */
function judge(): void {
  const done = doneNow();
  if (done) {
    const { output, summary, extremes } = done;
    const uses = (index: number): boolean => {
      const { low, high } = rangeOf(output, extremes, 'node', index, 'demand');
      return low !== 0 || high !== 0;
    };
    findings = findingsOf(output, summary, limitNow(), uses);
    showTiles(done, findings);
    showWorst(done, findings);
  }
  showVerdict();
}

/** What depends on the part that is picked. */
function showParts(): void {
  showMap();
  showPanel();
  showChart();
  sheet?.show();
}

// ---------------------------------------------------------------- the verdict

const lastLineOf = (report: string): string => report.trim().split(/\r?\n/).findLast((line) => line.trim() !== '')?.trim() ?? '';

function showVerdict(): void {
  if (!outcome || !project) return;
  const { result, report, done, trouble } = outcome;
  const [verdict, more, warnings] = [byId('verdict'), byId('more'), byId('warnings')];
  const notes = grouped(report.warnings);
  // EPANET keeps the number of its last warning even when the file asks it to write none.
  const silent = done !== null && done.output.warning > 0 && notes.length === 0;
  warnings.replaceChildren(
    ...report.errors.slice(0, 8).map(({ text }) => h('li', { class: 'is-error' }, text)),
    ...(project.example ? [h('li', { class: 'is-note' }, 'Alder Bend is invented, and flawed on purpose: one long thin pipe feeds the whole ridge.')] : []),
    ...notes.slice(0, 4).map(({ text, more: again }) => h('li', null, again ? `${text} And ${count(again, 'more time')} in the run.` : text)),
    ...(notes.length > 4 ? [h('li', null, `And ${count(notes.length - 4, 'other warning')} in EPANET’s report.`)] : []),
    ...(silent ? [h('li', null, 'EPANET had warnings, but the file asks it not to write messages. Take MESSAGES NO out of [REPORT] to read them.')] : []),
  );
  if (!done || !findings) {
    const crashed = result.code === CRASHED;
    verdict.textContent = result.ok ? 'EPANET ran, but there is nothing to show' : crashed ? 'The EPANET engine gave up' : 'EPANET stopped at an error';
    more.textContent = result.ok ? trouble : crashed || report.errors.length === 0 ? lastLineOf(result.report) || `EPANET gives it the number ${result.code}.` : `EPANET says what is wrong, and its whole report is ${wide.matches ? 'under Report' : 'at the foot of the page'}.`;
    return;
  }
  const { output } = done;
  const { below, negative, idle, lows: [least], fasts: [fastest] } = findings;
  const when = (time: number): string => (output.periods > 1 ? ` at ${at(time)}` : '');
  // A file can ask for one value over the whole run, and then there are no times.
  const kind = output.statistic === 'none' ? '' : ` These are the ${{ average: 'averages', minimum: 'lowest values', maximum: 'highest values', range: 'ranges' }[output.statistic]} over the run, as the file asks for in [TIMES].`;
  verdict.textContent = headline(findings, limitText());
  more.textContent = [
    least ? `The lowest pressure is ${amount(least.value, unitOf('pressure', output))} at ${least.id}${when(least.time)}.` : '',
    negative && below > negative ? `${count(below, 'junction')} ${below === 1 ? 'is' : 'are'} below ${limitText()}.` : '',
    idle ? `${idle === below ? (idle === 1 ? 'It uses' : 'They use') : `${numeral(idle, 0)} of them ${idle === 1 ? 'uses' : 'use'}`} no water in this run.` : '',
    fastest && fastest.value > 0 ? `The fastest water does ${amount(fastest.value, unitOf('velocity', output))}, in ${fastest.id}${when(fastest.time)}.` : 'No water moves.',
    report.halted ? `EPANET gave up before the end, at ${at(output.time(output.periods - 1))} or soon after.` : '',
    `EPANET took ${digits(result.seconds, 2)} s.${kind}`,
  ].filter(Boolean).join(' ');
}

function showTiles({ output, summary }: Done, { junctions, below, negative, lows: [least], fasts: [fastest] }: Findings): void {
  const timedRun = output.periods > 1;
  const tile = (name: string, value: string, unit: string, under: string, bad = false): HTMLElement => h('div', { class: bad ? 'tile is-bad' : 'tile' },
    h('p', { class: 'tile-name' }, name),
    // The blank is for whoever copies the number or has it read out.
    h('p', { class: 'tile-main' }, h('strong', null, value), ` ${unit}`),
    h('p', { class: 'tile-other' }, under));
  const where = (spot: { id: string; time: number } | undefined): string => (spot ? `${spot.id}${timedRun ? `, at ${timeText(spot.time)}` : ''}` : '');
  const most = summary.totalDemand.reduce((best, value, i) => (value > (summary.totalDemand[best] as number) ? i : best), 0);
  byId('tiles').replaceChildren(
    tile('Lowest pressure', least ? short(least.value) : '–', unitOf('pressure', output), where(least), negative > 0),
    tile(`Below ${limitText()}`, numeral(below, 0), `of ${count(junctions, 'junction')}`, negative ? `${numeral(negative, 0)} below zero` : 'none below zero', below > 0),
    tile('Highest velocity', fastest ? short(fastest.value) : '–', unitOf('velocity', output), where(fastest)),
    tile(timedRun ? 'Peak demand' : 'Demand', short(summary.totalDemand[most] ?? 0), unitOf('demand', output), timedRun ? `all junctions, at ${timeText(output.time(most))}` : 'all junctions'),
  );
}

const pickOf = (kind: Themed, id: string): HTMLElement => h('button', { class: 'pick', type: 'button', 'data-kind': kind, 'data-id': id, 'aria-pressed': 'false' }, id);

function showWorst({ output, summary }: Done, { lows, fasts }: Findings): void {
  const timedRun = output.periods > 1;
  const table = (id: string, kind: Themed, heads: string[], rows: { id: string; cells: string[] }[], total: number): void => {
    byId(id).replaceChildren(
      h('thead', null, h('tr', null, ...heads.map((head) => h('th', { scope: 'col' }, head)))),
      h('tbody', null, ...rows.map(({ id: name, cells }) => h('tr', null, h('th', { scope: 'row' }, pickOf(kind, name)), ...cells.map((cell) => h('td', null, cell))))));
    byId(`${id}-more`).textContent = total > rows.length ? `And ${numeral(total - rows.length, 0)} more, in the table of every part.` : '';
    show(`${id}-part`, rows.length > 0);
  };
  const when = (time: number): string[] => (timedRun ? [timeText(time)] : []);
  const [pressure, velocity, level] = [unitOf('pressure', output), unitOf('velocity', output), unitOf('level', output)];
  const moving = fasts.filter(({ value }) => value > 0);
  table('lows', 'node', ['Junction', `Lowest (${pressure})`, ...(timedRun ? ['At'] : [])], lows.slice(0, ROWS).map(({ id, value, time }) => ({ id, cells: [short(value), ...when(time)] })), lows.length);
  table('fasts', 'link', ['Link', `Highest (${velocity})`, ...(timedRun ? ['At'] : [])], moving.slice(0, ROWS).map(({ id, value, time }) => ({ id, cells: [short(value), ...when(time)] })), moving.length);
  table('tanks', 'node', ['Tank', `Lowest level (${level})`, `Highest level (${level})`], summary.tanks.slice(0, ROWS).map(({ id, minLevel, maxLevel }) => ({ id, cells: [short(minLevel.value), short(maxLevel.value)] })), summary.tanks.length);
}

// ---------------------------------------------------------------- the pressure that is enough

function showLimit(): void {
  const done = doneNow();
  if (!done) return;
  const field = byId<HTMLInputElement>('limit');
  // What is being typed is not written over.
  if (document.activeElement !== field) field.value = numeral(limitNow(), 4).replaceAll(',', '');
  byId('limit-unit').textContent = unitOf('pressure', done.output);
}

function watchLimit(): void {
  try {
    const { value, unit } = JSON.parse(localStorage.getItem(KEPT_LIMIT) ?? '{}') as Partial<Limit>;
    if (typeof value === 'number' && value >= 0 && (unit === 'PSI' || unit === 'KPA' || unit === 'METERS')) typed = { value, unit };
  } catch {
    // A browser that keeps nothing starts with the default.
  }
  const field = byId<HTMLInputElement>('limit');
  field.addEventListener('input', () => {
    const read = readNumber(field.value, /(m|psi|kpa)$/i);
    field.toggleAttribute('aria-invalid', false);
    byId('limit-problem').textContent = '';
    if (!read.ok) {
      field.setAttribute('aria-invalid', 'true');
      byId('limit-problem').textContent = read.empty ? 'Type a pressure. Until then the last one counts.' : 'That does not read as a pressure of 0 or more.';
      return;
    }
    typed = { value: read.value, unit: unitNow() };
    try {
      localStorage.setItem(KEPT_LIMIT, JSON.stringify(typed));
    } catch {
      // It counts until the page is closed.
    }
    judge();
    showMap();
    showChart();
    showPressed();
  });
}

// ---------------------------------------------------------------- the colours of the map

/** What each kind of part is coloured by. */
const themes: Record<Themed, Measure> = { node: MEASURES.find(({ of }) => of === 'node') as Measure, link: MEASURES.find(({ of }) => of === 'link') as Measure };
/** A number of the parts that are drawn, and the classes that it falls into. */
interface Coloured {
  measure: Measure;
  output: Output;
  unit: string;
  values: Float64Array;
  /** Null when no part has the number. */
  classes: Classes | null;
  tones: Uint8Array;
  read: (record: Float32Array, into: Float64Array) => void;
}
const coloured: Record<Themed, Coloured | null> = { node: null, link: null };
/** Where the parts that are drawn are in the results. */
let drawn: { output: Output; node: Int32Array; link: Int32Array } | null = null;
let record = new Float32Array(0);

function drawnNow(output: Output): Record<Themed, Int32Array> {
  if (drawn?.output !== output) {
    const { nodes, links } = (project as Project).network;
    drawn = { output, node: placesOf(output, 'node', nodes.map(({ id }) => id)), link: placesOf(output, 'link', links.map(({ id }) => id)) };
  }
  return drawn;
}

/** Every edge of a scale with as many decimals as the others: 1.8, 1.9, 2.0. */
const fixed = (value: number, places: number): string => value.toLocaleString('en-CA', { minimumFractionDigits: places, maximumFractionDigits: places });

function colourOf(of: Themed, { output, extremes }: Done): Coloured {
  const measure = themes[of];
  const kept = coloured[of];
  if (kept?.output === output && kept.measure === measure) return kept;
  const places = drawnNow(output)[of];
  const values = ofRun(measure, output, extremes, places);
  const classes = classesOf(values, fixed, measure);
  const made: Coloured = { measure, output, unit: unitOf(measure.id, output), values, classes, tones: classes ? tonesOf(values, classes) : new Uint8Array(values.length), read: atTime(measure, output, places) };
  coloured[of] = made;
  return made;
}

/** The results of one report time. The array is used again for the next one. */
function recordOf(output: Output, period: number): Float32Array {
  if (record.length !== output.recordLength) record = new Float32Array(output.recordLength);
  output.record(period, record);
  return record;
}

/** What the map shows of a run now: over all of it, or at one time. */
function paintNow(): Paint | null {
  const done = doneNow();
  if (!done) return null;
  const { output, extremes } = done;
  const period = periodNow();
  const now = period === null ? null : recordOf(output, period);
  const tint = (of: Themed): Tint | null => {
    const colour = colourOf(of, done);
    if (!colour.classes) return null;
    let { values, tones } = colour;
    if (now) {
      values = new Float64Array(values.length);
      colour.read(now, values);
      tones = tonesOf(values, colour.classes);
    }
    return { tones, text: (index) => (Number.isFinite(values[index]) ? short(values[index] as number) : '') };
  };
  const places = drawnNow(output);
  const limit = limitNow();
  const low = Uint8Array.from(places.node, (index) => {
    if (output.nodes[index]?.type !== 'junction') return 0;
    const column = output.column('node', index, 'pressure');
    return Number((now ? now[column] as number : extremes.low[column] as number) < limit);
  });
  const flows = Float64Array.from(places.link, (index) => (index < 0 ? 0 : now ? now[output.column('link', index, 'flow')] as number : farthest(rangeOf(output, extremes, 'link', index, 'flow'))));
  return { node: tint('node'), link: tint('link'), low, flows };
}

/** The legend: the classes of each number, how many parts are in each, and the marks that this map has. */
function showColours(paint: Paint | null): void {
  const done = doneNow();
  const period = periodNow();
  for (const of of THEMED) {
    const box = byId(`scale-${of}`);
    const tint = paint?.[of];
    const colour = done ? colourOf(of, done) : null;
    if (!colour?.classes || !tint) {
      box.replaceChildren(h('p', null, done ? `No ${of} on this map has it.` : 'The colours come with the run.'));
      continue;
    }
    const { classes, unit, measure } = colour;
    const counts = new Array<number>(TONES + 1).fill(0);
    for (let i = 0; i < tint.tones.length; i += 1) counts[tint.tones[i] as number] = (counts[tint.tones[i] as number] ?? 0) + 1;
    const row = (tone: number, name: string): HTMLLIElement => h(
      'li', { class: `is-tone-${tone}` }, h('span', { class: 'scale-name' }, name),
      h('span', { class: 'scale-count' }, numeral(counts[tone] ?? 0, 0), h('span', { class: 'visually-hidden' }, ` ${counts[tone] === 1 ? of : `${of}s`}`)),
    );
    const when = period === null || !done ? (done && done.output.periods === 1 ? 'In the run' : measure.whole) : `At ${timeText(done.output.time(period))}`;
    box.replaceChildren(
      h('p', null, `${when}${unit && `, in ${unit}`}`),
      h('ol', { class: `scale is-${of}` }, ...classes.names.map((text, i) => row(classes.tones[i] as number, text)), ...(counts[0] ? [row(0, 'Without it')] : [])),
    );
  }
  const kinds = new Set<string>([...(project?.kinds.node.values() ?? []), ...(project?.kinds.link.values() ?? [])]);
  for (const item of document.querySelectorAll<HTMLElement>('#map-legend [data-mark]')) {
    const mark = item.dataset['mark'] ?? '';
    item.hidden = mark === 'low' || mark === 'flow' ? !paint : !kinds.has(mark);
  }
  byId('low-name').textContent = `Below ${limitText()}`;
  byId('flow-name').textContent = period === null && done && done.output.periods > 1 ? 'Way of the highest flow' : 'Way of the flow';
}

function watchColours(): void {
  const box = byId<HTMLDetailsElement>('colour-box');
  const keep = (): void => {
    try {
      localStorage.setItem(KEPT_COLOURS, JSON.stringify({ node: themes.node.id, link: themes.link.id, open: box.open }));
    } catch {
      // The colours stay until the page is closed.
    }
  };
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT_COLOURS) ?? '{}') as Partial<Record<Themed | 'open', unknown>>;
    for (const of of THEMED) themes[of] = measureOf(of, String(kept[of])) ?? themes[of];
    box.open = kept.open !== false;
  } catch {
    // A browser that keeps nothing starts with pressure and velocity.
  }
  box.addEventListener('toggle', () => {
    keep();
    // On the desk the open box lies on the map, and the network and its names keep out from under it.
    showMap();
  });
  for (const of of THEMED) {
    const menu = byId<HTMLSelectElement>(`colour-${of}`);
    menu.replaceChildren(...MEASURES.filter((one) => one.of === of).map(({ id, name }) => h('option', { value: id }, name)));
    menu.value = themes[of].id;
    menu.addEventListener('change', () => {
      themes[of] = measureOf(of, menu.value) ?? themes[of];
      keep();
      showMap();
    });
  }
}

// ---------------------------------------------------------------- the map

/** How much of the right of the map the open legend takes. */
const asideOf = (width: number): number => (wide.matches && byId<HTMLDetailsElement>('colour-box').open ? Math.min(224, width / 3) : 0);
/**
 * The view with the whole network in it. On the desk the hint, the zoom buttons and the legend lie over the map, so the
 * network keeps out from under them.
 */
function fitted(width: number, height: number): View {
  const box = project?.network.box ?? { minX: 0, minY: 0, maxX: 1000, maxY: 700 };
  const over = wide.matches ? Math.min(40, height / 4) : 0;
  const aside = asideOf(width);
  const one = fit(box, width - aside, height - over);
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
  const { network } = project;
  const paint = paintNow();
  map = drawMap({
    network, paint, selected, cross: keyed ? cross : null, aside: asideOf(width),
    label: `Map of the network: ${count(network.nodes.length, 'node')} and ${count(network.links.length, 'link')}.${paint ? ` Nodes are coloured by ${themes.node.name.toLowerCase()} and links by ${themes.link.name.toLowerCase()}. Every number is in the table of every part.` : ''}`,
  }, view, width, height);
  box.replaceChildren(map.svg);
  showTime(paint);
  // With everything in view, a finger on the map scrolls the page, as it would anywhere else.
  box.classList.toggle('is-still', whole);
  byId<HTMLButtonElement>('zoom-fit').disabled = whole;
  const lost = network.unplaced.length;
  byId('map-note').textContent = network.box === null ? 'This file has no coordinates, so there is nothing to draw. Pick a part from the Show menu.'
    : `${lost ? `${count(lost, 'part')} of this model ${lost === 1 ? 'has' : 'have'} no place on the map: pick ${lost === 1 ? 'it' : 'them'} from the Show menu. ` : ''}${tap()} a part to see its numbers.`;
}

/** The row under the map that picks a time, the line that says what the map shows, and the legend of that. */
function showTime(paint: Paint | null): void {
  const done = doneNow();
  showColours(paint);
  const on = done !== null && done.output.periods > 1;
  show('map-when', on);
  show('map-now', done !== null);
  if (!done) return;
  const { output, extremes } = done;
  const period = periodNow();
  let words = on ? 'The whole run: the worst of every part, not all at the same time.' : 'The run is one moment, so there are no times to pick.';
  if (period !== null) {
    const pressures = output.nodes.flatMap(({ id, type }, i) => (type === 'junction' ? [{ id, value: output.value('node', i, 'pressure', period) }] : []));
    const low = pressures.filter(({ value }) => value < limitNow()).length;
    const least = pressures.find(({ value }) => value === extremes.lowestPressure[period]);
    words = `${at(output.time(period))}: ${low ? `${numeral(low, 0)} of ${count(pressures.length, 'junction')} ${low === 1 ? 'is' : 'are'} below ${limitText()}` : `no junction is below ${limitText()}`}${least ? `; the lowest is ${least.id} with ${amount(least.value, unitOf('pressure', output))}` : ''}.`;
  }
  byId('map-now').textContent = words;
  if (!on) return;
  const slider = byId<HTMLInputElement>('map-time');
  slider.max = String(output.periods - 1);
  slider.value = String(Math.min(shownTime, output.periods - 1));
  slider.setAttribute('aria-valuetext', words);
  show('map-whole', period !== null);
}

/** Moves the map and the chart to another time of the run. Nothing but the colours and the numbers is drawn anew. */
function setTime(period: number): void {
  const first = !timed;
  [shownTime, timed] = [period, true];
  const paint = paintNow();
  if (map && paint) map.paint(paint);
  showTime(paint);
  showNow();
  markChart();
  if (first) point(cursor);
}

function stopPlaying(): void {
  clearInterval(playing);
  playing = 0;
  byId('map-play').textContent = 'Play';
}

function play(): void {
  const done = doneNow();
  if (playing || !done) {
    stopPlaying();
    return;
  }
  const last = done.output.periods - 1;
  if (last < 1) return;
  const from = shownTime >= last ? 0 : shownTime;
  // By the clock, so that a large model that draws slowly leaves times out and does not take longer. The whole run
  // takes a quarter of a minute at most, and a short one is not over before anybody saw it.
  const each = Math.min(Math.max(last * 150, 6000), 15000) / last;
  const began = performance.now();
  setTime(from);
  byId('map-play').textContent = 'Pause';
  playing = window.setInterval(() => {
    const period = Math.min(from + Math.floor((performance.now() - began) / each), last);
    if (period !== shownTime) setTime(period);
    if (period >= last) stopPlaying();
  }, 50);
}

function watchTime(): void {
  byId('map-time').addEventListener('input', (event) => {
    stopPlaying();
    setTime(Number((event.currentTarget as HTMLInputElement).value));
  });
  byId('map-play').addEventListener('click', play);
  byId('map-whole').addEventListener('click', () => {
    stopPlaying();
    timed = false;
    showMap();
    showNow();
    markChart();
    point(cursor);
    byId('map-play').focus();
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
function fitAll(): void {
  whole = true;
  showMap();
}

/** Brings a part into view when it is not on the map as it is shown. */
function reveal({ kind, id }: Ref): void {
  if (!view || !project) return;
  const { nodes, links } = project.network;
  const place = kind === 'node' ? nodes.find((one) => one.id === id)?.at : links.find((one) => one.id === id)?.path[0];
  if (!place) return;
  const [dx, dy] = [(place.x - view.x) * view.scale, (place.y - view.y) * view.scale];
  if (Math.abs(dx) < mapSize.width / 2 - 20 && Math.abs(dy) < mapSize.height / 2 - 20) return;
  view = { ...view, x: place.x, y: place.y };
  whole = false;
}

function select(ref: Ref | null, visible = false): void {
  selected = ref && project?.kinds[ref.kind].has(ref.id) ? ref : null;
  cursor = -1;
  if (selected && visible) reveal(selected);
  showParts();
}

let drawing = 0;
function drawSoon(): void {
  cancelAnimationFrame(drawing);
  drawing = requestAnimationFrame(showMap);
}

function watchMap(): void {
  const box = byId('map');
  const down = new Map<number, { x: number; y: number }>();
  type Gesture = { type: 'pan'; view: View } | { type: 'pinch'; apart: number; scale: number };
  let gesture: (Gesture & { x: number; y: number; moved: boolean }) | null = null;
  const apartOf = (): number => {
    const [a, b] = [...down.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 1;
  };
  box.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !map || !view) return;
    down.set(event.pointerId, { x: event.clientX, y: event.clientY });
    box.setPointerCapture(event.pointerId);
    const start = { x: event.clientX, y: event.clientY };
    gesture = down.size === 2 ? { ...start, type: 'pinch', apart: apartOf(), scale: view.scale, moved: true } : { ...start, type: 'pan', view, moved: false };
  });
  box.addEventListener('pointermove', (event) => {
    if (!view || !gesture || !down.has(event.pointerId)) return;
    down.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (gesture.type === 'pinch') {
      if (down.size < 2) return;
      const [a, b] = [...down.values()] as [{ x: number; y: number }, { x: number; y: number }];
      zoom((gesture.scale * apartOf()) / gesture.apart / view.scale, (a.x + b.x) / 2, (a.y + b.y) / 2);
      return;
    }
    const [dx, dy] = [event.clientX - gesture.x, event.clientY - gesture.y];
    if (!gesture.moved && Math.hypot(dx, dy) < (event.pointerType === 'mouse' ? 4 : 9)) return;
    gesture.moved = true;
    box.classList.add('is-moving');
    view = { ...gesture.view, x: gesture.view.x - dx / view.scale, y: gesture.view.y + dy / view.scale };
    whole = false;
    drawSoon();
  });
  const end = (event: PointerEvent): void => {
    if (!down.delete(event.pointerId)) return;
    const ended = gesture;
    if (ended?.type === 'pinch' && down.size > 0) return;
    gesture = null;
    box.classList.remove('is-moving');
    if (ended && !ended.moved && event.type !== 'pointercancel' && map) select(map.pick(event.clientX, event.clientY));
  };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
  // A wheel scrolls the page, as everywhere. With Ctrl, or as a pinch on a touchpad, it zooms the map. On the desk
  // there is no page to scroll, and a wheel over the map can only mean the map.
  box.addEventListener('wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey && !wide.matches) return;
    event.preventDefault();
    zoom(Math.exp(-event.deltaY / 240), event.clientX, event.clientY);
  }, { passive: false });
  box.addEventListener('keydown', (event) => {
    if (!map || !view || event.ctrlKey || event.metaKey || event.altKey) return;
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
    if (arrow) {
      event.preventDefault();
      keyed = true;
      const far = (event.shiftKey ? 80 : 16) / view.scale;
      cross = { x: (cross ?? view).x + (arrow[0] as number) * far, y: (cross ?? view).y + (arrow[1] as number) * far };
      // The map follows a cross that walks off it.
      if (Math.abs(cross.x - view.x) * view.scale > mapSize.width / 2 - 24 || Math.abs(cross.y - view.y) * view.scale > mapSize.height / 2 - 24) {
        view = { ...view, x: cross.x, y: cross.y };
        whole = false;
      }
      drawSoon();
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      keyed = true;
      cross ??= { x: view.x, y: view.y };
      const { clientX, clientY } = map.screen(cross);
      select(map.pick(clientX, clientY));
    } else if (event.key === 'Escape') {
      event.preventDefault();
      select(null);
    } else if (event.key === '+' || event.key === '=') zoom(ZOOM);
    else if (event.key === '-') zoom(1 / ZOOM);
    else if (event.key === '0') fitAll();
  });
  box.addEventListener('focus', () => {
    keyed = box.matches(':focus-visible');
    drawSoon();
  });
  box.addEventListener('blur', () => {
    keyed = false;
    drawSoon();
  });
  byId('zoom-in').addEventListener('click', () => zoom(ZOOM));
  byId('zoom-out').addEventListener('click', () => zoom(1 / ZOOM));
  byId('zoom-fit').addEventListener('click', fitAll);
}

// ---------------------------------------------------------------- the picked part

const titleOf = ({ kind, id }: Ref): string => {
  const what = kind === 'node' ? project?.kinds.node.get(id) : project?.kinds.link.get(id);
  return `${what ? KINDS[what] : 'Part'} ${id}`;
};

/** The menu of every part. That of a large model leaves out its junctions and pipes; the map and the table have them all. */
function fillFind(): void {
  if (!project) return;
  const { node, link } = project.kinds;
  const all = node.size + link.size <= MENU;
  const group = (label: string, kind: Themed, what: NodeKind | LinkKind): HTMLOptGroupElement | null => {
    const names = all || (what !== 'junction' && what !== 'pipe') ? [...project?.kinds[kind].entries() ?? []].filter(([, own]) => own === what).slice(0, MENU) : [];
    return names.length ? h('optgroup', { label }, ...names.map(([id]) => h('option', { value: `${kind}:${id}` }, id))) : null;
  };
  byId('find').replaceChildren(...[
    h('option', { value: '' }, 'The whole model'),
    group('Junctions', 'node', 'junction'), group('Reservoirs', 'node', 'reservoir'), group('Tanks', 'node', 'tank'),
    group('Pipes', 'link', 'pipe'), group('Pumps', 'link', 'pump'), group('Valves', 'link', 'valve'),
  ].filter((part) => part !== null));
}

/** What the run made of a part. */
function runFacts({ output, summary, extremes, indexOf }: Done, ref: Ref | null): Fact[] {
  const timedRun = output.periods > 1;
  const when = (seconds: number): string => (timedRun ? ` at ${timeText(seconds)}` : '');
  if (!ref) {
    const used = summary.totalDemand;
    const most = used.reduce((best, value, i) => (value > (used[best] as number) ? i : best), 0);
    const cost = output.energy.pumps.reduce((sum, { costPerDay }) => sum + costPerDay, 0) + output.energy.demandCharge;
    return [
      ...(timedRun ? [['Report times', `${numeral(output.periods, 0)}, every ${timeText(output.reportStep)}`] as const] : []),
      [timedRun ? 'Highest demand' : 'Demand', `${amount(used[most] ?? 0, unitOf('demand', output))}${when(output.time(most))}`],
      ...(output.energy.pumps.length ? [['Power for the pumps', `${amount(output.energy.pumps.reduce((sum, { averageKw, percentOnline }) => sum + averageKw * (percentOnline / 100), 0), 'kW')} on average`] as const] : []),
      ...(cost > 0 ? [['Cost of the pumps', `${short(cost)} a day, at the prices of the file`] as const] : []),
    ];
  }
  const index = indexOf[ref.kind].get(ref.id);
  if (index === undefined) return [];
  if (ref.kind === 'node') {
    const type = output.nodes[index]?.type ?? 'junction';
    const [pressure, head, demand] = (['pressure', 'head', 'demand'] as const).map((variable) => rangeOf(output, extremes, 'node', index, variable)) as [ReturnType<typeof rangeOf>, ReturnType<typeof rangeOf>, ReturnType<typeof rangeOf>];
    const ends = (name: string, { low, high, lowTime, highTime }: typeof head, variable: Variable): Fact[] => (timedRun && low !== high
      ? [[`Lowest ${name}`, `${amount(low, unitOf(variable, output))}${when(lowTime)}`], [`Highest ${name}`, `${amount(high, unitOf(variable, output))}${when(highTime)}`]]
      : [[`${name.charAt(0).toUpperCase()}${name.slice(1)}`, amount(low, unitOf(variable, output))]]);
    if (type === 'junction') return [...ends('pressure', pressure, 'pressure'), ...ends('head', head, 'head'), ...ends('demand', demand, 'demand')];
    const tank = type === 'tank' ? summary.tanks.find(({ id }) => id === ref.id) : undefined;
    // What EPANET calls the demand of a tank or a reservoir is the water that flows into it.
    const flows: Fact[] = [
      ...(demand.high > STILL ? [['Highest flow in', `${amount(demand.high, unitOf('flow', output))}${when(demand.highTime)}`] as const] : []),
      ...(demand.low < -STILL ? [['Highest flow out', `${amount(-demand.low, unitOf('flow', output))}${when(demand.lowTime)}`] as const] : []),
    ];
    return [...(tank ? ends('level', { low: tank.minLevel.value, lowTime: tank.minLevel.time, high: tank.maxLevel.value, highTime: tank.maxLevel.time }, 'level') : []), ...ends('head', head, 'head'), ...flows];
  }
  const link = output.links[index];
  if (!link) return [];
  const [flow, velocity, loss] = (['flow', 'velocity', 'headloss'] as const).map((variable) => rangeOf(output, extremes, 'link', index, variable)) as [ReturnType<typeof rangeOf>, ReturnType<typeof rangeOf>, ReturnType<typeof rangeOf>];
  const peak = (name: string, range: typeof flow, unit: string): Fact => [name, `${amount(Math.abs(farthest(range)), unit)}${when(Math.abs(range.low) > Math.abs(range.high) ? range.lowTime : range.highTime)}`];
  const most = timedRun ? 'Highest ' : '';
  const word = (name: string): string => (most ? `${most}${name}` : `${name.charAt(0).toUpperCase()}${name.slice(1)}`);
  const lossUnit = unitOf('headloss', { ...output, linkType: link.type });
  const closed = output.series('link', index, 'status').reduce((sum, status) => sum + Number(status <= 2), 0);
  const energy = output.energy.pumps.find((pump) => pump.link === index);
  const [from, to] = [output.nodes[link.from]?.id ?? '', output.nodes[link.to]?.id ?? ''];
  return [
    peak(word('flow'), flow, unitOf('flow', output)),
    ...(flow.low < -STILL ? [['Which way', flow.high > STILL ? `both: from ${from} to ${to}, and back` : `from ${to} to ${from}`] as const] : []),
    ...(link.type === 'pump' ? [] : [peak(word('velocity'), velocity, unitOf('velocity', output))]),
    peak(word(link.type === 'pump' ? 'head added' : 'head loss'), loss, lossUnit),
    ...(closed ? [['Closed', closed === output.periods ? (timedRun ? 'the whole run' : 'yes') : `at ${numeral(closed, 0)} of ${numeral(output.periods, 0)} report times`] as const] : []),
    ...(energy ? [['In use', `${numeral(energy.percentOnline, 0)}% of the time`] as const, ['Power', `${amount(energy.averageKw, 'kW')} on average, ${amount(energy.peakKw, 'kW')} at most`] as const] : []),
    ...(energy && energy.costPerDay > 0 ? [['Cost', `${short(energy.costPerDay)} a day, at the prices of the file`] as const] : []),
  ];
}

const listed = (facts: readonly Fact[]): HTMLElement[] => facts.map(([name, value]) => h('div', null, h('dt', null, name), h('dd', null, value)));

/** What the picked part does at the time that the map shows. */
function nowFact(): Fact | null {
  const done = doneNow();
  const period = periodNow();
  if (!done || period === null || !selected) return null;
  const { output, indexOf } = done;
  const index = indexOf[selected.kind].get(selected.id);
  if (index === undefined) return null;
  const name = `At ${timeText(output.time(period))}`;
  if (selected.kind === 'node') {
    const { type, elevation } = output.nodes[index] as Output['nodes'][number];
    const [pressure, head, demand] = (['pressure', 'head', 'demand'] as const).map((variable) => output.value('node', index, variable, period)) as [number, number, number];
    if (type === 'junction') return [name, `${amount(pressure, unitOf('pressure', output))}, head ${amount(head, unitOf('head', output))}, demand ${amount(demand, unitOf('demand', output))}`];
    return [name, `${type === 'tank' ? `level ${amount(head - elevation, unitOf('level', output))}, ` : ''}${amount(Math.abs(demand), unitOf('flow', output))} ${demand < 0 ? 'out' : 'in'}`];
  }
  const status = output.value('link', index, 'status', period);
  if (status <= 2) return [name, LINK_STATUS[status] ?? 'closed'];
  const { type } = output.links[index] as Output['links'][number];
  return [name, `${amount(Math.abs(output.value('link', index, 'flow', period)), unitOf('flow', output))}${type === 'pump' ? '' : `, ${amount(Math.abs(output.value('link', index, 'velocity', period)), unitOf('velocity', output))}`}`];
}

/** The first line of the numbers of the run, which changes with the time. */
function showNow(): void {
  const list = byId('run-facts');
  list.querySelector('.is-now')?.remove();
  const fact = nowFact();
  if (fact) list.prepend(h('div', { class: 'is-now' }, h('dt', null, fact[0]), h('dd', null, fact[1])));
}

function showPanel(): void {
  if (!project) return;
  const { model } = project;
  const done = doneNow();
  byId('props-title').textContent = selected ? titleOf(selected) : 'The model';
  byId('props-lead').textContent = selected ? '' : model.title.map((line) => line.trim()).filter(Boolean).slice(0, 3).join('\n');
  byId('model-facts').replaceChildren(...listed(selected ? factsOf(model, selected) : wholeOf(model)));
  const facts = done ? runFacts(done, selected) : [];
  byId('run-facts').replaceChildren(...listed(facts));
  show('props-run', facts.length > 0);
  showNow();
  const menu = byId<HTMLSelectElement>('find');
  const value = selected ? `${selected.kind}:${selected.id}` : '';
  // A part of a large model that the menu left out gets its line when it is picked on the map.
  if (selected && ![...menu.options].some((option) => option.value === value)) menu.append(h('option', { value }, selected.id));
  menu.value = value;
  showPressed();
}

/** The names in the lists show which one is picked. */
function showPressed(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('.pick')) {
    const on = selected !== null && button.dataset['kind'] === selected.kind && button.dataset['id'] === selected.id;
    button.setAttribute('aria-pressed', String(on));
    button.closest('tr')?.classList.toggle('is-chosen', on);
  }
}

// ---------------------------------------------------------------- one part through the run

function stripsOf({ output, summary, extremes, indexOf }: Done, ref: Ref | null): { strips: Strip[]; note: string } {
  const line = (name: string, values: ArrayLike<number>, look: Line['look'] = 'line', tone: Line['tone'] = 'ink'): Line => ({ name, values, look, tone });
  const [pressure, head, demand, flow, velocity] = (['pressure', 'head', 'demand', 'flow', 'velocity'] as const).map((variable) => unitOf(variable, output)) as [string, string, string, string, string];
  const enough = { value: limitNow(), label: limitText() };
  const index = ref ? indexOf[ref.kind].get(ref.id) : undefined;
  if (!ref || index === undefined) {
    return {
      strips: [
        { title: `Lowest pressure (${pressure})`, lines: [line('lowest pressure', extremes.lowestPressure, 'line', 'second')], level: enough },
        { title: `Demand (${demand})`, lines: [line('demand', summary.totalDemand, 'area', 'water')] },
      ],
      note: 'The lowest pressure of any junction, and the demand of all of them. Pick a part to see its own numbers.',
    };
  }
  if (ref.kind === 'node') {
    const { type, elevation } = output.nodes[index] as Output['nodes'][number];
    const heads = output.series('node', index, 'head');
    const own = output.series('node', index, 'demand');
    const headStrip: Strip = { title: `Head (${head})`, close: true, lines: [line('head', heads)] };
    if (type === 'junction') return { strips: [{ title: `Pressure (${pressure})`, lines: [line('pressure', output.series('node', index, 'pressure'), 'line', 'second')], level: enough }, headStrip, { title: `Demand (${demand})`, lines: [line('demand', own, 'area', 'water')] }], note: '' };
    return {
      strips: [...(type === 'tank' ? [{ title: `Water level (${head})`, lines: [line('water level', heads.map((value) => value - elevation), 'area', 'water')] }] : []), headStrip, { title: `Flow in (${flow})`, lines: [line('flow in', own)] }],
      note: own.some((value) => value < -STILL) ? `Below 0 the water flows out of the ${type}.` : '',
    };
  }
  const { type, from, to } = output.links[index] as Output['links'][number];
  const flows = output.series('link', index, 'flow');
  const losses = output.series('link', index, 'headloss');
  const unit = unitOf('headloss', { ...output, linkType: type });
  return {
    strips: [
      { title: `Flow (${flow})`, lines: [line('flow', flows)] },
      ...(type === 'pump' ? [] : [{ title: `Velocity (${velocity})`, lines: [line('velocity', output.series('link', index, 'velocity').map(Math.abs), 'line', 'second')] }]),
      type === 'pump' ? { title: `Head added (${unit})`, lines: [line('head added', losses.map((value) => (value === 0 ? 0 : -value)))] } : { title: `Head loss (${unit})`, lines: [line('head loss', isPipe(type) ? losses.map(Math.abs) : losses)] },
    ],
    note: flows.some((value) => value < -STILL) ? `Below 0 the water runs from ${output.nodes[to]?.id} to ${output.nodes[from]?.id}.` : '',
  };
}

function showChart(): void {
  const done = doneNow();
  if (!done) return;
  const { strips: own, note } = stripsOf(done, selected);
  strips = own;
  byId('chart-title').textContent = selected ? `${titleOf(selected)} through the run` : 'The whole network through the run';
  byId('chart-note').textContent = note;
  drawChart();
}

function drawChart(): void {
  const done = doneNow();
  const box = byId('chart');
  if (!done) return;
  // A tab that is not open has no picture: it is drawn when the tab opens.
  if (box.clientWidth === 0) {
    chart = null;
    box.replaceChildren();
    return;
  }
  const { output } = done;
  if (output.periods < 2) {
    chart = null;
    box.replaceChildren(h('p', { class: 'hint' }, 'The run has one report time, so there is nothing to draw through time. The numbers are beside the map and in the table.'));
    byId('reading').textContent = '';
    return;
  }
  const width = Math.max(Math.floor(box.clientWidth), 260);
  const focused = box.contains(document.activeElement);
  const tall = strips.length * (innerWidth >= 700 ? 130 : 110) + 30;
  chart = draw({
    strips, periods: output.periods, time: (period) => output.time(period), number: (value) => digits(value, 4),
    label: `${byId('chart-title').textContent}: ${strips.map(({ title }) => title).join(', ')} at every report time.`,
  }, width, wide.matches ? Math.max(Math.floor(box.clientHeight), 130) : tall);
  box.replaceChildren(chart.svg);
  if (focused) chart.svg.focus();
  point(cursor);
  markChart();
}

/** The dotted line in the chart: the time of the map, while it shows one. */
function markChart(): void {
  chart?.mark(periodNow() ?? -1);
}

function point(period: number): void {
  const done = doneNow();
  cursor = period;
  if (!done || !chart) return;
  chart.point(period);
  byId('reading').textContent = period < 0
    ? `${touch.matches ? 'Touch' : 'Move over'} the chart to read a value. A ${touch.matches ? 'tap' : 'click'} shows that time on the map${timed ? ', where the dotted line is' : ''}.`
    : `${at(done.output.time(period))}: ${strips.flatMap(({ title, lines }) => lines.map(({ name, values }) => `${name} ${short(values[period] as number)} ${/\(([^)]+)\)/.exec(title)?.[1] ?? ''}`)).join(', ')}`;
}

function watchChart(): void {
  const box = byId('chart');
  const follow = (event: PointerEvent): void => {
    if (chart) point(chart.indexAt(event.clientX));
  };
  box.addEventListener('pointermove', follow);
  box.addEventListener('pointerdown', follow);
  box.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'mouse') point(-1);
  });
  box.addEventListener('click', (event) => {
    if (!chart) return;
    stopPlaying();
    setTime(chart.indexAt(event.clientX));
  });
  box.addEventListener('keydown', (event) => {
    const done = doneNow();
    if (!done || !chart) return;
    if (cursor >= 0 && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      stopPlaying();
      setTime(cursor);
      return;
    }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape'].includes(event.key)) return;
    event.preventDefault();
    const last = done.output.periods - 1;
    const jump = event.shiftKey ? 10 : 1;
    point(event.key === 'Escape' ? -1 : event.key === 'Home' ? 0 : event.key === 'End' ? last : Math.min(Math.max((cursor < 0 ? 0 : cursor) + (event.key === 'ArrowLeft' ? -jump : jump), 0), last));
  });
}

// ---------------------------------------------------------------- the report

/** EPANET's report on the page, once somebody wants to read it: it can be many megabytes. */
function fillReport(): void {
  const report = byId('report');
  if (!byId<HTMLDetailsElement>('report-part').open || !outcome || report.textContent !== '') return;
  const text = outcome.result.report;
  report.textContent = text.length > 3e6 ? `${text.slice(0, 3e6)}\n\n… The rest is in the file you can download.` : text;
}

function download(name: string, parts: BlobPart[], type: string): void {
  const address = URL.createObjectURL(new Blob(parts, { type }));
  const link = h('a', { href: address, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(address), 60_000);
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
byId('run').addEventListener('click', () => void run(true));
byId('stop').addEventListener('click', () => runner?.abort(new DOMException('Stopped', 'AbortError')));
byId('find').addEventListener('change', (event) => {
  const [kind, ...rest] = (event.currentTarget as HTMLSelectElement).value.split(':');
  select(kind === 'node' || kind === 'link' ? { kind, id: rest.join(':') } : null, true);
});
document.addEventListener('click', (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>('.pick');
  if (!button) return;
  drawer?.showMap();
  // A second press lets go of it.
  select(button.getAttribute('aria-pressed') === 'true' ? null : { kind: button.dataset['kind'] as Themed, id: button.dataset['id'] ?? '' }, true);
});
byId('save-report').addEventListener('click', () => {
  if (outcome && project) download(`${baseOf(project.name)}.rpt`, [outcome.result.report], 'text/plain');
});
byId('save-results').addEventListener('click', () => {
  if (outcome?.result.output && project) download(`${baseOf(project.name)}.out`, [outcome.result.output], 'application/octet-stream');
});
byId<HTMLDetailsElement>('report-part').addEventListener('toggle', fillReport);
sheet = watchSheet({
  run: doneNow,
  selected: () => selected,
  select: (ref) => {
    drawer?.showMap();
    select(ref, true);
  },
});
watchLimit();
watchColours();
watchMap();
watchTime();
watchChart();
drawer = watchDrawer(wide, (pane) => {
  // The tab is the button that opens the table, and the report.
  if (pane === 'table') sheet?.open();
  if (pane === 'report' && outcome) {
    byId<HTMLDetailsElement>('report-part').open = true;
    fillReport();
  }
});

const PICTURES = ['map', 'chart'] as const;
let widths = '';
let redraw = 0;
let desk = wide.matches;
/** From the desk to the page with everything one under the other, or back: the drawer and every picture anew. */
function laidOut(): void {
  if (desk === wide.matches) return;
  desk = wide.matches;
  mapSize = { width: 0, height: 0 };
  widths = '';
  drawer?.show();
  showMap();
  drawChart();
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
  });
});
for (const id of PICTURES) resized.observe(byId(id));
wide.addEventListener('change', laidOut);

useExample(false);
