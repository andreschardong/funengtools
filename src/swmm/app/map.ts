// The plan of the model: what is being built, and after a run the water that came out of it. Thousands of pipes are a few
// paths, so a large model draws as fast as a small one, and a click is found by distance and not by one listener a pipe.
import { key } from '../../compare/model';
import { s } from '../../shared/dom';
import { familyOf, middleOf } from '../edit/objects';
import type { Ref } from '../edit/objects';
import type { Box, Network, Point } from './network';
import { FULL } from './wet';
import type { Wet } from './wet';

export interface Marks {
  /** The flood volume of every node that flooded, by its name in capitals. */
  flooded: ReadonlyMap<string, number>;
  /** The links that ran full, by their name in capitals. */
  full: ReadonlySet<string>;
}
/** The same of the version that this run is compared with, in the units of this run. */
export type Before = Marks;
/** The middle of what is shown, in the units of the model, and the pixels to one of those units. */
export interface View { x: number; y: number; scale: number }
/** What is being drawn and is not in the model yet. */
export type Draft = { kind: 'link'; from: Point; to: Point | null } | { kind: 'area'; corners: readonly Point[]; to: Point | null };
export interface Scene {
  network: Network;
  /** Of the last run, or null when the model changed since. */
  marks: Marks | null;
  /** Of the version it is compared with, when there is one: what came and what went is marked too. */
  before?: Before | null;
  selected: Ref | null;
  draft: Draft | null;
  /** The cross that the arrow keys move. */
  cross: Point | null;
  /** What one unit of the map is: "m", "ft" or nothing when the file does not say. */
  unit: string;
  label: string;
}
export interface DrawnMap {
  svg: SVGSVGElement;
  /** What is under a place on the screen. */
  pick: (clientX: number, clientY: number, only?: 'node') => Ref | null;
  /** The corner of the selected outline under a place on the screen. */
  corner: (clientX: number, clientY: number) => number | null;
  /** A place on the screen in the units of the model, and back. */
  at: (clientX: number, clientY: number) => Point;
  screen: (place: Point) => { clientX: number; clientY: number };
  /** Units of the model to a pixel. */
  perPixel: number;
  /** Puts in the water of one time, or takes it out again. Nothing else of the map is drawn anew. */
  fill: (now: Wet | null) => void;
}

const PAD = 36;
const NAMED = 6;
/** More names than this on one map are a grey cloud. */
const NAMES = 90;
const ARROWS = 400;
/** A pipe with less of it filled than this is drawn dry. */
const DAMP = 0.03;

/** The view that shows everything in a box. A model that is one point, or one line, still gets a scale. */
export function fit(box: Box, width: number, height: number): View {
  const scale = Math.min((width - 2 * PAD) / Math.max(box.maxX - box.minX, 1e-9), (height - 2 * PAD) / Math.max(box.maxY - box.minY, 1e-9));
  return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2, scale: Number.isFinite(scale) && scale < 1e9 ? scale : 1 };
}

