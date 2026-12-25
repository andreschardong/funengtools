// What SWMM checks of a rain gauge once something uses it. The engine is the judge: what the page says SWMM stops at, it
// stops at, and a gauge that the page is content with, it runs.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rowsOf } from '../../compare/model';
import { EXAMPLE } from '../app/example';
import { runCore } from '../engine/core';
import { auditOf } from './audit';
import { modelOf, parseDoc, writeDoc } from './doc';
import type { Doc } from './doc';
import { fieldsOf } from './fields';
import { gaugeStops, newGaugeStop, roughRain, wetStepOf } from './gauges';
import { seriesFor } from './named';
import { addArea, addGage, setCell, setOption } from './objects';
import { addHydrograph, hydrographNamed, removeHydrograph, setHydrographGauge, setLeak, setShape } from './rdii';
import type { Outcome } from './tables';

const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
const report = async (doc: Doc): Promise<string> => (await runCore(writeDoc(doc), new Map(), () => {}, { wasmBinary })).report;
/** The numbers of the errors that SWMM stops at, and the gauge that each is about: "157 Roof". */
const errorsOf = (text: string): string[] => (text.match(/ERROR \d+[^\n]*/g) ?? []).map((line) => /ERROR (\d+).*?(?:Rain Gage (\S+?)\.?(?:\s|$)|$)/.exec(line)!.slice(1).filter((one) => one !== undefined).join(' '));
const done = (outcome: Outcome): Doc => {
  if ('problem' in outcome) throw new Error(outcome.problem);
  return outcome;
};
const problemOf = (outcome: Outcome): string => ('problem' in outcome ? outcome.problem : '');

interface Extra { gauges?: string; series?: string; before?: string; more?: string; swaps?: readonly (readonly [string, string])[] }
/** The example with rain gauges below its own (or before it), time series, and sections of any kind. */
function withGauges({ gauges = '', before = '', series = '', more = '', swaps = [] }: Extra): Doc {
  const own = 'Gauge   INTENSITY  0:10      1.0  TIMESERIES  Storm\n';
  let text = EXAMPLE;
  for (const [from, to] of [[own, `${before}${own}${gauges}`], ['\n[TIMESERIES]\n', `\n${more}\n[TIMESERIES]\n${series}`], ...swaps] as const) {
    if (!text.includes(from)) throw new Error(`The example has no "${from}".`);
    text = text.replace(from, () => to);
  }
  return parseDoc(text);
}
/** The Park has the rain of the gauge Roof. */
const PARK = ['Park      Gauge', 'Park      Roof '] as const;
const LEAKY = '[HYDROGRAPHS]\nLeaky Roof\nLeaky ALL SHORT 0.05 0.5 1\n\n[RDII]\nMH1 Leaky 10\n';
const ONES = 'Ones 0:00 5\nOnes 0:05 9\nOnes 0:15 2\nOnes 0:30 0\n';
const NUMBERS = { form: '157', series: '158', interval: '159' } as const;
const stopsOf = (doc: Doc): string[] => gaugeStops(doc).map(({ gauge, about }) => `${NUMBERS[about]} ${gauge}`);

