// The table of all parts of one kind, under the map: a row a part, a number changed where it stands, and one value for
// all the rows that are ticked.
import { key, numberOf, rowsOf } from '../../compare/model';
import type { Model } from '../../compare/model';
import { byId, h } from '../../shared/dom';
import { numeral } from '../../shared/numbers';
import { modelOf } from '../edit/doc';
import type { Doc } from '../edit/doc';
import type { Field } from '../edit/fields';
import { HOME, sameRef } from '../edit/objects';
import type { Kind, Ref } from '../edit/objects';
import { KINDS, PLURALS, cellsOf, columnsOf, refsOf, setMany, setOne, wordsOf } from '../edit/sheet';
import type { Column, How } from '../edit/sheet';

export interface Host {
  doc: () => Doc | null;
  selected: () => Ref | null;
  /** Takes a changed model, as one step for Undo, with what to say about it. */
  apply: (next: Doc, note: string) => void;
  /** Selects a part and brings it into view on the map. */
  select: (ref: Ref) => void;
  /** Takes these parts together on the map. */
  several: (refs: Ref[]) => void;
}
export interface Sheet {
  show: () => void;
  /** Opens the table, as its button does: for a page that has a tab in place of the button. */
  open: () => void;
  /** Shows the table of one kind with these rows ticked, and no others. */
  take: (kind: Kind, ids: readonly string[]) => void;
}

/** Rows at a time: a page of inputs that a phone can still carry. */
const PAGE = 50;
/** Up to this many rows, the columns are those that any row needs. Beyond it, those of the rows in sight. */
const WHOLE = 600;
/** A menu of more choices than this in every row is a blank to type the choice in. */
const CHOICES = 40;

