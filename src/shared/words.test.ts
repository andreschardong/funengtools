import { describe, expect, it } from 'vitest';
import {
  NB, clockName, depthName, hardestName, rainName, sideName, waitName,
} from './words';

const plain = (text: string): string => text.replaceAll(NB, ' ');

describe('names', () => {
  it('have units that fit the size of depths and sides', () => {
    expect([0.034, 0.5, 0.994, 0.996, 1.25, 1.5].map((depth) => plain(depthName(depth)))).toEqual(['3 cm', '50 cm', '99 cm', '1 m', '1.25 m', '1.5 m']);
    expect([7.24, 9.94, 9.96, 58.2, 279.4].map((side) => plain(sideName(side)))).toEqual(['7.2 m', '9.9 m', '10 m', '58 m', '279 m']);
  });

  it('tell the time', () => {
    expect([10, 53, 60, 79, 119, 120, 750, 1440].map((minutes) => plain(rainName(minutes)))).toEqual(['10 minutes', '53 minutes', '1 hour', '79 minutes', '119 minutes', '2 hours', '12.5 hours', '24 hours']);
    expect([0.2, 1.2, 52.4, 59.8, 61, 89.4, 90, 210, 600, 2849, 2880, 14_500].map((minutes) => plain(waitName(minutes)))).toEqual(['1 minute', '1 minute', '52 minutes', '1 hour', '61 minutes', '89 minutes', '1.5 hours', '3.5 hours', '10 hours', '47 hours', '2 days', '10 days']);
    expect([0, 0.99, 53.9, 60, 130, 1439, 1440, 1700].map((minutes) => plain(clockName(minutes)))).toEqual(['0 min', '0 min', '53 min', '1 h 0 min', '2 h 10 min', '23 h 59 min', '1 d 0 h', '1 d 4 h']);
  });

  it('say which rain of one length is meant', () => {
    expect([53, 60, 150].map((minutes) => plain(hardestName(minutes, 2)))).toEqual(['The hardest 53 minutes in 2 years on average', 'The hardest hour in 2 years on average', 'The hardest 2.5 hours in 2 years on average']);
  });
});
