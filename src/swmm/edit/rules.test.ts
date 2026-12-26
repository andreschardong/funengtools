// The control rules: read as SWMM reads them, which the engine itself is asked about, and changed a line at a time.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EXAMPLE } from '../app/example';
import { runCore } from '../engine/core';
import { modelOf, parseDoc, writeDoc } from './doc';
import type { Doc } from './doc';
import { remove } from './objects';
import type { Ref } from './objects';
import {
  addClause, addRule, actionText, asksOf, conditionText, fitAction, fitCondition, isNamedIn, mentionsIn, namesFor, removeClause, removeRule, renameRule, ruleLines, rulesOf, rulesText, setClause,
  setJoin, setPriority, setRulesText, stillNamed, subjectsOf, valuesAbove,
} from './rules';
import type { Condition, Subject } from './rules';

const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
/** Maple Court with a pump beside the pond's orifice, its curve, a control curve and a series for a gate. */
const BASE = `${EXAMPLE.replace('[ORIFICES]', '[PUMPS]\nPU1  Pond  MH11  Lift  ON  0  0\n\n[ORIFICES]').replace('[TIMESERIES]', '[TIMESERIES]\nGates  0:00  1\nGates  3:00  0.5').replace('[CURVES]', '[CURVES]\nGate  CONTROL  0  0\nGate  2  1\nLift  PUMP4  0  0\nLift  2  20')}`;
/** The same for two hours, with a gauge that no subcatchment takes its rain from. The report says each time that a rule moves something. */
const QUICK = `${BASE.replace(/^(END_TIME\s+)\S+/m, (_all, head: string) => `${head}02:00:00`).replace(/^(ROUTING_STEP\s+)\S+/m, (_all, head: string) => `${head}30`)
  .replace(/^Gauge .*$/m, '$&\nSecond  INTENSITY  0:10  1.0  TIMESERIES  Other').replace('[TIMESERIES]', '[TIMESERIES]\nOther  0:00  5\nOther  1:00  0')}\n[REPORT]\nCONTROLS YES\n`;
const withRules = (rules: string, base = BASE): Doc => parseDoc(`${base}\n[CONTROLS]\n${rules}\n`);
const must = (outcome: Doc | { problem: string }): Doc => {
  if ('problem' in outcome) throw new Error(outcome.problem);
  return outcome;
};
const problemOf = (outcome: Doc | { problem: string }): string => ('problem' in outcome ? outcome.problem : '');
const stops = async (doc: Doc): Promise<boolean> => /ERROR \d+/.test((await runCore(writeDoc(doc), new Map(), () => {}, { wasmBinary })).report);
const controls = (doc: Doc): string[] => ruleLines(doc);

describe('reading the rules', () => {
  it('reads a rule into its conditions, its actions and its priority', () => {
    const { rules, problems } = rulesOf(withRules('; the gate\nRULE Hold\nIF NODE Pond DEPTH > 1.5  ; nearly full\nAND SIMULATION TIME < 3:00\nOR GAGE Gauge 6-HR_DEPTH >= 20\nTHEN ORIFICE O1 SETTING = 0.25\nAND PUMP PU1 STATUS = ON\nELSE ORIFICE O1 SETTING = 1\nPRIORITY 3'));
    expect(problems).toBe(0);
    expect(rules).toHaveLength(1);
    const [rule] = rules;
    expect(rule).toMatchObject({ name: 'Hold', at: 1, end: 8, priority: '3', priorityAt: 8, problems: [] });
    expect(rule?.clauses.map(({ at, part, join, text }) => [at, part, join, text])).toEqual([
      [2, 'if', null, 'NODE Pond DEPTH > 1.5'], [3, 'if', 'AND', 'SIMULATION TIME < 3:00'], [4, 'if', 'OR', 'GAGE Gauge 6-HR_DEPTH >= 20'],
      [5, 'then', null, 'ORIFICE O1 SETTING = 0.25'], [6, 'then', null, 'PUMP PU1 STATUS = ON'], [7, 'else', null, 'ORIFICE O1 SETTING = 1'],
    ]);
    expect(rule?.clauses[0]?.condition).toEqual({ left: { subject: 'NODE', id: 'Pond', ask: 'DEPTH' }, relation: '>', right: '1.5' });
    expect(rule?.clauses[2]?.condition).toEqual({ left: { subject: 'GAGE', id: 'Gauge', ask: '6-HR_DEPTH' }, relation: '>=', right: '20' });
    expect(rule?.clauses[4]?.action).toEqual({ subject: 'PUMP', id: 'PU1', what: 'STATUS', value: 'ON' });
  });

  it('takes a keyword by its first letters and in any case, as SWMM does, and a name as the model writes it', () => {
    const { rules, problems } = rulesOf(withRules('rule r1\nif nodes pond depths > 1\nthen orifices o1 settings = 0.5\nprioritys 2'));
    expect(problems).toBe(0);
    expect(rules[0]?.clauses[0]?.condition?.left).toEqual({ subject: 'NODE', id: 'Pond', ask: 'DEPTH' });
    expect(rules[0]?.clauses[1]?.action).toEqual({ subject: 'ORIFICE', id: 'O1', what: 'SETTING', value: '0.5' });
    expect(rules[0]?.priority).toBe('2');
  });

  it('reads named values and formulas, and the conditions that look at them', () => {
    const { rules, named, problems } = rulesOf(withRules('VARIABLE Deep = NODE Pond DEPTH\nVARIABLE Hour = SIMULATION CLOCKTIME\nEXPRESSION Half = Deep / 2\nRULE R1\nIF Half > 0.5\nAND Hour > 6:00\nAND NODE MH1 DEPTH < Deep\nTHEN ORIFICE O1 SETTING = 0'));
    expect(problems).toBe(0);
    expect(named.map(({ kind, name, text }) => [kind, name, text])).toEqual([['VARIABLE', 'Deep', 'Deep = NODE Pond DEPTH'], ['VARIABLE', 'Hour', 'Hour = SIMULATION CLOCKTIME'], ['EXPRESSION', 'Half', 'Half = Deep / 2']]);
    // The form has fields for a comparison of a part of the model, and shows the others as written.
    expect(rules[0]?.clauses.map((clause) => clause.condition !== null)).toEqual([false, false, true, false]);
    expect(rulesOf(withRules('VARIABLE DEPTH = NODE Pond DEPTH')).named[0]?.problem).toContain('a word of SWMM\'s own');
    expect(rulesOf(withRules('RULE R1\nIF Hour > 25:00\nTHEN ORIFICE O1 SETTING = 0')).rules[0]?.clauses[0]?.problem).toContain('“Hour”');
  });

  it('says where a rule is out of order, has a line that SWMM does not know, or has the name of another', () => {
    const { rules, stray, problems } = rulesOf(withRules('IF NODE Pond DEPTH > 1\nRULE R1\nTHEN ORIFICE O1 SETTING = 0\nWHEN NODE Pond DEPTH > 1\nRULE R1 again\nIF NODE Pond DEPTH > 1\nOR NODE Pond DEPTH < 0.1\nTHEN ORIFICE O1 SETTING = 0\nOR ORIFICE O1 SETTING = full\nPRIORITY high\nRULE R3\nIF NODE Pond DEPTH > 1\nPRIORITY 1'));
    expect(stray.map(({ at, problem }) => [at, problem])).toEqual([[0, 'This line stands before any rule. A rule begins with RULE and its name.'], [3, expect.stringContaining('SWMM does not know “WHEN”')]]);
    expect(rules[0]?.clauses[0]?.problem).toContain('out of place');
    expect(rules[0]).toMatchObject({ problems: [], idle: 'The rule has no condition yet: a line that begins with IF.' });
    expect(rules[1]?.problems).toEqual(['Another rule is called R1 already. The name of a rule is one word, and “R1 again” is 2.', 'The priority “high” is not a number.']);
    expect(rules[1]?.clauses.map((clause) => clause.problem)).toEqual([null, null, null, 'OR is out of place: a rule goes RULE, IF, THEN, and then ELSE and PRIORITY if it has them.']);
    expect(rules[2]).toMatchObject({ problems: [expect.stringContaining('PRIORITY is out of place')], idle: 'The rule does nothing yet: it has no line that begins with THEN.' });
    expect(problems).toBe(2 + 1 + 2 + 1 + 1);
    expect(rulesOf(parseDoc(EXAMPLE))).toEqual({ rules: [], named: [], stray: [], problems: 0, hazards: 0 });
  });

  it('reads the rules of a file that has the section twice as one', () => {
    const doc = parseDoc(`${BASE}\n[CONTROLS]\nRULE R1\nIF NODE Pond DEPTH > 1\n\n[TAGS]\n\n[CONTROLS]\nTHEN ORIFICE O1 SETTING = 0\n`);
    expect(rulesOf(doc).problems).toBe(0);
    expect(rulesOf(doc).rules[0]?.clauses.map((clause) => clause.at)).toEqual([1, 3]);
    const next = must(setClause(doc, 3, 'ORIFICE O1 SETTING = 0.5'));
    expect(writeDoc(next)).toContain('[CONTROLS]\nTHEN ORIFICE O1 SETTING = 0.5\n');
    expect(controls(must(removeClause(must(addClause(doc, 'R1', 'if')), 1)))).toEqual(['RULE R1', 'IF SIMULATION TIME > 0', '', 'THEN ORIFICE O1 SETTING = 0', '']);
  });
});

/** Clauses that SWMM takes, and clauses that it stops at with what the page says of them. */
const CONDITIONS: [string, string | null][] = [
  ['NODE Pond DEPTH > 1', null], ['NODE Pond DEPTH > NODE MH1 DEPTH', null], ['node pond head >= 99.5', null], ['NODE Pond MAXDEPTH > 1', null], ['NODE Pond VOLUME < 100', null],
  ['NODE Pond INFLOW <> 0', null], ['LINK P1 FLOW > 10', null], ['CONDUIT P1 STATUS = OPEN', null], ['LINK P1 VELOCITY < 3', null], ['LINK P1 FULLFLOW > 0', null],
  ['LINK P1 FULLDEPTH > 0', null], ['LINK P1 LENGTH > 0', null], ['LINK P1 SLOPE > 0', null], ['LINK O1 TIMEOPEN > 1:30', null], ['ORIFICE O1 TIMECLOSED >= 0.5', null],
  ['PUMP PU1 STATUS = ON', null], ['PUMP PU1 SETTING > 0', null], ['PUMP PU1 FLOW > 0', null], ['PUMP P1 STATUS = OFF', null], ['ORIFICE O1 SETTING < 1', null], ['WEIR W1 FLOW > 5', null],
  ['GAGE Gauge INTENSITY > 10', null], ['GAGE Gauge 6-HR_DEPTH > 20', null], ['GAGE Gauge 48-HR_DEPTH > 20', null], ['SIMULATION TIME > 1.5', null], ['SIMULATION TIME > 1:30:00', null],
  ['SIMULATION CLOCKTIME = 22:45:00', null], ['SIMULATION DATE >= 7/1/2026', null], ['SIMULATION MONTH = 7', null], ['SIMULATION DAY <> 1', null], ['SIMULATION DAYOFYEAR > 7/1', null],
  ['SIMULATION DAYOFYEAR < 200', null], ['NODES Pond DEPTHS > 1', null], ['NODE Pond DEPTH > 1 m', null], ['NODE Pond DEPTH > 5°', null], ['SIMULATION CLOCKTIME < 5:00AM', null],
  ['GAGE Gauge 7-HR_DEPTH > 5', null], ['GAGE Gauge 8-HR_DEPTH > ON', null], ['GAGE Gauge 21-HR_DEPTH > 5', null], ['GAGE Gauge 15-HR_DEPTH > 0', null], ['SIMULATION DAYOFYEAR < 365', null],
  ['NODE Nowhere DEPTH > 1', 'The model has no node “Nowhere”.'], ['NODE Pond FLOW > 1', 'Node has no FLOW to look at. It has DEPTH, HEAD, VOLUME, INFLOW or MAXDEPTH.'],
  ['NODE Pond DEPTH == 1', '“==” is not a comparison. SWMM takes =, <>, <, <=, > or >=.'], ['NODE Pond DEPTH > high', '“high” is not a number.'],
  ['TANK Pond DEPTH > 1', 'SWMM does not know “TANK” as a thing to look at. It takes GAGE, NODE, LINK, CONDUIT, PUMP, ORIFICE, WEIR, OUTLET or SIMULATION.'],
  ['LINK P1 SETTING > 0', 'Link has no SETTING to look at.'], ['ORIFICE O1 STATUS = OPEN', 'Orifice has no STATUS to look at.'], ['PUMP PU1 DEPTH > 0', 'Pump has no DEPTH to look at.'],
  ['GAGE Gauge 49-HR_DEPTH > 1', 'A rain gauge has its INTENSITY and its depth over the past 1 to 48 hours'], ['GAGE Gauge DEPTH > 1', '“DEPTH” is neither.'],
  ['GAGE Pond INTENSITY > 1', 'The model has no rain gauge “Pond”.'], ['SIMULATION DEPTH > 1', 'The run has no DEPTH to look at. It has TIME, CLOCKTIME, DATE, MONTH, DAY or DAYOFYEAR.'],
  ['SIMULATION MONTH = 13', '“13” is not a month'], ['SIMULATION DAY = 8', '“8” is not a day of the week'], ['SIMULATION DATE > tomorrow', '“tomorrow” is not a date. Write month/day/year, as in 7/1/2026.'],
  ['SIMULATION TIME > soon', '“soon” is not a time.'], ['SIMULATION DAYOFYEAR > 400', '“400” is not a day of the year'], ['CONDUIT P1 STATUS = MAYBE', '“MAYBE” is not a status.'],
  ['NODE Pond DEPTH >', 'The condition is not complete.'], ['NODE Pond DEPTH > 1 AND NODE MH1 DEPTH > 2', '“AND” begins another clause, and a clause has a line of its own.'],
  ['NODE Pond DEPTH > LINK Nowhere FLOW', 'The model has no link “Nowhere”.'], ['NODE Pond DEPTH > 1 or so', '“or” begins another clause, and a clause has a line of its own.'],
  ['GAGE Gauge 6-HR_DEPTH > deep', '“deep” is not a number.'], ['SIMULATION DAYOFYEAR < 366', '“366” is not a day of the year'],
  ['SIMULATION DAYOFYEAR > 13/45', '“13/45” is not a day of the year'], ['SIMULATION DAYOFYEAR > 2/30', '“2/30” is not a day of the year'],
  ['GAGE Gauge 8-HR_DEPTH > 5', 'SWMM takes what stands beside the rain of 8 hours for a status, and stops at “5”. Ask for the rain of 12 or 24 hours.'],
  ['GAGE Gauge 16-HR_DEPTH > 5', 'SWMM takes what stands beside the rain of 16 hours for a date, and stops at “5”.'], ['GAGE Gauge 20-HR_DEPTH > 13', 'beside the rain of 20 hours for a month, and stops at “13”.'],
];
const ACTIONS: [string, string | null][] = [
  ['ORIFICE O1 SETTING = 0.5', null], ['WEIR W1 SETTING = 0', null], ['PUMP PU1 STATUS = OFF', null], ['PUMP PU1 SETTING = 1.2', null], ['CONDUIT P1 STATUS = CLOSED', null],
  ['ORIFICE O1 SETTING = CURVE Gate', null], ['ORIFICE O1 SETTING = TIMESERIES Gates', null], ['ORIFICE O1 SETTING = PID 0.1 0 0', null], ['orifice o1 setting = 1', null],
  ['PUMP PU1 SETTING = CURVE Gate', null],
  ['ORIFICE O1 SETTING = 1.5', 'The setting of an orifice goes from 0, shut, to 1, fully open. “1.5” is outside that.'], ['ORIFICE O1 STATUS = OPEN', 'An orifice takes a SETTING, from 0, shut, to 1, fully open.'],
  ['CONDUIT P1 SETTING = 0.5', 'A conduit can only be opened and closed: STATUS = OPEN or CLOSED.'], ['CONDUIT O1 STATUS = OPEN', 'O1 is an orifice, not a conduit.'],
  ['PUMP O1 STATUS = ON', 'O1 is an orifice, not a pump.'], ['LINK P1 STATUS = OPEN', 'An action is taken on a CONDUIT, a PUMP, an ORIFICE, a WEIR or an OUTLET, and “LINK” is none of them.'],
  ['NODE Pond DEPTH = 1', '“NODE” is none of them.'], ['PUMP PU1 STATUS = OPEN', 'A pump is ON or OFF, not “OPEN”.'], ['CONDUIT P1 STATUS = ON', 'A conduit is OPEN or CLOSED, not “ON”.'],
  ['PUMP PU1 FLOW = 3', 'A pump takes STATUS = ON or OFF, or a SETTING.'], ['ORIFICE O1 SETTING = CURVE Nowhere', 'The model has no curve “Nowhere”.'],
  ['ORIFICE O1 SETTING = TIMESERIES Nowhere', 'The model has no time series “Nowhere”.'], ['ORIFICE O1 SETTING = TIMESERIES Storm', 'Storm is the rain of Gauge, and SWMM does not let a rule use the series of a rain gauge.'],
  ['ORIFICE O1 SETTING = PID 1 2', 'PID is followed by three numbers'], ['ORIFICE Nowhere SETTING = 1', 'The model has no link “Nowhere”.'], ['ORIFICE O1 SETTING =', 'The action is not complete.'],
  ['ORIFICE O1 SETTING = wide', '“wide” is not a setting'], ['ORIFICE O1 SETTING = 0.5 AND WEIR W1 SETTING = 1', '“AND” begins another clause'],
  ['PUMP PU1 STATUS = OFF AND WEIR W1 SETTING = 1', '“AND” begins another clause'], ['CONDUIT P1 STATUS = OPEN or so', '“or” begins another clause'],
  ['ORIFICE O1 SETTING = CURVE Gate PRIORITY 1', '“PRIORITY” begins another clause'], ['ORIFICE O1 SETTING = PID 1 0 0 ELSE', '“ELSE” begins another clause'],
];

