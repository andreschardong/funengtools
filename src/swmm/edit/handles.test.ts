// The handles of a link and of an outline on the map.
import { describe, expect, it } from 'vitest';
import { bendHandles, bendIsStraight, centreOf, cornerHandles, cornerIsStraight, handleAt, offStretch, pulled } from './handles';

const at = (x: number, y: number): { x: number; y: number } => ({ x, y });

describe('the handles of a link', () => {
  it('has one place for a new bend on a straight link, in its middle', () => {
    expect(bendHandles([at(0, 0), at(100, 0)])).toEqual([{ at: at(50, 0), kind: 'fresh', index: 0 }]);
  });

  it('has its bends, and a place for a new one on every stretch', () => {
    // From the node, a bend at (100, 0), another at (100, 60), to the node at (200, 60).
    expect(bendHandles([at(0, 0), at(100, 0), at(100, 60), at(200, 60)])).toEqual([
      { at: at(50, 0), kind: 'fresh', index: 0 },
      { at: at(100, 0), kind: 'point', index: 0 },
      { at: at(100, 30), kind: 'fresh', index: 1 },
      { at: at(100, 60), kind: 'point', index: 1 },
      { at: at(150, 60), kind: 'fresh', index: 2 },
    ]);
  });

  it('has no place for a new bend between two points on one spot', () => {
    expect(bendHandles([at(0, 0), at(0, 0)])).toEqual([]);
    expect(bendHandles([at(5, 5)])).toEqual([]);
  });

  it('has no place for a new bend on a stretch that is too short for one', () => {
    // A stretch of 20 and one of 100, with 28 as the least.
    expect(bendHandles([at(0, 0), at(20, 0), at(120, 0)], 28)).toEqual([
      { at: at(20, 0), kind: 'point', index: 0 },
      { at: at(70, 0), kind: 'fresh', index: 1 },
    ]);
  });
});

describe('the handles of an outline', () => {
  const square = [at(0, 0), at(100, 0), at(100, 100), at(0, 100)];

  it('has its corners, the middle of every side, and its own middle', () => {
    const handles = cornerHandles(square);
    expect(handles.filter(({ kind }) => kind === 'point').map(({ at: place, index }) => [place.x, place.y, index])).toEqual([[0, 0, 0], [100, 0, 1], [100, 100, 2], [0, 100, 3]]);
    // The side that closes the outline has its new corner after the last one.
    expect(handles.filter(({ kind }) => kind === 'fresh').map(({ at: place, index }) => [place.x, place.y, index])).toEqual([[50, 0, 1], [100, 50, 2], [50, 100, 3], [0, 50, 4]]);
    expect(handles.at(-1)).toEqual({ at: at(50, 50), kind: 'whole', index: -1 });
    expect(centreOf(square)).toEqual(at(50, 50));
  });

  it('leaves the short sides without a place for a new corner', () => {
    const slab = [at(0, 0), at(100, 0), at(100, 10), at(0, 10)];
    expect(cornerHandles(slab, 28).filter(({ kind }) => kind === 'fresh').map(({ index }) => index)).toEqual([1, 3]);
  });

  it('has nothing to take hold of where there is no outline', () => {
    expect(cornerHandles([])).toEqual([]);
    expect(cornerHandles([at(1, 1), at(2, 2)]).map(({ kind }) => kind)).toEqual(['point', 'fresh', 'point', 'fresh']);
  });
});

describe('the handle under a place', () => {
  const handles = bendHandles([at(0, 0), at(100, 0), at(100, 60)]);

  it('is the nearest one within reach, and none beyond it', () => {
    expect(handleAt(handles, at(98, 3), 10)).toEqual({ at: at(100, 0), kind: 'point', index: 0 });
    expect(handleAt(handles, at(52, -2), 10)).toEqual({ at: at(50, 0), kind: 'fresh', index: 0 });
    expect(handleAt(handles, at(50, 40), 10)).toBeNull();
  });

  it('is the bend that is there before the place for a new one, where both are in reach', () => {
    // A stretch 8 long: its middle is 4 from the bend. The place is nearer to the middle, and the bend still wins.
    const short = bendHandles([at(0, 0), at(8, 0), at(108, 0)]);
    expect(handleAt(short, at(5, 0), 10)).toEqual({ at: at(8, 0), kind: 'point', index: 0 });
  });

  it('is the side of a narrow outline and not its middle, where the side is the nearer', () => {
    // An outline 100 by 20: the middle of a long side is 10 from the middle of the outline.
    const narrow = cornerHandles([at(0, 0), at(100, 0), at(100, 20), at(0, 20)]);
    expect(handleAt(narrow, at(50, 1), 14)).toEqual({ at: at(50, 0), kind: 'fresh', index: 1 });
    expect(handleAt(narrow, at(50, 9), 14)).toEqual({ at: at(50, 10), kind: 'whole', index: -1 });
    expect(handleAt(narrow, at(97, 3), 14)).toEqual({ at: at(100, 0), kind: 'point', index: 1 });
  });
});

