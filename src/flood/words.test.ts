import { describe, expect, it } from 'vitest';
import type { Pipe } from '../shared/manning';
import { peakFor } from '../shared/runoff';
import { NB } from '../shared/words';
import { outcomeOf } from './outcome';
import type { Outcome, StormOutcome } from './outcome';
import {
  aloneSentence, childSentence, depthName, dryName, headline, leavesSentence, readArea, readSlope, ruleSentence, splitSentence,
} from './words';

const plain = (text: string): string => text.replaceAll(NB, ' ');
const pipe: Pipe = { size: 450, roughness: 0.013, slope: 1 };
const wet = (depth: number, speed = 1): Outcome => ({ piped: 285, street: 100, water: { depth, speed, spread: 4 } });
const dry: Outcome = { piped: 200, street: 0, water: { depth: 0, speed: 0, spread: 0 } };
const tooDeep: Outcome = { piped: 285, street: 9000, water: null };
const RULE = 'On new local streets it wants the water no higher than the crown, the high line in the middle, in storms of up to 100 years. Here that’s 8.5 cm at the curb.';

describe('the answer', () => {
  it.each([
    [dry, 'No, the pipe takes it all'],
    [wet(0.004), 'Only a trickle along the curbs'],
    [wet(0.005), 'Only along the curbs, 1 cm deep'],
    [wet(0.0849), 'Only along the curbs, 8 cm deep'],
    [wet(0.0851), 'Yes, 9 cm deep from curb to curb'],
    [wet(0.1549), 'Yes, 15 cm deep from curb to curb'],
    [wet(0.156), 'Yes, 16 cm deep and over the curbs'],
    [wet(0.264), 'Yes, 26 cm deep and over the curbs'],
    [wet(0.266), 'Yes, 27 cm deep, into the front yards'],
    [wet(0.384), 'Yes, 38 cm deep, into the front yards'],
    [wet(0.386), 'Yes, 39 cm deep, up to the houses'],
    [tooDeep, 'Yes, more than 50 cm deep'],
  ])('is right for each depth', (outcome, expected) => {
    expect(plain(headline(outcome))).toBe(expected);
  });

  it('never says 0 cm', () => {
    expect([0.001, 0.0049, 0.005, 0.0912].map((depth) => plain(depthName(depth)))).toEqual(['less than 1 cm', 'less than 1 cm', '1 cm', '9 cm']);
  });
});