describe('what SWMM would stop at', () => {
  it.each(CONDITIONS)('condition: %s', async (text, problem) => {
    const doc = withRules(`RULE T\nIF ${text}\nTHEN ORIFICE O1 SETTING = 1`);
    const read = rulesOf(doc);
    if (problem === null) expect(read.rules[0]?.clauses[0]?.problem).toBeNull();
    else expect(read.rules[0]?.clauses[0]?.problem).toContain(problem);
    expect(read).toMatchObject({ problems: problem === null ? 0 : 1, hazards: 0 });
    // The engine is the judge of what a clause may say.
    expect(await stops(doc)).toBe(problem !== null);
  });

  it.each(ACTIONS)('action: %s', async (text, problem) => {
    const doc = withRules(`RULE T\nIF SIMULATION TIME > 0\nTHEN ${text}`);
    const read = rulesOf(doc);
    if (problem === null) expect(read.rules[0]?.clauses[1]?.problem).toBeNull();
    else expect(read.rules[0]?.clauses[1]?.problem).toContain(problem);
    expect(read).toMatchObject({ problems: problem === null ? 0 : 1, hazards: 0 });
    expect(await stops(doc)).toBe(problem !== null);
  });

  const TWO_NAMES = 'SWMM takes “Q10” for the named value Q1, because the word begins with that name. Give Q1 another name.';
  it.each([
    ['a value whose name begins the word NODE', 'VARIABLE N = SIMULATION TIME', 'NODE Pond DEPTH > 1', 'SWMM takes “NODE” for the named value N, because the word begins with that name. Give N another name.'],
    ['a value of another kind beside a name that is taken for another', 'VARIABLE Q1 = SIMULATION DATE\nVARIABLE Q10 = NODE Pond DEPTH', 'Q10 > 1.5', TWO_NAMES],
    ['a word that is wrong beside either name', 'VARIABLE Q1 = SIMULATION TIME\nVARIABLE Q10 = SIMULATION MONTH', 'Q10 > high', '“high” is not a month: a number from 1 to 12.'],
    ['a comparison beside such a name', 'VARIABLE Q1 = SIMULATION TIME\nVARIABLE Q10 = SIMULATION MONTH', 'Q10 == 5', '“==” is not a comparison. SWMM takes =, <>, <, <=, > or >=.'],
    ['a word beside a name that no value has', 'VARIABLE Q1 = SIMULATION TIME', 'Q10 > high', '“high” is not a time. Write hours as a number, 1.5, or as hours and minutes, 1:30.'],
    ['a time beside a formula that has the name of a value', 'VARIABLE X = SIMULATION TIME\nEXPRESSION X = X * 24', 'X > 1:30', '“1:30” is not a number.'],
    ['a gauge that no subcatchment looks at beside a word', '', 'GAGE Second INTENSITY > high', '“high” is not a number.'],
  ])('says why SWMM stops at %s', async (_what, before, condition, says) => {
    const doc = withRules(`${before}\nRULE T\nIF ${condition}\nTHEN ORIFICE O1 SETTING = 1`, QUICK);
    expect(rulesOf(doc)).toMatchObject({ problems: 1, hazards: 0 });
    expect(rulesOf(doc).rules[0]?.clauses[0]?.problem).toBe(says);
    expect(await stops(doc)).toBe(true);
  });

  it.each([
    ['A + B) * 2', 'SWMM cannot read the formula. Look at its brackets, and at the signs between its parts.'],
    ['(A + B) -5', 'SWMM takes a minus right before a number for its sign, and then has two numbers with nothing between them. Put a blank after the minus that follows the bracket.'],
    ['A + C * 2', '“C” is no function of SWMM, and no named value that stands above the formula.'],
    ['(A × B) + 1', 'SWMM does not know “×” in a formula. Between numbers, named values and functions it takes brackets and + - * / ^.'],
    ['step(A\u00a0 - B)', 'The blank between “step(A” and “-” is one that does not break, as web pages have them, and SWMM takes it for a letter. Type it again.'],
    // SWMM reads forty words of a line, and here the fortieth is a plus.
    [`- ${'1 + '.repeat(25)}1`, 'SWMM cannot read the formula.'],
  ])('says why SWMM stops at the formula %s', async (formula, says) => {
    const doc = withRules(`VARIABLE A = SIMULATION MONTH\nVARIABLE B = SIMULATION DAY\nEXPRESSION Sum = ${formula}`, QUICK);
    expect(rulesOf(doc).problems).toBe(1);
    expect(rulesOf(doc).named[2]?.problem).toContain(says);
    expect(await stops(doc)).toBe(true);
  });

  it.each(['Nível', 'Pond-depth', 'Pond.2'])('says that a formula cannot have the name %s, which a condition can', async (name) => {
    const value = `VARIABLE ${name} = SIMULATION MONTH`;
    expect(rulesOf(withRules(T(`${name} > 5`, value), QUICK))).toMatchObject({ problems: 0, hazards: 0 });
    expect(await acts(T(`${name} > 5`, value))).toBe(true);
    const doc = withRules(`${value}\nEXPRESSION Twice = ${name} * 2`, QUICK);
    expect(rulesOf(doc).named[1]?.problem).toBe(`In a formula SWMM knows a value only by a name of the letters A to Z, digits and _ that begins with no digit. Give ${name} another name.`);
    expect(await stops(doc)).toBe(true);
  });

  it.each([
    ['a rule out of order', 'RULE T\nTHEN ORIFICE O1 SETTING = 1\nIF SIMULATION TIME > 0'], ['a line before any rule', 'IF SIMULATION TIME > 0'], ['a word that is no keyword', 'RULE T\nWHEN SIMULATION TIME > 0'],
    ['two rules of one name', 'RULE T\nIF SIMULATION TIME > 0\nTHEN ORIFICE O1 SETTING = 1\nRULE T\nIF SIMULATION TIME > 0\nTHEN ORIFICE O1 SETTING = 1'],
    ['a priority that is no number', 'RULE T\nIF SIMULATION TIME > 0\nTHEN ORIFICE O1 SETTING = 1\nPRIORITY high'], ['a priority of two numbers', 'RULE T\nIF SIMULATION TIME > 0\nTHEN ORIFICE O1 SETTING = 1\nPRIORITY 1 2'],
    ['an OR among the actions', 'RULE T\nIF SIMULATION TIME > 0\nTHEN ORIFICE O1 SETTING = 1\nOR WEIR W1 SETTING = 1'],
    ['a name of two words', 'RULE T two\nIF SIMULATION TIME > 0\nTHEN ORIFICE O1 SETTING = 1'], ['a named value with a word of SWMM', 'VARIABLE DEPTH = NODE Pond DEPTH'],
    ['two names that differ in their capitals', 'RULE T\nIF SIMULATION TIME > 0\nTHEN ORIFICE O1 SETTING = 1\nRULE t\nIF SIMULATION TIME > 0\nTHEN ORIFICE O1 SETTING = 1'],
    ['a value of a node that is not there', 'VARIABLE Deep = NODE Nowhere DEPTH'], ['a value with no equals sign', 'VARIABLE Deep is NODE Pond DEPTH'], ['a formula of nothing', 'EXPRESSION Half ='],
  ])('the engine stops at %s, and so does the page', async (_what, rules) => {
    const doc = withRules(rules, QUICK);
    expect(rulesOf(doc).problems).toBeGreaterThan(0);
    expect(await stops(doc)).toBe(true);
  });

  it.each([
    ['a rule with a name alone', 'RULE T', 'The rule has no condition yet: a line that begins with IF.'],
    ['a rule that does nothing', 'RULE T\nIF SIMULATION TIME > 0', 'The rule does nothing yet: it has no line that begins with THEN.'],
    ['an equals sign that is not alone', 'VARIABLE Deep =to NODE Pond DEPTH\nRULE T\nIF Deep > 1\nTHEN ORIFICE O1 SETTING = 1', null],
    ['the series of a gauge that no subcatchment looks at', 'RULE T\nIF SIMULATION TIME > 0\nTHEN ORIFICE O1 SETTING = TIMESERIES Other', null],
  ])('the engine runs with %s, and the page says so', async (_what, rules, idle) => {
    const doc = withRules(rules, QUICK);
    expect(rulesOf(doc)).toMatchObject({ problems: 0, hazards: 0 });
    expect(rulesOf(doc).rules[0]?.idle).toBe(idle);
    expect(await stops(doc)).toBe(false);
  });

  it('knows a pump or a gate only below its own section, and puts the rules there with the next change', async () => {
    const early = parseDoc(QUICK.replace('[PUMPS]', '[CONTROLS]\nRULE T\nIF ORIFICE O1 FLOW > 0\nTHEN ORIFICE O1 SETTING = 0.5\nELSE CONDUIT P1 STATUS = OPEN\n\n[PUMPS]'));
    const [looks, acts, other] = rulesOf(early).rules[0]?.clauses ?? [];
    expect([looks?.problem, other?.problem]).toEqual([null, null]);
    expect(acts?.problem).toBe('The rules stand above O1 in the file, and there SWMM does not know yet that it is an orifice. The next change to the rules puts them below it.');
    expect(await stops(early)).toBe(true);
    for (const next of [must(setClause(early, 2, 'ORIFICE O1 SETTING = 0.6')), must(setPriority(early, 'T', '1')), must(renameRule(early, 'T', 'Gate')), must(setRulesText(early, 'RULE T\nIF SIMULATION TIME > 0\nTHEN WEIR W1 SETTING = 0.5'))]) {
      expect(rulesOf(next).problems).toBe(0);
      const sections = next.parts.map(({ name }) => name);
      expect(sections.indexOf('CONTROLS')).toBeGreaterThan(sections.indexOf('WEIRS'));
      expect(await stops(next)).toBe(false);
    }
  });

  it('puts the rules below every kind of pump and gate, the first rule of a file as well', async () => {
    const own = (name: string): string => new RegExp(`^\\[${name}\\][^[]*`, 'm').exec(QUICK)?.[0] ?? '';
    const late = parseDoc(`${QUICK.replace(own('PUMPS'), '').replace(own('ORIFICES'), '')}\n${own('ORIFICES')}${own('PUMPS')}`);
    const first = addRule(late);
    for (const next of [must('doc' in first ? first.doc : first), must(setRulesText(late, 'RULE T\nIF SIMULATION TIME > 0\nTHEN ORIFICE O1 SETTING = 0.5'))]) {
      expect(rulesOf(next)).toMatchObject({ rules: [{ clauses: [{}, {}] }], problems: 0 });
      expect(next.parts.at(-1)?.name).toBe('CONTROLS');
      expect(await stops(next)).toBe(false);
    }
    const ruled = (name: string): string => `RULE ${name}\nIF SIMULATION TIME > 0\nTHEN OUTLET OL1 SETTING = 0.5\n`;
    const early = parseDoc(`${QUICK}\n[CONTROLS]\n${ruled('T')}\n${ruled('U')}\n[OUTLETS]\nOL1  Pond  MH11  0  FUNCTIONAL/DEPTH  10  0.5  NO\n`);
    expect([rulesOf(early).problems, await stops(early)]).toEqual([2, true]);
    for (const next of [must(setPriority(early, 'T', '1')), must(addClause(early, 'T', 'if')), removeRule(early, 'T')]) expect([rulesOf(next).problems, await stops(next)]).toEqual([0, false]);
  });

  it('is a blank that does not break between two words, but not after a number, and none that is typed', async () => {
    const rule = (condition: string): string => `RULE T\nIF ${condition}\nTHEN ORIFICE O1 SETTING = 0.5`;
    for (const [condition, isWrong] of [['NODE\u00a0Pond DEPTH > 1', true], ['NODE Pond DEPTH >\u00a01', true], ['NODE Pond DEPTH > 1\u00a0', false], ['SIMULATION TIME > 1:00\u00a0', false]] as const) {
      const doc = withRules(rule(condition));
      expect(rulesOf(doc).problems > 0).toBe(isWrong);
      expect(await stops(doc)).toBe(isWrong);
      for (const mended of [must(setRulesText(doc, rule(condition))), must(setClause(doc, 1, condition))]) {
        expect(controls(mended)[1]?.trimEnd()).toBe(`IF ${condition.replace('\u00a0', ' ').trim()}`);
        expect(rulesOf(mended).problems).toBe(0);
        expect(await stops(mended)).toBe(false);
      }
    }
  });

  it('runs rules with named values, formulas and every part of a rule', async () => {
    const doc = withRules('VARIABLE Deep = NODE Pond DEPTH\nEXPRESSION Half = Deep / 2\nRULE R1\nIF Half > 0.5\nAND NODE MH1 DEPTH < Deep\nOR GAGE Gauge 1-HR_DEPTH > 5\nTHEN ORIFICE O1 SETTING = 0.25\nAND PUMP PU1 STATUS = OFF\nELSE ORIFICE O1 SETTING = 1\nAND PUMP PU1 STATUS = ON\nPRIORITY 2');
    expect(rulesOf(doc).problems).toBe(0);
    expect(await stops(doc)).toBe(false);
  });
});

