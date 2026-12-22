// The map: how rare the same storm would be at every station in Canada.
import { h, s, unbroken } from '../shared/dom';
import { curveFor } from '../shared/idf';
import {
  CLASSES, classOf, periodOf,
} from '../shared/rarity';
import type { Period } from '../shared/rarity';
import { labelOf } from '../shared/stations';
import type { Station } from '../shared/stations';
import { PROVINCES } from '../shared/words';
import { mapSummary, shortAnswer } from './words';

export interface Canada {
  width: number;
  height: number;
  /** One outline for each province and territory. */
  provinces: Record<string, string>;
}

export interface StormMap {
  update: (depth: number | null, minutes: number, selected: Station) => void;
}

/** How close, in pixels, the pointer must be to a station to mean it. */
const REACH = 24;

/** Room around the whole map, so that dots on the outer coasts are not cut in half. */
const MARGIN = 14;

/** The part of the map that shows a province's stations, in the map's own proportions. */
export function viewOf(points: readonly { x: number; y: number }[], canada: Pick<Canada, 'width' | 'height'>): [number, number, number, number] {
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const [left, right, upper, lower] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const ratio = canada.width / canada.height;
  const padded = 1.24;
  const width = Math.max((right - left) * padded, (lower - upper) * padded * ratio, 110);
  const height = width / ratio;
  return [(left + right) / 2 - width / 2, (upper + lower) / 2 - height / 2, width, height];
}

