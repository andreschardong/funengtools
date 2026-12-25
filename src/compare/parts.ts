// What the numbers in each section mean, and which part of the model they belong to. A pipe is spread over three
// sections of the file (its ends, its shape and its losses), but it is one pipe to whoever drew it.
import {
  flowUnits, isMetric, key, numberOf, optionOf, rowsOf,
} from './model';
import type { Model, Row, Section } from './model';
import { hoursOf, momentOf, seriesOf } from './rain';

export type Unit = '' | 'length' | 'small' | 'area' | 'rate' | 'flow' | 'percent';

export interface Value {
  text: string;
  unit: Unit;
}

export interface Part {
  kind: Kind;
  name: string;
  /** By label, in the order of the file. */
  values: Map<string, Value>;
}

/** In the order the page shows them. */
export const KINDS = [
  'Option', 'Rain gauge', 'Time series', 'Subcatchment', 'Conduit', 'Junction', 'Outfall', 'Storage', 'Divider', 'Pump', 'Orifice', 'Weir', 'Outlet',
  'Inflow', 'Dry weather flow', 'Curve', 'Pattern', 'Transect', 'Street', 'Street inlet', 'LID design', 'LID in use', 'Control rule', 'Climate', 'Aquifer', 'Groundwater', 'Snow pack',
  'Unit hydrograph', 'RDII', 'Pollutant', 'Land use', 'Treatment', 'File', 'Event', 'Report setting', 'Tag', 'Title',
] as const;
export type Kind = (typeof KINDS)[number];
/** More than one of them. */
export const plural = (kind: Kind): string => ({
  Storage: 'Storage units', 'Time series': 'Time series', Pattern: 'Patterns', 'LID in use': 'LIDs in use', Climate: 'Climate settings', Groundwater: 'Groundwater', RDII: 'RDII', Treatment: 'Treatment', Title: 'Title',
} as Partial<Record<Kind, string>>)[kind] ?? `${kind}s`;

type Column = string | readonly [label: string, unit: Unit];