/** Whether the rule T ever moves the orifice in the run of two hours. */
const reportOn = async (rules: string, base = QUICK): Promise<string> => {
  const { report } = await runCore(`${base}\n[CONTROLS]\n${rules}\n`, new Map(), () => {}, { wasmBinary });
  expect(report.match(/ERROR \d+[^\n]*/g) ?? []).toEqual([]);
  return report;
};
const acts = async (rules: string, base = QUICK): Promise<boolean> => /Link O1 setting changed/.test(await reportOn(rules, base));
const T = (condition: string, before = ''): string => `${before}${before && '\n'}RULE T\nIF ${condition}\nTHEN ORIFICE O1 SETTING = 0.3`;
const ACT = (action: string): string => `RULE T\nIF SIMULATION TIME >= 0\nTHEN ${action}`;
/** Rules that SWMM takes for something else than stands there, beside the rule that is meant, written as SWMM reads it. */
const HAZARDS: [string, string, string, string][] = [
  ['the rain of a gauge that no subcatchment looks at', T('GAGE Second INTENSITY > 0'), T('GAGE Gauge INTENSITY > 0'), 'No subcatchment takes its rain from Second, and for a rule SWMM takes the rain of such a gauge for 0, all through the run.'],
  ['a time after noon', T('SIMULATION CLOCKTIME > 0:30PM'), T('SIMULATION CLOCKTIME > 12:30'), 'SWMM takes “0:30PM” for 0:30 and leaves out the rest of it. Write 12:30.'],
  ['a year of two digits', T('SIMULATION DATE > 7/1/26'), T('SIMULATION DATE > 7/1/2026'), 'SWMM takes 7/1/26 for a day of the year 26. Write all four digits of a year.'],
  ['a date for a day of the year', T('SIMULATION DAYOFYEAR >= 7/1/2026'), T('SIMULATION DAYOFYEAR >= 7/1'), 'SWMM takes “7/1/2026” for day 183 of the year. Write month/day, as in 7/1, or a whole number from 1 to 365.'],
  ['a minus from a text program', T('NODE MH1 DEPTH <= −1'), T('NODE MH1 DEPTH <= -1'), 'SWMM takes −1 for 0'],
  ['months from one to another', T('SIMULATION MONTH = 6–8'), T('SIMULATION MONTH >= 6'), 'SWMM takes 6–8 for 6: it reads no further than the –.'],
  ['days of the week from one to another', T('SIMULATION DAY = 2–6'), T('SIMULATION DAY >= 2'), 'SWMM takes 2–6 for 2'],
  ['days of the year from one to another', T('SIMULATION DAYOFYEAR = 150–250'), T('SIMULATION DAYOFYEAR >= 150'), 'SWMM takes 150–250 for 150'],
  ['a time with a blank that does not break', T('SIMULATION TIME < 0.5\u00a0'), T('SIMULATION TIME < 0.5'), 'The blank behind “0.5” is one that does not break, as web pages have them, and SWMM takes it for a letter. Type it again.'],
  ['half an hour with such a blank before its unit', T('SIMULATION TIME < 0.5\u00a0h'), T('SIMULATION TIME < 0.5 h'), 'The blank between “0.5” and “h” is one that does not break, as web pages have them, and SWMM takes it for a letter. Type it again.'],
  ['a depth with such a blank before it', T('NODE Pond DEPTH < \u00a020'), T('NODE Pond DEPTH < 20'), 'The blank before “20” is one that does not break, as web pages have them, and SWMM takes it for a letter. Type it again.'],
  ['a sign behind a time', T('SIMULATION TIME < 0.5°'), T('SIMULATION TIME < 0.5'), 'SWMM takes “0.5°” for 0:00 and leaves out the rest of it. Write hours as a number, 1.5, or as hours and minutes, 1:30.'],
  ['the rain of 15 hours', T('GAGE Gauge 15-HR_DEPTH > 90'), T('GAGE Gauge 12-HR_DEPTH > 90'), 'SWMM takes what stands beside the rain of 15 hours for a time, and does not compare the rain with “90”. Ask for the rain of 12 or 24 hours.'],
  ['an hour after noon behind a blank', T('SIMULATION CLOCKTIME >= 0:30 PM'), T('SIMULATION CLOCKTIME >= 12:30'), 'SWMM takes “0:30 PM” for 0:30 and leaves out the rest of it. Write 12:30.'],
  ['half an hour after midnight', T('SIMULATION CLOCKTIME = 12:30 a.m.'), T('SIMULATION CLOCKTIME = 0:30'), 'SWMM takes “12:30 a.m.” for 12:30 and leaves out the rest of it. Write 0:30.'],
  ['the evening with blanks in PM', T('SIMULATION CLOCKTIME >= 0:30 p. m.'), T('SIMULATION CLOCKTIME >= 12:30'), 'SWMM takes “0:30 p. m.” for 0:30 and leaves out the rest of it. Write 12:30.'],
  ['a difference in a setting', 'RULE T\nIF SIMULATION TIME >= 0\nTHEN ORIFICE O1 SETTING = 1 - 0.7', T('SIMULATION TIME >= 0'), 'SWMM leaves out “- 0.7”: an action ends with its value. SWMM does not reckon there.'],
  ['a sum behind a time', T('SIMULATION TIME >= 1 + 5'), T('SIMULATION TIME >= 6'), 'SWMM leaves out “+ 5”: a condition ends with its value. A line that begins with EXPRESSION reckons with named values.'],
  ['minutes', T('ORIFICE O1 TIMEOPEN >= 30 min'), T('ORIFICE O1 TIMEOPEN >= 0:30'), 'SWMM takes “30 min” for 30:00 and leaves out the rest of it. Write hours as a number, 1.5, or as hours and minutes, 1:30.'],
  ['a depth in the unit of the rain', T('NODE Pond DEPTH < 20 mm'), T('NODE Pond DEPTH < -20'), 'SWMM takes “20 mm” for 20 m: it leaves out what stands behind a number, and reads that in the units of the model.'],
  ['the same behind a blank that does not break', T('NODE Pond DEPTH < 20\u00a0mm'), T('NODE Pond DEPTH < -20'), 'SWMM takes “20 mm” for 20 m: it leaves out what stands behind a number, and reads that in the units of the model.'],
  ['a number in two words', T('NODE MH1 HEAD < 1 000'), T('NODE MH1 HEAD < 1000'), 'SWMM takes “1 000” for 1 m: it leaves out what stands behind a number, and reads that in the units of the model.'],
  ['a slope in percent', T('LINK P1 SLOPE < 20 %'), T('LINK P1 SLOPE < -20'), 'SWMM takes “20 %” for 20: it leaves out what stands behind a number.'],
  ['a sum behind the value', T('NODE Pond DEPTH >= NODE MH1 DEPTH + 50'), T('Above >= 50', 'VARIABLE A = NODE Pond DEPTH\nVARIABLE B = NODE MH1 DEPTH\nEXPRESSION Above = A - B'), 'SWMM leaves out “+ 50”: a condition ends with its value. A line that begins with EXPRESSION reckons with named values.'],
  ['a difference in a named value', T('Diff > 1', 'VARIABLE Diff = NODE Pond HEAD - NODE MH1 HEAD'), T('Diff > 1', 'VARIABLE A = NODE Pond HEAD\nVARIABLE B = NODE MH1 HEAD\nEXPRESSION Diff = A - B'), 'SWMM leaves out “- NODE MH1 HEAD”: a named value is one thing to look at.'],
  ['a day of the month', T('SIMULATION DAYOFMONTH = 1'), T('SIMULATION DATE = 7/1/2026'), 'SWMM takes “DAYOFMONTH” for DAY, the day of the week. It has no day of the month.'],
  ['the state of a link that has none', T('LINK O1 STATUS = OPEN'), T('LINK P1 STATUS = OPEN'), 'SWMM has no STATUS for an orifice, so a condition on it never holds.'],
  ['the setting of a link that has none', T('PUMP P1 SETTING > 0'), T('PUMP PU1 SETTING > 0'), 'SWMM has no SETTING for a conduit, so a condition on it never holds.'],
  ['the velocity in a gate', T('LINK W1 VELOCITY >= 0'), T('LINK P1 VELOCITY >= 0'), 'SWMM has no VELOCITY for a weir, so a condition on it never holds.'],
  ['a word that begins with the name of another value', T('Q10 > 5', 'VARIABLE Q1 = SIMULATION TIME\nVARIABLE Q10 = SIMULATION MONTH'), T('Q10 > 5', 'VARIABLE Q10 = SIMULATION MONTH\nVARIABLE Q1 = SIMULATION TIME'), 'SWMM takes “Q10” for the named value Q1, because the word begins with that name. Give Q1 another name.'],
  ['the same on the right', T('SIMULATION MONTH > Q10', 'VARIABLE Q1 = SIMULATION MONTH\nVARIABLE Q10 = SIMULATION TIME'), T('SIMULATION MONTH > Q10', 'VARIABLE Q10 = SIMULATION TIME'), 'SWMM takes “Q10” for the named value Q1'],
  ['the same of a formula', T('Summed > 5', 'VARIABLE M = SIMULATION MONTH\nEXPRESSION Sum = M - 7\nEXPRESSION Summed = M + 1'), T('Summed > 5', 'VARIABLE M = SIMULATION MONTH\nEXPRESSION Summed = M + 1'), 'SWMM takes “Summed” for the formula Sum'],
  ['the same in a formula', T('Sum > 5', 'VARIABLE Q1 = SIMULATION TIME\nVARIABLE Q10 = SIMULATION MONTH\nEXPRESSION Sum = Q10 * 1'), T('Sum > 5', 'VARIABLE Q10 = SIMULATION MONTH\nEXPRESSION Sum = Q10 * 1'), 'SWMM takes “Q10” for the named value Q1'],
  ['two long names that are alike in their first 32 letters', T('Level_of_the_water_in_the_large_pond > 5', 'VARIABLE Level_of_the_water_in_the_large_pipe = SIMULATION TIME\nVARIABLE Level_of_the_water_in_the_large_pond = SIMULATION MONTH'), T('Level_of_the_water_in_the_large_pond > 5', 'VARIABLE Level_of_the_water_in_the_large_pond = SIMULATION MONTH'), 'SWMM takes “Level_of_the_water_in_the_large_pond” for the named value Level_of_the_water_in_the_large_pipe: it keeps 32 letters of a name, and the two are alike up to there. Give one of them a name that differs sooner.'],
  ['a name that a formula takes for a difference', T('E > 5', 'VARIABLE Level = SIMULATION TIME\nVARIABLE Level-2 = SIMULATION MONTH\nEXPRESSION E = Level-2'), T('E > 5', 'VARIABLE Level = SIMULATION TIME\nVARIABLE Other = SIMULATION MONTH\nEXPRESSION E = Other'), 'In a formula SWMM knows a value only by a name of the letters A to Z, digits and _ that begins with no digit. Give Level-2 another name.'],
  ['a name that a formula takes for a number', T('E > 5', 'VARIABLE 2nd = SIMULATION MONTH\nEXPRESSION E = 2nd'), T('E > 5', 'VARIABLE second = SIMULATION MONTH\nEXPRESSION E = second'), 'that begins with no digit. Give 2nd another name.'],
  ['two values of one name', T('Q > 5', 'VARIABLE Q = SIMULATION TIME\nVARIABLE Q = SIMULATION MONTH'), T('Q > 5', 'VARIABLE Q = SIMULATION MONTH'), 'Another named value is called Q already, and SWMM looks no further than the first.'],
  ['a sign that no formula has', T('Sum > 10', 'VARIABLE M = SIMULATION MONTH\nEXPRESSION Sum = M × 2'), T('Sum > 10', 'VARIABLE M = SIMULATION MONTH\nEXPRESSION Sum = M * 2'), 'SWMM reads the formula only up to “×”, which it does not know, and leaves out the rest.'],
  ['a word in brackets that no formula has', T('Sum > 10', 'VARIABLE M = SIMULATION MONTH\nEXPRESSION Sum = (M times) * 2'), T('Sum > 10', 'VARIABLE M = SIMULATION MONTH\nEXPRESSION Sum = (M) * 2'), 'SWMM does not know “times” in the formula. It takes it for the end of the brackets, and can leave out what stands behind them.'],
  ['a blank in a formula that does not break', T('Sum > 10', 'VARIABLE M = SIMULATION MONTH\nEXPRESSION Sum = M\u00a0 * 2'), T('Sum > 10', 'VARIABLE M = SIMULATION MONTH\nEXPRESSION Sum = M * 2'), 'The blank between “M” and “*” is one that does not break, as web pages have them, and SWMM takes it for a letter. Type it again.'],
  ['a formula without its equals sign', T('Sum > 1', 'VARIABLE M = SIMULATION MONTH\nEXPRESSION Sum M - 5'), T('Sum > 1', 'VARIABLE M = SIMULATION MONTH\nEXPRESSION Sum = M - 5'), 'SWMM passes over “M”: the formula begins two words after its name.'],
  ['a formula of more words than SWMM reads', T('Sum > 20', `EXPRESSION Sum = ${Array.from({ length: 25 }, () => '1').join(' + ')}`), T('Sum > 20', `EXPRESSION Sum = ${Array.from({ length: 25 }, () => '1').join('+')}`), 'SWMM reads 40 words of a line and leaves out the rest of the formula.'],
  // Of two rules that want different things of one link, the first wins where neither has the higher number.
  ['a priority with such a minus', `${T('SIMULATION TIME >= 0')}\nPRIORITY −1\nRULE U\nIF SIMULATION TIME >= 0\nTHEN ORIFICE O1 SETTING = 1`, `${T('SIMULATION TIME >= 0')}\nPRIORITY -1\nRULE U\nIF SIMULATION TIME >= 0\nTHEN ORIFICE O1 SETTING = 1`, 'SWMM takes −1 for 0'],
];

