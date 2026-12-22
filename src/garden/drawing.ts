// The drawing: the wall of a house with a rain barrel, and next to it the garden cut across, true to scale with a gnome in it.
// Below that are the roof and the garden from above.
import { s } from '../shared/dom';
import { threeDigits } from '../shared/numbers';
import { rainfall } from '../shared/rain';
import {
  NB, clockName, depthName, rainName, waitName,
} from '../shared/words';
import {
  BARREL_LITRES, EDGE_SLOPE, FROM_HOUSE, sidesOf,
} from './garden';
import type { Moment } from './garden';
import {
  BARREL, barrel, coneflowers, gnome, irises, sedge,
} from './scenery';
import type { Dip, Roof, Size } from './size';
import { lengthName } from './words';
import type { Unit } from './words';

// In the units of the drawing, which is about as wide as a phone.
const WIDTH = 348;
const HEIGHT = 484;
/** The rain starts here, under what the drawing says. */
const SKY = 48;
const LAWN = 206;
/** The end of the soil. */
const GROUND = 286;
/** Units in a centimetre. */
const SCALE = 0.9;
/** The face of the wall, the middle of the barrel, the break in the ground, and where the garden begins. */
const WALL = 38;
const BARREL_X = 84;
const BREAK = 146;
const GARDEN = 176;
/** The slab under the barrel. */
const SLAB = 5;
/** Loose soil under a rain garden, in cm. */
const LOOSE = 45;
const PLAN = {
  x: WIDTH / 2, y: 377, width: 340, height: 116,
} as const;
/** Houses are longer than wide. */
const ROOF_SHAPE = 1.4;

/** What the page has worked out. */
export interface Scene {
  roof: Roof;
  dip: Dip;
  size: Size;
  unit: Unit;
}

export interface GardenDrawing {
  /** Draws the garden for an answer. Without one it shows the example's, empty. */
  update: (scene: Scene | null) => void;
  /** Lets the water rise and fall. `minutes` since the first drop while the storm is played, or null for the water at its highest. */
  fill: (moment: Moment & { raining: boolean; minutes: number | null }) => void;
  /** While the storm is played the water follows every frame, without a transition of its own. */
  play: (playing: boolean) => void;
  rain: (falling: boolean) => void;
}

const path = (name: string, d: string): SVGPathElement => s('path', { class: name, d });
const box = (name: string, x: number, y: number, width: number, height: number): SVGRectElement => s('rect', {
  class: name, x, y, width: Math.max(0, width), height: Math.max(0, height),
});
const put = (part: Node, x: number, y: number, size = 1): SVGGElement => s('g', { transform: `translate(${x} ${y}) scale(${SCALE * size})` }, part);

/** Blades of grass along a level line. */
const lawn = (from: number, to: number, y: number): SVGPathElement => path('grass', `M${from} ${y}H${to}${Array.from({ length: Math.floor((to - from) / 6) }, (_, i) => `M${from + 3 + i * 6} ${y}l${i % 2 ? 1.5 : -1.5} -${4 + ((i * 3) % 4)}`).join('')}`);

/** The zigzag that says that a piece is left out: down from the lawn, or back up. */
const zigzag = (x: number, up = false): string => {
  const points = [[0, LAWN - 12], [0, LAWN + 14], [-5, LAWN + 22], [5, LAWN + 36], [0, LAWN + 44], [0, GROUND + 1]].map(([dx, y]) => `${x + (dx as number)} ${y}`);
  return (up ? points.reverse() : points).join('L');
};

/** The house, with the downspout that ends in the barrel or runs on to the garden. */
function house(barrels: number): Node[] {
  const boards = Array.from({ length: 15 }, (_, i) => `M0 ${SKY + 10 + i * 10}H${WALL}`).join('');
  const top = LAWN - SLAB - (BARREL.height + 3) * SCALE;
  const hose = LAWN - 3.5;
  const spout = barrels > 0 ? `M46 ${SKY}V${top - 15}Q46 ${top - 6} 55 ${top - 6}Q64 ${top - 6} 64 ${top + 1}` : `M46 ${SKY}V${hose - 9}Q46 ${hose} 55 ${hose}H${GARDEN + 3}`;
  const overflow = `M${BARREL_X + 25} ${top + 12}H118Q125 ${top + 12} 125 ${top + 19}V${hose - 8}Q125 ${hose} 133 ${hose}H${GARDEN + 3}`;
  return [
    box('siding', 0, SKY, WALL, LAWN - 9 - SKY),
    path('siding-line', boards),
    path('siding-edge', `M${WALL} ${SKY}V${LAWN - 9}H0`),
    box('basement', WALL - 13, LAWN - 9, 12, GROUND - LAWN + 9),
    path('pipe-edge', spout + (barrels > 0 ? overflow : '')),
    path('pipe-body', spout + (barrels > 0 ? overflow : '')),
  ];
}