/** One label for both, so that a round pipe that becomes a box is seen to grow or shrink. */
const HEIGHT: Column = ['Height or diameter', 'length'];
const NODE: readonly Column[] = [['Invert elevation', 'length'], ['Maximum depth', 'length'], ['Initial depth', 'length']];
const COLUMNS: Partial<Record<Section, readonly [Kind, readonly Column[]]>> = {
  SUBCATCHMENTS: ['Subcatchment', ['Rain gauge', 'Outlet', ['Area', 'area'], ['Impervious', 'percent'], ['Width', 'length'], ['Slope', 'percent'], ['Curb length', ''], 'Snow pack']],
  SUBAREAS: ['Subcatchment', ['n, impervious', 'n, pervious', ['Depression storage, impervious', 'small'], ['Depression storage, pervious', 'small'], ['Impervious without storage', 'percent'], 'Runoff goes to', ['Routed', 'percent']]],
  JUNCTIONS: ['Junction', [...NODE, ['Surcharge depth', 'length'], ['Ponded area', '']]],
  CONDUITS: ['Conduit', ['From', 'To', ['Length', 'length'], 'Roughness n', ['Inlet offset', 'length'], ['Outlet offset', 'length'], ['Initial flow', 'flow'], ['Maximum flow', 'flow']]],
  LOSSES: ['Conduit', ['Entry loss', 'Exit loss', 'Average loss', 'Flap gate', ['Seepage', 'rate']]],
  PUMPS: ['Pump', ['From', 'To', 'Pump curve', 'Starts as', ['Startup depth', 'length'], ['Shutoff depth', 'length']]],
  ORIFICES: ['Orifice', ['From', 'To', 'Type', ['Offset', 'length'], 'Discharge coefficient', 'Flap gate', 'Time to open or close']],
  WEIRS: ['Weir', ['From', 'To', 'Type', ['Crest offset', 'length'], 'Discharge coefficient', 'Flap gate', 'End contractions', 'End coefficient', 'Can surcharge', ['Road width', 'length'], 'Road surface', 'Coefficient curve']],
  AQUIFERS: ['Aquifer', ['Porosity', 'Wilting point', 'Field capacity', ['Conductivity', 'rate'], 'Conductivity slope', 'Tension slope', 'Upper evaporation', ['Lower evaporation depth', 'length'], ['Deep loss', 'rate'], ['Bottom elevation', 'length'], ['Water table', 'length'], 'Unsaturated moisture', 'Evaporation pattern']],
  GROUNDWATER: ['Groundwater', ['Aquifer', 'Node', ['Surface elevation', 'length'], 'A1', 'B1', 'A2', 'B2', 'A3', ['Surface water depth', 'length'], ['Threshold elevation', 'length'], ['Bottom elevation', 'length'], ['Water table', 'length'], 'Unsaturated moisture']],
  POLLUTANTS: ['Pollutant', ['Units', 'In rain', 'In groundwater', 'In RDII', 'Decay', 'Snow only', 'Moves with', 'Share of that', 'In dry weather flow', 'At the start']],
  LANDUSES: ['Land use', ['Sweeping interval', 'Available', 'Last swept']],
  STREETS: ['Street', [['Crown width', 'length'], ['Curb height', 'length'], ['Cross slope', 'percent'], 'Roughness n', ['Gutter depression', 'small'], ['Gutter width', 'length'], 'Sides', ['Backing width', 'length'], ['Backing slope', 'percent'], 'Backing n']],
  RDII: ['RDII', ['Unit hydrograph', ['Sewer area', 'area']]],
};
/** Sections whose rows are named by their first two words, such as a node and what flows into it. */
const PAIRS: Partial<Record<Section, readonly [Kind, readonly Column[]]>> = {
  INFLOWS: ['Inflow', ['Time series', 'Type', 'Units factor', 'Scale factor', 'Baseline', 'Baseline pattern']],
  DWF: ['Dry weather flow', ['Average', 'Pattern 1', 'Pattern 2', 'Pattern 3', 'Pattern 4']],
  LID_USAGE: ['LID in use', ['Number of units', ['Area of each', ''], ['Width of each', 'length'], ['Full at the start', 'percent'], ['Impervious area treated', 'percent'], 'Returns to pervious', 'Report file', 'Drains to', ['Pervious area treated', 'percent']]],
  LID_CONTROLS: ['LID design', []],
  SNOWPACKS: ['Snow pack', []],
  BUILDUP: ['Land use', ['Buildup function', 'C1', 'C2', 'C3', 'Per']],
  WASHOFF: ['Land use', ['Washoff function', 'C1', 'C2', ['Cleaning', 'percent'], ['BMP', 'percent']]],
  TREATMENT: ['Treatment', []],
  GWF: ['Groundwater', []],
  INLETS: ['Street inlet', []],
};
/**
 * Sections that are a list of settings, each named by its first word. The three of the climate have some of those words in
 * common, such as the TIMESERIES of the evaporation and of the temperature, so there the section goes before the word.
 */
const SETTINGS: Partial<Record<Section, readonly [kind: Kind, section: string]>> = {
  OPTIONS: ['Option', ''], EVAPORATION: ['Climate', 'Evaporation '], TEMPERATURE: ['Climate', 'Temperature '], ADJUSTMENTS: ['Climate', 'Adjustments '], REPORT: ['Report setting', ''],
};
/** Settings of which a file has many: one for each subcatchment, or one for each kind of ground. */
const NAMED_SETTINGS = ['ADC', 'N-PERV', 'DSTORE', 'INFIL'];
/** Settings whose list can go on over many lines. */
const LONG_SETTINGS = ['SUBCATCHMENTS', 'NODES', 'LINKS'];
/** Sections where one thing takes many rows, compared row by row. */
const LISTS: Partial<Record<Section, Kind>> = {
  PATTERNS: 'Pattern', HYDROGRAPHS: 'Unit hydrograph',
};

const INFILTRATION: Record<string, readonly Column[]> = {
  HORTON: [['Maximum infiltration', 'rate'], ['Minimum infiltration', 'rate'], 'Decay constant', 'Drying time (days)', ['Maximum volume', 'small']],
  GREEN_AMPT: [['Suction head', 'small'], ['Conductivity', 'rate'], 'Initial deficit'],
  CURVE_NUMBER: ['Curve number', ['Conductivity', 'rate'], 'Drying time (days)'],
};
const methodOf = (word: string): string | null => {
  const method = key(word).replace(/^MODIFIED_/, '');
  return method in INFILTRATION ? method : null;
};

