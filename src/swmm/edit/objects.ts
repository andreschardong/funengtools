// Building a model: adding, moving, renaming and taking out its parts. Every change gives a new text and leaves the old
// one whole, which is what undo steps back to.
import { isMetric, key, optionOf, rowsOf } from '../../compare/model';
import type { Model, Row, Section } from '../../compare/model';
import { networkOf } from '../app/network';
import type { LinkKind, NodeKind, Point } from '../app/network';
import { addRows, changeLines, changeRows, modelOf, once, replaceRows, rowsNamed, rowsThrough } from './doc';
import type { Doc } from './doc';
import { leastStep, lengthWord } from './tables';

export type Kind = NodeKind | LinkKind | 'subcatchment' | 'gage';
export type Family = 'node' | 'link' | 'subcatchment' | 'gage';
export interface Ref { kind: Kind; id: string }

export const HOME: Record<Kind, Section> = {
  junction: 'JUNCTIONS', outfall: 'OUTFALLS', storage: 'STORAGE', divider: 'DIVIDERS', conduit: 'CONDUITS', pump: 'PUMPS', orifice: 'ORIFICES', weir: 'WEIRS',
  outlet: 'OUTLETS', subcatchment: 'SUBCATCHMENTS', gage: 'RAINGAGES',
};
const FAMILIES: Record<Family, readonly Kind[]> = {
  node: ['junction', 'outfall', 'storage', 'divider'], link: ['conduit', 'pump', 'orifice', 'weir', 'outlet'], subcatchment: ['subcatchment'], gage: ['gage'],
};
export const familyOf = (kind: Kind): Family => (Object.keys(FAMILIES) as Family[]).find((family) => FAMILIES[family].includes(kind)) as Family;
export const sameRef = (a: Ref | null, b: Ref | null): boolean => a === b || (a !== null && b !== null && familyOf(a.kind) === familyOf(b.kind) && key(a.id) === key(b.id));

export const named = (id: string) => (row: Row): boolean => row[0] !== undefined && key(row[0]) === key(id);
/** The rows of a section by name: the first of a name, or the last where a later line wins. */
const byName = (model: Model, section: Section, last: boolean): Map<string, Row> => once(model, `${last ? 'last' : 'first'}:${section}`, () => {
  const found = new Map<string, Row>();
  for (const row of rowsOf(model, section)) if (row[0] !== undefined && (last || !found.has(key(row[0])))) found.set(key(row[0]), row);
  return found;
});
export const rowOf = (model: Model, section: Section, id: string): Row | undefined => byName(model, section, false).get(key(id));
export const lastRowOf = (model: Model, section: Section, id: string): Row | undefined => byName(model, section, true).get(key(id));

/** The part of a family that goes by a name, with the name as the file writes it. */
export function find(model: Model, family: Family, id: string): Ref | null {
  for (const kind of FAMILIES[family]) {
    const row = rowOf(model, HOME[kind], id);
    if (row) return { kind, id: row[0] as string };
  }
  return null;
}
export const namesOf = (model: Model, family: Family): readonly string[] => once(model, `names:${family}`, () => FAMILIES[family].flatMap((kind) => rowsOf(model, HOME[kind]).flatMap(([name]) => (name === undefined ? [] : [name]))));

/** A number as the file takes it, with no more decimals than it has. */
export const write = (value: number, decimals = 3): string => String(Number(value.toFixed(decimals)));

const PREFIX: Record<Kind, string> = { junction: 'J', outfall: 'Out', storage: 'Pond', divider: 'D', conduit: 'C', pump: 'Pump', orifice: 'Or', weir: 'W', outlet: 'Outlet', subcatchment: 'S', gage: 'Gauge' };
/** The next name in the way the model already names its parts: after MH7 comes MH8. */
export function newName(model: Model, kind: Kind): string {
  const taken = new Set(namesOf(model, familyOf(kind)).map(key));
  const numbered = rowsOf(model, HOME[kind]).flatMap(([name]) => {
    const parts = name === undefined ? null : /^(.*?)(\d+)$/.exec(name);
    return parts ? [{ prefix: parts[1] as string, number: Number(parts[2]) }] : [];
  });
  const prefix = numbered.at(-1)?.prefix ?? PREFIX[kind];
  let number = numbered.reduce((most, own) => (own.prefix === prefix ? Math.max(most, own.number) : most), 0) + 1;
  while (taken.has(key(`${prefix}${number}`))) number += 1;
  return `${prefix}${number}`;
}