describe('a handle pulled to a place', () => {
  const bends = [at(100, 0), at(100, 60)];

  it('moves the bend that it is', () => {
    expect(pulled(bends, { kind: 'point', index: 1 }, at(120, 70))).toEqual([at(100, 0), at(120, 70)]);
  });

  it('puts a new bend where the stretch was taken hold of', () => {
    expect(pulled(bends, { kind: 'fresh', index: 0 }, at(40, 20))).toEqual([at(40, 20), at(100, 0), at(100, 60)]);
    expect(pulled(bends, { kind: 'fresh', index: 1 }, at(110, 30))).toEqual([at(100, 0), at(110, 30), at(100, 60)]);
    expect(pulled(bends, { kind: 'fresh', index: 2 }, at(150, 70))).toEqual([at(100, 0), at(100, 60), at(150, 70)]);
    expect(pulled([], { kind: 'fresh', index: 0 }, at(1, 2))).toEqual([at(1, 2)]);
  });

  it('takes every corner along by as much as the middle went', () => {
    expect(pulled([at(0, 0), at(10, 0), at(10, 10)], { kind: 'whole', index: -1 }, at(25, 3), at(5, 5))).toEqual([at(20, -2), at(30, -2), at(30, 8)]);
  });

  it('leaves the list that it was given as it was', () => {
    const before = [at(1, 1), at(2, 2)];
    pulled(before, { kind: 'point', index: 0 }, at(9, 9));
    pulled(before, { kind: 'fresh', index: 1 }, at(9, 9));
    expect(before).toEqual([at(1, 1), at(2, 2)]);
  });
});

describe('a bend or a corner that does nothing', () => {
  it('measures how far a place is from a stretch, and from its ends beyond them', () => {
    expect(offStretch(at(50, 7), at(0, 0), at(100, 0))).toBe(7);
    expect(offStretch(at(-3, 4), at(0, 0), at(100, 0))).toBe(5);
    expect(offStretch(at(103, -4), at(0, 0), at(100, 0))).toBe(5);
    expect(offStretch(at(3, 4), at(0, 0), at(0, 0))).toBe(5);
  });

  it('is a bend on the straight line between its neighbours', () => {
    const path = [at(0, 0), at(50, 2), at(100, 0), at(100, 60)];
    expect(bendIsStraight(path, 0, 3)).toBe(true);
    expect(bendIsStraight(path, 0, 1)).toBe(false);
    // The second bend is a real corner.
    expect(bendIsStraight(path, 1, 3)).toBe(false);
    expect(bendIsStraight(path, 2, 3)).toBe(false);
    // A bend pulled past the node is not between its neighbours.
    expect(bendIsStraight([at(0, 0), at(-40, 0), at(100, 0)], 0, 3)).toBe(false);
  });

  it('is a corner on the line between its neighbours, but an outline keeps three', () => {
    const outline = [at(0, 0), at(50, 1), at(100, 0), at(100, 100), at(0, 100)];
    expect(cornerIsStraight(outline, 1, 3)).toBe(true);
    expect(cornerIsStraight(outline, 2, 3)).toBe(false);
    // The first corner has the last one before it.
    expect(cornerIsStraight([at(0, 50), at(0, 0), at(100, 0), at(100, 100), at(0, 100)], 0, 3)).toBe(true);
    expect(cornerIsStraight([at(0, 0), at(50, 1), at(100, 0)], 1, 3)).toBe(false);
  });
});
