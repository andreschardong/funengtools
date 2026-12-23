// A run of pipes from the side: the ground, the pipes and the water in them at one time. Lengths and heights each have
// their own scale, so that a street of pipes fits on a screen.
import { s } from '../../shared/dom';
import { stepOf } from './chart';
import { inPipe } from './route';
import type { Route } from './route';

export interface Side {
  route: Route;
  /** The highest water at each stop: in the run, and in the version before (not a number where that has no such node). */
  highest: ArrayLike<number>;
  before: ArrayLike<number> | null;
  /** The stop that is selected, or -1. */
  chosen: number;
  /** Stops where water came out: their names go first when there is no room for all. */
  wet: ReadonlySet<number>;
  /** Of lengths and heights: m or ft. */
  unit: string;
  label: string;
  number: (value: number, decimals: number) => string;
}
export interface DrawnSide {
  svg: SVGSVGElement;
  /** How many times larger the heights are drawn than the lengths. */
  stretch: number;
  /** The stop nearest to a place on the screen. */
  stopAt: (clientX: number) => number;
  /** Moves the line that follows the pointer; -1 takes it away. */
  point: (stop: number) => void;
  /** Puts in the water of one time: the head and the flooding at each stop. */
  fill: (heads: ArrayLike<number>, flooding: ArrayLike<number>) => void;
}

const RIGHT = 14;
const AXIS = 28;
/** Room for the title of the axis and for the names of the nodes. */
const TOP = 48;
/** Inside the frame, so that the first and the last manhole are whole. */
const PAD = 14;
const SHAFT = 9;
const POND = 24;
const LETTER = 8.2;

const or = (value: number | undefined, otherwise: number): number => (value !== undefined && Number.isFinite(value) ? value : otherwise);

