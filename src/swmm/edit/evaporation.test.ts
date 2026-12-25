// The evaporation of a model. The engine is the judge: what the page reads from the lines is what SWMM makes of them,
// what the page says SWMM stops at, it stops at, and what the page writes, it runs.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rowsOf } from '../../compare/model';
import { EXAMPLE } from '../app/example';
import { runCore } from '../engine/core';
import { readOutput } from '../results/read';
import { readReport } from '../results/report';
import { auditOf } from './audit';
import { modelOf, parseDoc, writeDoc } from './doc';
import type { Doc } from './doc';
import { evaporationHazards, evaporationOf, fileOfRates, idleRecovery, ratesBy, setDryOnly, setEvaporation, setEvaporationKind, setEvaporationMonths, setEvaporationReadings, setEvaporationSeries, setRecovery, startTrouble } from './evaporation';
import { fieldsOf, modelFields } from './fields';
import { seriesFor } from './named';
import { setCell, setOption, usedGauges } from './objects';
import { readingsOf, runOf } from './tables';
import type { Outcome } from './tables';

const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
const run = (doc: Doc) => runCore(writeDoc(doc), new Map(), () => {}, { wasmBinary });
const report = async (doc: Doc): Promise<string> => (await run(doc)).report;
const errorsOf = (text: string): string => (text.match(/ERROR \d+[^\n]*/g) ?? []).join(' | ');
const done = (outcome: Outcome): Doc => {
  if ('problem' in outcome) throw new Error(outcome.problem);
  return outcome;
};
const problemOf = (outcome: Outcome): string => ('problem' in outcome ? outcome.problem : '');
const rows = (doc: Doc): string[] => rowsOf(modelOf(doc), 'EVAPORATION').map((row) => row.join(' '));
/** The second number of a line of the report's balances: a depth in millimetres, or 10^6 litres. */
const second = (text: string, label: string): number => Number(new RegExp(`${label} \\.+\\s+-?[\\d.]+\\s+(-?[\\d.]+)`).exec(text)?.[1] ?? Number.NaN);
/** What evaporated from the surface in the whole run, as a depth in millimetres, from the balance of the runoff, which is the first. */
const lost = (text: string): number => second(text, 'Evaporation Loss');
const audited = (doc: Doc, kind: string): string[] => auditOf(doc).filter((one) => one.kind === kind && /evaporat|run starts|first reading/i.test(one.says)).map((one) => one.says);
const readings = (doc: Doc, name: string): string[] => rowsOf(modelOf(doc), 'TIMESERIES').filter(([one]) => one === name).map((row) => row.slice(1).join(' '));
const linesOf = (doc: Doc): string[] => (doc.parts.find((part) => part.name === 'EVAPORATION')?.lines ?? []).filter((line) => line.trim() !== '');
const field = (doc: Doc, id: string) => modelFields(doc).flatMap((group) => group.fields).find((one) => one.id === id);
/** The model with another time for its run. The report starts with it. */
function between(doc: Doc, [startDate, startTime]: readonly [string, string], [endDate, endTime]: readonly [string, string]): Doc {
  return Object.entries({ START_DATE: startDate, START_TIME: startTime, REPORT_START_DATE: startDate, REPORT_START_TIME: startTime, END_DATE: endDate, END_TIME: endTime })
    .reduce((next, [name, value]) => setOption(next, name, value), doc);
}

const SUN = 'Sun 07/01/2026 0:00 10\nSun 07/01/2026 6:00 10\n';
const PATTERNS = '[PATTERNS]\nSeasons MONTHLY 1 1 1 1 1 1 1 1 1 1 1 1\nWeek DAILY 1 1 1 1 1 1 1\n';
/** The example with lines for its evaporation, a time series of ten a day (or another) and two patterns. */
function withSun(lines: string, sun = SUN): Doc {
  const whole = EXAMPLE.replace('\n[TIMESERIES]\n', `\n[TIMESERIES]\n${sun}`).replace('\n[SUBAREAS]\n', `\n[EVAPORATION]\n${lines}\n\n${PATTERNS}\n[SUBAREAS]\n`);
  if (!whole.includes(sun) || !whole.includes('[EVAPORATION]')) throw new Error('The example has no [TIMESERIES] or no [SUBAREAS] as the test knows them.');
  return parseDoc(whole);
}
// The storm of the example is on the first of July.
const months = (july: string, others = '0'): string => Array.from({ length: 12 }, (_, m) => (m === 6 ? july : others)).join(' ');

