// What stands in the drawing to show how big things are. Everything is drawn in centimetres.
import { s } from '../shared/dom';

/** A Canada goose of 90 cm, afloat at y = 0. Its beak points to the right. */
export const GOOSE = { length: 90, above: 67, below: 12 } as const;
export const goose = (): SVGGElement => s(
  'g',
  { class: 'goose' },
  s('path', { class: 'goose-body', d: 'M-46 -17C-40 -15 -36 -17 -30 -20C-16 -27 6 -27 20 -20C28 -16 31 -8 27 0C22 9 8 13 -8 12C-24 11 -36 3 -40 -7L-51 -12Z' }),
  s('path', { class: 'goose-white', d: 'M-45.2 -11C-41 -9 -38 -7 -35.5 -5C-31 5 -20 10.5 -8 11.2C-14 4 -26 -4 -36 -12Z' }),
  s('path', { class: 'goose-breast', d: 'M20 -19C27.5 -15 30 -8 26.3 -0.5C23 6 14 10 5 11.3C14 4 20 -6 20 -19Z' }),
  s('path', { class: 'goose-wing', d: 'M16 -14C10 -22 -12 -24 -26 -19C-36 -16 -44 -17 -53 -21C-48 -13 -38 -8 -28 -4C-12 2 8 0 16 -14Z' }),
  s('path', { class: 'goose-feathers', d: 'M9 -13C2 -9 -8 -8 -18 -10M1 -5.5C-8 -3.5 -18 -5 -27 -9M10 -17C2 -18 -8 -18 -16 -16' }),
  s('path', { class: 'goose-edge', d: 'M-46 -17C-40 -15 -36 -17 -30 -20C-16 -27 6 -27 20 -20C28 -16 31 -8 27 0C22 9 8 13 -8 12C-24 11 -36 3 -40 -7L-51 -12' }),
  s('path', { class: 'goose-dark', d: 'M14 -21C22 -26 24 -34 22 -44C20 -54 23 -64 32 -66C38 -67 42 -64 43.5 -61.5L51 -58.5C51.5 -57 49 -55.8 43 -56C39 -54 36 -53 34 -50C31.5 -45 34 -38 33 -29C32 -21 28 -15 25 -13C22 -16 18 -19 14 -21Z' }),
  s('path', { class: 'goose-white', d: 'M30 -63.5C33.5 -62.5 35.5 -59.5 35.5 -55.5C35.3 -53.5 33 -52 31.3 -53C28.6 -55 28 -60.5 30 -63.5Z' }),
  s('circle', { class: 'goose-white', cx: 38, cy: -61.7, r: 1 }),
  s('circle', { class: 'goose-dark', cx: 38.2, cy: -61.7, r: 0.55 }),
);

/** A small car on its wheels at y = 0, from x = 0 to 430. `roof` is the middle of its flat roof. */
export const CAR = { length: 430, height: 152, roof: { x: 138, y: -152 } } as const;
export const car = (): SVGGElement => s(
  'g',
  { class: 'car' },
  s('path', { class: 'car-body', d: 'M14 -30C8 -44 8 -66 14 -84C18 -92 26 -96 34 -100L62 -140C68 -147 76 -150 86 -150H196C210 -150 220 -147 230 -139L278 -101C318 -97 360 -92 392 -82C408 -77 416 -68 418 -54L420 -36C420 -30 416 -28 410 -28H18C16 -28 15 -29 14 -30Z' }),
  s('path', { class: 'car-glass', d: 'M52 -101L76 -133C79 -137 83 -139 88 -139H140V-101ZM150 -101V-139H194C204 -139 211 -137 218 -131L254 -101Z' }),
  s('path', { class: 'car-line', d: 'M145 -98V-36M154 -88H170M62 -88H78' }),
  s('path', { class: 'car-light', d: 'M393 -80C404 -76 411 -70 413 -62H398C392 -66 391 -74 393 -80Z' }),
  s('path', { class: 'car-tail', d: 'M14 -84L26 -88C28 -80 27 -72 24 -66H10.5C11 -72 12 -78 14 -84Z' }),
  ...[86, 336].flatMap((x) => [s('circle', { class: 'car-tire', cx: x, cy: -32, r: 32 }), s('circle', { class: 'car-rim', cx: x, cy: -32, r: 17 })]),
);

/** Cattails up to 186 cm tall, with their feet at y = 0. */
export const cattails = (): SVGGElement => s(
  'g',
  { class: 'cattails' },
  s('path', { class: 'cattail-leaf', d: 'M4 0C2 -60 -4 -100 -18 -140M10 0C14 -50 22 -90 38 -118M30 0C32 -70 40 -110 54 -150M26 0C20 -60 14 -90 2 -112' }),
  s('path', { class: 'cattail-stem', d: 'M8 0C8 -70 6 -130 4 -186M28 0C30 -80 34 -120 36 -168M44 0C46 -60 54 -100 60 -140' }),
  s('path', { class: 'cattail-head', d: 'M1.5 -174a4.5 4.5 0 0 1 9 0l0.4 22a4.5 4.5 0 0 1 -9 0zM31.5 -156a4.5 4.5 0 0 1 9 0l-1 22a4.5 4.5 0 0 1 -9 0zM54 -129a4.3 4.3 0 0 1 8.5 1.5l-4 20a4.3 4.3 0 0 1 -8.5 -1.5z' }),
);
