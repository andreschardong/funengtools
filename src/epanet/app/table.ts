// Every node and every link with the lowest and the highest of its numbers: sorted by any column, searched by name, and
// a row picks its part.
import { byId, h } from '../../shared/dom';
import { numeral } from '../../shared/numbers';
import type { Output } from '../results/read';
import { isPipe, unitOf } from '../results/units';
import type { Extremes } from './extremes';
import { rangeOf } from './extremes';
import { KINDS } from './facts';
import type { Ref } from './map';
import type { Themed } from './theme';
import { short, timeText } from './words';

/** What a cell says, and what its column is sorted by: a number, or not one when there is none. */
interface Cell { text: string; by: number | string }
export interface Table {
  columns: readonly { head: string; unit: string }[];
  /** The first cell is the name. */
  rows: readonly { id: string; cells: readonly Cell[] }[];
}
export interface Order { column: number; down: boolean }

const collator = new Intl.Collator('en-CA', { numeric: true });
const NONE: Cell = { text: '–', by: NaN };

export function tableOf(kind: Themed, output: Output, extremes: Extremes): Table {
  const timed = output.periods > 1;
  const number = (value: number, unit = ''): Cell => ({ text: `${short(value)}${unit && ` ${unit}`}`, by: value });
  const when = (seconds: number): Cell[] => (timed ? [{ text: timeText(seconds), by: seconds }] : []);
  const at = timed ? [{ head: 'at', unit: '' }] : [];
  if (kind === 'node') {
    const [pressure, head, demand] = (['pressure', 'head', 'demand'] as const).map((variable) => unitOf(variable, output)) as [string, string, string];
    return {
      columns: [
        { head: 'Node', unit: '' }, { head: 'Kind', unit: '' },
        { head: 'Lowest pressure', unit: pressure }, ...at, { head: 'Highest pressure', unit: pressure }, ...at,
        { head: 'Lowest head', unit: head }, { head: 'Highest head', unit: head },
        { head: 'Lowest demand', unit: demand }, { head: 'Highest demand', unit: demand },
      ],
      rows: output.nodes.map(({ id, type }, i) => {
        const of = (variable: 'pressure' | 'head' | 'demand') => rangeOf(output, extremes, 'node', i, variable);
        const [p, own, d] = [of('pressure'), of('head'), of('demand')];
        // A tank and a reservoir have a depth of water, and what flows in or out of them is no demand.
        const junction = type === 'junction';
        const none = timed ? [NONE, NONE, NONE, NONE] : [NONE, NONE];
        return {
          id,
          cells: [
            { text: id, by: id }, { text: KINDS[type].toLowerCase(), by: type },
            ...(junction ? [number(p.low), ...when(p.lowTime), number(p.high), ...when(p.highTime)] : none),
            number(own.low), number(own.high),
            ...(junction ? [number(d.low), number(d.high)] : [NONE, NONE]),
          ],
        };
      }),
    };
  }
  const [flow, velocity, loss] = (['flow', 'velocity', 'headloss'] as const).map((variable) => unitOf(variable, output)) as [string, string, string];
  return {
    columns: [
      { head: 'Link', unit: '' }, { head: 'Kind', unit: '' },
      { head: 'Lowest flow', unit: flow }, { head: 'Highest flow', unit: flow },
      { head: 'Lowest velocity', unit: velocity }, { head: 'Highest velocity', unit: velocity }, ...at,
      { head: 'Lowest head loss', unit: loss }, { head: 'Highest head loss', unit: loss },
    ],
    rows: output.links.map(({ id, type }, i) => {
      const of = (variable: 'flow' | 'velocity' | 'headloss') => rangeOf(output, extremes, 'link', i, variable);
      const [q, v, hl] = [of('flow'), of('velocity'), of('headloss')];
      const pump = type === 'pump';
      // The loss of a pipe is for each 1000 of its length. That of a pump or a valve is the whole of it, and has its unit in the cell.
      const unit = isPipe(type) ? '' : unitOf('headloss', { ...output, linkType: type });
      return {
        id,
        cells: [
          { text: id, by: id }, { text: isPipe(type) ? 'pipe' : pump ? 'pump' : type.toUpperCase(), by: type },
          number(q.low), number(q.high),
          ...(pump ? [NONE, NONE, ...(timed ? [NONE] : [])] : [number(v.low), number(v.high), ...when(v.highTime)]),
          number(hl.low, unit), number(hl.high, unit),
        ],
      };
    }),
  };
}

/** The rows that have a word in their name, in order. What has no number comes last either way. */
export function ordered({ rows }: Table, { column, down }: Order, word = ''): Table['rows'] {
  const wanted = word.trim().toLowerCase();
  const found = wanted ? rows.filter(({ id }) => id.toLowerCase().includes(wanted)) : [...rows];
  const sign = down ? -1 : 1;
  return found.toSorted((a, b) => {
    const [x, y] = [a.cells[column]?.by ?? '', b.cells[column]?.by ?? ''];
    if (typeof x === 'string' || typeof y === 'string') return sign * collator.compare(String(x), String(y));
    if (Number.isNaN(x) || Number.isNaN(y)) return Number(Number.isNaN(x)) - Number(Number.isNaN(y));
    return sign * (x - y);
  });
}

const PAGE = 50;
/** The question of the page first: the least pressure, and the fastest water. */
const FIRST: Record<Themed, string> = { node: 'Lowest pressure', link: 'Highest velocity' };

