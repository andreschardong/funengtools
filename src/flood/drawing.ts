// The drawing: a street cut across at the curb, true to scale, with the storm's water on it and the pipe underneath.
import { s } from '../shared/dom';
import {
  DUCK_ABOVE, DUCK_BELOW, DUCK_MM, duck,
} from '../shared/duck';
import type { Fill } from '../shared/manning';
import { flowName, percent, sizeName } from '../shared/words';
import type { Outcome } from './outcome';
import { SIZES } from './state';
import { DEEPEST, STREET } from './street';
import { depthName } from './words';

// In the units of the drawing, which is about as wide as a phone. Above the ground, one unit is 3 mm.
const WIDTH = 348;
const HEIGHT = 466;
const METRE = 1000 / 3;
/** Where the road meets the curb. Depths are measured from here. */
const GUTTER = { x: 92, y: 226 };
const CURB_TOP = GUTTER.y - STREET.curb * METRE;
const roadAt = (x: number): number => GUTTER.y - (x - GUTTER.x) * STREET.crossSlope;
const ASPHALT = 20;
const GROUND = 438;
/** The rain starts here, under what the drawing says. */
const SKY = 48;
/** The way down to the pipe, under its grate. */
const DRAIN = { x: 146, half: 15 };
const PIPE = { x: DRAIN.x, y: 356, wall: 9 };
const DUCK_X = 192;
const BOOTS_X = 214;

/** The pipe is not to the scale of the street. Bigger ones are drawn bigger, but less so than they are. */
const radiusFor = (size: number): number => 44 + 26 * (Math.log(size / SIZES[0]) / Math.log((SIZES.at(-1) as number) / SIZES[0]));

export interface Moment {
  outcome: Outcome;
  /** The water in the pipe, or null when it is full. */
  inPipe: Pick<Fill, 'level'> | null;
  /** The minute of the storm while it is played, or null for its worst moment. */
  minute: number | null;
}

const NOTHING: Moment = { outcome: { piped: 0, street: 0, water: null }, inPipe: { level: 0 }, minute: null };

export interface StreetDrawing {
  /** Draws a moment over a pipe with this inside diameter in mm. Without one the street is dry and the pipe empty. */
  update: (size: number, moment: Moment | null) => void;
  /** While the rain falls the water follows every frame, without a transition of its own. */
  rain: (falling: boolean) => void;
}

/** A rubber boot, 30 cm tall and 28 cm long, with its heel at 0, 0. */
const boot = (kind: string): SVGGElement => s(
  'g',
  { class: `boot ${kind}` },
  s('path', { class: 'boot-body', d: 'M9 -100H50C49 -78 51 -60 56 -47C64 -38 86 -36 92 -19V-6H4V-24C9 -42 10 -70 9 -100Z' }),
  s('path', { class: 'boot-band', d: 'M9 -100H50V-90H9.5Z' }),
  s('path', { class: 'boot-sole', d: 'M3 -8H93V0H57L53 -4H34L30 0H3Z' }),
);

/** The gauge that hydrologists read water levels on: a board with a mark every centimetre and a number every ten. */
function staffGauge(): SVGGElement {
  const top = GUTTER.y - (DEEPEST * METRE + 6);
  const marks = Array.from({ length: DEEPEST * 100 }, (_, i) => i + 1)
    .map((cm) => `M0 ${(GUTTER.y - (cm / 100) * METRE).toFixed(2)}h${cm % 10 === 0 ? 17 : cm % 5 === 0 ? 11 : 6}`);
  return s(
    'g',
    { transform: `translate(${GUTTER.x + 4} 0)` },
    s('rect', { class: 'staff-board', y: top, width: 17, height: GUTTER.y - top }),
    s('path', { class: 'staff-marks', d: marks.join('') }),
  );
}

/** Its numbers, in front of the water. */
const staffNumbers = (): SVGGElement => s('g', { class: 'staff-numbers' }, ...[10, 20, 30, 40, 50].map((cm) => s('text', { x: GUTTER.x + 25, y: GUTTER.y - (cm / 100) * METRE + 5 }, String(cm))));

/** Streaks spread evenly but not in rows. Sheets of them, one above the other, let the rain fall without an end. */
function rainfall(): SVGGElement {
  const streaks = Array.from({ length: 30 }, (_, i) => {
    // The steps of a sequence that never lines up: the two irrational numbers that fill a square most evenly.
    const [x, y] = [((i * 0.7549) % 1) * WIDTH, ((i * 0.5698) % 1) * 240];
    // While the rain stands still, none of it is behind the gauge's numbers or cut off by the top of the sky.
    if (x > GUTTER.x + 18 && x < GUTTER.x + 52) return '';
    return `M${Math.round(x)} ${Math.round(y > SKY - 16 && y < SKY ? y - 16 : y)}l-3 15`;
  }).join('');
  return s('g', { class: 'rain' }, ...[[0, 0], [40, -240], [WIDTH, 0], [WIDTH + 40, -240]].map(([x, y]) => s('path', { d: streaks, transform: `translate(${x} ${y})` })));
}

