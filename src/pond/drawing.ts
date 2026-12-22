// The drawing: the water cut across at its outlet, true to scale next to a goose or a car. Below it is the same water from above,
// with an NHL rink over it.
import { s } from '../shared/dom';
import { rainfall } from '../shared/rain';
import {
  clockName, depthName, flowName, rainName, sideName,
} from '../shared/words';
import type { Answer, Held } from './answer';
import { lettingOut } from './history';
import {
  DRY_EDGE, HOLDINGS, LOT_SLOPE,
} from './kinds';
import type { Kind } from './kinds';
import { RINK } from './rink';
import {
  CAR, GOOSE, car, cattails, goose,
} from './scenery';
import { puddleCount } from './words';

// In the units of the drawing, which is about as wide as a phone.
const WIDTH = 348;
const HEIGHT = 484;
/** The rain starts here, under what the drawing says. */
const SKY = 48;
/** The bottom of the water, and the middle of the hole. */
const FLOOR = 244;
/** The end of the soil. */
const GROUND = 286;
/** The face of the wall with the hole in it. */
const WALL = 262;
const PLAN = {
  x: WIDTH / 2, y: 377, width: 340, height: 120,
} as const;

/** The water at one moment. */
export interface Moment {
  /** Its depth as a share of the most it gets, from 0 to 1. */
  share: number;
  /** Litres a second that flow in. */
  inflow: number;
  /** Minutes since the first drop while the storm is played, or null when the drawing shows the water at its highest. */
  minutes: number | null;
}

export interface PondDrawing {
  /** Draws what holds the water back. Without an answer it shows the example's pond, empty. */
  update: (answer: Answer | null) => void;
  /** Lets the water in it rise and fall. */
  fill: (moment: Moment) => void;
  /** While the storm is played the water follows every frame, without a transition of its own. */
  play: (playing: boolean) => void;
  rain: (falling: boolean) => void;
}

/** One way to hold water back, cut across. */
interface Cut {
  /** What is behind the water, in it and in front of it. */
  behind: Node[];
  within: Node[];
  front: Node[];
  /** The outline of what the water can fill. */
  inside: string;
  levelAt: (share: number) => number;
  /** Radius of the hole and half the height of the pipe behind it. */
  radius: number;
  pipe: number;
  /** Where the goose is when it is not afloat, and how big one metre is. */
  goose: { x: number; ground: number; afloat: boolean };
  scale: number;
}

const path = (name: string, d: string): SVGPathElement => s('path', { class: name, d });
const box = (name: string, x: number, y: number, width: number, height: number): SVGRectElement => s('rect', {
  class: name, x, y, width: Math.max(0, width), height: Math.max(0, height),
});

/** Blades of grass along a level line. */
const lawn = (from: number, to: number, y: number): SVGPathElement => path('grass', `M${from} ${y}H${to}${Array.from({ length: Math.floor((to - from) / 6) }, (_, i) => `M${from + 3 + i * 6} ${y}l${i % 2 ? 1.5 : -1.5} -${4 + ((i * 3) % 4)}`).join('')}`);

/** The hole and the pipe behind it. Holes too big for the drawing are drawn as big as it allows. */
function outlet(hole: number, depth: number, scale: number): { radius: number; pipe: number } {
  const radius = Math.max(1.2, Math.min((hole / 2000) * scale, 0.45 * depth * scale, 22));
  return { radius, pipe: Math.max(5, radius * 1.5) };
}

/** A hollow in front of the wall, so that the bottom drains to the last drop. */
const hollow = (radius: number): number => WALL - 2.2 * radius - 8;

/** The board on which people read how deep the water is: metres between its numbers, and between its marks. */
const GAUGES = [[0.2, 0.1], [0.5, 0.1], [1, 0.2], [2, 0.5]] as const;

