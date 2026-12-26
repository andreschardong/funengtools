// The text of a model, kept line for line, so that a change to one pipe leaves every other line of the file as its author
// wrote it: comments, spacing and the sections this page knows nothing about.
import { key, sectionOf, words } from '../../compare/model';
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

/** The file as lines that a model comes from. */
const sources = new WeakMap<Model, Doc>();
/** The section that the file of a model ends with, where the model comes from a file as lines. */
export const lastSectionOf = (model: Model): Section | null => sources.get(model)?.parts.slice(1).at(-1)?.name ?? null;
/** The rows of some sections in the order of the file, where it matters to SWMM which section comes first. */
export function rowsThrough(model: Model, sections: readonly Section[]): (readonly [Section, Row])[] {
  const parts = sources.get(model)?.parts.slice(1);
  if (!parts) return sections.flatMap((section) => (model.sections.get(section) ?? []).map((row) => [section, row] as const));
  return parts.flatMap((part) => {
    const { name } = part;
    return name === null || !sections.includes(name) ? [] : rowsIn(part).flatMap((row) => (row ? [[name, row] as const] : []));
  });
}

/** What was worked out from the lines of one part of a file. */
const kept = new WeakMap<Part, Map<string, unknown>>();
/**
 * Something worked out from the rows of one section, once for as long as its lines stay as they are. Most changes to a
 * model leave a section alone, and a long time series is then not read again after every one of them.
 */
export function onceIn<T>(model: Model, section: Section, name: string, make: (rows: readonly Row[]) => T): T {
  const [own, more] = once(model, `parts:${section}`, () => sources.get(model)?.parts.filter((part) => part.name === section) ?? []);
  if (!own || more) return once(model, `${section}:${name}`, () => make(model.sections.get(section) ?? []));
  let made = kept.get(own);
  if (!made) kept.set(own, made = new Map());
  if (!made.has(name)) made.set(name, make(model.sections.get(section) ?? []));
  return made.get(name) as T;
}

/** SWMM takes no more of a line than this at once, in bytes, and what is left for a line of its own (fgets with MAXLINE in input.c). */
export const MOST_BYTES = 1023;
/** The bytes of a line that is too long for SWMM, and null for any other. A letter is three bytes at most. */
function bytesOf(line: string): Uint8Array | null {
  const bytes = line.length * 3 > MOST_BYTES ? new TextEncoder().encode(line) : null;
  return bytes !== null && bytes.length > MOST_BYTES ? bytes : null;
}
/** Such a line as the lines that SWMM takes it for. */
const piecesOf = (bytes: Uint8Array): string[] => Array.from({ length: Math.ceil(bytes.length / MOST_BYTES) }, (_, i) => new TextDecoder().decode(bytes.subarray(i * MOST_BYTES, (i + 1) * MOST_BYTES)));
/** How long a line is to SWMM that is more than one to it, and null for any other. Blanks and notes at the end of a line are nothing to it either way. */
export function longLine(line: string): number | null {
  const bytes = bytesOf(line);
  return bytes !== null && piecesOf(bytes).slice(1).some((piece) => words(piece).length > 0) ? bytes.length : null;
}
/** A line that is more than one to SWMM: how long it is to it, the words of each line that it makes of the rest, and whether no row stands below it in its section. */
export interface LongLine { readonly bytes: number; readonly rest: readonly (readonly string[])[]; readonly isLast: boolean }
/** A part with its lines as SWMM takes them, and the rows of the page that are more than one line to it. */
interface Cut { readonly part: Part; readonly rows: ReadonlyMap<Row, LongLine> }
const cuts = new WeakMap<Part, Cut>();
function cutOf(part: Part): Cut {
  let made = cuts.get(part);
  if (!made) {
    const rows = new Map<Row, LongLine>();
    made = { part, rows };
    if (part.lines.some((line) => bytesOf(line) !== null)) {
      const own = rowsIn(part);
      const last = own.findLastIndex((row) => row !== null);
      const lines = part.lines.flatMap((line, at) => {
        const bytes = bytesOf(line);
        if (bytes === null) return [line];
        const pieces = piecesOf(bytes);
        // Blanks and notes at the end of a line are nothing to SWMM either way.
        const rest = pieces.slice(1).map((piece) => words(piece)).filter((piece) => piece.length > 0);
        const row = own[at];
        if (row && rest.length > 0) rows.set(row, { bytes: bytes.length, rest, isLast: at === last });
        return pieces;
      });
      made = { part: { ...part, lines }, rows };
    }
    cuts.set(part, made);
  }
  return made;
}
/** The model with the lines that are too long for SWMM cut where it cuts them. The same model where it has none. */
export const asCut = (model: Model): Model => once(model, 'cut', () => {
  const doc = sources.get(model);
  const parts = doc?.parts.map((part) => cutOf(part).part);
  return !doc || !parts || parts.every((part, i) => part === doc.parts[i]) ? model : modelOf({ ...doc, parts });
});
/** The rows of a section that are more than one line to SWMM. */
export const longRows = (model: Model, section: Section): ReadonlyMap<Row, LongLine> => once(model, `long:${section}`, () => new Map((sources.get(model)?.parts ?? []).flatMap((part) => (part.name === section ? [...cutOf(part).rows] : []))));