describe('what SWMM takes for something else', () => {
  it.each(HAZARDS)('%s', async (_what, written, meant, says) => {
    const read = rulesOf(withRules(written, QUICK));
    expect(read).toMatchObject({ problems: 0, hazards: 1 });
    const found = [...read.named, ...read.rules, ...read.rules.flatMap(({ clauses }) => clauses)].map(({ hazard }) => hazard).filter((hazard) => hazard !== null);
    expect(found).toEqual([expect.stringContaining(says)]);
    expect(rulesOf(withRules(meant, QUICK))).toMatchObject({ problems: 0, hazards: 0 });
    // The engine is the judge: one of the two rules acts, and the other does not.
    expect(await acts(written)).toBe(!(await acts(meant)));
  });

  it.each<[string, string, more?: number]>([
    [T('NODE Pond\u00a0 DEPTH >= 0'), 'between “Pond” and “DEPTH”'], [T('NODE Pond DEPTH >=\u00a0 0'), 'between “>=” and “0”'], [T('NODE Pond DEPTH > NODE MH1\u00a0 DEPTH'), 'between “MH1” and “DEPTH”'],
    [ACT('ORIFICE O1\u00a0 SETTING = 0.3'), 'between “O1” and “SETTING”'], [T('SIMULATION TIME >= -1\u00a0'), 'behind “-1”'], [T('SIMULATION DAYOFYEAR >= 7/1\u00a0'), 'behind “7/1”'],
    [ACT('ORIFICE O1 SETTING = CURVE Gate\u00a0'), 'behind “Gate”'], [ACT('ORIFICE O1 SETTING = TIMESERIES Gates\u00a0'), 'behind “Gates”'], [T('NODE Pond \u00a0DEPTH >= 0'), 'between “Pond” and “DEPTH”'],
    [T('GAGE Gauge \u00a06-HR_DEPTH >= 0'), 'between “Gauge” and “6-HR_DEPTH”'], [T('SIMULATION CLOCKTIME >= \u202f0:30'), 'between “>=” and “0:30”'], [T('NODE \u00a0 Pond DEPTH >= 0'), 'between “NODE” and “Pond”'],
    [T('NODE Pond\u00a0DEPTH >= 0'), 'between “Pond” and “DEPTH”'], [T('NODE "Pond"\u00a0DEPTH >= 0'), 'between “Pond” and “DEPTH”'], ['RULE T\nIF\u00a0SIMULATION TIME >= 0\nTHEN ORIFICE O1 SETTING = 0.3', 'between “IF” and “SIMULATION”'], [ACT('ORIFICE O1 SETTING =\u00a00.3'), 'between “=” and “0.3”'],
    ['RULE T\nIF SIMULATION TIME >= 0\nTHEN\u00a0ORIFICE O1 SETTING = 0.3', 'between “THEN” and “ORIFICE”'], ['RULE\u00a0T\nIF SIMULATION TIME >= 0\nTHEN ORIFICE O1 SETTING = 0.3', 'between “RULE” and “T”'],
    ['RULE T \u00a0\nIF SIMULATION TIME >= 0\nTHEN ORIFICE O1 SETTING = 0.3', 'behind “T”'], [`${T('SIMULATION TIME >= 0')}\nPRIORITY\u00a01`, 'between “PRIORITY” and “1”'], [`${T('SIMULATION TIME >= 0')}\n\u00a0PRIORITY 1`, 'before “PRIORITY”'],
    [T('Deep >= 0', 'VARIABLE Deep =\u00a0NODE Pond DEPTH'), 'between “=” and “NODE”'], [T('E >= 0', 'VARIABLE Deep = NODE Pond DEPTH\nEXPRESSION E = (Deep\u00a0) * 2'), 'between “(Deep” and “)”'],
    // Web pages indent with one such blank and a plain one behind it, and a line is often there with all of its blanks.
    ['RULE T\n\u00a0 IF SIMULATION TIME >= 0\nTHEN ORIFICE O1 SETTING = 0.3', 'before “IF”'], ['RULE T\nIF SIMULATION TIME >= 0\n  \u00a0\tTHEN ORIFICE O1 SETTING = 0.3', 'before “THEN”'], [`${T('SIMULATION TIME >= 0')}\n\u00a0 PRIORITY 1`, 'before “PRIORITY”'],
    [T('Deep >= 0', '\u00a0 VARIABLE Deep = NODE Pond DEPTH'), 'before “VARIABLE”'], ['RULE T\n\u00a0 \u00a0 IF SIMULATION TIME >= 0\nTHEN ORIFICE O1 SETTING = 0.3', 'before “IF”', 1],
    ['RULE T\nIF\u00a0SIMULATION\u00a0TIME\u00a0>=\u00a00\nTHEN ORIFICE O1 SETTING = 0.3', 'between “IF” and “SIMULATION”', 3], ['RULE T\nIF SIMULATION TIME >= 0\nTHEN\u00a0ORIFICE\u00a0O1\u00a0SETTING\u00a0=\u00a00.3', 'between “THEN” and “ORIFICE”', 4],
    [T('NODE Pond DEPTH\u00a0>=\u00a00'), 'between “DEPTH” and “>=”', 1], [T('Deep >= 0', 'VARIABLE Deep\u00a0=\u00a0NODE Pond DEPTH'), 'between “Deep” and “=”', 1], [`${T('SIMULATION TIME >= 0')}\nPRIORITY 1 \u00a0 \u00a0`, 'behind “1”', 1],
    [T('E >= 0', 'VARIABLE Deep = NODE Pond DEPTH\nEXPRESSION E = (Deep\u00a0*\u00a02)'), 'between “(Deep” and “*”', 1], [T('E >= 0', 'VARIABLE Deep = NODE Pond DEPTH\nEXPRESSION\u00a0E\u00a0=\u00a0Deep\u00a0*\u00a02'), 'between “EXPRESSION” and “E”', 4],
    // The first of the two changes nothing, and is a letter to SWMM all the same.
    [T('NODE\u00a0 Pond\u00a0 DEPTH >= 0'), 'between “NODE” and “Pond”', 1],
  ])('knows a blank that nobody sees where SWMM stops at it: %j', async (rules, where, more = 0) => {
    const { stray, named, rules: [rule] } = rulesOf(withRules(rules, QUICK));
    const [first] = [...stray, ...named, ...(rule?.problems ?? []).map((problem) => ({ problem })), ...(rule?.clauses ?? [])].flatMap(({ problem }) => (problem === null ? [] : [problem]));
    expect(first).toBe(`The blank ${where} is one that does not break, as web pages have them, and SWMM takes it for a letter. ${more > 0 ? `The line has ${more} more of them. Type them again.` : 'Type it again.'}`);
    expect(await stops(withRules(rules, QUICK))).toBe(true);
    const mended = must(setRulesText(withRules(rules, QUICK), rules));
    expect(rulesOf(mended)).toMatchObject({ problems: 0, hazards: 0 });
    expect(await stops(mended)).toBe(false);
  });

  it.each([
    [T('SIMULATION DAY = 9\u00a0'), '“9” is not a day of the week: a number from 1, Sunday, to 7, Saturday.'], [T('NODE Gone\u00a0 DEPTH > 1'), 'The model has no node “Gone”.'], [T('NODE Pond DEPTH =>\u00a0 1'), '“=>” is not a comparison. SWMM takes =, <>, <, <=, > or >=.'],
    [T('NODE Pond DEPTH > 0,5\u00a0'), '“0,5” is not a number.'], [ACT('ORIFICE \u00a0Lost SETTING = 1'), 'The model has no link “Lost”.'], [ACT('ORIFICE O1 SETTING = CURVE None\u00a0'), 'The model has no curve “None”.'],
    // Word processors put one between a number and its unit.
    [T('NODE Pond DEPTH > 0,2\u00a0m'), '“0,2” is not a number.'], [ACT('ORIFICE O1 SETTING = 50\u00a0%'), 'The setting of an orifice goes from 0, shut, to 1, fully open. “50” is outside that.'],
    [T('SIMULATION DATE = 16/7/2024\u00a00:30'), '“16/7/2024” is not a date. Write month/day/year, as in 7/1/2026.'], [T('SIMULATION MONTH = 13\u00a0th'), '“13” is not a month: a number from 1 to 12.'],
    // Two things are wrong, and with another blank one of them is wrong in another way.
    [T('NODE\u00a0Pond DEPTH > 0,2'), 'The model has no node “DEPTH”. The blank between “NODE” and “Pond” is one that does not break, as web pages have them, and SWMM takes it for a letter.'],
    [T('GAGE Gauge 6\u00a0HR_DEPTH > 1,5'), '“1,5” is not a number. The blank between “6” and “HR_DEPTH” is one that does not break, as web pages have them, and SWMM takes it for a letter.'],
  ])('does not blame such a blank for what SWMM stops at without it: %j', async (rules, says) => {
    expect(rulesOf(withRules(rules, QUICK)).rules[0]?.clauses.find(({ problem }) => problem !== null)?.problem).toBe(says);
    for (const text of [rules, rules.replaceAll('\u00a0', ' ')]) expect(await stops(withRules(text, QUICK))).toBe(true);
  });

  it.each<[string, string, string]>([
    [T('NODE \u00a0 DEPTH > 1'), 'between “NODE” and “DEPTH”', 'The model has no node “DEPTH”.'],
    [T('NODE Pond \u00a0 > 1'), 'between “Pond” and “>”', 'Node has no > to look at. It has DEPTH, HEAD, VOLUME, INFLOW or MAXDEPTH.'],
    // Where a number goes, SWMM takes it for 0 and runs.
    [T('NODE Pond DEPTH > \u00a0'), 'behind “>”', 'The condition is not complete. It reads: what to look at, a comparison, and a value.'],
    [ACT('ORIFICE O1 SETTING = \u00a0'), 'behind “=”', 'The action is not complete. It reads: the kind of link, its name, STATUS or SETTING, an equals sign, and the value.'],
    [ACT('ORIFICE O1 SETTING = PID 1 \u00a0 0'), 'between “1” and “0”', 'PID is followed by three numbers: the gain, the integral time and the derivative time, both in minutes.'],
    [`${T('SIMULATION TIME >= 0')}\nPRIORITY \u00a0`, 'behind “PRIORITY”', 'The priority “” is not a number.'],
    [T('SIMULATION TIME >= 0', 'EXPRESSION E \u00a0 1 + 1'), 'between “E” and “1”', 'SWMM passes over “1”: the formula begins two words after its name. Put an equals sign there, with a blank on both sides.'],
  ])('blames a blank that is a word of its own, and says what else is wrong once it is out: %j', async (written, where, wrong) => {
    const saidOf = (rules: string): (string | null)[] => {
      const { named, rules: [rule] } = rulesOf(withRules(rules, QUICK));
      return [...named, { problem: rule?.problems[0] ?? null, hazard: rule?.hazard ?? null }, ...(rule?.clauses ?? [])].map(({ problem, hazard }) => problem ?? hazard).filter((says) => says !== null);
    };
    expect(saidOf(written)).toEqual([`The blank ${where} is one that does not break, as web pages have them, and SWMM takes it for a letter. Type it again.`]);
    const next = written.replace('\u00a0', ' ');
    expect(saidOf(next)).toEqual([wrong]);
    for (const rules of [written, next]) expect(await stops(withRules(rules, QUICK))).toBe(rulesOf(withRules(rules, QUICK)).problems > 0);
  });

  it('does not blame a blank in a name for what else is wrong with the name', async () => {
    const also = (left: string, right: string): string => ` The blank between “${left}” and “${right}” is one that does not break, as web pages have them, and SWMM takes it for a letter.`;
    const twice = `${T('SIMULATION TIME >= 0')}\n${T('SIMULATION TIME >= 1')}`.replaceAll('RULE T', 'RULE My\u00a0Rule');
    expect(rulesOf(withRules(twice, QUICK)).rules.map(({ problems }) => problems)).toEqual([[], [`Another rule is called My Rule already.${also('My', 'Rule')}`]]);
    const named = T('E >= 0', 'VARIABLE Deep\u00a02 = NODE Pond DEPTH\nEXPRESSION E = Deep\u00a02 * 2');
    expect(rulesOf(withRules(named, QUICK)).named.map(({ problem }) => problem)).toEqual([null, `In a formula SWMM knows a value only by a name of the letters A to Z, digits and _ that begins with no digit. Give Deep 2 another name.${also('Deep', '2')}`]);
    for (const rules of [twice, named]) expect(await stops(withRules(rules, QUICK))).toBe(true);
  });

  it.each([
    ['\u00a0', '', 'The line looks empty, and has a blank that does not break, as web pages have them. SWMM takes it for a word. Take the line out.'],
    [' \u00a0 \u00a0', '', 'The line looks empty, and has a blank that does not break, as web pages have them. SWMM takes it for a word. Take the line out.'],
    ['\u00a0; when the pond is deep', '; when the pond is deep', 'The blank before the note is one that does not break, as web pages have them, and SWMM takes it for a word. Take it out.'],
  ])('knows a line that only looks empty: %j', async (line, text, problem) => {
    const doc = withRules(`${T('SIMULATION TIME >= 0')}\n${line}\n${T('SIMULATION TIME >= 1').replace('RULE T', 'RULE U')}`, QUICK);
    expect(rulesOf(doc).stray).toEqual([{ at: 3, text, problem }]);
    expect(await stops(doc)).toBe(true);
    const mended = must(setRulesText(doc, rulesText(doc)));
    expect([rulesOf(mended).problems, await stops(mended)]).toEqual([0, false]);
  });

  it('puts a line right that such a blank has made one word of', () => {
    const doc = withRules('RULE\u00a0T\nIF\u00a0SIMULATION TIME >= 0\nTHEN ORIFICE O1 SETTING = 0.3\nPRIORITY\u00a01', QUICK);
    // The form has the text of the clause with the blank before it, and somebody types that again.
    expect(rulesOf(doc).rules[0]?.clauses[0]).toMatchObject({ text: '\u00a0SIMULATION TIME >= 0', condition: null });
    const next = must(setPriority(must(renameRule(must(setClause(doc, 1, ' SIMULATION TIME >= 0')), '', 'T')), 'T', '1'));
    expect(controls(next).slice(0, 4)).toEqual(['RULE T', 'IF SIMULATION TIME >= 0', 'THEN ORIFICE O1 SETTING = 0.3', 'PRIORITY 1']);
    expect(rulesOf(next).problems).toBe(0);
  });

  it('leaves such a blank alone where it changes nothing', async () => {
    const rules = 'VARIABLE\u00a0 Deep =\u00a0 NODE\u00a0 Pond DEPTH\u00a0\nVARIABLE Rain\u00a0 = GAGE Gauge 1\u00a0\nEXPRESSION Twice =\u00a0 Deep * 2\u00a0\nRULE\u00a0 T\nIF\u00a0 Deep\u00a0 >= 0\u00a0\nAND Twice >= Deep\u00a0\nAND Rain\u00a0 >= 0\u00a0\nAND SIMULATION\u00a0 TIME\u00a0 >= 0 \u00a0\nAND SIMULATION CLOCKTIME >= 0:30\u00a0\nAND SIMULATION DATE = 7/1/2026\u00a0\nAND GAGE Gauge 15-HR_DEPTH >= 0\u00a0\nTHEN ORIFICE O1 SETTING =\u00a0 0.3\u00a0 \u00a0\nPRIORITY 1\u00a0';
    expect(rulesOf(withRules(rules, QUICK))).toMatchObject({ problems: 0, hazards: 0 });
    expect(await acts(rules)).toBe(true);
    // The name of a value has it as well, and then no condition finds the value.
    const says = 'In the line of the named value Deep, the blank behind the name is one that does not break, as web pages have them, and SWMM takes it for a letter. Type it again there.';
    const value = 'VARIABLE Deep\u00a0 = NODE Pond DEPTH';
    const named = T('Deep >= 0', value);
    expect(rulesOf(withRules(named, QUICK))).toMatchObject({ problems: 1, rules: [{ clauses: [{ problem: says }, {}] }] });
    expect(await stops(withRules(named, QUICK))).toBe(true);
    // The same name in a formula, with such a blank behind it or without one.
    for (const text of ['1 + Deep', '1 + Deep\u00a0', '1 + Deep\u00a0 * 2']) expect(rulesOf(withRules(`${value}\nEXPRESSION E = ${text}`, QUICK)).named[1]).toMatchObject({ problem: says });
    expect(rulesOf(withRules(`${value}\nEXPRESSION E = 1 Deep`, QUICK)).named[1]).toMatchObject({ problem: null, hazard: says });
    // The value of a condition is looked for by its name as well, and the blank can stand before the name.
    expect(rulesOf(withRules(T('NODE Pond DEPTH >= Deep', value), QUICK)).rules[0]?.clauses[0]).toMatchObject({ problem: says });
    expect(rulesOf(withRules(T('Deep >= 0', 'VARIABLE \u00a0Deep = NODE Pond DEPTH'), QUICK)).rules[0]?.clauses[0]).toMatchObject({ problem: says.replace('behind the name', 'before the name') });
    for (const rules of [T('NODE Pond DEPTH >= Deep', value), T('Deep >= 0', 'VARIABLE \u00a0Deep = NODE Pond DEPTH')]) expect(await stops(withRules(rules, QUICK))).toBe(true);
    // PUMP is a pump all the same, and no value of that name.
    const pump = 'VARIABLE Pump\u00a0 = PUMP PU1 FLOW';
    expect(rulesOf(withRules(T('PUMP PU1 FLOW >= 0', pump), QUICK))).toMatchObject({ problems: 0, hazards: 0 });
    expect(await acts(T('PUMP PU1 FLOW >= 0', pump))).toBe(true);
    expect(rulesOf(withRules(T('Pump >= 0', pump), QUICK)).rules[0]?.clauses[0]).toMatchObject({ problem: says.replace('Deep', 'Pump') });
    expect(await stops(withRules(T('Pump >= 0', pump), QUICK))).toBe(true);
    const formula = T('Twice >= 0', 'EXPRESSION Twice\u00a0 = 1 + 1');
    expect(rulesOf(withRules(formula, QUICK)).rules[0]?.clauses[0]?.problem).toBe(says.replace('named value Deep', 'formula Twice'));
    expect(await stops(withRules(formula, QUICK))).toBe(true);
  });

  it('is rid of such a blank when the same words are typed again', async () => {
    const doc = withRules(T('SIMULATION TIME < 0.5\u00a0'), QUICK);
    const next = must(setClause(doc, 1, 'SIMULATION TIME < 0.5'));
    expect(controls(next)[1]).toBe('IF SIMULATION TIME < 0.5');
    expect([await acts(rulesText(doc)), await acts(rulesText(next))]).toEqual([false, true]);
  });

  it('knows a line that is more than one to SWMM', async () => {
    const note = '; closes the gate when the pond is full and'.padEnd(1023, ' and opens it when it is not');
    for (const [line, problems] of [[note, 0], [`${note}   `, 0], [`${note}; no more`, 0], [`${note}te`, 1], [`ELSE ORIFICE O1 SETTING = 1  ${note}`, 1]] as const) {
      const doc = withRules(`${T('SIMULATION TIME >= 0')}\n${line}`, QUICK);
      expect(rulesOf(doc).problems, line.slice(-20)).toBe(problems);
      expect(await stops(doc)).toBe(problems > 0);
    }
    expect(rulesOf(withRules(`${note}te`, QUICK)).stray).toEqual([{ at: 0, text: '; closes the gate when the pond is full…', problem: 'It has 1,025 characters, as SWMM counts them. SWMM takes 1,023 of a line, and the rest for a line of its own. Make it shorter, or break its note into two lines.' }]);
  });

  it('knows what stands behind a value and changes nothing', async () => {
    for (const condition of ['NODE Pond DEPTH > 0.01 m', 'NODE Pond VOLUME > 0.01 m3', 'GAGE Gauge INTENSITY > 1 mm/hr', 'GAGE Gauge 1-HR_DEPTH > 1 mm', 'LINK P1 FLOW > 0.001 L/s', 'LINK P1 FLOW > 0.001 LPS', 'LINK P1 VELOCITY > 0.01 m/s', 'SIMULATION TIME > 0.5 hours', 'SIMULATION CLOCKTIME > 0:30 AM', 'SIMULATION CLOCKTIME < 12:30 p.m.', 'NODE Pond DEPTH > 0.01 # hardly any']) {
      const [bare] = /^.*? [<>] \S+/.exec(condition) as RegExpExecArray;
      expect(rulesOf(withRules(T(condition), QUICK)), condition).toMatchObject({ problems: 0, hazards: 0 });
      expect([await acts(T(condition)), await acts(T(bare))], condition).toEqual([true, true]);
    }
    // The units of each model as people write them, and those of another one.
    for (const [units, own, others] of [
      ['LPS', ['LINK P1 FLOW > 1 l/sec', 'NODE Pond DEPTH > 1 metres', 'NODE Pond DEPTH > 1 m # high', 'NODE Pond DEPTH > 1\u00a0m', 'SIMULATION TIME > 1 hr // or so', 'SIMULATION CLOCKTIME > 1:00\u00a0am'], ['LINK P1 FLOW > 1 CMS', 'NODE Pond DEPTH > 1 ft', 'LINK P1 FLOW > 1\u00a0m³/s']],
      ['CMS', ['LINK P1 FLOW > 1 m3/s', 'LINK P1 FLOW > 1 m^3/s', 'LINK P1 FLOW > 1 m³/sec', 'LINK P1 FLOW > 1\u00a0m3/s', 'NODE Pond VOLUME > 1 m³'], ['LINK P1 FLOW > 1 L/s']],
      ['MLD', ['LINK P1 FLOW > 1 ML/d', 'LINK P1 FLOW > 1 ML/day'], ['LINK P1 FLOW > 1 MGD']],
      ['CFS', ['LINK P1 FLOW > 1 cfs', 'LINK P1 FLOW > 1 ft3/s', 'NODE Pond DEPTH > 1 ft', 'NODE Pond DEPTH > 1 ft.', 'NODE Pond VOLUME > 1 ft^3', 'GAGE Gauge INTENSITY > 1 in/hr', 'GAGE Gauge 1-HR_DEPTH > 1 in.', 'LINK P1 VELOCITY > 1 fps'], ['NODE Pond DEPTH > 1 m', 'LINK P1 FLOW > 1 CMS', 'GAGE Gauge INTENSITY > 1 mm/h']],
      ['GPM', ['LINK P1 FLOW > 1 gal/min', 'LINK P1 FLOW > 1 gpm'], ['LINK P1 FLOW > 1 cfs']], ['MGD', ['LINK P1 FLOW > 1 mgd'], ['LINK P1 FLOW > 1 MLD']],
    ] as const) {
      const model = QUICK.replace(/^(FLOW_UNITS\s+)\S+/m, (_all, head: string) => `${head}${units}`);
      for (const condition of [...own, ...others]) expect(rulesOf(withRules(T(condition), model)), `${units}: ${condition}`).toMatchObject({ problems: 0, hazards: (own as readonly string[]).includes(condition) ? 0 : 1 });
    }
  });

  it('knows a name that no formula can have only where the formula has all of it', async () => {
    const values = 'VARIABLE Level = SIMULATION MONTH\nVARIABLE HighLevel = SIMULATION MONTH\nVARIABLE Level-2 = SIMULATION DAY';
    // Less twenty, less two and a half, and another value less two: all of them are what they look like.
    for (const [text, less] of [['Level-20 + 20', 'Level + 0'], ['Level-2.5 + 2.5', 'Level + 0'], ['HighLevel-2 + 2', 'HighLevel + 0']] as const) {
      const rules = (formula: string): string => T('E = 7', `${values}\nEXPRESSION E = ${formula}`);
      expect(rulesOf(withRules(rules(text), QUICK)), text).toMatchObject({ problems: 0, hazards: 0 });
      expect([await acts(rules(text)), await acts(rules(less))], text).toEqual([true, true]);
    }
  });

  it('knows words behind a value that is no number', async () => {
    for (const [condition, rest] of [['LINK P1 STATUS = OPEN now', 'now'], ['SIMULATION DATE >= 7/1/2026 12:00', '12:00'], ['NODE Pond DEPTH >= NODE Pond DEPTH m', 'm']] as const) {
      expect(rulesOf(withRules(T(condition), QUICK)).rules[0]?.clauses[0], condition).toMatchObject({ problem: null, hazard: `SWMM leaves out “${rest}”: a condition ends with its value.` });
      expect([await acts(T(condition)), await acts(T(condition.slice(0, -rest.length - 1)))], condition).toEqual([true, true]);
    }
  });

  it('knows a note behind a formula as other programs have them', async () => {
    const formula = (text: string): string => T('E > 1', `VARIABLE Pump = SIMULATION MONTH\nEXPRESSION E = ${text}`);
    expect(rulesOf(withRules(formula('Pump / 2 # half of it'), QUICK))).toMatchObject({ problems: 0, hazards: 0 });
    expect(await acts(formula('Pump / 2 # half of it'))).toBe(true);
    expect(rulesOf(withRules(formula('Pump#2'), QUICK)).named[1]?.hazard).toContain('SWMM reads the formula only up to “#”');
    expect(rulesOf(withRules(formula('(Pump #) * 2'), QUICK)).named[1]?.hazard).toContain('SWMM does not know “#” in the formula.');
    // Two strokes are a division by nothing.
    expect(rulesOf(withRules(formula('Pump / 2 // half'), QUICK)).problems).toBe(1);
    expect(await stops(withRules(formula('Pump / 2 // half'), QUICK))).toBe(true);
  });

  it('gives the time of day to write only where what is there is plain', async () => {
    const evening = QUICK.replace(/^((?:REPORT_)?START_TIME\s+)\S+/gm, (_all: string, head: string) => `${head}18:00:00`).replace(/^(END_TIME\s+)\S+/m, (_all: string, head: string) => `${head}18:25:00`);
    const says = (word: string): string | null | undefined => rulesOf(withRules(T(`SIMULATION CLOCKTIME >= ${word}`), QUICK)).rules[0]?.clauses[0]?.hazard;
    const counts = 'It counts the hours of a day up to 24: 1:30 PM is 13:30, and 12:30 AM is 0:30.';
    for (const [word, read] of [['6.30 PM', '6:18'], ['6.30PM', '6:00'], ['6 30 PM', '6:00'], ['6 :30 PM', '6:00'], ['6h30PM', '6:00'], ['12.30 a.m.', '12:18']] as const) expect(says(word), word).toBe(`SWMM takes “${word}” for ${read} and leaves out the rest of it. ${counts}`);
    for (const [word, read, write] of [['6 PM', '6:00', '18:00'], ['6:30 PM', '6:30', '18:30'], ['6:30:30 p.m.', '6:30:30', '18:30:30'], ['06:30 p.\u00a0m.', '6:30', '18:30'], ['12 am', '12:00', '0:00']] as const) expect(says(word), word).toBe(`SWMM takes “${word.replace('\u00a0', ' ')}” for ${read} and leaves out the rest of it. Write ${write}.`);
    // Half past six in the evening is not over by 18:25, and 18:18 would be.
    expect([await acts(T('SIMULATION CLOCKTIME >= 18:30'), evening), await acts(T('SIMULATION CLOCKTIME >= 18:18'), evening)]).toEqual([false, true]);
  });

  it('knows what stands behind a setting, after such a blank as after any other', async () => {
    for (const [action, rest, setting] of [['PUMP PU1 SETTING = 50\u00a0%', '%', '50.00'], ['ORIFICE O1 SETTING = 0.5\u00a0%', '%', '0.50'], ['ORIFICE O1 SETTING = 0.5 %', '%', '0.50']] as const) {
      expect(rulesOf(withRules(ACT(action), QUICK)), action).toMatchObject({ problems: 0, hazards: 1, rules: [{ clauses: [{}, { hazard: `SWMM leaves out “${rest}”: an action ends with its value.`, also: [] }] }] });
      expect(await reportOn(ACT(action)), action).toMatch(new RegExp(`Link ${action.split(' ')[1] ?? ''} setting changed to +${setting}`));
    }
    expect(rulesOf(withRules(ACT('PUMP PU1 SETTING = 1\u00a0000'), QUICK)).rules[0]?.clauses[1]).toMatchObject({ hazard: 'SWMM takes 1 000 for 1: it reads no further than the blank.', also: [] });
    expect(rulesOf(withRules(ACT('ORIFICE O1 SETTING = 0.5\u00a0'), QUICK)).hazards).toBe(0);
    // With one before it, the gate is shut.
    expect(rulesOf(withRules(ACT('ORIFICE O1 SETTING = \u00a00.5'), QUICK)).rules[0]?.clauses[1]?.hazard).toBe('The blank before “0.5” is one that does not break, as web pages have them, and SWMM takes it for a letter. Type it again.');
    expect(await reportOn(ACT('ORIFICE O1 SETTING = \u00a00.5'))).toMatch(/Link O1 setting changed to +0\.00/);
  });

  it('knows the time of day behind the hours since the start of the run', async () => {
    const at = (time: string) => (_all: string, head: string): string => `${head}${time}`;
    const late = QUICK.replace(/^((?:REPORT_)?START_TIME\s+)\S+/gm, at('08:00:00')).replace(/^(END_TIME\s+)\S+/m, at('10:00:00'));
    for (const word of ['9:00 AM', '9:00AM', '9 a.m.']) {
      const [run, day] = [T(`SIMULATION TIME >= ${word}`), T(`SIMULATION CLOCKTIME >= ${word}`)];
      expect(rulesOf(withRules(run, late)).rules[0]?.clauses[0]?.hazard).toBe(`SWMM takes “${word}” for 9:00 and leaves out the rest of it. TIME is the hours since the start of the run, and the time of day is CLOCKTIME.`);
      expect(rulesOf(withRules(day, late)).hazards, word).toBe(0);
      expect([await acts(run, late), await acts(day, late)], word).toEqual([false, true]);
    }
    // How long a pipe has been open is no time of day either.
    expect(rulesOf(withRules(T('LINK P1 TIMEOPEN > 0:10 PM'), QUICK)).rules[0]?.clauses[0]?.hazard).toBe('SWMM takes “0:10 PM” for 0:10 and leaves out the rest of it. Write hours as a number, 1.5, or as hours and minutes, 1:30.');
  });

  it('knows the gain of a controller that SWMM takes for another', async () => {
    const pid = (gain: string): string => `RULE T\nIF NODE Pond DEPTH <> 1\nTHEN ORIFICE O1 SETTING = PID ${gain} 1 0`;
    expect(rulesOf(withRules(pid('−1'), QUICK))).toMatchObject({ problems: 0, hazards: 1, rules: [{ clauses: [{ hazard: null }, { hazard: expect.stringContaining('SWMM takes −1 for 0') }] }] });
    // SWMM does not say that a controller moves a link, so its numbers are looked at.
    const numbers = async (gain: string): Promise<string> => (await reportOn(pid(gain))).replace(/^.*(Analysis (begun|ended)|elapsed time).*$/gm, '');
    expect(await numbers('−1')).toBe(await numbers('0'));
    expect(await numbers('−1')).not.toBe(await numbers('-1'));
  });

  it('knows a setting that SWMM takes for another', async () => {
    const rule = 'RULE T\nIF SIMULATION TIME >= 0\nTHEN PUMP PU1 SETTING = −1';
    expect(rulesOf(withRules(rule, QUICK))).toMatchObject({ problems: 0, hazards: 1, rules: [{ clauses: [{ hazard: null }, { hazard: expect.stringContaining('SWMM takes −1 for 0') }] }] });
    expect(await reportOn(rule)).toContain('Link PU1 setting changed to   0.00');
  });

  it('knows the time of day under another word', async () => {
    const morning = QUICK.replace(/^(START_TIME\s+)\S+/m, '$106:00:00').replace(/^(END_TIME\s+)\S+/m, '$108:00:00');
    expect(rulesOf(withRules(T('SIMULATION TIMEOFDAY >= 7:00'), morning)).rules[0]?.clauses[0]?.hazard).toBe('SWMM takes “TIMEOFDAY” for TIME, the hours since the start of the run. The time of day is CLOCKTIME.');
    expect([await acts(T('SIMULATION TIMEOFDAY >= 7:00'), morning), await acts(T('SIMULATION CLOCKTIME >= 7:00'), morning)]).toEqual([false, true]);
    expect(rulesOf(withRules(T('SIMULATION DAY_OF_YEAR > 1'), QUICK)).rules[0]?.clauses[0]?.hazard).toBe('SWMM takes “DAY_OF_YEAR” for DAY, the day of the week. The day of the year is DAYOFYEAR.');
    expect(rulesOf(withRules(T('SIMULATION DAYOFWEEK > 1'), QUICK)).hazards).toBe(0);
  });

  it('knows that SWMM counts past rain in whole hours', async () => {
    // No half hour of this storm has 40 mm, and the first hour has.
    for (const [word, hours] of [['30-MIN_DEPTH', '30 hours'], ['1.5-HR_DEPTH', 'hour'], ['2-DAY_DEPTH', '2 hours']] as const) {
      expect(rulesOf(withRules(T(`GAGE Gauge ${word} > 40`), QUICK)).rules[0]?.clauses[0]?.hazard).toBe(`SWMM takes “${word}” for the rain of the past ${hours}. It has the depth over whole hours, as in 6-HR_DEPTH.`);
      expect(await acts(T(`GAGE Gauge ${word} > 40`))).toBe(true);
    }
    for (const word of ['6-HR_DEPTH', '6HR', '06-hr_depth', '6-HOUR_DEPTH', '6', '6\u00a0HR_DEPTH']) expect(rulesOf(withRules(T(`GAGE Gauge ${word} > 40`), QUICK)).hazards, word).toBe(0);
  });

  it('knows that a rule sees no rain fall in a model without a subcatchment', async () => {
    const sewer = `${QUICK.replace(/^\[(SUBCATCHMENTS|SUBAREAS|INFILTRATION|POLYGONS)\][^[]*/gm, '')}\n[HYDROGRAPHS]\nUH Gauge\nUH ALL SHORT 0.1 1 2 0 0 0\n[RDII]\nMH1 UH 10\n`;
    const says = 'The model has no subcatchment, and without one SWMM does not move the rain on for a rule: Gauge has the rain of the start of the run all through it, and 0 for the past hours.';
    for (const [condition, there, here] of [['INTENSITY > 40', true, false], ['1-HR_DEPTH > 1', true, false], ['INTENSITY = 0', true, false], ['INTENSITY > 0', true, true]] as const) {
      expect(rulesOf(withRules(T(`GAGE Gauge ${condition}`), sewer)).rules[0]?.clauses[0]).toMatchObject({ problem: null, hazard: says });
      expect(rulesOf(withRules(T(`GAGE Gauge ${condition}`), QUICK)).hazards).toBe(0);
      expect([await acts(T(`GAGE Gauge ${condition}`)), await acts(T(`GAGE Gauge ${condition}`), sewer)], condition).toEqual([there, here]);
    }
  });

  it('says of a named value that SWMM does not have what a formula makes of it', async () => {
    const value = 'VARIABLE V = LINK O1 VELOCITY\nEXPRESSION Twice = V * 2';
    expect(rulesOf(withRules(T('Twice < 5', value), QUICK)).named.map(({ hazard }) => hazard)).toEqual(['SWMM has no VELOCITY for an orifice. A condition on the value never holds, and a formula takes it for −10,000,000,000.', null]);
    expect([await acts(T('V < 5', value)), await acts(T('V > -20000000000', value)), await acts(T('Twice < 5', value)), await acts(T('Twice <= -20000000000', value))]).toEqual([false, false, true, true]);
  });

  it('knows the named values that a line can look at', async () => {
    const doc = withRules(`VARIABLE Lvl = NODE MH1 DEPTH\nEXPRESSION Twice = Lvl * 2\n${T('NODE Pond HEAD > Lvl')}\nVARIABLE Late = SIMULATION TIME`, QUICK);
    expect([0, 1, 3, 5, 6].map((at) => valuesAbove(doc, at))).toEqual([[], ['Lvl'], ['Lvl'], ['Lvl'], ['Lvl', 'Late']]);
    expect(rulesOf(doc).problems).toBe(0);
    expect(await stops(doc)).toBe(false);
    // SWMM knows neither a formula there nor a value that comes later.
    for (const name of ['Twice', 'Late']) expect(await stops(must(setRulesText(doc, rulesText(doc).replace('> Lvl', `> ${name}`))))).toBe(true);
  });

  it('leaves the file as it is where the same words are set again', () => {
    const doc = withRules('RULE T\nIF  LINK P1   STATUS = OPEN  ; why\nTHEN ORIFICE O1 SETTING = 0.3');
    expect(setClause(doc, 1, 'LINK P1 STATUS = OPEN')).toBe(doc);
    expect(controls(must(setClause(doc, 1, 'LINK P1 STATUS = CLOSED')))[1]).toBe('IF LINK P1 STATUS = CLOSED  ; why');
  });

  it('is refused where it is new, and does not stand in the way of another change', () => {
    const doc = withRules(T('GAGE Second INTENSITY > 0'), QUICK);
    expect(problemOf(setClause(doc, 1, 'SIMULATION DATE > 7/1/26'))).toContain('Write all four digits of a year.');
    expect(problemOf(setClause(doc, 1, 'LINK O1 VELOCITY > 1'))).toBe('SWMM has no VELOCITY for an orifice, so a condition on it never holds.');
    // The rain of the gauge is as it was, and the number beside it changes.
    expect(controls(must(setClause(doc, 1, 'GAGE Second INTENSITY > 5')))[1]).toBe('IF GAGE Second INTENSITY > 5');
    expect(problemOf(setClause(doc, 1, 'GAGE Second INTENSITY > 5 in/h'))).toContain('SWMM takes “5 in/h” for 5 mm/h');
  });

  it('does not stand in the way where the first of two hides it', () => {
    const inches = withRules(T('GAGE Second INTENSITY > 10 in/h'), QUICK);
    expect(rulesOf(inches).rules[0]?.clauses[0]).toMatchObject({ hazard: expect.stringContaining('No subcatchment takes its rain from Second'), also: [expect.stringContaining('SWMM takes “10 in/h” for 10 mm/h')] });
    expect(controls(must(setClause(inches, 1, 'GAGE Gauge INTENSITY > 10 in/h')))[1]).toBe('IF GAGE Gauge INTENSITY > 10 in/h');
    const evening = withRules(T('SIMULATION TIMEOFDAY > 10:00 PM'), QUICK);
    expect(controls(must(setClause(evening, 1, 'SIMULATION TIME >= 10:00 PM')))[1]).toBe('IF SIMULATION TIME >= 10:00 PM');
  });
});