function staffGauge(x: number, depth: number, scale: number): SVGGElement {
  // The first with room for a number between two others.
  const [numbered, marked] = GAUGES.find(([metres]) => metres * scale > 17) ?? [2, 0.5];
  const top = FLOOR - (depth + 0.12) * scale;
  const upTo = (metres: number): number[] => Array.from({ length: Math.floor((depth + 0.05) / metres) }, (_, i) => (i + 1) * metres);
  const heightOf = (metres: number): string => (FLOOR - metres * scale).toFixed(2);
  return s(
    'g',
    null,
    box('staff-board', x, top, 13, FLOOR - top),
    path('staff-marks', [...upTo(marked).map((metres) => `M${x} ${heightOf(metres)}h6`), ...upTo(numbered).map((metres) => `M${x} ${heightOf(metres)}h13`)].join('')),
    s('g', { class: 'staff-numbers' }, ...upTo(numbered).map((metres) => s('text', { x: x - 4, y: FLOOR - metres * scale + 5 }, metres.toFixed(numbered < 1 ? 1 : 0)))),
  );
}

/** The wall, and the pipe that takes away what the hole lets through. */
function wall(top: number, thickness: number, { radius, pipe }: { radius: number; pipe: number }): Node[] {
  const [right, foot] = [WALL + thickness, FLOOR + pipe + 6];
  return [
    box('pipe-wall', right - 1, FLOOR - pipe - 4, WIDTH - right + 1, 2 * pipe + 8),
    box('pipe-air', right - 1, FLOOR - pipe, WIDTH - right + 1, 2 * pipe),
    path('concrete', `M${WALL} ${top}H${right}V${FLOOR - radius}H${WALL}ZM${WALL} ${FLOOR + radius}H${right}V${foot}H${WALL}Z`),
    box('pipe-air', WALL, FLOOR - radius, thickness, 2 * radius),
  ];
}
const orificePlate = (radius: number): SVGPathElement => path('plate-steel', `M${WALL} ${FLOOR - radius - 9}V${FLOOR - radius}M${WALL} ${FLOOR + radius}v7`);

function pondCut({ room, hole }: Pick<Held, 'room' | 'hole'>): Cut {
  // The goose needs room for its neck when the pond is full, and the cattails for their heads when it's shallow.
  const scale = Math.min(102, (FLOOR - SKY - 6) / (room.depth + 0.72));
  const bank = FLOOR - (room.depth + DRY_EDGE) * scale;
  const thickness = Math.min(20, Math.max(8, 0.2 * scale));
  const { radius, pipe } = outlet(hole, room.depth, scale);
  const [start, right, low] = [hollow(radius), WALL + thickness, FLOOR + radius];
  return {
    behind: [],
    within: [s('g', { transform: `translate(20 ${FLOOR}) scale(${scale / 100})` }, cattails())],
    front: [
      staffGauge(start - 16, room.depth, scale),
      path('soil', `M0 ${FLOOR}H${start}L${start + radius} ${low}H${WALL}V${GROUND}H0ZM${right} ${bank}H${WIDTH}V${GROUND}H${WALL}V${low}H${right}Z`),
      lawn(0, start - 1, FLOOR),
      path('concrete', `M${start - 2} ${FLOOR}h4L${start + radius + 1} ${low}H${WALL}v5H${start + radius - 2}Z`),
      ...wall(bank - 3, thickness, { radius, pipe }),
      lawn(right + 1, WIDTH, bank),
      orificePlate(radius),
    ],
    inside: `M0 ${SKY}H${WALL}V${low}H${start + radius}L${start} ${FLOOR}H0Z`,
    levelAt: (share) => FLOOR - share * room.depth * scale,
    radius,
    pipe,
    goose: { x: 128, ground: FLOOR, afloat: true },
    scale,
  };
}

/** Air over the water in a tank, its walls, and what lies on its roof, in metres. */
const TANK = { air: 0.25, wall: 0.2, cover: 0.6 } as const;

