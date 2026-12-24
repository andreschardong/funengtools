// The text of a model, kept line for line, so that a change to one pipe leaves every other line of the file as its author
// wrote it: comments, spacing and the sections this page knows nothing about.
import { sectionOf, words } from '../../compare/model';
import type { Model, Row, Section } from '../../compare/model';

/** One section of the file: its [NAME] line and what follows it. The first part of a file is what stands before any section. */
export interface Part { readonly name: Section | null; readonly head: string; readonly lines: readonly string[] }
export interface Doc { readonly parts: readonly Part[]; readonly newline: string }

export function parseDoc(text: string): Doc {
  const parts: { name: Section | null; head: string; lines: string[] }[] = [{ name: null, head: '', lines: [] }];
  for (const line of text.split(/\r\n|\n|\r/)) {
    const [first] = words(line);
    if (first?.startsWith('[')) parts.push({ name: sectionOf(first), head: line, lines: [] });
    else (parts.at(-1) as { lines: string[] }).lines.push(line);
  }
  return { parts, newline: text.includes('\r\n') ? '\r\n' : '\n' };
}

export const writeDoc = ({ parts, newline }: Doc): string => parts.flatMap(({ head, lines }, i) => (i === 0 ? lines : [head, ...lines])).join(newline);

/** The words of every line of a part, or null for a line without any. A part that did not change is read once. */
const read = new WeakMap<Part, readonly (Row | null)[]>();
function rowsIn(part: Part): readonly (Row | null)[] {
  let rows = read.get(part);
  if (!rows) {
    rows = part.lines.map((line) => {
      const row = words(line);
      return row.length ? row : null;
    });
    read.set(part, rows);
  }
  return rows;
}

const models = new WeakMap<Doc, Model>();
/** The model as SWMM reads it. The same as parsing the written text, without writing it. */
const known = new WeakMap<Model, Map<string, unknown>>();
/** Something worked out from a model, once: a model does not change, and a large one is asked thousands of times. */
export function once<T>(model: Model, name: string, make: () => T): T {
  let made = known.get(model);
  if (!made) known.set(model, made = new Map());
  if (!made.has(name)) made.set(name, make());
  return made.get(name) as T;
}

/** The section that the file of a model ends with, where the model comes from a file as lines. */
const lasts = new WeakMap<Model, Section | null>();
export const lastSectionOf = (model: Model): Section | null => lasts.get(model) ?? null;

export function modelOf(doc: Doc): Model {
  let model = models.get(doc);
  if (!model) {
    const sections = new Map<Section, Row[]>();
    const unknown: string[] = [];
    doc.parts.forEach((part, i) => {
      if (i === 0) return;
      if (part.name === null) {
        unknown.push(words(part.head)[0] as string);
        return;
      }
      const rows = sections.get(part.name) ?? [];
      sections.set(part.name, rows);
      for (const row of rowsIn(part)) if (row) rows.push(row);
    });
    model = { sections, unknown };
    lasts.set(model, doc.parts.length > 1 ? (doc.parts.at(-1) as Part).name : null);
    models.set(doc, model);
  }
  return model;
}

const quoted = (word: string): string => (word === '' || /[\s;]/.test(word) ? `"${word}"` : word);
/** A line of the file from its words, in columns as EPA's program writes them. */
export const lineOf = (row: readonly string[], comment = ''): string => `${row.map((word, i) => (i === row.length - 1 ? quoted(word) : quoted(word).padEnd(16))).join(' ')}${comment && `  ${comment}`}`;
const commentOf = (line: string): string => {
  const at = line.indexOf(';');
  return at < 0 ? '' : line.slice(at);
};
const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((word, i) => word === b[i]);
/** A line that is the note of the row under it: EPA's program writes the description of a part that way. */
const isNote = (line: string): boolean => /^\s*;(?!;)/.test(line);

export type Change = (row: Row) => readonly string[] | null | undefined;

/** Goes through the rows of a section. The answer for a row is its new words, null to take it out or nothing to leave it. */
export function changeRows(doc: Doc, section: Section, change: Change): Doc {
  let touched = false;
  const parts = doc.parts.map((part) => {
    if (part.name !== section) return part;
    const rows = rowsIn(part);
    let lines: string[] | null = null;
    rows.forEach((row, i) => {
      const next = row ? change(row) : undefined;
      if (next === undefined || (next !== null && same(next, row as Row))) {
        lines?.push(part.lines[i] as string);
        return;
      }
      lines ??= part.lines.slice(0, i);
      if (next === null) while (lines.length && isNote(lines.at(-1) as string)) lines.pop();
      else lines.push(lineOf(next, commentOf(part.lines[i] as string)));
    });
    if (!lines) return part;
    touched = true;
    return { ...part, lines };
  });
  return touched ? { ...doc, parts } : doc;
}