describe('rules in more than one section', () => {
  // The first stands above the pumps, with no empty line at its end. The rules go below the gates with the first change to them, and an empty line is put there.
  const doc = parseDoc(`${QUICK.replace(/^\[PUMPS\]/m, '[CONTROLS]\nRULE A\nIF SIMULATION TIME > 0\nTHEN CONDUIT P1 STATUS = OPEN\n[PUMPS]')}\n[CONTROLS]\nRULE B\nIF SIMULATION TIME > 1\nAND NODE Pond DEPTH > 0\nTHEN WEIR W1 SETTING = 0.5\nAND ORIFICE O1 SETTING = 0.5\n`);
  const own = (outcome: Doc | { problem: string }): string[] => controls(must(outcome)).slice(controls(must(outcome)).indexOf('RULE B')).filter((line) => line !== '');
  const at = (line: string): number => controls(doc).indexOf(line);

  it('are changed in the line that is meant', async () => {
    expect(rulesOf(doc).problems).toBe(0);
    expect(await stops(doc)).toBe(false);
    expect(own(removeClause(doc, at('IF SIMULATION TIME > 1')))).toEqual(['RULE B', 'IF NODE Pond DEPTH > 0', 'THEN WEIR W1 SETTING = 0.5', 'AND ORIFICE O1 SETTING = 0.5']);
    expect(own(removeClause(doc, at('THEN WEIR W1 SETTING = 0.5')))).toEqual(['RULE B', 'IF SIMULATION TIME > 1', 'AND NODE Pond DEPTH > 0', 'THEN ORIFICE O1 SETTING = 0.5']);
    expect(own(setClause(doc, at('AND NODE Pond DEPTH > 0'), 'NODE Pond DEPTH > 1'))[2]).toBe('AND NODE Pond DEPTH > 1');
    expect(own(setJoin(doc, at('AND NODE Pond DEPTH > 0'), 'OR'))[2]).toBe('OR NODE Pond DEPTH > 0');
    expect(own(setPriority(doc, 'B', '2')).at(-1)).toBe('PRIORITY 2');
    // Otherwise, a rule does the opposite of what it does.
    expect(own(addClause(doc, 'B', 'else')).at(-1)).toBe('ELSE WEIR W1 SETTING = 1');
    expect(await stops(must(removeClause(doc, at('IF SIMULATION TIME > 1'))))).toBe(false);
  });

  it('do not take what SWMM would stop at', () => {
    expect(problemOf(setClause(doc, at('AND NODE Pond DEPTH > 0'), 'NODE Pond DEPTH > abc'))).toBe('“abc” is not a number.');
    expect(problemOf(setClause(doc, at('AND ORIFICE O1 SETTING = 0.5'), 'ORIFICE O1 SETTING = 5'))).toContain('“5” is outside that.');
  });
});

