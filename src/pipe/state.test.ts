import { describe, expect, it } from 'vitest';
import { pipeFor } from '../shared/links';
import { EXAMPLE, readQuestion, writeQuestion } from './state';
import type { Question } from './state';

describe('the address', () => {
  it('opens the pipe it was written for', () => {
    const question: Question = {
      flow: '1.24', unit: 'm3', material: 'steel', roughness: '0.022', slope: '0.5', size: 1200,
    };
    expect(writeQuestion(question)).toBe('?flow=1.24&unit=m3&pipe=steel&n=0.022&slope=0.5&mm=1200');
    expect(readQuestion(writeQuestion(question) as string)).toEqual(question);
    expect(readQuestion(writeQuestion(EXAMPLE) as string)).toEqual(EXAMPLE);
  });

  it.each(['', '?flow=&pipe=&n=&slope=', '?flow=-3&pipe=clay&n=9&slope=0&mm=77', '?pipe=__proto__&unit=m3&mm=Infinity'])('falls back to the example for "%s"', (search) => {
    expect(readQuestion(search)).toEqual(EXAMPLE);
  });

  it('takes the roughness and the sizes of the material', () => {
    expect(readQuestion('?flow=9&pipe=paved&mm=1050')).toEqual({ ...EXAMPLE, flow: '9', material: 'paved', roughness: '0.02' });
    expect(readQuestion('?flow=9&pipe=smooth&mm=1050').size).toBe(1050);
  });

  it('is not written while a part of it is not a number', () => {
    for (const broken of [{ flow: '' }, { roughness: 'x' }, { slope: '0' }]) expect(writeQuestion({ ...EXAMPLE, ...broken })).toBeNull();
  });

  it('takes a flow from another tool', () => {
    expect([254.3, 0.03519, 999.4, 999.6, 118_200].map((flow) => pipeFor(flow).split('?')[1])).toEqual(['flow=254', 'flow=0.0352', 'flow=999', 'flow=1&unit=m3', 'flow=118&unit=m3']);
    expect(readQuestion('?flow=1.24&unit=m3')).toEqual({ ...EXAMPLE, flow: '1.24', unit: 'm3' });
  });
});