/** 1, 2 or 5 times a power of ten: the round length nearest to one that is about a hundred pixels. */
function roundLength(length: number): number {
  const power = 10 ** Math.floor(Math.log10(length));
  const first = length / power;
  return (first < 1.5 ? 1 : first < 3.5 ? 2 : first < 7.5 ? 5 : 10) * power;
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

const typical = new WeakMap<Network, number>();
/** The length that half of the links are shorter than, end to end, in the units of the map. */
function typicalLength(network: Network): number {
  const known = typical.get(network);
  if (known !== undefined) return known;
  const lengths = network.links.flatMap(({ path }) => {
    const [from, to] = [path[0], path.at(-1)];
    const length = from && to ? Math.hypot(to.x - from.x, to.y - from.y) : 0;
    return length > 0 ? [length] : [];
  }).sort((a, b) => a - b);
  const middle = lengths[Math.floor(lengths.length / 2)] ?? Infinity;
  typical.set(network, middle);
  return middle;
}

/** A link this long on the screen leaves room for marks of full size at both of its ends. */
const ROOM = 16;

export function drawMap(scene: Scene, view: View, width: number, height: number): DrawnMap {
  const { network, selected } = scene;
  const marks: Marks = scene.marks ?? { flooded: new Map(), full: new Set() };
  const { scale } = view;
  // North is up on a map and down on a screen.
  const on = ({ x, y }: Point): Point => ({ x: width / 2 + (x - view.x) * scale, y: height / 2 - (y - view.y) * scale });
  const fix = (value: number): string => value.toFixed(1);
  const lineOf = (points: readonly Point[]): string => points.map((point, i) => { const { x, y } = on(point); return `${i ? 'L' : 'M'}${fix(x)} ${fix(y)}`; }).join('');
  const ringOf = ({ x, y }: Point, r: number): string => `M${fix(x - r)} ${fix(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
  const boxOf = ({ x, y }: Point, r: number): string => `M${fix(x - r)} ${fix(y - r)}h${2 * r}v${2 * r}h${-2 * r}z`;
  const seen = ({ x, y }: Point): boolean => x >= 0 && x <= width && y >= 0 && y <= height;

  const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, width, height, role: 'img', 'aria-label': scene.label });

  // A grid of round lengths, and what one of its squares measures.
  const step = roundLength(96 / scale);
  const [left, bottom] = [view.x - width / 2 / scale, view.y - height / 2 / scale];
  let grid = '';
  for (let x = Math.ceil(left / step) * step; (x - left) * scale <= width; x += step) grid += `M${fix((x - left) * scale)} 0V${height}`;
  for (let y = Math.ceil(bottom / step) * step; (y - bottom) * scale <= height; y += step) grid += `M0 ${fix(height - (y - bottom) * scale)}H${width}`;
  svg.append(s('path', { class: 'grid', d: grid }));

  svg.append(s('path', { class: 'areas', d: network.areas.map(({ outline }) => `${lineOf(outline)}z`).join('') }));
  // Where each subcatchment sends its water.
  const places = new Map<string, Point>(network.nodes.map(({ id, at }) => [key(id), at]));
  const middles = new Map<string, Point>(network.areas.map(({ id, outline }) => [key(id), middleOf(outline)]));
  let drains = '';
  for (const { id, outlet } of network.areas) {
    const to = places.get(key(outlet)) ?? middles.get(key(outlet));
    if (to) drains += lineOf([middles.get(key(id)) as Point, to]);
  }
  svg.append(s('path', { class: 'drains', d: drains }));

  const before = scene.marks ? scene.before ?? null : null;
  const lines = { plain: '', control: '', full: '', fresh: '', eased: '' };
  let arrows = '';
  const pointed = network.links.length <= ARROWS;
  const drawn: string[] = [];
  for (const { id, kind, path } of network.links) {
    const full = marks.full.has(key(id));
    const line = lineOf(path);
    drawn.push(line);
    lines[full ? 'full' : kind === 'conduit' ? 'plain' : 'control'] += line;
    if (before && full !== before.full.has(key(id))) lines[full ? 'fresh' : 'eased'] += line;
    if (!pointed) continue;
    // An arrow in the middle of the longest stretch says which way the link goes.
    let longest = 0;
    let [a, b] = [on(path[0] as Point), on(path[1] as Point)];
    for (let i = 1; i < path.length; i += 1) {
      const [from, to] = [on(path[i - 1] as Point), on(path[i] as Point)];
      const long = Math.hypot(to.x - from.x, to.y - from.y);
      if (long > longest) [longest, a, b] = [long, from, to];
    }
    if (longest < 34) continue;
    const [ux, uy] = [(b.x - a.x) / longest, (b.y - a.y) / longest];
    const [mx, my] = [(a.x + b.x) / 2 + ux * 4, (a.y + b.y) / 2 + uy * 4];
    arrows += `M${fix(mx - ux * 8 - uy * 4.5)} ${fix(my - uy * 8 + ux * 4.5)}L${fix(mx)} ${fix(my)}L${fix(mx - ux * 8 + uy * 4.5)} ${fix(my - uy * 8 - ux * 4.5)}`;
  }
  svg.append(
    s('path', { class: 'links', d: lines.plain }), s('path', { class: 'links is-control', d: lines.control }),
    // A pipe that runs full now and did not gets a dark edge. One that no longer does keeps a dashed trace of it.
    s('path', { class: 'links is-fresh', d: lines.fresh }), s('path', { class: 'links is-full', d: lines.full }), s('path', { class: 'links is-eased', d: lines.eased }),
  );
  // The water of one time: four widths for how full a pipe is, and the look of a full one.
  const flowing = [1, 2, 3, 4].map((step) => s('path', { class: `links is-wet is-wet-${step}`, d: '' }));
  const brimming = s('path', { class: 'links is-brim', d: '' });
  svg.append(...flowing, brimming, s('path', { class: 'arrows', d: arrows }));

  // A whole town on one screen: the marks shrink before they touch, and grow again as the map comes nearer.
  const share = Math.min(typicalLength(network) * scale / ROOM, 1);
  const dot = Number(Math.max(4 * share, 1.5).toFixed(1));
  const many = dot < 2.5;
  const large = Math.max(share, 0.6);
  const shapes = { junction: '', outfall: '', storage: '', gauge: '' };
  const spots: Point[] = [];
  for (const { kind, at } of network.nodes) {
    const { x, y } = on(at);
    spots.push({ x, y });
    if (kind === 'outfall') shapes.outfall += `M${fix(x - 7 * large)} ${fix(y - 6 * large)}h${fix(14 * large)}l${fix(-7 * large)} ${fix(12 * large)}z`;
    else if (kind === 'storage') shapes.storage += boxOf({ x, y }, Number((6 * large).toFixed(1)));
    else shapes.junction += ringOf({ x, y }, dot);
  }
  for (const { at } of network.gauges) {
    const { x, y } = on(at);
    // A drop.
    shapes.gauge += `M${fix(x)} ${fix(y - 10)}c5 6 7 9 7 12a7 7 0 0 1 -14 0c0 -3 2 -6 7 -12z`;
  }
  svg.append(s('path', { class: many ? 'nodes is-many' : 'nodes', d: shapes.junction }), s('path', { class: 'nodes is-storage', d: shapes.storage }), s('path', { class: 'nodes is-outfall', d: shapes.outfall }), s('path', { class: 'gauges', d: shapes.gauge }));

  // Puddles: the more water came out, the larger. The largest are drawn last, and named.
  const wet = network.nodes.filter(({ id }) => (marks.flooded.get(key(id)) ?? 0) > 0).sort((a, b) => (marks.flooded.get(key(a.id)) as number) - (marks.flooded.get(key(b.id)) as number));
  // Where the water no longer comes out: a ring as large as the puddle was.
  const dried = before ? network.nodes.filter(({ id }) => (before.flooded.get(key(id)) ?? 0) > 0 && !((marks.flooded.get(key(id)) ?? 0) > 0)) : [];
  const most = Math.max(wet.length ? marks.flooded.get(key((wet.at(-1) as { id: string }).id)) as number : 0, ...dried.map(({ id }) => before?.flooded.get(key(id)) ?? 0)) || 1;
  // The largest puddle, smaller on a small map and on a crowded one.
  const puddle = Math.min(Math.max(width / 30, 12), 18) * Math.max(share, 0.45);
  const sized = (volume: number): string => fix(puddle * (0.4 + 0.6 * Math.sqrt(volume / most)));
  for (const { id, at } of dried) {
    const { x, y } = on(at);
    svg.append(s('circle', { class: 'puddle is-gone', cx: fix(x), cy: fix(y), r: sized(before?.flooded.get(key(id)) as number) }));
  }
  for (const { id, at } of wet) {
    const { x, y } = on(at);
    const fresh = before !== null && !((before.flooded.get(key(id)) ?? 0) > 0);
    svg.append(s('circle', { class: fresh ? 'puddle is-fresh' : 'puddle', cx: fix(x), cy: fix(y), r: sized(marks.flooded.get(key(id)) as number) }));
  }

  const spilling = s('path', { class: 'spill', d: '' });
  svg.append(spilling);

  const family = selected ? familyOf(selected.kind) : null;
  const is = (id: string): boolean => selected !== null && key(id) === key(selected.id);
  const node = family === 'node' ? network.nodes.find(({ id }) => is(id)) : undefined;
  const link = family === 'link' ? network.links.find(({ id }) => is(id)) : undefined;
  const area = family === 'subcatchment' ? network.areas.find(({ id }) => is(id)) : undefined;
  const gauge = family === 'gage' ? network.gauges.find(({ id }) => is(id)) : undefined;
  if (node) svg.append(s('path', { class: 'chosen', d: ringOf(on(node.at), 13) }));
  if (gauge) svg.append(s('path', { class: 'chosen', d: ringOf({ x: on(gauge.at).x, y: on(gauge.at).y + 1 }, 14) }));
  if (link) svg.append(s('path', { class: 'chosen is-line', d: lineOf(link.path) }));
  if (area) svg.append(s('path', { class: 'chosen is-area', d: `${lineOf(area.outline)}z` }), s('path', { class: 'corners', d: area.outline.map((corner) => boxOf(on(corner), 5)).join('') }));

  const { draft } = scene;
  if (draft?.kind === 'link' && draft.to) svg.append(s('path', { class: 'draft', d: lineOf([draft.from, draft.to]) }));
  if (draft?.kind === 'link') svg.append(s('path', { class: 'chosen', d: ringOf(on(draft.from), 13) }));
  if (draft?.kind === 'area' && draft.corners.length) {
    const path = [...draft.corners, ...(draft.to ? [draft.to] : [])];
    svg.append(
      s('path', { class: 'draft', d: `${lineOf(path)}${path.length > 2 ? 'z' : ''}` }),
      s('path', { class: 'corners', d: draft.corners.map((corner) => boxOf(on(corner), 5)).join('') }),
      s('path', { class: 'chosen', d: ringOf(on(draft.corners[0] as Point), 11) }),
    );
  }

  // Names: the selected part, the worst floods and where the water leaves. With room, every part. A name that would sit
  // on another is left out.
  const taken: { x: number; y: number; wide: number }[] = [];
  const name = (text: string, at: Point, lift: number, look = 'map-name'): void => {
    const { x, y } = on(at);
    const wide = text.length * 8.5 + 8;
    const place = { x: Math.min(Math.max(x, wide / 2 + 2), width - wide / 2 - 2), y: Math.max(y - lift, 14), wide };
    if (place.y > height - 2 || x < 0 || x > width || y < -lift || taken.some((other) => Math.abs(other.y - place.y) < 17 && Math.abs(other.x - place.x) < (other.wide + wide) / 2)) return;
    taken.push(place);
    svg.append(s('text', { class: look, x: fix(place.x), y: fix(place.y), 'text-anchor': 'middle' }, text));
  };
  const middle = (path: readonly Point[]): Point => {
    const at = Math.floor((path.length - 1) / 2);
    const [a, b] = [path[at] as Point, path[at + 1] ?? path[at] as Point];
    return path.length % 2 ? a : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  if (node) name(node.id, node.at, 20);
  if (gauge) name(gauge.id, gauge.at, 22);
  if (link) name(link.id, middle(link.path), 9);
  if (area) name(area.id, middleOf(area.outline), -5);
  for (const { id, at } of wet.slice(-NAMED).reverse()) if (!(node && is(id))) name(id, at, puddle + 6);
  const inView = network.nodes.filter(({ at }) => seen(on(at)));
  const room = inView.length <= NAMES;
  for (const kind of ['outfall', 'storage', 'junction', 'divider']) {
    const small = kind === 'junction' || kind === 'divider';
    if (small && !room) continue;
    const own = inView.filter((one) => one.kind === kind);
    for (const { id, at } of room ? own : own.slice(0, NAMED)) if (!(node && is(id))) name(id, at, small ? 11 : 14);
  }
  if (room) {
    for (const { id, at } of network.gauges) if (!(gauge && is(id))) name(id, at, 16, 'map-name is-light');
    const shown = network.links.filter(({ path }) => seen(on(middle(path))));
    if (shown.length <= NAMES) for (const { id, path } of shown) if (!(link && is(id))) name(id, middle(path), 7, 'map-name is-light');
    const fields = network.areas.filter(({ outline }) => seen(on(middleOf(outline))));
    if (fields.length <= NAMES) for (const { id, outline } of fields) if (!(area && is(id))) name(id, middleOf(outline), -5, 'map-name is-light');
  }

  // How long a square of the grid is.
  const bar = step * scale;
  const written = step >= 1e-4 && step < 1e15 ? step.toLocaleString('en-CA', { maximumFractionDigits: 4 }) : String(step);
  svg.append(
    s('path', { class: 'scale', d: `M12.5 ${height - 18}v6h${fix(bar)}v-6` }),
    s('text', { class: 'scale-name', x: fix(12 + bar / 2), y: height - 18, 'text-anchor': 'middle' }, `${written}${scene.unit && ` ${scene.unit}`}`),
  );

  if (scene.cross) {
    const { x, y } = on(scene.cross);
    svg.append(s('path', { class: 'cross', d: `M${fix(x - 14)} ${fix(y)}h10m8 0h10M${fix(x)} ${fix(y - 14)}v10m0 8v10` }));
  }

  const local = (clientX: number, clientY: number): [number, number] => {
    const frame = svg.getBoundingClientRect();
    return [((clientX - frame.left) / Math.max(frame.width, 1)) * width, ((clientY - frame.top) / Math.max(frame.height, 1)) * height];
  };
  return {
    svg,
    perPixel: 1 / scale,
    fill: (now) => {
      const wet = ['', '', '', '', ''];
      let rings = '';
      if (now) {
        drawn.forEach((line, i) => {
          const share = now.fullness[i] as number;
          // What is not a number is not more than anything: a pump keeps its own look.
          if (share > DAMP) wet[share >= FULL ? 4 : Math.min(Math.floor(share * 4), 3)] += line;
        });
        spots.forEach((spot, i) => {
          const rate = now.flooding[i] as number;
          if (rate > 0) rings += ringOf(spot, Number((puddle * (0.4 + 0.6 * Math.sqrt(Math.min(rate / (now.most || rate), 1)))).toFixed(1)));
        });
      }
      flowing.forEach((path, i) => path.setAttribute('d', wet[i] as string));
      brimming.setAttribute('d', wet[4] as string);
      spilling.setAttribute('d', rings);
    },
    at: (clientX, clientY) => {
      const [px, py] = local(clientX, clientY);
      return { x: view.x + (px - width / 2) / scale, y: view.y - (py - height / 2) / scale };
    },
    screen: (place) => {
      const frame = svg.getBoundingClientRect();
      const { x, y } = on(place);
      return { clientX: frame.left + (x / width) * frame.width, clientY: frame.top + (y / height) * frame.height };
    },
    corner: (clientX, clientY) => {
      if (!area) return null;
      const [px, py] = local(clientX, clientY);
      let [best, near] = [-1, 14];
      area.outline.forEach((corner, i) => {
        const { x, y } = on(corner);
        const far = Math.hypot(px - x, py - y);
        if (far < near) [near, best] = [far, i];
      });
      return best < 0 ? null : best;
    },
    pick: (clientX, clientY, only) => {
      const [px, py] = local(clientX, clientY);
      let best: Ref | null = null;
      let near = 18;
      for (const { id, kind, at } of network.nodes) {
        const { x, y } = on(at);
        const far = Math.hypot(px - x, py - y);
        if (far < near) [near, best] = [far, { kind, id }];
      }
      if (best || only === 'node') return best;
      for (const { id, at } of network.gauges) {
        const { x, y } = on(at);
        const far = Math.hypot(px - x, py - y);
        if (far < near) [near, best] = [far, { kind: 'gage', id }];
      }
      if (best) return best;
      near = 10;
      for (const { id, kind, path } of network.links) {
        for (let i = 1; i < path.length; i += 1) {
          const far = distanceTo(px, py, on(path[i - 1] as Point), on(path[i] as Point));
          if (far < near) [near, best] = [far, { kind, id }];
        }
      }
      if (best) return best;
      const found = network.areas.find(({ outline }) => inside(px, py, outline.map(on)));
      return found ? { kind: 'subcatchment', id: found.id } : null;
    },
  };
}