describe('reading the evaporation of a file', () => {
  it('reads each way of saying it as SWMM does', async () => {
    expect(evaporationOf(modelOf(parseDoc(EXAMPLE)))).toEqual({ kind: 'CONSTANT', rate: '0', months: [], series: '', dryOnly: false, recovery: '', problem: null });
    expect(lost(await report(parseDoc(EXAMPLE)))).toBe(0);
    const steady = withSun('CONSTANT 10');
    expect(evaporationOf(modelOf(steady))).toMatchObject({ kind: 'CONSTANT', rate: '10', problem: null });
    const steadyText = await report(steady);
    expect(errorsOf(steadyText)).toBe('');
    expect(lost(steadyText)).toBeGreaterThan(0);
    // The page reads the same number from the report, and none from the pond, which has no evaporation of its own.
    expect(readReport(steadyText).evaporated).toEqual({ surface: lost(steadyText), aquifers: null, network: 0 });
    expect(readReport(await report(parseDoc(EXAMPLE))).evaporated).toEqual({ surface: 0, aquifers: null, network: 0 });
    // Ten a day in July is the same thing to a run in July, and ten a day in every other month is nothing to it.
    const july = withSun(`MONTHLY ${months('10')}`);
    expect(evaporationOf(modelOf(july))).toMatchObject({ kind: 'MONTHLY', rate: '', months: months('10').split(' '), problem: null });
    expect(lost(await report(july))).toBe(lost(steadyText));
    expect(lost(await report(withSun(`MONTHLY ${months('0', '10')}`)))).toBe(0);
    // A time series that says ten a day from the start.
    const series = withSun('TIMESERIES sun');
    expect(evaporationOf(modelOf(series))).toMatchObject({ kind: 'TIMESERIES', series: 'sun', months: [], problem: null });
    const seriesText = await report(series);
    expect(errorsOf(seriesText)).toBe('');
    expect(lost(seriesText)).toBe(lost(steadyText));
  });

  it('knows what SWMM makes of the readings of a time series: a rate from its time on, and a time without a date from the start of the run', async () => {
    const steady = lost(await report(withSun('CONSTANT 10')));
    expect(lost(await report(withSun('CONSTANT 0')))).toBe(0);
    // Nothing for the first three hours, which have the storm in them, then ten a day: less than ten a day all through.
    const late = lost(await report(withSun('TIMESERIES Sun', 'Sun 07/01/2026 0:00 0\nSun 07/01/2026 3:00 10\n')));
    expect(late).toBeGreaterThan(0);
    expect(late).toBeLessThan(steady);
    // Ten a day for those three hours and nothing after them is more, and still less than ten a day all through.
    const early = lost(await report(withSun('TIMESERIES Sun', 'Sun 07/01/2026 0:00 10\nSun 07/01/2026 3:00 0\n')));
    expect(early).toBeGreaterThan(late);
    expect(early).toBeLessThan(steady);
    // The same readings without their dates say the same, as a clock or in hours.
    const undated = withSun('TIMESERIES Sun', 'Sun 0:00 0\nSun 3:00 10\n');
    expect(evaporationOf(modelOf(undated)).problem).toBeNull();
    expect(lost(await report(undated))).toBe(late);
    expect(lost(await report(withSun('TIMESERIES Sun', 'Sun 0 0\nSun 3 10\n')))).toBe(late);
    expect(lost(await report(withSun('TIMESERIES Sun', 'Sun 0:00 10\nSun 3:00 0\n')))).toBe(early);
    // The run of the example starts at midnight, where the hour of the day and the time since the start are one number.
    // From two o'clock to eight they are not, and a time without a date is the time since the start.
    const option = (text: string, name: string, value: string): string => {
      const next = text.replace(new RegExp(`^(${name}\\s+)\\S+`, 'm'), (_, head: string) => `${head}${value}`);
      if (next === text) throw new Error(`The example has no ${name} as the test knows it.`);
      return next;
    };
    const fromTwo = (doc: Doc): Doc => parseDoc(option(option(option(writeDoc(doc), 'START_TIME', '02:00:00'), 'REPORT_START_TIME', '02:00:00'), 'END_TIME', '08:00:00'));
    const counted = lost(await report(fromTwo(undated)));
    expect(counted).toBe(lost(await report(fromTwo(withSun('TIMESERIES Sun', 'Sun 07/01/2026 2:00 0\nSun 07/01/2026 5:00 10\n')))));
    expect(counted).toBeLessThan(lost(await report(fromTwo(withSun('TIMESERIES Sun', 'Sun 07/01/2026 0:00 0\nSun 07/01/2026 3:00 10\n')))));
    // The audit has nothing to say of readings without dates, and says what SWMM would stop at.
    for (const kind of ['never', 'stops', 'wrong']) expect(audited(undated, kind)).toEqual([]);
    expect(audited(withSun('TIMESERIES Moon'), 'stops')).toEqual(['The evaporation follows the time series Moon, which the model has not.']);
  });

  // Each with the run, the readings, and what the page says of its start, where the run starts with another rate than the readings give.
  const DAY = [['07/01/2026', '00:00'], ['07/01/2026', '06:00']] as const;
  const AFTERNOON = [['07/01/2026', '14:00'], ['07/01/2026', '20:00']] as const;
  const starts: readonly (readonly [what: string, run: typeof DAY | typeof AFTERNOON, sun: readonly string[], says: RegExp | null])[] = [
    ['from the start', DAY, ['07/01/2026 0:00 4', '07/01/2026 2:00 8', '07/01/2026 4:00 2'], null],
    ['only from before the day of the start', DAY, ['06/01/2026 0:00 0', '06/20/2026 0:00 10'], /^The run starts while Sun says 10 mm\/day, and SWMM takes 0 all through: /],
    ['once a month, with the next after the run', DAY, ['05/15/2026 0:00 10', '06/15/2026 0:00 5', '07/15/2026 0:00 20'], /says 5 mm\/day, and SWMM takes 10 all through: /],
    ['from before the day and later in the run', DAY, ['06/01/2026 0:00 1', '07/01/2026 3:00 7'], /says 1 mm\/day, and SWMM takes 7 until|says 1 mm\/day, and SWMM takes 7 all through: /],
    ['with one at midnight', DAY, ['06/01/2026 0:00 1', '07/01/2026 0:00 2', '07/01/2026 3:00 3'], null],
    ['that begin after the start', DAY, ['3:00 10'], /^The first reading of Sun, 10 mm\/day, is for 07\/01\/2026 3:00, and SWMM has that rate from the start of the run on\. Let the series begin with a reading for 07\/01\/2026 0:00\.$/],
    ['that begin after the start with nothing', DAY, ['3:00 0', '4:00 10'], null],
    ['four of that day before the start', AFTERNOON, ['6:00 1', '8:00 2', '10:00 3', '12:00 4', '18:00 5'].map((one) => `07/01/2026 ${one}`), /says 4 mm\/day, and SWMM takes 2 until 07\/01\/2026 18:00: it does not look back/],
    ['two of that day before the start', AFTERNOON, ['6:00 1', '12:00 2', '16:00 3'].map((one) => `07/01/2026 ${one}`), null],
    ['one of that day and one at the start', AFTERNOON, ['6:00 1', '14:00 3', '16:00 4'].map((one) => `07/01/2026 ${one}`), null],
    ['two of that day and one at the start', AFTERNOON, ['6:00 1', '8:00 2', '14:00 3', '16:00 4'].map((one) => `07/01/2026 ${one}`), /says 3 mm\/day, and SWMM takes 2 until 07\/01\/2026 16:00: /],
    ['up to the end of the run', DAY, ['07/01/2026 0:00 4', '07/01/2026 6:00 8'], null],
  ];
  it.each(starts)('goes through the readings of a series as SWMM does: %s', async (_what, [from, to], sun, says) => {
    const doc = between(withSun('TIMESERIES Sun', sun.map((one) => `Sun ${one}\n`).join('')), from, to);
    const { report: text, output } = await run(doc);
    expect(errorsOf(text)).toBe('');
    const run6 = runOf(modelOf(doc));
    const rates = ratesBy(readingsOf(modelOf(doc), 'Sun'), run6);
    const results = readOutput(output as ArrayBuffer);
    const engine = [...results.series('system', 0, 'potentialEvaporation')];
    // Every two minutes, but for the quarter of an hour after a reading: SWMM's dry step is ten minutes.
    let compared = 0;
    engine.forEach((rate, i) => {
      const moment = run6.start + ((i + 1) * 2) / 60;
      const last = rates.findLast(({ at }) => at <= moment) as { at: number; rate: number };
      if (moment - last.at < 0.25) return;
      compared += 1;
      expect(rate).toBeCloseTo(last.rate, 3);
    });
    expect(compared).toBeGreaterThan(100);
    const said = startTrouble(modelOf(doc));
    if (says === null) expect(said).toBeNull();
    else expect(said).toMatch(says);
    // The audit says it, and so does the form, under the readings.
    expect(audited(doc, 'wrong')).toEqual(said === null ? [] : [said]);
    if (said !== null) expect(field(doc, 'evaporation-table')?.hint).toContain(said);
    // A series that begins with the start of the run has the rates that it says from there on.
    const [first, ...rest] = readingsOf(modelOf(doc), 'Sun').filter(({ x }) => x > run6.start);
    const begun = ratesBy([{ x: run6.start, y: 9 }, ...(first ? [first, ...rest] : [])], run6);
    expect(begun[0]).toEqual({ at: run6.start, rate: 9 });
  });

  it('reads a later line in place of an earlier one, and what goes with any way', async () => {
    const twice = withSun(`MONTHLY ${months('0', '10')}\nConstant 10\nDRY_ONLY no\nRECOVERY Seasons`);
    expect(evaporationOf(modelOf(twice))).toMatchObject({ kind: 'CONSTANT', rate: '10', months: [], dryOnly: false, recovery: 'Seasons', problem: null });
    const all = await report(twice);
    expect(errorsOf(all)).toBe('');
    expect(lost(all)).toBe(lost(await report(withSun('CONSTANT 10'))));
    // With nothing evaporating while it rains, less does.
    const dry = withSun('CONSTANT 10\nDRY_ONLY YES');
    expect(evaporationOf(modelOf(dry))).toMatchObject({ dryOnly: true, problem: null });
    const less = await report(dry);
    expect(errorsOf(less)).toBe('');
    expect(lost(less)).toBeLessThan(lost(all));
  });

  it('says what SWMM stops at, and SWMM stops at it', async () => {
    const stops = async (lines: string, error: string, words: RegExp): Promise<void> => {
      const doc = withSun(lines);
      expect(evaporationOf(modelOf(doc)).problem).toMatch(words);
      expect(errorsOf(await report(doc))).toContain(error);
    };
    await stops('HOURLY 10', 'ERROR 205', /begins with HOURLY, which is no word that SWMM knows there/);
    await stops('CONSTANT', 'ERROR 203', /line CONSTANT of the evaporation has nothing after that word/);
    await stops('CONSTANT much', 'ERROR 211', /evaporation is much, which is not a number/);
    await stops('MONTHLY 1 2 3 4 5', 'ERROR 203', /line MONTHLY of the evaporation has 5 numbers, and SWMM needs 12/);
    await stops(`MONTHLY ${months('ten')}`, 'ERROR 211', /has ten where a number goes/);
    await stops('TIMESERIES Moon', 'ERROR 209', /follows the time series Moon, which the model has not/);
    await stops('TIMESERIES Storm', 'ERROR 158', /follows the time series Storm, which is the rain of a gauge/);
    await stops('CONSTANT 3\nDRY_ONLY MAYBE', 'ERROR 205', /says MAYBE, which is neither YES nor NO/);
    await stops('CONSTANT 3\nDRY_ONLY', 'ERROR 203', /says neither YES nor NO/);
    await stops('CONSTANT 3\nRECOVERY Nobody', 'ERROR 209', /follows the pattern Nobody, which the model has not/);
    await stops('CONSTANT 3\nRECOVERY', 'ERROR 203', /names no pattern/);
    // The two ways that read a climate file, in a model that names none.
    await stops('TEMPERATURE', 'ERROR 336', /comes from a climate file, and the model names none/);
    await stops(`FILE ${months('1', '1')}`, 'ERROR 336', /comes from a climate file, and the model names none/);
    await stops('FILE', 'ERROR 203', /line FILE of the evaporation has nothing after that word/);
  });
});

