// What a person can change about each part of a model, with the words and units to show for it. The columns are those of
// SWMM's input file; the words are for somebody who has not read its manual this week.
import { flowUnits, hasElevationOffsets, isMetric, key, numberOf, rowsOf } from '../../compare/model';
import type { Model, Row, Section } from '../../compare/model';
import { hoursOf } from '../../compare/rain';
import { addRows, changeRows, modelOf, once, replaceRows, setTitle, titleOf } from './doc';
import type { Doc } from './doc';
import { HOME, addStorm, cell, familyOf, find, lastRowOf, methodOf, named, namesOf, optionText, place, rowOf, setCell, setOption, template, write } from './objects';
import type { Kind, Ref } from './objects';
import { evaporationOf, fileOfRates, idleRecovery, setDryOnly, setEvaporation, setEvaporationKind, setEvaporationMonths, setEvaporationReadings, setEvaporationSeries, setRecovery, startTrouble } from './evaporation';
import { gaugeStops } from './gauges';
import { clashOf, patternsOf, seriesFor, tablesOf, takenLabel } from './named';
import type { SeriesUse } from './named';
import { aquifersOf, flowFormulas, groundwaterOf, groundwaterValue, setGroundwater } from './groundwater';
import { hydrographsOf, leakOf, setLeak } from './rdii';
import { airOf, packOf, setPack, snowpacksOf } from './snow';
import { slopeFor } from './slopes';
import type { GroundwaterField } from './groundwater';
import { coverOf, landusesOf, loadOf, massOf, pollutantsOf, setCover, setLoad } from './quality';
import { addTransect, transectsOf } from './transects';
import { curveOf, curvesOf, freeName, plain, seriesNamed, seriesOf, setCurve, setSeries, setSeriesFile } from './tables';
import type { Outcome } from './tables';

export interface Field {
  id: string;
  label: string;
  type: 'number' | 'text' | 'choice' | 'date' | 'table';
  value: string;
  unit?: string;
  choices?: readonly (readonly [value: string, label: string])[];
  hint?: string;
  /**
   * Where the value is in the file, when the field is one word of one row and changing it changes nothing else, with
   * the word that the file gets for what was typed, or what is wrong with it.
   */
  at?: { section: Section; index: number; read: (typed: string) => { word: string } | { problem: string } };
  set: (doc: Doc, typed: string) => Outcome;
}
export interface Group { title: string; fields: Field[] }

const FLOW: Record<string, string> = { CFS: 'cfs', GPM: 'gpm', MGD: 'MGD', CMS: 'm³/s', LPS: 'L/s', MLD: 'ML/d' };
export interface Units { metric: boolean; length: string; area: string; plan: string; depth: string; rate: string; flow: string }
export const unitsOf = (model: Model): Units => {
  const metric = isMetric(model);
  return { metric, length: metric ? 'm' : 'ft', area: metric ? 'ha' : 'ac', plan: metric ? 'm²' : 'ft²', depth: metric ? 'mm' : 'in', rate: metric ? 'mm/h' : 'in/h', flow: FLOW[flowUnits(model)] ?? flowUnits(model) };
};

export const NAMES: Record<Kind, string> = {
  junction: 'Junction', outfall: 'Outfall', storage: 'Storage', divider: 'Divider', conduit: 'Pipe', pump: 'Pump', orifice: 'Orifice', weir: 'Weir', outlet: 'Outlet',
  subcatchment: 'Subcatchment', gage: 'Rain gauge',
};

type Check = (value: number) => string | null;
const notBelow = (least: number): Check => (value) => (value < least ? `It cannot be less than ${least}.` : null);
const over = (least: number): Check => (value) => (value <= least ? `It has to be more than ${least}.` : null);
const within = (least: number, most: number): Check => (value) => (value < least || value > most ? `It has to be from ${least} to ${most}.` : null);

/** The number that was typed, as the file takes it, or what is wrong with it. */
function typedNumber(typed: string, check?: Check): { word: string } | { problem: string } {
  const word = plain(typed.trim());
  const value = numberOf(word);
  if (value === null) return { problem: word === '' ? 'It needs a number.' : `${word} is not a number.` };
  const wrong = check?.(value);
  return wrong ? { problem: wrong } : { word };
}

const YES_NO = [['NO', 'No'], ['YES', 'Yes']] as const;
const words = (choices: readonly string[]): [string, string][] => choices.map((word) => [word, `${word.charAt(0)}${word.slice(1).toLowerCase().replaceAll('_', ' ')}`]);
/** The choices with the one the file has among them, whatever its capitals, even when SWMM would not know it. */
function chosen(value: string, choices: readonly (readonly [string, string])[], keyword: boolean): { value: string; choices: readonly (readonly [string, string])[] } {
  const found = choices.find(([choice]) => key(choice) === key(value));
  if (found) return { value: found[0], choices };
  const shown = keyword ? key(value) : value;
  return { value: shown, choices: [[shown, shown === '' ? 'None yet' : `${shown} (not in the model)`], ...choices] };
}

const SHAPES: Record<string, readonly string[]> = {
  CIRCULAR: ['Diameter'], FORCE_MAIN: ['Diameter', 'Roughness of the main'], FILLED_CIRCULAR: ['Diameter', 'Depth of sediment'], RECT_CLOSED: ['Height', 'Width'],
  RECT_OPEN: ['Height', 'Width'], TRAPEZOIDAL: ['Height', 'Bottom width', 'Left slope, run to rise', 'Right slope, run to rise'], TRIANGULAR: ['Height', 'Top width'],
  HORIZ_ELLIPSE: ['Height', 'Width'], VERT_ELLIPSE: ['Height', 'Width'], ARCH: ['Height', 'Width'], PARABOLIC: ['Height', 'Top width'], POWER: ['Height', 'Top width', 'Exponent'],
  RECT_TRIANGULAR: ['Height', 'Top width', 'Height of the triangle'], RECT_ROUND: ['Height', 'Top width', 'Radius of the bottom'],
  MODBASKETHANDLE: ['Height', 'Bottom width', 'Radius of the top'], EGG: ['Height'], HORSESHOE: ['Height'], GOTHIC: ['Height'], CATENARY: ['Height'], SEMIELLIPTICAL: ['Height'],
  BASKETHANDLE: ['Height'], SEMICIRCULAR: ['Height'], DUMMY: [],
};
/** Shapes whose first word is the name of something else in the file. */
const NAMED_SHAPES: Record<string, readonly string[]> = { IRREGULAR: ['Transect'], CUSTOM: ['Height', 'Shape curve'], STREET: ['Street section'] };
const SHAPE_LABELS: Record<string, string> = { CIRCULAR: 'Round', RECT_CLOSED: 'Box', RECT_OPEN: 'Open rectangle', TRAPEZOIDAL: 'Trapezoid, open', TRIANGULAR: 'Triangle, open', DUMMY: 'None (dummy)' };
const SHAPE_CHOICES: [string, string][] = [...Object.keys(SHAPES), ...Object.keys(NAMED_SHAPES)].map((shape) => [shape, SHAPE_LABELS[shape] ?? words([shape])[0]?.[1] ?? shape]);

const STORAGE_SHAPES: Record<string, readonly (string | null)[]> = {
  FUNCTIONAL: ['Coefficient A', 'Exponent B', 'Constant C'], CYLINDRICAL: ['Length', 'Width', null], CONICAL: ['Length of the base', 'Width of the base', 'Side slope, run to rise'],
  PARABOLOID: ['Length at the top', 'Width at the top', 'Height'], PYRAMIDAL: ['Length of the base', 'Width of the base', 'Side slope, run to rise'],
};
const STORAGE_STARTS: Record<string, readonly string[]> = { CYLINDRICAL: ['20', '20', '0'], CONICAL: ['20', '20', '1'], PARABOLOID: ['20', '20', '2'], PYRAMIDAL: ['20', '20', '1'] };

