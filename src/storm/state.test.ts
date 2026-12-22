import { describe, expect, it } from 'vitest';
import { EXAMPLE, readStorm, writeStorm } from './state';

const known = (id: string): boolean => ['6158355', '1012055'].includes(id);

describe('the address', () => {
  it('opens the storm it was written for', () => {
    const storm = { depth: '87.5', minutes: 90, station: '1012055' };
    expect(readStorm(writeStorm(storm) as string, known)).toEqual(storm);
    expect(writeStorm(storm)).toBe('?mm=87.5&min=90&station=1012055');
  });

  it('writes a typed decimal comma as a point', () => {
    expect(writeStorm({ ...EXAMPLE, depth: '60,5' })).toContain('mm=60.5&');
  });

  it('writes a thousand without its comma, and reads it either way', () => {
    expect(writeStorm({ ...EXAMPLE, depth: '1,000' })).toContain('mm=1000&');
    expect(readStorm('?mm=1,000', known).depth).toBe('1000');
    expect(readStorm('?mm=1000', known).depth).toBe('1000');
  });

  it('is not written while the depth is not a number', () => {
    expect(writeStorm({ ...EXAMPLE, depth: '' })).toBeNull();
    expect(writeStorm({ ...EXAMPLE, depth: 'abc' })).toBeNull();
  });

  it.each(['', '?', '?mm=&min=&station=', '?mm=-4&min=7&station=nope', '?mm=<b>&min=1e9&station=__proto__', '?mm=99999&min=NaN'])('falls back to the example for "%s"', (search) => {
    expect(readStorm(search, known)).toEqual(EXAMPLE);
  });

  it('keeps the parts it understands', () => {
    expect(readStorm('?mm=25&min=7', known)).toEqual({ ...EXAMPLE, depth: '25' });
  });
});
