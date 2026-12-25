// The control rules: read as SWMM reads them, which the engine itself is asked about, and changed a line at a time.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EXAMPLE } from '../app/example';
import { runCore } from '../engine/core';
import { modelOf, parseDoc, writeDoc } from './doc';
import type { Doc } from './doc';
import { addClause, addRule, actionText, conditionText, fitAction, fitCondition, namesFor, removeClause, removeRule, renameRule, ruleLines, rulesOf, rulesText, setClause, setJoin, setPriority, setRulesText, subjectsOf } from './rules';

const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
/** Maple Court with a pump beside the pond's orifice, its curve, a control curve and a series for a gate. */
const BASE = `${EXAMPLE.replace('[ORIFICES]', '[PUMPS]\nPU1  Pond  MH11  Lift  ON  0  0\n\n[ORIFICES]').replace('[TIMESERIES]', '[TIMESERIES]\nGates  0:00  1\nGates  3:00  0.5').replace('[CURVES]', '[CURVES]\nGate  CONTROL  0  0\nGate  2  1\nLift  PUMP4  0  0\nLift  2  20')}`;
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
    const { rules, stray, problems } = rulesOf(withRules('IF NODE Pond DEPTH > 1\nRULE R1\nTHEN ORIFICE O1 SETTING = 0\nWHEN NODE Pond DEPTH > 1\nRULE R1 again\nIF NODE Pond DEPTH > 1\nOR NODE Pond DEPTH < 0.1\nTHEN ORIFICE O1 SETTING = 0\nOR ORIFICE O1 SETTING = 1\nPRIORITY high\nRULE R3\nIF NODE Pond DEPTH > 1\nPRIORITY 1'));
    expect(stray.map(({ at, problem }) => [at, problem])).toEqual([[0, 'This line stands before any rule. A rule begins with RULE and its name.'], [3, expect.stringContaining('SWMM does not know “WHEN”')]]);
    expect(rules[0]?.clauses[0]?.problem).toContain('out of place');
    expect(rules[0]?.problems).toEqual(['The rule has no condition yet: a line that begins with IF.']);
    expect(rules[1]?.problems).toEqual(['Another rule is called R1 already.', 'The name of a rule is one word, and “R1 again” is 2.', 'The priority “high” is not a number.']);
    expect(rules[1]?.clauses.map((clause) => clause.problem?.slice(0, 22) ?? null)).toEqual([null, null, null, 'It is out of place: a ']);
    expect(rules[2]?.problems).toEqual([expect.stringContaining('The line PRIORITY: it is out of place'), 'The rule does nothing yet: it has no line that begins with THEN.']);
    expect(problems).toBe(2 + 2 + 3 + 1 + 2);
    expect(rulesOf(parseDoc(EXAMPLE))).toEqual({ rules: [], named: [], stray: [], problems: 0 });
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
  ['SIMULATION DAYOFYEAR < 200', null], ['NODES Pond DEPTHS > 1', null], ['NODE Pond DEPTH > 1 m', null],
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
];
const ACTIONS: [string, string | null][] = [
  ['ORIFICE O1 SETTING = 0.5', null], ['WEIR W1 SETTING = 0', null], ['PUMP PU1 STATUS = OFF', null], ['PUMP PU1 SETTING = 1.2', null], ['CONDUIT P1 STATUS = CLOSED', null],
  ['ORIFICE O1 SETTING = CURVE Gate', null], ['ORIFICE O1 SETTING = TIMESERIES Gates', null], ['ORIFICE O1 SETTING = PID 0.1 0 0', null], ['orifice o1 setting = 1', null],
  ['PUMP PU1 SETTING = CURVE Gate', null],
  ['ORIFICE O1 SETTING = 1.5', 'The setting of an orifice goes from 0, shut, to 1, fully open. 1.5 is outside that.'], ['ORIFICE O1 STATUS = OPEN', 'An orifice takes a SETTING, from 0, shut, to 1, fully open.'],
  ['CONDUIT P1 SETTING = 0.5', 'A conduit can only be opened and closed: STATUS = OPEN or CLOSED.'], ['CONDUIT O1 STATUS = OPEN', 'O1 is an orifice, not a conduit.'],
  ['PUMP O1 STATUS = ON', 'O1 is an orifice, not a pump.'], ['LINK P1 STATUS = OPEN', 'An action is taken on a CONDUIT, a PUMP, an ORIFICE, a WEIR or an OUTLET, and “LINK” is none of them.'],
  ['NODE Pond DEPTH = 1', '“NODE” is none of them.'], ['PUMP PU1 STATUS = OPEN', 'A pump is ON or OFF, not “OPEN”.'], ['CONDUIT P1 STATUS = ON', 'A conduit is OPEN or CLOSED, not “ON”.'],
  ['PUMP PU1 FLOW = 3', 'A pump takes STATUS = ON or OFF, or a SETTING.'], ['ORIFICE O1 SETTING = CURVE Nowhere', 'The model has no curve “Nowhere”.'],
  ['ORIFICE O1 SETTING = TIMESERIES Nowhere', 'The model has no time series “Nowhere”.'], ['ORIFICE O1 SETTING = TIMESERIES Storm', 'Storm is the rain of Gauge, and SWMM does not let a rule use the series of a rain gauge.'],
  ['ORIFICE O1 SETTING = PID 1 2', 'PID is followed by three numbers'], ['ORIFICE Nowhere SETTING = 1', 'The model has no link “Nowhere”.'], ['ORIFICE O1 SETTING =', 'The action is not complete.'],
  ['ORIFICE O1 SETTING = wide', '“wide” is not a setting'], ['ORIFICE O1 SETTING = 0.5 AND WEIR W1 SETTING = 1', '“AND” begins another clause'],
];

