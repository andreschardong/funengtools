// What stands by the house and in the garden. Everything is drawn in centimetres, with its feet at y = 0.
import { s } from '../shared/dom';

const path = (name: string, d: string): SVGPathElement => s('path', { class: name, d });

/** A garden gnome. */
export const GNOME = { height: 40 } as const;
export const gnome = (): SVGGElement => s(
  'g',
  { class: 'gnome' },
  path('gnome-boot', 'M-7.6 0C-9.4 0 -9.6 -3 -7.4 -3.6L-5.6 -5H-1V0ZM7.6 0C9.4 0 9.6 -3 7.4 -3.6L5.6 -5H1V0Z'),
  path('gnome-coat', 'M-6.4 -4.4C-8.4 -10 -8 -17 -5 -22H5C8 -17 8.4 -10 6.4 -4.4C2.4 -3.4 -2.4 -3.4 -6.4 -4.4Z'),
  path('gnome-belt', 'M-7.7 -11.4C-3 -10.2 3 -10.2 7.7 -11.4L7.75 -8.8C3 -7.6 -3 -7.6 -7.75 -8.8Z'),
  s('rect', {
    class: 'gnome-buckle', x: -1.9, y: -11.1, width: 3.8, height: 3.2, rx: 0.5,
  }),
  path('gnome-coat', 'M-5.6 -20.4C-9.4 -18.6 -10.4 -14.4 -8.6 -11.4C-7 -10.2 -5.2 -11.2 -5.2 -13ZM5.6 -20.4C9.4 -18.6 10.4 -14.4 8.6 -11.4C7 -10.2 5.2 -11.2 5.2 -13Z'),
  path('gnome-face', 'M-5 -25.6C-5 -29.4 5 -29.4 5 -25.6C5 -21.6 -5 -21.6 -5 -25.6Z'),
  path('gnome-beard', 'M-5.4 -25C-7 -19.4 -4.2 -13.6 0 -12.2C4.2 -13.6 7 -19.4 5.4 -25C3.8 -23.2 2 -22.8 0 -22.8C-2 -22.8 -3.8 -23.2 -5.4 -25Z'),
  s('circle', { class: 'gnome-nose', cy: -24, r: 1.5 }),
  s('circle', { class: 'gnome-eye', cx: -2.5, cy: -26, r: 0.62 }),
  s('circle', { class: 'gnome-eye', cx: 2.5, cy: -26, r: 0.62 }),
  path('gnome-hat', 'M-6.4 -26.6C-4.8 -33 -1.6 -37.6 2.4 -40C2 -36.4 4.4 -31 6.4 -26.6C2.2 -28.6 -2.2 -28.6 -6.4 -26.6Z'),
);

/** A rain barrel of about 200 litres, as wide and high as this. The water in it is drawn by whoever fills it. */
export const BARREL = {
  width: 60, height: 90, outline: 'M-26 0H26C29.6 -20 31 -34 31 -45C31 -56 29.6 -70 26 -88H-26C-29.6 -70 -31 -56 -31 -45C-31 -34 -29.6 -20 -26 0Z',
} as const;
/** The barrel in front of its water. */
export const barrel = (): SVGGElement => s(
  'g',
  { class: 'barrel' },
  path('barrel-edge', BARREL.outline),
  path('barrel-hoop', 'M-30.2 -26C-12 -23 12 -23 30.2 -26M-30.2 -64C-12 -61 12 -61 30.2 -64'),
  path('barrel-lid', 'M-29 -92H29V-87H-29Z'),
  path('barrel-tap', 'M27 -13H35V-9M32 -13V-17M29.6 -17H34.4'),
);

/** Purple coneflowers up to 80 cm tall. */
export const coneflowers = (): SVGGElement => s(
  'g',
  { class: 'coneflowers' },
  path('stem', 'M0 0C1 -30 -4 -50 -8 -74M4 0C6 -20 8 -40 12 -56'),
  path('leaf', 'M0 -14C-10 -16 -15 -23 -16 -30C-8 -29 -1 -24 0 -14ZM5 -18C12 -20 17 -26 18 -32C11 -31 6 -27 5 -18Z'),
  ...[[-8, -74, 1], [12, -56, 0.86]].map(([x, y, size]) => s(
    'g',
    { transform: `translate(${x} ${y}) scale(${size})` },
    path('petal', 'M-2 -1C-6 -1 -11 3 -11.6 9C-7.6 9.4 -3 5 -1.6 0ZM2 -1C6 -1 11 3 11.6 9C7.6 9.4 3 5 1.6 0ZM-1.6 0C-5 3 -6.6 8 -5.6 12C-2 11 0.4 6 0 1ZM1.6 0C5 3 6.6 8 5.6 12C2 11 -0.4 6 0 1Z'),
    path('cone', 'M-5.4 0C-5.4 -7.4 5.4 -7.4 5.4 0C3.4 1.8 -3.4 1.8 -5.4 0Z'),
  )),
);

/** Blue flag irises up to 70 cm tall. They like wet feet. */
export const irises = (): SVGGElement => s(
  'g',
  { class: 'irises' },
  path('leaf', 'M-5 0C-7 -22 -12 -40 -20 -54C-10 -42 -3 -22 -1 0ZM2 0C2 -26 5 -44 13 -60C10 -42 7 -22 6 0ZM-1 0C-2 -20 -4 -32 -7 -42C0 -30 3 -16 3 0Z'),
  path('stem', 'M1 0C1 -26 -1 -44 -2 -62'),
  s(
    'g',
    { transform: 'translate(-2 -62)' },
    path('flag', 'M-1 1C-7 -3 -12 0 -13 7C-8 9 -2 7 0 2C2 7 8 9 13 7C12 0 7 -3 1 1C5 -4 4 -9 0 -12C-4 -9 -5 -4 -1 1Z'),
    path('flag-heart', 'M-2 2C-4.4 1.6 -6.4 2.6 -7.6 4.6C-5 5 -3 4 -2 2ZM2 2C4.4 1.6 6.4 2.6 7.6 4.6C5 5 3 4 2 2Z'),
  ),
);

/** A tuft of sedge, 45 cm tall. */
export const sedge = (): SVGPathElement => path('sedge', 'M0 0C-3 -18 -10 -30 -22 -36M0 0C-2 -20 -6 -36 -12 -45M1 0C1 -18 1 -32 0 -44M2 0C4 -20 8 -34 14 -43M2 0C5 -16 12 -28 23 -34');
