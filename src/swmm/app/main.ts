// Runs a SWMM model in the page and shows where the water went: the worst first, on a map and through time.
import { key, looksLikeModel, parseModel } from '../../compare/model';
import type { Model } from '../../compare/model';
import { count, list } from '../../compare/words';
import { byId, h } from '../../shared/dom';
import { digits, numeral } from '../../shared/numbers';
import { CRASHED } from '../engine/result';
import { runModel } from '../engine/run';
import type { RunResult } from '../engine/run';
import { OutputError, readOutput } from '../results/read';
import type { Output } from '../results/read';
import { readReport } from '../results/report';
import type { Report } from '../results/report';
import { summarize } from '../results/summary';
import type { Summary } from '../results/summary';
import type { FlowUnit } from '../results/units';
import { draw } from './chart';
import type { Drawn, Line, Strip } from './chart';
import { EXAMPLE, EXAMPLE_NAME } from './example';
import { drawMap, heightFor, wholeOf } from './map';
import type { DrawnMap, Marks, Picked, View } from './map';
import { filesOf, networkOf } from './network';
import type { Network } from './network';

type Kind = 'node' | 'link' | 'subcatchment';
type Chosen = { kind: 'system' } | { kind: Kind; index: number };

interface Loaded {
  name: string;
  text: string;
  model: Model;
  network: Network;
  /** The other files that came with the model, by name. */
  files: Map<string, Uint8Array>;
  example: boolean;
}
interface Done {
  result: RunResult;
  report: Report;
  output: Output;
  summary: Summary;
  marks: Marks;
  indexOf: Record<Kind, Map<string, number>>;
}

const FLOW: Record<FlowUnit, string> = { CFS: 'cfs', GPM: 'gpm', MGD: 'MGD', CMS: 'm³/s', LPS: 'L/s', MLD: 'ML/d' };
/** More rows than this in a list, or names in the menu, help nobody. */
const ROWS = 10;
const NAMES = 3000;
const ZOOM = 1.6;
const CLOSEST = 60;

let loaded: Loaded | null = null;
let done: Done | null = null;
let chosen: Chosen = { kind: 'system' };
let view: View = { x: 0, y: 0, zoom: 1 };
let stopper: AbortController | null = null;
let map: DrawnMap | null = null;
let chart: Drawn | null = null;
let strips: Strip[] = [];
let cursor = -1;
const wide = matchMedia('(min-width: 960px)');
const touch = matchMedia('(pointer: coarse)');

// ---------------------------------------------------------------- words and numbers

const unitsOf = ({ flowUnits, metric }: Output) => ({
  flow: FLOW[flowUnits], depth: metric ? 'm' : 'ft', volume: metric ? 'm³' : 'ft³', rain: metric ? 'mm' : 'in', speed: metric ? 'm/s' : 'ft/s',
});
const amount = (value: number, unit: string): string => `${digits(value, 3)} ${unit}`;
const percent = (share: number): string => `${numeral(share * 100, 0)}%`;
/** With a real minus sign, and never a minus before a zero. */
const signed = (value: number, decimals: number): string => numeral(Math.abs(value), decimals).replace(/^(?=.*[1-9])/, value < 0 ? '−' : '');
function span(hours: number): string {
  const minutes = hours * 60;
  if (minutes < 1) return 'under a minute';
  return minutes < 90 ? `${numeral(minutes, 0)} min` : `${numeral(hours, 1)} h`;
}
const moment = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const byName = <T extends { id: string }>(rows: readonly T[] | null): Map<string, T> => new Map((rows ?? []).map((row) => [key(row.id), row]));
const show = (id: string, on: boolean): void => {
  byId(id).hidden = !on;
};

// ---------------------------------------------------------------- the files

function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** The files a model names and did not get. */
const missingOf = ({ model, files }: Loaded): string[] => {
  const have = new Set([...files.keys()].map(key));
  return filesOf(model).filter((name) => !have.has(key(name)));
};