/** The way between the house and the garden, with its caption. */
function distance(caption: Node): Node[] {
  const y = LAWN + 26;
  return [
    path('distance', `M${WALL + 5} ${y}H${GARDEN - 6}M${WALL + 11} ${y - 5}l-7 5l7 5M${GARDEN - 12} ${y - 5}l7 5l-7 5`),
    path('break-gap', `M${zigzag(BREAK - 5)}L${zigzag(BREAK + 5, true)}Z`),
    path('break-line', `M${zigzag(BREAK - 5)}M${zigzag(BREAK + 5)}`),
    caption,
  ];
}

/** The garden cut across: its outline, and what stands in it. */
function bed(depth: number): { outline: string; bottom: number; behind: Node[]; within: Node[] } {
  const bottom = LAWN + depth * SCALE;
  const start = GARDEN + EDGE_SLOPE * depth * SCALE;
  const heightAt = (x: number): number => Math.min(bottom, LAWN + Math.max(0, x - GARDEN) / EDGE_SLOPE);
  const room = WIDTH - start;
  const outline = `M${GARDEN} ${LAWN}L${start} ${bottom}H${WIDTH}`;
  const deep = Math.min(GROUND, bottom + LOOSE * SCALE);
  const at = (x: number, part: Node, size = 1): SVGGElement => put(part, x, heightAt(x) + 1, size);
  const gnomeX = start + Math.max(14, room * 0.4);
  const arrows = Math.min(4, Math.floor(room / 22));
  return {
    outline,
    bottom,
    behind: [
      path('soil', `M0 ${LAWN}H${GARDEN}L${start} ${bottom}H${WIDTH}V${GROUND}H0Z`),
      path('loose', `M${GARDEN} ${LAWN}L${start} ${bottom}H${WIDTH}V${deep}H${start - 4}L${GARDEN - 6} ${LAWN + 18}V${LAWN}Z`),
      path('soak', Array.from({ length: arrows }, (_, i) => `M${(start + (room * (i + 0.5)) / arrows).toFixed(1)} ${bottom + 9}v17m-4.5 -5.5l4.5 6l4.5 -6`).join('')),
    ],
    within: [
      at(GARDEN + 11, coneflowers()),
      at(gnomeX - 26, sedge(), 0.9),
      ...(gnomeX + 44 < WIDTH ? [at(gnomeX + 36, irises())] : []),
      ...(gnomeX + 74 < WIDTH ? [at(gnomeX + 68, sedge())] : []),
      at(gnomeX, gnome()),
    ],
  };
}

// ---------------------------------------------------------------- from above
function plan({
  roof, dip, size, unit,
}: Scene): { nodes: Node[]; water: SVGElement | null } {
  const long = Math.sqrt(roof.area * ROOF_SHAPE);
  const wide = roof.area / long;
  const built = size.area > 0 && size.area < Infinity;
  const { bottom, rim } = built ? sidesOf(size.area, dip) : { bottom: 0, rim: 0 };
  const length = long + (built ? FROM_HOUSE + rim : 0);
  const scale = Math.min(PLAN.width / length, PLAN.height / Math.max(wide, rim));
  const left = (-length * scale) / 2;
  const [l, w] = [long * scale, wide * scale];
  const rows = Math.floor(w / 2 / 5);
  const shingles = Array.from({ length: Math.max(0, rows - 1) }, (_, i) => `M${left} ${(i + 1) * 5}h${l}M${left} ${-(i + 1) * 5}h${l}`).join('');
  const nodes: Node[] = [
    box('plan-roof', left, -w / 2, l, w),
    path('plan-shingles', shingles),
    path('plan-ridge', `M${left} 0h${l}`),
  ];
  if (!built) return { nodes, water: null };
  const [r, b] = [rim * scale, bottom * scale];
  const middle = left + l + FROM_HOUSE * scale + r / 2;
  const water = box('plan-water', middle - b / 2, -b / 2, b, b);
  const gap = FROM_HOUSE * scale;
  nodes.push(
    s('rect', {
      class: 'plan-edge', x: middle - r / 2, y: -r / 2, width: r, height: r, rx: Math.min(6, r / 5),
    }),
    box('plan-bed', middle - b / 2, -b / 2, b, b),
    water,
  );
  // There is no room for it next to a big roof.
  if (gap > 26) {
    nodes.push(
      path('distance', `M${left + l + 3} 0h${gap - 6}m-5 -4l5 4l-5 4M${left + l + 8} -4l-5 4l5 4`),
      s('text', { class: 'garden-caption', x: left + l + gap / 2, y: -8 }, lengthName(FROM_HOUSE, unit)),
    );
  }
  return { nodes, water };
}

