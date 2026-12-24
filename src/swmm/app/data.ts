// The Data tab: a menu says what it shows, and one thing is shown at a time. The tables of a model are here, time
// series, curves, patterns and the transects of channels, each with its name, its kind, its numbers as lines of text
// and a picture of them. The control rules have a form of their own (rules.ts), which this menu shows and hides.
import { key, rowsOf } from '../../compare/model';
import type { Model } from '../../compare/model';
import { count, list } from '../../compare/words';
import { byId, h, retype, s, typingOf } from '../../shared/dom';
import { digits } from '../../shared/numbers';
import { modelOf, once } from '../edit/doc';
import type { Doc } from '../edit/doc';
import { unitsOf } from '../edit/fields';
import type { Units } from '../edit/fields';
import { CURVE_TYPES, KIND_NAME, PATTERN_TYPES, addTable, orderOf, patternOf, pointsOf, removeTable, renameTable, setCurveType, setNumbers, setPatternType, tablesOf, usesOf } from '../edit/named';
import type { PatternType, Table, TableKind } from '../edit/named';
import { lidsOf } from '../edit/lids';
import { aquifersOf } from '../edit/groundwater';
import { hydrographsOf } from '../edit/rdii';
import { snowpacksOf } from '../edit/snow';
import { landusesOf, pollutantsOf } from '../edit/quality';
import { rulesOf } from '../edit/rules';
import { curveOf, seriesOf } from '../edit/tables';
import type { Outcome } from '../edit/tables';
import { setBank, setRoughness, stationsText, transectNamed } from '../edit/transects';
import type { Transect } from '../edit/transects';

export type Showing = TableKind | 'rules' | 'lid' | 'pollutant' | 'landuse' | 'aquifer' | 'snowpack' | 'hydrograph';
/** The parts of the tab that have a form of their own. */
const OTHERS = ['rules', 'lid', 'pollutant', 'landuse', 'aquifer', 'snowpack', 'hydrograph'] as const;
const isOther = (showing: Showing): showing is typeof OTHERS[number] => (OTHERS as readonly string[]).includes(showing);
export interface Host {
  /** The model as it is now, or nothing where there is none. */
  doc: () => Doc | null;
  apply: (next: Doc, note?: string) => void;
}
export interface DataForm {
  /** Shows the tables of the model as it is now. */
  show(): void;
}

