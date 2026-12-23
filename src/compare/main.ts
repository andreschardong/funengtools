import { createCopier } from '../shared/copy';
import { byId, h, say } from '../shared/dom';
import { numeral } from '../shared/numbers';
import { XLSX, download, fileName, workbook } from '../shared/xlsx';
import type { Cell } from '../shared/xlsx';
import { checkModel } from './checks';
import type { Finding, Item } from './checks';
import { differencesOf, movedOnMap } from './diff';
import type { Difference } from './diff';
import { flowUnits, looksLikeModel, optionOf, parseModel } from './model';
import type { Model } from './model';
import { KINDS, plural, unitText } from './parts';
import { AFTER, BEFORE } from './sample';
import { totalsOf } from './totals';
import type { Total } from './totals';
import {
  count, freshOf, percentText, summaryOf, titleOf, valueText,
} from './words';

type Side = 'before' | 'after';
interface Loaded {
  name: string;
  model: Model;
}
const files: Record<Side, Loaded | null> = { before: null, after: null };
const SIDES = ['before', 'after'] as const;
const EMPTY = 'Choose a file or drop it here';
/** Rows and names shown before "Show all": a list of thousands makes a phone crawl. */
const [MOST_ROWS, MOST_ITEMS] = [40, 12];

const verdict = byId('verdict');
const more = byId('more');
const warning = byId('warning');
const filter = byId<HTMLInputElement>('filter');

/** What is on the page now, for the filter and the buttons. */
let shown: { model: Model; older: Model | null; differences: Difference[]; findings: Finding[]; fresh: Set<Item>; totals: Total[] } | null = null;

// ---------------------------------------------------------------- the lists
const show = (id: string, visible: boolean): void => {
  byId(id).hidden = !visible;
};

function listItems(items: readonly Item[], fresh: ReadonlySet<Item>, tagged: boolean): HTMLElement {
  const box = h('ul');
  const line = (item: Item): HTMLElement => h('li', null, h('strong', null, item.name), ` ${item.detail}`, tagged && fresh.has(item) && h('span', { class: 'tag' }, 'new'));
  // New trouble first: that is what the last edit did.
  const sorted = [...items].sort((a, b) => Number(fresh.has(b)) - Number(fresh.has(a)));
  box.append(...sorted.slice(0, MOST_ITEMS).map(line));
  if (sorted.length > MOST_ITEMS) {
    const button = h('button', { type: 'button', class: 'text-button' }, `Show all ${sorted.length.toLocaleString('en-CA')}`);
    button.addEventListener('click', () => {
      box.replaceChildren(...sorted.map(line));
      box.tabIndex = -1;
      box.focus({ preventScroll: true });
    });
    box.append(h('li', null, button));
  }
  return box;
}

function showFindings({ findings, fresh, older }: NonNullable<typeof shown>): void {
  show('findings-part', true);
  // Where everything is new, saying so at every line says nothing.
  const tagged = Boolean(older && fresh.size && fresh.size < findings.flatMap(({ items }) => items).length);
  const stops = findings.some(({ level }) => level === 'stop');
  say(byId('findings-lead'), !findings.length
    ? 'None of the checks found anything. Suspicious, but congratulations.'
    : `${stops ? 'SWMM won’t run this file until the red ones are fixed. The rest' : 'SWMM runs with all of these. They'} may be meant, so have a look.${tagged ? ' “New” means the older version didn’t have it.' : ''}`);
  byId('findings').replaceChildren(...findings.map((finding) => h('li', { class: `finding${finding.level === 'stop' ? ' is-stop' : ''}` },
    h('h3', null, titleOf(finding)),
    h('p', null, finding.why, finding.joke !== undefined && h('span', { class: 'joke' }, ` ${finding.joke}`)),
    listItems(finding.items, fresh, tagged))));
}