/** Sections that only place things on the map. SWMM does not calculate with them. */
export const DRAWING: readonly Section[] = ['COORDINATES', 'VERTICES', 'POLYGONS', 'SYMBOLS', 'LABELS', 'BACKDROP', 'MAP', 'PROFILES'];

/** The routing step may be written as 30 or as 0:00:30. */
const secondsOf = (text = ''): string => (text.includes(':') ? String(Math.round((hoursOf(text) ?? 0) * 3600)) : text);

const idOf = (kind: Kind, name: string): string => `${kind}\n${key(name)}`;

export function partsOf(model: Model): Map<string, Part> {
  const parts = new Map<string, Part>();
  /** Which kind of link a cross-section belongs to. */
  const links = new Map<string, Kind>();
  const part = (kind: Kind, name: string): Part => {
    const id = idOf(kind, name);
    const found = parts.get(id) ?? { kind, name, values: new Map() };
    parts.set(id, found);
    return found;
  };
  const put = (to: Part, columns: readonly Column[], cells: Row): void => cells.forEach((text, i) => {
    const column = columns[i] ?? `Value ${i + 2}`;
    const [label, unit] = typeof column === 'string' ? [column, '' as Unit] : column;
    to.values.set(label, { text, unit });
  });

  for (const [section, [kind, columns]] of Object.entries(COLUMNS) as [Section, readonly [Kind, readonly Column[]]][]) {
    for (const [name = '', ...cells] of rowsOf(model, section)) {
      put(part(kind, name), columns, cells);
      if (['CONDUITS', 'PUMPS', 'ORIFICES', 'WEIRS'].includes(section)) links.set(key(name), kind);
    }
  }
  for (const [name = '', from = '', to = '', offset = '', type = '', ...rest] of rowsOf(model, 'OUTLETS')) {
    links.set(key(name), 'Outlet');
    put(part('Outlet', name), ['From', 'To', ['Offset', 'length'], 'Rating', ...(key(type).startsWith('TAB') ? ['Curve', 'Flap gate'] : ['Coefficient', 'Exponent', 'Flap gate'])], [from, to, offset, type, ...rest]);
  }
  for (const [name = '', shape = '', ...cells] of rowsOf(model, 'XSECTIONS')) {
    const own: readonly Column[] = ({
      IRREGULAR: ['Transect'], STREET: ['Street'], CUSTOM: [HEIGHT, 'Shape curve', 'Barrels'],
      CIRCULAR: [HEIGHT, 'Size 2', 'Size 3', 'Size 4', 'Barrels', 'Culvert code'],
    } as Record<string, readonly Column[]>)[key(shape)] ?? [HEIGHT, 'Size 2', 'Size 3', 'Size 4', 'Barrels', 'Culvert code'];
    put(part(links.get(key(name)) ?? 'Conduit', name), ['Shape', ...own], [shape, ...cells]);
  }
  for (const [name = '', elevation = '', depth = '', initial = '', shape = '', ...rest] of rowsOf(model, 'STORAGE')) {
    const shaped = key(shape).startsWith('TAB') ? ['Storage curve'] : ['Size 1', 'Size 2', 'Size 3'];
    put(part('Storage', name), [...NODE, 'Shape', ...shaped, ['Surcharge depth', 'length'], 'Evaporation factor', 'Suction head', 'Conductivity', 'Initial deficit'], [elevation, depth, initial, shape, ...rest]);
  }
  for (const [name = '', elevation = '', type = '', ...rest] of rowsOf(model, 'OUTFALLS')) {
    const stage: readonly Column[] = ({ FIXED: [['Water level', 'length']], TIDAL: ['Tide curve'], TIMESERIES: ['Time series'] } as Record<string, readonly Column[]>)[key(type)] ?? [];
    put(part('Outfall', name), [['Invert elevation', 'length'], 'Type', ...stage, 'Flap gate', 'Water goes to'], [elevation, type, ...rest]);
  }
  for (const [name = '', elevation = '', link = '', type = '', ...rest] of rowsOf(model, 'DIVIDERS')) {
    const own = ({ OVERFLOW: 0, CUTOFF: 1, TABULAR: 1, WEIR: 3 } as Record<string, number>)[key(type)] ?? 0;
    put(part('Divider', name), [['Invert elevation', 'length'], 'Diverts to', 'Type', ...['Setting 1', 'Setting 2', 'Setting 3'].slice(0, own), ...NODE.slice(1), ['Surcharge depth', 'length'], 'Ponded area'], [elevation, link, type, ...rest]);
  }
  for (const [name = '', form = '', interval = '', factor = '', source = '', ...rest] of rowsOf(model, 'RAINGAGES')) {
    put(part('Rain gauge', name), ['Records', 'Interval', 'Snow factor', 'Source', ...(key(source) === 'FILE' ? ['File', 'Station', 'Units', 'Start'] : ['Time series'])], [form, interval, factor, source, ...rest]);
  }
  const usual = methodOf(optionOf(model, 'INFILTRATION')) ?? 'HORTON';
  for (const [name = '', ...cells] of rowsOf(model, 'INFILTRATION')) {
    const own = methodOf(cells.at(-1) ?? '');
    put(part('Subcatchment', name), INFILTRATION[own ?? usual] as readonly Column[], own ? cells.slice(0, -1) : cells);
    if (own) part('Subcatchment', name).values.set('Infiltration method', { text: cells.at(-1) as string, unit: '' });
  }
  for (const [section, label, unit] of [['COVERAGES', 'Land use', 'percent'], ['LOADINGS', 'Starts with', '']] as const) {
    for (const [name = '', ...pairs] of rowsOf(model, section)) {
      for (let i = 0; i < pairs.length; i += 2) part('Subcatchment', name).values.set(`${label}: ${pairs[i]}`, { text: pairs[i + 1] ?? '', unit });
    }
  }
  for (const [section, [kind, columns]] of Object.entries(PAIRS) as [Section, readonly [Kind, readonly Column[]]][]) {
    for (const [name = '', what = '', ...cells] of rowsOf(model, section)) put(part(kind, `${name} ${what}`.trim()), columns, cells);
  }
  for (const [name = '', inlet = '', node = '', ...cells] of rowsOf(model, 'INLET_USAGE')) {
    put(part('Conduit', name), ['Inlet', 'Inlet sends water to', 'Inlets on each side', ['Clogged', 'percent'], 'Flow limit', 'Local depression', 'Local width', 'Placement'], [inlet, node, ...cells]);
  }
  for (const [section, [kind, before]] of Object.entries(SETTINGS) as [Section, readonly [Kind, string]][]) {
    // The parts that are reported add up over the lines that name them, in whatever order. ALL and NONE go for all of
    // them, and the last line says which of the three it is (report_readOptions in report.c).
    const lists = new Map<Part, { names: Map<string, string>; word: string }>();
    for (const [name = '', ...cells] of rowsOf(model, section)) {
      const which = kind === 'Climate' && NAMED_SETTINGS.includes(key(name)) ? ` ${cells.shift() ?? ''}` : '';
      const setting = part(kind, `${before}${name}${which}`);
      if (section === 'REPORT' && LONG_SETTINGS.includes(key(name))) {
        const list = lists.get(setting) ?? { names: new Map(), word: '' };
        lists.set(setting, list);
        list.word = ['ALL', 'NONE'].find((word) => word === key(cells[0] ?? '')) ?? '';
        if (list.word === '') for (const cell of cells) list.names.set(key(cell), cell);
      } else setting.values.set('Setting', { text: key(name) === 'ROUTING_STEP' ? secondsOf(cells[0]) : cells.join(' '), unit: '' });
    }
    for (const [setting, { names, word }] of lists) {
      const sorted = [...names.keys()].sort().map((name) => names.get(name) as string);
      setting.values.set('Setting', { text: word === 'ALL' ? word : [...sorted, word].filter((one) => one !== '').join(' '), unit: '' });
    }
  }
  for (const [section, kind] of Object.entries(LISTS) as [Section, Kind][]) {
    const counts = new Map<string, number>();
    for (const [name = '', ...cells] of rowsOf(model, section)) {
      const count = (counts.get(key(name)) ?? 0) + 1;
      counts.set(key(name), count);
      part(kind, name).values.set(`Row ${count}`, { text: cells.join(' '), unit: '' });
    }
  }
  // The same series or curve may be written with one pair of numbers on a line or with many.
  for (const [name = ''] of rowsOf(model, 'TIMESERIES')) part('Time series', name);
  for (const [name, { readings, file, unread }] of seriesOf(model)) {
    const { values } = part('Time series', name);
    if (file !== null) values.set('File', { text: file, unit: '' });
    readings.forEach(({ day, hour, value }, i) => values.set(`Row ${i + 1}`, { text: `${momentOf((day ?? 0) + hour, day !== null)} ${value}`, unit: '' }));
    // A line that SWMM stops at counts as it is written, or a change to it would go unseen.
    unread.forEach((row, i) => values.set(`Row ${readings.length + i + 1}`, { text: row.slice(1).join(' '), unit: '' }));
  }
  const curves = new Map<string, string[]>();
  for (const [name = '', ...cells] of rowsOf(model, 'CURVES')) {
    curves.set(key(name), [...(curves.get(key(name)) ?? []), ...cells]);
    part('Curve', name);
  }
  for (const [name, cells] of curves) {
    const { values } = part('Curve', name);
    if (numberOf(cells[0]) === null) values.set('Type', { text: cells.shift() ?? '', unit: '' });
    for (let i = 0; i < cells.length; i += 2) values.set(`Row ${i / 2 + 1}`, { text: cells.slice(i, i + 2).join(' '), unit: '' });
  }
  let transect: Part | null = null;
  let roughness = '';
  const cuts: Row[] = [];
  for (const row of rowsOf(model, 'TRANSECTS')) {
    const [code = ''] = row;
    if (key(code) === 'NC') roughness = row.slice(1).join(' ');
    else if (key(code) === 'X1') {
      transect = part('Transect', row[1] ?? '');
      transect.values.set('Roughness', { text: roughness, unit: '' });
      transect.values.set('Banks and factors', { text: row.slice(2).join(' '), unit: '' });
      cuts.length = 0;
    } else if (transect) {
      cuts.push(row);
      transect.values.set(`Row ${cuts.length}`, { text: row.slice(1).join(' '), unit: '' });
    }
  }
  let rule: Part | null = null;
  for (const row of rowsOf(model, 'CONTROLS')) {
    if (key(row[0] as string) === 'RULE') rule = part('Control rule', row.slice(1).join(' '));
    else {
      rule ??= part('Control rule', 'Before the first rule');
      rule.values.set(`Row ${rule.values.size + 1}`, { text: row.join(' '), unit: '' });
    }
  }
  for (const [what = '', name = '', ...cells] of rowsOf(model, 'TAGS')) part('Tag', `${what} ${name}`).values.set('Tag', { text: cells.join(' '), unit: '' });
  for (const [use = '', what = '', ...cells] of rowsOf(model, 'FILES')) part('File', `${use} ${what}`).values.set('Path', { text: cells.join(' '), unit: '' });
  rowsOf(model, 'EVENTS').forEach((row, i) => part('Event', String(i + 1)).values.set('From and to', { text: row.join(' '), unit: '' }));
  rowsOf(model, 'TITLE').forEach((row, i) => part('Title', 'Title').values.set(`Row ${i + 1}`, { text: row.join(' '), unit: '' }));
  return parts;
}

/** The unit as the model means it. */
export function unitText(unit: Unit, model: Model): string {
  const metric = isMetric(model);
  switch (unit) {
    case 'length': return metric ? 'm' : 'ft';
    case 'small': return metric ? 'mm' : 'in';
    case 'area': return metric ? 'ha' : 'ac';
    case 'rate': return metric ? 'mm/h' : 'in/h';
    case 'flow': return flowUnits(model);
    case 'percent': return '%';
    default: return '';
  }
}