/** The rows of a section by the key of their first word, in the order in which the file first has each. */
export const rowsNamed = (model: Model, section: Section): ReadonlyMap<string, readonly Row[]> => onceIn(model, section, 'named', (rows) => {
  const found = new Map<string, Row[]>();
  for (const row of rows) {
    const name = key(row[0] as string);
    const own = found.get(name);
    if (own) own.push(row);
    else found.set(name, [row]);
  }
  return found;
});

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
    sources.set(model, doc);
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

export type Rows = readonly (readonly string[])[];

/**
 * Goes through the rows of a section. The answer for a row is the rows that stand in its place, or nothing to leave it.
 * Where the row itself is among them it stays as it is written, with its note, and the others go above it and below it.
 * Where it is not, the first of them takes over its note and its comment. No rows take it out, and its note with it.
 */
export function swapRows(doc: Doc, section: Section, change: (row: Row) => Rows | undefined): Doc {
  let touched = false;
  const parts = doc.parts.map((part) => {
    if (part.name !== section) return part;
    let lines: string[] | null = null;
    rowsIn(part).forEach((row, i) => {
      const line = part.lines[i] as string;
      const next = row ? change(row) : undefined;
      if (next === undefined || (next.length === 1 && same(next[0] as readonly string[], row as Row))) {
        lines?.push(line);
        return;
      }
      lines ??= part.lines.slice(0, i);
      const notes: string[] = [];
      while (lines.length && isNote(lines.at(-1) as string)) notes.unshift(lines.pop() as string);
      if (next.length === 0) return;
      const at = next.indexOf(row as Row);
      const own = at < 0 ? lineOf(next[0] as readonly string[], commentOf(line)) : line;
      lines.push(...next.slice(0, Math.max(at, 0)).map((one) => lineOf(one)), ...notes, own, ...next.slice(Math.max(at, 0) + 1).map((one) => lineOf(one)));
    });
    if (!lines) return part;
    touched = true;
    return { ...part, lines };
  });
  return touched ? { ...doc, parts } : doc;
}

export type Change = (row: Row) => readonly string[] | null | undefined;

/** The same for one row at a time. The answer for a row is its new words, null to take it out or nothing to leave it. */
export const changeRows = (doc: Doc, section: Section, change: Change): Doc => swapRows(doc, section, (row) => {
  const next = change(row);
  return next === undefined ? undefined : next === null ? [] : [next];
});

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

/** A section that ends with the empty line that the next one comes after. */
const spaced = (part: Part): Part => ((part.lines.at(-1) ?? '').trim() === '' ? part : { ...part, lines: [...part.lines, ''] });

/**
 * Moves a section one up where the file ends with it. SWMM works the last transect out when the next section begins
 * (input.c), so a file that ends with its transects stops with an error.
 */
export function notLast(doc: Doc, section: Section): Doc {
  const at = doc.parts.length - 1;
  if (at < 2 || (doc.parts[at] as Part).name !== section) return doc;
  const parts = [...doc.parts];
  const [moved] = parts.splice(at, 1) as [Part];
  parts.splice(at - 1, 0, spaced(moved));
  return { ...doc, parts };
}

/** Moves a section down to right below another one, where it stands above it and SWMM reads the two in the order of the file. */
export function below(doc: Doc, section: Section, other: Section): Doc {
  const last = doc.parts.findLastIndex((part) => part.name === other);
  const isEarly = (part: Part, i: number): boolean => i < last && part.name === section;
  const early = doc.parts.filter(isEarly);
  if (early.length === 0) return doc;
  return { ...doc, parts: doc.parts.flatMap((part, i) => (isEarly(part, i) ? [] : i === last ? [part, ...early].map(spaced) : [part])) };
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
      if (!placed) for (const next of rows) lines.push(lineOf(next));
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