export function createStreetDrawing(container: Element): StreetDrawing {
  const wave = `M-60 0${'q15 4 30 0t30 0'.repeat(8)}`;
  const water = s('g', { class: 'street-water' }, s('rect', { x: 0, y: 0, width: WIDTH, height: HEIGHT }));
  const front = s('g', { class: 'street-water street-front' }, s('rect', { x: 0, y: 0, width: WIDTH, height: HEIGHT }), s('path', { d: wave }));
  const toy = duck();
  const inside = s('circle', { cx: PIPE.x, cy: PIPE.y });
  const [air, wall] = [s('circle', { class: 'drain-air', cx: PIPE.x, cy: PIPE.y }), s('circle', { class: 'drain-wall', cx: PIPE.x, cy: PIPE.y })];
  const [inner, outer] = [s('circle', { class: 'drain-line', cx: PIPE.x, cy: PIPE.y }), s('circle', { class: 'drain-line', cx: PIPE.x, cy: PIPE.y })];
  const pipeWater = s('rect', { class: 'drain-water', x: 0, y: 0, width: WIDTH, height: HEIGHT });
  const shaft = s('rect', { class: 'drain-air', x: DRAIN.x - DRAIN.half, y: roadAt(DRAIN.x), width: 2 * DRAIN.half });
  const stream = s('rect', { class: 'drain-water', y: roadAt(DRAIN.x) });
  const sides = s('path', { class: 'drain-line' });
  const reading = s('text', { class: 'street-reading', x: WIDTH / 2, y: 17 });
  const amount = s('text', { class: 'street-amount', x: WIDTH / 2, y: 40 });
  const labels = [0, 1, 2].map((i) => s('text', { class: i ? 'street-label' : 'street-label is-first', y: PIPE.y - 16 + 21 * i }));

  const right = roadAt(WIDTH);
  const bars = Array.from({ length: 6 }, (_, i) => `M${DRAIN.x - DRAIN.half + 2.5 + i * 5} ${roadAt(DRAIN.x) - 1}v7`).join('');
  const zigzag = (y: number): string => `M0 ${y}H${WIDTH / 2 + 62}l7 -9l12 18l7 -9H${WIDTH}`;
  const blades = Array.from({ length: 8 }, (_, i) => `M${2 + i * 5.4} ${CURB_TOP}l${i % 2 ? 1.5 : -1.5} -${5 + ((i * 3) % 4)}`).join('');
  const svg = s(
    'svg',
    { class: 'drawing street', viewBox: `0 0 ${WIDTH} ${HEIGHT}`, role: 'img' },
    s('defs', null, s('clipPath', { id: 'inside-drain' }, inside), s('clipPath', { id: 'above-ground' }, s('rect', { x: 0, y: SKY, width: WIDTH, height: GUTTER.y + ASPHALT - SKY }))),
    s('g', { 'clip-path': 'url(#above-ground)' }, rainfall(), water),
    staffGauge(),
    s('g', { transform: `translate(${BOOTS_X + 27} ${roadAt(BOOTS_X + 70)})` }, boot('is-behind')),
    s('g', { transform: `translate(${BOOTS_X} ${roadAt(BOOTS_X + 45)})` }, boot('is-near')),
    toy,
    s('g', { 'clip-path': 'url(#above-ground)' }, front),
    staffNumbers(),
    s('path', { class: 'soil', d: `M0 ${CURB_TOP}H${GUTTER.x - 4}L${GUTTER.x} ${GUTTER.y}L${WIDTH} ${right}V${GROUND}H0Z` }),
    s('path', { class: 'curb', d: `M${GUTTER.x - 50} ${CURB_TOP}h46q3 0 3.4 4L${GUTTER.x} ${GUTTER.y}V${GUTTER.y + ASPHALT}h-50z` }),
    s('path', { class: 'asphalt', d: `M${GUTTER.x} ${GUTTER.y}L${WIDTH} ${right}v${ASPHALT}L${GUTTER.x} ${GUTTER.y + ASPHALT}Z` }),
    s('path', { class: 'grass', d: `M0 ${CURB_TOP}H${GUTTER.x - 50}${blades}` }),
    shaft,
    stream,
    sides,
    s('path', { class: 'grate', d: bars }),
    s('path', { class: 'break-gap', d: `${zigzag(272)}V281H${WIDTH / 2 + 88}l-7 9l-12 -18l-7 9H0Z` }),
    s('path', { class: 'break-line', d: `${zigzag(272)}${zigzag(281)}` }),
    wall,
    air,
    s('g', { 'clip-path': 'url(#inside-drain)' }, pipeWater),
    inner,
    outer,
    reading,
    amount,
    ...labels,
    s('text', { class: 'street-caption', x: WIDTH / 2, y: HEIGHT - 5 }, 'The duck is 10\u00a0cm long, the boots 30\u00a0cm tall.'),
  );
  container.replaceChildren(svg);

  return {
    rain(falling) {
      svg.classList.toggle('is-raining', falling);
    },
    update(size, moment) {
      svg.classList.toggle('is-empty', !moment);
      const { outcome: { piped, street, water: onStreet }, inPipe, minute } = moment ?? NOTHING;
      const depth = onStreet?.depth ?? (street > 0 ? DEEPEST : 0);
      const level = GUTTER.y - depth * METRE;
      // A dry street keeps its water out of sight, under the road.
      for (const part of [water, front]) part.style.transform = `translateY(${street > 0 ? level : GUTTER.y + 6}px)`;
      const duckScale = (DUCK_MM / 1000) * METRE * 0.01;
      const afloat = Math.min(level, roadAt(DUCK_X) - DUCK_BELOW * duckScale);
      toy.style.transform = `translate(${DUCK_X}px, ${Math.max(afloat, SKY + DUCK_ABOVE * duckScale)}px) scale(${duckScale})`;

      const radius = radiusFor(size);
      for (const circle of [inside, air, inner]) circle.setAttribute('r', String(radius));
      wall.setAttribute('r', String(radius + PIPE.wall / 2));
      wall.setAttribute('stroke-width', String(PIPE.wall));
      outer.setAttribute('r', String(radius + PIPE.wall));
      const surface = PIPE.y + radius - (inPipe ? inPipe.level : 1) * 2 * radius;
      pipeWater.style.transform = `translateY(${surface}px)`;
      // The way down meets the pipe where the circle is as wide as it is.
      const [top, foot] = [roadAt(DRAIN.x), PIPE.y - Math.sqrt((radius + PIPE.wall) ** 2 - DRAIN.half ** 2)];
      shaft.setAttribute('height', String(PIPE.y - radius + 4 - top));
      sides.setAttribute('d', `M${DRAIN.x - DRAIN.half} ${top}V${foot}M${DRAIN.x + DRAIN.half} ${top}V${foot}`);
      // The water falls down as a stream, thicker with the flow, until there is more of it than the pipe takes.
      const half = street > 0 ? DRAIN.half : DRAIN.half * 0.75 * Math.min(1, inPipe?.level ?? 0);
      stream.setAttribute('x', String(DRAIN.x - half));
      stream.setAttribute('width', String(2 * half));
      stream.setAttribute('height', String(Math.max(0, (street > 0 ? PIPE.y - radius + 4 : PIPE.y) - top)));

      if (!moment) {
        for (const text of [reading, amount, ...labels]) text.textContent = '';
        svg.setAttribute('aria-label', 'A dry street, cut across at the curb.');
        return;
      }
      const deep = onStreet ? depthName(depth) : `over ${DEEPEST * 100}\u00a0cm`;
      const now = street > 0 ? `${deep} deep` : 'The street is dry';
      reading.textContent = minute === null ? now : `Minute ${minute}: ${street > 0 ? deep : 'dry'}`;
      amount.textContent = street > 0 ? `${flowName(street)} on the street` : '';
      const full = inPipe === null || street > 0;
      const texts = [`${sizeName(size)} pipe`, piped > 0 ? flowName(piped) : 'empty', full ? 'full' : piped > 0 ? `${percent(inPipe.level)} full` : ''];
      const middle = (PIPE.x + radius + PIPE.wall + WIDTH) / 2 + 2;
      labels.forEach((label, i) => {
        label.setAttribute('x', String(middle));
        label.textContent = texts[i] ?? '';
      });
      svg.setAttribute('aria-label', `A street cut across at the curb, next to rubber boots and a duck for scale. ${street > 0 ? `The water is ${deep} deep at the curb` : 'The street is dry'}, and the ${sizeName(size)} pipe under it is ${full ? 'full' : `${percent(inPipe.level)} full`}.`);
    },
  };
}
