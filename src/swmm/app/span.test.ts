// A closer look at a stretch of the run: the arithmetic of the window, with a run of 181 report times (0 to 180).
import { describe, expect, it } from 'vitest';
import { LEAST, between, canCloser, shifted, showing, zoomed } from './span';

const RUN = 181;

describe('a stretch from a drag', () => {
  it('is what lies between the two ends, whichever came first', () => {
    expect(between(40, 90, RUN)).toEqual({ from: 40, to: 90 });
    expect(between(90, 40, RUN)).toEqual({ from: 40, to: 90 });
  });

  it('is widened about its middle where it is too short to show anything', () => {
    expect(between(50, 50, RUN)).toEqual({ from: 49, to: 52 });
    expect(between(50, 51, RUN)).toEqual({ from: 49, to: 52 });
    // At the ends of the run it stays in the run.
    expect(between(0, 0, RUN)).toEqual({ from: 0, to: LEAST });
    expect(between(180, 180, RUN)).toEqual({ from: 180 - LEAST, to: 180 });
  });

  it('is the whole run where the drag took all of it, or the run is too short for a closer look', () => {
    expect(between(0, 180, RUN)).toBeNull();
    expect(between(1, 2, 4)).toBeNull();
    expect(between(0, 0, 1)).toBeNull();
  });
});

describe('closer and wider', () => {
  it('halves the time and keeps the period it is about where it was on the paper', () => {
    // The whole run, about its middle: the middle half.
    expect(zoomed(null, RUN, 90, 0.5)).toEqual({ from: 45, to: 135 });
    // About a quarter of the way: that period is still a quarter of the way.
    expect(zoomed(null, RUN, 45, 0.5)).toEqual({ from: 23, to: 113 });
    expect(zoomed({ from: 45, to: 135 }, RUN, 90, 0.5)).toEqual({ from: 68, to: 113 });
  });

  it('stays in the run at its ends', () => {
    expect(zoomed(null, RUN, 0, 0.5)).toEqual({ from: 0, to: 90 });
    expect(zoomed(null, RUN, 180, 0.5)).toEqual({ from: 90, to: 180 });
    // A period outside the stretch counts as its nearest end.
    expect(zoomed({ from: 40, to: 80 }, RUN, 170, 0.5)).toEqual({ from: 60, to: 80 });
  });

  it('gets no closer than a few steps, and says so by changing nothing', () => {
    const close = { from: 50, to: 50 + LEAST };
    expect(zoomed(close, RUN, 51, 0.5)).toBe(close);
    expect(zoomed({ from: 50, to: 55 }, RUN, 52, 0.5)).toEqual({ from: 51, to: 54 });
    expect(canCloser(close, RUN)).toBe(false);
    expect(canCloser({ from: 50, to: 55 }, RUN)).toBe(true);
    expect(canCloser(null, RUN)).toBe(true);
    // A run of four report times is as close as it gets from the start.
    expect(canCloser(null, 4)).toBe(false);
    expect(zoomed(null, 4, 1, 0.5)).toBeNull();
    expect(zoomed(null, 1, 0, 0.5)).toBeNull();
  });

  it('doubles the time, and ends with the whole run', () => {
    expect(zoomed({ from: 68, to: 113 }, RUN, 90, 2)).toEqual({ from: 46, to: 136 });
    expect(zoomed({ from: 45, to: 135 }, RUN, 90, 2)).toBeNull();
    expect(zoomed({ from: 0, to: 20 }, RUN, 0, 2)).toEqual({ from: 0, to: 40 });
    expect(zoomed(null, RUN, 90, 2)).toBeNull();
  });
});

describe('earlier and later', () => {
  it('moves by a share of the stretch and keeps its length', () => {
    expect(shifted({ from: 40, to: 80 }, RUN, 0.5)).toEqual({ from: 60, to: 100 });
    expect(shifted({ from: 40, to: 80 }, RUN, -0.5)).toEqual({ from: 20, to: 60 });
    // By a step at least.
    expect(shifted({ from: 40, to: 43 }, RUN, 0.1)).toEqual({ from: 41, to: 44 });
  });

  it('stops at the ends of the run', () => {
    expect(shifted({ from: 10, to: 50 }, RUN, -0.5)).toEqual({ from: 0, to: 40 });
    expect(shifted({ from: 150, to: 180 }, RUN, 0.5)).toEqual({ from: 150, to: 180 });
  });

  it('follows a period that leaves it, just far enough', () => {
    const span = { from: 40, to: 80 };
    expect(showing(span, RUN, 60)).toBe(span);
    expect(showing(span, RUN, 81)).toEqual({ from: 41, to: 81 });
    expect(showing(span, RUN, 30)).toEqual({ from: 30, to: 70 });
    expect(showing(span, RUN, 180)).toEqual({ from: 140, to: 180 });
    expect(showing(span, RUN, 0)).toEqual({ from: 0, to: 40 });
  });
});
