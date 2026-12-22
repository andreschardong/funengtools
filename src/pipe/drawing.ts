// The drawing: the pipe cut across, with the water in it and a rubber duck for scale.
import { s } from '../shared/dom';
import { makeDraggable } from '../shared/drag';
import { percent } from '../shared/words';
import { FULL_LEVEL } from './manning';
import type { Fill } from './manning';
import { sizeName } from './words';

// In the units of the drawing, which is about as wide as a phone.
const WIDTH = 348;
const HEIGHT = 436;
const CENTRE = { x: WIDTH / 2, y: 196 };
const WALL = 11;

/** A bath duck is about this long, in mm. It is drawn 100 units long, from tail to beak, floating at 0. */
const DUCK_MM = 100;
/** From the water up to the top of its head, and down to its bottom. */
const DUCK_ABOVE = 66;
const DUCK_BELOW = 15;

/** Bigger pipes are drawn bigger, but much less so than they are: 24 times the size is not even half as wide again. */
export const radiusFor = (size: number): number => 104 + 38 * (Math.log(size / 150) / Math.log(24));

export interface View {
  /** Inside diameter in mm. */
  size: number;
  material: string;
  /** The water in the pipe, or null when there is too much of it. */
  water: Fill | null;
  /** The size that would be big enough, drawn around a pipe that is too small. */
  needed: number | null;
}

export interface PipeDrawing {
  /** Without a view the pipe is empty. */
  update: (view: View | null) => void;
}

function duck(): SVGGElement {
  return s(
    'g',
    { class: 'duck' },
    s('path', { class: 'duck-body', d: 'M-48 -31C-50 -4 -34 15 0 15C32 15 45 0 43 -16C42 -24 38 -29 33 -32C10 -22 -8 -30 -22 -25C-32 -22 -40 -25 -48 -31Z' }),
    s('circle', { class: 'duck-body', cx: 21, cy: -45, r: 20 }),
    // Covers the line between the head and the body.
    s('path', { class: 'duck-neck', d: 'M7 -34L33 -31L30 -22L4 -22Z' }),
    s('path', { class: 'duck-beak', d: 'M39 -50Q50 -49 52 -43Q46 -37 37 -39Z' }),
    s('circle', { class: 'duck-eye', cx: 28, cy: -50, r: 3 }),
    s('path', { class: 'duck-wing', d: 'M-22 -12C-16 4 8 5 14 -10' }),
  );
}

