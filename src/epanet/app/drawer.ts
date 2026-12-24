// The drawer under the map on a wide screen: one of three things at a time, picked by its tab, with a share of the
// height that a bar changes. A narrow screen has no drawer, and what the tabs hold is on the page, one under the other.
import { byId } from '../../shared/dom';

const PANES = ['chart', 'table', 'report'] as const;
export type Pane = typeof PANES[number];
const ROOMS = ['shut', 'half', 'full'] as const;
type Room = typeof ROOMS[number];
/** Where the tab of the drawer and its height are kept between visits. */
const DOCK = 'epanet-web.dock';
/** A picture shares the height with the map. A table and a report are read without it, until somebody says otherwise. */
const ROOMY: Record<Pane, Room> = { chart: 'half', table: 'full', report: 'full' };
const SHARE = 42;
const [LEAST, MOST] = [15, 80];

export interface Drawer {
  /** Shows the drawer as it is set, after the page went from wide to narrow or back or a run has finished. */
  show: () => void;
  /** The map back in view, when the drawer has the whole height. */
  showMap: () => void;
}

export function watchDrawer(wide: MediaQueryList, onOpen: (pane: Pane) => void): Drawer {
  /** The tab that is open, how much room each tab gets, and the share of the height of one that has the map over it. */
  let drawer: { pane: Pane; rooms: Record<Pane, Room>; share: number } = { pane: 'chart', rooms: { ...ROOMY }, share: SHARE };
  try {
    const { pane, rooms, share } = JSON.parse(localStorage.getItem(DOCK) ?? '{}') as Partial<typeof drawer>;
    // A low window gives the map the whole height, until somebody opens a tab.
    const low = innerHeight < 800;
    drawer = {
      pane: PANES.includes(pane as Pane) ? pane as Pane : 'chart',
      rooms: Object.fromEntries(PANES.map((one) => [one, ROOMS.includes(rooms?.[one] as Room) ? rooms?.[one] : low && one === 'chart' ? 'shut' : ROOMY[one]])) as Record<Pane, Room>,
      share: typeof share === 'number' && share >= LEAST && share <= MOST ? share : SHARE,
    };
  } catch {
    // A browser that keeps nothing starts with the drawer as it is for everybody.
  }

  function show(): void {
    const { pane, share } = drawer;
    const room = drawer.rooms[pane];
    const dock = byId('dock');
    dock.dataset['size'] = room;
    dock.style.setProperty('--dock', `${share}%`);
    for (const one of PANES) {
      const tab = byId(`tab-${one}`);
      tab.setAttribute('aria-selected', String(one === pane));
      tab.tabIndex = one === pane ? 0 : -1;
      const box = byId(`pane-${one}`);
      box.classList.toggle('is-on', one === pane);
      if (wide.matches) {
        box.setAttribute('role', 'tabpanel');
        box.setAttribute('aria-labelledby', `tab-${one}`);
      } else {
        box.removeAttribute('role');
        box.removeAttribute('aria-labelledby');
      }
    }
    byId('split').setAttribute('aria-valuenow', String(room === 'shut' ? 0 : room === 'full' ? 100 : Math.round(share)));
    byId<HTMLButtonElement>('dock-less').disabled = room === 'shut';
    byId<HTMLButtonElement>('dock-more').disabled = room === 'full';
    if (wide.matches && room !== 'shut') onOpen(pane);
  }

  /** Another tab, another share of the height, or another room for the tab that is open. */
  function set({ room, ...next }: { pane?: Pane; share?: number; room?: Room }): void {
    drawer = { ...drawer, ...next };
    if (room) drawer.rooms = { ...drawer.rooms, [drawer.pane]: room };
    try {
      localStorage.setItem(DOCK, JSON.stringify(drawer));
    } catch {
      // It stays as it is until the page is closed.
    }
    show();
  }
  /** Opens a tab. One that was shut opens as it does the first time. */
  function open(pane: Pane): void {
    set({ pane });
    if (drawer.rooms[pane] === 'shut') set({ room: ROOMY[pane] });
  }

  const tabs = byId('tabs');
  tabs.addEventListener('click', (event) => {
    const tab = (event.target as Element).closest<HTMLElement>('.tab');
    if (tab) open(tab.dataset['pane'] as Pane);
  });
  tabs.addEventListener('keydown', (event) => {
    const at = PANES.indexOf(drawer.pane);
    const to = event.key === 'ArrowRight' ? (at + 1) % PANES.length : event.key === 'ArrowLeft' ? (at + PANES.length - 1) % PANES.length : event.key === 'Home' ? 0 : event.key === 'End' ? PANES.length - 1 : -1;
    if (to < 0) return;
    event.preventDefault();
    open(PANES[to] as Pane);
    byId(`tab-${PANES[to]}`).focus();
  });
  const step = (by: number): void => set({ room: ROOMS[Math.min(Math.max(ROOMS.indexOf(drawer.rooms[drawer.pane]) + by, 0), ROOMS.length - 1)] as Room });
  byId('dock-less').addEventListener('click', () => step(-1));
  byId('dock-more').addEventListener('click', () => step(1));

  // The bar between the map and the drawer: dragged, or moved with the arrow keys.
  const split = byId('split');
  const within = (share: number): number => Math.min(Math.max(share, LEAST), MOST);
  split.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    split.setPointerCapture(event.pointerId);
    split.classList.add('is-held');
  });
  split.addEventListener('pointermove', (event) => {
    if (!split.hasPointerCapture(event.pointerId)) return;
    const { top, height } = (split.parentElement as HTMLElement).getBoundingClientRect();
    drawer = { ...drawer, rooms: { ...drawer.rooms, [drawer.pane]: 'half' }, share: within(((top + height - event.clientY) / Math.max(height, 1)) * 100) };
    show();
  });
  for (const type of ['pointerup', 'pointercancel']) {
    split.addEventListener(type, () => {
      if (!split.classList.contains('is-held')) return;
      split.classList.remove('is-held');
      set({});
    });
  }
  split.addEventListener('keydown', (event) => {
    const by = event.key === 'ArrowUp' ? 5 : event.key === 'ArrowDown' ? -5 : 0;
    if (by === 0) return;
    event.preventDefault();
    const room = drawer.rooms[drawer.pane];
    set({ room: 'half', share: within((room === 'half' ? drawer.share : room === 'full' ? MOST : LEAST) + by) });
  });
  show();
  return {
    show,
    showMap: () => {
      if (wide.matches && drawer.rooms[drawer.pane] === 'full') set({ room: 'half' });
    },
  };
}