export type Method = 'HORTON' | 'MODIFIED_HORTON' | 'GREEN_AMPT' | 'MODIFIED_GREEN_AMPT' | 'CURVE_NUMBER';
const METHODS: readonly Method[] = ['HORTON', 'MODIFIED_HORTON', 'GREEN_AMPT', 'MODIFIED_GREEN_AMPT', 'CURVE_NUMBER'];
/** How the model lets rain soak in: Horton, unless the file says otherwise. */
export const methodOf = (model: Model, own?: string): Method => METHODS.find((method) => method === key(own ?? '')) ?? METHODS.find((method) => method === optionOf(model, 'INFILTRATION')) ?? 'HORTON';

/** The words of a new row after its name. The ends of a link are left open. */
export function template(model: Model, section: Section, method: Method = methodOf(model)): string[] {
  const metric = isMetric(model);
  const pick = (si: string, us: string): string => (metric ? si : us);
  switch (section) {
    case 'JUNCTIONS': return ['0', pick('2', '6'), '0', '0', '0'];
    case 'OUTFALLS': return ['0', 'FREE', 'NO'];
    case 'STORAGE': return ['0', pick('2', '6'), '0', 'FUNCTIONAL', pick('1000', '10000'), '0', '0', '0', '0'];
    case 'CONDUITS': return ['', '', pick('100', '400'), '0.013', '0', '0', '0', '0'];
    case 'PUMPS': return ['', '', '*', 'ON', '0', '0'];
    case 'ORIFICES': return ['', '', 'SIDE', '0', '0.65', 'NO', '0'];
    case 'WEIRS': return ['', '', 'TRANSVERSE', '0', pick('1.84', '3.33'), 'NO', '0', '0'];
    case 'OUTLETS': return ['', '', '0', 'FUNCTIONAL/DEPTH', '10', '0.5', 'NO'];
    case 'XSECTIONS': return ['CIRCULAR', pick('0.3', '1'), '0', '0', '0', '1'];
    case 'LOSSES': return ['0', '0', '0', 'NO', '0'];
    case 'SUBCATCHMENTS': return ['', '', pick('1', '5'), '25', pick('100', '500'), '0.5', '0'];
    case 'SUBAREAS': return ['0.01', '0.1', pick('1.5', '0.05'), pick('5', '0.2'), '25', 'OUTLET'];
    case 'INFILTRATION':
      if (method === 'CURVE_NUMBER') return ['80', pick('12.7', '0.5'), '7'];
      if (method === 'GREEN_AMPT' || method === 'MODIFIED_GREEN_AMPT') return [pick('90', '3.5'), pick('12.7', '0.5'), '0.25'];
      return [pick('76', '3'), pick('13', '0.5'), '4', '7', '0'];
    case 'RAINGAGES': return ['INTENSITY', '0:10', '1.0', 'TIMESERIES', ''];
    default: return [];
  }
}

/** One word of a part: what the file says, or what SWMM takes when the file says nothing. */
export const cell = (model: Model, section: Section, id: string, index: number): string => rowOf(model, section, id)?.[index] ?? template(model, section)[index - 1] ?? '';

/** Changes one word of a part. A row that is too short is filled up, and a row that is not there yet is made. */
export function setCell(doc: Doc, section: Section, id: string, index: number, value: string): Doc {
  const model = modelOf(doc);
  const defaults = template(model, section);
  const filled = (row: readonly string[]): string[] => {
    const next = [...row];
    for (let i = next.length; i < index; i += 1) next[i] = defaults[i - 1] ?? '0';
    next[index] = value;
    return next;
  };
  if (!rowOf(model, section, id)) return addRows(doc, section, [filled([id, ...defaults])]);
  let done = false;
  return changeRows(doc, section, (row) => {
    if (done || !named(id)(row)) return undefined;
    done = true;
    return filled(row);
  });
}