/** The order in which EPA's program writes the sections, which is where a new one goes. */
const ORDER: readonly Section[] = [
  'TITLE', 'OPTIONS', 'FILES', 'EVAPORATION', 'TEMPERATURE', 'ADJUSTMENTS', 'RAINGAGES', 'SUBCATCHMENTS', 'SUBAREAS', 'INFILTRATION', 'LID_CONTROLS',
  'LID_USAGE', 'AQUIFERS', 'GROUNDWATER', 'GWF', 'SNOWPACKS', 'JUNCTIONS', 'OUTFALLS', 'DIVIDERS', 'STORAGE', 'CONDUITS', 'PUMPS', 'ORIFICES', 'WEIRS',
  'OUTLETS', 'XSECTIONS', 'TRANSECTS', 'STREETS', 'INLETS', 'INLET_USAGE', 'LOSSES', 'CONTROLS', 'POLLUTANTS', 'LANDUSES', 'COVERAGES', 'LOADINGS',
  'BUILDUP', 'WASHOFF', 'TREATMENT', 'INFLOWS', 'DWF', 'RDII', 'HYDROGRAPHS', 'CURVES', 'TIMESERIES', 'PATTERNS', 'EVENTS', 'REPORT', 'TAGS', 'MAP',
  'COORDINATES', 'VERTICES', 'POLYGONS', 'SYMBOLS', 'LABELS', 'BACKDROP', 'PROFILES',
];
/** What stands over the columns of a section that this page starts. */
const HEADS: Partial<Record<Section, readonly string[]>> = {
  RAINGAGES: ['Name', 'Format', 'Interval', 'SCF', 'Source'],
  SUBCATCHMENTS: ['Name', 'Rain gage', 'Outlet', 'Area', '%Imperv', 'Width', '%Slope', 'CurbLen'],
  SUBAREAS: ['Subcatchment', 'N-Imperv', 'N-Perv', 'S-Imperv', 'S-Perv', 'PctZero', 'RouteTo'],
  INFILTRATION: ['Subcatchment', 'Param1', 'Param2', 'Param3', 'Param4', 'Param5'],
  JUNCTIONS: ['Name', 'Elevation', 'MaxDepth', 'InitDepth', 'SurDepth', 'Aponded'],
  OUTFALLS: ['Name', 'Elevation', 'Type', 'Stage Data', 'Gated'],
  STORAGE: ['Name', 'Elev.', 'MaxDepth', 'InitDepth', 'Shape', 'Curve or params'],
  CONDUITS: ['Name', 'From Node', 'To Node', 'Length', 'Roughness', 'InOffset', 'OutOffset', 'InitFlow', 'MaxFlow'],
  PUMPS: ['Name', 'From Node', 'To Node', 'Pump Curve', 'Status', 'Startup', 'Shutoff'],
  ORIFICES: ['Name', 'From Node', 'To Node', 'Type', 'Offset', 'Qcoeff', 'Gated', 'CloseTime'],
  WEIRS: ['Name', 'From Node', 'To Node', 'Type', 'CrestHt', 'Qcoeff', 'Gated', 'EndCon', 'EndCoeff'],
  OUTLETS: ['Name', 'From Node', 'To Node', 'Offset', 'Type', 'QTable/Qcoeff', 'Qexpon', 'Gated'],
  XSECTIONS: ['Link', 'Shape', 'Geom1', 'Geom2', 'Geom3', 'Geom4', 'Barrels'],
  LOSSES: ['Link', 'Kentry', 'Kexit', 'Kavg', 'Flap Gate', 'Seepage'],
  CURVES: ['Name', 'Type', 'X-Value', 'Y-Value'],
  TIMESERIES: ['Name', 'Date', 'Time', 'Value'],
  COORDINATES: ['Node', 'X-Coord', 'Y-Coord'],
  VERTICES: ['Link', 'X-Coord', 'Y-Coord'],
  POLYGONS: ['Subcatchment', 'X-Coord', 'Y-Coord'],
  SYMBOLS: ['Gage', 'X-Coord', 'Y-Coord'],
};

/** Puts rows at the end of a section. A section that the file does not have yet is started where EPA's program would put it. */
export const addRows = (doc: Doc, section: Section, rows: readonly (readonly string[])[]): Doc => addLines(doc, section, rows.map((row) => lineOf(row)));