describe('what SWMM runs with and gets wrong', () => {
  it('makes water of a rate below 0, so the page takes none and names one that is there', async () => {
    const none = await report(withSun('CONSTANT 0'));
    const ranOff = (text: string): number => second(text, 'Surface Runoff');
    const below = withSun('CONSTANT -10');
    expect(ranOff(await report(below))).toBeGreaterThan(ranOff(none) + 1);
    expect(audited(below, 'wrong')).toEqual(['The evaporation goes down to -10 mm/day. SWMM makes water of a rate below 0 and puts it on the ground.']);
    expect(audited(withSun(`MONTHLY ${months('-2.5')}`), 'wrong')).toHaveLength(1);
    // A month that the run does not have is not in it.
    expect(audited(withSun(`MONTHLY ${months('1', '-2')}`), 'wrong')).toEqual([]);
    const follows = withSun('TIMESERIES Sun', 'Sun 0:00 3\nSun 1:00 -4\nSun 2:00 3\n');
    expect(audited(follows, 'wrong')).toEqual(['The evaporation goes down to -4 mm/day. SWMM makes water of a rate below 0 and puts it on the ground.']);
    // What the file adds month by month can take a steady rate below 0 as well.
    const added = withSun(`CONSTANT 0.5\n\n[ADJUSTMENTS]\nEVAPORATION ${months('-1')}`);
    expect(ranOff(await report(added))).toBeGreaterThan(ranOff(none));
    expect(audited(added, 'wrong')).toEqual(['The evaporation goes down to -0.5 mm/day. SWMM makes water of a rate below 0 and puts it on the ground.']);
    // None of the ways to change it takes such a number.
    expect(problemOf(setEvaporation(withSun('CONSTANT 3'), '-1'))).toBe('It cannot be below 0.');
    expect(problemOf(setEvaporationReadings(follows, '0:00 3\n1:00 -4\n2:00 3'))).toBe('Reading 2 is below 0, and SWMM would make water of that.');
    expect(problemOf(setEvaporationReadings(follows, '0:00 3\n1:00 much'))).not.toBe('');
    expect(readings(done(setEvaporationReadings(follows, '0:00 3\n1:00 0')), 'Sun')).toEqual(['0:00 3', '1:00 0']);
    expect(problemOf(setEvaporationReadings(withSun('CONSTANT 3'), '0:00 3'))).toBe('The evaporation follows no time series of the model.');
    // Nor does another way of saying it bring one along.
    expect(rows(done(setEvaporationKind(below, 'MONTHLY')))).toEqual([`MONTHLY ${months('0')}`]);
    expect(readings(done(setEvaporationKind(below, 'TIMESERIES')), 'Evaporation')).toEqual(['0:00 0']);
    expect(rows(done(setEvaporationKind(withSun(`MONTHLY ${months('-2.5', '6')}`), 'CONSTANT')))).toEqual(['CONSTANT 5.5']);
    expect(rows(done(setEvaporationKind(follows, 'CONSTANT')))).toEqual(['CONSTANT 2.5']);
  });

  it('adds what the file adds by the month again at every step where the evaporation follows a series', async () => {
    const adjusted = (line: string, amount: string): Doc => withSun(`${line}\n\n[ADJUSTMENTS]\nEVAPORATION ${months(amount)}`, 'Sun 0:00 3\n');
    const steady = adjusted('CONSTANT 3', '1');
    const climbs = adjusted('TIMESERIES Sun', '1');
    const rates = async (doc: Doc): Promise<number[]> => [...readOutput((await run(doc)).output as ArrayBuffer).series('system', 0, 'potentialEvaporation')];
    expect((await rates(steady)).every((rate) => Math.abs(rate - 4) < 1e-3)).toBe(true);
    expect((await rates(climbs)).at(-1)).toBeGreaterThan(40);
    expect(evaporationHazards(steady)).toEqual([]);
    expect(evaporationHazards(climbs)).toEqual([expect.stringMatching(/^The file adds to the evaporation by the month \(\[ADJUSTMENTS\]\), and where the evaporation follows a time series SWMM adds that again at every step/)]);
    // Nothing is added in the month of the run, so nothing piles up.
    expect(evaporationHazards(withSun(`TIMESERIES Sun\n\n[ADJUSTMENTS]\nEVAPORATION ${months('0', '1')}`, 'Sun 0:00 3\n'))).toEqual([]);
    // The page does not turn a steady rate that has such a line into a series.
    expect(problemOf(setEvaporationKind(steady, 'TIMESERIES'))).toMatch(/adds that again at every step/);
  });

  it('loses its place in a series that something else follows, so the page offers none of those and names one that is there', async () => {
    const SHARED = 'Sun 0:00 1\nSun 1:00 0\nSun 2:00 0\nSun 3:00 5\nSun 4:00 9\n';
    const own = withSun('TIMESERIES Sun', SHARED);
    const shared = parseDoc(`${writeDoc(own)}\n[INFLOWS]\nMH1 FLOW Sun FLOW 1.0 1.0\n`);
    const [alone, both] = [await run(own), await run(shared)];
    expect(errorsOf(both.report)).toBe('');
    const rates = (result: typeof alone): string => [...readOutput(result.output as ArrayBuffer).series('system', 0, 'potentialEvaporation')].map((rate) => rate.toFixed(2)).join(' ');
    expect(rates(both)).not.toBe(rates(alone));
    expect(audited(own, 'wrong')).toEqual([]);
    expect(audited(shared, 'wrong')).toEqual([expect.stringMatching(/^The evaporation follows the time series Sun, which is the inflow at MH1 as well\. SWMM keeps one place in a series/)]);
    // The form says so, and leaves the readings to the Data tab: they are the inflow's too.
    expect(field(shared, 'evaporation-series')).toMatchObject({ value: 'Sun', choices: [['Sun', 'Sun, which is the inflow at MH1 as well']], hint: expect.stringMatching(/Pick another, or make one in the Data tab\.$/) });
    expect(field(shared, 'evaporation-table')).toBeUndefined();
    // The same from the side of the inflow, and of an outfall.
    const inflow = fieldsOf(shared, { kind: 'junction', id: 'MH1' }).flatMap((group) => group.fields).find((one) => one.id === 'inflow-series');
    expect(inflow?.choices).toEqual([['', 'None'], ['Sun', 'Sun, which is the evaporation as well']]);
    const tidal = setCell(setCell(own, 'OUTFALLS', 'Creek', 2, 'TIMESERIES'), 'OUTFALLS', 'Creek', 3, 'Sun');
    expect(fieldsOf(tidal, { kind: 'outfall', id: 'Creek' }).flatMap((group) => group.fields).find((one) => one.id === 'outfall-data')).toMatchObject({ value: 'Sun', choices: [['Sun', 'Sun, which is the evaporation as well']] });
    // Nothing else gets the series of the evaporation, and the evaporation gets none of theirs.
    expect(seriesFor(own, 'other')).toEqual([]);
    expect(seriesFor(own, 'evaporation')).toEqual(['Sun']);
    const inflows = parseDoc(`${writeDoc(withSun('CONSTANT 10'))}\n[INFLOWS]\nMH1 FLOW Sun FLOW 1.0 1.0\n`);
    expect(seriesFor(inflows, 'evaporation')).toEqual([]);
    expect(rows(done(setEvaporationKind(inflows, 'TIMESERIES')))).toEqual(['TIMESERIES Evaporation']);
    const [moved] = [done(setEvaporationKind(inflows, 'TIMESERIES'))];
    expect(problemOf(setEvaporationSeries(moved, 'Sun'))).toMatch(/^Sun is the inflow at MH1\. SWMM keeps one place in a series/);
  });

  it('stops at the series of a gauge that is used, and only loses its place for one that is not', async () => {
    const SHARED = 'Sun 0:00 1\nSun 1:00 0\nSun 2:00 0\nSun 3:00 5\nSun 4:00 9\n';
    const idle = parseDoc(writeDoc(withSun('TIMESERIES Sun', SHARED)).replace(/^(Gauge +INTENSITY.*)$/m, '$1\nIdle INTENSITY 0:10 1.0 TIMESERIES Sun'));
    expect([...usedGauges(modelOf(idle))]).toEqual(['GAUGE']);
    const text = await report(idle);
    expect(errorsOf(text)).toBe('');
    expect(lost(text)).not.toBe(lost(await report(withSun('TIMESERIES Sun', SHARED))));
    expect(audited(idle, 'stops')).toEqual([]);
    expect(audited(idle, 'wrong')).toEqual([expect.stringMatching(/which is the rain of Idle as well\. SWMM keeps one place/)]);
    const used = setCell(idle, 'SUBCATCHMENTS', 'Park', 1, 'Idle');
    expect(errorsOf(await report(used))).toContain('ERROR 158');
    expect(audited(used, 'stops')).toEqual(['The evaporation follows the time series Sun, which is the rain of a gauge, and SWMM stops at a series that is both.']);
    expect(audited(used, 'wrong')).toEqual([]);
  });
});