async function load(chosenFiles: Iterable<File>): Promise<void> {
  const files = [...chosenFiles];
  if (files.length === 0) return;
  byId('problem').textContent = '';
  const read = await Promise.all(files.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })));
  // The model is the first file that reads as one. A file named .inp is tried before the others.
  const order = [...read].sort((a, b) => Number(/\.inp$/i.test(b.name)) - Number(/\.inp$/i.test(a.name)));
  const found = order.map((file) => {
    if (file.bytes.length > 200e6) return null;
    const text = decode(file.bytes);
    const model = parseModel(text);
    return looksLikeModel(model) ? { file, text, model } : null;
  }).find((candidate) => candidate !== null);
  const others = read.filter((file) => file !== found?.file);
  if (found) {
    loaded = { name: found.file.name, text: found.text, model: found.model, network: networkOf(found.model), files: new Map(others.map(({ name, bytes }) => [name, bytes])), example: false };
    const models = others.filter(({ name }) => /\.inp$/i.test(name));
    if (models.length) byId('problem').textContent = `One model at a time: this is ${found.file.name}. ${list(models.map(({ name }) => name))} went along as data.`;
  } else if (loaded && !loaded.example) {
    // More files for the model that is already here.
    for (const { name, bytes } of others) loaded.files.set(name, bytes);
  } else {
    byId('problem').textContent = `${files.length === 1 ? `${files[0]?.name} is not` : 'None of these is'} a SWMM model. The page needs an .inp file, with [OPTIONS], [JUNCTIONS] and the rest.`;
    return;
  }
  await run(true);
}

function useExample(focus: boolean): Promise<void> {
  loaded = { name: EXAMPLE_NAME, text: EXAMPLE, model: parseModel(EXAMPLE), network: networkOf(parseModel(EXAMPLE)), files: new Map(), example: true };
  byId('problem').textContent = '';
  return run(focus);
}

function clear(): void {
  stopper?.abort();
  stopper = null;
  loaded = null;
  done = null;
  for (const id of ['running', 'work', 'save']) show(id, false);
  for (const id of ['problem', 'needs', 'loaded', 'more']) byId(id).textContent = '';
  byId('warnings').replaceChildren();
  byId('verdict').textContent = 'No model yet';
  byId('more').textContent = 'Drop one in, or use the example to see what comes out.';
  byId('verdict').focus();
}

// ---------------------------------------------------------------- the run

async function run(focus: boolean): Promise<void> {
  if (!loaded) return;
  stopper?.abort();
  const mine = new AbortController();
  stopper = mine;
  done = null;
  const model = loaded;
  const needs = missingOf(model);
  byId('loaded').textContent = `Model: ${[model.name, ...model.files.keys()].join(', ')}`;
  byId('needs').textContent = needs.length ? `This model reads ${list(needs)}, which ${needs.length === 1 ? 'is' : 'are'} not here. Drop ${needs.length === 1 ? 'it' : 'them'} in as well.` : '';
  for (const id of ['work', 'save']) show(id, false);
  show('running', true);
  const bar = byId<HTMLProgressElement>('progress');
  bar.value = 0;
  byId('stage').textContent = 'SWMM is running';
  byId('verdict').textContent = `Running ${model.name.replace(/ \(example\)$/, '')}`;
  byId('more').textContent = '';
  byId('warnings').replaceChildren();
  let result: RunResult;
  try {
    result = await runModel(model.text, {
      files: model.files,
      saveAll: true,
      signal: mine.signal,
      onProgress: (share) => {
        if (stopper !== mine) return;
        bar.value = share;
        byId('stage').textContent = `SWMM is running: ${percent(share)}`;
      },
    });
  } catch {
    // Stopped. A newer run may have taken over, and then the page is its to fill.
    if (stopper !== mine) return;
    stopper = null;
    show('running', false);
    byId('verdict').textContent = 'Stopped';
    byId('more').textContent = 'The run was stopped before SWMM finished. Drop the model in again to run it.';
    byId('verdict').focus();
    return;
  }
  if (stopper !== mine) return;
  stopper = null;
  show('running', false);
  finish(model, result);
  if (focus) byId('verdict').focus();
}

