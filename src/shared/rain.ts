// Rain for a drawing. The page adds the class is-raining to the drawing to let it fall.
import { s } from './dom';

/** Sheets of rain are this high. Two of them, one above the other, let the rain fall without an end. */
const SHEET = 240;
const STREAKS = 30;

/**
 * Streaks spread evenly but not in rows, over a drawing this wide. `isClear` says where there must be none while the rain
 * stands still, for a streak that starts at x, y.
 */
export function rainfall(width: number, sky: number, isClear: (x: number, y: number) => boolean = () => true): SVGGElement {
  const streaks = Array.from({ length: STREAKS }, (_, i) => {
    // The steps of a sequence that never lines up: the two irrational numbers that fill a square most evenly.
    const [x, y] = [((i * 0.7549) % 1) * width, ((i * 0.5698) % 1) * SHEET];
    if (!isClear(x, y)) return '';
    // None of it is cut off by the top of the sky.
    return `M${Math.round(x)} ${Math.round(y > sky - 16 && y < sky ? y - 16 : y)}l-3 15`;
  }).join('');
  return s('g', { class: 'rain' }, ...[[0, 0], [40, -SHEET], [width, 0], [width + 40, -SHEET]].map(([x, y]) => s('path', { d: streaks, transform: `translate(${x} ${y})` })));
}
