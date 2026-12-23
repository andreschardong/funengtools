// Tables as an Excel file.
import { zip } from './zip';

/** A moment is in hours since 1970, on the clock it should show. */
export type Cell = string | number | null | { moment: number } | { day: number };

export interface Sheet {
  name: string;
  /** Column widths, in characters. */
  widths: readonly number[];
  /** The titles of the columns, which stay in view. Without them the sheet is plain text. */
  head: readonly string[] | null;
  rows: Iterable<readonly Cell[]>;
}

const escape = (text: string): string => text
  // Characters that XML does not allow would make Excel refuse the whole file.
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function columnName(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : columnName(Math.floor(index / 26) - 1) + columnName(index % 26);
}

/** Excel counts days from the end of 1899. */
export const excelDay = (hours: number): number => Number((hours / 24 + 25_569).toFixed(6));

const STYLE = { head: 1, moment: 2, day: 3, wrap: 4 } as const;

function cellXml(at: string, cell: Cell, style: number): string {
  if (cell === null || cell === '') return '';
  const s = style ? ` s="${style}"` : '';
  if (typeof cell === 'number') return `<c r="${at}"${s}><v>${cell}</v></c>`;
  if (typeof cell === 'string') return `<c r="${at}"${s} t="inlineStr"><is><t xml:space="preserve">${escape(cell)}</t></is></c>`;
  return 'moment' in cell ? `<c r="${at}" s="${STYLE.moment}"><v>${excelDay(cell.moment)}</v></c>` : `<c r="${at}" s="${STYLE.day}"><v>${excelDay(cell.day)}</v></c>`;
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RELATIONS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function sheetXml({ widths, head, rows }: Sheet): string[] {
  const names = Array.from({ length: Math.max(widths.length, head?.length ?? 0) + 1 }, (_, i) => columnName(i));
  const pieces = [`${XML}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0">${head ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : ''}</sheetView></sheetViews><cols>${widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('')}</cols><sheetData>`];
  let row = 0;
  let lines: string[] = [];
  const add = (cells: readonly Cell[], style: number): void => {
    row += 1;
    lines.push(`<row r="${row}">${cells.map((cell, i) => cellXml(`${names[i] ?? columnName(i)}${row}`, cell, style)).join('')}</row>`);
    if (lines.length === 5000) {
      pieces.push(lines.join(''));
      lines = [];
    }
  };
  if (head) add(head, STYLE.head);
  for (const cells of rows) add(cells, head ? 0 : STYLE.wrap);
  pieces.push(lines.join(''), `</sheetData>${head && row > 1 ? `<autoFilter ref="A1:${columnName(head.length - 1)}${row}"/>` : ''}</worksheet>`);
  return pieces;
}

export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function workbook(sheets: readonly Sheet[]): Promise<Blob> {
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return zip([
    ['[Content_Types].xml', [`${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}.worksheet+xml"/>`).join('')}</Types>`]],
    ['_rels/.rels', [`${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELATIONS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`]],
    ['xl/workbook.xml', [`${XML}<workbook xmlns="${MAIN}" xmlns:r="${RELATIONS}"><sheets>${sheets.map(({ name }, i) => `<sheet name="${escape(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`]],
    ['xl/_rels/workbook.xml.rels', [`${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${RELATIONS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${RELATIONS}/styles" Target="styles.xml"/></Relationships>`]],
    ['xl/styles.xml', [`${XML}<styleSheet xmlns="${MAIN}"><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd\\ hh:mm"/><numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFCF2E"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs></styleSheet>`]],
    ...sheets.map((sheet, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(sheet)] as const),
  ], XLSX);
}

/** Hands a file to the visitor. */
export function download(content: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(content);
  link.download = name;
  link.click();
  // Safari still needs the address for a moment after the click.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
/** A name that every system accepts for a file. */
export const fileName = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9.]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
