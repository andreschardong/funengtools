// The formulas of named values: how much of each SWMM reads. The engine is the judge, by a rule that acts only where the
// formula comes to the number that is expected.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EXAMPLE } from '../app/example';
import { runCore } from '../engine/core';
import { readFormula } from './formula';

const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
/** Maple Court for a quarter of an hour, from the first of July 2026 on: the month M is 7, and the day of the week D, a Wednesday, is 4. */
const SHORT = `${EXAMPLE.replace(/^(END_TIME\s+)\S+/m, (_all, head: string) => `${head}00:15:00`)}\n[REPORT]\nCONTROLS YES\n\n[CONTROLS]\nVARIABLE M = SIMULATION MONTH\nVARIABLE D = SIMULATION DAY\n`;
const reportOf = async (formula: string, value: number): Promise<string> => (await runCore(
  `${SHORT}EXPRESSION Sum = ${formula}\nRULE T\nIF Sum > ${(value - 0.001).toFixed(4)}\nAND Sum < ${(value + 0.001).toFixed(4)}\nTHEN ORIFICE O1 SETTING = 0.5\n`, new Map(), () => {}, { wasmBinary },
)).report;
const isValue = (word: string): boolean => /^[md]/i.test(word);

/** Formulas from the first thing on that SWMM does not know, and what each comes to. */
const READ: [formula: string, rest: string, value: number, isInside?: true][] = [
  ['M + D * 2', '', 15], ['(M + D) * 2', '', 22], ['M / 2 - D', '', -0.5], ['((M))', '', 7], ['m + d', '', 11],
  // A minus is a sign of its own at the start, and part of the number right behind it where no value stands before it.
  ['-M', '', -7], ['- M + D', '', -3], ['+ M', '', 7], ['-(M + 1)', '', -8], ['M -5', '', 2], ['M-5', '', 2], ['M * -2', '', -14], ['M - -5', '', 12], ['(M + D) - 5', '', 6], ['(M + D)*-2', '', -22],
  ['M ^ 2', '', 49], ['2 ^ -1', '', 0.5], ['2 ^ 3 ^ 2', '', 512], ['.5 * M', '', 3.5], ['1.5e2 + M', '', 157],
  ['sqrt(M + 9)', '', 4], ['SQRT (M + 9)', '', 4], ['log10(100) + step(M - 3)', '', 3], ['abs(-M) - exp(0)', '', 6],
  // The first thing that SWMM does not know ends the formula, where it could end there, and brackets that it stands in.
  ['M × 2', '× 2', 7], ['M + D , 2', ', 2', 11], ['M Gone', 'Gone', 7], ['M = 2', '= 2', 7], ['M + 1 # up', '# up', 8], ['M % 2 + 1', '% 2 + 1', 7],
  ['(M Gone) * 2', 'Gone) * 2', 7, true], ['(M Gone + D) * 2', 'Gone + D) * 2', 11, true], ['(M Gone * 2)', 'Gone * 2)', 14, true], ['(M + 1 %)', '%)', 8, true], ['(M + 1) % 2', '% 2', 8],
];
// A sign beyond ASCII is two or three that SWMM does not know, and only the first of them ends the brackets.
const STOPS = ['(M ×)', '(M ×) * 2', 'step(M\u00a0 - 3)', '(M + D) -5', 'M + × 2', 'M + Gone', 'Gone + M', 'M D', '2M', 'M 2', '(M + 1', 'M + 1)', '(M × 2)', 'sqrt M', 'sqrt', 'M()', '()', 'M +', '* M', 'M * - 2', 'M + + 1', 'cos(M, 2)', '× M'];

describe('how much of a formula SWMM reads', () => {
  it.each(READ)('%s', async (formula, rest, value, isInside) => {
    expect(readFormula(formula, isValue)).toEqual({ stops: false, rest, isInside: isInside === true });
    const report = await reportOf(formula, value);
    expect(report.match(/ERROR \d+[^\n]*/g)).toBeNull();
    expect(report).toContain('Link O1 setting changed to   0.50');
  });

  it.each(STOPS)('SWMM stops at %s', async (formula) => {
    expect(readFormula(formula, isValue).stops).toBe(true);
    expect(await reportOf(formula, 0)).toContain('ERROR 233');
  });
});