describe('what SWMM would stop at', () => {
  it.each(CONDITIONS)('condition: %s', async (text, problem) => {
    const doc = withRules(`RULE T\nIF ${text}\nTHEN ORIFICE O1 SETTING = 1`);
    const read = rulesOf(doc);
    if (problem === null) expect(read.rules[0]?.clauses[0]?.problem).toBeNull();
    else expect(read.rules[0]?.clauses[0]?.problem).toContain(problem);
    expect(read.problems).toBe(problem === null ? 0 : 1);
    // The engine is the judge of what a clause may say.
    expect(await stops(doc)).toBe(problem !== null);
  });

  it.each(ACTIONS)('action: %s', async (text, problem) => {
    const doc = withRules(`RULE T\nIF SIMULATION TIME > 0\nTHEN ${text}`);
    const read = rulesOf(doc);
    if (problem === null) expect(read.rules[0]?.clauses[1]?.problem).toBeNull();
    else expect(read.rules[0]?.clauses[1]?.problem).toContain(problem);
    expect(read.problems).toBe(problem === null ? 0 : 1);
    expect(await stops(doc)).toBe(problem !== null);
  });

  it.each([
    ['a rule out of order', 'RULE T\nTHEN ORIFICE O1 SETTING = 1\nIF SIMULATION TIME > 0'], ['a line before any rule', 'IF SIMULATION TIME > 0'], ['a word that is no keyword', 'RULE T\nWHEN SIMULATION TIME > 0'],
    ['two rules of one name', 'RULE T\nIF SIMULATION TIME > 0\nTHEN ORIFICE O1 SETTING = 1\nRULE T\nIF SIMULATION TIME > 0\nTHEN ORIFICE O1 SETTING = 1'],
    ['a priority that is no number', 'RULE T\nIF SIMULATION TIME > 0\nTHEN ORIFICE O1 SETTING = 1\nPRIORITY high'], ['an OR among the actions', 'RULE T\nIF SIMULATION TIME > 0\nTHEN ORIFICE O1 SETTING = 1\nOR WEIR W1 SETTING = 1'],
    ['a name of two words', 'RULE T two\nIF SIMULATION TIME > 0\nTHEN ORIFICE O1 SETTING = 1'], ['a named value with a word of SWMM', 'VARIABLE DEPTH = NODE Pond DEPTH'],
  ])('the engine stops at %s, and so does the page', async (_what, rules) => {
    const doc = withRules(rules);
    expect(rulesOf(doc).problems).toBeGreaterThan(0);
    expect(await stops(doc)).toBe(true);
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
    // A rule on a node is mostly about a pond, so the ponds come first.
    expect(namesFor(model, 'NODE').slice(0, 2)).toEqual(['Pond', 'MH1']);
    expect(namesFor(model, 'LINK').slice(-3)).toEqual(['PU1', 'O1', 'W1']);
    expect(namesFor(model, 'SIMULATION')).toEqual([]);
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
    expect(conditionText(fitCondition(model, { ...depth, right: 'NODE Nowhere DEPTH' }))).toBe('NODE Pond DEPTH > 0');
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