describe('what evaporated in a run', () => {
  const swap = (text: string, from: string | RegExp, to: string): string => {
    const next = text.replace(from, to);
    if (next === text) throw new Error(`The example has no ${String(from)} as the test knows it.`);
    return next;
  };
  const AQUIFER = '\n[AQUIFERS]\nSand 0.46 0.13 0.23 30 10 4.5 0.35 4 0.05 94 104 0.3\n\n[GROUNDWATER]\nMaple_1 Sand MH1 106 0.001 1.5 0 0 0 0 *\n';
  const pond = (text: string): string => swap(text, 'TABULAR  Pond_area  0       0', 'TABULAR  Pond_area  0       1');
  const channel = (text: string): string => swap(text, /^P11 +CIRCULAR.*$/m, 'P11 RECT_OPEN 0.6 200 0 0 1');
  /** The storm goes on until the run ends. */
  const wet = (text: string): string => swap(text, /^Storm +1:20 +0$/m, Array.from({ length: 28 }, (_, i) => `Storm ${Math.floor((80 + i * 10) / 60)}:${String((80 + i * 10) % 60).padStart(2, '0')} 11`).join('\n'));
  const rated = (text: string, lines = 'CONSTANT 10'): string => swap(text, '\n[SUBAREAS]\n', `\n[EVAPORATION]\n${lines}\n\n[SUBAREAS]\n`);

  it('is told apart: from the surface, from the aquifers, and from the ponds and the open channels', async () => {
    const from = async (text: string) => readReport(await report(parseDoc(text))).evaporated;
    const bare = await from(rated(EXAMPLE));
    expect(bare).toEqual({ surface: expect.any(Number), aquifers: null, network: 0 });
    const [ponds, channels] = [await from(rated(pond(EXAMPLE))), await from(rated(channel(EXAMPLE)))];
    expect(ponds).toMatchObject({ surface: bare.surface, aquifers: null });
    expect(ponds.network).toBeGreaterThan(0);
    // An open channel loses water as a pond does, whatever the pond has for its own.
    expect(channels.network).toBeGreaterThan(0);
    const text = await report(parseDoc(rated(`${EXAMPLE}${AQUIFER}`)));
    const ground = readReport(text).evaporated;
    expect(ground.aquifers).toBeCloseTo(second(text, 'Upper Zone ET') + second(text, 'Lower Zone ET'), 6);
    expect(ground.aquifers).toBeGreaterThan(0);
  });

  it('goes on from ponds and open channels in the rain when nothing evaporates from the surface then', async () => {
    for (const water of [pond, channel]) {
      const whole = wet(water(EXAMPLE));
      const [always, dry] = [readReport(await report(parseDoc(rated(whole)))).evaporated, readReport(await report(parseDoc(rated(whole, 'CONSTANT 10\nDRY_ONLY YES')))).evaporated];
      expect(always.surface).toBeGreaterThan(1);
      expect(dry.surface).toBe(0);
      expect(dry.network).toBeGreaterThan(0);
      expect(dry.network).toBe(always.network);
    }
    expect(field(parseDoc(EXAMPLE), 'evaporation-dry')).toMatchObject({ choices: [['NO', 'It evaporates all the same'], ['YES', 'Nothing evaporates from the surface']], hint: expect.stringContaining('Ponds and open channels lose water in the rain either way') });
  });

  it('is not the pond’s for the surface’s where the runoff comes from a file', async () => {
    // The file as SWMM writes it (runoff_initFile and runoff_saveToFile in runoff.c): its stamp, four whole numbers, and for each step its seconds and eight numbers for each subcatchment, the fifth of them the runoff.
    const [many, steps, LPS] = [rowsOf(modelOf(parseDoc(EXAMPLE)), 'SUBCATCHMENTS').length, 400, 4];
    const file = new DataView(new ArrayBuffer(28 + steps * 4 * (1 + many * 8)));
    [...'SWMM5-RUNOFF'].forEach((letter, i) => file.setUint8(i, letter.charCodeAt(0)));
    [many, 0, LPS, steps].forEach((value, i) => file.setInt32(12 + i * 4, value, true));
    for (let step = 0; step < steps; step += 1) {
      const at = 28 + step * 4 * (1 + many * 8);
      file.setFloat32(at, 60, true);
      for (let i = 0; i < many; i += 1) file.setFloat32(at + 4 * (1 + i * 8 + 4), 5, true);
    }
    const doc = parseDoc(swap(rated(pond(EXAMPLE)), '\n[RAINGAGES]\n', '\n[FILES]\nUSE RUNOFF "runoff.dat"\n\n[RAINGAGES]\n'));
    const { report: text } = await runCore(writeDoc(doc), new Map([['runoff.dat', new Uint8Array(file.buffer)]]), () => {}, { wasmBinary });
    expect(errorsOf(text)).toBe('');
    expect(text).toMatch(/Runoff Quantity Continuity\s+\*+\s+Runoff supplied by interface file/);
    const read = readReport(text);
    expect(read.evaporated).toEqual({ surface: null, aquifers: null, network: expect.any(Number) });
    expect(read.evaporated.network).toBeGreaterThan(0);
    expect(read.continuity.runoff).toBeNull();
    expect(read.continuity.routing).toBe(Number(/Continuity Error \(%\) \.+\s*(\S+)/.exec(text)?.[1]));
  });
});