/** One word for each of many parts, by their names, in one pass through their section. */
export function setCells(doc: Doc, section: Section, index: number, words: ReadonlyMap<string, string>): Doc {
  const defaults = template(modelOf(doc), section);
  const filled = (row: readonly string[], value: string): string[] => {
    const next = [...row];
    for (let i = next.length; i < index; i += 1) next[i] = defaults[i - 1] ?? '0';
    next[index] = value;
    return next;
  };
  const wanted = new Map([...words].map(([id, word]) => [key(id), word]));
  const done = new Set<string>();
  const changed = changeRows(doc, section, (row) => {
    const name = key(row[0] ?? '');
    const word = wanted.get(name);
    if (word === undefined || done.has(name)) return undefined;
    done.add(name);
    return filled(row, word);
  });
  // A part without a row there yet gets one.
  return addRows(changed, section, [...words].filter(([id]) => !done.has(key(id))).map(([id, word]) => filled([id, ...defaults], word)));
}

// ---------------------------------------------------------------- rain, to start with

const STORM = [['0:00', 10], ['0:10', 20], ['0:20', 52], ['0:30', 108], ['0:40', 64], ['0:50', 34], ['1:00', 18], ['1:10', 11], ['1:20', 0]] as const;
/** A storm for a model that has none, so that it runs. Nobody measured it. */
export function addStorm(doc: Doc): { doc: Doc; series: string } {
  const model = modelOf(doc);
  const taken = new Set(rowsOf(model, 'TIMESERIES').map(([name]) => key(name ?? '')));
  let series = 'Storm';
  for (let i = 2; taken.has(key(series)); i += 1) series = `Storm${i}`;
  const metric = isMetric(model);
  return { doc: addRows(doc, 'TIMESERIES', STORM.map(([time, rate]) => [series, time, write(metric ? rate : rate / 25.4, 2)])), series };
}

export interface Made { doc: Doc; id: string }
/** What a gauge reads that had no other to go by: a series of the model, or a storm that was made up for it. */
export interface Rain { gage: string; series: string; madeUp: boolean }

/**
 * A new gauge, with the rain of the last one. The first of a model reads `free`, a series that nothing else uses (SWMM
 * stops at any other), and where there is none a made-up storm. The time between its readings is the least of the series:
 * SWMM stops at a longer one.
 */
export function addGage(doc: Doc, at: Point, decimals = 3, free?: string): Made & { rain: Rain | null } {
  const model = modelOf(doc);
  const id = rowsOf(model, 'RAINGAGES').length ? newName(model, 'gage') : 'Gauge';
  const last = rowsOf(model, 'RAINGAGES').at(-1);
  let next = doc;
  let row: string[];
  let rain: Rain | null = null;
  if (last && last.length >= 6) row = [id, ...last.slice(1)];
  else {
    let series = free;
    if (series === undefined) ({ doc: next, series } = addStorm(next));
    rain = { gage: id, series, madeUp: free === undefined };
    const least = leastStep(modelOf(next), series);
    row = [id, 'INTENSITY', least !== null && least > 0 ? lengthWord(least) : '0:10', '1.0', 'TIMESERIES', series];
  }
  next = addRows(next, 'RAINGAGES', [row]);
  return { doc: addRows(next, 'SYMBOLS', [[id, write(at.x, decimals), write(at.y, decimals)]]), id, rain };
}

/**
 * The gauges whose rain SWMM moves on through a run, by their keys: those of the subcatchments, and those that a unit
 * hydrograph names below their own line, which makes SWMM forget that they were named before it (gage.c). The rain of any
 * other gauge stands still at what it is when the run starts: its first reading, or 0 where that one is for later.
 */
export const usedGauges = (model: Model): ReadonlySet<string> => once(model, 'gauges:used', () => {
  const used = new Set<string>();
  for (const [section, row] of rowsThrough(model, ['RAINGAGES', 'HYDROGRAPHS'])) {
    if (section === 'RAINGAGES') used.delete(key(row[0] ?? ''));
    else if (row.length === 2) used.add(key(row[1] as string));
  }
  for (const row of rowsOf(model, 'SUBCATCHMENTS')) if (row[1] !== undefined) used.add(key(row[1]));
  return used;
});