describe('what SWMM stops at in a rain gauge', () => {
  const VOLUME = 'Roof VOLUME 0:10 1.0 TIMESERIES Storm\n';
  const cases: readonly [what: string, extra: Extra, stops: readonly string[], says?: RegExp][] = [
    ['another form for the same series, in a gauge that nothing uses', { gauges: VOLUME }, []],
    ['the same where a subcatchment has its rain', { gauges: VOLUME, swaps: [PARK] }, ['157 Roof'], /^Roof reads the time series Storm as the rain of each interval, and Gauge reads it as intensities\. SWMM stops at that\.$/],
    ['the same where a unit hydrograph answers to it', { gauges: VOLUME, more: LEAKY }, ['157 Roof']],
    ['the other way round, where the first of the two is the odd one', { before: VOLUME, more: LEAKY }, ['157 Gauge'], /^Gauge reads the time series Storm as intensities, and Roof reads it as the rain of each interval\./],
    ['the same form in other letters', { gauges: 'Roof intensity 0:10 1.0 timeseries STORM\n', swaps: [PARK] }, []],
    ['a longer interval in a gauge that takes the rain of the one before it', { gauges: 'Roof INTENSITY 1:00 1.0 TIMESERIES Storm\n', swaps: [PARK] }, []],
    ['a longer interval than the readings have', { gauges: 'Roof INTENSITY 0:10 1.0 TIMESERIES Ones\n', series: ONES, swaps: [PARK] }, ['159 Roof'], /^Roof has 0:10 between its readings, and those of Ones come 0:05 apart\. SWMM stops when the time of the gauge is the longer one\.$/],
    ['the same in a gauge that nothing uses', { gauges: 'Roof INTENSITY 0:10 1.0 TIMESERIES Ones\n', series: ONES }, []],
    ['as long an interval as the readings have, and a shorter one', { gauges: 'Roof INTENSITY 0:05 1.0 TIMESERIES Ones\nYard INTENSITY 0:01 1.0 TIMESERIES Twos\n', series: `${ONES}${ONES.replaceAll('Ones', 'Twos')}`, swaps: [PARK, ['Shops     Gauge', 'Shops     Yard ']] }, []],
    ['an interval in seconds, a second too long', { gauges: 'Roof INTENSITY 0:05:01 1.0 TIMESERIES Ones\n', series: ONES, swaps: [PARK] }, ['159 Roof'], /^Roof has 0:05:01 between its readings/],
    ['any interval where the series has one reading', { gauges: 'Roof INTENSITY 2:00 1.0 TIMESERIES One\n', series: 'One 0:00 5\n', swaps: [PARK] }, []],
    ['a series that is an inflow as well', { gauges: 'Roof INTENSITY 0:05 1.0 TIMESERIES Ones\n', series: ONES, more: '[INFLOWS]\nMH1 FLOW Ones FLOW 1.0 1.0\n', swaps: [PARK] }, ['158 Roof'], /^The time series Ones is the rain of Roof, and the inflow at MH1 as well\. SWMM stops when the series of a rain gauge in use is anything else\.$/],
    ['two things at once, and the evaporation among them', { gauges: 'Roof INTENSITY 0:10 1.0 TIMESERIES Ones\n', series: ONES, more: '[EVAPORATION]\nTIMESERIES Ones\n', swaps: [PARK] }, ['158 Roof', '159 Roof']],
  ];

  it.each(cases)('%s', async (_what, extra, stops, says = /./) => {
    const doc = withGauges(extra);
    expect(errorsOf(await report(doc)).sort()).toEqual([...stops].sort());
    expect(stopsOf(doc)).toEqual(stops);
    if (stops.length > 0) expect(gaugeStops(doc)[0]?.says).toMatch(says);
    // The audit has each of them, at its gauge.
    const said = auditOf(doc).filter(({ kind }) => kind === 'stops');
    for (const stop of gaugeStops(doc).filter(({ byEvaporation }) => !byEvaporation)) expect(said).toContainEqual(expect.objectContaining({ says: stop.says, ref: { kind: 'gage', id: stop.gauge } }));
    expect(said).toHaveLength(stops.length);
  });

  it('says it in the form of the gauge, and only there', () => {
    const hints = (doc: Doc, id: string): string[] => fieldsOf(doc, { kind: 'gage', id }).flatMap(({ fields }) => fields).filter(({ label }) => /^The readings are|^Time between/.test(label)).map(({ hint }) => hint ?? '');
    const doc = withGauges({ gauges: 'Roof VOLUME 0:10 1.0 TIMESERIES Storm\nYard INTENSITY 0:10 1.0 TIMESERIES Ones\n', series: ONES, swaps: [PARK, ['Shops     Gauge', 'Shops     Yard ']] });
    expect(hints(doc, 'Gauge')).toEqual(['', 'Hours and minutes, such as 0:10.']);
    expect(hints(doc, 'Roof')).toEqual([expect.stringMatching(/^Roof reads the time series Storm as/), 'Hours and minutes, such as 0:10.']);
    expect(hints(doc, 'Yard')).toEqual(['', expect.stringMatching(/^Hours and minutes, such as 0:10\. Yard has 0:10 between its readings, and those of Ones come 0:05 apart\./)]);
  });

  it('takes an interval in seconds in that form, and none of no time at all', async () => {
    const doc = withGauges({ gauges: 'Roof INTENSITY 0:10 1.0 TIMESERIES Ones\n', series: ONES, swaps: [PARK] });
    const field = fieldsOf(doc, { kind: 'gage', id: 'Roof' }).flatMap(({ fields }) => fields).find(({ id }) => id === 'gage-interval')!;
    const typed = (word: string): string => rowsOf(modelOf(done(field.set(doc, word))), 'RAINGAGES')[1]?.[2] ?? '';
    expect([typed('0:05'), typed('0:02:30'), typed('0.05')]).toEqual(['0:05', '0:02:30', '0.05']);
    for (const word of ['0', '0:00', '0:00:00', '0.0001', '-1', '0:5', 'often', '']) expect(problemOf(field.set(doc, word))).toBe('Write hours and minutes, such as 0:10 or 1:00.');
    for (const word of ['0:05', '0:02:30', '0.05']) expect(errorsOf(await report(done(field.set(doc, word))))).toEqual([]);
  });
});