describe('parts that the rules name', () => {
  const RULES = 'VARIABLE Leaving = LINK P11 FLOW\nRULE Hold\nIF GAGE second INTENSITY > 10\nAND NODE MH10 DEPTH > LINK P8 DEPTH\nTHEN ORIFICE O1 SETTING = 0.5\nELSE ORIFICE O1 SETTING = 1\nRULE Free\nIF Leaving < 1\nTHEN PUMP PU1 STATUS = ON';
  const doc = withRules(RULES, QUICK);

  it('knows them on both sides of a condition, in an action and in a named value', () => {
    expect(rulesOf(doc).problems).toBe(0);
    expect(mentionsIn(doc).map(({ family, id }) => `${family} ${id}`)).toEqual(['link P11', 'gage Second', 'node MH10', 'link P8', 'link O1', 'link O1', 'link PU1']);
    expect(mentionsIn(doc).every(({ isThere }) => isThere)).toBe(true);
    expect([isNamedIn(doc, 'node', 'mh10'), isNamedIn(doc, 'link', 'P11'), isNamedIn(doc, 'link', 'MH10'), isNamedIn(doc, 'node', 'MH1')]).toEqual([true, true, false, false]);
  });

  it.each([
    [{ kind: 'gage', id: 'Second' }, { parts: ['Second'], rules: ['Hold'], values: [] }],
    [{ kind: 'orifice', id: 'O1' }, { parts: ['O1'], rules: ['Hold'], values: [] }],
    [{ kind: 'pump', id: 'PU1' }, { parts: ['PU1'], rules: ['Free'], values: [] }],
    [{ kind: 'conduit', id: 'P11' }, { parts: ['P11'], rules: [], values: ['Leaving'] }],
    // A node takes its pipes along.
    [{ kind: 'junction', id: 'MH10' }, { parts: ['MH10', 'P8'], rules: ['Hold'], values: [] }],
    [{ kind: 'weir', id: 'W1' }, { parts: [], rules: [], values: [] }],
  ] as [Ref, ReturnType<typeof stillNamed>][])('says which rules still name $id when it is gone, and SWMM stops there', async (ref, still) => {
    const after = remove(doc, ref).doc;
    expect(stillNamed(doc, after)).toEqual(still);
    expect(rulesOf(after).problems > 0).toBe(still.parts.length > 0);
    expect(await stops(after)).toBe(still.parts.length > 0);
    // Without its rules the model runs without the part.
    expect(await stops(remove(parseDoc(QUICK), ref).doc)).toBe(false);
  });

  it('says nothing of a name that was not there before either', () => {
    const wrong = withRules('RULE T\nIF NODE Nowhere DEPTH > 1\nTHEN ORIFICE O1 SETTING = 0.5', QUICK);
    expect(stillNamed(wrong, remove(wrong, { kind: 'pump', id: 'PU1' }).doc)).toEqual({ parts: [], rules: [], values: [] });
  });

  it('keeps the fields of a clause whose part is gone, and says every name that is', () => {
    const after = remove(remove(doc, { kind: 'junction', id: 'MH10' }).doc, { kind: 'orifice', id: 'O1' }).doc;
    const [, looks, moves, back] = rulesOf(after).rules[0]?.clauses ?? [];
    expect(looks).toMatchObject({ problem: 'The model has no node “MH10”.', condition: { left: { subject: 'NODE', id: 'MH10', ask: 'DEPTH' }, relation: '>', right: 'LINK P8 DEPTH' } });
    expect(looks?.names).toEqual([{ family: 'node', id: 'MH10', isThere: false }, { family: 'link', id: 'P8', isThere: false }]);
    expect(moves).toMatchObject({ problem: 'The model has no link “O1”.', action: { subject: 'ORIFICE', id: 'O1', what: 'SETTING', value: '0.5' } });
    expect(back?.action?.value).toBe('1');
    // A link of another kind has none of the fields of this one: the clause stays the text that it is.
    expect(rulesOf(withRules('RULE T\nIF SIMULATION TIME > 0\nTHEN PUMP O1 STATUS = ON', QUICK)).rules[0]?.clauses[1]).toMatchObject({ action: null, names: [{ family: 'link', id: 'O1', isThere: true }] });
  });
});