// ---------------------------------------------------------------- nodes and links

const elevationOf = (model: Model, id: string): string | undefined => {
  const node = find(model, 'node', id);
  return node ? rowOf(model, HOME[node.kind], id)?.[1] : undefined;
};

/** A new node. It starts at the height of the node it is drawn from, or of the last one of its kind. */
export function addNode(doc: Doc, kind: Exclude<NodeKind, 'divider'>, at: Point, like?: string, decimals = 3): Made {
  const model = modelOf(doc);
  const id = newName(model, kind);
  const section = HOME[kind];
  const defaults = template(model, section);
  const last = rowsOf(model, section).at(-1);
  const elevation = (like === undefined ? undefined : elevationOf(model, like)) ?? last?.[1] ?? rowsOf(model, 'JUNCTIONS').at(-1)?.[1] ?? '0';
  const row = [id, elevation, ...defaults.slice(1)];
  if (kind === 'junction') row[2] = (like === undefined ? undefined : rowOf(model, 'JUNCTIONS', like)?.[2]) ?? last?.[2] ?? row[2] as string;
  return { doc: addRows(addRows(doc, section, [row]), 'COORDINATES', [[id, write(at.x, decimals), write(at.y, decimals)]]), id };
}

const along = (path: readonly Point[]): number => path.slice(1).reduce((sum, point, i) => sum + Math.hypot(point.x - (path[i] as Point).x, point.y - (path[i] as Point).y), 0);

/** A new link between two nodes. A pipe takes the size and roughness of the last pipe, and its length from the map if asked. */
export function addLink(doc: Doc, kind: LinkKind, from: string, to: string, measured: number | null = null): Made {
  const model = modelOf(doc);
  const id = newName(model, kind);
  const section = HOME[kind];
  const row = [id, from, to, ...template(model, section).slice(2)];
  const last = rowsOf(model, section).at(-1);
  let shape: string[] | null = null;
  if (kind === 'conduit') {
    if (last?.[4] !== undefined) row[4] = last[4];
    row[3] = measured !== null && measured > 0 ? write(measured, 2) : last?.[3] ?? row[3] as string;
    const lastShape = last?.[0] === undefined ? undefined : rowOf(model, 'XSECTIONS', last[0]);
    shape = lastShape ? [id, ...lastShape.slice(1)] : [id, ...template(model, 'XSECTIONS')];
  } else if (kind === 'orifice') shape = [id, 'CIRCULAR', isMetric(model) ? '0.3' : '1', '0', '0', '0'];
  else if (kind === 'weir') shape = [id, 'RECT_OPEN', isMetric(model) ? '1' : '3', isMetric(model) ? '1' : '3', '0', '0'];
  const next = addRows(doc, section, [row]);
  return { doc: shape ? addRows(next, 'XSECTIONS', [shape]) : next, id };
}

/** The other way round: what came in at one end now comes in at the other. */
export function reverse(doc: Doc, ref: Ref): Doc {
  const section = HOME[ref.kind];
  let next = changeRows(doc, section, (row) => {
    if (!named(ref.id)(row)) return undefined;
    const turned = [...row];
    [turned[1], turned[2]] = [row[2] ?? '', row[1] ?? ''];
    if (ref.kind === 'conduit' && row.length > 6) [turned[5], turned[6]] = [row[6] as string, row[5] as string];
    return turned;
  });
  const bends = rowsOf(modelOf(doc), 'VERTICES').filter(named(ref.id));
  if (bends.length > 1) next = replaceRows(next, 'VERTICES', named(ref.id), bends.toReversed());
  return next;
}

// ---------------------------------------------------------------- subcatchments

/** The area inside an outline, in the units of the map squared. */
export const areaOf = (outline: readonly Point[]): number => Math.abs(outline.reduce((sum, { x, y }, i) => {
  const next = outline[(i + 1) % outline.length] as Point;
  return sum + x * next.y - next.x * y;
}, 0)) / 2;
export const middleOf = (outline: readonly Point[]): Point => ({ x: outline.reduce((sum, { x }) => sum + x, 0) / outline.length, y: outline.reduce((sum, { y }) => sum + y, 0) / outline.length });
/** Square map units to a hectare or to an acre: a map unit is a metre or a foot. */
export const perArea = (model: Model): number => (isMetric(model) ? 10_000 : 43_560);