interface Outfall { elevation: string; type: string; data: string; gated: string; rest: readonly string[] }
function readOutfall(row: Row | undefined): Outfall {
  const type = key(row?.[2] ?? 'FREE');
  const bare = type === 'FREE' || type === 'NORMAL';
  const tail = row?.slice(bare ? 3 : 4) ?? [];
  return { elevation: row?.[1] ?? '0', type, data: bare ? '' : row?.[3] ?? '', gated: tail[0] ?? 'NO', rest: tail.slice(1) };
}
const writeOutfall = (id: string, { elevation, type, data, gated, rest }: Outfall): string[] => [id, elevation, type, ...(type === 'FREE' || type === 'NORMAL' ? [] : [data]), gated, ...rest];

interface Storage { head: readonly string[]; shape: string; sizes: readonly string[]; tail: readonly string[] }
function readStorage(model: Model, row: Row | undefined): Storage {
  const defaults = template(model, 'STORAGE');
  const shape = key(row?.[4] ?? 'FUNCTIONAL');
  const head = [1, 2, 3].map((i) => row?.[i] ?? defaults[i - 1] as string);
  if (shape === 'TABULAR') return { head, shape, sizes: [row?.[5] ?? ''], tail: row?.slice(6) ?? [] };
  return { head, shape, sizes: [5, 6, 7].map((i) => row?.[i] ?? '0'), tail: row?.slice(8) ?? [] };
}
const writeStorage = (id: string, { head, shape, sizes, tail }: Storage): string[] => [id, ...head, shape, ...sizes, ...tail];

/**
 * The menu of time series for a use. Those that something of another sort has are left out, and one of them that the file
 * has here all the same is said to be what else it is.
 */
function seriesMenu(doc: Doc, use: SeriesUse, now: string, none: readonly (readonly [string, string])[] = []): { value: string; choices: readonly (readonly [string, string])[]; hint?: string } {
  const free = seriesFor(doc, use).map((name) => [name, name] as const);
  const known = seriesNamed(modelOf(doc), now);
  const clash = known === undefined ? null : clashOf(doc, use, known);
  const taken = known !== undefined && clash ? [[known, takenLabel(doc, use, known)] as const] : [];
  return { ...chosen(now, [...none, ...taken, ...free], false), ...(clash ? { hint: `${clash.why} Pick another, or make one in the Data tab.` } : {}) };
}

/** One row of a part, read and written whole, for the rows whose columns move with a keyword. */
function whole<T>(doc: Doc, section: Section, id: string, read: (row: Row | undefined) => T, written: (id: string, value: T) => string[], change: (value: T) => T): Doc {
  return replaceRows(doc, section, named(id), [written(id, change(read(rowOf(modelOf(doc), section, id))))]);
}

