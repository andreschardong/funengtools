// The rain gauge: a depth as water in a measuring tube, next to the station's own return-period marks.
import { s } from './dom';
import { makeDraggable } from './drag';
import { toReduced } from './gumbel';
import { PERIODS } from './idf';
import type { DepthCurve } from './idf';
import { numeral } from './numbers';
import { CLASSES } from './rarity';
import { millimetres, typedDepth } from './words';

// Everything is in the units of the drawing, which is about as wide as a phone, so the text stays readable there.
const WIDTH = 348;
const HEIGHT = 548;
const TUBE = { left: 92, right: 184, rim: 34, foot: 520 };
const ZERO = 508;
const FULL = 74;
const STRIP = { left: 193, right: 203 };
const LABEL_X = 222;
const LABEL_GAP = 19;

/** The scale runs a little past the 200-year mark, so a storm beyond it still shows before the gauge overflows. */
const HEADROOM = 1.08;

/** A round step that puts at most nine labels on the scale. */
export function tickStep(top: number): number {
  return [1, 2, 5, 10, 20, 25, 50, 100, 200, 250].find((step) => top / step <= 9) ?? 500;
}

/** A round top for a scale that says nothing about how rare the depth is. */
export function plainTop(depth: number): number {
  return [5, 10, 15, 20, 30, 40, 60, 80, 100, 150, 200, 300, 400].find((top) => depth <= top * 0.92) ?? 500;
}

/** How finely dragging moves the water: about one part in a hundred of the scale. */
export function dragStep(top: number): number {
  if (top <= 25) return 0.1;
  return top <= 60 ? 0.5 : 1;
}

/**
 * Moves labels apart so that no two are closer than `gap`, each as little as possible.
 * Positions come in descending order, as the marks do from the bottom of the tube to its top.
 */
export function spread(positions: readonly number[], gap: number): number[] {
  // Labels that touch form a block, and each block is centred on the average of where its labels want to be.
  const blocks: { count: number; sum: number }[] = [];
  const middle = ({ count, sum }: { count: number; sum: number }): number => sum / count;
  positions.forEach((position) => {
    blocks.push({ count: 1, sum: position });
    while (blocks.length > 1) {
      const last = blocks[blocks.length - 1] as { count: number; sum: number };
      const previous = blocks[blocks.length - 2] as { count: number; sum: number };
      if (middle(previous) - middle(last) >= (gap * (previous.count + last.count)) / 2) break;
      blocks.splice(-2, 2, { count: previous.count + last.count, sum: previous.sum + last.sum });
    }
  });
  return blocks.flatMap((block) => Array.from({ length: block.count }, (_, i) => middle(block) + gap * ((block.count - 1) / 2 - i)));
}

export interface Gauge {
  /** Without a curve the gauge is empty and unmarked; without a depth it is empty. The scale is redrawn only for another curve object. */
  update: (curve: DepthCurve | null, depth: number | null) => void;
  /** Shows a depth and what a typical year brings, on a plain scale that gives nothing else away. */
  ask: (curve: DepthCurve, depth: number) => void;
}