function showTotals({ totals, model, older }: NonNullable<typeof shown>): void {
  show('totals-part', totals.length > 0);
  const text = (value: number | null, { unit, decimals }: Total, of: Model): string => {
    if (value === null) return '–';
    const suffix = unitText(unit, of);
    return `${numeral(value, decimals)}${suffix === '%' ? '%' : suffix && ` ${suffix}`}`;
  };
  byId('totals').replaceChildren(
    h('thead', null, h('tr', null, h('td'), older && h('th', { scope: 'col' }, 'Before'), h('th', { scope: 'col' }, older ? 'After' : 'In this file'), older && h('th', { scope: 'col' }, 'Change'))),
    h('tbody', null, ...totals.map((total) => {
      const { before, after } = total;
      const [old, now] = [older && text(before, total, older), text(after, total, model)];
      const change = before !== null && after !== null && old !== now
        ? total.unit === 'percent' ? `${after < before ? '−' : '+'}${numeral(Math.abs(after - before), 1)} points` : percentText(before ? ((after - before) / before) * 100 : null)
        : '';
      return h('tr', null, h('th', { scope: 'row' }, total.label), older && h('td', null, old), h('td', null, now), older && h('td', null, change));
    })),
  );
}

const HOW = { added: 'Added', removed: 'Removed' } as const;
/** An added pipe in one line: what it connects and how big it is. */
const describe = ({ how, changes }: Difference, model: Model): string => changes
  .map(({ label, before, after, unit }) => (label.startsWith('Rows (') ? `${how === 'added' ? after : before}` : `${label}: ${valueText(how === 'added' ? after : before, unit, model)}`))
  .join('; ');

/** The lines of a table: what happened to one thing takes one line for each value. */
function linesOf(difference: Difference, { model, older }: { model: Model; older: Model }): string[][] {
  const { how, name, was, changes } = difference;
  if (how === 'renamed') return [[name, 'Renamed', was as string, name, '']];
  if (how === 'added' || how === 'removed') return [[name, HOW[how], describe(difference, how === 'added' ? model : older)]];
  return changes.map(({ label, before, after, unit, percent }) => [name, label, valueText(before, unit, older), valueText(after, unit, model), percentText(percent)]);
}

function showChanges(): void {
  const older = shown?.older;
  show('changes-part', Boolean(older));
  if (!shown || !older) return;
  const { differences, model } = shown;
  const wanted = filter.value.trim().toLowerCase();
  let hits = 0;
  const kinds = KINDS.flatMap((kind) => {
    const own = differences.filter((difference) => difference.kind === kind);
    const lines = own.map((difference) => ({ how: difference.how, lines: linesOf(difference, { model, older }).filter((cells) => !wanted || cells.some((cell) => cell.toLowerCase().includes(wanted))) })).filter(({ lines: rows }) => rows.length);
    if (!lines.length) return [];
    hits += lines.length;
    const row = (cells: readonly string[], how: string, first: boolean): HTMLElement => h('tr', { class: `is-${how}` },
      h('th', { scope: 'row' }, first ? cells[0] : h('span', { class: 'visually-hidden' }, cells[0])),
      h('td', { class: 'how' }, cells[1]),
      ...(cells.length === 3 ? [h('td', { class: 'all', colspan: 3 }, cells[2])] : cells.slice(2).map((cell) => h('td', null, cell))));
    const rows = lines.flatMap(({ how, lines: own }) => own.map((cells, i) => [cells, how, i === 0] as const));
    const body = h('tbody', null, ...rows.slice(0, MOST_ROWS).map((args) => row(...args)));
    const id = `kind-${kind.toLowerCase().replace(/ /g, '-')}`;
    const section = h('section', { class: 'kind', 'aria-labelledby': id },
      h('h3', { id }, `${plural(kind)} (${lines.length.toLocaleString('en-CA')})`),
      h('div', { class: 'scroll', tabindex: 0, role: 'group', 'aria-labelledby': id }, h('table', null,
        h('thead', null, h('tr', null, ...['Name', 'What', 'Before', 'After', 'Change'].map((title) => h('th', { scope: 'col' }, title)))), body)));
    if (rows.length > MOST_ROWS) {
      const all = h('button', { type: 'button', class: 'text-button' }, `Show all ${rows.length.toLocaleString('en-CA')} rows`);
      all.addEventListener('click', () => {
        body.replaceChildren(...rows.map((args) => row(...args)));
        (section.querySelector('.scroll') as HTMLElement).focus({ preventScroll: true });
        all.remove();
      });
      section.append(all);
    }
    return [section];
  });
  byId('changes').replaceChildren(...kinds);
  byId('filtered').textContent = wanted ? (hits ? `${hits.toLocaleString('en-CA')} of ${differences.length.toLocaleString('en-CA')}` : 'Nothing that changed has that in it.') : '';
}