/**
 * A new subcatchment from its outline. It drains to the nearest node and takes the rest from the last subcatchment.
 * A model without a rain gauge gets one, or SWMM would not run it: see `addGage` for what that reads.
 */
export function addArea(doc: Doc, outline: readonly Point[], measure: boolean, decimals = 3, free?: string): Made & { rain: Rain | null } {
  let next = doc;
  let model = modelOf(next);
  let gage = rowsOf(model, 'RAINGAGES').at(-1)?.[0];
  let rain: Rain | null = null;
  const middle = middleOf(outline);
  if (gage === undefined) {
    const top = outline.reduce((best, point) => (point.y > best.y ? point : best), outline[0] as Point);
    ({ doc: next, id: gage, rain } = addGage(next, top, decimals, free));
    model = modelOf(next);
  }
  const id = newName(model, 'subcatchment');
  const last = rowsOf(model, 'SUBCATCHMENTS').at(-1);
  const { nodes } = networkOf(model);
  const outlet = nodes.reduce<{ id: string; far: number } | null>((best, node) => {
    const far = Math.hypot(node.at.x - middle.x, node.at.y - middle.y);
    return best === null || far < best.far ? { id: node.id, far } : best;
  }, null)?.id ?? last?.[2] ?? '';
  const defaults = template(model, 'SUBCATCHMENTS');
  const row = [id, gage, outlet, ...(last && last.length >= 8 ? last.slice(3, 8) : defaults.slice(2))];
  if (measure) {
    const size = areaOf(outline);
    row[3] = write(size / perArea(model), 4);
    // A first guess that the engineer will want to change: as wide as a square of the same size.
    row[5] = write(Math.sqrt(size), 1);
  }
  next = addRows(next, 'SUBCATCHMENTS', [row]);
  const lastOf = (section: Section): string[] => {
    const own = last?.[0] === undefined ? undefined : rowOf(model, section, last[0]);
    return own ? own.slice(1) : template(model, section);
  };
  next = addRows(next, 'SUBAREAS', [[id, ...lastOf('SUBAREAS')]]);
  next = addRows(next, 'INFILTRATION', [[id, ...lastOf('INFILTRATION')]]);
  return { doc: setOutline(next, id, outline, decimals), id, rain };
}

// ---------------------------------------------------------------- places

const xy = (id: string, { x, y }: Point, decimals: number): string[] => [id, write(x, decimals), write(y, decimals)];
export const place = (doc: Doc, ref: Ref, at: Point, decimals = 3): Doc => replaceRows(doc, ref.kind === 'gage' ? 'SYMBOLS' : 'COORDINATES', named(ref.id), [xy(ref.id, at, decimals)]);
export const setOutline = (doc: Doc, id: string, outline: readonly Point[], decimals = 3): Doc => replaceRows(doc, 'POLYGONS', named(id), outline.map((point) => xy(id, point, decimals)));
export const setBends = (doc: Doc, id: string, bends: readonly Point[], decimals = 3): Doc => replaceRows(doc, 'VERTICES', named(id), bends.map((point) => xy(id, point, decimals)));

/** Takes the lengths of the pipes at a node from the map, after the node moved. */
export function measure(doc: Doc, node: string): Doc {
  const model = modelOf(doc);
  const paths = new Map(networkOf(model).links.map(({ id, path }) => [key(id), path]));
  return changeRows(doc, 'CONDUITS', (row) => {
    if (key(row[1] ?? '') !== key(node) && key(row[2] ?? '') !== key(node)) return undefined;
    const path = paths.get(key(row[0] as string));
    const length = path ? along(path) : 0;
    if (length <= 0) return undefined;
    const next = [...row];
    next[3] = write(length, 2);
    return next;
  });
}
export const lengthOf = along;

// ---------------------------------------------------------------- taking out