/** Everything that can be changed about one part, in the order a person would fill it in. */
export function fieldsOf(doc: Doc, ref: Ref): Group[] {
  const model = modelOf(doc);
  const unit = unitsOf(model);
  const { id } = ref;
  const home = HOME[ref.kind];

  const number = (label: string, section: Section, index: number, extra: { unit?: string; hint?: string; check?: Check } = {}): Field => ({
    id: `${section}-${index}`, label, type: 'number', value: cell(model, section, id, index), ...(extra.unit === undefined ? {} : { unit: extra.unit }), ...(extra.hint === undefined ? {} : { hint: extra.hint }),
    at: { section, index, read: (typed) => typedNumber(typed, extra.check) },
    set: (now, typed) => {
      const read = typedNumber(typed, extra.check);
      return 'problem' in read ? read : setCell(now, section, id, index, read.word);
    },
  });
  const choice = (label: string, section: Section, index: number, choices: readonly (readonly [string, string])[], extra: { hint?: string; keyword?: boolean; then?: (now: Doc, value: string) => Doc } = {}): Field => ({
    id: `${section}-${index}`, label, type: 'choice', ...chosen(cell(model, section, id, index), choices, extra.keyword ?? true), ...(extra.hint === undefined ? {} : { hint: extra.hint }),
    ...(extra.then ? {} : { at: { section, index, read: (word) => ({ word }) } }),
    set: (now, value) => (extra.then ?? ((next) => next))(setCell(now, section, id, index, value), value),
  });
  const nodes = namesOf(model, 'node');
  /** One of the model's own parts. A menu of thousands helps nobody, so a large model gets a blank to type the name in. */
  const one = (label: string, section: Section, index: number, names: readonly string[], what: string, hint?: string): Field => {
    if (names.length <= 300) return choice(label, section, index, names.map((name) => [name, name]), { keyword: false, ...(hint === undefined ? {} : { hint }) });
    return {
      id: `${section}-${index}`, label, type: 'text', value: cell(model, section, id, index), ...(hint === undefined ? {} : { hint }),
      set: (now, typed) => {
        const found = names.find((name) => key(name) === key(typed.trim()));
        return found === undefined ? { problem: `There is no ${what} named ${typed.trim() || 'that'}.` } : setCell(now, section, id, index, found);
      },
    };
  };
  const ends = (): Field[] => [one('From', home, 1, nodes, 'node'), one('To', home, 2, nodes, 'node')];

  const placed = lastRowOf(model, ref.kind === 'gage' ? 'SYMBOLS' : 'COORDINATES', id);
  const where = (axis: 0 | 1): Field => ({
    id: `place-${axis}`, label: axis ? 'Y' : 'X', type: 'number', value: placed?.[axis + 1] ?? '',
    set: (now, typed) => {
      const read = typedNumber(typed);
      if ('problem' in read) return read;
      const other = numberOf(placed?.[2 - axis]) ?? 0;
      return place(now, ref, axis ? { x: other, y: Number(read.word) } : { x: Number(read.word), y: other }, 8);
    },
  });
  const onMap: Group = { title: 'Place on the map', fields: [where(0), where(1)] };

  const shape = (choices: readonly (readonly [string, string])[], labels: (shape: string) => readonly string[]): Field[] => {
    const now = key(cell(model, 'XSECTIONS', id, 1));
    const sizes = labels(now);
    return [
      choice('Shape', 'XSECTIONS', 1, choices, {
        then: (start, value) => {
          let next = start;
          const first = cell(modelOf(next), 'XSECTIONS', id, 2);
          if (value === 'IRREGULAR') {
            // The shape is a transect by its name: the first that the model has, or a ditch that is made for it.
            const have = transectsOf(modelOf(next));
            if (have.some((one) => key(one.name) === key(first))) return next;
            if (have[0]) return setCell(next, 'XSECTIONS', id, 2, have[0].name);
            const made = addTransect(next, unit.metric);
            return setCell(made.doc, 'XSECTIONS', id, 2, made.name);
          }
          // The name of a transect is no height.
          if (!(value in NAMED_SHAPES) && numberOf(first) === null) next = setCell(next, 'XSECTIONS', id, 2, '1');
          // A box of no width stops SWMM, so a size that the new shape needs starts as the height, and a slope as 1.
          const height = cell(modelOf(next), 'XSECTIONS', id, 2);
          return labels(value).reduce((made, label, i) => (i > 0 && (numberOf(cell(modelOf(made), 'XSECTIONS', id, i + 2)) ?? 0) <= 0 && !(value in NAMED_SHAPES)
            ? setCell(made, 'XSECTIONS', id, i + 2, /slope/i.test(label) ? '1' : /Exponent/.test(label) ? '2' : height)
            : made), next);
        },
      }),
      ...sizes.map((label, i): Field => {
        const isName = now in NAMED_SHAPES && !/Height/.test(label);
        const ratio = /slope|Exponent/i.test(label);
        if (!isName) return number(label, 'XSECTIONS', i + 2, { ...(ratio || /Roughness/.test(label) ? {} : { unit: unit.length }), check: i === 0 ? over(0) : notBelow(0) });
        const value = cell(model, 'XSECTIONS', id, i + 2);
        // A transect or the curve of a shape is picked from the ones that the model has, where it has any.
        const names = now === 'IRREGULAR' ? transectsOf(model).map((one) => one.name)
          : now === 'CUSTOM' ? tablesOf(model).filter((table) => table.kind === 'curve' && key(table.type) === 'SHAPE').map((table) => table.name) : [];
        const hint = now === 'IRREGULAR' ? 'The ground and the roughness of a transect are in the Data tab. Its roughness takes the place of the one above.'
          : now === 'CUSTOM' ? 'A curve of the kind “Shape of a pipe”, from the Data tab.' : undefined;
        if (names.length > 0) {
          const known = names.find((name) => key(name) === key(value));
          return {
            id: `XSECTIONS-${i + 2}`, label, type: 'choice', value: known ?? value, ...(hint === undefined ? {} : { hint }),
            choices: [...(known === undefined ? [[value, `${value}, which the model has not`] as const] : []), ...names.map((name) => [name, name] as const)],
            set: (next, typed) => setCell(next, 'XSECTIONS', id, i + 2, typed),
          };
        }
        return { id: `XSECTIONS-${i + 2}`, label, type: 'text', value, ...(hint === undefined ? {} : { hint }), set: (next, typed) => (typed.trim() === '' ? { problem: 'It needs a name.' } : setCell(next, 'XSECTIONS', id, i + 2, typed.trim())) };
      }),
    ];
  };

  const curveNames = (type: (name: string) => boolean): string[] => curvesOf(model).filter((curve) => type(curve.type)).map((curve) => curve.name);

  /** The water that comes in at a node by itself: a steady flow with its patterns, and a flow that follows a time series. */
  const comingIn = (): Group => {
    const isFlow = (row: Row): boolean => named(id)(row) && key(row[1] ?? '') === 'FLOW';
    const flowsOf = (section: 'DWF' | 'INFLOWS'): Map<string, Row> => once(model, `flows:${section}`, () => {
      const found = new Map<string, Row>();
      for (const row of rowsOf(model, section)) if (row[0] !== undefined && key(row[1] ?? '') === 'FLOW' && !found.has(key(row[0]))) found.set(key(row[0]), row);
      return found;
    });
    const dwf = flowsOf('DWF').get(key(id));
    const fields: Field[] = [{
      id: 'dwf', label: 'Steady inflow', type: 'number', value: dwf?.[2] ?? '', unit: unit.flow, hint: 'A flow that comes in all through the run, such as sewage. Leave it empty for none.',
      set: (now, typed) => {
        if (typed.trim() === '') return changeRows(now, 'DWF', (row) => (isFlow(row) ? null : undefined));
        const read = typedNumber(typed);
        if ('problem' in read) return read;
        return replaceRows(now, 'DWF', isFlow, [[id, 'FLOW', read.word, ...(dwf?.slice(3) ?? [])]]);
      },
    }];
    if (dwf) {
      // SWMM takes up to four patterns for a steady inflow, in any order, and each pattern says of what kind it is.
      const patterns = patternsOf(model);
      for (const [type, label] of [['HOURLY', 'Its pattern by the hour'], ['DAILY', 'Its pattern by the day of the week'], ['MONTHLY', 'Its pattern by the month'], ['WEEKEND', 'Its pattern by the hour, at weekends']] as const) {
        const own = patterns.filter((pattern) => pattern.type === type);
        if (own.length === 0) continue;
        const isOwn = (word: string): boolean => own.some((pattern) => key(pattern.name) === key(word));
        fields.push({
          id: `dwf-${type.toLowerCase()}`, label, type: 'choice', ...chosen(dwf.slice(3).find(isOwn) ?? '', [['', 'None'], ...own.map(({ name }) => [name, name] as const)], false),
          set: (now, value) => {
            const row = rowsOf(modelOf(now), 'DWF').find(isFlow);
            return row === undefined ? now : replaceRows(now, 'DWF', isFlow, [[id, 'FLOW', row[2] ?? '0', ...row.slice(3).filter((word) => word !== '' && !isOwn(word)), ...(value === '' ? [] : [value])]]);
          },
        });
      }
    }
    const inflow = flowsOf('INFLOWS').get(key(id));
    const series = inflow?.[2] ?? '';
    fields.push({
      id: 'inflow-series', label: 'Inflow that changes', type: 'choice',
      hint: seriesFor(doc, 'other').length === 0 ? 'A time series of flow, made in the Data tab, comes in here. The series of a rain gauge or of the evaporation cannot.' : `A time series of flow in ${unit.flow}, from the Data tab.`,
      ...seriesMenu(doc, 'other', series, [['', 'None']]),
      set: (now, value) => {
        const row = rowsOf(modelOf(now), 'INFLOWS').find(isFlow);
        // Without a series, a line stays only for the steady part that it may carry.
        if (value === '' && (numberOf(row?.[6]) ?? 0) === 0) return changeRows(now, 'INFLOWS', (old) => (isFlow(old) ? null : undefined));
        return replaceRows(now, 'INFLOWS', isFlow, [[id, 'FLOW', value, ...(row && row.length > 3 ? row.slice(3) : ['FLOW', '1.0', '1.0'])]]);
      },
    });
    if (series !== '') {
      fields.push({
        id: 'inflow-scale', label: 'Multiplied by', type: 'number', value: inflow?.[5] ?? '1.0', hint: 'Every reading of the series is multiplied by this.',
        set: (now, typed) => {
          const read = typedNumber(typed);
          if ('problem' in read) return read;
          const row = rowsOf(modelOf(now), 'INFLOWS').find(isFlow);
          return row === undefined ? now : replaceRows(now, 'INFLOWS', isFlow, [[id, 'FLOW', row[2] ?? '', row[3] ?? 'FLOW', row[4] ?? '1.0', read.word, ...row.slice(6)]]);
        },
      });
    }
    return { title: 'Water that comes in', fields };
  };

  /** The rain that leaks into the sewer at a node, once the model has a unit hydrograph: by which one, and from the rain on what area. */
  const leakingIn = (): Group[] => {
    const leak = leakOf(model, id);
    const all = hydrographsOf(model);
    if (all.length === 0 && !leak) return [];
    return [{
      title: 'Rain that leaks in', fields: [
        {
          id: 'leak-hydrograph', label: 'By the unit hydrograph', type: 'choice', ...chosen(leak?.hydrograph ?? '', [['', 'None'], ...all.map((one) => [one.name, one.name] as const)], false),
          ...(leak ? {} : { hint: 'What SWMM calls RDII: rain that finds its way into a sewer through joints, cracks and wrong connections. A unit hydrograph, from the Data tab, says how much of the rain and how fast.' }),
          set: (now, typed) => setLeak(now, id, 'hydrograph', typed),
        },
        ...(!leak ? [] : [{
          id: 'leak-area', label: 'From the rain on', type: 'number' as const, value: leak.area, unit: unit.area, hint: 'The ground whose rain leaks into the sewers that end here. Leave out what a node further up has already, or its rain comes in twice. 0 brings nothing.',
          set: (now: Doc, typed: string): Outcome => setLeak(now, id, 'area', typed),
        }]),
      ],
    }];
  };

  switch (ref.kind) {
    case 'junction': {
      return [{
        title: 'Heights', fields: [
          number('Invert elevation', home, 1, { unit: unit.length }),
          number('Depth to the rim', home, 2, { unit: unit.length, check: notBelow(0), hint: 'Water above the rim floods. At 0, SWMM takes the top of the highest pipe.' }),
          number('Depth at the start', home, 3, { unit: unit.length, check: notBelow(0) }),
          number('Head it can take above the rim', home, 4, { unit: unit.length, check: notBelow(0), hint: 'For a bolted or sealed cover.' }),
          number('Area that floods', home, 5, { unit: unit.plan, check: notBelow(0), hint: 'Used only when the model lets water pond.' }),
        ],
      }, comingIn(), ...leakingIn(), onMap];
    }
    case 'outfall': {
      const outfall = readOutfall(rowOf(model, home, id));
      const set = (change: (now: Outfall) => Outfall) => (now: Doc): Doc => whole(now, home, id, readOutfall, writeOutfall, change);
      const types = [['FREE', 'Free fall'], ['NORMAL', 'Normal depth in the pipe'], ['FIXED', 'A water level that stays'], ['TIDAL', 'A tide curve'], ['TIMESERIES', 'A water level through time']] as const;
      const tides = curveNames((type) => type === 'TIDAL');
      const fields: Field[] = [
        number('Invert elevation', home, 1, { unit: unit.length }),
        {
          id: 'outfall-type', label: 'Water at the outfall', type: 'choice', ...chosen(outfall.type, types, true),
          set: (now, value) => set((old) => ({ ...old, type: value, data: value === 'FIXED' ? old.elevation : value === 'TIDAL' ? tides[0] ?? '' : value === 'TIMESERIES' ? seriesFor(doc, 'other')[0] ?? '' : '' }))(now),
        },
      ];
      if (outfall.type === 'FIXED') {
        fields.push({ id: 'outfall-stage', label: 'Water level', type: 'number', value: outfall.data, unit: unit.length, set: (now, typed) => {
          const read = typedNumber(typed);
          return 'problem' in read ? read : set((old) => ({ ...old, data: read.word }))(now);
        } });
      } else if (outfall.type === 'TIDAL' || outfall.type === 'TIMESERIES') {
        const menu = outfall.type === 'TIDAL' ? chosen(outfall.data, tides.map((name) => [name, name]), false) : seriesMenu(doc, 'other', outfall.data);
        fields.push({ id: 'outfall-data', label: outfall.type === 'TIDAL' ? 'Tide curve' : 'Time series', type: 'choice', ...menu, set: (now, value) => set((old) => ({ ...old, data: value }))(now) });
      }
      fields.push({ id: 'outfall-gate', label: 'Flap gate', type: 'choice', ...chosen(outfall.gated, YES_NO, true), hint: 'A gate that keeps the river out of the sewer.', set: (now, value) => set((old) => ({ ...old, gated: value }))(now) });
      return [{ title: 'Where the water leaves', fields }, ...leakingIn(), onMap];
    }
    case 'storage': {
      const storage = readStorage(model, rowOf(model, home, id));
      const read = (row: Row | undefined): Storage => readStorage(model, row);
      const set = (change: (now: Storage) => Storage) => (now: Doc): Doc => whole(now, home, id, read, writeStorage, change);
      const areas = curveNames((type) => type === 'STORAGE');
      const shapes = [['FUNCTIONAL', 'A formula'], ['TABULAR', 'A table of depth and area'], ['CYLINDRICAL', 'Cylinder'], ['CONICAL', 'Cone, cut off'], ['PARABOLOID', 'Bowl'], ['PYRAMIDAL', 'Pyramid, cut off']] as const;
      const fields: Field[] = [
        number('Invert elevation', home, 1, { unit: unit.length }),
        number('Depth when full', home, 2, { unit: unit.length, check: notBelow(0) }),
        number('Depth at the start', home, 3, { unit: unit.length, check: notBelow(0) }),
        {
          id: 'storage-shape', label: 'Its area', type: 'choice', ...chosen(storage.shape, shapes, true),
          set: (now, value) => {
            if (value !== 'TABULAR') return set((old) => ({ ...old, shape: value, sizes: STORAGE_STARTS[value] ?? [unit.metric ? '1000' : '10000', '0', '0'] }))(now);
            // A table needs a curve. The first one of the model will do, and a model without any gets one to fill in.
            let curve = areas[0];
            let next = now;
            if (curve === undefined) {
              curve = freeName(now, 'CURVES', `${id}_area`);
              next = addRows(now, 'CURVES', [[curve, 'STORAGE', '0', unit.metric ? '1000' : '10000'], [curve, storage.head[1] ?? '2', unit.metric ? '1000' : '10000']]);
            }
            return set((old) => ({ ...old, shape: value, sizes: [curve as string] }))(next);
          },
        },
      ];
      if (storage.shape === 'TABULAR') {
        const curve = storage.sizes[0] ?? '';
        fields.push({ id: 'storage-curve', label: 'Table', type: 'choice', ...chosen(curve, areas.map((name) => [name, name]), false), set: (now, value) => set((old) => ({ ...old, sizes: [value] }))(now) });
        if (areas.some((name) => key(name) === key(curve))) {
          fields.push({
            id: 'storage-table', label: `Depth and area of ${curve}`, type: 'table', value: curveOf(model, curve).text, hint: `One line for each depth: the depth in ${unit.length}, then the area of the water in ${unit.plan}.`,
            set: (now, typed) => setCurve(now, curve, 'STORAGE', typed, ['depth', 'area']),
          });
        }
      } else {
        const labels = STORAGE_SHAPES[storage.shape] ?? STORAGE_SHAPES['FUNCTIONAL'] as readonly (string | null)[];
        labels.forEach((label, i) => {
          if (label === null) return;
          const formula = storage.shape === 'FUNCTIONAL';
          fields.push({
            id: `storage-size-${i}`, label, type: 'number', value: storage.sizes[i] ?? '0', ...(formula || /slope/.test(label) ? {} : { unit: unit.length }),
            ...(formula && i === 0 ? { hint: `Area in ${unit.plan} = A × depth^B + C. With B at 0, the area is A + C at every depth.` } : {}),
            set: (now, typed) => {
              const size = typedNumber(typed, formula || /slope/.test(label) ? notBelow(0) : over(0));
              return 'problem' in size ? size : set((old) => ({ ...old, sizes: old.sizes.map((word, at) => (at === i ? size.word : word)) }))(now);
            },
          });
        });
      }
      fields.push({
        id: 'storage-evap', label: 'Share of evaporation it loses', type: 'number', value: storage.tail[1] ?? '0',
        set: (now, typed) => {
          const share = typedNumber(typed, within(0, 1));
          return 'problem' in share ? share : set((old) => ({ ...old, tail: [old.tail[0] ?? '0', share.word, ...old.tail.slice(2)] }))(now);
        },
      });
      return [{ title: 'The basin', fields }, comingIn(), ...leakingIn(), onMap];
    }
    case 'divider':
      return [{ title: 'Heights', fields: [number('Invert elevation', home, 1, { unit: unit.length })] }, comingIn(), ...leakingIn(), onMap];
    case 'conduit':
      return [
        { title: 'Between', fields: ends() },
        {
          title: 'The pipe', fields: [
            number('Length', home, 3, { unit: unit.length, check: over(0) }),
            number('Roughness (Manning’s n)', home, 4, { check: over(0) }),
            ...shape(SHAPE_CHOICES, (now) => SHAPES[now] ?? NAMED_SHAPES[now] ?? ['Height']),
            number('Barrels side by side', 'XSECTIONS', 6, { check: over(0) }),
          ],
        },
        {
          title: 'Heights', fields: [
            number(hasElevationOffsets(model) ? 'Invert at the start' : 'Above the node at the start', home, 5, { unit: unit.length }),
            number(hasElevationOffsets(model) ? 'Invert at the end' : 'Above the node at the end', home, 6, { unit: unit.length }),
          ],
        },
        {
          title: 'Flow and losses', fields: [
            number('Flow at the start', home, 7, { unit: unit.flow }),
            number('Most flow it lets through', home, 8, { unit: unit.flow, check: notBelow(0), hint: '0 for no limit.' }),
            number('Entry loss', 'LOSSES', 1, { check: notBelow(0) }),
            number('Exit loss', 'LOSSES', 2, { check: notBelow(0) }),
            number('Loss along it', 'LOSSES', 3, { check: notBelow(0) }),
            choice('Flap gate', 'LOSSES', 4, YES_NO),
          ],
        },
      ];
    case 'pump': {
      const curves = curveNames((type) => type.startsWith('PUMP'));
      return [
        { title: 'Between', fields: ends() },
        {
          title: 'The pump', fields: [
            choice('Pump curve', home, 3, [['*', 'None: it pumps whatever comes in'], ...curves.map((name) => [name, name] as const)], { keyword: false }),
            choice('At the start it is', home, 4, [['ON', 'On'], ['OFF', 'Off']]),
            number('Depth that starts it', home, 5, { unit: unit.length, check: notBelow(0) }),
            number('Depth that stops it', home, 6, { unit: unit.length, check: notBelow(0) }),
          ],
        },
      ];
    }
    case 'orifice':
      return [
        { title: 'Between', fields: ends() },
        {
          title: 'The opening', fields: [
            choice('It is in the', home, 3, [['SIDE', 'Side'], ['BOTTOM', 'Bottom']]),
            ...shape([['CIRCULAR', 'Round'], ['RECT_CLOSED', 'Rectangle']], (now) => (now === 'RECT_CLOSED' ? ['Height', 'Width'] : ['Diameter'])),
            number('Height above the node', home, 4, { unit: unit.length }),
            number('Discharge coefficient', home, 5, { check: over(0) }),
            choice('Flap gate', home, 6, YES_NO),
            number('Hours to open or close', home, 7, { check: notBelow(0), hint: '0 for at once.' }),
          ],
        },
      ];
    case 'weir': {
      const shapeFor: Record<string, string> = { TRANSVERSE: 'RECT_OPEN', SIDEFLOW: 'RECT_OPEN', ROADWAY: 'RECT_OPEN', 'V-NOTCH': 'TRIANGULAR', TRAPEZOIDAL: 'TRAPEZOIDAL' };
      const now = key(cell(model, home, id, 3));
      return [
        { title: 'Between', fields: ends() },
        {
          title: 'The weir', fields: [
            choice('Kind', home, 3, [['TRANSVERSE', 'Across the flow'], ['SIDEFLOW', 'Along the flow'], ['V-NOTCH', 'V-notch'], ['TRAPEZOIDAL', 'Trapezoid'], ['ROADWAY', 'Over a road']], {
              // SWMM stops at a weir whose opening is not the shape of its kind.
              then: (next, value) => {
                const made = setCell(next, 'XSECTIONS', id, 1, shapeFor[value] ?? 'RECT_OPEN');
                return value === 'TRAPEZOIDAL' && (numberOf(cell(modelOf(made), 'XSECTIONS', id, 4)) ?? 0) <= 0 ? setCell(setCell(made, 'XSECTIONS', id, 4, '1'), 'XSECTIONS', id, 5, '1') : made;
              },
            }),
            number('Height of the opening', 'XSECTIONS', 2, { unit: unit.length, check: over(0) }),
            number(now === 'V-NOTCH' ? 'Width at the top' : 'Length of the crest', 'XSECTIONS', 3, { unit: unit.length, check: over(0) }),
            ...(now === 'TRAPEZOIDAL' ? [number('Left slope, run to rise', 'XSECTIONS', 4, { check: notBelow(0) }), number('Right slope, run to rise', 'XSECTIONS', 5, { check: notBelow(0) })] : []),
            number('Crest above the node', home, 4, { unit: unit.length }),
            number('Discharge coefficient', home, 5, { check: over(0), hint: unit.metric ? 'About 1.84 for a sharp crest, in metric units.' : 'About 3.33 for a sharp crest, in US units.' }),
            choice('Flap gate', home, 6, YES_NO),
            number('End contractions', home, 7, { check: notBelow(0) }),
          ],
        },
      ];
    }
    case 'outlet': {
      const row = rowOf(model, home, id);
      const type = key(row?.[4] ?? 'FUNCTIONAL/DEPTH');
      const table = type.startsWith('TABULAR');
      const ratings = curveNames((curve) => curve === 'RATING');
      const gate = table ? 6 : 7;
      return [
        { title: 'Between', fields: ends() },
        {
          title: 'The outlet', fields: [
            number('Height above the node', home, 3, { unit: unit.length }),
            {
              id: 'outlet-type', label: 'Flow comes from', type: 'choice',
              ...chosen(type, [['FUNCTIONAL/DEPTH', 'A formula of the depth'], ['FUNCTIONAL/HEAD', 'A formula of the head'], ['TABULAR/DEPTH', 'A table by depth'], ['TABULAR/HEAD', 'A table by head']], true),
              set: (next, value) => replaceRows(next, home, named(id), [[id, row?.[1] ?? '', row?.[2] ?? '', row?.[3] ?? '0', value, ...(value.startsWith('TABULAR') ? [table ? row?.[5] ?? '' : ratings[0] ?? ''] : table ? ['10', '0.5'] : [row?.[5] ?? '10', row?.[6] ?? '0.5']), row?.[gate] ?? 'NO']]),
            },
            ...(table
              ? [one('Rating curve', home, 5, ratings, 'rating curve')]
              : [number('Coefficient', home, 5, { check: notBelow(0), hint: `Flow in ${unit.flow} = coefficient × depth^exponent.` }), number('Exponent', home, 6, { check: notBelow(0) })]),
            choice('Flap gate', home, gate, YES_NO),
          ],
        },
      ];
    }
    case 'subcatchment': {
      const gages = namesOf(model, 'gage');
      const outlets = [...nodes, ...namesOf(model, 'subcatchment').filter((name) => key(name) !== key(id))];
      const method = methodOf(model, rowOf(model, 'INFILTRATION', id)?.[6]);
      const soak = (label: string, index: number, extra: { unit?: string; check?: Check; hint?: string } = {}): Field => number(label, 'INFILTRATION', index, extra);
      // The ground under it, once the model has an aquifer: which one, the node that its water goes to, and by what numbers.
      const under = groundwaterOf(model, id);
      const formula = flowFormulas(model, id).lateral;
      const seep = (field: GroundwaterField, label: string, hint?: string, of = ''): Field => ({
        id: `gw-${field}`, label, type: 'number', value: under ? groundwaterValue(under, field) : '', ...(of === '' ? {} : { unit: of }), ...(hint === undefined ? {} : { hint }),
        set: (now, typed) => setGroundwater(now, id, field, typed),
      });
      const water: Group[] = aquifersOf(model).length === 0 && !under ? [] : [{
        title: 'Groundwater', fields: [
          {
            id: 'gw-aquifer', label: 'Sits on the aquifer', type: 'choice', ...chosen(under?.aquifer ?? '', [['', 'None'], ...aquifersOf(model).map((one) => [one.name, one.name] as const)], false),
            ...(under ? {} : { hint: 'With one, the rain that soaks in fills the ground under it, and the ground gives water to a node.' }),
            set: (now, typed) => setGroundwater(now, id, 'aquifer', typed),
          },
          ...(!under ? [] : [
            { id: 'gw-node', label: 'Its groundwater goes to', type: 'choice' as const, ...chosen(under.node, nodes.map((name) => [name, name] as const), false), set: (now: Doc, typed: string): Outcome => setGroundwater(now, id, 'node', typed) },
            seep('ground', 'Level of its ground', 'Not below the water table.', unit.length),
            seep('a1', 'From the ground: coefficient (A1)', `What the ground gives to the node, in ${unit.metric ? 'm³/s for each hectare' : 'cfs for each acre'}, whatever the flow unit of the model: A1 times the height of the water table over the threshold, to the power B1.${formula === null ? '' : ` A formula in the file takes the place of these numbers: ${formula}`}`),
            seep('b1', 'From the ground: power (B1)'),
            seep('a2', 'Back into the ground: coefficient (A2)', 'Taken off: A2 times the height of the water at the node over the threshold, to the power B2.'),
            seep('b2', 'Back into the ground: power (B2)'),
            seep('a3', 'The two together (A3)', 'Added: A3 times the two heights.'),
            seep('fixed', 'Depth of water at the node', '0 for the depth that SWMM works out there.', unit.length),
            seep('threshold', 'Nothing flows below the level', 'Empty for the invert of the node.', unit.length),
            seep('bottom', 'Bottom of the aquifer here', 'Empty for the aquifer’s own.', unit.length),
            seep('table', 'Water table at the start', 'Empty for the aquifer’s own.', unit.length),
            seep('moisture', 'Moisture above it at the start', 'Empty for the aquifer’s own.'),
          ]),
        ],
      }];
      // Its snow, once the model has a snow pack: which one it has.
      const pack = packOf(model, id);
      const snow: Group[] = snowpacksOf(model).length === 0 && pack === '' ? [] : [{
        title: 'Snow', fields: [{
          id: 'snow-pack', label: 'Snow pack', type: 'choice', ...chosen(pack, [['', 'None'], ...snowpacksOf(model).map((one) => [one.name, one.name] as const)], false),
          hint: pack === '' ? 'With one, what falls on it while the air is cold enough lies as snow, and runs off when that melts.'
            : airOf(model).source === 'none' ? 'The air of the model follows no temperature yet, so nothing falls as snow. The Data tab has the air, under Snow packs.'
              : 'What falls on it while the air is cold enough lies as snow, and runs off when that melts.',
          set: (now, typed) => setPack(now, id, typed),
        }],
      }];
      // What lies on it, once the model has land uses: how much of it is of each, and what is on the ground at the start.
      const uses = landusesOf(model);
      const ground: Group[] = uses.length === 0 ? [] : [
        {
          title: 'Land uses', fields: uses.map((use, i): Field => ({
            id: `cover-${i}`, label: use.name, type: 'number', value: coverOf(model, id, use.name), unit: '%',
            ...(i === 0 ? { hint: 'How much of it is of each land use. Pollutants build up on that part and are washed off it. Empty for none.' } : {}),
            set: (now, typed) => setCover(now, id, use.name, typed),
          })),
        },
        ...(pollutantsOf(model).length === 0 ? [] : [{
          title: 'On the ground at the start', fields: pollutantsOf(model).map((pollutant, i): Field => ({
            id: `load-${i}`, label: pollutant.name, type: 'number', value: loadOf(model, id, pollutant.name), unit: `${massOf(pollutant.units, unit.metric)}/${unit.area}`,
            ...(i === 0 ? { hint: 'Leave it empty, and SWMM works it out from the dry days before the run.' } : {}),
            set: (now, typed) => setLoad(now, id, pollutant.name, typed),
          })),
        }]),
      ];
      const infiltration: Field[] = method === 'CURVE_NUMBER'
        ? [soak('Curve number', 1, { check: within(1, 100) }), soak('Days for the soil to dry', 3, { check: notBelow(0) })]
        : method === 'GREEN_AMPT' || method === 'MODIFIED_GREEN_AMPT'
          ? [soak('Suction head', 1, { unit: unit.depth, check: notBelow(0) }), soak('Conductivity', 2, { unit: unit.rate, check: notBelow(0) }), soak('Dry share of the pores at the start', 3, { check: within(0, 1) })]
          : [
            soak('Fastest, on dry soil', 1, { unit: unit.rate, check: notBelow(0) }), soak('Slowest, on wet soil', 2, { unit: unit.rate, check: notBelow(0) }), soak('Decay', 3, { unit: 'per hour', check: notBelow(0) }),
            soak('Days for the soil to dry', 4, { check: notBelow(0) }), soak('Most that soaks in', 5, { unit: unit.depth, check: notBelow(0), hint: '0 for no limit.' }),
          ];
      return [
        {
          title: 'Rain and where it goes', fields: [
            one('Rain gauge', home, 1, gages, 'rain gauge'),
            one('Drains to', home, 2, outlets, 'node or subcatchment'),
          ],
        },
        {
          title: 'The ground', fields: [
            number('Area', home, 3, { unit: unit.area, check: over(0) }),
            number('Impervious', home, 4, { unit: '%', check: within(0, 100) }),
            number('Width of the flow over it', home, 5, { unit: unit.length, check: over(0), hint: 'The area divided by how far water runs over the ground before it reaches a gutter or a ditch.' }),
            number('Slope', home, 6, { unit: '%', check: notBelow(0) }),
          ],
        },
        {
          title: 'Surfaces', fields: [
            number('Roughness of the impervious part (n)', 'SUBAREAS', 1, { check: over(0) }),
            number('Roughness of the pervious part (n)', 'SUBAREAS', 2, { check: over(0) }),
            number('Puddles on the impervious part', 'SUBAREAS', 3, { unit: unit.depth, check: notBelow(0) }),
            number('Puddles on the pervious part', 'SUBAREAS', 4, { unit: unit.depth, check: notBelow(0) }),
            number('Impervious part without puddles', 'SUBAREAS', 5, { unit: '%', check: within(0, 100) }),
            choice('Runoff goes', 'SUBAREAS', 6, [['OUTLET', 'Straight to the outlet'], ['PERVIOUS', 'From the impervious part over the pervious'], ['IMPERVIOUS', 'From the pervious part over the impervious']]),
          ],
        },
        { title: `Soaking in (${words([method])[0]?.[1]})`, fields: infiltration },
        ...water,
        ...snow,
        ...ground,
      ];
    }
    case 'gage': {
      const row = rowOf(model, home, id);
      const format = key(row?.[1] ?? 'INTENSITY');
      const fromFile = key(row?.[4] ?? '') === 'FILE';
      const series = row?.[5] ?? '';
      // What SWMM stops at in this gauge as something uses it now. What else its series is stands under the series.
      const stops = gaugeStops(doc).filter(({ gauge }) => key(gauge) === key(id));
      const form = stops.find(({ about }) => about === 'form')?.says;
      const interval = stops.find(({ about }) => about === 'interval')?.says;
      const fields: Field[] = [
        choice('The readings are', home, 1, [['INTENSITY', `Intensity, in ${unit.rate}`], ['VOLUME', `Rain in each interval, in ${unit.depth}`], ['CUMULATIVE', `Rain so far, in ${unit.depth}`]], form === undefined ? {} : { hint: form }),
        {
          id: 'gage-interval', label: 'Time between readings', type: 'text', value: row?.[2] ?? '0:10', hint: `Hours and minutes, such as 0:10.${interval === undefined ? '' : ` ${interval}`}`,
          set: (now, typed) => {
            const word = typed.trim();
            const fine = (/^\d+:[0-5]\d(:[0-5]\d)?$/.test(word) || numberOf(word) !== null) && Math.round((hoursOf(word) ?? 0) * 3600) > 0;
            return fine ? setCell(now, home, id, 2, word) : { problem: 'Write hours and minutes, such as 0:10 or 1:00.' };
          },
        },
      ];
      if (fromFile) fields.push({ id: 'gage-file', label: 'It reads the file', type: 'text', value: series, hint: 'Drop the file in together with the model.', set: (now, typed) => (typed.trim() === '' ? { problem: 'It needs the name of a file.' } : setCell(now, home, id, 5, typed.trim())) });
      else {
        const menu = seriesMenu(doc, 'rain', series);
        fields.push({
          id: 'gage-series', label: 'Rain', type: 'choice', ...menu, choices: [...menu.choices, ['\n', 'A new storm to fill in']],
          set: (now, value) => {
            if (value !== '\n') return setCell(now, home, id, 5, value);
            const made = addStorm(now);
            return setCell(made.doc, home, id, 5, made.series);
          },
        });
        const known = seriesNamed(model, series);
        const table = known === undefined ? null : seriesOf(model, known);
        if (known !== undefined && table && 'text' in table) {
          fields.push({
            id: 'gage-table', label: `Readings of ${known}`, type: 'table', value: table.text,
            hint: `One reading a line: the time since the run started, then the ${format === 'INTENSITY' ? `intensity in ${unit.rate}` : format === 'VOLUME' ? `rain of that interval in ${unit.depth}` : `rain so far in ${unit.depth}`}. Two columns of a spreadsheet can be pasted in.`,
            set: (now, typed) => setSeries(now, known, typed),
          });
        } else if (known !== undefined && table && 'file' in table) fields.push(seriesFile('gage-series-file', known, table.file));
      }
      return [{ title: 'The rain', fields }, onMap];
    }
  }
}