function finish(model: Loaded, result: RunResult): void {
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
  const notes: HTMLElement[] = [
    ...errorsOf(result.report).slice(0, 8).map((text) => h('li', { class: 'is-error' }, text)),
    ...(model.example ? [h('li', { class: 'is-note' }, 'Maple Court is invented. Its sewers were sized for a smaller storm, so it floods on purpose.')] : []),
    ...report.warnings.slice(0, 5).map((text) => h('li', null, text)),
    ...(report.warnings.length > 5 ? [h('li', null, `And ${count(report.warnings.length - 5, 'more warning')} in SWMM’s report.`)] : []),
  ];
  byId('warnings').replaceChildren(...notes);
  byId<HTMLDetailsElement>('report-part').open = false;
  byId('report').textContent = '';
  show('save', true);
  byId<HTMLButtonElement>('save-results').disabled = !result.output;

  if (!output) {
    done = null;
    stash = { model, result };
    show('work', false);
    const crashed = result.code === CRASHED;
    byId('verdict').textContent = result.ok ? 'SWMM ran, but there is nothing to show' : crashed ? 'The SWMM engine gave up' : 'SWMM stopped at an error';
    byId('more').textContent = result.ok ? trouble : crashed ? lastLineOf(result.report) : report.errors.length ? 'SWMM says what is wrong, and its whole report is just below.' : lastLineOf(result.report);
    return;
  }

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
  done = { result, report, output, summary, marks: { flooded, full }, indexOf };
  stash = { model, result };
  chosen = { kind: 'system' };
  view = wholeOf(model.network);
  cursor = -1;
  show('work', true);
  showVerdict(done);
  showTiles(done);
  showWorst(done);
  fillPick(done);
  showMap();
  showChosen();
}

/** What a download needs, also of a run that failed. */
let stash: { model: Loaded; result: RunResult } | null = null;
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

// ---------------------------------------------------------------- what came out

function showVerdict({ result, report, output, marks }: Done): void {
  const floods = marks.flooded.size;
  const conduits = output.links.filter(({ type }) => type === 'conduit').length;
  byId('verdict').textContent = floods ? `${count(floods, 'node')} ${floods === 1 ? 'floods' : 'flood'}` : 'Nothing floods';
  const pipes = conduits ? `${marks.full.size === 0 ? 'No pipe ran' : `${numeral(marks.full.size, 0)} of ${count(conduits, 'pipe')} ran`} full. ` : '';
  const warned = report.warnings.length ? ` It has ${count(report.warnings.length, 'warning')}.` : '';
  byId('more').textContent = `${pipes}SWMM took ${digits(result.seconds, 2)} s.${warned}`;
}