const LINKS: readonly Section[] = ['CONDUITS', 'PUMPS', 'ORIFICES', 'WEIRS', 'OUTLETS'];
const TAG: Record<Family, string> = { node: 'NODE', link: 'LINK', subcatchment: 'SUBCATCH', gage: 'GAGE' };
const OWN: Record<Family, readonly Section[]> = {
  node: ['COORDINATES', 'INFLOWS', 'DWF', 'RDII', 'TREATMENT'],
  link: ['XSECTIONS', 'LOSSES', 'VERTICES'],
  subcatchment: ['SUBAREAS', 'INFILTRATION', 'POLYGONS', 'LID_USAGE', 'GROUNDWATER', 'GWF', 'COVERAGES', 'LOADINGS'],
  gage: ['SYMBOLS'],
};

function dropOne(doc: Doc, { kind, id }: Ref): Doc {
  const family = familyOf(kind);
  const drop = (row: Row): null | undefined => (named(id)(row) ? null : undefined);
  let next = changeRows(doc, HOME[kind], drop);
  for (const section of OWN[family]) next = changeRows(next, section, drop);
  return changeRows(next, 'TAGS', (row) => (key(row[0] ?? '') === TAG[family] && key(row[1] ?? '') === key(id) ? null : undefined));
}

export interface Removed {
  doc: Doc;
  /** The links that went with a node. */
  also: Ref[];
  /** Subcatchments that now drain to nothing, or have no rain. */
  left: string[];
  /** Unit hydrographs that answered to the rain of a gauge that went, and have no other. SWMM stops at one that names it still. */
  unheard: string[];
  /** Unit hydrographs that name no gauge, where the first of the model went: SWMM has them answer to the one that is first now. */
  moved: { names: string[]; gauge: string } | null;
}

/** What becomes of the unit hydrographs that answer to one of some gauges, given by their keys, when those go. One that names none answers to the first of the model. */
function without(model: Model, gone: ReadonlySet<string>): Pick<Removed, 'unheard' | 'moved'> {
  if (gone.size === 0) return { unheard: [], moved: null };
  const gauges = namesOf(model, 'gage');
  const next = gauges.find((gauge) => !gone.has(key(gauge)));
  const isFirst = gauges[0] !== undefined && gone.has(key(gauges[0]));
  const all = [...rowsNamed(model, 'HYDROGRAPHS').values()].map((rows) => ({ name: rows[0]?.[0] as string, own: rows.filter((row) => row.length === 2) }));
  const bare = isFirst ? all.filter(({ own }) => own.length === 0).map(({ name }) => name) : [];
  return {
    unheard: all.filter(({ name, own }) => own.some((row) => gone.has(key(row[1] as string))) || (next === undefined && bare.includes(name))).map(({ name }) => name),
    moved: next === undefined || bare.length === 0 ? null : { names: bare, gauge: next },
  };
}

export function remove(doc: Doc, ref: Ref): Removed {
  const model = modelOf(doc);
  const family = familyOf(ref.kind);
  const at = (index: number) => (row: Row): boolean => key(row[index] ?? '') === key(ref.id);
  const also: Ref[] = family !== 'node' ? [] : FAMILIES.link.flatMap((kind) => rowsOf(model, HOME[kind]).filter((row) => at(1)(row) || at(2)(row)).map((row) => ({ kind, id: row[0] as string })));
  const areas = rowsOf(model, 'SUBCATCHMENTS');
  // A subcatchment may drain to another one, unless a node has that name: SWMM looks for the node first.
  const left = family === 'gage' ? areas.filter(at(1))
    : family === 'node' ? areas.filter(at(2))
      : family === 'subcatchment' && !find(model, 'node', ref.id) ? areas.filter((row) => at(2)(row) && !at(0)(row)) : [];
  return { doc: [...also, ref].reduce(dropOne, doc), also, left: left.map((row) => row[0] as string), ...without(model, new Set(family === 'gage' ? [key(ref.id)] : [])) };
}

/**
 * Takes several parts out at once, in one pass through the file: what `remove` does for one, for all of them. The links
 * of a node that goes go with it, and a subcatchment that stays is named when it loses its rain or the place it drains to,
 * a unit hydrograph when it loses its gauge.
 */