/** What the drawing shows before there is an answer: a dip of 15 cm. */
const EMPTY = 150;

export function createGardenDrawing(container: Element): GardenDrawing {
  const wave = `M-60 0${'q15 3 30 0t30 0'.repeat(8)}`;
  const water = s('g', { class: 'garden-water' }, box('', 0, 0, WIDTH, HEIGHT));
  const front = s('g', { class: 'garden-water garden-front' }, box('', 0, 0, WIDTH, HEIGHT), path('', wave));
  const inside = s('path');
  const barrelWater = box('barrel-water', -40, 0, 80, 120);
  const [building, behind, within, above] = [s('g'), s('g'), s('g'), s('g', { transform: `translate(${PLAN.x} ${PLAN.y})` })];
  const count = s('text', { class: 'barrel-count', x: BARREL_X, y: LAWN - SLAB - 34 });
  const stand = s(
    'g',
    null,
    box('basement', BARREL_X - 29, LAWN - SLAB, 58, SLAB),
    put(s('g', null, path('barrel-air', BARREL.outline), s('g', { 'clip-path': 'url(#inside-barrel)' }, barrelWater), barrel()), BARREL_X, LAWN - SLAB),
    count,
  );
  const stream = path('stream', '');
  const reading = s('text', { class: 'garden-reading', x: WIDTH / 2, y: 17 });
  const amount = s('text', { x: WIDTH / 2, y: 40 });
  const note = s('text', { class: 'garden-caption', x: WIDTH / 2, y: GROUND + 18 });
  const size = s('text', { class: 'garden-size', x: WIDTH / 2, y: HEIGHT - 26 });
  const caption = s('text', { class: 'garden-caption', x: WIDTH / 2, y: HEIGHT - 5 });
  const away = s('text', { class: 'garden-caption', x: (WALL + BREAK - 5) / 2 + 1, y: LAWN + 48 });
  const svg = s(
    'svg',
    { class: 'drawing scene garden', viewBox: `0 0 ${WIDTH} ${HEIGHT}`, role: 'img' },
    s(
      'defs',
      null,
      s('clipPath', { id: 'outdoors' }, box('', 0, SKY, WIDTH, GROUND - SKY)),
      s('clipPath', { id: 'inside-dip' }, inside),
      s('clipPath', { id: 'inside-barrel' }, path('', BARREL.outline)),
    ),
    s('g', { 'clip-path': 'url(#outdoors)' }, rainfall(WIDTH, SKY)),
    behind,
    s('g', { 'clip-path': 'url(#inside-dip)' }, water),
    s('g', { 'clip-path': 'url(#outdoors)' }, within),
    s('g', { 'clip-path': 'url(#inside-dip)' }, stream, front),
    building,
    stand,
    ...distance(away),
    lawn(WALL + 1, BREAK - 7, LAWN),
    lawn(BREAK + 7, GARDEN, LAWN),
    reading,
    amount,
    note,
    above,
    size,
    caption,
  );
  container.replaceChildren(svg);

  let current: Scene | null = null;
  let pool: SVGElement | null = null;
  let bottom = LAWN;

  return {
    rain(falling) {
      svg.classList.toggle('is-raining', falling);
    },
    play(playing) {
      svg.classList.toggle('is-playing', playing);
    },
    update(scene) {
      current = scene;
      const depth = (scene?.dip.depth ?? EMPTY) / 10;
      const cut = bed(depth);
      bottom = cut.bottom;
      behind.replaceChildren(...cut.behind);
      within.replaceChildren(...cut.within);
      inside.setAttribute('d', `${cut.outline}V${LAWN}Z`);
      stream.setAttribute('d', `M${GARDEN} ${LAWN - 2}${cut.outline.slice(cut.outline.indexOf('L'), cut.outline.indexOf('H'))}`);
      const barrels = Math.round((scene?.roof.barrels ?? BARREL_LITRES) / BARREL_LITRES);
      building.replaceChildren(...house(barrels));
      stand.toggleAttribute('hidden', barrels === 0);
      count.textContent = barrels > 1 ? `×${NB}${barrels}` : '';
      note.textContent = barrels > 0 ? `The gnome is 40${NB}cm tall, a barrel holds ${BARREL_LITRES}${NB}L.` : `The gnome is 40${NB}cm tall.`;
      away.textContent = `${lengthName(FROM_HOUSE, scene?.unit ?? 'm2')} or more`;
      svg.classList.toggle('is-empty', scene === null);
      if (!scene) {
        above.replaceChildren(...plan({
          roof: { area: 120, barrels: 0 }, dip: { depth: EMPTY, soak: 1 }, size: { area: 0 } as Size, unit: 'm2',
        }).nodes);
        pool = null;
        size.textContent = '';
        caption.textContent = 'A roof, waiting for rain.';
        return;
      }
      const top = plan(scene);
      above.replaceChildren(...top.nodes);
      pool = top.water;
      const { area } = scene.size;
      if (area > 0 && area < Infinity) {
        const side = lengthName(sidesOf(area, scene.dip).rim, scene.unit);
        size.textContent = `${side} by ${side}, edges and all`;
        caption.textContent = 'From above, next to the roof.';
      } else {
        size.textContent = area === 0 ? 'No garden needed' : 'No garden is big enough';
        caption.textContent = 'The roof from above.';
      }
    },
    fill({
      barrels, depth, raining, minutes,
    }) {
      const barrelCount = Math.round((current?.roof.barrels ?? 0) / BARREL_LITRES);
      const share = current && barrelCount > 0 ? barrels / current.roof.barrels : 0;
      barrelWater.style.transform = `translateY(${-share * (BARREL.height - 3)}px)`;
      const isWet = depth > 0;
      for (const part of [water, front]) part.style.transform = `translateY(${isWet ? bottom - (depth / 10) * SCALE : HEIGHT}px)`;
      if (pool) pool.style.opacity = String(current ? depth / current.dip.depth : 0);
      const { size: worst } = current ?? {};
      const isRunning = Boolean(worst && worst.shed > worst.kept && raining && (minutes ?? Infinity) >= worst.full);
      svg.classList.toggle('is-running', isRunning);
      svg.classList.toggle('is-soaking', isWet);
      if (!current || !worst) {
        reading.textContent = '';
        amount.textContent = '';
        svg.setAttribute('aria-label', 'A house with a rain barrel, and a rain garden with a garden gnome in it, both dry.');
        return;
      }
      const which = barrelCount === 1 ? 'The barrel is' : 'The barrels are';
      if (minutes === null) {
        if (worst.area === 0) reading.textContent = `${barrelCount === 1 ? 'The barrel holds' : 'The barrels hold'} it all`;
        else reading.textContent = worst.area === Infinity ? 'It runs over' : `Full after ${rainName(worst.rain.minutes)}`;
        amount.textContent = barrelCount > 0 && worst.area > 0
          ? `${which} full after ${waitName(worst.full)}`
          : `${threeDigits(worst.shed)}${NB}litres off the roof`;
        svg.setAttribute('aria-label', `A house ${barrelCount > 0 ? `with ${barrelCount === 1 ? 'a rain barrel' : `${barrelCount} rain barrels`} under its downspout` : 'with its downspout leading away'}, and a rain garden cut across, with a garden gnome in it. ${isWet ? `The water in the garden is ${depthName(depth / 1000)} deep.` : 'The garden is dry.'} Below it, the roof from above${worst.area > 0 && worst.area < Infinity ? ` with the garden next to it: ${size.textContent}` : ''}.`);
        return;
      }
      reading.textContent = `${clockName(minutes)}: ${isWet ? `${depthName(depth / 1000)} deep` : 'dry'}`;
      if (!raining) amount.textContent = 'The rain is over';
      else if (barrelCount === 0) amount.textContent = `${threeDigits((worst.shed * minutes) / worst.rain.minutes)}${NB}litres off the roof`;
      else amount.textContent = minutes >= worst.full && worst.area > 0 ? `${which} full` : `${threeDigits(barrels)}${NB}litres in the barrel${barrelCount === 1 ? '' : 's'}`;
    },
  };
}