describe('changing the rules', () => {
  const RULES = '; the gate holds water back\nRULE Hold\n  IF NODE Pond DEPTH > 1.5   ; nearly full\n  AND SIMULATION TIME < 3:00\n  THEN ORIFICE O1 SETTING = 0.25\n  PRIORITY 3\n\nRULE Free\nif NODE Pond DEPTH < 0.5\nthen ORIFICE O1 SETTING = 1';

  it('changes one clause and leaves its keyword, its space and its note, and every other line', () => {
    const doc = withRules(RULES);
    const next = must(setClause(doc, 2, 'NODE Pond DEPTH > 1.8'));
    expect(controls(next)[2]).toBe('  IF NODE Pond DEPTH > 1.8  ; nearly full');
    expect(controls(next).filter((_, i) => i !== 2)).toEqual(controls(doc).filter((_, i) => i !== 2));
    expect(writeDoc(next).replace('> 1.8  ;', '> 1.5   ;')).toBe(writeDoc(doc));
    expect(controls(must(setClause(doc, 8, 'NODE Pond DEPTH < 0.4')))[8]).toBe('if NODE Pond DEPTH < 0.4');
    // What SWMM would stop at goes nowhere.
    expect(problemOf(setClause(doc, 2, 'NODE Nowhere DEPTH > 1'))).toBe('The model has no node “Nowhere”.');
    expect(problemOf(setClause(doc, 4, 'ORIFICE O1 SETTING = 2'))).toContain('goes from 0, shut, to 1');
    expect(problemOf(setClause(doc, 2, ' '))).toContain('cannot be empty');
    expect(problemOf(setClause(doc, 2, 'NODE Pond DEPTH > 1 ; deep'))).toContain('without a semicolon');
    expect(controls(setJoin(doc, 3, 'OR'))[3]).toBe('  OR SIMULATION TIME < 3:00');
    expect(setJoin(doc, 2, 'OR')).toBe(doc);
    expect(setJoin(doc, 3, 'AND')).toBe(doc);
  });

  it('adds a condition and an action where SWMM reads them, in the letters and the space of the rule', async () => {
    const doc = withRules(RULES);
    const more = must(addClause(doc, 'Hold', 'if'));
    expect(controls(more).slice(2, 6)).toEqual(['  IF NODE Pond DEPTH > 1.5   ; nearly full', '  AND SIMULATION TIME < 3:00', '  AND SIMULATION TIME > 0', '  THEN ORIFICE O1 SETTING = 0.25']);
    const then = must(addClause(doc, 'Hold', 'then'));
    expect(controls(then).slice(4, 7)).toEqual(['  THEN ORIFICE O1 SETTING = 0.25', '  AND PUMP PU1 STATUS = ON', '  PRIORITY 3']);
    // What a rule does otherwise is the opposite of what it does, to start from, and one more action is about another link.
    const other = must(addClause(doc, 'free', 'else'));
    expect(controls(other).slice(8)).toEqual(['if NODE Pond DEPTH < 0.5', 'then ORIFICE O1 SETTING = 1', 'else ORIFICE O1 SETTING = 0', '']);
    const twice = must(addClause(other, 'Free', 'else'));
    expect(controls(twice).slice(10, 12)).toEqual(['else ORIFICE O1 SETTING = 0', 'and PUMP PU1 STATUS = ON']);
    expect(controls(must(addClause(must(addClause(then, 'Hold', 'else')), 'Hold', 'else'))).slice(4, 9)).toEqual(['  THEN ORIFICE O1 SETTING = 0.25', '  AND PUMP PU1 STATUS = ON', '  ELSE ORIFICE O1 SETTING = 1', '  AND PUMP PU1 STATUS = OFF', '  PRIORITY 3']);
    for (const one of [more, then, other, twice]) {
      expect(rulesOf(one).problems).toBe(0);
      expect(await stops(one)).toBe(false);
    }
    expect(problemOf(addClause(doc, 'Nobody', 'if'))).toBe('The model has no rule Nobody.');
  });

  it('changes the one of two rules with one name that is meant', async () => {
    const [first, second] = ['RULE A\nIF SIMULATION TIME > 1\nTHEN ORIFICE O1 SETTING = 0.1', 'RULE A\nIF SIMULATION TIME > 2\nTHEN ORIFICE O1 SETTING = 0.2'];
    const doc = withRules(`${first}\n\n${second}`);
    expect(await stops(doc)).toBe(true);
    expect(rulesText(removeRule(doc, 1))).toBe(first);
    expect(rulesText(removeRule(doc, 0))).toBe(second);
    const renamed = must(renameRule(doc, 1, 'B'));
    expect(rulesText(renamed)).toBe(`${first}\n\n${second.replace('RULE A', 'RULE B')}`);
    expect(await stops(renamed)).toBe(false);
    // The name that both have is taken, in small letters as well.
    expect(problemOf(renameRule(doc, 1, 'a'))).toBe('Another rule is called a already.');
    expect(rulesText(must(setPriority(doc, 1, '5')))).toBe(`${first}\n\n${second}\nPRIORITY 5`);
    expect(rulesOf(must(addClause(doc, 1, 'else'))).rules.map(({ clauses }) => clauses.length)).toEqual([2, 3]);
    // The rules can stand above the gates of the file, and move below them with the change.
    const early = parseDoc(BASE.replace('[ORIFICES]', `[CONTROLS]\n${first}\n\n${second}\n\n[ORIFICES]`));
    expect(rulesText(removeRule(early, 1))).toBe(first);
    expect(rulesText(must(renameRule(early, 1, 'B')))).toBe(`${first}\n\n${second.replace('RULE A', 'RULE B')}`);
  });

  it('takes a clause out, and makes the next one the first of its part', async () => {
    const doc = withRules(RULES);
    const less = must(removeClause(doc, 2));
    expect(controls(less).slice(1, 4)).toEqual(['RULE Hold', '  IF SIMULATION TIME < 3:00', '  THEN ORIFICE O1 SETTING = 0.25']);
    expect(problemOf(removeClause(less, 2))).toBe('A rule keeps one condition. Take the rule out to be rid of it.');
    expect(problemOf(removeClause(doc, 4))).toBe('A rule keeps one action. Take the rule out to be rid of it.');
    const other = must(addClause(must(addClause(doc, 'Free', 'else')), 'Free', 'else'));
    expect(controls(must(removeClause(other, 10))).slice(9, 11)).toEqual(['then ORIFICE O1 SETTING = 1', 'else PUMP PU1 STATUS = ON']);
    // The only thing a rule does otherwise can go.
    expect(controls(must(removeClause(must(addClause(doc, 'Free', 'else')), 10)))).toEqual(controls(doc));
    expect(await stops(less)).toBe(false);
  });

  it('sets a priority, changes it and takes it out', () => {
    const doc = withRules(RULES);
    expect(controls(must(setPriority(doc, 'Hold', '5')))[5]).toBe('  PRIORITY 5');
    expect(setPriority(doc, 'Hold', ' 3 ')).toBe(doc);
    expect(controls(must(setPriority(doc, 'Hold', ''))).slice(4, 7)).toEqual(['  THEN ORIFICE O1 SETTING = 0.25', '', 'RULE Free']);
    expect(controls(must(setPriority(doc, 'Free', '1,5'))).slice(8)).toEqual(['if NODE Pond DEPTH < 0.5', 'then ORIFICE O1 SETTING = 1', 'priority 1.5', '']);
    expect(setPriority(doc, 'Free', '')).toBe(doc);
    expect(problemOf(setPriority(doc, 'Free', 'first'))).toBe('“first” is not a number. A rule with a higher number wins.');
  });

  it('gives a rule another name, and refuses one that SWMM would not take', () => {
    const doc = withRules(RULES);
    expect(controls(must(renameRule(doc, 'hold', 'Hold_back')))[1]).toBe('RULE Hold_back');
    expect(renameRule(doc, 'Hold', ' Hold ')).toBe(doc);
    expect(controls(must(renameRule(doc, 'Hold', 'HOLD')))[1]).toBe('RULE HOLD');
    expect(problemOf(renameRule(doc, 'Hold', 'free'))).toBe('Another rule is called free already.');
    expect(problemOf(renameRule(doc, 'Hold', 'Hold back'))).toContain('A name is one word');
    expect(problemOf(renameRule(doc, 'Hold', ''))).toBe('A rule needs a name.');
  });

  it('starts a rule that SWMM runs as it stands, in a model with rules and in one without', async () => {
    const first = addRule(parseDoc(BASE));
    if ('problem' in first) throw new Error(first.problem);
    expect(first.name).toBe('R1');
    expect(controls(first.doc)).toEqual(['RULE R1', 'IF SIMULATION TIME > 0', 'THEN PUMP PU1 STATUS = ON', '']);
    // The section goes where EPA's program writes it: after the shapes and losses of the links, before the curves.
    const sections = [...writeDoc(first.doc).matchAll(/^\[(\w+)\]/gm)].map(([, name]) => name);
    expect(sections.slice(sections.indexOf('CONTROLS') - 1, sections.indexOf('CONTROLS') + 2)).toEqual(['XSECTIONS', 'CONTROLS', 'CURVES']);
    expect(await stops(first.doc)).toBe(false);
    const second = addRule(first.doc);
    if ('problem' in second) throw new Error(second.problem);
    expect(second.name).toBe('R2');
    expect(controls(second.doc)).toEqual(['RULE R1', 'IF SIMULATION TIME > 0', 'THEN PUMP PU1 STATUS = ON', '', 'RULE R2', 'IF SIMULATION TIME > 0', 'THEN PUMP PU1 STATUS = ON', '']);
    const named = addRule(withRules('RULE Gate_7\nIF SIMULATION TIME > 0\nTHEN ORIFICE O1 SETTING = 1\n\n'));
    expect('name' in named && named.name).toBe('Gate_8');
    // Maple Court as it comes has no pump: the gate of the pond is the first thing a rule can move.
    const plain = addRule(parseDoc(EXAMPLE));
    expect('doc' in plain && controls(plain.doc)[2]).toBe('THEN ORIFICE O1 SETTING = 1');
    expect(addRule(parseDoc('[JUNCTIONS]\nJ1 0 1\n'))).toEqual({ problem: 'A rule acts on a link: a pump, an orifice, a weir, an outlet or a conduit. The model has none yet.' });
  });

  it('takes a rule out with the note over it, and leaves the others as they were', () => {
    const doc = withRules(RULES);
    expect(controls(removeRule(doc, 'Hold'))).toEqual(['RULE Free', 'if NODE Pond DEPTH < 0.5', 'then ORIFICE O1 SETTING = 1', '']);
    expect(controls(removeRule(doc, 'free'))).toEqual(controls(doc).slice(0, 6).concat(['']));
    expect(controls(removeRule(removeRule(doc, 'Free'), 'Hold'))).toEqual(['']);
    expect(removeRule(doc, 'Nobody')).toBe(doc);
  });

  it('takes all the rules as one text, for what the form has no fields for', () => {
    const doc = withRules(RULES);
    expect(rulesText(doc)).toBe(RULES);
    expect(setRulesText(doc, `${RULES}\n\n`)).toBe(doc);
    const next = must(setRulesText(doc, `VARIABLE Deep = NODE Pond DEPTH\r\n${RULES}`));
    expect(rulesOf(next).named).toHaveLength(1);
    expect(rulesOf(next).rules.map((rule) => rule.name)).toEqual(['Hold', 'Free']);
    expect(problemOf(setRulesText(doc, 'RULE R1\n[OPTIONS]'))).toBe('Line 2 begins with a square bracket, which would start another section of the file.');
    const started = must(setRulesText(parseDoc(BASE), 'RULE R1\nIF SIMULATION TIME > 0\nTHEN ORIFICE O1 SETTING = 1'));
    expect(rulesOf(started).rules).toHaveLength(1);
    expect(setRulesText(parseDoc(BASE), '  ')).toEqual(parseDoc(BASE));
    expect(rulesText(must(setRulesText(doc, '')))).toBe('');
  });
});