export function removeMany(doc: Doc, refs: readonly Ref[]): Removed {
  const model = modelOf(doc);
  const gone: Record<Family, Set<string>> = { node: new Set(), link: new Set(), subcatchment: new Set(), gage: new Set() };
  const home = new Map<Kind, Set<string>>();
  const take = ({ kind, id }: Ref): void => {
    gone[familyOf(kind)].add(key(id));
    home.set(kind, (home.get(kind) ?? new Set()).add(key(id)));
  };
  refs.forEach(take);
  const also: Ref[] = [];
  for (const kind of FAMILIES.link) {
    for (const [id, from, to] of rowsOf(model, HOME[kind])) {
      if (id === undefined || gone.link.has(key(id))) continue;
      if (gone.node.has(key(from ?? '')) || gone.node.has(key(to ?? ''))) also.push({ kind, id });
    }
  }
  also.forEach(take);
  // A subcatchment may drain to another one, unless a node has that name: SWMM looks for the node first.
  const drained = (outlet: string): boolean => gone.node.has(key(outlet)) || (gone.subcatchment.has(key(outlet)) && !find(model, 'node', outlet));
  const left = rowsOf(model, 'SUBCATCHMENTS')
    .filter(([id, gauge, outlet]) => id !== undefined && !gone.subcatchment.has(key(id)) && (gone.gage.has(key(gauge ?? '')) || drained(outlet ?? '')))
    .map((row) => row[0] as string);

  let next = doc;
  for (const [kind, names] of home) next = changeRows(next, HOME[kind], (row) => (row[0] !== undefined && names.has(key(row[0])) ? null : undefined));
  for (const family of Object.keys(gone) as Family[]) {
    const names = gone[family];
    if (names.size === 0) continue;
    for (const section of OWN[family]) next = changeRows(next, section, (row) => (row[0] !== undefined && names.has(key(row[0])) ? null : undefined));
    next = changeRows(next, 'TAGS', (row) => (key(row[0] ?? '') === TAG[family] && names.has(key(row[1] ?? '')) ? null : undefined));
  }
  return { doc: next, also, left, ...without(model, gone.gage) };
}

// ---------------------------------------------------------------- names

