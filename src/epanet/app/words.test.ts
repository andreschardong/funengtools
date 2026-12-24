import { describe, expect, it } from 'vitest';
import { amount, momentText, short, timeText } from './words';

describe('the words of the page', () => {
  it('writes three digits, and no crumbs of the solver', () => {
    expect([16.482, 0.684, 0.0912, 0.0091, 0.00000111, -0.00000111, 0, 13490].map(short)).toEqual(['16.5', '0.684', '0.0912', '0.0091', '0', '0', '0', '13,500']);
    expect(amount(1.1421, 'm/s')).toBe('1.14 m/s');
    expect(amount(-0.8864, 'psi')).toBe('−0.886 psi');
  });
  it('writes times as hours of the run, and the clock when it does not start at midnight', () => {
    expect([0, 26100, 112500, 45].map(timeText)).toEqual(['0:00', '7:15', '31:15', '0:00:45']);
    expect(momentText(26100, 0)).toBe('7:15');
    expect(momentText(26100, 8 * 3600)).toContain('15:15');
  });
});