export function createMap(
  { frame, legend, summary, area, table }: {
    frame: HTMLElement; legend: HTMLElement; summary: HTMLElement; area: HTMLSelectElement; table: HTMLElement;
  },
  stations: readonly Station[],
  canada: Canada,
  onPick: (station: Station) => void,
): StormMap {
  const land = s('g', { class: 'map-land' }, ...Object.values(canada.provinces).map((d) => s('path', { d })));
  const rims = s('path', { class: 'map-rims' });
  const dots = CLASSES.map((_, i) => s('path', { class: `map-dots rarity-${i}` }));
  const chosen = s('g', { class: 'map-chosen' }, s('path', { class: 'map-chosen-ring' }), s('path', { class: 'map-chosen-gap' }), s('path', { class: 'map-dots' }));
  const pointed = s('path', { class: 'map-pointed' });
  const whole = [-MARGIN, -MARGIN, canada.width + 2 * MARGIN, canada.height + 2 * MARGIN];
  const svg = s('svg', { viewBox: whole.join(' '), role: 'img' }, land, rims, ...dots, chosen, pointed);
  const tip = h('p', { class: 'map-tip', hidden: true });
  frame.replaceChildren(svg, tip);

  const counts = CLASSES.map(() => h('span', { class: 'legend-count' }));
  legend.replaceChildren(...CLASSES.map(({ label }, i) => h('li', null, h('span', { class: `legend-dot rarity-${i}` }), h('span', null, label), counts[i])));

  area.replaceChildren(
    h('option', { value: '' }, 'All of Canada'),
    ...Object.entries(PROVINCES).sort(([, a], [, b]) => a.localeCompare(b, 'en')).map(([code, name]) => h('option', { value: code }, name)),
  );

  // A dot is a line of no length with round ends, so one path draws every station of a class and dots keep their size on zoom.
  const dot = ({ x, y }: Station): string => `M${x} ${y}h0`;
  let shown: { station: Station; period: Period }[] = [];
  let current: Station | null = null;
  let byProvince = new Map<string, number[]>();

  function zoom(): void {
    const inArea = stations.filter((station) => station.province === area.value);
    const view = inArea.length ? viewOf(inArea, canada) : whole;
    svg.setAttribute('viewBox', view.map((v) => Math.round(v * 10) / 10).join(' '));
    svg.classList.toggle('is-close', inArea.length > 0);
    point(null);
  }
  area.addEventListener('change', zoom);

  function point(target: { station: Station; period: Period } | null): void {
    tip.hidden = target === null;
    svg.classList.toggle('is-pointing', target !== null);
    // The chosen station already stands out, and covering it would hide its colour.
    pointed.setAttribute('d', target && target.station !== current ? dot(target.station) : '');
    if (!target) return;
    tip.replaceChildren(h('strong', null, labelOf(target.station)), shortAnswer(target.period));
    const matrix = svg.getScreenCTM();
    const box = frame.getBoundingClientRect();
    if (!matrix) return;
    const at = new DOMPoint(target.station.x, target.station.y).matrixTransform(matrix);
    // Keep the label inside the frame: beside the dot, on whichever side has room.
    const right = at.x - box.left < box.width / 2;
    tip.style.left = right ? `${at.x - box.left + 14}px` : 'auto';
    tip.style.right = right ? 'auto' : `${box.right - at.x + 14}px`;
    tip.style.top = `${Math.min(Math.max(at.y - box.top - 22, 4), box.height - 56)}px`;
  }

  function nearest(event: MouseEvent): { station: Station; period: Period } | null {
    const matrix = svg.getScreenCTM();
    if (!matrix) return null;
    const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    let best: { station: Station; period: Period } | null = null;
    let closest = REACH / matrix.a;
    for (const entry of shown) {
      const distance = Math.hypot(entry.station.x - x, entry.station.y - y);
      if (distance < closest) {
        closest = distance;
        best = entry;
      }
    }
    return best;
  }
  svg.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'touch') point(nearest(event));
  });
  svg.addEventListener('pointerleave', () => point(null));
  svg.addEventListener('click', (event) => {
    const target = nearest(event);
    if (!target) {
      point(null);
      return;
    }
    onPick(target.station);
    // A finger cannot hover, so a tap shows the label as well.
    point(target);
  });

  /** The numbers behind the map. While they are folded away there is nothing to draw. */
  const fold = table.closest('details');
  function drawTable(): void {
    if (fold && !fold.open) return;
    const rows = Object.entries(PROVINCES)
      .sort(([, a], [, b]) => a.localeCompare(b, 'en'))
      .map(([code, name]) => h('tr', null, h('th', { scope: 'row' }, name), ...(byProvince.get(code) ?? CLASSES.map(() => 0)).map((count) => h('td', null, String(count)))));
    table.replaceChildren(h(
      'table',
      null,
      h('caption', null, 'Stations by how often the storm would come'),
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Province or territory'), ...CLASSES.map(({ label }) => h('th', { scope: 'col' }, label)))),
      h('tbody', null, ...rows),
    ));
  }
  fold?.addEventListener('toggle', drawTable);

  return {
    update(depth, minutes, selected) {
      // Follow a station picked elsewhere on the page out of the area on show.
      if (selected !== current && area.value && area.value !== selected.province) {
        area.value = selected.province;
        zoom();
      }
      current = selected;
      point(null);
      shown = [];
      const groups = CLASSES.map((): Station[] => []);
      byProvince = new Map();
      if (depth !== null) {
        for (const station of stations) {
          const curve = curveFor(station.fits, minutes);
          if (!curve) continue;
          const period = periodOf(curve, depth);
          const index = classOf(period);
          shown.push({ station, period });
          groups[index]?.push(station);
          const row = byProvince.get(station.province) ?? CLASSES.map(() => 0);
          row[index] = (row[index] ?? 0) + 1;
          byProvince.set(station.province, row);
        }
      }
      rims.setAttribute('d', shown.map(({ station }) => dot(station)).join(''));
      dots.forEach((path, i) => path.setAttribute('d', (groups[i] ?? []).map(dot).join('')));
      groups.forEach((group, i) => {
        const count = counts[i];
        if (count) count.textContent = String(group.length);
      });
      const own = shown.find(({ station }) => station === selected);
      const [ring, gap, centre] = chosen.children;
      for (const part of [ring, gap, centre]) part?.setAttribute('d', dot(selected));
      centre?.setAttribute('class', own ? `map-dots rarity-${classOf(own.period)}` : 'map-dots map-no-data');

      const text = depth === null ? '' : mapSummary(depth, minutes, groups.map((group) => group.length));
      summary.replaceChildren(...unbroken(text) as (Node | string)[]);
      svg.setAttribute('aria-label', depth === null ? 'Map of Canada.' : `Map of Canada with ${shown.length} stations. ${text}`);
      drawTable();
    },
  };
}