const OPTION_DEFAULTS: Record<string, string> = {
  FLOW_UNITS: 'CFS', INFILTRATION: 'HORTON', FLOW_ROUTING: 'DYNWAVE', ALLOW_PONDING: 'NO', START_DATE: '01/01/2004', START_TIME: '00:00:00', END_DATE: '01/01/2004', END_TIME: '06:00:00',
  REPORT_STEP: '00:15:00', WET_STEP: '00:05:00', DRY_STEP: '01:00:00', ROUTING_STEP: '20',
};
const isDate = (word: string): boolean => /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(word);
const isClock = (word: string): boolean => /^\d{1,2}:[0-5]\d(:[0-5]\d)?$/.test(word);

/** The file that a time series is read from, where it is not written out in the model. */
const seriesFile = (id: string, series: string, file: string, more = ''): Field => ({
  id, label: 'That series reads the file', type: 'text', value: file, hint: `Drop the file in together with the model.${more}`, set: (now, typed) => setSeriesFile(now, series, typed),
});

/** How water evaporates: the way the file says it, the numbers of that way, and what goes with any way. */
function evaporationFields(doc: Doc): Group {
  const model = modelOf(doc);
  const now = evaporationOf(model);
  const rate = isMetric(model) ? 'mm/day' : 'in/day';
  const monthly = patternsOf(model).filter((pattern) => pattern.type === 'MONTHLY');
  // A climate file is what the page cannot make: its two ways are shown where the file has one of them, and not offered.
  const fromFile: (readonly [string, string])[] = now.kind === 'TEMPERATURE' ? [['TEMPERATURE', 'By the temperatures of a climate file']] : now.kind === 'FILE' ? [['FILE', 'As a climate file says']] : [];
  const file = fileOfRates(model);
  const fields: Field[] = [{
    id: 'evaporation-kind', label: 'Water evaporates', type: 'choice',
    ...chosen(now.kind, [['CONSTANT', 'At a steady rate'], ['MONTHLY', 'At a rate for each month'], ['TIMESERIES', 'As a time series says'], ...fromFile], true),
    hint: `From puddles, ponds, open channels and the ground.${file === null ? '' : ` The page does not read ${file}, so any other way begins at 0 here.`}`,
    set: (next, value) => setEvaporationKind(next, value),
  }];
  if (now.kind === 'CONSTANT') {
    fields.push({ id: 'evaporation', label: 'Steady rate', type: 'number', value: now.rate, unit: rate, hint: '0 for none.', set: (next, typed) => setEvaporation(next, typed) });
  } else if (now.kind === 'MONTHLY' || now.kind === 'FILE') {
    fields.push({
      id: 'evaporation-months', label: now.kind === 'MONTHLY' ? 'Rate of each month' : 'Multiplied by, in each month', type: 'table', value: now.months.join('\n'),
      hint: now.kind === 'MONTHLY' ? `Twelve rates in ${rate}, one a line, January first.` : 'Twelve numbers, one a line, January first: what the readings of the climate file are multiplied by.',
      set: (next, typed) => setEvaporationMonths(next, typed),
    });
  } else if (now.kind === 'TIMESERIES') {
    const known = seriesNamed(model, now.series);
    fields.push({ id: 'evaporation-series', label: 'The time series', type: 'choice', ...seriesMenu(doc, 'evaporation', now.series), set: (next, typed) => setEvaporationSeries(next, typed) });
    // The readings of a series that is something else as well are not for this form to change.
    const table = known === undefined || clashOf(doc, 'evaporation', known) ? null : seriesOf(model, known);
    if (known !== undefined && table && 'text' in table) {
      const wrong = startTrouble(model);
      fields.push({
        id: 'evaporation-table', label: `Readings of ${known}`, type: 'table', value: table.text,
        hint: `One reading a line: the time and the rate in ${rate}, which holds until the next reading. Let the first one be for the start of the run: SWMM does not look back for what holds then. A time without a date is on the day of the date above it, or with none above counts from the start of the run.${wrong === null ? '' : ` ${wrong}`}`,
        set: (next, typed) => setEvaporationReadings(next, typed),
      });
    } else if (known !== undefined && table && 'file' in table) {
      fields.push(seriesFile('evaporation-series-file', known, table.file, ` The page does not check it: let it begin with a reading for the start of the run, for SWMM does not look back for what holds then, and have no rate in ${rate} below 0, which SWMM makes water of.`));
    }
  }
  fields.push({
    id: 'evaporation-dry', label: 'While it rains', type: 'choice', ...chosen(now.dryOnly ? 'YES' : 'NO', [['NO', 'It evaporates all the same'], ['YES', 'Nothing evaporates from the surface']], true),
    hint: 'The surface is that of the subcatchments. Ponds and open channels lose water in the rain either way.',
    set: (next, value) => setDryOnly(next, value === 'YES'),
  });
  // How fast the ground dries, once the model has a pattern of twelve months for it.
  if (monthly.length > 0 || now.recovery !== '') {
    const idle = idleRecovery(model);
    fields.push({
      id: 'evaporation-recovery', label: 'The ground dries faster or slower by', type: 'choice',
      ...chosen(now.recovery, [['', 'Nothing: the same all year'], ...(idle === null ? [] : [[now.recovery, `${now.recovery}, which is not of twelve months`] as const]), ...monthly.map(({ name }) => [name, name] as const)], false),
      hint: idle ?? 'A pattern of twelve months, from the Data tab, that multiplies how fast the ground takes water again after rain.',
      set: (next, typed) => setRecovery(next, typed),
    });
  }
  return { title: 'Evaporation', fields };
}