describe('what that means', () => {
  // A storm whose 10 minutes of rain are as many mm as its return period, for a flow that is easy to follow.
  const curve = {
    depth: (y: number) => 10 + y, lower: (y: number) => 9 + y, upper: (y: number) => 11 + y, years: 50, between: null,
  } as unknown as Parameters<typeof peakFor>[1];
  const storm = (years: number, outcome: Outcome): StormOutcome => ({ peak: { ...peakFor([{ hectares: 1, coefficient: 0.5 }], curve, 10, years, false), flow: outcome.piped + outcome.street }, ...outcome });

  it('says where the water goes', () => {
    expect(plain(splitSentence(storm(100, wet(0.1)), null))).toBe('The storm sends 385 L/s to this street. The pipe takes 285 L/s, and the other 100 L/s runs along the curbs.');
    expect(plain(splitSentence(storm(2, dry), 0.62))).toBe('The storm sends 200 L/s to this street, and the pipe takes all of it. It runs 62% full.');
  });

  it('compares it with Toronto’s rule for new local streets', () => {
    expect(plain(ruleSentence(wet(0.08).water, 100))).toBe(`Toronto would. ${RULE}`);
    expect(plain(ruleSentence(wet(0.09).water, 25))).toBe(`Not Toronto. ${RULE}`);
    expect(plain(ruleSentence(null, 100))).toBe(`Not Toronto. ${RULE}`);
    expect(plain(ruleSentence(wet(0.04).water, 2))).toBe('Not Toronto. On new local streets it wants the pipe to take all of a 2-year storm.');
    expect(plain(ruleSentence(wet(0.09).water, 200))).toBe(`Toronto sets no limit for a storm this rare. ${RULE}`);
  });

  it('says whether it could sweep a child away', () => {
    expect(plain(childSentence({ depth: 0.09, speed: 1, spread: 4 }))).toBe('It’s within Toronto’s limit, which is what a 20 kg child can withstand: 32 cm at this speed, 1 m/s. Keep children out anyway. Moving water hides holes and open drains.');
    expect(plain(childSentence({ depth: 0.32, speed: 1, spread: 4 }))).toMatch(/^It’s within/);
    expect(plain(childSentence({ depth: 0.33, speed: 1, spread: 4 }))).toBe('Yes. At this speed, 1 m/s, a 20 kg child can withstand only 32 cm. Toronto takes that as its limit.');
    expect(plain(childSentence({ depth: 0.1, speed: 3.2, spread: 4 }))).toBe('Yes. It runs at 3.2 m/s, faster than anything in Toronto’s table of what a 20 kg child can withstand.');
    expect(plain(childSentence(null))).toBe('Yes. It’s far deeper than a 20 kg child can withstand at the speed it runs.');
  });

  it('is right about water that is deeper than the page goes', () => {
    // On the flattest street the page takes, the water moves slowest. Even there it is too fast to stand in.
    const flattest = outcomeOf(5900, { ...pipe, slope: 0.1 });
    expect(flattest.water?.depth).toBeGreaterThan(0.48);
    expect(childSentence(flattest.water)).toMatch(/^Yes\./);
  });

  it('names the storms that the pipe takes alone', () => {
    const cities = ' Toronto builds the pipes under local streets for the 2-year storm, and Mississauga for the 10-year one.';
    expect(aloneSentence([storm(2, dry), storm(5, dry), storm(10, wet(0.1))])).toBe(`The 5-year storm, but not the 10-year one.${cities}`);
    expect(aloneSentence([storm(2, wet(0.1)), storm(5, wet(0.1))])).toBe(`Not even the 2-year storm.${cities}`);
    expect(aloneSentence([storm(2, dry), storm(5, dry)])).toBe(`Every storm up to the 5-year one.${cities}`);
  });

  it('says what blocked catch basins would do, and what would keep the street dry', () => {
    expect(plain(leavesSentence(wet(0.103)))).toBe('With half of them blocked, the pipe gets only half as much as it can take, and the water on the street gets 10 cm deep.');
    expect(plain(leavesSentence(tooDeep))).toContain('gets more than 50 cm deep.');
    expect(leavesSentence(dry)).toBe('With half of them blocked, the pipe would still get all of it.');
    expect(plain(dryName(675))).toBe('A 675 mm pipe. It would take the whole storm.');
    expect(dryName(null)).toBe('No single pipe here would.');
  });
});

describe('reading what is typed', () => {
  const said = (read: ReturnType<typeof readArea>): string | number => (read.ok ? read.value : plain(read.problem));

  it.each([
    ['3', 3], ['0,5 ha', 0.5], [' 10 hectares', 10],
    ['', 'Type how many hectares drain to the street.'],
    ['three', 'That isn’t an area. Try something like 3.'],
    ['0', 'Type an area above 0.'],
    ['10.1', 'That’s too much for one street. Type an area up to 10 ha.'],
  ])('reads the area "%s"', (text, expected) => {
    expect(said(readArea(text))).toBe(expected);
  });

  it.each([
    ['1', 1], ['0,5 %', 0.5], ['20', 20], ['0.1', 0.1],
    ['', 'Type the street’s slope in %.'],
    ['steep', 'That isn’t a slope. Try something like 1.'],
    ['0.09', 'Type a slope of at least 0.1%. On a flatter street the water just stands.'],
    ['21', 'Type a slope up to 20%. Hardly any street is steeper.'],
  ])('reads the slope "%s"', (text, expected) => {
    expect(said(readSlope(text))).toBe(expected);
  });
});
