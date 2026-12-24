// The plan of the network: its nodes and links at their coordinates, in the colours of what a run made of them. Thousands
// of pipes are a few paths, so a large model draws as fast as a small one, and a click is found by distance and not by
// one listener a pipe.
import { s } from '../../shared/dom';
import type { Box, MapLink, MapNode, Network, Point } from './network';
import { TONES } from './theme';
import type { Themed } from './theme';
import { STILL } from './words';

/** A part of the model. A node and a link may have the same name. */
export interface Ref { kind: Themed; id: string }
/** The middle of what is shown, in the units of the model, and the pixels to one of those units. */
export interface View { x: number; y: number; scale: number }
/** The colours of the parts of one kind, by a number of theirs. */
export interface Tint {
  /** The step of the scale of each part, in the order of the network: from 1, or 0 for a part without the number. */
  tones: ArrayLike<number>;
  /** That number as it is written beside the name of a part, for the few parts that get their name on the map. */
  text: (index: number) => string;
}
/** What a run says of the map, at one time or over all of it. */
export interface Paint {
  node: Tint | null;
  link: Tint | null;
  /** Of each node, 1 when its pressure is below what the visitor asked for. */
  low: ArrayLike<number>;
  /** The flow of each link. Below zero it runs against the direction that the model gives the link. */
  flows: ArrayLike<number>;
}
export interface Scene {
  network: Network;
  /** Null while no run says anything. */
  paint: Paint | null;
  selected: Ref | null;
  /** The cross that the arrow keys move. */
  cross: Point | null;
  /** The pixels at the right that something else lies on, where no name is put. */
  aside: number;
  label: string;
}
export interface DrawnMap {
  svg: SVGSVGElement;
  /** What is under a place on the screen. */
  pick: (clientX: number, clientY: number) => Ref | null;
  screen: (place: Point) => { clientX: number; clientY: number };
  /** Puts in the colours of another time. Nothing else of the map is drawn anew. */
  paint: (paint: Paint) => void;
}

const PAD = 36;
/** Sources and tanks that keep their name on a map too full for all of them. */
const NAMED = 12;
/** More names than this on one map are a grey cloud. */
const NAMES = 90;
const ARROWS = 400;
/** A link this long on the screen leaves room for marks of full size at both of its ends. */
const ROOM = 16;

/** The view that shows everything in a box. A model that is one point, or one line, still gets a scale. */
export function fit(box: Box, width: number, height: number): View {
  const scale = Math.min((width - 2 * PAD) / Math.max(box.maxX - box.minX, 1e-9), (height - 2 * PAD) / Math.max(box.maxY - box.minY, 1e-9));
  return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2, scale: Number.isFinite(scale) && scale > 0 && scale < 1e9 ? scale : 1 };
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

/** The point halfway along a link, and the way it goes there, on the screen. */
function halfway(path: readonly Point[]): Point & { ux: number; uy: number } {
  const lengths = path.slice(1).map((to, i) => Math.hypot(to.x - (path[i] as Point).x, to.y - (path[i] as Point).y));
  let left = lengths.reduce((sum, length) => sum + length, 0) / 2;
  let at = 0;
  while (at < lengths.length - 1 && left > (lengths[at] as number)) {
    left -= lengths[at] as number;
    at += 1;
  }
  const [a, b, length] = [path[at] as Point, (path[at + 1] ?? path[at]) as Point, lengths[at] || 1];
  const [ux, uy] = [(b.x - a.x) / length, (b.y - a.y) / length];
  return { x: a.x + ux * left, y: a.y + uy * left, ux, uy };
}

const fix = (value: number): string => value.toFixed(1);
const ringOf = ({ x, y }: Point, r: number): string => `M${fix(x - r)} ${fix(y)}a${fix(r)} ${fix(r)} 0 1 0 ${fix(2 * r)} 0a${fix(r)} ${fix(r)} 0 1 0 ${fix(-2 * r)} 0z`;
const boxOf = ({ x, y }: Point, r: number): string => `M${fix(x - r)} ${fix(y - r)}h${fix(2 * r)}v${fix(2 * r)}h${fix(-2 * r)}z`;
/** A basin, wide at the top. */
const basinOf = ({ x, y }: Point, r: number): string => `M${fix(x - 1.5 * r)} ${fix(y - r)}h${fix(3 * r)}l${fix(-0.6 * r)} ${fix(2 * r)}h${fix(-1.8 * r)}z`;