type Sort = { id: string; at: Column['at']; down: boolean } | null;
const many = (kind: Kind): string => PLURALS[kind].toLowerCase();
const noun = (kind: Kind, number: number): string => `${numeral(number, 0)} ${number === 1 ? many(kind).replace(/s$/, '') : many(kind)}`;
const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function watchSheet(host: Host): Sheet {
  const part = byId('sheet-part');
  const opener = byId<HTMLButtonElement>('sheet-open');
  const body = byId('sheet-body');
  const kinds = byId<HTMLSelectElement>('sheet-kind');
  const finder = byId<HTMLInputElement>('sheet-search');
  const table = byId('sheet');
  const what = byId<HTMLSelectElement>('sheet-what');
  const how = byId<HTMLSelectElement>('sheet-how');
  const valueBox = byId('sheet-value-box');
  const setter = byId<HTMLButtonElement>('sheet-set');
  const note = byId('sheet-note');
  const problem = byId('sheet-problem');
  const onlyBox = byId<HTMLInputElement>('sheet-only');
  const onMap = byId<HTMLButtonElement>('sheet-on-map');

  let open = false;
  let kind: Kind | null = null;
  let search = '';
  let sort: Sort = null;
  let page = 0;
  /** Whether the table leaves out the rows that are not ticked. A row that loses its tick stays until the table is made again. */
  let only = false;
  const ticked = new Set<string>();
  /** What the table was made for: it is made again only when one of these is another. */
  let drawn: { doc: Doc; kind: Kind; search: string; sort: Sort; page: number; only: boolean } | null = null;
  /** Every part of the kind, and those that the search leaves, in the order of the table. */
  let all: Ref[] = [];
  let rows: Ref[] = [];
  let shown: { ref: Ref; fields: Field[] }[] = [];
  let columns: Column[] = [];

  const countOf = (model: Model, own: Kind): number => rowsOf(model, HOME[own]).length;

  function showTicked(): void {
    if (!kind) return;
    const here = rows.filter(({ id }) => ticked.has(key(id))).length;
    byId('sheet-ticked').textContent = ticked.size === 0 ? 'No row is ticked.' : `${numeral(ticked.size, 0)} of ${noun(kind, all.length)} ticked.`;
    setter.disabled = ticked.size === 0 || columns.length === 0;
    onMap.disabled = ticked.size === 0;
    const box = table.querySelector<HTMLInputElement>('#sheet-all');
    if (box) {
      box.checked = rows.length > 0 && here === rows.length;
      box.indeterminate = here > 0 && here < rows.length;
    }
  }

  /** The blank or the menu for the value that goes into the ticked rows. */
  function showValue(): void {
    const column = columns.find(({ id }) => id === what.value);
    const numbers = column?.type === 'number';
    for (const option of how.options) option.disabled = option.value !== 'set' && !numbers;
    if (!numbers) how.value = 'set';
    const field = column?.type === 'choice' ? shown.flatMap(({ fields }) => fields).find(({ id, type }) => id === column.id && type === 'choice') : undefined;
    const choices = field?.choices ?? [];
    const before = valueBox.querySelector<HTMLInputElement | HTMLSelectElement>('#sheet-value');
    const asMenu = field !== undefined && choices.length <= CHOICES;
    const label = column ? `The value for ${column.label}` : 'The value';
    if (asMenu) {
      const menu = h('select', { id: 'sheet-value', 'aria-label': label }, ...choices.map(([value, text]) => h('option', { value }, text)));
      if (before instanceof HTMLSelectElement && choices.some(([value]) => value === before.value)) menu.value = before.value;
      valueBox.replaceChildren(menu);
    } else if (before instanceof HTMLInputElement) {
      before.setAttribute('aria-label', label);
      before.inputMode = numbers ? 'decimal' : 'text';
    } else {
      valueBox.replaceChildren(h('input', { id: 'sheet-value', type: 'text', inputmode: numbers ? 'decimal' : 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': label }));
    }
    byId('sheet-unit').textContent = how.value === 'times' ? '' : column?.unit ?? '';
  }

  function controlOf(ref: Ref, field: Field): HTMLElement {
    const shared = { 'data-field': field.id, 'data-at': `cell\n${ref.id}\n${field.id}`, 'aria-label': `${field.label} of ${ref.id}`, 'aria-describedby': 'sheet-problem' };
    if (field.type === 'choice' && (field.choices ?? []).length <= CHOICES) {
      const menu = h('select', shared, ...(field.choices ?? []).map(([value, text]) => h('option', { value }, text)));
      menu.value = field.value;
      return menu;
    }
    return h('input', { ...shared, type: 'text', class: field.type === 'number' ? 'is-number' : null, inputmode: field.type === 'number' ? 'decimal' : null, value: field.value, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
  }

  function headOf(id: string, label: string, unit: string, sortable: boolean): HTMLElement {
    const words = [label, unit ? h('span', { class: 'unit' }, ` ${unit}`) : null];
    const sorted = sort?.id === id ? (sort.down ? 'descending' : 'ascending') : null;
    return h('th', { scope: 'col', 'aria-sort': sorted }, sortable ? h('button', { class: 'sort', type: 'button', 'data-sort': id, 'data-at': `sort\n${id}` }, ...words) : h('span', null, ...words));
  }

  function fill(doc: Doc, model: Model, own: Kind): void {
    all = refsOf(model, own);
    const names = new Set(all.map(({ id }) => key(id)));
    for (const name of ticked) if (!names.has(name)) ticked.delete(name);
    const needle = key(search.trim());
    rows = needle ? all.filter(({ id }) => key(id).includes(needle)) : [...all];
    if (only) rows = rows.filter(({ id }) => ticked.has(key(id)));
    if (sort?.id === 'name') rows.sort((a, b) => natural.compare(a.id, b.id) * (sort?.down ? -1 : 1));
    else if (sort?.at) {
      const words = wordsOf(model, own, sort.at);
      const turn = sort.down ? -1 : 1;
      // Read once a row, not once a comparison.
      const read = rows.map((ref) => {
        const word = words.get(key(ref.id)) ?? '';
        return { ref, word, number: numberOf(word) };
      });
      read.sort((a, b) => (a.number !== null && b.number !== null ? a.number - b.number : natural.compare(a.word, b.word)) * turn);
      rows = read.map(({ ref }) => ref);
    }
    const pages = Math.max(Math.ceil(rows.length / PAGE), 1);
    page = Math.min(Math.max(page, 0), pages - 1);
    const sight = rows.slice(page * PAGE, (page + 1) * PAGE);
    if (all.length <= WHOLE) {
      const fields = new Map(all.map((ref) => [key(ref.id), cellsOf(doc, ref)]));
      columns = columnsOf([...fields.values()]);
      shown = sight.map((ref) => ({ ref, fields: fields.get(key(ref.id)) ?? [] }));
    } else {
      shown = sight.map((ref) => ({ ref, fields: cellsOf(doc, ref) }));
      columns = columnsOf(shown.map(({ fields }) => fields));
    }
    drawn = { doc, kind: own, search, sort, page, only };

    // Whoever stands in the table stays there while it is made again.
    const held = table.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset['at'] ?? null : null;
    const chosen = host.selected();
    table.replaceChildren(
      h('thead', null, h('tr', null,
        h('td', { class: 'tick' }, h('input', { id: 'sheet-all', type: 'checkbox', 'data-at': 'all', 'aria-label': needle ? `Tick the ${noun(own, rows.length)} that the search shows` : `Tick all ${noun(own, rows.length)}` })),
        headOf('name', 'Name', '', true),
        ...columns.map(({ id, label, unit, at }) => headOf(id, label, unit, at !== null)))),
      h('tbody', null, ...shown.map(({ ref, fields }) => h('tr', { 'data-id': ref.id, class: sameRef(chosen, ref) ? 'is-chosen' : null },
        h('td', { class: 'tick' }, h('input', { type: 'checkbox', 'data-tick': '', 'data-at': `tick\n${ref.id}`, 'aria-label': `Tick ${ref.id}`, checked: ticked.has(key(ref.id)) })),
        h('th', { scope: 'row' }, h('button', { class: 'row-name', type: 'button', 'data-show': '', 'data-at': `show\n${ref.id}`, 'aria-label': `${ref.id}, show it on the map` }, ref.id)),
        ...columns.map(({ id }) => {
          const field = fields.find((own) => own.id === id);
          return field ? h('td', null, controlOf(ref, field)) : h('td', { class: 'is-none' }, '–');
        })))));
    if (held !== null) [...table.querySelectorAll<HTMLElement>('[data-at]')].find((one) => one.dataset['at'] === held)?.focus({ preventScroll: true });

    const before = what.value;
    what.replaceChildren(...columns.map(({ id, label, unit }) => h('option', { value: id }, unit ? `${label}, ${unit}` : label)));
    // A number is what gets changed by the dozen, so the first of them is what the menu starts at.
    what.value = columns.some(({ id }) => id === before) ? before : columns.find(({ type }) => type === 'number')?.id ?? columns[0]?.id ?? '';
    showValue();
    showTicked();

    const [from, to] = [page * PAGE + 1, Math.min((page + 1) * PAGE, rows.length)];
    const searched = needle ? ` with “${search.trim()}” in the name` : '';
    byId('sheet-range').textContent = rows.length === 0 && only && !needle ? 'No row is ticked, so there is none to show.' : rows.length === 0 ? `No ${only ? 'ticked ' : ''}${many(own).replace(/s$/, '')} has “${search.trim()}” in its name.` : rows.length <= PAGE && !needle ? '' : `Rows ${numeral(from, 0)} to ${numeral(to, 0)} of ${numeral(rows.length, 0)}${searched}`;
    byId<HTMLButtonElement>('sheet-before').disabled = page === 0;
    byId<HTMLButtonElement>('sheet-after').disabled = page >= pages - 1;
    byId('sheet-turn').hidden = pages === 1;
    byId('sheet-scroll').hidden = rows.length === 0;
  }

  function show(): void {
    const doc = host.doc();
    const model = doc ? modelOf(doc) : null;
    const present = model ? KINDS.filter((own) => countOf(model, own) > 0) : [];
    part.hidden = present.length === 0;
    if (!doc || !model || present.length === 0) {
      drawn = null;
      return;
    }
    if (kind === null || !present.includes(kind)) {
      // Pipes are what gets changed by the dozen.
      kind = present.includes('conduit') ? 'conduit' : present[0] as Kind;
      [search, sort, page, only] = ['', null, 0, false];
      finder.value = '';
      onlyBox.checked = false;
      ticked.clear();
    }
    opener.setAttribute('aria-expanded', String(open));
    opener.textContent = open ? 'Hide the table' : 'Show the table';
    body.hidden = !open;
    if (!open) {
      drawn = null;
      return;
    }
    if (drawn?.doc !== doc) {
      kinds.replaceChildren(...present.map((own) => h('option', { value: own }, `${PLURALS[own]} (${numeral(countOf(model, own), 0)})`)));
      kinds.value = kind;
    }
    if (drawn && drawn.doc === doc && drawn.kind === kind && drawn.search === search && drawn.sort === sort && drawn.page === page && drawn.only === only) {
      // Only what is selected may be another: the rows stay, and whatever is being typed in them.
      const chosen = host.selected();
      for (const row of table.querySelectorAll<HTMLElement>('tbody tr')) row.classList.toggle('is-chosen', sameRef(chosen, { kind, id: row.dataset['id'] ?? '' }));
      return;
    }
    fill(doc, model, kind);
  }

  const refOf = (target: Element): Ref | null => {
    const id = target.closest<HTMLElement>('tr[data-id]')?.dataset['id'];
    return kind && id !== undefined ? { kind, id } : null;
  };

  /** Takes what a cell says now. A value that SWMM would refuse is said under the table and goes nowhere. */
  function commit(control: HTMLInputElement | HTMLSelectElement): void {
    const doc = host.doc();
    const ref = refOf(control);
    const id = control.dataset['field'];
    if (!doc || !ref || id === undefined) return;
    const next = setOne(doc, ref, id, control.value);
    if ('problem' in next) {
      control.setAttribute('aria-invalid', 'true');
      problem.textContent = `${ref.id}, ${columns.find((column) => column.id === id)?.label ?? 'that'}: ${next.problem}`;
      return;
    }
    control.removeAttribute('aria-invalid');
    problem.textContent = '';
    note.textContent = '';
    host.apply(next, '');
  }

  opener.addEventListener('click', () => {
    open = !open;
    show();
  });
  kinds.addEventListener('change', () => {
    kind = kinds.value as Kind;
    [search, sort, page, only] = ['', null, 0, false];
    finder.value = '';
    onlyBox.checked = false;
    ticked.clear();
    note.textContent = problem.textContent = '';
    show();
  });
  finder.addEventListener('input', () => {
    [search, page] = [finder.value, 0];
    show();
  });
  byId('sheet-before').addEventListener('click', () => {
    page -= 1;
    show();
  });
  byId('sheet-after').addEventListener('click', () => {
    page += 1;
    show();
  });
  onlyBox.addEventListener('change', () => {
    [only, page] = [onlyBox.checked, 0];
    show();
  });
  onMap.addEventListener('click', () => host.several(all.filter(({ id }) => ticked.has(key(id)))));
  what.addEventListener('change', showValue);
  how.addEventListener('change', showValue);

  table.addEventListener('change', (event) => {
    const target = event.target as HTMLInputElement | HTMLSelectElement;
    if (target.id === 'sheet-all') {
      for (const { id } of rows) {
        if ((target as HTMLInputElement).checked) ticked.add(key(id));
        else ticked.delete(key(id));
      }
      for (const box of table.querySelectorAll<HTMLInputElement>('[data-tick]')) box.checked = (target as HTMLInputElement).checked;
      showTicked();
    } else if ('tick' in target.dataset) {
      const ref = refOf(target);
      if (!ref) return;
      if ((target as HTMLInputElement).checked) ticked.add(key(ref.id));
      else ticked.delete(key(ref.id));
      showTicked();
    } else if ('field' in target.dataset) commit(target);
  });
  table.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLElement>('button');
    if (!button) return;
    if ('show' in button.dataset) {
      const ref = refOf(button);
      if (ref) host.select(ref);
      return;
    }
    const id = button.dataset['sort'];
    if (id === undefined) return;
    // Up, down, and then the order of the file again.
    const at = columns.find((column) => column.id === id)?.at ?? null;
    sort = sort?.id !== id ? { id, at, down: false } : sort.down ? null : { id, at, down: true };
    page = 0;
    show();
  });
  table.addEventListener('keydown', (event) => {
    const control = event.target as HTMLElement;
    if (!(control instanceof HTMLInputElement) || !('field' in control.dataset) || !['Enter', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
    // Down the column, as in a spreadsheet. Leaving the cell is what takes its value.
    const row = control.closest('tr');
    const next = event.key === 'ArrowUp' ? row?.previousElementSibling : row?.nextElementSibling;
    const there = [...next?.querySelectorAll<HTMLElement>('[data-field]') ?? []].find((one) => one.dataset['field'] === control.dataset['field']);
    event.preventDefault();
    if (there) {
      there.focus();
      if (there instanceof HTMLInputElement) there.select();
    } else if (event.key === 'Enter') commit(control);
  });

  byId<HTMLFormElement>('sheet-many').addEventListener('submit', (event) => {
    event.preventDefault();
    const doc = host.doc();
    const column = columns.find(({ id }) => id === what.value);
    const control = valueBox.querySelector<HTMLInputElement | HTMLSelectElement>('#sheet-value');
    if (!doc || !kind || !column || !control) return;
    const refs = all.filter(({ id }) => ticked.has(key(id)));
    const typed = setMany(doc, refs, column.id, control.value, how.value as How);
    if ('problem' in typed) {
      problem.textContent = typed.problem;
      note.textContent = '';
      return;
    }
    problem.textContent = '';
    const value = control instanceof HTMLSelectElement ? control.selectedOptions[0]?.textContent ?? control.value : control.value.trim();
    const unit = column.unit ? ` ${column.unit}` : '';
    const where = `for ${noun(kind, typed.changed)}`;
    const less = how.value === 'add' && /^-/.test(value);
    const done = typed.doc === doc ? 'Nothing changed: the rows had that already.'
      : less ? `Took ${value.slice(1)}${unit} off ${column.label} ${where}.`
      : how.value === 'add' ? `Added ${value}${unit} to ${column.label} ${where}.`
        : how.value === 'times' ? `Multiplied ${column.label} by ${value} ${where}.`
          : `${column.label} is now ${value}${unit} ${where}.`;
    const left = typed.skipped ? ` ${numeral(typed.skipped, 0)} of the ticked rows ${typed.skipped === 1 ? 'does' : 'do'} not have it.` : '';
    // Only a 0 is the same after it was multiplied.
    const still = typed.same && typed.doc !== doc ? ` ${numeral(typed.same, 0)} ${typed.same === 1 ? 'row holds' : 'rows hold'} 0 there, and 0 it stays.` : '';
    const said = `${done}${still}${left}${typed.doc === doc ? '' : ' Undo takes it back.'}`;
    host.apply(typed.doc, said);
    note.textContent = said;
  });

  return {
    show,
    open: () => {
      if (!open) opener.click();
    },
    take: (own, ids) => {
      [kind, search, sort, page, only, open, drawn] = [own, '', null, 0, true, true, null];
      finder.value = '';
      onlyBox.checked = true;
      ticked.clear();
      for (const id of ids) ticked.add(key(id));
      note.textContent = problem.textContent = '';
      show();
    },
  };
}
