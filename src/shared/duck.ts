// The rubber duck that gives a drawing its scale.
import { s } from './dom';

/** A bath duck is about this long, in mm. It is drawn 100 units long, from tail to beak, floating at 0. */
export const DUCK_MM = 100;
/** From the water up to the top of its head, and down to its bottom. */
export const DUCK_ABOVE = 66;
export const DUCK_BELOW = 15;

export function duck(): SVGGElement {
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