function tankCut({ room, hole }: Pick<Held, 'room' | 'hole'>): Cut {
  const above = TANK.air + TANK.wall + TANK.cover;
  const scale = Math.min(54, (FLOOR - SKY - 6) / (room.depth + above + (CAR.height + GOOSE.above + GOOSE.below) / 100));
  const thickness = Math.max(6, TANK.wall * scale);
  const { radius, pipe } = outlet(hole, room.depth, scale);
  const [start, low] = [hollow(radius), FLOOR + radius];
  const top = FLOOR - (room.depth + above) * scale;
  const [slab, roof] = [top + TANK.cover * scale, FLOOR - (room.depth + TANK.air) * scale];
  const shaft = { left: WALL - 0.95 * scale, right: WALL - 0.25 * scale };
  const carX = (shaft.left - (CAR.length * scale) / 100) / 2;
  return {
    behind: [
      s('g', { transform: `translate(${carX} ${top}) scale(${scale / 100})` }, car()),
      box('soil', 0, top, WIDTH, GROUND - top),
      box('tank-air', 0, roof, WALL, FLOOR - roof),
      box('tank-air', shaft.left, top, shaft.right - shaft.left, roof - top + 1),
      path('tank-air', `M${start} ${FLOOR - 1}L${start + radius} ${low}H${WALL}V${FLOOR - 1}Z`),
    ],
    within: [],
    front: [
      staffGauge(Math.min(start, shaft.left) - 16, room.depth, scale),
      path('asphalt', `M0 ${top}H${shaft.left}v${Math.max(4, 0.12 * scale)}H0ZM${shaft.right} ${top}H${WIDTH}v${Math.max(4, 0.12 * scale)}H${shaft.right}Z`),
      path('concrete', `M0 ${slab}H${shaft.left}V${roof}H0ZM${shaft.right} ${slab}H${WALL + thickness}V${roof}H${shaft.right}Z`),
      path('concrete', `M0 ${FLOOR}H${start}L${start + radius} ${low}H${WALL}v${thickness * 0.8}H${start + radius - 3}L${start - 3} ${FLOOR + thickness}H0Z`),
      ...wall(roof, thickness, { radius, pipe }),
      path('lid', `M${shaft.left - 3} ${top + 1.5}H${shaft.right + 3}`),
      orificePlate(radius),
    ],
    inside: `M0 ${roof}H${WALL}V${low}H${start + radius}L${start} ${FLOOR}H0Z`,
    levelAt: (share) => FLOOR - share * room.depth * scale,
    radius,
    pipe,
    goose: { x: carX + (CAR.roof.x * scale) / 100, ground: top + (CAR.roof.y * scale) / 100, afloat: false },
    scale,
  };
}

/** Metres across a catch basin. */
const BASIN = 0.6;

function lotCut({ room, hole }: Pick<Held, 'room' | 'hole'>): Cut {
  const scale = 54;
  const { below } = HOLDINGS.lot;
  const { radius, pipe } = outlet(hole, below, scale);
  /** The lowest asphalt, at the grate. */
  const low = FLOOR - below * scale;
  const left = WALL - BASIN * scale;
  const asphaltAt = (x: number): number => low - Math.max(left - x, x - WALL, 0) * LOT_SLOPE;
  const [far, near, foot] = [asphaltAt(0), asphaltAt(WIDTH), FLOOR + radius + 5];
  const thickness = 7;
  const bars = Array.from({ length: 6 }, (_, i) => `M${left + 3 + i * 5.3} ${low - 1}v8`).join('');
  const carX = -4;
  const tilt = (Math.atan(LOT_SLOPE) * 180) / Math.PI;
  const ground = asphaltAt(carX);
  return {
    behind: [
      path('soil', `M0 ${far}L${left} ${low}H${WALL}L${WIDTH} ${near}V${GROUND}H0Z`),
      box('tank-air', left, low, WALL - left, foot - low),
    ],
    within: [s('g', { transform: `translate(${carX} ${ground}) rotate(${tilt.toFixed(3)}) scale(${scale / 100})` }, car())],
    front: [
      path('asphalt', `M0 ${far}L${left} ${low}v7L0 ${far + 7}ZM${WALL} ${low}L${WIDTH} ${near}v7L${WALL} ${low + 7}Z`),
      path('concrete', `M${left - thickness} ${low + 7}H${left}V${foot}H${WALL}v6H${left - thickness}Z`),
      ...wall(low + 7, thickness, { radius, pipe }),
      path('grate', bars),
      orificePlate(radius),
    ],
    inside: `M0 ${SKY}H${WIDTH}V${near}L${WALL} ${low}V${foot}H${left}V${low}L0 ${far}Z`,
    // Under the asphalt there is only the catch basin, which a storm fills at once.
    levelAt: (share) => (share > 0 ? low - share * room.depth * scale : FLOOR + radius),
    radius,
    pipe,
    goose: { x: carX + (CAR.roof.x * scale) / 100, ground: ground + (CAR.roof.y * scale) / 100 + 1.5, afloat: false },
    scale,
  };
}