/** What can be changed about the run as a whole. */
export function modelFields(doc: Doc): Group[] {
  const model = modelOf(doc);
  const option = (name: string): string => optionText(model, name) || OPTION_DEFAULTS[name] || '';
  const choice = (label: string, name: string, choices: readonly (readonly [string, string])[], hint?: string): Field => ({
    id: name, label, type: 'choice', ...chosen(option(name), choices, true), ...(hint === undefined ? {} : { hint }), set: (now, value) => setOption(now, name, value),
  });
  const date = (label: string, name: string, report?: string): Field => ({
    id: name, label, type: 'date', value: option(name),
    set: (now, typed) => {
      if (!isDate(typed)) return { problem: 'Pick a date.' };
      // The report starts with the run unless somebody set it apart.
      const together = report !== undefined && optionText(model, report) !== '' && optionText(model, report) === optionText(model, name);
      return together ? setOption(setOption(now, name, typed), report, typed) : setOption(now, name, typed);
    },
  });
  const clock = (label: string, name: string, report?: string): Field => ({
    id: name, label, type: 'text', value: option(name), hint: 'Hours and minutes of the day, such as 06:00.',
    set: (now, typed) => {
      const word = typed.trim();
      if (!isClock(word)) return { problem: 'Write a time of day, such as 06:00.' };
      const together = report !== undefined && optionText(model, report) !== '' && optionText(model, report) === optionText(model, name);
      return together ? setOption(setOption(now, name, word), report, word) : setOption(now, name, word);
    },
  });
  const step = (label: string, name: string, seconds: boolean, hint?: string): Field => ({
    id: name, label, type: 'text', value: option(name), hint: hint ?? (seconds ? 'In seconds, such as 5.' : 'Hours, minutes and seconds, such as 0:05:00.'),
    set: (now, typed) => {
      const word = plain(typed.trim());
      const fine = seconds ? (numberOf(word) ?? 0) > 0 || /^\d+:[0-5]\d:[0-5]\d$/.test(word) : /^\d+:[0-5]\d(:[0-5]\d)?$/.test(word) && /[1-9]/.test(word);
      return fine ? setOption(now, name, word) : { problem: seconds ? 'Write the seconds, such as 5 or 30.' : 'Write hours, minutes and seconds, such as 0:05:00.' };
    },
  });
  return [
    {
      title: 'The model', fields: [
        { id: 'title', label: 'Title', type: 'text', value: titleOf(doc), set: (now, typed) => setTitle(now, typed) },
        choice('Flows are in', 'FLOW_UNITS', [['LPS', 'Litres a second (L/s)'], ['CMS', 'Cubic metres a second (m³/s)'], ['MLD', 'Megalitres a day (ML/d)'], ['CFS', 'Cubic feet a second (cfs)'], ['GPM', 'US gallons a minute (gpm)'], ['MGD', 'Million US gallons a day (MGD)']],
          'With a metric flow, lengths are in metres, areas in hectares and rain in millimetres. With the others: feet, acres and inches. SWMM does not convert the numbers that are already in the model.'),
        choice('Water in the pipes is worked out by', 'FLOW_ROUTING', [['DYNWAVE', 'Dynamic wave: backwater and pressure too'], ['KINWAVE', 'Kinematic wave: downhill only'], ['STEADY', 'Steady flow']]),
        choice('Rain soaks in by', 'INFILTRATION', [['HORTON', 'Horton'], ['MODIFIED_HORTON', 'Modified Horton'], ['GREEN_AMPT', 'Green-Ampt'], ['MODIFIED_GREEN_AMPT', 'Modified Green-Ampt'], ['CURVE_NUMBER', 'Curve number']],
          'The numbers of each subcatchment stay as they are, so check them after a change here.'),
        choice('Water that comes out of a node', 'ALLOW_PONDING', [['NO', 'Is lost'], ['YES', 'Ponds and flows back in']]),
      ],
    },
    evaporationFields(doc),
    {
      title: 'Time', fields: [
        date('Starts on', 'START_DATE', 'REPORT_START_DATE'), clock('at', 'START_TIME', 'REPORT_START_TIME'), date('Ends on', 'END_DATE'), clock('at', 'END_TIME'),
        step('Saves results every', 'REPORT_STEP', false), step('Routing step', 'ROUTING_STEP', true, 'In seconds. A shorter step is slower and steadier.'),
        step('Runoff step in rain', 'WET_STEP', false), step('Runoff step when dry', 'DRY_STEP', false),
        // Only pollutants care how long it has been dry: it is the time they had to build up on the ground.
        ...(pollutantsOf(model).length === 0 ? [] : [{
          id: 'DRY_DAYS', label: 'Dry days before the run', type: 'number' as const, value: optionText(model, 'DRY_DAYS') || '0', unit: 'days',
          hint: 'The time that pollutants had to build up on the ground before the start. With 0 the run starts on clean ground.',
          set: (now: Doc, typed: string): Outcome => {
            const days = numberOf(plain(typed.trim()));
            if (days === null) return { problem: `${typed.trim() || 'Nothing'} is not a number.` };
            return days < 0 ? { problem: 'It cannot be below 0.' } : setOption(now, 'DRY_DAYS', plain(typed.trim()));
          },
        }]),
      ],
    },
  ];
}

