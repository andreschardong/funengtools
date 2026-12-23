// The plan of the model, with the water that came out of it. Thousands of pipes are a few paths, so a large model draws
// as fast as a small one, and a click is found by distance and not by one listener a pipe.
import { key } from '../../compare/model';
import { s } from '../../shared/dom';
import type { Network, Point } from './network';

export interface Marks {
  /** The flood volume of every node that flooded, by its name in capitals. */
  flooded: ReadonlyMap<string, number>;
  /** The links that ran full, by their name in capitals. */
  full: ReadonlySet<string>;
}
export interface Picked { kind: 'node' | 'link' | 'subcatchment'; id: string }
/** The middle of what is shown, in the units of the model, and how many times closer than the whole model. */
export interface View { x: number; y: number; zoom: number }
export interface DrawnMap {
  svg: SVGSVGElement;
  /** What is under a place on the screen. */
  pick: (clientX: number, clientY: number) => Picked | null;
  /** Units of the model to a pixel. */
  perPixel: number;
}

const PAD = 28;
const NAMED = 6;

export const wholeOf = ({ box }: Network): View => (box ? { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2, zoom: 1 } : { x: 0, y: 0, zoom: 1 });

/** The height that shows the whole model at this width, within what a screen can take. */
export function heightFor({ box }: Network, width: number, most: number): number {
  if (!box) return 0;
  const [wide, tall] = [box.maxX - box.minX, box.maxY - box.minY];
  const natural = wide > 0 ? ((width - 2 * PAD) * tall) / wide + 2 * PAD : most;
  return Math.round(Math.min(Math.max(natural, Math.min(240, most)), most));
}

const distanceTo = (px: number, py: number, a: Point, b: Point): number => {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const along = dx === 0 && dy === 0 ? 0 : Math.min(Math.max(((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy), 0), 1);
  return Math.hypot(px - a.x - along * dx, py - a.y - along * dy);
};
const inside = (px: number, py: number, outline: readonly Point[]): boolean => {
  let within = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i, i += 1) {
    const [a, b] = [outline[i] as Point, outline[j] as Point];
    if (a.y > py !== b.y > py && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) within = !within;
  }
  return within;
};