// ---------------------------------------------------------------- the answer
function unitsNote(older: Model, model: Model): string {
  const notes: string[] = [];
  if (flowUnits(older) !== flowUnits(model)) notes.push(`The units went from ${flowUnits(older)} to ${flowUnits(model)}, so equal numbers may not mean the same thing.`);
  const offsets = (of: Model): string => optionOf(of, 'LINK_OFFSETS') || 'DEPTH';
  if (offsets(older) !== offsets(model)) notes.push(`Offsets went from ${offsets(older).toLowerCase()} to ${offsets(model).toLowerCase()}, so all of them look different even where the pipe didn’t move.`);
  return notes.join(' ');
}

function render(): void {
  for (const side of SIDES) {
    const file = files[side];
    byId(`name-${side}`).textContent = file?.name ?? EMPTY;
    byId(`drop-${side}`).classList.toggle('is-full', Boolean(file));
  }
  show('swap', Boolean(files.before && files.after));
  show('clear', Boolean(files.before ?? files.after));
  const [older, newer] = [files.before?.model ?? null, files.after?.model ?? null];
  const model = newer ?? older;
  if (!model) {
    shown = null;
    say(verdict, 'No files yet');
    say(more, 'Try the example to see what comes out.');
    for (const id of ['actions', 'findings-part', 'totals-part', 'changes-part', 'warning']) show(id, false);
    return;
  }
  const both = older && newer ? older : null;
  const findings = checkModel(model);
  const differences = both ? differencesOf(both, model) : [];
  shown = {
    model, older: both, differences, findings, fresh: freshOf(both && checkModel(both), findings), totals: totalsOf(both, model),
  };
  const troubles = findings.reduce((sum, { items }) => sum + items.length, 0);
  const trouble = troubles ? `${count(troubles, 'thing looks', 'things look')} wrong${both ? ` in the newer version${shown.fresh.size ? `, ${shown.fresh.size < troubles ? `${shown.fresh.size} of them` : troubles === 1 ? 'and it’s' : 'all of them'} new` : ''}` : ''}.` : '';
  if (both) {
    say(verdict, differences.length ? `${count(differences.length, 'thing')} changed.` : 'Nothing changed.');
    say(more, [differences.length ? `${summaryOf(differences)}.` : 'To SWMM, these two files are the same model.', trouble].filter(Boolean).join(' '));
  } else {
    say(verdict, troubles ? `${count(troubles, 'thing looks', 'things look')} wrong.` : 'Nothing looks wrong.');
    say(more, `This is a check of one file. Add the ${newer ? 'older' : 'newer'} version to see what changed.`);
  }
  const notes = [both ? unitsNote(both, model) : '', model.unknown.length ? `SWMM doesn’t know the section ${model.unknown.join(', ')} and would stop there.` : ''].filter(Boolean).join(' ');
  say(warning, notes);
  show('warning', Boolean(notes));
  show('actions', true);
  filter.value = '';
  showFindings(shown);
  showTotals(shown);
  showChanges();
  const moved = both ? movedOnMap(both, model) : 0;
  say(byId('map-note'), moved ? `${count(moved, 'thing')} moved on the map. SWMM doesn’t calculate with the map, so they’re not in the list.` : '');
  show('map-note', moved > 0);
}