describe('the step of the runoff in rain', () => {
  it('is the one of the options, or the shortest interval of a gauge in use where that is less', async () => {
    const wet = async (doc: Doc): Promise<number> => {
      const [hours, minutes, seconds] = /Wet Time Step \.+ (\d+):(\d+):(\d+)/.exec(await report(doc))!.slice(1).map(Number) as [number, number, number];
      return hours * 3600 + minutes * 60 + seconds;
    };
    const quick = { gauges: 'Roof INTENSITY 0:02:30 1.0 TIMESERIES Ones\n', series: ONES };
    const step = (doc: Doc, value: string): Doc => setOption(doc, 'WET_STEP', value);
    for (const [doc, seconds] of [
      [withGauges({}), 60],
      [step(withGauges({}), '00:05:00'), 300],
      [step(withGauges({}), '1:00'), 600],
      [step(withGauges(quick), '00:05:00'), 300],
      [step(withGauges({ ...quick, swaps: [PARK] }), '00:05:00'), 150],
      [parseDoc(EXAMPLE.replace(/WET_STEP.*\n/, '')), 300],
    ] as const) {
      expect(wetStepOf(doc)).toBe(seconds);
      expect(await wet(doc)).toBe(seconds);
    }
  });
});

describe('the rain that a unit hydrograph has of a gauge', () => {
  interface Case { gauges: string; series?: string; file?: string; wet: string; more?: string }
  /** A steady run of a few hours, and an area so wide that the report has many digits of the rain on it. */
  const under = ({ gauges, series = '', wet, more = '' }: Case): Doc => parseDoc(`[OPTIONS]\nFLOW_UNITS CMS\nFLOW_ROUTING STEADY\nSTART_DATE 07/01/2026\nEND_DATE 07/01/2026\nEND_TIME 5:00\nWET_STEP ${wet}\nDRY_STEP 1:00\nREPORT_STEP 1:00\nROUTING_STEP 60
[RAINGAGES]\n${gauges}\n[HYDROGRAPHS]\nLeaky G\nLeaky ALL SHORT 0.1 0.5 1\n${more}\n[JUNCTIONS]\nJ1 10 5\n[OUTFALLS]\nO1 9 FREE NO\n[CONDUITS]\nC1 J1 O1 100 0.01 0 0\n[XSECTIONS]\nC1 CIRCULAR 20 0 0 0 1
[RDII]\nJ1 Leaky 1000000\n[TIMESERIES]\n${series}\nLast 9:00 0\n`);
  /** The part of one reading that SWMM counts, for eight readings that follow each other, one at a time in a dry sky. */
  const counted = async (each: (at: number) => Case, seconds: number): Promise<number[]> => Promise.all(Array.from({ length: 8 }, async (_, i) => {
    const one = each(3600 + i * seconds);
    const { report: text } = await runCore(writeDoc(under(one)), new Map(one.file === undefined ? [] : [['r.dat', new TextEncoder().encode(one.file)]]), () => {}, { wasmBinary });
    expect(errorsOf(text)).toEqual([]);
    // One millimetre on a million hectares.
    return Number(/Sewershed Rainfall \.+\s+([\d.]+)/.exec(text)?.[1]) / 1000;
  }));
  const clock = (at: number): string => new Date(at * 1000).toISOString().slice(11, 19);
  /** A gauge with a time series that has a millimetre at one time and nothing at any other. */
  const inSeries = (word: string, wet: string, seconds: number, rest: Partial<Case> = {}) => (at: number): Case => ({ gauges: `G INTENSITY ${word} 1.0 TIMESERIES S`, wet, series: `S ${clock(at)} ${3600 / seconds}\nS ${clock(at + 3 * seconds)} 0`, ...rest });
  /** The same in a file. */
  const inFile = (word: string, wet: string) => (at: number): Case => ({ gauges: `G VOLUME ${word} 1.0 FILE r.dat STA MM`, wet, file: `STA 2026 7 1 ${clock(at).slice(0, 5).split(':').map(Number).join(' ')} 1\nSTA 2026 7 1 4 30 0\n` });
  const RARE = 'By the line of G its readings are';
  const cases: readonly [what: string, each: (at: number) => Case, seconds: number, says: string | null, better?: string][] = [
    ['a series that the wet step goes evenly into', inSeries('0:10', '0:05', 600), 600, null],
    ['a series that the wet step is cut to', inSeries('0:10', '0:15', 600), 600, null],
    ['a series that it does not go evenly into', inSeries('0:10', '0:07', 600), 600,
      `once in every 0:07 (hours and minutes), which is the runoff step in rain. ${RARE} 0:10 apart, so a reading counts for longer or for less than it lasts, by when it falls. A step of 0:05`, '0:05'],
    ['a series whose readings are only a little further apart than the wet step', inSeries('0:10', '0:09', 600), 600,
      `once in every 0:09 (hours and minutes), which is the runoff step in rain. ${RARE} 0:10 apart, so a reading counts for longer or for less than it lasts, by when it falls. A step of 0:05`, '0:05'],
    ['a series beside another that the wet step is cut to', inSeries('0:15', '0:15', 900, { gauges: 'G INTENSITY 0:15 1.0 TIMESERIES S\nH INTENSITY 0:10 1.0 TIMESERIES Last', more: 'Other H' }), 900,
      `once in every 0:10 (hours and minutes), to which it cuts the runoff step in rain. ${RARE} 0:15 apart, so a reading counts for longer or for less than it lasts, by when it falls. A step of 0:05`, '0:05'],
    ['a file with readings as far apart as the wet step', inFile('0:05', '0:05'), 300, null],
    ['a file that the wet step goes evenly into, in hours', inFile('0.25', '0:05'), 900, null],
    ['a file whose interval is cut off a second short', inFile('0.0833', '0:05'), 300, null],
    ['a file with readings closer together than the wet step', inFile('0:05', '0:15'), 300,
      `once in every 0:15 (hours and minutes), which is the runoff step in rain. ${RARE} 0:05 apart, so a reading is passed over or counts for longer than it lasts, by when it falls. A step of 0:05`, '0:05'],
    ['the same where the interval is cut off a second short', inFile('0.0833', '0:15'), 300,
      `once in every 0:15 (hours and minutes), which is the runoff step in rain. ${RARE} 0:04:59 apart, so a reading is passed over or counts for longer than it lasts, by when it falls. A step of 0:05`, '0:05'],
    ['a file that a wet step in seconds goes evenly into', inFile('0:15', '0:07:30'), 900, null],
    ['a file that such a step does not go evenly into', inFile('0:10', '0:07:30'), 600,
      `once in every 0:07:30 (hours, minutes and seconds), which is the runoff step in rain. ${RARE} 0:10 apart, so a reading counts for longer or for less than it lasts, by when it falls. A step of 0:05`, '0:05'],
  ];

  it.each(cases)('is all of it, or the page says why not: %s', async (_what, each, seconds, says, better) => {
    const words = roughRain(under(each(3600)), 'G');
    const parts = await counted(each, seconds);
    if (says === null) {
      expect(words).toBeNull();
      for (const part of parts) expect(part).toBeCloseTo(1, 1);
      return;
    }
    expect(words).toBe(`For a unit hydrograph SWMM looks at the rain of G ${says} would fit.`);
    for (const part of parts) expect(says.includes('passed over') ? part === 0 || part > 1.05 : Math.abs(part - 1) > 0.05).toBe(true);
    const mended = (at: number): Case => ({ ...each(at), wet: better as string });
    expect(roughRain(under(mended(3600)), 'G')).toBeNull();
    for (const part of await counted(mended, seconds)) expect(part).toBeCloseTo(1, 2);
  });

  it('is that of the first gauge on the same series, with the time between readings that the line of that one has', async () => {
    const twin = inSeries('0:10', '0:07', 600, { gauges: 'First INTENSITY 0:10 1.0 TIMESERIES S\nG INTENSITY 0:14 1.0 TIMESERIES S', more: 'Other First' });
    expect(roughRain(under(twin(3600)), 'G')).toMatch(/^For a unit hydrograph SWMM looks at the rain of First once in every 0:07 .* By the line of First its readings are 0:10 apart/);
    expect((await counted(twin, 600)).some((part) => Math.abs(part - 1) > 0.1)).toBe(true);
  });

  it('has the time between the readings of a file from the first gauge on the same station of it, which nothing has to use', async () => {
    const twin = (wet: string) => (at: number): Case => ({ ...inFile('0:06', wet)(at), gauges: 'First VOLUME 0:05 1.0 FILE r.dat STA MM\nG VOLUME 0:06 1.0 FILE r.dat STA MM' });
    expect(roughRain(under(twin('0:02')(3600)), 'G')).toMatch(/By the line of First its readings are 0:05 apart, .* A step of 0:01 would fit\.$/);
    for (const part of await counted(twin('0:02'), 300)) expect(Math.abs(part - 1)).toBeGreaterThan(0.1);
    expect(roughRain(under(twin('0:05')(3600)), 'G')).toBeNull();
    for (const part of await counted(twin('0:05'), 300)) expect(part).toBeCloseTo(1, 3);
  });

  it('is in the audit once for each gauge, and not where its rain stands still', () => {
    const wrong = (doc: Doc) => auditOf(doc).filter(({ kind }) => kind === 'wrong').map(({ ref, says }) => [ref?.id, says.slice(0, 45)]);
    const file = inFile('0:05', '0:15')(3600);
    const both = under({ ...file, more: 'Other G\nOther ALL SHORT 0.1 1 1\n[RDII]\nO1 Other 5' });
    expect(wrong(both)).toEqual([['G', 'For a unit hydrograph SWMM looks at the rain ']]);
    const silent = parseDoc(writeDoc(under(file)).replace('Leaky G\n', ''));
    expect(wrong(silent)).toEqual([[undefined, 'Unit hydrograph Leaky: No line says which rai']]);
    // Where no node takes water by one there is nothing to say of its rain.
    expect(wrong(parseDoc(writeDoc(under(file)).replace('J1 Leaky 1000000\n', '')))).toEqual([]);
  });
});