export function drawMap(network: Network, marks: Marks, selected: Picked | null, view: View, width: number, height: number, label: string): DrawnMap {
  const box = network.box ?? { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  const fit = Math.min((width - 2 * PAD) / Math.max(box.maxX - box.minX, 1e-9), (height - 2 * PAD) / Math.max(box.maxY - box.minY, 1e-9));
  // A model that is one point, or one line, still gets a scale.
  const scale = (Number.isFinite(fit) && fit < 1e9 ? fit : 1) * view.zoom;
  // North is up on a map and down on a screen.
  const on = ({ x, y }: Point): Point => ({ x: width / 2 + (x - view.x) * scale, y: height / 2 - (y - view.y) * scale });
  const fix = (value: number): string => value.toFixed(1);
  const lineOf = (points: readonly Point[]): string => points.map((point, i) => { const { x, y } = on(point); return `${i ? 'L' : 'M'}${fix(x)} ${fix(y)}`; }).join('');
  const ringOf = ({ x, y }: Point, r: number): string => `M${fix(x - r)} ${fix(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

  const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, width, height, role: 'img', 'aria-label': label });
  svg.append(s('path', { class: 'areas', d: network.areas.map(({ outline }) => `${lineOf(outline)}z`).join('') }));

  const lines = { plain: '', control: '', full: '' };
  for (const { id, kind, path } of network.links) lines[marks.full.has(key(id)) ? 'full' : kind === 'conduit' ? 'plain' : 'control'] += lineOf(path);
  svg.append(s('path', { class: 'links', d: lines.plain }), s('path', { class: 'links is-control', d: lines.control }), s('path', { class: 'links is-full', d: lines.full }));

  const many = network.nodes.length > 1500;
  const dot = many ? 1.6 : 3.5;
  const shapes = { junction: '', outfall: '', storage: '' };
  for (const { kind, at } of network.nodes) {
    const { x, y } = on(at);
    if (kind === 'outfall') shapes.outfall += `M${fix(x - 7)} ${fix(y - 6)}h14l-7 12z`;
    else if (kind === 'storage') shapes.storage += `M${fix(x - 6)} ${fix(y - 6)}h12v12h-12z`;
    else shapes.junction += ringOf({ x, y }, dot);
  }
  svg.append(s('path', { class: many ? 'nodes is-many' : 'nodes', d: shapes.junction }), s('path', { class: 'nodes is-storage', d: shapes.storage }), s('path', { class: 'nodes is-outfall', d: shapes.outfall }));

  // Puddles: the more water came out, the larger. The largest are drawn last, and named.
  const wet = network.nodes.filter(({ id }) => (marks.flooded.get(key(id)) ?? 0) > 0).sort((a, b) => (marks.flooded.get(key(a.id)) as number) - (marks.flooded.get(key(b.id)) as number));
  const most = wet.length ? marks.flooded.get(key((wet.at(-1) as { id: string }).id)) as number : 1;
  // The largest puddle, smaller on a small map.
  const puddle = Math.min(Math.max(width / 30, 12), 18);
  for (const { id, at } of wet) {
    const { x, y } = on(at);
    svg.append(s('circle', { class: 'puddle', cx: fix(x), cy: fix(y), r: fix(puddle * (0.4 + 0.6 * Math.sqrt((marks.flooded.get(key(id)) as number) / most))) }));
  }

  const chosen = selected && (selected.kind === 'node' ? network.nodes : selected.kind === 'link' ? network.links : network.areas).find(({ id }) => key(id) === key(selected.id));
  if (selected && chosen) {
    if ('at' in chosen) svg.append(s('path', { class: 'chosen', d: ringOf(on(chosen.at), 13) }));
    else if ('path' in chosen) svg.append(s('path', { class: 'chosen is-line', d: lineOf(chosen.path) }));
    else svg.append(s('path', { class: 'chosen is-area', d: `${lineOf(chosen.outline)}z` }));
  }

  // Names: what is chosen, the worst floods and where the water leaves. A name that would sit on another is left out.
  const taken: { x: number; y: number; wide: number }[] = [];
  const name = (text: string, at: Point, lift: number): void => {
    const { x, y } = on(at);
    const wide = text.length * 8.5 + 8;
    const place = { x: Math.min(Math.max(x, wide / 2 + 2), width - wide / 2 - 2), y: Math.max(y - lift, 14), wide };
    if (place.y > height - 2 || x < 0 || x > width || taken.some((other) => Math.abs(other.y - place.y) < 17 && Math.abs(other.x - place.x) < (other.wide + wide) / 2)) return;
    taken.push(place);
    svg.append(s('text', { class: 'map-name', x: fix(place.x), y: fix(place.y), 'text-anchor': 'middle' }, text));
  };
  if (selected && chosen) {
    const at = 'at' in chosen ? chosen.at : 'path' in chosen ? chosen.path[Math.floor((chosen.path.length - 1) / 2)] as Point : chosen.outline[0] as Point;
    name(chosen.id, at, 'at' in chosen ? 20 : 8);
  }
  for (const { id, at } of wet.slice(-NAMED).reverse()) if (!(selected?.kind === 'node' && key(selected.id) === key(id))) name(id, at, puddle + 6);
  for (const kind of ['outfall', 'storage']) {
    for (const { id, at } of network.nodes.filter((node) => node.kind === kind).slice(0, NAMED)) if (!(selected?.kind === 'node' && key(selected.id) === key(id))) name(id, at, 14);
  }

  return {
    svg,
    perPixel: 1 / scale,
    pick: (clientX, clientY) => {
      const frame = svg.getBoundingClientRect();
      const [px, py] = [((clientX - frame.left) / Math.max(frame.width, 1)) * width, ((clientY - frame.top) / Math.max(frame.height, 1)) * height];
      let best: Picked | null = null;
      let near = 16;
      for (const { id, at } of network.nodes) {
        const { x, y } = on(at);
        const far = Math.hypot(px - x, py - y);
        if (far < near) [near, best] = [far, { kind: 'node', id }];
      }
      if (best) return best;
      near = 10;
      for (const { id, path } of network.links) {
        for (let i = 1; i < path.length; i += 1) {
          const far = distanceTo(px, py, on(path[i - 1] as Point), on(path[i] as Point));
          if (far < near) [near, best] = [far, { kind: 'link', id }];
        }
      }
      if (best) return best;
      const area = network.areas.find(({ outline }) => inside(px, py, outline.map(on)));
      return area ? { kind: 'subcatchment', id: area.id } : null;
    },
  };
}