/** The same with lines as they are to stand in the file, for the sections that are not columns. */
export function addLines(doc: Doc, section: Section, added: readonly string[]): Doc {
  if (added.length === 0) return doc;
  const parts = [...doc.parts];
  const at = parts.findLastIndex((part) => part.name === section);
  if (at >= 0) {
    const { lines } = parts[at] as Part;
    let end = lines.length;
    while (end > 0 && (lines[end - 1] as string).trim() === '') end -= 1;
    parts[at] = { ...(parts[at] as Part), lines: [...lines.slice(0, end), ...added, ...lines.slice(end)] };
    return { ...doc, parts };
  }
  const place = ORDER.indexOf(section);
  const later = parts.findIndex((part, i) => i > 0 && part.name !== null && ORDER.indexOf(part.name) > place);
  const where = later < 0 ? parts.length : later;
  // A section starts after an empty line, and the file ends with one.
  const before = parts[where - 1] as Part;
  if (where > 1 && (before.lines.at(-1) ?? '').trim() !== '') parts[where - 1] = { ...before, lines: [...before.lines, ''] };
  else if (where === 1 && before.lines.length === 1 && before.lines[0] === '') parts[0] = { ...before, lines: [] };
  const head = HEADS[section];
  parts.splice(where, 0, { name: section, head: `[${section}]`, lines: [...(head ? [`;;${head.map((word, i) => word.padEnd(i ? 16 : 14)).join(' ').trimEnd()}`] : []), ...added, ''] });
  return { ...doc, parts };
}

/** Puts lines in place of everything that a section has. A model without the section gets it. */
export function setLines(doc: Doc, section: Section, lines: readonly string[]): Doc {
  if (!doc.parts.some((part) => part.name === section)) return addLines(doc, section, lines);
  let first = true;
  return {
    ...doc,
    parts: doc.parts.map((part) => {
      if (part.name !== section) return part;
      // The lines go into the first section of that name, and a second one is emptied.
      const next = first ? [...lines, ''] : [];
      first = false;
      return { ...part, lines: next };
    }),
  };
}

/**
 * Moves a section one up where the file ends with it. SWMM works the last transect out when the next section begins
 * (input.c), so a file that ends with its transects stops with an error.
 */
export function notLast(doc: Doc, section: Section): Doc {
  const at = doc.parts.length - 1;
  if (at < 2 || (doc.parts[at] as Part).name !== section) return doc;
  const parts = [...doc.parts];
  const [moved] = parts.splice(at, 1) as [Part];
  // A section ends with the empty line that the next one comes after.
  parts.splice(at - 1, 0, (moved.lines.at(-1) ?? '').trim() === '' ? moved : { ...moved, lines: [...moved.lines, ''] });
  return { ...doc, parts };
}

/** Puts rows in place of the rows that a test picks, where the first of them stood, or at the end of the section. */
export function replaceRows(doc: Doc, section: Section, test: (row: Row) => boolean, rows: readonly (readonly string[])[]): Doc {
  // The same rows again leave the file as it was written.
  const now = doc.parts.flatMap((part) => (part.name === section ? rowsIn(part).filter((row): row is Row => row !== null && test(row)) : []));
  if (now.length === rows.length && now.every((row, i) => same(row, rows[i] as readonly string[]))) return doc;
  let placed = false;
  const parts = doc.parts.map((part) => {
    if (part.name !== section) return part;
    const old = rowsIn(part);
    if (!old.some((row) => row && test(row))) return part;
    const lines: string[] = [];
    old.forEach((row, i) => {
      if (!row || !test(row)) {
        lines.push(part.lines[i] as string);
        return;
      }
      if (!placed) lines.push(...rows.map((next) => lineOf(next)));
      placed = true;
    });
    return { ...part, lines };
  });
  return placed ? { ...doc, parts } : addRows(doc, section, rows);
}

const isText = (line: string): boolean => line.trim() !== '' && !line.trim().startsWith(';');
/** The first line of the title, which is what a model is called. */
export const titleOf = (doc: Doc): string => doc.parts.find((part) => part.name === 'TITLE')?.lines.find(isText)?.trim() ?? '';

export function setTitle(doc: Doc, typed: string): Doc {
  // A bracket at the start of a line would open a section.
  const text = typed.trim().replace(/^\[+/, '');
  const parts = [...doc.parts];
  const at = parts.findIndex((part) => part.name === 'TITLE');
  if (at < 0) {
    if (text === '') return doc;
    parts.splice(1, 0, { name: 'TITLE', head: '[TITLE]', lines: [text, ''] });
    return { ...doc, parts };
  }
  const part = parts[at] as Part;
  const line = part.lines.findIndex(isText);
  if ((line < 0 ? '' : (part.lines[line] as string).trim()) === text) return doc;
  parts[at] = { ...part, lines: line < 0 ? [text, ...part.lines] : text === '' ? part.lines.toSpliced(line, 1) : part.lines.with(line, text) };
  return { ...doc, parts };
}

/** Changes the lines of a section as text, for the sections that are not columns: the title and the control rules. */
export function changeLines(doc: Doc, section: Section, change: (line: string) => string): Doc {
  let touched = false;
  const parts = doc.parts.map((part) => {
    if (part.name !== section) return part;
    const lines = part.lines.map(change);
    if (lines.every((line, i) => line === part.lines[i])) return part;
    touched = true;
    return { ...part, lines };
  });
  return touched ? { ...doc, parts } : doc;
}