describe('changing the evaporation', () => {
  it('goes from one way to another and keeps of the numbers what the new way can say', async () => {
    const start = withSun('CONSTANT 10\nDRY_ONLY YES');
    const monthly = done(setEvaporationKind(start, 'monthly'));
    expect(rows(monthly)).toEqual([`MONTHLY ${months('10', '10')}`, 'DRY_ONLY YES']);
    expect(lost(await report(monthly))).toBe(lost(await report(start)));
    expect(setEvaporationKind(monthly, 'MONTHLY')).toBe(monthly);
    // Twelve months become their mean.
    const uneven = done(setEvaporationMonths(monthly, '0 0 0 3 6 9 12 9 6 3 0 0'));
    expect(rows(done(setEvaporationKind(uneven, 'CONSTANT')))).toEqual(['CONSTANT 4', 'DRY_ONLY YES']);
    // A time series that is there and says just this will do, and one that says something else stays as it is.
    expect(rows(done(setEvaporationKind(start, 'TIMESERIES')))).toEqual(['TIMESERIES Sun', 'DRY_ONLY YES']);
    const series = done(setEvaporationKind(uneven, 'TIMESERIES'));
    expect(rows(series)).toEqual(['TIMESERIES Evaporation', 'DRY_ONLY YES']);
    expect(readings(series, 'Evaporation')).toEqual(['0:00 12']);
    expect(readings(series, 'Sun')).toEqual(readings(start, 'Sun'));
    expect(lost(await report(series))).toBe(lost(await report(uneven)));
    expect(rows(done(setEvaporationKind(series, 'CONSTANT')))).toEqual(['CONSTANT 12', 'DRY_ONLY YES']);
    expect(rows(done(setEvaporationKind(series, 'MONTHLY')))).toEqual([`MONTHLY ${months('12', '12')}`, 'DRY_ONLY YES']);
    // A model whose only series is its rain gets a series of its own: the rate that was, from the start of the run.
    const bare = parseDoc(EXAMPLE);
    const made = done(setEvaporationKind(done(setEvaporation(bare, '10')), 'TIMESERIES'));
    expect(rows(made)).toEqual(['TIMESERIES Evaporation']);
    expect(rowsOf(modelOf(made), 'TIMESERIES').filter(([name]) => name === 'Evaporation')).toEqual([['Evaporation', '0:00', '10']]);
    expect(lost(await report(made))).toBe(lost(await report(done(setEvaporation(bare, '10')))));
    expect(rowsOf(modelOf(done(setEvaporationKind(bare, 'TIMESERIES'))), 'TIMESERIES').at(-1)).toEqual(['Evaporation', '0:00', '0']);
    // A climate file is not the page's to make.
    expect(problemOf(setEvaporationKind(bare, 'FILE'))).toMatch(/needs a climate file, and the model names none/);
    expect(problemOf(setEvaporationKind(bare, 'TEMPERATURE'))).toMatch(/needs a climate file/);
    expect(problemOf(setEvaporationKind(bare, 'SOMEHOW'))).toMatch(/no way of saying the evaporation/);
    // In a file that says nothing of evaporation the line comes with the first change.
    expect(rows(done(setEvaporationKind(bare, 'MONTHLY')))).toEqual([`MONTHLY ${months('0')}`]);
    expect(rows(done(setEvaporation(bare, '2,5')))).toEqual(['CONSTANT 2.5']);
  });

  it('makes of a run over two months a series with a reading for each, and of such a series the rates of its months', async () => {
    const start = between(withSun('MONTHLY 1 1 1 1 1 4 10 1 1 1 1 1'), ['06/30/2026', '12:00'], ['07/01/2026', '12:00']);
    const series = done(setEvaporationKind(start, 'TIMESERIES'));
    expect(readings(series, 'Evaporation')).toEqual(['06/30/2026 12:00 4', '07/01/2026 0:00 10']);
    const rates = async (doc: Doc): Promise<string> => [...readOutput((await run(doc)).output as ArrayBuffer).series('system', 0, 'potentialEvaporation')].map((rate) => rate.toFixed(2)).join(' ');
    expect(await rates(series)).toBe(await rates(start));
    expect(audited(series, 'wrong')).toEqual([]);
    // The months of the run get their own rates back, and the others the mean of the run.
    expect(rows(done(setEvaporationKind(series, 'MONTHLY')))).toEqual(['MONTHLY 7 7 7 7 7 4 10 7 7 7 7 7']);
    expect(rows(done(setEvaporationKind(series, 'CONSTANT')))).toEqual(['CONSTANT 7']);
  });

  it('changes only the line that counts, and leaves its comment and the way its first word is written', () => {
    const noted = withSun(';the airport says this\nConstant   10   ; mean of July\nDry_Only  no  ; as measured');
    const kept = (doc: Doc): string[] => linesOf(doc);
    expect(kept(done(setEvaporation(noted, '4')))).toEqual([';the airport says this', expect.stringMatching(/^Constant\s+4\s+; mean of July$/), 'Dry_Only  no  ; as measured']);
    expect(kept(done(setDryOnly(noted, true)))).toEqual([';the airport says this', 'Constant   10   ; mean of July', expect.stringMatching(/^Dry_Only\s+YES\s+; as measured$/)]);
    expect(kept(done(setEvaporationKind(noted, 'MONTHLY')))[1]).toMatch(/^MONTHLY(\s+10){12}\s+; mean of July$/);
    // Another way before it that SWMM would stop at goes with the change, since no form shows it. One that it only reads over stays.
    const [stops, stays] = [withSun('MONTHLY 1 2 3\nCONSTANT 10'), withSun('MONTHLY 1 1 1 1 1 1 1 1 1 1 1 1\nCONSTANT 10')];
    expect(rows(done(setEvaporation(stops, '4')))).toEqual(['CONSTANT 4']);
    expect(rows(done(setEvaporation(stays, '4')))).toEqual(['MONTHLY 1 1 1 1 1 1 1 1 1 1 1 1', 'CONSTANT 4']);
  });

  it('changes the name of the file that its series is read from', async () => {
    const sun = 'Sun FILE "old.dat"  ; from the airport\n';
    const start = withSun('TIMESERIES Sun', sun);
    const file = field(start, 'evaporation-series-file');
    expect(file).toMatchObject({ value: 'old.dat', hint: 'Drop the file in together with the model. The page does not check it: let it begin with a reading for the start of the run, for SWMM does not look back for what holds then, and have no rate in mm/day below 0, which SWMM makes water of.' });
    const next = done(file?.set(start, 'sun 2026.dat') as Outcome);
    expect(writeDoc(next)).toMatch(/^Sun\s+FILE\s+"sun 2026\.dat"\s+; from the airport$/m);
    const { report: text } = await runCore(writeDoc(next), new Map([['sun 2026.dat', new TextEncoder().encode('07/01/2026 0:00 10\n')]]), () => {}, { wasmBinary });
    expect(errorsOf(text)).toBe('');
    expect(lost(text)).toBe(lost(await report(withSun('CONSTANT 10'))));
    expect(problemOf(file?.set(start, ' ') as Outcome)).not.toBe('');
    // What that hint says of a file is so: the ten of the day before is not what holds when the run starts, the three of five
    // hours later is, and a rate below 0 makes water.
    const lostBy = async (lines: string): Promise<number> => lost((await runCore(writeDoc(next), new Map([['sun 2026.dat', new TextEncoder().encode(lines)]]), () => {}, { wasmBinary })).report);
    expect(await lostBy('06/30/2026 0:00 10\n07/01/2026 5:00 3\n')).toBe(await lostBy('07/01/2026 0:00 3\n'));
    expect(await lostBy('07/01/2026 0:00 -10\n')).toBeLessThan(0);
    // The same field in the form of a gauge whose series is a file.
    const rain = withSun('CONSTANT 0', 'Sun 0:00 1\n');
    const read = setCell(parseDoc(`${writeDoc(rain)}\n[TIMESERIES]\nWet FILE wet.dat\n`), 'RAINGAGES', 'Gauge', 5, 'Wet');
    const gauge = fieldsOf(read, { kind: 'gage', id: 'Gauge' }).flatMap((group) => group.fields).find((one) => one.id === 'gage-series-file');
    expect(gauge?.value).toBe('wet.dat');
    expect(rowsOf(modelOf(done(gauge?.set(read, 'wetter.dat') as Outcome)), 'TIMESERIES').at(-1)).toEqual(['Wet', 'FILE', 'wetter.dat']);
  });

  it('sets the twelve numbers of the months, one a line or side by side', async () => {
    const start = withSun(`MONTHLY ${months('0')}`);
    const typed = done(setEvaporationMonths(start, '0\n0\n0\n0\n0\n0\n10\n0\n0\n0\n0\n0\n'));
    expect(rows(typed)).toEqual([`MONTHLY ${months('10')}`]);
    expect(lost(await report(typed))).toBe(lost(await report(withSun('CONSTANT 10'))));
    expect(rows(done(setEvaporationMonths(start, '1,5 2 2 3 4 5 6 5 4 3 2 1,5')))).toEqual(['MONTHLY 1.5 2 2 3 4 5 6 5 4 3 2 1.5']);
    expect(setEvaporationMonths(typed, months('10'))).toBe(typed);
    expect(problemOf(setEvaporationMonths(start, '1 2 3'))).toBe('Twelve numbers, one for each month: there are 3.');
    expect(problemOf(setEvaporationMonths(start, ''))).toBe('Twelve numbers, one for each month: there are none.');
    expect(problemOf(setEvaporationMonths(start, months('ten')))).toBe('ten is not a number.');
    expect(problemOf(setEvaporationMonths(start, months('-1')))).toBe('None of them can be below 0.');
    expect(problemOf(setEvaporationMonths(withSun('CONSTANT 3'), months('1')))).toMatch(/has no numbers by the month/);
    expect(problemOf(setEvaporation(start, '3'))).toBe('The file says the evaporation another way, and that is kept.');
  });

  it('sets the time series, and not to the rain of a gauge', () => {
    const start = withSun('TIMESERIES Sun');
    expect(setEvaporationSeries(start, 'sun')).toBe(start);
    expect(problemOf(setEvaporationSeries(start, 'Moon'))).toBe('The model has no time series Moon.');
    expect(problemOf(setEvaporationSeries(start, 'Storm'))).toBe('Storm is the rain of Gauge. SWMM stops when the series of a rain gauge in use is anything else as well.');
    expect(problemOf(setEvaporationSeries(withSun('CONSTANT 3'), 'Sun'))).toMatch(/follows no time series/);
  });

  it('says whether anything evaporates while it rains, and by what pattern the ground dries', async () => {
    const start = withSun('CONSTANT 10');
    const dry = done(setDryOnly(start, true));
    expect(rows(dry)).toEqual(['CONSTANT 10', 'DRY_ONLY YES']);
    expect(setDryOnly(dry, true)).toBe(dry);
    expect(lost(await report(dry))).toBeLessThan(lost(await report(start)));
    expect(rows(done(setDryOnly(dry, false)))).toEqual(['CONSTANT 10', 'DRY_ONLY NO']);
    expect(setDryOnly(start, false)).toBe(start);
    const seasons = done(setRecovery(dry, 'seasons'));
    expect(rows(seasons)).toEqual(['CONSTANT 10', 'DRY_ONLY YES', 'RECOVERY Seasons']);
    expect(evaporationOf(modelOf(seasons))).toMatchObject({ recovery: 'Seasons', problem: null });
    expect(errorsOf(await report(seasons))).toBe('');
    expect(setRecovery(seasons, 'Seasons')).toBe(seasons);
    expect(rows(done(setRecovery(seasons, '')))).toEqual(['CONSTANT 10', 'DRY_ONLY YES']);
    expect(setRecovery(dry, '')).toBe(dry);
    expect(problemOf(setRecovery(dry, 'Week'))).toBe('Week is not a pattern of twelve months.');
    expect(problemOf(setRecovery(dry, 'Nobody'))).toBe('The model has no pattern Nobody.');
  });

  it('does not read rates that stand in a file, and says so before another way begins without them', async () => {
    const climate = '[TEMPERATURE]\nFILE climate.dat\n';
    const from = (doc: Doc): Doc => parseDoc(`${writeDoc(doc)}\n${climate}`);
    const series = withSun('TIMESERIES sun', 'Sun FILE sun.dat\n');
    expect([fileOfRates(modelOf(series)), fileOfRates(modelOf(from(withSun('TEMPERATURE')))), fileOfRates(modelOf(from(withSun(`FILE ${months('1', '1')}`))))]).toEqual(['the file of sun', 'the climate file', 'the climate file']);
    for (const kept of ['CONSTANT 3', `MONTHLY ${months('3')}`, 'TIMESERIES Sun']) expect(fileOfRates(modelOf(withSun(kept)))).toBeNull();
    expect(field(series, 'evaporation-kind')?.hint).toBe('From puddles, ponds, open channels and the ground. The page does not read the file of sun, so any other way begins at 0 here.');
    expect(field(withSun('CONSTANT 3'), 'evaporation-kind')?.hint).toBe('From puddles, ponds, open channels and the ground.');
    expect(rows(done(setEvaporationKind(series, 'CONSTANT')))).toEqual(['CONSTANT 0']);
    expect(rows(done(setEvaporationKind(from(withSun('TEMPERATURE')), 'MONTHLY')))).toEqual([`MONTHLY ${months('0')}`]);
  });

  it('names a pattern for the ground that is not of twelve months, with which SWMM does nothing', async () => {
    // A second storm comes on ground that has had an hour or two to dry, five times as fast as it does without a pattern.
    const twoStorms = (lines: string): Doc => parseDoc(writeDoc(withSun(lines)).replace(/(Storm +1:20[^\n]*\n)/, '$1Storm 3:00 90\nStorm 3:30 0\n').replace(/(MONTHLY|DAILY)( 1)+/g, (line) => line.replaceAll('1', '5')));
    expect(writeDoc(twoStorms('CONSTANT 0'))).toMatch(/Week DAILY 5 5[^]*1:20 +0\nStorm 3:00 90/);
    const taken = async (lines: string): Promise<number> => second(await report(twoStorms(lines)), 'Infiltration Loss');
    const plain = await taken('CONSTANT 0');
    expect(await taken('CONSTANT 0\nRECOVERY Week')).toBe(plain);
    expect(await taken('CONSTANT 0\nRECOVERY Seasons')).toBeGreaterThan(plain);
    const week = withSun('CONSTANT 3\nRECOVERY week');
    const words = 'How fast the ground dries follows the pattern week, which is not one of twelve months, so SWMM does nothing with it.';
    expect(idleRecovery(modelOf(week))).toBe(words);
    expect(auditOf(week).filter(({ kind }) => kind === 'never').map(({ says }) => says)).toEqual([words]);
    expect(field(week, 'evaporation-recovery')).toMatchObject({ value: 'week', hint: words });
    expect(field(week, 'evaporation-recovery')?.choices).toEqual([['', 'Nothing: the same all year'], ['week', 'week, which is not of twelve months'], ['Seasons', 'Seasons']]);
    for (const fine of ['CONSTANT 3', 'CONSTANT 3\nRECOVERY Seasons']) expect(idleRecovery(modelOf(withSun(fine)))).toBeNull();
    expect(rows(done(setRecovery(week, 'Seasons')))).toEqual(['CONSTANT 3', 'RECOVERY Seasons']);
  });

  it('has a group of the model’s form for it, with the fields of the way that the file says', () => {
    const ids = (doc: Doc): string[] => modelFields(doc).find((group) => group.title === 'Evaporation')?.fields.map((field) => field.id) ?? [];
    expect(ids(parseDoc(EXAMPLE))).toEqual(['evaporation-kind', 'evaporation', 'evaporation-dry']);
    expect(ids(withSun('CONSTANT 3'))).toEqual(['evaporation-kind', 'evaporation', 'evaporation-dry', 'evaporation-recovery']);
    expect(ids(withSun(`MONTHLY ${months('3')}`))).toEqual(['evaporation-kind', 'evaporation-months', 'evaporation-dry', 'evaporation-recovery']);
    expect(ids(withSun('TIMESERIES Sun'))).toEqual(['evaporation-kind', 'evaporation-series', 'evaporation-table', 'evaporation-dry', 'evaporation-recovery']);
    // The ways that read a climate file are shown where the file has one, and not offered otherwise.
    expect(field(parseDoc(EXAMPLE), 'evaporation-kind')?.choices?.map(([value]) => value)).toEqual(['CONSTANT', 'MONTHLY', 'TIMESERIES']);
    expect(field(withSun('TEMPERATURE'), 'evaporation-kind')).toMatchObject({ value: 'TEMPERATURE' });
    expect(field(withSun('TEMPERATURE'), 'evaporation-kind')?.choices?.map(([value]) => value)).toEqual(['CONSTANT', 'MONTHLY', 'TIMESERIES', 'TEMPERATURE']);
    expect(field(withSun(`MONTHLY ${months('3')}`), 'evaporation-months')?.value).toBe(months('3').split(' ').join('\n'));
    // The series of the rain is not offered, and the one that is there is, with its readings to change.
    expect(field(withSun('TIMESERIES Sun'), 'evaporation-series')?.choices?.map(([value]) => value)).toEqual(['Sun']);
    expect(field(withSun('TIMESERIES Sun'), 'evaporation-table')).toMatchObject({ label: 'Readings of Sun', value: '07/01/2026  0:00  10\n07/01/2026  6:00  10' });
    expect(field(withSun('TIMESERIES Sun', 'Sun 0:00 10\n'), 'evaporation-table')).toMatchObject({ label: 'Readings of Sun', value: '0:00  10' });
    expect(field(withSun('TIMESERIES Sun'), 'evaporation-table')?.hint).toBe('One reading a line: the time and the rate in mm/day, which holds until the next reading. Let the first one be for the start of the run: SWMM does not look back for what holds then. A time without a date is on the day of the date above it, or with none above counts from the start of the run.');
    const typed = field(withSun('TIMESERIES Sun'), 'evaporation-table')?.set(withSun('TIMESERIES Sun'), '07/01/2026 0:00 4\n07/01/2026 2:00 6');
    expect(typed && rowsOf(modelOf(done(typed)), 'TIMESERIES').filter(([name]) => name === 'Sun').map((row) => row.join(' '))).toEqual(['Sun 07/01/2026 0:00 4', 'Sun 07/01/2026 2:00 6']);
    expect(field(withSun('TIMESERIES Storm'), 'evaporation-series')?.hint).toMatch(/^SWMM stops when the series of a rain gauge in use is anything else as well/);
    const set = field(withSun('CONSTANT 3'), 'evaporation-dry')?.set(withSun('CONSTANT 3'), 'YES');
    expect(set && rows(done(set))).toEqual(['CONSTANT 3', 'DRY_ONLY YES']);
  });
});