// ---------------------------------------------------------------- the files
/** Old models often have the letters of Windows, such as é, and not those of the web. */
async function textOf(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

async function load(list: Iterable<File>, side: Side): Promise<void> {
  const chosen = [...list].slice(0, 2);
  // Two at once: the one saved first is the older version.
  if (chosen.length === 2) chosen.sort((a, b) => a.lastModified - b.lastModified);
  const problems: string[] = [];
  for (const [i, file] of chosen.entries()) {
    const model = parseModel(await textOf(file));
    if (looksLikeModel(model)) files[chosen.length === 2 ? SIDES[i] as Side : side] = { name: file.name, model };
    else problems.push(`${file.name} isn’t a SWMM input file. It should have sections such as [JUNCTIONS] and [CONDUITS].${/\.(out|rpt|hsf)$/i.test(file.name) ? ' This is one of its results.' : ''}`);
  }
  render();
  if (problems.length) {
    say(warning, problems.join(' '));
    show('warning', true);
  }
  verdict.focus({ preventScroll: true });
  verdict.scrollIntoView({ block: 'nearest' });
}

for (const side of SIDES) {
  const input = byId<HTMLInputElement>(`file-${side}`);
  input.multiple = true;
  input.addEventListener('change', () => {
    void load(input.files ?? [], side).then(() => {
      // Choosing the same file again, after an edit, has to count as a change.
      input.value = '';
    });
  });
  const drop = byId(`drop-${side}`);
  for (const type of ['dragenter', 'dragover']) drop.addEventListener(type, () => drop.classList.add('is-over'));
  for (const type of ['dragleave', 'drop']) drop.addEventListener(type, () => drop.classList.remove('is-over'));
  drop.addEventListener('drop', (event) => {
    event.stopPropagation();
    event.preventDefault();
    void load(event.dataTransfer?.files ?? [], side);
  });
}
// A file dropped beside the boxes would open in place of the page.
addEventListener('dragover', (event) => event.preventDefault());
addEventListener('drop', (event) => {
  event.preventDefault();
  if (event.dataTransfer?.files.length) void load(event.dataTransfer.files, files.before ? 'after' : 'before');
});

byId('example').addEventListener('click', () => {
  files.before = { name: 'maple-court-v1.inp (example)', model: parseModel(BEFORE) };
  files.after = { name: 'maple-court-v2-final-FINAL.inp (example)', model: parseModel(AFTER) };
  render();
  verdict.focus({ preventScroll: true });
});
byId('swap').addEventListener('click', () => {
  [files.before, files.after] = [files.after, files.before];
  render();
});
byId('clear').addEventListener('click', () => {
  files.before = null;
  files.after = null;
  render();
  byId('example').focus();
});
filter.addEventListener('input', showChanges);

// ---------------------------------------------------------------- taking it along
function changeRows(): string[][] {
  const { older, model, differences } = shown as NonNullable<typeof shown>;
  return older ? differences.flatMap((difference) => linesOf(difference, { model, older }).map((cells) => [difference.kind, ...(cells.length === 3 ? [cells[0] as string, cells[1] as string, difference.how === 'removed' ? cells[2] as string : '', difference.how === 'added' ? cells[2] as string : ''] : cells)])) : [];
}

byId('excel').addEventListener('click', () => {
  if (!shown) return;
  const { findings, fresh, totals, older, model } = shown;
  const value = (text: string | undefined): Cell => (text !== undefined && /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : text ?? '');
  const name = (files.after ?? files.before as Loaded).name.replace(/ \(example\)$/, '').replace(/\.inp$/i, '');
  void workbook([
    ...(older ? [{ name: 'Changes', widths: [18, 24, 34, 40, 40, 12], head: ['Part', 'Name', 'What', 'Before', 'After', 'Change'], rows: changeRows().map((cells) => cells.map(value)) }] : []),
    { name: 'To check', widths: [40, 16, 24, 60, 14, 12], head: ['What looks wrong', 'Part', 'Name', 'Detail', 'SWMM stops', ...(older ? ['New'] : [])], rows: findings.flatMap((finding) => finding.items.map((item) => [finding.one, item.kind, item.name, item.detail, finding.level === 'stop' ? 'yes' : 'no', ...(older ? [fresh.has(item) ? 'yes' : 'no'] : [])])) },
    { name: 'Totals', widths: [34, 16, 16, 10], head: ['', ...(older ? ['Before', 'After'] : ['In this file']), 'Unit'], rows: totals.map(({ label, before, after, unit }) => [label, ...(older ? [before] : []), after, unitText(unit, model)]) },
  ]).then((file) => download(new Blob([file], { type: XLSX }), `${fileName(name)}-${older ? 'changes' : 'check'}.xlsx`));
});

createCopier(byId<HTMLButtonElement>('copy'), () => {
  if (!shown) return '';
  const { findings, fresh } = shown;
  const rows = changeRows();
  return [
    `${verdict.textContent} ${more.textContent}`,
    ...(rows.length ? ['', 'Changes', ...rows.map(([kind, name, what, before, after, change]) => (what === 'Added' || what === 'Removed'
      ? `- ${kind} ${name}: ${what.toLowerCase()} (${before || after})`
      : `- ${kind} ${name}: ${what}, ${before} to ${after}${change ? ` (${change})` : ''}`))] : []),
    ...(findings.length ? ['', 'To check', ...findings.flatMap((finding) => finding.items.map((item) => `- ${item.kind} ${item.name} ${item.detail}${fresh.has(item) ? ' (new)' : ''}`))] : []),
  ].join('\n');
}, { copied: 'Copied', blocked: 'Copying is blocked' });