describe('what a clause can say in a model', () => {
  it('offers the kinds of thing that the model has, and their names', () => {
    const model = modelOf(parseDoc(BASE));
    expect(subjectsOf(model)).toEqual({ conditions: ['NODE', 'LINK', 'PUMP', 'ORIFICE', 'WEIR', 'GAGE', 'SIMULATION'], actions: ['PUMP', 'ORIFICE', 'WEIR', 'CONDUIT'] });
    expect(subjectsOf(modelOf(parseDoc('[JUNCTIONS]\nJ1 0 1\n')))).toEqual({ conditions: ['NODE', 'SIMULATION'], actions: [] });
    // SWMM has no rain for a rule where no subcatchment takes any.
    for (const without of [BASE.replace(/^\[SUBCATCHMENTS\][^[]*/m, ''), QUICK.replace(/^Gauge .*\n/m, '')]) expect(subjectsOf(modelOf(parseDoc(without))).conditions).toEqual(['NODE', 'LINK', 'PUMP', 'ORIFICE', 'WEIR', 'SIMULATION']);
    // A gauge that something takes its rain from comes first, and SWMM has rain for a rule at no other.
    expect(namesFor(modelOf(parseDoc(QUICK.replace(/^(Gauge .*)\n(Second .*)$/m, '$2\n$1'))), 'GAGE')).toEqual(['Gauge', 'Second']);
    // A rule on a node is mostly about a pond, so the ponds come first.
    expect(namesFor(model, 'NODE').slice(0, 2)).toEqual(['Pond', 'MH1']);
    expect(namesFor(model, 'LINK').slice(-3)).toEqual(['PU1', 'O1', 'W1']);
    expect(namesFor(model, 'SIMULATION')).toEqual([]);
  });

  it('offers what SWMM has of a thing, and not what it never holds a condition on', () => {
    const model = modelOf(parseDoc(BASE));
    expect(asksOf(model, 'LINK', 'P1')).toEqual(['FLOW', 'DEPTH', 'VELOCITY', 'STATUS', 'FULLFLOW', 'FULLDEPTH', 'LENGTH', 'SLOPE', 'TIMEOPEN', 'TIMECLOSED']);
    expect(asksOf(model, 'LINK', 'o1')).toEqual(['FLOW', 'DEPTH', 'TIMEOPEN', 'TIMECLOSED']);
    expect(asksOf(model, 'OUTLET', 'OL1')).toEqual(['SETTING', 'FLOW', 'TIMEOPEN', 'TIMECLOSED']);
    const outlet = modelOf(parseDoc(BASE.replace('[XSECTIONS]', '[OUTLETS]\nOL1  Pond  MH11  0  FUNCTIONAL/DEPTH  10  0.5  NO\n\n[XSECTIONS]')));
    expect(asksOf(outlet, 'OUTLET', 'OL1')).toEqual(['FLOW', 'TIMEOPEN', 'TIMECLOSED']);
    // An orifice has a setting for a rule and an outlet has none, so the condition starts with the flow.
    expect(conditionText(fitCondition(outlet, { left: { subject: 'OUTLET', id: 'O9', ask: 'SETTING' }, relation: '<', right: '0.5' }))).toBe('OUTLET OL1 FLOW < 0.5');
    expect(asksOf(model, 'SIMULATION', '')).toHaveLength(6);
  });

  it('makes the rest of a condition fit, when one of its fields changes', () => {
    const model = modelOf(parseDoc(BASE));
    const depth = { left: { subject: 'NODE', id: 'Pond', ask: 'DEPTH' }, relation: '>', right: '1.5' } as const;
    expect(fitCondition(model, depth)).toEqual(depth);
    // Another kind of thing: a name of that kind, something that it has, and a value that goes with it.
    expect(conditionText(fitCondition(model, { ...depth, left: { ...depth.left, subject: 'PUMP' } }))).toBe('PUMP PU1 STATUS > ON');
    expect(conditionText(fitCondition(model, { ...depth, left: { ...depth.left, subject: 'LINK' } }))).toBe('LINK P1 DEPTH > 1.5');
    expect(conditionText(fitCondition(model, { ...depth, left: { ...depth.left, subject: 'SIMULATION' } }))).toBe('SIMULATION TIME > 1.5');
    expect(conditionText(fitCondition(model, { ...depth, left: { ...depth.left, subject: 'GAGE' } }))).toBe('GAGE Gauge INTENSITY > 1.5');
    expect(conditionText(fitCondition(model, { left: { subject: 'SIMULATION', id: '', ask: 'DATE' }, relation: '>=', right: '1.5' }))).toBe('SIMULATION DATE >= 07/01/2026');
    expect(conditionText(fitCondition(model, { left: { subject: 'SIMULATION', id: '', ask: 'CLOCKTIME' }, relation: '>=', right: 'noon' }))).toBe('SIMULATION CLOCKTIME >= 12:00');
    expect(conditionText(fitCondition(model, { left: { subject: 'GAGE', id: 'Gauge', ask: '5-HR_DEPTH' }, relation: '>', right: '10' }))).toBe('GAGE Gauge 5-HR_DEPTH > 10');
    expect(conditionText(fitCondition(model, { ...depth, right: 'NODE MH1 DEPTH' }))).toBe('NODE Pond DEPTH > NODE MH1 DEPTH');
    // Neither a node that is not there nor what SWMM has no value of stays beside something new.
    for (const right of ['NODE Nowhere DEPTH', 'LINK O1 VELOCITY']) expect(conditionText(fitCondition(model, { ...depth, right }))).toBe('NODE Pond DEPTH > 0');
    // A unit stays where it is the one that goes with what is asked, and AM and PM become the hour that is meant.
    const asked = (subject: Subject, ask: string, right: string): string => conditionText(fitCondition(model, { left: { subject, id: '', ask }, relation: '>', right }));
    expect([asked('NODE', 'HEAD', '0.5 m'), asked('NODE', 'HEAD', '0.5 m # high'), asked('NODE', 'INFLOW', '0.5 m'), asked('NODE', 'DEPTH', '10\u00a0mm/h'), asked('ORIFICE', 'SETTING', '0.5 m'), asked('SIMULATION', 'TIME', '5 hours')])
      .toEqual(['NODE Pond HEAD > 0.5 m', 'NODE Pond HEAD > 0.5 m # high', 'NODE Pond INFLOW > 0.5', 'NODE Pond DEPTH > 10', 'ORIFICE O1 SETTING > 0.5', 'SIMULATION TIME > 5 hours']);
    expect([asked('NODE', 'DEPTH', '2 PM'), asked('SIMULATION', 'TIME', '10:00 PM'), asked('SIMULATION', 'CLOCKTIME', '6.30 PM')]).toEqual(['NODE Pond DEPTH > 2', 'SIMULATION TIME > 22:00', 'SIMULATION CLOCKTIME > 6.30']);
    expect([asked('SIMULATION', 'CLOCKTIME', '10:00 PM'), asked('SIMULATION', 'CLOCKTIME', '10:00PM'), asked('SIMULATION', 'CLOCKTIME', '12:30 a.m.'), asked('SIMULATION', 'CLOCKTIME', '10:00 AM'), asked('SIMULATION', 'CLOCKTIME', '12:30 PM'), asked('SIMULATION', 'CLOCKTIME', '10:30 min')])
      .toEqual(['SIMULATION CLOCKTIME > 22:00', 'SIMULATION CLOCKTIME > 22:00', 'SIMULATION CLOCKTIME > 0:30', 'SIMULATION CLOCKTIME > 10:00 AM', 'SIMULATION CLOCKTIME > 12:30 PM', 'SIMULATION CLOCKTIME > 10:30']);
    // A named value can stand beside anything, once it is one.
    const beside = { ...depth, left: { ...depth.left, ask: 'HEAD' }, right: 'level' };
    expect(conditionText(fitCondition(model, beside, ['Other', 'Level']))).toBe('NODE Pond HEAD > level');
    expect(conditionText(fitCondition(model, beside))).toBe('NODE Pond HEAD > 0');
    // What the page says of a value already goes along with it, where it is as true of what is asked now.
    const kept = (subject: Subject, ask: string, line: string): [text: string, hazards: number] => {
      const doc = withRules(`RULE T\nIF ${line}\nTHEN ORIFICE O1 SETTING = 1`, QUICK);
      const { condition, hazard } = rulesOf(doc).rules[0]?.clauses[0] ?? {};
      expect(hazard, line).toEqual(expect.any(String));
      const next = conditionText(fitCondition(modelOf(doc), { ...(condition as Condition), left: { subject, id: (condition as Condition).left.id, ask } }, [], [hazard as string]));
      return [next, rulesOf(must(setClause(doc, 1, next))).hazards];
    };
    expect([kept('LINK', 'DEPTH', 'NODE Pond DEPTH > 500 mm'), kept('NODE', 'HEAD', 'NODE Pond DEPTH > 500 mm # high'), kept('ORIFICE', 'TIMEOPEN', 'LINK O1 TIMEOPEN > 30 min'), kept('SIMULATION', 'DAY', 'SIMULATION MONTH = 6–8')])
      .toEqual([['LINK P1 DEPTH > 500 mm', 1], ['NODE Pond HEAD > 500 mm # high', 1], ['ORIFICE O1 TIMEOPEN > 30 min', 1], ['SIMULATION DAY = 6–8', 1]]);
    expect([kept('NODE', 'INFLOW', 'NODE Pond DEPTH > 500 mm'), kept('NODE', 'DEPTH', 'LINK O1 TIMEOPEN > 30 min'), kept('GAGE', '6-HR_DEPTH', 'GAGE Gauge INTENSITY > 10 mm # heavy')])
      .toEqual([['NODE Pond INFLOW > 500', 0], ['NODE Pond DEPTH > 30', 0], ['GAGE Gauge 6-HR_DEPTH > 10 mm # heavy', 0]]);
    // The unit goes, and the note stays.
    expect([asked('GAGE', '6-HR_DEPTH', '10 mm/h # heavy'), asked('SIMULATION', 'CLOCKTIME', '6 PM // in the evening')]).toEqual(['GAGE Gauge 6-HR_DEPTH > 10 # heavy', 'SIMULATION CLOCKTIME > 18:00 // in the evening']);
    // A gauge without rain stays where the condition is about it, and is not picked because a node has its name.
    const dry = { left: { subject: 'GAGE', id: 'Second', ask: 'INTENSITY' }, relation: '>', right: '1' } as const;
    const [says] = rulesOf(withRules('RULE T\nIF GAGE Second INTENSITY > 1\nTHEN ORIFICE O1 SETTING = 1', QUICK)).rules[0]?.clauses.map(({ hazard }) => hazard) ?? [];
    expect([[], [says as string]].map((had) => conditionText(fitCondition(modelOf(parseDoc(QUICK)), dry, [], had)))).toEqual(['GAGE Gauge INTENSITY > 1', 'GAGE Second INTENSITY > 1']);
    // A value that SWMM would take for something else does not go over either.
    expect(conditionText(fitCondition(model, { left: { subject: 'SIMULATION', id: '', ask: 'DATE' }, relation: '>', right: '7/2/26' }))).toBe('SIMULATION DATE > 07/01/2026');
  });

  it('makes the rest of an action fit', () => {
    const model = modelOf(parseDoc(BASE));
    const gate = { subject: 'ORIFICE', id: 'O1', what: 'SETTING', value: '0.25' } as const;
    expect(fitAction(model, gate)).toEqual(gate);
    expect(actionText(fitAction(model, { ...gate, subject: 'PUMP' }))).toBe('PUMP PU1 SETTING = 0.25');
    expect(actionText(fitAction(model, { ...gate, subject: 'PUMP', what: 'STATUS' }))).toBe('PUMP PU1 STATUS = ON');
    expect(actionText(fitAction(model, { ...gate, subject: 'CONDUIT' }))).toBe('CONDUIT P1 STATUS = OPEN');
    expect(actionText(fitAction(model, { ...gate, subject: 'WEIR', value: '3' }))).toBe('WEIR W1 SETTING = 1');
    expect(actionText(fitAction(model, { ...gate, value: 'CURVE Gate' }))).toBe('ORIFICE O1 SETTING = CURVE Gate');
    expect(actionText(fitAction(model, { ...gate, value: 'CURVE Nowhere' }))).toBe('ORIFICE O1 SETTING = 1');
  });
});