/** Where the file names a part of each family, besides the row that makes it. */
const NAMED_IN: Record<Family, readonly (readonly [Section, number])[]> = {
  node: [['COORDINATES', 0], ...LINKS.flatMap((section) => [[section, 1], [section, 2]] as const), ['SUBCATCHMENTS', 2], ['INFLOWS', 0], ['DWF', 0], ['RDII', 0], ['TREATMENT', 0], ['GROUNDWATER', 2], ['INLET_USAGE', 2]],
  link: [['XSECTIONS', 0], ['LOSSES', 0], ['VERTICES', 0], ['DIVIDERS', 2], ['INLET_USAGE', 0]],
  subcatchment: [['SUBAREAS', 0], ['INFILTRATION', 0], ['POLYGONS', 0], ['LID_USAGE', 0], ['GROUNDWATER', 0], ['GWF', 0], ['COVERAGES', 0], ['LOADINGS', 0]],
  gage: [['SYMBOLS', 0], ['SUBCATCHMENTS', 1]],
};
/** The words of a control rule that a name follows. */
const RULE_WORDS: Record<Family, string> = { node: 'NODE', link: 'LINK|CONDUIT|PUMP|ORIFICE|WEIR|OUTLET', subcatchment: 'SUBCATCH', gage: 'GAGE' };
/** A name as a regular expression finds it. */
export const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** What is wrong with a name, or null. SWMM tells names apart without looking at capitals. */
export function nameProblem(model: Model, ref: Ref, name: string): string | null {
  if (name === '') return 'It needs a name.';
  if (/[\s";]/.test(name)) return 'A name has no blanks, quotes or semicolons.';
  if (name.startsWith('[')) return 'A name cannot start with a bracket.';
  const taken = find(model, familyOf(ref.kind), name);
  return taken && key(name) !== key(ref.id) ? `There is already a ${taken.kind === 'gage' ? 'rain gauge' : taken.kind} named ${taken.id}.` : null;
}

export function rename(doc: Doc, ref: Ref, name: string): Doc {
  if (name === ref.id) return doc;
  const model = modelOf(doc);
  const family = familyOf(ref.kind);
  const swap = (index: number) => (row: Row): string[] | undefined => {
    if (key(row[index] ?? '') !== key(ref.id)) return undefined;
    const next = [...row];
    next[index] = name;
    return next;
  };
  let next = changeRows(doc, HOME[ref.kind], swap(0));
  for (const [section, index] of NAMED_IN[family]) next = changeRows(next, section, swap(index));
  // A subcatchment may drain to another one. SWMM looks for a node of that name first.
  if (family === 'subcatchment' && !find(model, 'node', ref.id)) next = changeRows(next, 'SUBCATCHMENTS', swap(2));
  // A unit hydrograph names its rain gauge on a line of two words. Its other lines have a month there.
  if (family === 'gage') next = changeRows(next, 'HYDROGRAPHS', (row) => (row.length === 2 ? swap(1)(row) : undefined));
  next = changeRows(next, 'TAGS', (row) => (key(row[0] ?? '') === TAG[family] ? swap(1)(row) : undefined));
  if (family === 'link') next = changeRows(next, 'PROFILES', (row) => (row.slice(1).some((word) => key(word) === key(ref.id)) ? row.map((word, i) => (i > 0 && key(word) === key(ref.id) ? name : word)) : undefined));
  // A longer word is the same to SWMM, and a name can stand in quotes.
  const inRule = new RegExp(`((?:^|\\s)(?:${RULE_WORDS[family]})\\S*\\s+)(?:"${escaped(ref.id)}"|${escaped(ref.id)}(?=\\s|$))`, 'gi');
  return changeLines(next, 'CONTROLS', (line) => {
    const at = line.indexOf(';');
    const [rule, note] = at < 0 ? [line, ''] : [line.slice(0, at), line.slice(at)];
    return `${rule.replace(inRule, (_all, word: string) => `${word}${name}`)}${note}`;
  });
}

// ---------------------------------------------------------------- options

/** An option as the file writes it, or nothing. */
export const optionText = (model: Model, name: string): string => rowsOf(model, 'OPTIONS').findLast(([option]) => option !== undefined && key(option) === name)?.[1] ?? '';

export function setOption(doc: Doc, name: string, value: string): Doc {
  if (!rowsOf(modelOf(doc), 'OPTIONS').some(([option]) => key(option ?? '') === name)) return addRows(doc, 'OPTIONS', [[name, value]]);
  return changeRows(doc, 'OPTIONS', (row) => (key(row[0] ?? '') === name ? [row[0] as string, value, ...row.slice(2)] : undefined));
}

/** What the model would stop SWMM with, in plain words, before SWMM says it in its own. */
export function troubleOf(model: Model): string[] {
  const nodes = namesOf(model, 'node');
  if (nodes.length === 0) return ['There are no nodes yet. Put a junction on the map, then an outfall, then a pipe between them.'];
  const found: string[] = [];
  if (rowsOf(model, 'OUTFALLS').length === 0) found.push('There is no outfall. SWMM needs one place where the water leaves.');
  const known = new Set(nodes.map(key));
  const areas = new Set(namesOf(model, 'subcatchment').map(key));
  const gages = new Set(namesOf(model, 'gage').map(key));
  const nowhere = rowsOf(model, 'SUBCATCHMENTS').filter((row) => !known.has(key(row[2] ?? '')) && !areas.has(key(row[2] ?? ''))).map((row) => row[0] as string);
  if (nowhere.length) found.push(`${nowhere.slice(0, 3).join(', ')}${nowhere.length > 3 ? ` and ${nowhere.length - 3} more` : ''} ${nowhere.length === 1 ? 'drains' : 'drain'} to nothing. Give ${nowhere.length === 1 ? 'it' : 'each'} an outlet.`);
  const dry = rowsOf(model, 'SUBCATCHMENTS').filter((row) => !gages.has(key(row[1] ?? ''))).map((row) => row[0] as string);
  if (dry.length) found.push(`${dry.slice(0, 3).join(', ')}${dry.length > 3 ? ` and ${dry.length - 3} more` : ''} ${dry.length === 1 ? 'has' : 'have'} no rain gauge.`);
  return found;
}