const CUTS: Readonly<Record<Kind, (held: Pick<Held, 'room' | 'hole'>) => Cut>> = { pond: pondCut, tank: tankCut, lot: lotCut };

// ---------------------------------------------------------------- from above
/** The lines of an NHL rink around 0, 0. The ice between the blue lines is 50 feet long, and the goal lines are 11 feet from the ends. */
function rink(scale: number): SVGGElement {
  const [length, width, corner] = [RINK.length * scale, RINK.width * scale, RINK.corner * scale];
  const across = (metres: number, inset = 0): string => `M${metres * scale} ${-width / 2 + inset * scale}v${width - 2 * inset * scale}`;
  return s(
    'g',
    { class: 'rink' },
    path('rink-blue', across(-7.62) + across(7.62)),
    path('rink-red', across(0) + across(-27.1, 1.6) + across(27.1, 1.6)),
    s('circle', { class: 'rink-circle', r: 4.57 * scale }),
    s('rect', {
      class: 'rink-boards', x: -length / 2, y: -width / 2, width: length, height: width, rx: corner,
    }),
  );
}

/** More puddles than this are drawn as one sheet of water. */
const MOST_PUDDLES = 150;

/** The water from above, around 0, 0, and how much room it takes in metres. */
function planOf({ kind, held: { room, footprint } }: { kind: Kind; held: Held }): { length: number; width: number; draw: (scale: number) => Node[] } {
  const rect = (name: string, length: number, width: number, corner = 0): SVGRectElement => s('rect', {
    class: name, x: -length / 2, y: -width / 2, width: length, height: width, rx: corner,
  });
  const { length, width, count } = footprint;
  if (kind === 'tank') return { length, width, draw: (scale) => [rect('plan-tank', length * scale, width * scale)] };
  if (kind === 'pond') {
    const [bottomLength, bottomWidth] = [HOLDINGS.pond.shape.length * room.bottom, room.bottom];
    const edge = 2 * HOLDINGS.pond.shape.slope * DRY_EDGE;
    return {
      length: length + edge,
      width: width + edge,
      draw: (scale) => {
        const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => `M${((x as number) * length * scale) / 2} ${((y as number) * width * scale) / 2}L${((x as number) * bottomLength * scale) / 2} ${((y as number) * bottomWidth * scale) / 2}`);
        return [
          rect('plan-edge', (length + edge) * scale, (width + edge) * scale, 5),
          rect('plan-water', length * scale, width * scale, 2),
          path('plan-line', corners.join('')),
          rect('plan-line', bottomLength * scale, bottomWidth * scale),
        ];
      },
    };
  }
  const puddles = puddleCount(count);
  const columns = Math.min(puddles, Math.max(1, Math.round(Math.sqrt((puddles * PLAN.width) / PLAN.height))));
  const rows = Math.ceil(puddles / columns);
  const all = { length: columns * length, width: rows * width };
  return {
    ...all,
    draw: (scale) => {
      if (puddles > MOST_PUDDLES) return [rect('plan-water', all.length * scale, all.width * scale)];
      return Array.from({ length: puddles }, (_, i) => {
        // The last one holds what is left. A thin gap keeps them apart.
        const share = (i === puddles - 1 ? Math.cbrt(Math.min(1, count - i)) : 1) * 0.96;
        const side = length * scale;
        const [x, y] = [((i % columns) + 0.5) * side - (all.length * scale) / 2, (Math.floor(i / columns) + 0.5) * side - (all.width * scale) / 2];
        const half = (side * share) / 2;
        return s(
          'g',
          { transform: `translate(${x} ${y})` },
          rect('plan-water', side * share, side * share),
          side > 12 && path('plan-line', `M${-half} ${-half}L${half} ${half}M${half} ${-half}L${-half} ${half}`),
          s('circle', { class: 'plan-basin', r: Math.min(2.4, side / 9) }),
        );
      });
    },
  };
}