export function drawMap(scene: Scene, view: View, width: number, height: number): DrawnMap {
  const { network, selected } = scene;
  const { scale } = view;
  let { paint } = scene;
  // North is up on a map and down on a screen.
  const on = ({ x, y }: Point): Point => ({ x: width / 2 + (x - view.x) * scale, y: height / 2 - (y - view.y) * scale });
  const lineOf = (points: readonly Point[]): string => points.map(({ x, y }, i) => `${i ? 'L' : 'M'}${fix(x)} ${fix(y)}`).join('');
  const seen = ({ x, y }: Point): boolean => x >= 0 && x <= width && y >= 0 && y <= height;
  const steps = (look: string): SVGPathElement[] => Array.from({ length: TONES }, (_, i) => s('path', { class: `${look} is-tone is-tone-${i + 1}`, d: '' }));
  const toneOf = (of: Themed, index: number): number => {
    const tone = paint?.[of]?.tones[index] ?? 0;
    return tone >= 1 && tone <= TONES ? tone : 0;
  };

  const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, width, height, role: 'img', 'aria-label': scene.label });

  // A grid of round lengths, and what one of its squares measures.
  const step = roundLength(96 / scale);
  const [left, bottom] = [view.x - width / 2 / scale, view.y - height / 2 / scale];
  let grid = '';
  for (let x = Math.ceil(left / step) * step; (x - left) * scale <= width; x += step) grid += `M${fix((x - left) * scale)} 0V${height}`;
  for (let y = Math.ceil(bottom / step) * step; (y - bottom) * scale <= height; y += step) grid += `M0 ${fix(height - (y - bottom) * scale)}H${width}`;
  svg.append(s('path', { class: 'grid', d: grid }));

  // The links: one path for each step of the scale, and two for what has no number.
  const share = Math.min(typicalLength(network) * scale / ROOM, 1);
  const large = Math.max(share, 0.6);
  const lines = network.links.map(({ path }) => path.map(on));
  const drawn = lines.map(lineOf);
  const middles = lines.map(halfway);
  const plain = [s('path', { class: 'links', d: '' }), s('path', { class: 'links is-control', d: '' })];
  const pipes = steps('links');
  const arrows = s('path', { class: 'arrows', d: '' });
  const pointed = network.links.length <= ARROWS;
  const spans = lines.map((path) => path.slice(1).reduce((sum, to, i) => sum + Math.hypot(to.x - (path[i] as Point).x, to.y - (path[i] as Point).y), 0));
  const paintLinks = (): void => {
    const parts = new Array<string>(TONES + 2).fill('');
    let heads = '';
    network.links.forEach(({ kind }, i) => {
      const own = toneOf('link', i) || (kind === 'pipe' ? 0 : TONES + 1);
      parts[own] = `${parts[own]}${drawn[i]}`;
      // An arrow says which way the water goes. Water that stands still has none.
      const flow = paint?.flows[i] ?? 0;
      if (!pointed || kind !== 'pipe' || Math.abs(flow) < STILL || Number.isNaN(flow) || (spans[i] as number) < 34) return;
      const { x, y, ux, uy } = middles[i] as ReturnType<typeof halfway>;
      const [dx, dy] = flow > 0 ? [ux, uy] : [-ux, -uy];
      const [mx, my] = [x + dx * 5, y + dy * 5];
      heads += `M${fix(mx - dx * 10 - dy * 5.5)} ${fix(my - dy * 10 + dx * 5.5)}L${fix(mx)} ${fix(my)}L${fix(mx - dx * 10 + dy * 5.5)} ${fix(my - dy * 10 - dx * 5.5)}`;
    });
    (plain[0] as SVGPathElement).setAttribute('d', parts[0] as string);
    (plain[1] as SVGPathElement).setAttribute('d', parts[TONES + 1] as string);
    pipes.forEach((path, i) => path.setAttribute('d', parts[i + 1] as string));
    arrows.setAttribute('d', heads);
  };
  svg.append(...plain, ...pipes, arrows);

  // A whole town on one screen: the marks shrink before they touch, and grow again as the map comes nearer.
  const dot = Math.max(4.5 * share, 1.5);
  const many = dot < 2.5;
  const spots = network.nodes.map(({ at }) => on(at));
  const shapes = network.nodes.map(({ kind }, i) => {
    const spot = spots[i] as Point;
    return kind === 'reservoir' ? basinOf(spot, 7 * large) : kind === 'tank' ? boxOf(spot, 7 * large) : ringOf(spot, dot);
  });
  const rings = s('path', { class: 'lows', d: '' });
  const marks = [s('path', { class: many ? 'nodes is-many' : 'nodes', d: '' }), s('path', { class: 'nodes is-tank', d: '' }), s('path', { class: 'nodes is-reservoir', d: '' })];
  const marked = steps(many ? 'nodes is-many' : 'nodes');
  const paintNodes = (): void => {
    const parts = new Array<string>(TONES + 3).fill('');
    let low = '';
    network.nodes.forEach(({ kind }, i) => {
      const tone = toneOf('node', i);
      const own = tone ? tone + 2 : kind === 'reservoir' ? 2 : kind === 'tank' ? 1 : 0;
      parts[own] = `${parts[own]}${shapes[i]}`;
      if (paint?.low[i]) low += ringOf(spots[i] as Point, dot + (many ? 2.5 : 4));
    });
    marks.forEach((path, i) => path.setAttribute('d', parts[i] as string));
    marked.forEach((path, i) => path.setAttribute('d', parts[i + 3] as string));
    rings.setAttribute('d', low);
  };

  // A pump is a wheel with its way on it, and a valve is two triangles that meet.
  let [wheels, blades, valves] = ['', '', ''];
  network.links.forEach(({ kind }, i) => {
    if (kind === 'pipe') return;
    const { x, y, ux, uy } = middles[i] as ReturnType<typeof halfway>;
    const r = 8 * large;
    const corner = (along: number, aside: number): string => `${fix(x + ux * along - uy * aside)} ${fix(y + uy * along + ux * aside)}`;
    if (kind === 'pump') {
      wheels += ringOf({ x, y }, r);
      blades += `M${corner(0.62 * r, 0)}L${corner(-0.42 * r, 0.6 * r)}L${corner(-0.42 * r, -0.6 * r)}z`;
    } else valves += `M${corner(-r, 0.7 * r)}L${corner(r, -0.7 * r)}L${corner(r, 0.7 * r)}L${corner(-r, -0.7 * r)}z`;
  });
  svg.append(rings, ...marks, ...marked, s('path', { class: 'pumps', d: wheels }), s('path', { class: 'blades', d: blades }), s('path', { class: 'valves', d: valves }));
  paintLinks();
  paintNodes();

  const is = (kind: Themed, id: string): boolean => selected?.kind === kind && selected.id === id;
  const node = network.nodes.findIndex(({ id }) => is('node', id));
  const link = network.links.findIndex(({ id }) => is('link', id));
  if (node >= 0) svg.append(s('path', { class: 'chosen', d: ringOf(spots[node] as Point, 14) }));
  if (link >= 0) svg.append(s('path', { class: 'chosen is-line', d: drawn[link] }));

  // Names: the selected part, then sources and tanks. With room, every part, each with its number. A name goes where it
  // covers the fewest pipes, and one that would sit on another name or on a mark is left out.
  const inView = network.nodes.flatMap((one: MapNode, i) => (seen(spots[i] as Point) ? [{ ...one, i }] : []));
  const room = inView.length <= NAMES;
  const shown = network.links.flatMap((one: MapLink, i) => (seen(middles[i] as Point) ? [{ ...one, i }] : []));
  const taken: { x: number; y: number; wide: number }[] = [];
  const valued: Record<Themed, Map<number, SVGTextElement>> = { node: new Map(), link: new Map() };
  const worded = (of: Themed, index: number): string => {
    const id = (of === 'node' ? network.nodes : network.links)[index]?.id ?? '';
    const value = paint?.[of]?.text(index) ?? '';
    return value ? `${id}: ${value}` : id;
  };
  /** What a name keeps off: the marks of nodes, pumps and valves, and the ring of the picked node. */
  const solid = room ? [
    ...inView.map(({ i, kind }) => ({ ...spots[i] as Point, r: i === node ? 15 : kind === 'junction' ? dot + (paint?.low[i] ? 4 : 1) : kind === 'tank' ? 8 * large : 11 * large })),
    ...shown.filter(({ kind }) => kind !== 'pipe').map(({ i }) => ({ ...middles[i] as Point, r: 9 * large })),
  ] : [];
  /** What it covers only when it must: places along the pipes in view, a few pixels apart. */
  const wet = room && shown.length <= 2 * NAMES ? shown.flatMap(({ i }) => {
    const path = lines[i] as Point[];
    return path.slice(1).flatMap((to, j) => {
      const from = path[j] as Point;
      const parts = Math.min(Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 7), 400);
      return Array.from({ length: parts + 1 }, (_, k) => ({ x: from.x + ((to.x - from.x) * k) / Math.max(parts, 1), y: from.y + ((to.y - from.y) * k) / Math.max(parts, 1) }));
    });
  }) : [];
  const name = (of: Themed, index: number, { x, y }: Point, lift: number, look = 'map-name'): void => {
    if (valued[of].has(index) || x < 0 || x > width || y < -lift) return;
    const text = worded(of, index);
    const wide = text.length * 7.6 + 8;
    const across = Math.min(Math.max(x, wide / 2 + 2), width - wide / 2 - 2);
    const beside = wide / 2 + lift - 2;
    // Over the part or under it, or else beside it or off a corner of it.
    let place: Point | null = null;
    let least = Infinity;
    for (const spot of [{ x: across, y: y - lift }, { x: across, y: y + lift + 10 }, { x: x + beside, y: y + 5 }, { x: x - beside, y: y + 5 },
      { x: x + wide / 2 + 2, y: y - lift }, { x: x - wide / 2 - 2, y: y - lift }, { x: x + wide / 2 + 2, y: y + lift + 10 }, { x: x - wide / 2 - 2, y: y + lift + 10 }]) {
      if (spot.y > height - 2 || spot.y < 14 || spot.x < wide / 2 || spot.x > width - wide / 2 || (scene.aside > 0 && spot.x + wide / 2 > width - scene.aside)) continue;
      if (taken.some((other) => Math.abs(other.y - spot.y) < 16 && Math.abs(other.x - spot.x) < (other.wide + wide) / 2)) continue;
      // The letters stand on y and are about ten pixels high.
      const covers = (mark: Point, r: number): boolean => Math.abs(mark.x - spot.x) < wide / 2 - 4 + r && Math.abs(mark.y - (spot.y - 5)) < 5 + r;
      if (solid.some((mark) => covers(mark, mark.r))) continue;
      const cost = wet.reduce((sum, mark) => sum + Number(covers(mark, 2)), 0);
      if (cost < least) [place, least] = [spot, cost];
    }
    // The name of a pipe can be missed. One that covers the pipes is worse than none.
    if (!place || (least > 3 && look !== 'map-name')) return;
    taken.push({ ...place, wide });
    const label = s('text', { class: look, x: fix(place.x), y: fix(place.y), 'text-anchor': 'middle' }, text);
    svg.append(label);
    valued[of].set(index, label);
  };
  if (node >= 0) name('node', node, spots[node] as Point, 20);
  if (link >= 0) name('link', link, middles[link] as Point, 12);
  const sources = inView.filter(({ kind }) => kind !== 'junction');
  for (const { i } of room ? sources : sources.slice(0, NAMED)) name('node', i, spots[i] as Point, 16);
  if (room) {
    for (const { i, kind } of inView) if (kind === 'junction') name('node', i, spots[i] as Point, 11);
    if (shown.length <= NAMES) for (const { i, kind } of shown) name('link', i, middles[i] as Point, kind === 'pipe' ? 9 : 13, 'map-name is-light');
  }

  // How long a square of the grid is. An EPANET file does not say in what unit its map is.
  const bar = step * scale;
  const written = step >= 1e-4 && step < 1e15 ? step.toLocaleString('en-CA', { maximumFractionDigits: 4 }) : String(step);
  svg.append(
    s('path', { class: 'scale', d: `M12.5 ${height - 18}v6h${fix(bar)}v-6` }),
    s('text', { class: 'scale-name', x: fix(12 + bar / 2), y: height - 18, 'text-anchor': 'middle' }, written),
  );

  if (scene.cross) {
    const { x, y } = on(scene.cross);
    svg.append(s('path', { class: 'cross', d: `M${fix(x - 14)} ${fix(y)}h10m8 0h10M${fix(x)} ${fix(y - 14)}v10m0 8v10` }));
  }

  return {
    svg,
    paint: (next) => {
      paint = next;
      paintLinks();
      paintNodes();
      for (const of of ['node', 'link'] as const) for (const [index, text] of valued[of]) text.textContent = worded(of, index);
    },
    screen: (place) => {
      const frame = svg.getBoundingClientRect();
      const { x, y } = on(place);
      return { clientX: frame.left + (x / width) * frame.width, clientY: frame.top + (y / height) * frame.height };
    },
    pick: (clientX, clientY) => {
      const frame = svg.getBoundingClientRect();
      const [px, py] = [((clientX - frame.left) / Math.max(frame.width, 1)) * width, ((clientY - frame.top) / Math.max(frame.height, 1)) * height];
      let best: Ref | null = null;
      let near = 18;
      // A pump or a valve between two near nodes is reached by its mark.
      network.links.forEach(({ id, kind }, i) => {
        if (kind === 'pipe') return;
        const { x, y } = middles[i] as Point;
        const far = Math.hypot(px - x, py - y);
        if (far < Math.min(near, 10)) [near, best] = [far, { kind: 'link', id }];
      });
      network.nodes.forEach(({ id }, i) => {
        const { x, y } = spots[i] as Point;
        const far = Math.hypot(px - x, py - y);
        if (far < near) [near, best] = [far, { kind: 'node', id }];
      });
      if (best) return best;
      near = 10;
      network.links.forEach(({ id }, i) => {
        const path = lines[i] as Point[];
        for (let j = 1; j < path.length; j += 1) {
          const far = distanceTo(px, py, path[j - 1] as Point, path[j] as Point);
          if (far < near) [near, best] = [far, { kind: 'link', id }];
        }
      });
      return best;
    },
  };
}