// ---------------------------------------------------------------- what follows from the numbers

const FLOW_PER_UNIT: Record<string, number> = { CFS: 1, GPM: 448.831, MGD: 0.646317, CMS: 1, LPS: 1000, MLD: 86.4 };

/** What the numbers of a part add up to: the slope of a pipe and what it carries full, the rim of a manhole. */
export function factsOf(doc: Doc, ref: Ref): [string, string][] {
  const model = modelOf(doc);
  const unit = unitsOf(model);
  const short = (value: number, digits = 3): string => String(Number(value.toPrecision(digits)));
  if (familyOf(ref.kind) === 'node') {
    const row = rowOf(model, HOME[ref.kind], ref.id);
    const [invert, depth] = [numberOf(row?.[1]), numberOf(row?.[2])];
    return ref.kind !== 'outfall' && ref.kind !== 'divider' && invert !== null && depth !== null && depth > 0 ? [[ref.kind === 'storage' ? 'Full at' : 'Rim at', `${write(invert + depth, 3)} ${unit.length}`]] : [];
  }
  if (ref.kind === 'subcatchment') {
    const row = rowOf(model, 'SUBCATCHMENTS', ref.id);
    const [area, width] = [numberOf(row?.[3]), numberOf(row?.[5])];
    return area !== null && width !== null && width > 0 ? [['Water runs over the ground for', `${short((area * (unit.metric ? 10_000 : 43_560)) / width)} ${unit.length}`]] : [];
  }
  if (ref.kind !== 'conduit') return [];
  const row = rowOf(model, 'CONDUITS', ref.id);
  const invertOf = (node: string | undefined): number | null => {
    const found = node === undefined ? null : find(model, 'node', node);
    return found ? numberOf(rowOf(model, HOME[found.kind], found.id)?.[1]) : null;
  };
  const [up, down, length, rough] = [invertOf(row?.[1]), invertOf(row?.[2]), numberOf(row?.[3]), numberOf(row?.[4])];
  if (up === null || down === null || length === null || length <= 0) return [];
  // An offset is a height above the node, or with elevation offsets the invert of the pipe itself, which SWMM never puts below the node.
  const end = (invert: number, offset: string | undefined): number => {
    const value = numberOf(offset) ?? 0;
    return hasElevationOffsets(model) ? (offset === undefined || offset === '*' ? invert : Math.max(value, invert)) : invert + value;
  };
  const fall = end(up, row?.[5]) - end(down, row?.[6]);
  // SWMM's slope (link.c): the length of a pipe is its length along the slope.
  const slope = slopeFor(fall, length);
  const facts: [string, string][] = [['Slope', slope === 0 ? 'flat' : `${slope < 0 ? '−' : ''}${short(Math.abs(slope) * 100)}%${slope < 0 ? ', uphill' : ''}`]];
  const shape = rowOf(model, 'XSECTIONS', ref.id);
  const diameter = numberOf(shape?.[2]);
  if (key(shape?.[1] ?? '') === 'CIRCULAR' && diameter !== null && diameter > 0 && slope > 0 && rough !== null && rough > 0) {
    const barrels = Math.max(numberOf(shape?.[6]) ?? 1, 1);
    const full = ((unit.metric ? 1 : 1.486) / rough) * (Math.PI * diameter ** 2) / 4 * (diameter / 4) ** (2 / 3) * Math.sqrt(slope) * barrels * (FLOW_PER_UNIT[flowUnits(model)] ?? 1);
    facts.push(['Carries, just full', `${short(full)} ${unit.flow}`]);
  }
  return facts;
}