/** With `onDepth` the water can be dragged. */
export function createGauge(container: Element, onDepth?: (mm: number) => void): Gauge {
  const ticks = s('g', { class: 'gauge-ticks' });
  const strip = s('g');
  const marks = s('g', { class: 'gauge-marks' });
  const water = s(
    'g',
    { class: 'gauge-water' },
    s('rect', { x: TUBE.left, y: 0, width: TUBE.right - TUBE.left, height: HEIGHT }),
    s('path', { class: 'gauge-surface', d: `M${TUBE.left} 0q23 5 46 0t46 0` }),
  );
  const spill = s(
    'g',
    { class: 'gauge-spill' },
    // Heaped over the rim, then clinging to the glass on its way down, clear of the numbers and the colour strip.
    s('path', { d: `M${TUBE.left - 18} 24q64 -26 128 0l-14 19v106q-3.5 7 -7 0V40H${TUBE.left}v146q-3.5 7 -7 0V43z` }),
    s('path', { d: `M${TUBE.left - 3.5} 204q6 10 0 14q-6 -4 0 -14zM${TUBE.right + 3.5} 167q6 10 0 14q-6 -4 0 -14z` }),
  );
  const reading = s('text', { x: 40, y: 5, lengthAdjust: 'spacingAndGlyphs' });
  const tag = s('path', { class: 'gauge-tag', d: 'M2 -16h72q4 0 6 3l10 13l-10 13q-2 3 -6 3h-72q-6 0 -6 -6v-20q0 -6 6 -6z' });
  const flag = s(
    'g',
    { class: 'gauge-flag' },
    s('rect', { class: 'gauge-grab', x: -6, y: -24, width: TUBE.left + 6, height: 48 }),
    s('path', { class: 'gauge-level', d: `M${TUBE.left} 0H${STRIP.right + 4}` }),
    tag,
    reading,
  );
  const shape = `M${TUBE.left - 16} 22l16 18V${TUBE.foot}H${TUBE.right}V40l16 -18`;
  const glass = s('path', { class: 'gauge-glass', d: `${shape}z` });
  const svg = s(
    'svg',
    { class: 'drawing', viewBox: `0 0 ${WIDTH} ${HEIGHT}`, role: 'img' },
    s('defs', null, s('clipPath', { id: 'inside-tube' }, s('path', {
      d: `M${TUBE.left} ${TUBE.rim - 20}H${TUBE.right}V${TUBE.foot - 8}q0 8 -8 8H${TUBE.left + 8}q-8 0 -8 -8z`,
    }))),
    glass,
    s('g', { 'clip-path': 'url(#inside-tube)' }, water),
    spill,
    s('path', { class: 'gauge-outline', d: shape }),
    s('path', { class: 'gauge-foot', d: `M${TUBE.left - 14} ${TUBE.foot}h120q5 0 5 5v9h-130v-9q0 -5 5 -5z` }),
    ticks,
    strip,
    marks,
    flag,
  );
  container.replaceChildren(svg);

  let top = 100;
  let listed = '';
  const yOf = (depth: number): number => ZERO - (depth / top) * (ZERO - FULL);

  function drawTicks(): void {
    const step = tickStep(top);
    ticks.replaceChildren();
    for (let depth = 0; depth <= top; depth += step) {
      const y = yOf(depth);
      ticks.append(s('g', { 'data-y': y }, s('path', { d: `M${TUBE.left - 9} ${y}h9` }), s('text', { x: TUBE.left - 14, y: y + 5 }, numeral(depth))));
      const half = yOf(depth + step / 2);
      if (depth + step / 2 <= top) ticks.append(s('path', { d: `M${TUBE.left - 5} ${half}h5` }));
    }
  }

  function drawScale(curve: DepthCurve): void {
    const depths = PERIODS.map((years) => curve.depth(toReduced(years)));
    top = (depths[depths.length - 1] as number) * HEADROOM;
    drawTicks();

    const edges = CLASSES.map(({ from }) => (from === 0 ? 0 : curve.depth(toReduced(from))));
    strip.replaceChildren(...edges.map((edge, i) => {
      const bottom = yOf(edge) - (i === 0 ? 0 : 1);
      const end = yOf(edges[i + 1] ?? top) + (i === edges.length - 1 ? 0 : 1);
      return s('rect', {
        class: `rarity-${i}`, x: STRIP.left, y: end, width: STRIP.right - STRIP.left, height: Math.max(0, bottom - end),
      });
    }));

    const wanted = depths.map(yOf);
    const placed = spread(wanted, LABEL_GAP);
    marks.replaceChildren(...PERIODS.map((years, i) => s(
      'g',
      null,
      s('path', { d: `M${STRIP.right + 3} ${wanted[i]}h4L${LABEL_X - 5} ${placed[i]}` }),
      s('text', { x: LABEL_X, y: (placed[i] as number) + 5 }, s('tspan', { class: 'gauge-years' }, `${years}-year`), ` ${millimetres(depths[i] as number)}`),
    )));
    listed = `Marks: ${PERIODS.map((years, i) => `${years}-year at ${millimetres(depths[i] as number)}`).join(', ')}.`;
  }

  /** The 2-year depth alone: half of all years bring more in their heaviest hours, and half bring less. */
  function drawTypical(curve: DepthCurve, depth: number): void {
    const typical = curve.depth(toReduced(2));
    top = plainTop(Math.max(typical, depth));
    drawTicks();
    strip.replaceChildren();
    const y = yOf(typical);
    marks.replaceChildren(s(
      'g',
      null,
      s('path', { d: `M${TUBE.right + 3} ${y}H${LABEL_X - 5}` }),
      s('text', { x: LABEL_X, y: y + 5 }, s('tspan', { class: 'gauge-years' }, 'Typical year')),
      s('text', { x: LABEL_X, y: y + 5 + LABEL_GAP }, millimetres(typical)),
    ));
    listed = `A typical year’s mark is at ${millimetres(typical)}.`;
  }

  const describe = (curve: DepthCurve | null, depth: number | null): string => (curve
    ? `Rain gauge ${depth === null ? 'with no water' : `filled to ${typedDepth(depth)}`}. ${listed}`
    : 'An empty rain gauge.');

  const depthAt = (y: number): number => {
    const step = dragStep(top);
    const depth = ((ZERO - y) / (ZERO - FULL)) * top;
    return Number((Math.round(Math.min(Math.max(depth, step), top * 1.04) / step) * step).toFixed(1));
  };
  if (onDepth) {
    makeDraggable(svg, {
      handle: flag, tag, taps: [glass, water], onMove: (y) => onDepth(depthAt(y)),
    });
  } else svg.classList.add('is-fixed');

  function pour(curve: DepthCurve | null, depth: number | null): void {
    svg.classList.toggle('is-unmarked', curve === null);
    const filled = curve !== null && depth !== null;
    const over = filled && depth > top;
    svg.classList.toggle('is-empty', !filled);
    svg.classList.toggle('is-over', over);
    svg.setAttribute('aria-label', describe(curve, depth));
    const level = !filled ? HEIGHT : over ? TUBE.rim - 8 : yOf(depth);
    water.style.transform = `translateY(${level}px)`;
    if (!filled) return;
    // Past the rim the flag sits above it, pointing at the overflow.
    const flagY = over ? 4 : level;
    flag.style.transform = `translateY(${flagY}px)`;
    reading.textContent = typedDepth(depth);
    // Squeeze a long number into the flag: "1,234.5 mm".
    if (reading.textContent.length > 7) reading.setAttribute('textLength', '70');
    else reading.removeAttribute('textLength');
    // A scale number behind the flag would only be half visible.
    for (const tick of ticks.querySelectorAll<SVGGElement>('g')) {
      tick.classList.toggle('is-covered', Math.abs(Number(tick.dataset['y']) - flagY) < 24);
    }
  }

  let drawn: DepthCurve | null = null;
  return {
    update(curve, depth) {
      if (curve && curve !== drawn) drawScale(curve);
      drawn = curve;
      pour(curve, depth);
    },
    ask(curve, depth) {
      drawTypical(curve, depth);
      drawn = null;
      pour(curve, depth);
    },
  };
}