export interface Sheet {
  /** Unfolds it: its tab on a wide screen, and a button on a narrow one. */
  open: () => void;
  /** After another run, or when another part is picked. */
  show: () => void;
}

export function watchSheet({ run, selected, select }: {
  /** The last run, or null when there is nothing to show. */
  run: () => { output: Output; extremes: Extremes } | null;
  selected: () => Ref | null;
  select: (ref: Ref) => void;
}): Sheet {
  let page = 0;
  let from: object | null = null;
  let tables: Partial<Record<Themed, Table>> = {};
  let orders: Partial<Record<Themed, Order>> = {};
  const body = byId('sheet-body');
  const menu = byId<HTMLSelectElement>('sheet-kind');
  const search = byId<HTMLInputElement>('sheet-search');
  const kindNow = (): Themed => (menu.value === 'link' ? 'link' : 'node');

  function show(): void {
    const now = run();
    if (!now || body.hidden) return;
    if (from !== now.output) [from, tables, orders, page] = [now.output, {}, {}, 0];
    const kind = kindNow();
    const table = tables[kind] ??= tableOf(kind, now.output, now.extremes);
    const order = orders[kind] ??= { column: table.columns.findIndex(({ head }) => head === FIRST[kind]), down: kind === 'link' };
    const rows = ordered(table, order, search.value);
    page = Math.min(page, Math.max(Math.ceil(rows.length / PAGE) - 1, 0));
    const picked = selected();
    // Whoever sorts with the keyboard stays on the head of the column.
    const active = document.activeElement;
    const held = active instanceof HTMLElement && byId('sheet').contains(active) ? active.dataset['key'] : undefined;
    byId('sheet').replaceChildren(
      h('thead', null, h('tr', null, ...table.columns.map(({ head, unit }, i) => h(
        'th', { scope: 'col', 'aria-sort': order.column === i ? (order.down ? 'descending' : 'ascending') : null },
        h('button', { class: 'sort', type: 'button', 'data-column': i, 'data-key': `sort-${i}` }, head, unit ? h('span', { class: 'unit' }, ` (${unit})`) : null, head === 'at' && h('span', { class: 'visually-hidden' }, ` the time of the ${table.columns[i - 1]?.head.toLowerCase()}`)),
      )))),
      h('tbody', null, ...rows.slice(page * PAGE, (page + 1) * PAGE).map(({ id, cells }) => {
        const on = picked?.kind === kind && picked.id === id;
        return h('tr', { class: on ? 'is-chosen' : null, 'data-id': id },
          h('th', { scope: 'row' }, h('button', { class: 'row-name', type: 'button', 'aria-label': `${id}, show it on the map`, 'aria-pressed': String(on), 'data-key': `row-${id}` }, id)),
          ...cells.slice(1).map(({ text }, i) => h('td', { class: i ? 'is-number' : null }, text)));
      })),
    );
    if (held) [...byId('sheet').querySelectorAll<HTMLElement>('[data-key]')].find((one) => one.dataset['key'] === held)?.focus({ preventScroll: true });
    const names = kind === 'node' ? 'nodes' : 'links';
    byId('sheet-turn').hidden = rows.length <= PAGE;
    byId<HTMLButtonElement>('sheet-before').disabled = page === 0;
    byId<HTMLButtonElement>('sheet-after').disabled = (page + 1) * PAGE >= rows.length;
    byId('sheet-range').textContent = rows.length === 0 ? `None of the ${names} has that in its name.`
      : rows.length > PAGE ? `${numeral(page * PAGE + 1, 0)} to ${numeral(Math.min((page + 1) * PAGE, rows.length), 0)} of ${numeral(rows.length, 0)} ${names}` : '';
    byId('sheet-note').textContent = kind === 'node'
      ? 'What each node had at the report times of the run. Press a heading to sort by it, or a row to see its part on the map.'
      : 'What each link had at the report times of the run. A flow below 0 runs from the second node of the link to the first, and a pump has a head loss below 0 because it adds head. Press a heading to sort by it, or a row to see its part on the map.';
  }

  menu.addEventListener('change', () => {
    page = 0;
    show();
  });
  search.addEventListener('input', () => {
    page = 0;
    show();
  });
  byId('sheet').addEventListener('click', (event) => {
    const target = event.target as Element;
    const head = target.closest<HTMLElement>('.sort');
    if (head) {
      const kind = kindNow();
      const column = Number(head.dataset['column']);
      const old = orders[kind];
      orders[kind] = { column, down: old?.column === column ? !old.down : false };
      page = 0;
      show();
      return;
    }
    const id = target.closest<HTMLElement>('tbody tr')?.dataset['id'];
    if (id !== undefined) select({ kind: kindNow(), id });
  });
  const turn = (by: number): void => {
    page += by;
    show();
    byId('sheet-scroll').scrollTop = 0;
  };
  byId('sheet-before').addEventListener('click', () => turn(-1));
  byId('sheet-after').addEventListener('click', () => turn(1));
  const unfold = (on: boolean): void => {
    if (body.hidden !== on) return;
    body.hidden = !on;
    byId('sheet-open').setAttribute('aria-expanded', String(on));
    byId('sheet-open').textContent = on ? 'Fold it away' : 'Show the table';
    show();
  };
  byId('sheet-open').addEventListener('click', () => unfold(body.hidden !== false));
  return { open: () => unfold(true), show };
}