const MANY: Record<Showing, string> = { series: 'Time series', curve: 'Curves', pattern: 'Patterns', transect: 'Transects', rules: 'Control rules', lid: 'LID controls', pollutant: 'Pollutants', landuse: 'Land uses', aquifer: 'Aquifers', snowpack: 'Snow packs', hydrograph: 'Unit hydrographs' };
const ONE: Record<TableKind, string> = { series: 'Time series', curve: 'Curve', pattern: 'Pattern', transect: 'Transect' };
const LEAD: Record<TableKind, string> = {
  series: 'A time series is what changes while the model runs: the rain of a gauge, the inflow at a node, the water level at an outfall.',
  curve: 'A curve gives one number by another: the area of a pond by its depth, the flow of a pump by the head against it.',
  pattern: 'A pattern is the multipliers of a dry-weather flow, by the hour, the day of the week or the month. 1 leaves the flow as it is.',
  transect: 'A transect is the cross-section of a ditch, a creek or any channel that is no pipe: the ground from one side to the other, and how rough it is. A pipe takes it as its shape.',
};
const NUMBERS: Record<TableKind, string> = { series: 'Readings', curve: 'Points', pattern: 'Multipliers', transect: 'Ground' };
const ADDED: Record<TableKind, string> = {
  series: 'two readings of nothing, an hour apart',
  curve: 'a straight line from 0 to 1',
  pattern: 'twenty-four hours of 1, which change nothing',
  transect: 'a ditch with a flat bottom',
};
const CURVE_WORDS: Record<string, string> = {
  STORAGE: 'Storage: area by depth', SHAPE: 'Shape of a pipe: width by depth', DIVERSION: 'Divider: diverted flow by inflow', TIDAL: 'Tide: water level by hour of the day',
  PUMP1: 'Pump 1: flow by volume, in steps', PUMP2: 'Pump 2: flow by depth, in steps', PUMP3: 'Pump 3: flow by head', PUMP4: 'Pump 4: flow by depth', PUMP5: 'Pump 5: flow by head, at any speed',
  RATING: 'Outlet: flow by head', CONTROL: 'Control: setting by a value', WEIR: 'Weir: coefficient by head',
};
const PATTERN_WORDS: Record<PatternType, string> = { MONTHLY: 'By month', DAILY: 'By day of the week', HOURLY: 'By hour of the day', WEEKEND: 'By hour of the day, at weekends' };
const PATTERN_HINT: Record<PatternType, string> = {
  MONTHLY: 'Twelve multipliers, one a line, January first.',
  DAILY: 'Seven multipliers, one a line, Sunday first.',
  HOURLY: 'Twenty-four multipliers, one a line, the hour from midnight first.',
  WEEKEND: 'Twenty-four multipliers, one a line, the hour from midnight first. They take the place of the hourly ones on Saturday and Sunday.',
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const STORE = 'swmm-web.data';

/** What the two numbers of a line are, and in what. */
interface Columns {
  first: string; firstUnit: string; second: string; secondUnit: string;
  /** The numbers are steps and not a line: rain holds from its time until the next reading, and a pump that works in steps gives the flow of a line up to that line's volume or depth (table_intervalLookup in table.c). */
  steps: 'after' | 'before' | null;
}
const begins = (word: string | undefined, keyword: string): boolean => word !== undefined && key(word).startsWith(keyword);

function curveColumns(type: string, units: Units): Columns {
  const volume = units.metric ? 'm³' : 'ft³';
  const [first, firstUnit, second, secondUnit] = ((): [string, string, string, string] => {
    switch (type) {
      case 'STORAGE': return ['depth', units.length, 'area', units.plan];
      case 'SHAPE': return ['depth, as a part of the full depth', '', 'width, as a part of the full depth', ''];
      case 'DIVERSION': return ['inflow', units.flow, 'diverted flow', units.flow];
      case 'TIDAL': return ['hour of the day', '', 'water level', units.length];
      case 'PUMP1': return ['volume', volume, 'flow', units.flow];
      case 'PUMP2': case 'PUMP4': return ['depth', units.length, 'flow', units.flow];
      case 'PUMP3': case 'PUMP5': case 'RATING': return ['head', units.length, 'flow', units.flow];
      case 'WEIR': return ['head', units.length, 'coefficient', ''];
      case 'CONTROL': return ['value that the rule looks at', '', 'setting', ''];
      default: return ['first number', '', 'second number', ''];
    }
  })();
  return { first, firstUnit, second, secondUnit, steps: type === 'PUMP1' || type === 'PUMP2' ? 'before' : null };
}

/** What a time series is of, by the first thing that uses it. */
function seriesColumns(model: Model, name: string, units: Units): Columns {
  const same = (word: string | undefined): boolean => key(word ?? '') === key(name);
  const [second, secondUnit, steps] = ((): [string, string, Columns['steps']] => {
    const gauge = rowsOf(model, 'RAINGAGES').find((row) => begins(row[4], 'TIMESERIES') && same(row[5]));
    if (gauge) return begins(gauge[1], 'INTENSITY') ? ['rain', units.rate, 'after'] : begins(gauge[1], 'CUMULATIVE') ? ['rain so far', units.depth, null] : ['rain', units.depth, 'after'];
    const inflow = rowsOf(model, 'INFLOWS').find((row) => same(row[2]));
    if (inflow) return key(inflow[1] ?? '') === 'FLOW' ? ['inflow', units.flow, null] : [inflow[1] ?? 'value', '', null];
    if (rowsOf(model, 'OUTFALLS').some((row) => begins(row[2], 'TIMESERIES') && same(row[3]))) return ['water level', units.length, null];
    if (rowsOf(model, 'EVAPORATION').some((row) => begins(row[0], 'TIMESERIES') && same(row[1]))) return ['evaporation', `${units.depth} a day`, null];
    if (rowsOf(model, 'TEMPERATURE').some((row) => begins(row[0], 'TIMESERIES') && same(row[1]))) return ['temperature', units.metric ? '°C' : '°F', null];
    return ['value', '', null];
  })();
  return { first: 'time', firstUnit: '', second, secondUnit, steps };
}

const columnsOf = (model: Model, table: Table, units: Units): Columns => (table.kind === 'curve' ? curveColumns(table.type, units)
  : table.kind === 'series' ? seriesColumns(model, table.name, units)
  : table.kind === 'transect' ? { first: 'station', firstUnit: units.length, second: 'elevation', secondUnit: units.length, steps: null }
    : { first: table.type === 'MONTHLY' ? 'month' : table.type === 'DAILY' ? 'day of the week' : 'hour of the day', firstUnit: '', second: 'multiplier', secondUnit: '', steps: null });

const withUnit = (word: string, unit: string): string => (unit === '' ? word : `${word} in ${unit}`);
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

function hintOf(table: Table, columns: Columns): string {
  if (table.kind === 'pattern') return PATTERN_HINT[table.type as PatternType] ?? 'One multiplier a line.';
  if (table.kind === 'transect') return `One point of the ground a line: the station, which is how far across it is, then the elevation, both in ${columns.firstUnit}. From left to right for somebody who looks downstream.`;
  if (table.kind === 'series') return `One reading a line: the time, as 0:10 or in hours, then the ${withUnit(columns.second, columns.secondUnit)}. A date before the time, as month/day/year, where the series runs past a day.`;
  return `One point a line: the ${withUnit(columns.first, columns.firstUnit)}, then the ${withUnit(columns.second, columns.secondUnit)}. The first number goes up from line to line.`;
}

/** What uses a table, with the uses of one sort said together: "the dry-weather flow at MH1, MH2, MH3 and 320 more". */
function usesText(uses: readonly string[]): string {
  const sorts = new Map<string, string[]>();
  for (const use of uses) {
    const at = use.lastIndexOf(' ');
    sorts.set(use.slice(0, at), [...(sorts.get(use.slice(0, at)) ?? []), use.slice(at + 1)]);
  }
  const parts = [...sorts].map(([lead, names]) => `${lead} ${names.length <= 4 ? list(names) : `${names.slice(0, 3).join(', ')} and ${(names.length - 3).toLocaleString('en-CA')} more`}`);
  return `It is ${parts.length <= 4 ? list(parts) : `${parts.slice(0, 4).join(', ')}, and ${parts.length - 4} more`}.`;
}

/** The numbers of a table as text, and the file where a series reads them from one. Worked out once for a model. */
const numbersOf = (model: Model, table: Table): { text: string; file: string | null } => once(model, `numbers:${table.kind}:${key(table.name)}`, () => {
  if (table.kind === 'curve') return { text: curveOf(model, table.name).text, file: null };
  if (table.kind === 'pattern') return { text: patternOf(model, table.name).text, file: null };
  if (table.kind === 'transect') return { text: stationsText(transectNamed(model, table.name) as Transect), file: null };
  const series = seriesOf(model, table.name);
  return 'file' in series ? { text: '', file: series.file } : { text: series.text, file: null };
});

/** What SWMM would stop at in a table as the file has it. */
const problemOf = (model: Model, table: Table): string | null => once(model, `problem:${table.kind}:${key(table.name)}`, () => {
  if (table.kind === 'curve' && !(CURVE_TYPES as readonly string[]).includes(table.type)) return `Its first line gives no kind that SWMM knows${table.type === '' ? '' : `: ${table.type}`}. Pick one.`;
  if (table.kind === 'pattern' && !(PATTERN_TYPES as readonly string[]).includes(table.type)) return `Its first line gives no kind that SWMM knows${table.type === '' ? '' : `: ${table.type}`}. Pick one.`;
  return orderOf(model, table);
});

const clock = (hours: number): string => {
  const minutes = Math.round(hours * 60);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
};

const WIDTH = 440;
const HEIGHT = 200;
const EDGE = { left: 58, right: 16, top: 12, bottom: 30 };
/** More points than this are a line without dots, and of a long series only the highs and lows of each stretch are drawn. */
const DOTS = 48;
const DRAWN = 1200;

/** A long series as the lowest and the highest of each stretch of it, so that no peak is lost. */
function thinned(points: readonly { x: number; y: number }[]): readonly { x: number; y: number }[] {
  if (points.length <= DRAWN) return points;
  const size = Math.ceil(points.length / (DRAWN / 2));
  const kept: { x: number; y: number }[] = [];
  for (let from = 0; from < points.length; from += size) {
    const stretch = points.slice(from, from + size);
    const low = stretch.reduce((a, b) => (b.y < a.y ? b : a));
    const high = stretch.reduce((a, b) => (b.y > a.y ? b : a));
    kept.push(...(low.x <= high.x ? [low, high] : [high, low]));
  }
  return kept;
}

/** A picture of a table: bars for a pattern, a line for a curve, a series or the ground of a transect, steps where a value holds until the next. */
function picture(table: Table, points: readonly { x: number; y: number }[], columns: Columns, banks: readonly (readonly [station: number, words: string])[] = []): HTMLElement | null {
  if (points.length === 0) return null;
  const bars = table.kind === 'pattern';
  const ys = points.map(({ y }) => y);
  const top = Math.max(...ys);
  const bottom = Math.min(...ys);
  // Bars stand on zero. A line does too, unless its numbers are far from zero and close to each other, such as a tide.
  let low = bars || (bottom >= 0 && bottom <= top / 2) ? Math.min(0, bottom) : bottom;
  let high = bars ? Math.max(top, 0) : top;
  if (high === low) [low, high] = low === 0 ? [0, 1] : [Math.min(low, 0), Math.max(high, 0)];
  const left = bars ? -0.5 : (points[0] as { x: number }).x;
  let right = bars ? points.length - 0.5 : (points.at(-1) as { x: number }).x;
  if (right <= left) right = left + 1;
  const px = (x: number): number => EDGE.left + ((x - left) / (right - left)) * (WIDTH - EDGE.left - EDGE.right);
  const py = (y: number): number => HEIGHT - EDGE.bottom - ((y - low) / (high - low)) * (HEIGHT - EDGE.top - EDGE.bottom);
  const days = table.kind === 'series' && right - left > 72;
  const place = (x: number): string => (table.kind === 'series' ? (days ? `day ${digits(x / 24 + 1, 3)}` : clock(x)) : digits(x, 4));
  const amount = (y: number): string => `${digits(y, 4)}${columns.secondUnit === '' ? '' : ` ${columns.secondUnit}`}`;
  const names = table.type === 'MONTHLY' ? MONTHS : table.type === 'DAILY' ? DAYS : null;
  const said = (i: number, { x, y }: { x: number; y: number }): string => (bars ? `${names?.[i] ?? `${clock(i)} to ${clock(i + 1)}`}: ${digits(y, 4)}` : `${place(x)}${columns.firstUnit === '' ? '' : ` ${columns.firstUnit}`}: ${amount(y)}`);

  const levels = [low, (low + high) / 2, high];
  const grid = levels.flatMap((level, i) => [
    s('line', { class: i === 0 ? 'tc-grid is-base' : 'tc-grid', x1: EDGE.left, x2: WIDTH - EDGE.right, y1: py(level), y2: py(level) }),
    s('text', { class: 'tc-tick', x: EDGE.left - 8, y: py(level) + 4, 'text-anchor': 'end' }, digits(level, 3)),
  ]);
  const under = HEIGHT - EDGE.bottom + 19;
  const marks: SVGElement[] = [];
  const ticks: SVGElement[] = [];
  if (bars) {
    const band = (WIDTH - EDGE.left - EDGE.right) / points.length;
    points.forEach((point, i) => {
      const y0 = py(Math.max(0, low));
      const y1 = py(point.y);
      marks.push(s('rect', { class: 'tc-bar', x: px(i) - band / 2 + 1, y: Math.min(y0, y1), width: Math.max(band - 2, 1), height: Math.max(Math.abs(y1 - y0), 1), rx: 2 }, s('title', null, said(i, point))));
      const every = points.length > 12 ? 6 : 1;
      if (i % every === 0) ticks.push(s('text', { class: 'tc-tick', x: px(i), y: under, 'text-anchor': 'middle' }, names ? (names[i] as string).slice(0, points.length > 7 ? 1 : 3) : String(i)));
    });
  } else {
    const shown = thinned(points);
    const path = shown.map(({ x, y }, i) => (i === 0 ? `M${px(x).toFixed(1)} ${py(y).toFixed(1)}` : columns.steps === 'after' ? `H${px(x).toFixed(1)}V${py(y).toFixed(1)}` : columns.steps === 'before' ? `V${py(y).toFixed(1)}H${px(x).toFixed(1)}` : `L${px(x).toFixed(1)} ${py(y).toFixed(1)}`)).join('');
    // Where the banks of a channel begin, when that is not at its ends.
    for (const [station, words] of banks) if (station > left && station < right) marks.push(s('line', { class: 'tc-bank', x1: px(station), x2: px(station), y1: EDGE.top, y2: HEIGHT - EDGE.bottom }, s('title', null, words)));
    marks.push(s('path', { class: 'tc-line', d: path }));
    if (points.length <= DOTS) points.forEach((point, i) => marks.push(s('circle', { class: 'tc-dot', cx: px(point.x), cy: py(point.y), r: 4 }, s('title', null, said(i, point)))));
    for (const [x, anchor] of [[left, 'start'], [(left + right) / 2, 'middle'], [right, 'end']] as const) ticks.push(s('text', { class: 'tc-tick', x: px(x), y: under, 'text-anchor': anchor }, place(x)));
  }
  const title = `${capital(withUnit(columns.second, columns.secondUnit))} by ${withUnit(columns.first.split(',')[0] as string, columns.firstUnit)}`;
  const spoken = `${title}: ${count(points.length, bars ? 'multiplier' : 'point')}, from ${digits(bottom, 4)} to ${digits(top, 4)}.${banks.map(([, words]) => ` ${words}.`).join('')}`;
  return h('figure', { class: 'table-figure' },
    h('figcaption', null, title),
    s('svg', { class: 'table-chart', viewBox: `0 0 ${WIDTH} ${HEIGHT}`, role: 'img', 'aria-label': spoken }, ...grid, ...marks, ...ticks));
}

function stored(): Showing {
  try {
    const kept = localStorage.getItem(STORE);
    return kept !== null && kept in MANY ? kept as Showing : 'series';
  } catch {
    return 'series';
  }
}

export function watchData(host: Host): DataForm {
  const part = byId('data-part');
  const menu = byId<HTMLSelectElement>('data-show');
  const tablesPart = byId('tables-part');
  const rulesPart = byId('rules-part');
  const lidsPart = byId('lids-part');
  const addLid = byId<HTMLButtonElement>('lid-add');
  const qualityPart = byId('quality-part');
  const addPollutant = byId<HTMLButtonElement>('pollutant-add');
  const addLanduse = byId<HTMLButtonElement>('landuse-add');
  const aquifersPart = byId('aquifers-part');
  const addAquifer = byId<HTMLButtonElement>('aquifer-add');
  const snowPart = byId('snow-part');
  const addSnowpack = byId<HTMLButtonElement>('snowpack-add');
  const hydrographsPart = byId('hydrographs-part');
  const addHydrograph = byId<HTMLButtonElement>('hydrograph-add');
  const add = byId<HTMLButtonElement>('table-add');
  const addRule = byId<HTMLButtonElement>('rule-add');
  const lead = byId('tables-lead');
  const note = byId('tables-note');
  const problem = byId('tables-problem');
  const box = byId('tables');
  let showing = stored();
  /** The table of each kind that the form shows, by its name. */
  const picked: Record<TableKind, string> = { series: '', curve: '', pattern: '', transect: '' };
  let drawn = '';
  /** Where the keyboard goes after the next drawing: to a field that has just come. */
  let next: (() => HTMLElement | null | undefined) | null = null;
  menu.value = showing;

  const ownOf = (model: Model, kind: TableKind): Table[] => tablesOf(model).filter((table) => table.kind === kind);
  const pickedOf = (model: Model, kind: TableKind): Table | undefined => {
    const own = ownOf(model, kind);
    return own.find((table) => key(table.name) === key(picked[kind])) ?? own[0];
  };

  /** What a transect has besides its ground: how rough it is, and where its banks are. */
  function channel(transect: Transect, units: Units): HTMLElement {
    const box = (label: string, field: string, value: string): HTMLElement => h('label', { class: 'control is-inline' }, h('span', null, label),
      h('input', { type: 'text', inputmode: 'decimal', value, 'data-field': field, 'data-key': field, autocomplete: 'off', spellcheck: 'false' }));
    const [meander, wider, higher] = transect.factors.map((word) => Number(word) || 0) as [number, number, number];
    const more = [
      meander !== 0 && meander !== 1 ? `a channel ${digits(meander, 4)} times as long as its banks` : '',
      wider !== 0 && wider !== 1 ? `every station multiplied by ${digits(wider, 4)}` : '',
      higher !== 0 ? `${digits(higher, 4)} ${units.length} added to every elevation` : '',
    ].filter((words) => words !== '');
    return h('div', { class: 'table-extra' },
      h('div', { class: 'table-boxes', role: 'group', 'aria-labelledby': 'table-rough' },
        h('span', { id: 'table-rough', class: 'table-lead' }, 'Roughness, as Manning’s n'),
        box('Channel', 'rough-2', transect.rough[2]),
        box('Left bank', 'rough-0', transect.rough[0]),
        box('Right bank', 'rough-1', transect.rough[1])),
      h('div', { class: 'table-boxes' },
        box('The left bank ends at station', 'bank-0', transect.banks[0]),
        box('The right bank begins at station', 'bank-1', transect.banks[1])),
      h('p', { class: 'hint' }, `The roughness of a transect takes the place of the roughness of a pipe that has this shape. A channel without banks has its first and its last station as the two above.${more.length === 0 ? '' : ` The file also gives it ${list(more)}: that stays as it is, and the picture has the ground as it is typed.`}`));
  }

  function card(doc: Doc, model: Model, table: Table, units: Units): HTMLElement {
    const kind = table.kind;
    const transect = kind === 'transect' ? transectNamed(model, table.name) : undefined;
    const banks = transect ? ([[Number(transect.banks[0]), `The left bank ends at ${transect.banks[0]} ${units.length}`], [Number(transect.banks[1]), `The right bank begins at ${transect.banks[1]} ${units.length}`]] as const) : [];
    const columns = columnsOf(model, table, units);
    const { text, file } = numbersOf(model, table);
    const uses = usesOf(doc, kind, table.name);
    const types = kind === 'curve' ? CURVE_TYPES.map((type) => [type, CURVE_WORDS[type] ?? type] as const) : kind === 'pattern' ? PATTERN_TYPES.map((type) => [type, PATTERN_WORDS[type]] as const) : [];
    const known = types.some(([type]) => type === table.type);
    const lines = text.split('\n').length;
    return h('div', { class: 'table-card', 'data-name': table.name },
      h('div', { class: 'table-head' },
        h('label', { class: 'control is-inline table-name' }, h('span', null, 'Name'), h('input', { type: 'text', value: table.name, 'data-field': 'name', 'data-key': 'name', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' })),
        types.length === 0 ? null : h('label', { class: 'control is-inline table-type' }, h('span', null, 'Kind'),
          h('select', { 'data-field': 'type', 'data-key': 'type' },
            known ? null : h('option', { value: table.type, selected: true }, table.type === '' ? 'Not said' : table.type),
            ...types.map(([type, words]) => h('option', { value: type, selected: type === table.type }, words)))),
        h('button', { class: 'edit', type: 'button', 'data-do': 'drop', 'data-key': 'drop', 'aria-label': `Remove the ${KIND_NAME[kind]} ${table.name}` }, 'Remove')),
      h('p', { class: 'table-uses' }, uses.length === 0 ? `Nothing in the model uses it yet${kind === 'series' ? ': a rain gauge or an inflow takes it by its name' : kind === 'curve' ? ': a pond, a pump or an outlet takes it by its name' : kind === 'transect' ? ': a pipe takes it as its shape, where that is “Irregular”' : ': a dry-weather flow takes it by its name'}.` : usesText(uses)),
      h('p', { class: 'field-problem table-problem', role: 'alert' }, problemOf(model, table) ?? ''),
      transect ? channel(transect, units) : null,
      file !== null
        ? h('p', { class: 'hint table-file' }, `Its readings are in the file ${file}, which SWMM reads when it runs. The page needs that file beside the model: drop it on the page.`)
        : h('div', { class: 'table-body' },
          h('div', { class: 'table-numbers' },
            h('label', { for: 'table-numbers' }, NUMBERS[kind]),
            h('textarea', { id: 'table-numbers', rows: String(Math.min(Math.max(lines + 1, 6), 14)), 'data-field': 'numbers', 'data-key': 'numbers', 'aria-describedby': 'table-hint', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off' }, text),
            h('p', { id: 'table-hint', class: 'hint' }, hintOf(table, columns))),
          picture(table, pointsOf(model, table), columns, banks)));
  }

  function draw(doc: Doc, kind: TableKind): void {
    const model = modelOf(doc);
    const own = ownOf(model, kind);
    const table = pickedOf(model, kind);
    const wrong = own.filter((one) => problemOf(model, one) !== null);
    lead.textContent = LEAD[kind];
    add.textContent = `Add a ${KIND_NAME[kind]}`;
    note.textContent = own.length === 0 ? `The model has no ${MANY[kind].toLowerCase()} yet.`
      : wrong.length === 0 ? '' : `SWMM would stop at ${list(wrong.slice(0, 4).map((one) => one.name))}${wrong.length > 4 ? ` and ${wrong.length - 4} more` : ''}, and not run.`;
    note.classList.toggle('is-wrong', wrong.length > 0);
    const held = document.activeElement instanceof HTMLElement && box.contains(document.activeElement) ? document.activeElement.dataset['key'] : undefined;
    const typing = held === undefined ? null : typingOf(document.activeElement);
    box.replaceChildren(...(table === undefined ? [] : [
      h('label', { class: 'control is-inline table-pick' }, h('span', null, ONE[kind]),
        h('select', { id: 'table-pick', 'data-key': 'pick' }, ...own.map((one) => h('option', { value: one.name, selected: one === table }, `${one.name}${wrong.includes(one) ? ' (SWMM would stop)' : ''}`))),
        h('span', { class: 'table-count' }, own.length === 1 ? 'the only one' : `of ${own.length}`)),
      card(doc, model, table, unitsOf(model)),
    ]));
    const wanted = next ? next() : held === undefined ? null : box.querySelector<HTMLElement>(`[data-key="${held}"]`);
    wanted?.focus();
    if (!next) retype(wanted, typing);
    next = null;
  }

  function show(force = false): void {
    const doc = host.doc();
    part.hidden = doc === null;
    if (!doc) {
      drawn = '';
      return;
    }
    const model = modelOf(doc);
    const counts: Record<Showing, number> = { series: ownOf(model, 'series').length, curve: ownOf(model, 'curve').length, pattern: ownOf(model, 'pattern').length, transect: ownOf(model, 'transect').length, rules: rulesOf(doc).rules.length, lid: lidsOf(model).length, pollutant: pollutantsOf(model).length, landuse: landusesOf(model).length, aquifer: aquifersOf(model).length, snowpack: snowpacksOf(model).length, hydrograph: hydrographsOf(model).length };
    for (const option of menu.options) {
      const words = `${MANY[option.value as Showing]} (${counts[option.value as Showing]})`;
      if (option.textContent !== words) option.textContent = words;
    }
    rulesPart.hidden = showing !== 'rules';
    addRule.hidden = showing !== 'rules';
    lidsPart.hidden = showing !== 'lid';
    addLid.hidden = showing !== 'lid';
    qualityPart.hidden = showing !== 'pollutant' && showing !== 'landuse';
    addPollutant.hidden = showing !== 'pollutant';
    addLanduse.hidden = showing !== 'landuse';
    aquifersPart.hidden = showing !== 'aquifer';
    addAquifer.hidden = showing !== 'aquifer';
    snowPart.hidden = showing !== 'snowpack';
    addSnowpack.hidden = showing !== 'snowpack';
    hydrographsPart.hidden = showing !== 'hydrograph';
    addHydrograph.hidden = showing !== 'hydrograph';
    tablesPart.hidden = isOther(showing);
    add.hidden = isOther(showing);
    if (isOther(showing)) {
      drawn = '';
      return;
    }
    // What the form says depends on the tables of this kind, on the one that is shown and what uses it, and on the units.
    const table = pickedOf(model, showing);
    const own = ownOf(model, showing);
    const sign = JSON.stringify([showing, own, table && [numbersOf(model, table), usesOf(doc, table.kind, table.name), columnsOf(model, table, unitsOf(model)), table.kind === 'transect' ? transectNamed(model, table.name) : null], own.map((one) => problemOf(model, one))]);
    if (!force && sign === drawn) return;
    drawn = sign;
    draw(doc, showing);
  }

  /** Takes a change, or says under the name of the table why it goes nowhere. */
  function take(outcome: Outcome, control: Element | null, words = ''): void {
    const doc = host.doc();
    const said = box.querySelector('.table-problem');
    problem.textContent = '';
    if ('problem' in outcome) {
      if (said) said.textContent = outcome.problem;
      else problem.textContent = outcome.problem;
      control?.setAttribute('aria-invalid', 'true');
      return;
    }
    if (outcome === doc) show(true);
    else host.apply(outcome, words);
  }

  menu.addEventListener('change', () => {
    showing = menu.value as Showing;
    try {
      localStorage.setItem(STORE, showing);
    } catch {
      // The choice lasts as long as the page, then.
    }
    problem.textContent = '';
    show(true);
  });

  box.addEventListener('change', (event) => {
    const control = event.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
    const doc = host.doc();
    if (!doc || isOther(showing)) return;
    const kind = showing;
    if (control.id === 'table-pick') {
      picked[kind] = control.value;
      show(true);
      return;
    }
    const model = modelOf(doc);
    const table = pickedOf(model, kind);
    const field = control.dataset['field'];
    if (!table || !field) return;
    control.removeAttribute('aria-invalid');
    if (field === 'name') {
      const wanted = control.value.trim();
      const uses = usesOf(doc, kind, table.name).length;
      const outcome = renameTable(doc, kind, table.name, wanted);
      if (!('problem' in outcome)) picked[kind] = wanted;
      take(outcome, control, `${table.name} is now ${wanted}${uses === 0 ? '' : `, and what uses it has the new name`}.`);
    } else if (field === 'type') {
      take(kind === 'curve' ? setCurveType(doc, table.name, control.value) : setPatternType(doc, table.name, control.value), control);
    } else if (field.startsWith('rough-')) {
      take(setRoughness(doc, table.name, Number(field.slice(6)) as 0 | 1 | 2, control.value), control);
    } else if (field.startsWith('bank-')) {
      take(setBank(doc, table.name, Number(field.slice(5)) as 0 | 1, control.value), control);
    } else if (field === 'numbers') {
      const columns = columnsOf(model, table, unitsOf(model));
      take(setNumbers(doc, table, control.value, [columns.first.split(',')[0] as string, columns.second.split(',')[0] as string]), control);
    }
  });

  box.addEventListener('keydown', (event) => {
    // Enter in the name takes what was typed, as leaving the field does. In the numbers it is a new line.
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.target.blur();
  });

  box.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-do="drop"]');
    const doc = host.doc();
    if (!button || !doc || isOther(showing)) return;
    const kind = showing;
    const model = modelOf(doc);
    const table = pickedOf(model, kind);
    if (!table) return;
    const outcome = removeTable(doc, kind, table.name);
    if (!('problem' in outcome)) {
      const own = ownOf(model, kind);
      const at = own.indexOf(table);
      picked[kind] = (own[at + 1] ?? own[at - 1])?.name ?? '';
      next = () => box.querySelector<HTMLElement>('#table-pick') ?? add;
    }
    take(outcome, null, `The ${KIND_NAME[kind]} ${table.name} is out. Undo brings it back.`);
  });

  add.addEventListener('click', () => {
    const doc = host.doc();
    if (!doc || isOther(showing)) return;
    const kind = showing;
    const added = addTable(doc, kind);
    picked[kind] = added.name;
    problem.textContent = '';
    next = () => box.querySelector<HTMLElement>('[data-field="name"]');
    host.apply(added.doc, `The ${KIND_NAME[kind]} ${added.name} is added: ${ADDED[kind]}. Its name and its numbers are yours to change.`);
  });

  return { show: () => show() };
}
