// How much room holding back a storm takes. Rain falls evenly for a while, the site sends it off at one rate, and an outlet
// lets out what it may. This is the modified rational method, with one thing added: a hole in the bottom lets out less while
// the water over it is still low.

/** What the water is held in. */
export interface Shape {
  /** How deep the water gets, in metres. */
  depth: number;
  /** How many metres the sides go out for each metre up. 0 is a wall. */
  slope: number;
  /** How many times as long as it is wide, at the bottom. */
  length: number;
  /**
   * Whether it lets out all it may from the first minute. In a catch basin the hole is far below the asphalt, so even shallow
   * water pushes it to nearly that.
   */
  steady: boolean;
}

/** Room for the water, in cubic metres and metres. */
export interface Room {
  volume: number;
  /** How deep it gets. A small pond with gentle sides comes to a point before it is as deep as asked for. */
  depth: number;
  /** The width of its flat bottom. */
  bottom: number;
}

/**
 * The integral of u to the power m, divided by 1 - ru, for u from 0 to 1. It sums r to the power k, divided by m + 1 + k, which
 * has a closed form, but that loses its digits when r is small.
 */
export function filling(m: number, r: number): number {
  if (r < 0.5) {
    let [sum, power] = [0, 1];
    for (let k = 0; power > 1e-17; k += 1) {
      sum += power / (m + 1 + k);
      power *= r;
    }
    return sum;
  }
  let known = 0;
  for (let k = 1; k <= m; k += 1) known += r ** k / k;
  return (-Math.log1p(-r) - known) / r ** (m + 1);
}

/**
 * The room that is just full when an inflow stops. It is found by adding up the time that the water takes for every slice of
 * depth, on its way from the bottom to the top: the area of the slice, over what flows in less what the hole lets out there.
 *
 * `inflow` and `release` are in litres a second, and the inflow is the larger one.
 */
export function roomFor(inflow: number, release: number, minutes: number, { depth, slope, length, steady }: Shape): Room {
  /** Cubic metres that flow in. */
  const arrives = (inflow * minutes * 60) / 1000;
  const r = release / inflow;
  // With x for the share of the depth, the hole lets out √x of the release. With x = u², the time for x to the power n is:
  const share = (n: number): number => (steady ? 1 / ((n + 1) * (1 - r)) : 2 * filling(2 * n + 1, r));
  // At height h the water is (b + 2sh) wide and (lb + 2sh) long, on a bottom of b by lb.
  const [flat, wedge, corner] = [length * share(0), 2 * slope * (1 + length) * depth * share(1), 4 * slope ** 2 * depth ** 2 * share(2)];
  const rest = arrives / depth - corner;
  if (rest < 0) {
    const shallower = Math.cbrt(arrives / (4 * slope ** 2 * share(2)));
    return { volume: volumeOf({ depth: shallower, slope, length }, 0), depth: shallower, bottom: 0 };
  }
  const bottom = (2 * rest) / (wedge + Math.sqrt(wedge ** 2 + 4 * flat * rest));
  return { volume: volumeOf({ depth, slope, length }, bottom), depth, bottom };
}

/** Cubic metres under a depth of water, over a bottom this wide. */
export const volumeOf = ({ depth, slope, length }: Pick<Shape, 'depth' | 'slope' | 'length'>, bottom: number): number => depth
  * (length * bottom ** 2 + slope * (1 + length) * depth * bottom + (4 / 3) * slope ** 2 * depth ** 2);