export function createPipeDrawing(container: Element, onLevel: (level: number) => void): PipeDrawing {
  const inside = s('circle', { cx: CENTRE.x, cy: CENTRE.y });
  const air = s('circle', { class: 'pipe-air', cx: CENTRE.x, cy: CENTRE.y });
  const wall = s('g', { class: 'pipe-wall' });
  const needed = s('circle', { class: 'pipe-needed', cx: CENTRE.x, cy: CENTRE.y });
  const surface = `M${CENTRE.x - 160} 0${'q20 5 40 0t40 0'.repeat(4)}`;
  const water = s('g', { class: 'pipe-water' }, s('rect', { x: 0, y: 0, width: WIDTH, height: HEIGHT }));
  const front = s('g', { class: 'pipe-front' }, s('rect', { x: 0, y: 0, width: WIDTH, height: HEIGHT }), s('path', { d: surface }));
  const toy = duck();
  const tag = s('path', { class: 'pipe-tag', d: 'M2 0l13 -9h13q4 0 4 4v10q0 4 -4 4h-13z' });
  const handle = s('g', { class: 'pipe-handle' }, s('rect', { class: 'pipe-grab', x: -8, y: -24, width: 60, height: 48 }), tag);
  const reading = s('text', { class: 'pipe-reading', x: CENTRE.x, y: 16 });
  const across = s('g', { class: 'pipe-across' });
  const svg = s(
    'svg',
    { class: 'drawing pipe', viewBox: `0 0 ${WIDTH} ${HEIGHT}`, role: 'img' },
    s('defs', null, s('clipPath', { id: 'inside-pipe' }, inside)),
    wall,
    air,
    s('g', { 'clip-path': 'url(#inside-pipe)' }, water, toy, front),
    needed,
    handle,
    reading,
    across,
    s('text', { class: 'pipe-caption', x: CENTRE.x, y: HEIGHT - 6 }, 'The duck is 10\u00a0cm long.'),
  );
  container.replaceChildren(svg);

  let radius = 0;
  makeDraggable(svg, {
    handle,
    tag,
    taps: [air, water, front],
    // Above this level the pipe carries no more, so that is as far as the water goes.
    onMove: (y) => onLevel(Math.min(FULL_LEVEL, Math.max(0.04, (CENTRE.y + radius - y) / (2 * radius)))),
  });

  function drawPipe(material: string): void {
    for (const circle of [inside, air]) circle.setAttribute('r', String(radius));
    const steel = material !== 'smooth';
    const ring = (r: number, attrs: Record<string, string | number>): SVGCircleElement => s('circle', { cx: CENTRE.x, cy: CENTRE.y, r, ...attrs });
    const outer = steel ? WALL - 2 : WALL;
    wall.replaceChildren(
      ring(radius + outer / 2, { class: 'pipe-thick', 'stroke-width': outer }),
      // Seen from its end, a corrugated pipe is a set of rings.
      ...(steel ? [3, 6].map((r) => ring(radius + r, { class: 'pipe-fold' })) : []),
      ring(radius, { class: 'pipe-line' }),
      ring(radius + outer, { class: 'pipe-line' }),
    );
    if (material !== 'paved') return;
    // The paving covers the lowest quarter of the wall.
    const [x, y] = [radius * Math.SQRT1_2, CENTRE.y + radius * Math.SQRT1_2];
    wall.append(s('path', { class: 'pipe-paving', d: `M${CENTRE.x - x} ${y}A${radius} ${radius} 0 0 0 ${CENTRE.x + x} ${y}` }));
  }

  return {
    update(view) {
      svg.classList.toggle('is-empty', !view);
      if (!view) {
        reading.textContent = '';
        svg.setAttribute('aria-label', 'An empty pipe.');
        return;
      }
      const {
        size, material, water: fill, needed: wanted,
      } = view;
      // A pipe that is too small is drawn inside the outline of the one that is needed, both to scale.
      const outline = !fill && wanted !== null ? radiusFor(wanted) : 0;
      radius = outline && wanted !== null ? outline * (size / wanted) : radiusFor(size);
      drawPipe(material);
      needed.setAttribute('r', String(outline));
      needed.classList.toggle('is-shown', outline > 0);

      const scale = (2 * radius) / size;
      const [top, bottom] = [CENTRE.y - radius, CENTRE.y + radius];
      const level = fill ? bottom - fill.level * 2 * radius : top - 8;
      const duckScale = (scale * DUCK_MM) / 100;
      // The duck floats, unless the water is too shallow for it or the pipe too low.
      const afloat = Math.max(Math.min(level, bottom - DUCK_BELOW * duckScale), top + DUCK_ABOVE * duckScale);
      for (const part of [water, front]) part.style.transform = `translateY(${level}px)`;
      toy.style.transform = `translate(${CENTRE.x}px, ${afloat}px) scale(${duckScale})`;
      handle.style.transform = `translate(${CENTRE.x + radius + WALL + 3}px, ${fill ? level : top}px)`;
      svg.classList.toggle('is-over', !fill);

      reading.textContent = fill ? `${percent(fill.level)} full` : 'Too much water';
      const y = CENTRE.y + Math.max(radius, outline) + WALL + 24;
      const [left, right] = [CENTRE.x - radius, CENTRE.x + radius];
      const half = sizeName(size).length * 5 + 6;
      // On a pipe that is narrower than its label the arrows point inwards from both sides.
      const arrows = radius > half + 14
        ? `M${left} ${y}H${CENTRE.x - half}M${CENTRE.x + half} ${y}H${right}M${left + 8} ${y - 5}l-8 5l8 5M${right - 8} ${y - 5}l8 5l-8 5`
        : `M${left - 20} ${y}H${left}M${right} ${y}h20M${left - 8} ${y - 5}l8 5l-8 5M${right + 8} ${y - 5}l-8 5l8 5`;
      const labelY = radius > half + 14 ? y + 5.5 : y + 24;
      across.replaceChildren(
        s('path', { d: `${arrows}M${left} ${y - 10}v20M${right} ${y - 10}v20` }),
        s('text', { x: CENTRE.x, y: labelY }, sizeName(size)),
      );
      const outside = outline > 0 && wanted !== null ? ` A dashed circle around it shows the ${sizeName(wanted)} that is needed.` : '';
      svg.setAttribute('aria-label', fill
        ? `A ${sizeName(size)} pipe cut across, ${percent(fill.level)} full of water, with a rubber duck for scale.`
        : `A ${sizeName(size)} pipe cut across, with more water than it can carry.${outside}`);
    },
  };
}