describe('a rain gauge that a change brings into use', () => {
  // Nothing uses Roof, and SWMM would stop at it if something did.
  const idle: Extra = { gauges: 'Roof INTENSITY 0:10 1.0 TIMESERIES Ones\n', series: ONES };
  const UH = '[HYDROGRAPHS]\nLeaky Gauge\nLeaky ALL SHORT 0.05 0.5 1\n\n[RDII]\nMH1 Leaky 10\n';

  it('is not one that SWMM stops at: a unit hydrograph is not set to it, and the page says why', async () => {
    const doc = withGauges({ ...idle, more: UH });
    expect(errorsOf(await report(doc))).toEqual([]);
    expect(problemOf(setHydrographGauge(doc, 'Leaky', 'Roof'))).toBe('SWMM would stop then. Roof has 0:10 between its readings, and those of Ones come 0:05 apart. SWMM stops when the time of the gauge is the longer one.');
    expect(errorsOf(await report(withGauges({ ...idle, more: UH.replace('Gauge', 'Roof') })))).toEqual(['159 Roof']);
    // With an interval that the readings have it is.
    const mended = done(setHydrographGauge(setCell(doc, 'RAINGAGES', 'Roof', 2, '0:05'), 'Leaky', 'Roof'));
    expect(errorsOf(await report(mended))).toEqual([]);
    expect(newGaugeStop(doc, mended)).toBeNull();
    // A model that stops there already can be changed in anything else, but not to stop at one more.
    const stopped = withGauges({ ...idle, gauges: `${idle.gauges as string}${(idle.gauges as string).replace('Roof', 'Yard').replace('Ones', 'Twos')}`, series: `${ONES}${ONES.replaceAll('Ones', 'Twos')}`, more: UH.replace('Gauge', 'Roof').replace('\n\n[RDII]', '\nOther Gauge\nOther ALL SHORT 0.05 0.5 1\n\n[RDII]') });
    expect(stopsOf(stopped)).toEqual(['159 Roof']);
    expect(problemOf(setShape(stopped, 'Leaky', null, 0, 'r', '0.06'))).toBe('');
    expect(problemOf(setHydrographGauge(stopped, 'Other', 'Yard'))).toMatch(/^SWMM would stop then\. Yard has 0:10 between its readings/);
  });

  it('is left alone where the file has a unit hydrograph on it above the gauges, which SWMM does not heed', async () => {
    const text = writeDoc(withGauges({ ...idle, more: UH.replace('Gauge', 'Roof') }));
    const part = /\[HYDROGRAPHS\][^[]*/.exec(text)![0];
    const above = parseDoc(text.replace(part, '').replace('[RAINGAGES]', `${part}[RAINGAGES]`));
    expect(errorsOf(await report(above))).toEqual([]);
    expect(hydrographNamed(modelOf(above), 'Leaky')?.still).toMatch(/SWMM forgets at the line of Roof that one of them uses it/);
    expect(auditOf(above).filter(({ kind }) => kind === 'wrong').map(({ says }) => says)).toEqual([expect.stringMatching(/^Unit hydrograph Leaky: .* its rain stands still all through the run\. The Data tab has a button for it\.$/)]);
    const wider = done(setShape(above, 'Leaky', null, 0, 'r', '0.06'));
    expect(wider.parts.map(({ name }) => name)).toEqual(above.parts.map(({ name }) => name));
    expect(errorsOf(await report(wider))).toEqual([]);
    // To have SWMM follow its rain is refused with what SWMM would stop at, and works once that is put right.
    expect(problemOf(setHydrographGauge(above, 'Leaky', 'Roof'))).toMatch(/^SWMM would stop then\. Roof has 0:10 between its readings/);
    const heard = done(setHydrographGauge(setCell(above, 'RAINGAGES', 'Roof', 2, '0:05'), 'Leaky', 'Roof'));
    expect(hydrographNamed(modelOf(heard), 'Leaky')?.still).toBeNull();
    expect(errorsOf(await report(heard))).toEqual([]);
  });

  it('can be the next one on the series of the gauge that a unit hydrograph had, so that one stays', async () => {
    const shared = withGauges({ before: 'First INTENSITY 0:05 1.0 TIMESERIES Ones\n', gauges: 'Roof INTENSITY 1:00 1.0 TIMESERIES Ones\n', series: ONES, swaps: [PARK], more: '[HYDROGRAPHS]\nLeaky First\nLeaky ALL SHORT 0.05 0.5 1\n' });
    expect(errorsOf(await report(shared))).toEqual([]);
    expect(problemOf(removeHydrograph(shared, 'Leaky'))).toMatch(/^SWMM would stop then\. Roof has 1:00 between its readings, and those of Ones come 0:05 apart\./);
    expect(errorsOf(await report(parseDoc(writeDoc(shared).replace(/\[HYDROGRAPHS\][^[]*/, ''))))).toEqual(['159 Roof']);
    const mended = done(removeHydrograph(setCell(shared, 'RAINGAGES', 'Roof', 2, '0:05'), 'Leaky'));
    expect(errorsOf(await report(mended))).toEqual([]);
    // Where SWMM stops at the first of them for the same reason already, it is no new stop.
    const both = withGauges({ gauges: 'First INTENSITY 0:10 1.0 TIMESERIES Ones\nRoof INTENSITY 0:10 1.0 TIMESERIES Ones\n', series: ONES, more: '[HYDROGRAPHS]\nLeaky First\nLeaky ALL SHORT 0.05 0.5 1\nOther Roof\nOther ALL SHORT 0.05 0.5 1\n' });
    expect(errorsOf(await report(both))).toEqual(['159 First']);
    expect(errorsOf(await report(done(removeHydrograph(both, 'Leaky'))))).toEqual(['159 Roof']);
  });

  it('is one more where SWMM stops at another on its series already, but not where it takes the place of that one', async () => {
    const three = (first: string, second: string, third: string): Doc => withGauges({
      gauges: 'First INTENSITY 0:05 1.0 TIMESERIES Ones\nRoof VOLUME 0:05 1.0 TIMESERIES Ones\nYard VOLUME 0:05 1.0 TIMESERIES Ones\n', series: ONES,
      more: `[HYDROGRAPHS]\nLeaky ${first}\nLeaky ALL SHORT 0.05 0.5 1\nOther ${second}\nOther ALL SHORT 0.05 0.5 1\nLast ${third}\nLast ALL SHORT 0.05 0.5 1\n`,
    });
    const doc = three('First', 'Roof', 'First');
    expect(errorsOf(await report(doc))).toEqual(['157 Roof']);
    expect(problemOf(setHydrographGauge(doc, 'Last', 'Yard'))).toBe('SWMM would stop then. Yard reads the time series Ones as the rain of each interval, and First reads it as intensities. SWMM stops at that.');
    expect(errorsOf(await report(three('First', 'Roof', 'Yard')))).toEqual(['157 Roof', '157 Yard']);
    expect(errorsOf(await report(done(setHydrographGauge(doc, 'Other', 'Yard'))))).toEqual(['157 Yard']);
  });

  it('is the first that SWMM takes for a new unit hydrograph, where nothing uses any', async () => {
    const bare = (extra: Extra): Doc => parseDoc(['SUBCATCHMENTS', 'SUBAREAS', 'INFILTRATION', 'POLYGONS'].reduce((text, name) => text.replace(new RegExp(`\\[${name}\\][^[]*`), ''), writeDoc(withGauges(extra))));
    const two = bare({ before: idle.gauges as string, series: ONES });
    const added = addHydrograph(two);
    if ('problem' in added) throw new Error(added.problem);
    expect(hydrographNamed(modelOf(added.doc), added.name)).toMatchObject({ gauge: 'Gauge', still: null });
    expect(errorsOf(await report(done(setLeak(added.doc, 'MH1', 'hydrograph', added.name))))).toEqual([]);
    // Where SWMM would stop at each of them, there is none to add.
    const none = bare({ series: 'Storm 0:01 3\n', swaps: [['Storm   0:00  10\n', '']] });
    expect(addHydrograph(none)).toEqual({ problem: expect.stringMatching(/^SWMM would stop once a unit hydrograph answers to a rain gauge of this model\. Gauge has 0:10 between its readings, and those of Storm come 0:09 apart\./) });
  });

  it('has the time between its readings from its series, when the first area of a model brings it', async () => {
    const empty = (series: string): Doc => parseDoc(`[OPTIONS]\nFLOW_UNITS LPS\nSTART_DATE 07/01/2026\nEND_DATE 07/01/2026\nEND_TIME 3:00\n\n[JUNCTIONS]\nJ1 10 3\n\n[OUTFALLS]\nO1 9 FREE NO\n\n[CONDUITS]\nC1 J1 O1 50 0.013 0 0\n\n[XSECTIONS]\nC1 CIRCULAR 1 0 0 0 1\n\n[COORDINATES]\nJ1 0 0\nO1 50 0\n${series === '' ? '' : `\n[TIMESERIES]\n${series}\n`}`);
    const corners = [{ x: 0, y: 10 }, { x: 60, y: 10 }, { x: 60, y: 60 }, { x: 0, y: 60 }];
    for (const [series, interval] of [
      ['Rain 0:00 5\nRain 0:05 9\nRain 0:15 2', '0:05'],
      ['Rain 0:00 5\nRain 1:00 9\nRain 2:00 2', '1:00'],
      ['Rain 0:00:00 5\nRain 0:00:30 9\nRain 0:15 2', '0:00:30'],
      ['Rain 07/01/2026 0:00 5\nRain 0:15 9', '0:15'],
      // One reading has no time between, and a model without a series gets the storm that the page makes up.
      ['Rain 0:00 5', '0:10'],
      ['', '0:10'],
    ] as const) {
      const doc = empty(series);
      const { doc: next } = addArea(doc, corners, true, 3, seriesFor(doc, 'rain')[0]);
      expect(rowsOf(modelOf(next), 'RAINGAGES').map((row) => row[2])).toEqual([interval]);
      expect(gaugeStops(next)).toEqual([]);
      expect(errorsOf(await report(next))).toEqual([]);
    }
    // A second gauge is as the last one is.
    const doc = empty('Rain 0:00 5\nRain 0:05 9');
    const first = addGage(doc, { x: 0, y: 0 }, 3, 'Rain').doc;
    expect(rowsOf(modelOf(addGage(first, { x: 9, y: 9 }).doc), 'RAINGAGES').map((row) => row.slice(1).join(' '))).toEqual(['INTENSITY 0:05 1.0 TIMESERIES Rain', 'INTENSITY 0:05 1.0 TIMESERIES Rain']);
  });
});