export function drawSide({ route, highest, before, chosen, wet, unit, label, number }: Side, width: number, height: number): DrawnSide {
  const compact = width < 520;
  const left = compact ? 50 : 62;
  const inner = Math.max(width - left - RIGHT - 2 * PAD, 10);
  const bottom = height - AXIS;
  const { stops, reaches } = route;
  const fix = (value: number): string => value.toFixed(1);
  const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, width, height, role: 'img', 'aria-label': label, tabindex: 0 });

  const tops = stops.map(({ ground }, i) => Math.max(ground, or(highest[i], ground), or(before?.[i], ground)));
  const most = Math.max(...tops);
  const span = Math.max(most - route.low, 1e-6);
  // A little air under the lowest pipe and over the highest name.
  const [floor, ceiling] = [route.low - span * 0.06, most + span * 0.04];
  const xOf = (at: number): number => left + PAD + (at / Math.max(route.length, 1e-9)) * inner;
  const yOf = (level: number): number => bottom - ((level - floor) / (ceiling - floor)) * (bottom - TOP);
  const xs = stops.map(({ at }) => xOf(at));

  const step = stepOf(span, compact ? 3 : 5);
  const places = Math.max(0, Math.ceil(-Math.log10(step) - 1e-9));
  svg.append(s('text', { class: 'axis-title', x: left, y: 16 }, `Height (${unit})`));
  for (let level = Math.ceil(floor / step) * step; level <= ceiling; level += step) {
    const value = Number(level.toPrecision(12));
    svg.append(
      s('path', { class: 'grid', d: `M${left} ${fix(yOf(value))}H${width - RIGHT}` }),
      s('text', { x: left - 8, y: fix(yOf(value) + 5), 'text-anchor': 'end' }, number(value, places)),
    );
  }
  svg.append(s('path', { class: 'grid is-base', d: `M${left} ${bottom}H${width - RIGHT}` }));
  const far = stepOf(route.length, Math.max(Math.floor(inner / 110), 2));
  const farPlaces = Math.max(0, Math.ceil(-Math.log10(far) - 1e-9));
  for (let at = 0; at <= route.length * 1.0001; at += far) {
    const value = Number(at.toPrecision(12));
    // The last one says what the numbers are.
    const last = value + far > route.length * 1.0001;
    const x = xOf(value);
    const late = x > width - 44;
    svg.append(
      s('path', { class: 'grid is-time', d: `M${fix(x)} ${bottom}v5` }),
      s('text', { x: late ? width - 1 : fix(x), y: bottom + 21, 'text-anchor': late ? 'end' : 'middle' }, last ? `${number(value, farPlaces)} ${unit}` : number(value, farPlaces)),
    );
  }

  // The ground, and everything under it.
  const ground = stops.map(({ ground: level }, i) => `${i ? 'L' : 'M'}${fix(xs[i] as number)} ${fix(yOf(level))}`).join('');
  svg.append(s('path', { class: 'earth', d: `${ground}V${bottom}H${fix(xs[0] as number)}z` }));
  let pipes = '';
  let controls = '';
  reaches.forEach(({ kind, inInvert, outInvert, height: tall }, i) => {
    const [x1, x2] = [fix(xs[i] as number), fix(xs[i + 1] as number)];
    if (kind === 'conduit') pipes += `M${x1} ${fix(yOf(inInvert))}L${x2} ${fix(yOf(outInvert))}L${x2} ${fix(yOf(outInvert + tall))}L${x1} ${fix(yOf(inInvert + tall))}z`;
    else controls += `M${x1} ${fix(yOf(inInvert))}L${x2} ${fix(yOf(outInvert))}`;
  });
  const wide = (i: number): number => ((stops[i] as Route['stops'][number]).type === 'storage' ? POND : SHAFT);
  const shaftOf = (i: number, top: number): string => {
    const { invert } = stops[i] as Route['stops'][number];
    return `M${fix((xs[i] as number) - wide(i) / 2)} ${fix(yOf(invert))}h${wide(i)}V${fix(yOf(top))}h${-wide(i)}z`;
  };
  // An outfall is the open end of a pipe.
  const shafted = stops.map(({ type, ground: level, invert }) => type !== 'outfall' && level > invert);
  svg.append(
    s('path', { class: 'pipe', d: pipes }),
    s('path', { class: 'control', d: controls }),
    s('path', { class: 'shaft', d: stops.map(({ ground: level }, i) => (shafted[i] ? shaftOf(i, level) : '')).join('') }),
  );
  const [inPipes, inShafts, line, spills] = [s('path', { class: 'water', d: '' }), s('path', { class: 'water', d: '' }), s('path', { class: 'line is-water', d: '' }), s('path', { class: 'spill', d: '' })];
  // The walls again, over the water, and the ground over everything that reaches it.
  svg.append(inPipes, inShafts, s('path', { class: 'wall', d: pipes }), s('path', { class: 'ground', d: ground }));
  if (chosen >= 0 && shafted[chosen]) svg.append(s('path', { class: 'shaft is-chosen', d: shaftOf(chosen, (stops[chosen] as Route['stops'][number]).ground) }));

  const through = (levels: ArrayLike<number>): string => {
    let d = '';
    let pen = false;
    stops.forEach((_, i) => {
      const level = levels[i] as number;
      if (!Number.isFinite(level)) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${fix(xs[i] as number)} ${fix(yOf(level))}`;
      pen = true;
    });
    return d;
  };
  if (before) svg.append(s('path', { class: 'line is-second is-before', d: through(before) }));
  svg.append(s('path', { class: 'line is-second', d: through(highest) }), line, spills);

  // Names: the selected one, the two ends and where water came out first; the others where there is room left.
  const order = [...new Set([chosen, 0, stops.length - 1, ...wet, ...stops.keys()])].filter((i) => i >= 0 && i < stops.length);
  const taken: [number, number][] = [];
  for (const i of order) {
    const { id } = stops[i] as Route['stops'][number];
    const half = (id.length * LETTER) / 2;
    const x = Math.min(Math.max(xs[i] as number, half + 2), width - half - 2);
    if (taken.some(([from, to]) => x - half < to + 8 && x + half > from - 8)) continue;
    taken.push([x - half, x + half]);
    svg.append(s('text', { class: i === chosen ? 'stop-name is-chosen' : 'stop-name', x: fix(x), y: fix(yOf(tops[i] as number) - 9), 'text-anchor': 'middle' }, id));
  }
  const cursor = s('path', { class: 'cursor', d: '' });
  svg.append(cursor);

  return {
    svg,
    stretch: ((bottom - TOP) / (ceiling - floor)) / (inner / Math.max(route.length, 1e-9)),
    stopAt: (clientX) => {
      const box = svg.getBoundingClientRect();
      const x = ((clientX - box.left) / Math.max(box.width, 1)) * width;
      return xs.reduce((best, at, i) => (Math.abs(at - x) < Math.abs((xs[best] as number) - x) ? i : best), 0);
    },
    point: (stop) => {
      cursor.setAttribute('d', stop < 0 || stop >= stops.length ? '' : `M${fix(xs[stop] as number)} ${TOP - 20}V${bottom}`);
    },
    fill: (heads, flooding) => {
      let [filled, stood, level, out] = ['', '', '', ''];
      reaches.forEach((reach, i) => {
        if (reach.kind !== 'conduit') return;
        const [headIn, headOut] = [heads[i] as number, heads[i + 1] as number];
        if (!(headIn > reach.inInvert) && !(headOut > reach.outInvert)) return;
        const [x1, x2] = [fix(xs[i] as number), fix(xs[i + 1] as number)];
        const { up, down } = inPipe(reach, headIn, headOut);
        filled += `M${x1} ${fix(yOf(reach.inInvert))}L${x2} ${fix(yOf(reach.outInvert))}L${x2} ${fix(yOf(down))}L${x1} ${fix(yOf(up))}z`;
        // Over the top of a full pipe this is the pressure in it.
        level += `M${x1} ${fix(yOf(Math.max(headIn, reach.inInvert)))}L${x2} ${fix(yOf(Math.max(headOut, reach.outInvert)))}`;
      });
      stops.forEach(({ invert, ground: top }, i) => {
        const head = heads[i] as number;
        if (shafted[i] && head > invert) stood += shaftOf(i, Math.min(head, top));
        if ((flooding[i] as number) > 0) out += `M${fix((xs[i] as number) - 6)} ${fix(yOf(top))}a6 6 0 1 0 12 0a6 6 0 1 0 -12 0z`;
      });
      inPipes.setAttribute('d', filled);
      inShafts.setAttribute('d', stood);
      line.setAttribute('d', level);
      spills.setAttribute('d', out);
    },
  };
}