function showTiles({ report, output, summary, marks }: Done): void {
  const unit = unitsOf(output);
  const floodVolume = report.nodeFlooding ? report.nodeFlooding.reduce((sum, { floodVolume: volume }) => sum + volume, 0) : summary.system.floodVolume;
  const conduits = output.links.filter(({ type }) => type === 'conduit').length;
  const longest = report.conduitSurcharge?.reduce<{ id: string; hoursBothEnds: number } | null>((worst, row) => (row.hoursBothEnds > (worst?.hoursBothEnds ?? 0) ? row : worst), null);
  const outfalls = report.outfallLoading;
  const peakOut = outfalls?.length ? Math.max(...outfalls.map(({ maxFlow }) => maxFlow)) : summary.system.outfallFlow.value;
  const volumeOut = outfalls?.length ? outfalls.reduce((sum, { volume }) => sum + volume, 0) : summary.system.outfallVolume;
  const errors = ([['runoff', report.continuity.runoff], ['flow routing', report.continuity.routing]] as const).filter((entry): entry is [typeof entry[0], number] => entry[1] !== null);
  const worst = errors.toSorted((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
  const other = errors.find((entry) => entry !== worst);
  const bad = worst !== undefined && Math.abs(worst[1]) > 10;
  const tile = (name: string, value: string, unitText: string, under: string, isBad = false): HTMLElement => h('div', { class: isBad ? 'tile is-bad' : 'tile' },
    h('p', { class: 'tile-name' }, name),
    // The blank is for whoever copies the number or has it read out.
    h('p', { class: 'tile-main' }, h('strong', null, value), ` ${unitText}`),
    h('p', { class: 'tile-other' }, under));
  byId('tiles').replaceChildren(
    tile('Flooding', marks.flooded.size ? digits(floodVolume, 3) : '0', unit.volume, marks.flooded.size ? `out of ${count(marks.flooded.size, 'node')}` : 'every node held'),
    tile('Pipes that ran full', numeral(marks.full.size, 0), `of ${numeral(conduits, 0)}`, longest ? `longest: ${longest.id}, ${span(longest.hoursBothEnds)}` : marks.full.size ? 'at the report times' : 'room to spare'),
    tile(outfalls && outfalls.length > 1 ? 'Largest outfall peak' : 'Peak at the outfall', digits(peakOut, 3), unit.flow, `${amount(volumeOut, unit.volume)} left in all`),
    tile('Continuity error', worst ? signed(worst[1], 1) : '–', '%', bad ? 'over 10%: don’t trust this run' : worst ? `${worst[0]}${other ? `; ${other[0]} ${signed(other[1], 1)}%` : ''}` : 'not in the report', bad),
  );
}

/** A table whose first column picks a part of the model. */
function table(id: string, heads: string[], rows: { kind: Kind; id: string; cells: string[] }[], total: number, more: string): void {
  const body = rows.map(({ kind, id: name, cells }) => h('tr', null,
    h('th', { scope: 'row' }, h('button', { class: 'pick', type: 'button', 'data-kind': kind, 'data-id': name, 'aria-pressed': 'false' }, name)),
    ...cells.map((cell) => h('td', null, cell))));
  byId(id).replaceChildren(h('thead', null, h('tr', null, ...heads.map((head, i) => h('th', { scope: 'col', class: i ? null : 'visually-hidden' }, head)))), h('tbody', null, ...body));
  byId(`${id}-more`).textContent = total > rows.length ? `And ${count(total - rows.length, 'more')} ${more}` : '';
  show(`${id}-part`, rows.length > 0);
}

function showWorst({ report, output, summary, marks }: Done): void {
  const unit = unitsOf(output);
  const floods = report.nodeFlooding
    ? report.nodeFlooding.map(({ id, floodVolume, hours }) => ({ id, volume: floodVolume, hours }))
    : summary.nodes.filter(({ floodVolume }) => floodVolume > 0).map(({ id, floodVolume, hoursFlooded }) => ({ id, volume: floodVolume, hours: hoursFlooded }));
  floods.sort((a, b) => b.volume - a.volume || b.hours - a.hours);
  table('floods', ['Node', `Volume (${unit.volume})`, 'For'], floods.slice(0, ROWS).map(({ id, volume, hours }) => ({ kind: 'node', id, cells: [digits(volume, 3), span(hours)] })), floods.length, 'in the report.');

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
  const all = total <= NAMES;
  const group = (label: string, kind: Kind, names: readonly { id: string }[], keep: (name: string, index: number) => boolean): HTMLOptGroupElement | null => {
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

// ---------------------------------------------------------------- the map

function showMap(): void {
  if (!loaded || !done) return;
  const { network } = loaded;
  const box = byId('map');
  const placed = network.box !== null && network.nodes.length + network.links.length > 0;
  show('map-part', placed);
  if (!placed) return;
  const width = Math.max(Math.floor(box.parentElement!.clientWidth - 2 * parseFloat(getComputedStyle(box.parentElement!).paddingLeft)), 240);
  const height = heightFor(network, width, wide.matches ? 520 : Math.min(420, Math.round(width * 0.9)));
  const picked: Picked | null = chosen.kind === 'system' ? null : { kind: chosen.kind, id: nameOf(done, chosen) };
  const { flooded, full } = done.marks;
  map = drawMap(network, done.marks, picked, view, width, height, `Map of the model: ${count(network.nodes.length, 'node')} and ${count(network.links.length, 'link')}. ${count(flooded.size, 'node')} flooded and ${count(full.size, 'pipe')} ran full; they are listed under Worst first.`);
  box.replaceChildren(map.svg);
  box.classList.toggle('is-close', view.zoom > 1);
  byId<HTMLButtonElement>('zoom-out').disabled = view.zoom <= 1;
  byId<HTMLButtonElement>('zoom-fit').disabled = view.zoom <= 1;
  byId<HTMLButtonElement>('zoom-in').disabled = view.zoom >= CLOSEST;
  const tap = touch.matches ? 'Tap' : 'Click';
  byId('map-note').textContent = `${tap} a node, a pipe or an area to see it through the run.${network.unplaced ? ` ${count(network.unplaced, 'part')} of the model ${network.unplaced === 1 ? 'has' : 'have'} no place on the map; the menu below has them all.` : ''}${view.zoom > 1 ? ' Drag to move the map.' : ''}`;
}

function zoom(by: number): void {
  if (!loaded) return;
  const next = Math.min(Math.max(view.zoom * by, 1), CLOSEST);
  view = next <= 1.0001 ? wholeOf(loaded.network) : { ...view, zoom: next };
  showMap();
}

function watchMap(): void {
  const box = byId('map');
  let from: { x: number; y: number; view: View; moved: boolean } | null = null;
  let waiting = false;
  box.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    from = { x: event.clientX, y: event.clientY, view, moved: false };
    if (view.zoom > 1) box.setPointerCapture(event.pointerId);
  });
  box.addEventListener('pointermove', (event) => {
    if (!from || !map || view.zoom <= 1) return;
    const [dx, dy] = [event.clientX - from.x, event.clientY - from.y];
    if (!from.moved && Math.hypot(dx, dy) < 5) return;
    from.moved = true;
    box.classList.add('is-moving');
    view = { ...from.view, x: from.view.x - dx * map.perPixel, y: from.view.y + dy * map.perPixel };
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => {
      waiting = false;
      showMap();
    });
  });
  const end = (event: PointerEvent): void => {
    const started = from;
    from = null;
    box.classList.remove('is-moving');
    if (!started || started.moved || event.type === 'pointercancel' || !map || !done) return;
    const picked = map.pick(event.clientX, event.clientY);
    const index = picked ? done.indexOf[picked.kind].get(key(picked.id)) : undefined;
    if (picked && index !== undefined) choose({ kind: picked.kind, index });
  };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
  byId('zoom-in').addEventListener('click', () => zoom(ZOOM));
  byId('zoom-out').addEventListener('click', () => zoom(1 / ZOOM));
  byId('zoom-fit').addEventListener('click', () => zoom(0));
}

// ---------------------------------------------------------------- one part through the run

const nameOf = ({ output }: Done, part: Exclude<Chosen, { kind: 'system' }>): string => (part.kind === 'node' ? output.nodes : part.kind === 'link' ? output.links : output.subcatchments)[part.index]?.id ?? '';

function choose(next: Chosen): void {
  chosen = next;
  cursor = -1;
  showMap();
  showChosen();
}

function showChosen(): void {
  if (!done) return;
  const { output, summary, report } = done;
  const unit = unitsOf(output);
  const line = (name: string, values: ArrayLike<number>, look: Line['look'] = 'line', tone: Line['tone'] = 'ink'): Line => ({ name, values, look, tone });
  let title: string;
  let facts: [string, string][];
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
  byId('chart-title').textContent = title;
  byId('facts').replaceChildren(...facts.map(([name, value]) => h('div', null, h('dt', null, name), h('dd', null, value))));
  const lines = strips.flatMap((strip) => strip.lines);
  byId('chart-legend').replaceChildren(...(lines.length > 2 ? lines.map(({ name, look, tone }) => h('li', { class: look === 'bars' ? 'is-bars' : look === 'area' && tone === 'water' ? 'is-water' : tone === 'second' ? 'is-second' : null }, name)) : []));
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
  if (!done) return;
  const box = byId('chart');
  const { output } = done;
  const width = Math.max(Math.floor(box.clientWidth), 260);
  const focused = box.contains(document.activeElement);
  chart = draw({ strips, periods: output.periods, time: (period) => output.time(period), label: `${byId('chart-title').textContent}: ${strips.map(({ title }) => title).join(' and ')} at every report time. The numbers are in SWMM’s report below.`, number: (value) => digits(value, 3) }, width, wide.matches ? 330 : 230);
  box.replaceChildren(chart.svg);
  if (focused) chart.svg.focus();
  point(cursor);
}

function point(period: number): void {
  cursor = period;
  if (!done || !chart) return;
  chart.point(period);
  byId('reading').textContent = period < 0
    ? `${touch.matches ? 'Touch' : 'Move over'} the chart to read a value.`
    : `${moment.format(done.output.time(period))}: ${strips.flatMap(({ title, lines }) => lines.map(({ name, values }) => `${name.toLowerCase()} ${digits(values[period] as number, 3)} ${/\(([^)]+)\)/.exec(title)?.[1] ?? ''}`)).join(', ')}`;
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
  box.addEventListener('keydown', (event) => {
    if (!done || !['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape'].includes(event.key)) return;
    event.preventDefault();
    const last = done.output.periods - 1;
    const step = event.shiftKey ? 10 : 1;
    point(event.key === 'Escape' ? -1 : event.key === 'Home' ? 0 : event.key === 'End' ? last : Math.min(Math.max((cursor < 0 ? 0 : cursor) + (event.key === 'ArrowLeft' ? -step : step), 0), last));
  });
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
const baseOf = (name: string): string => name.replace(/ \(example\)$/, '').replace(/\.[^.]+$/, '') || 'model';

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
byId('example').addEventListener('click', () => void useExample(true));
byId('clear').addEventListener('click', clear);
byId('stop').addEventListener('click', () => stopper?.abort(new DOMException('Stopped', 'AbortError')));
byId('pick').addEventListener('change', (event) => {
  const [kind, index] = (event.currentTarget as HTMLSelectElement).value.split(':');
  choose(kind === 'system' || kind === undefined ? { kind: 'system' } : { kind: kind as Kind, index: Number(index) });
});
document.addEventListener('click', (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>('.pick');
  if (!button || !done) return;
  const kind = button.dataset['kind'] as Kind;
  const index = done.indexOf[kind].get(key(button.dataset['id'] ?? ''));
  if (index === undefined) return;
  // A second press lets go of it.
  choose(button.getAttribute('aria-pressed') === 'true' ? { kind: 'system' } : { kind, index });
});
byId('save-report').addEventListener('click', () => {
  if (stash) download(`${baseOf(stash.model.name)}.rpt`, [stash.result.report], 'text/plain');
});
byId('save-results').addEventListener('click', () => {
  if (stash?.result.output) download(`${baseOf(stash.model.name)}.out`, [stash.result.output], 'application/octet-stream');
});
byId<HTMLDetailsElement>('report-part').addEventListener('toggle', (event) => {
  const report = byId('report');
  // A report can be many megabytes, so it is only put on the page when someone asks to read it.
  if ((event.currentTarget as HTMLDetailsElement).open && stash && report.textContent === '') report.textContent = stash.result.report.length > 3e6 ? `${stash.result.report.slice(0, 3e6)}\n\n… The rest is in the file you can download.` : stash.result.report;
});
watchMap();
watchChart();
let widths = '';
let redraw = 0;
new ResizeObserver(() => {
  // Drawing changes the height of what is being watched, so it waits for the next frame: a browser complains otherwise.
  cancelAnimationFrame(redraw);
  redraw = requestAnimationFrame(() => {
    const now = `${byId('map-part').clientWidth} ${byId('chart').clientWidth}`;
    if (now === widths) return;
    widths = now;
    showMap();
    drawChart();
  });
}).observe(byId('work').firstElementChild as Element);
wide.addEventListener('change', () => {
  showMap();
  drawChart();
});

void useExample(false);
