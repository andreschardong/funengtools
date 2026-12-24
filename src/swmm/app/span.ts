// A closer look at a stretch of the run in the chart: from one report time to another. The numbers are periods, as the
// results file counts them from 0, and both ends are on the paper.
export interface Span { from: number; to: number }

/** The fewest steps between report times that a closer look shows: closer than this there is nothing to see. */
export const LEAST = 3;

/** So many steps from a period on, pushed back into the run where they would leave it. `null` is the whole run. */
const fit = (from: number, steps: number, periods: number): Span | null => {
  const last = periods - 1;
  if (steps >= last) return null;
  const start = Math.min(Math.max(Math.round(from), 0), last - steps);
  return { from: start, to: start + steps };
};

/** The stretch between two periods, as a drag across the chart gives them. A stretch that is too short is widened about its middle. */
export function between(a: number, b: number, periods: number): Span | null {
  const [low, high] = [Math.min(a, b), Math.max(a, b)];
  const steps = Math.max(high - low, LEAST);
  return fit(low - (steps - (high - low)) / 2, steps, periods);
}

/**
 * Less time on the paper (a factor under 1) or more (over 1). The period `around` stays where it is on the paper, as far
 * as the ends of the run allow. `null` is the whole run, to start from or to end with.
 */
export function zoomed(span: Span | null, periods: number, around: number, factor: number): Span | null {
  const now = span ?? { from: 0, to: Math.max(periods - 1, 0) };
  const steps = now.to - now.from;
  const next = Math.max(Math.round(steps * factor), LEAST);
  // As close as it gets already.
  if (next === steps || (factor < 1 && next > steps)) return span;
  const at = Math.min(Math.max(around, now.from), now.to);
  const share = steps > 0 ? (at - now.from) / steps : 0.5;
  return fit(at - share * next, next, periods);
}

/** As much time as before, earlier (a share under 0) or later by that share of it, and by a step at least. */
export function shifted(span: Span, periods: number, share: number): Span {
  const steps = span.to - span.from;
  return fit(span.from + Math.sign(share) * Math.max(Math.round(Math.abs(share) * steps), 1), steps, periods) ?? span;
}

/** The stretch, moved just far enough to have a period in it. */
export function showing(span: Span, periods: number, period: number): Span {
  if (period >= span.from && period <= span.to) return span;
  const steps = span.to - span.from;
  return fit(period < span.from ? period : period - steps, steps, periods) ?? span;
}

/** Whether a closer look can get closer still. */
export const canCloser = (span: Span | null, periods: number): boolean => (span ? span.to - span.from : periods - 1) > LEAST;