const PLACE: Readonly<Record<Kind, string>> = {
  pond: 'A pond cut across at its outlet, with a Canada goose in it',
  tank: 'A tank under a parked car, cut across at its outlet, with a Canada goose on the car',
  lot: 'A parked car next to a catch basin, cut across, with a Canada goose on the car',
};
const SCALE_NOTE: Readonly<Record<Kind, string>> = {
  pond: 'The goose is 90\u00a0cm long.', tank: 'The car is 4.3\u00a0m long, the goose 90\u00a0cm.', lot: 'The car is 4.3\u00a0m long, the goose 90\u00a0cm.',
};

/** What the drawing shows before there is an answer. */
const EMPTY: Pick<Held, 'room' | 'hole'> = { room: { volume: 0, depth: 1.5, bottom: 15 }, hole: 320 };

export function createPondDrawing(container: Element): PondDrawing {
  const wave = `M-60 0${'q15 4 30 0t30 0'.repeat(8)}`;
  const water = s('g', { class: 'pond-water' }, box('', 0, 0, WIDTH, HEIGHT));
  const front = s('g', { class: 'pond-water pond-front' }, box('', 0, 0, WIDTH, HEIGHT), path('', wave));
  const inside = s('path');
  const [behind, within, ahead, plan] = [s('g'), s('g'), s('g'), s('g', { transform: `translate(${PLAN.x} ${PLAN.y})` })];
  const pipeWater = box('pipe-water', 0, 0, WIDTH, HEIGHT);
  const throughWall = box('pipe-water', WALL, 0, 9, 0);
  const pipeInside = s('rect');
  const bird = goose();
  const reading = s('text', { class: 'pond-reading', x: WIDTH / 2, y: 17 });
  const amount = s('text', { x: WIDTH / 2, y: 40 });
  const note = s('text', { class: 'pond-caption', x: WIDTH / 2, y: GROUND + 18 });
  const size = s('text', { class: 'pond-size', x: WIDTH / 2, y: HEIGHT - 26 });
  const caption = s('text', { class: 'pond-caption', x: WIDTH / 2, y: HEIGHT - 5 });
  const svg = s(
    'svg',
    { class: 'drawing scene pond', viewBox: `0 0 ${WIDTH} ${HEIGHT}`, role: 'img' },
    s(
      'defs',
      null,
      s('clipPath', { id: 'outdoors' }, box('', 0, SKY, WIDTH, GROUND - SKY)),
      s('clipPath', { id: 'inside-room' }, inside),
      s('clipPath', { id: 'inside-outlet' }, pipeInside),
    ),
    s('g', { 'clip-path': 'url(#outdoors)' }, rainfall(WIDTH, SKY)),
    behind,
    s('g', { 'clip-path': 'url(#inside-room)' }, water),
    within,
    bird,
    s('g', { 'clip-path': 'url(#inside-room)' }, front),
    ahead,
    s('g', { 'clip-path': 'url(#inside-outlet)' }, pipeWater),
    throughWall,
    reading,
    amount,
    note,
    plan,
    size,
    caption,
  );
  container.replaceChildren(svg);

  let cut = pondCut(EMPTY);
  let current: Answer | null = null;

  return {
    rain(falling) {
      svg.classList.toggle('is-raining', falling);
    },
    play(playing) {
      svg.classList.toggle('is-playing', playing);
    },
    update(answer) {
      current = answer;
      const kind = answer?.kind ?? 'pond';
      const held = answer?.held;
      cut = CUTS[kind](held ?? { room: { ...EMPTY.room, depth: answer?.shape.depth ?? EMPTY.room.depth }, hole: EMPTY.hole });
      behind.replaceChildren(...cut.behind);
      within.replaceChildren(...cut.within);
      ahead.replaceChildren(...cut.front);
      inside.setAttribute('d', cut.inside);
      for (const [name, value] of Object.entries({
        x: WALL, y: FLOOR - cut.pipe, width: WIDTH - WALL, height: 2 * cut.pipe,
      })) pipeInside.setAttribute(name, String(value));
      note.textContent = SCALE_NOTE[kind];
      svg.classList.toggle('is-empty', !held);
      if (!answer || !held) {
        plan.replaceChildren(rink(PLAN.width / RINK.length > PLAN.height / RINK.width ? PLAN.height / RINK.width : PLAN.width / RINK.length));
        size.textContent = '';
        caption.textContent = 'An NHL rink, waiting for water.';
        return;
      }
      const { footprint } = held;
      const { length, width, draw } = planOf({ kind, held });
      const scale = Math.min(PLAN.width / Math.max(length, RINK.length), PLAN.height / Math.max(width, RINK.width));
      plan.replaceChildren(...draw(scale), rink(scale));
      const puddles = puddleCount(footprint.count);
      const sides = `${sideName(footprint.length)} by ${sideName(footprint.width)}`;
      size.textContent = kind === 'lot' ? `${puddles === 1 ? 'One puddle' : `${puddles} puddles, each up to`} ${sideName(footprint.width)} wide` : sides;
      caption.textContent = 'From above, with an NHL rink for scale.';
    },
    fill({ share, inflow, minutes }) {
      const held = current?.held;
      /** What runs straight through where nothing has to wait, as a share of what may leave. */
      const through = current && !held ? current.need.peak / current.need.release : 0;
      const isWet = share > 0 || through > 0;
      const level = through > 0 ? FLOOR + cut.radius * (1 - through) : cut.levelAt(share);
      // Without water the surface is out of sight.
      for (const part of [water, front]) part.style.transform = `translateY(${isWet ? level : HEIGHT}px)`;
      const centimetre = cut.scale / 100;
      const standing = cut.goose.ground - GOOSE.below * centimetre;
      bird.style.transform = `translate(${cut.goose.x}px, ${cut.goose.afloat && share > 0 ? Math.min(level, standing) : standing}px) scale(${centimetre})`;
      const out = held && current ? lettingOut(share, current.shape.steady) : through;
      pipeWater.style.transform = `translateY(${FLOOR + cut.pipe - 2 * cut.pipe * 0.6 * out}px)`;
      const top = Math.max(level, FLOOR - cut.radius);
      throughWall.setAttribute('y', String(top));
      throughWall.setAttribute('height', String(isWet ? Math.max(0, FLOOR + cut.radius - top) : 0));
      if (!current || !held) {
        reading.textContent = current ? 'Nothing has to wait' : '';
        amount.textContent = current ? `Up to ${flowName(current.need.peak)} in and out` : '';
        svg.setAttribute('aria-label', `${PLACE[current?.kind ?? 'pond']}. ${current ? 'The water runs straight through' : 'It’s empty'}. Below it, an NHL rink from above.`);
        return;
      }
      const depth = depthName(share * held.room.depth);
      const flows = `${flowName(current.need.release * out)} out`;
      reading.textContent = minutes === null ? `Full after ${rainName(held.rain.minutes)}` : `${clockName(minutes)}: ${share > 0 ? `${depth} deep` : 'empty'}`;
      amount.textContent = inflow > 0 ? `${flowName(inflow)} in, ${flows}` : `The rain is over, ${flows}`;
      // What it says about the picture stays the same while the storm is played.
      if (minutes === null) svg.setAttribute('aria-label', `${PLACE[current.kind]}. The water is ${depth} deep. Below it, the same water from above, with an NHL rink for scale: ${size.textContent}.`);
    },
  };
}
