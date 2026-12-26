// The second look at a model. Where it says what SWMM will warn of or stop at, the engine is the judge: it runs the
// model and its report must name the same parts for the same reasons.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EXAMPLE } from '../app/example';
import { runCore } from '../engine/core';
import { withAllResults } from '../engine/run';
import { readOutput } from '../results/read';
import { auditOf, auditOfRun, laidOf, warningsIn } from './audit';
import type { Finding, FindingKind } from './audit';
import { modelOf, parseDoc, writeDoc } from './doc';
import type { Doc } from './doc';
import { addAquifer } from './groundwater';
import { addLid } from './lids';
import { addTable } from './named';
import { addGage, addLink, remove, reverse, rowOf, setCell, setOption } from './objects';
import { addSnowpack, setPack } from './snow';

const wasmBinary = new Uint8Array(readFileSync(new URL('../engine/swmm.wasm', import.meta.url)));
const run = (doc: Doc): ReturnType<typeof runCore> => runCore(writeDoc(doc), new Map(), () => {}, { wasmBinary });
const errorsOf = (text: string): string[] => text.match(/ERROR \d+[^\r\n]*/g) ?? [];
const example = parseDoc(EXAMPLE);
/** The warnings that the file alone gives away, as SWMM numbers them. */
const FORETOLD = [2, 3, 4, 5, 8, 10];
const signs = (found: readonly Finding[]): string[] => [...new Set(found.flatMap(({ warning, ref }) => (warning === undefined || !ref ? [] : [`${warning} ${ref.id}`])))].sort();
const kinds = (found: readonly Finding[], kind: FindingKind): string[] => found.filter((finding) => finding.kind === kind).map(({ says }) => says);
/** Runs the model and gives the warnings of SWMM that the page should have told beforehand, after seeing that it did. */
async function agreed(doc: Doc): Promise<string[]> {
  const { report } = await run(doc);
  expect(errorsOf(report)).toEqual([]);
  const given = warningsIn(report).filter(({ number }) => FORETOLD.includes(number)).map(({ number, id }) => `${number} ${id}`).sort();
  expect(signs(auditOf(doc))).toEqual(given);
  // What the file gave away is not said a second time after the run.
  expect(auditOfRun(report, modelOf(doc), auditOf(doc)).filter(({ warning }) => warning !== undefined && FORETOLD.includes(warning))).toEqual([]);
  return given;
}
/** What left the model in the whole run, and what left it at the outfall, both in the report's 10^6 litres. */
const left = (text: string): number => Number(/External Outflow \.+\s+[\d.]+\s+([\d.]+)/.exec(text)?.[1] ?? Number.NaN);
const atCreek = (text: string): number => {
  const part = text.slice(Math.max(text.indexOf('Outfall Loading Summary'), 0));
  return Number(/^\s*Creek\s+[\d.]+\s+[\d.]+\s+[\d.]+\s+([\d.]+)/m.exec(part)?.[1] ?? Number.NaN);
};
/** The whole runoff of a subcatchment in the report, in millimetres. */
const ranOff = (text: string, id: string): number => {
  const part = text.slice(Math.max(text.indexOf('Subcatchment Runoff Summary'), 0));
  return Number(new RegExp(`^\\s*${id}\\s+[\\d.]+\\s+[\\d.]+\\s+[\\d.]+\\s+[\\d.]+\\s+[\\d.]+\\s+[\\d.]+\\s+([\\d.]+)`, 'm').exec(part)?.[1] ?? Number.NaN);
};
/** The example with levels for offsets: a star is the bottom of the node. */
const LEVELS = EXAMPLE
  .replace(/^(LINK_OFFSETS\s+)DEPTH/m, '$1ELEVATION')
  .replace(/^(P\d+\s+\S+\s+\S+\s+\S+\s+\S+\s+)0(\s+)(0|0\.9)[ \t]*$/gm, (_all, head: string, gap: string, out: string) => `${head}*${gap}${out === '0' ? '*' : '99.5'}`)
  .replace(/^(O1\s+Pond\s+MH11\s+BOTTOM\s+)0/m, '$1*')
  .replace(/^(W1\s+Pond\s+MH11\s+TRANSVERSE\s+)1\.6/m, '$1100.2');

describe('a second look at the example', () => {
  it('finds nothing to say, before the run and after it, and SWMM has no warning either', async () => {
    expect(auditOf(example)).toEqual([]);
    const { report } = await run(example);
    expect(warningsIn(report)).toEqual([]);
    expect(auditOfRun(report, modelOf(example), [])).toEqual([]);
  }, 60_000);

  it('lays a pipe as SWMM does: its levels, its fall and its slope, in feet', () => {
    // P10 runs 85 m from MH10 (bottom 99.90) into the pond (bottom 98.60) at 0.9 m over its bottom.
    const laid = laidOf(modelOf(example), rowOf(modelOf(example), 'CONDUITS', 'P10') ?? []);
    expect(laid && [laid.levels[0] * 0.3048, laid.levels[1] * 0.3048].map((value) => Number(value.toFixed(6)))).toEqual([99.9, 99.5]);
    expect(laid?.slope).toBeCloseTo(0.4 / Math.sqrt(85 * 85 - 0.4 * 0.4), 12);
    expect(laid && [laid.flat, laid.steep, laid.gentle, laid.uphill]).toEqual([false, false, false, false]);
  });
});

describe('what SWMM warns of, said before the run', () => {
  it('names a flat pipe, and SWMM gives its warning 04 for it', async () => {
    // P1 leaves MH1 at 103.00 and now ends 0.5 m over the bottom of MH2, at 103.00 too.
    const doc = setCell(example, 'CONDUITS', 'P1', 6, '0.5');
    expect(await agreed(doc)).toEqual(['4 P1']);
    expect(kinds(auditOf(doc), 'flat')).toEqual(['P1 is flat: both ends at 103.']);
  }, 60_000);

  it('names a pipe that falls more than it is long, and SWMM gives its warning 08', async () => {
    const doc = setCell(example, 'CONDUITS', 'P1', 3, '0.4');
    expect(await agreed(doc)).toEqual(['8 P1']);
    expect(kinds(auditOf(doc), 'steep')).toEqual(['P1 falls 0.5 m and is 0.4 m long.']);
  }, 60_000);

  it('names an end below the bottom of its node, and SWMM gives its warning 03', async () => {
    const doc = setCell(example, 'CONDUITS', 'P1', 5, '-0.2');
    expect(await agreed(doc)).toEqual(['3 P1']);
    expect(kinds(auditOf(doc), 'offset')).toEqual(['The end of P1 at MH1 is set 0.2 m below the bottom of the node. SWMM takes the bottom.']);
    // The same where the offsets of the file are levels: 102.80 is 0.2 m under MH1.
    const levels = setCell(parseDoc(LEVELS), 'CONDUITS', 'P1', 5, '102.8');
    expect(await agreed(parseDoc(LEVELS))).toEqual([]);
    expect(await agreed(levels)).toEqual(['3 P1']);
    expect(kinds(auditOf(levels), 'offset')).toEqual(['The end of P1 at MH1 is set 0.2 m below the bottom of the node. SWMM takes the bottom.']);
  }, 120_000);

  it('names a rim below the top of a pipe, and SWMM gives its warning 02', async () => {
    // MH1 is 0.3 m deep and its pipe is 0.375 m across.
    const doc = setCell(example, 'JUNCTIONS', 'MH1', 2, '0.3');
    expect(await agreed(doc)).toEqual(['2 MH1']);
    expect(kinds(auditOf(doc), 'rim')).toEqual(['MH1 is 0.3 m deep, and the top of P1 is 0.375 m over its bottom. SWMM raises the rim to that.']);
    // A rim that is just as high as the top of the pipe: 0.375 / 0.3048 is a last digit more than 0.375 × (1 / 0.3048), and SWMM warns.
    const even = setCell(example, 'JUNCTIONS', 'MH1', 2, '0.375');
    expect(await agreed(even)).toEqual(['2 MH1']);
    expect(kinds(auditOf(even), 'rim')).toEqual(['MH1 is 0.375 m deep, which is just the top of P1. In SWMM’s feet the top comes out a hair higher, and it raises the rim by that.']);
    // A rim over the top of the pipe is no warning, and neither is a node with no depth of its own.
    expect(await agreed(setCell(example, 'JUNCTIONS', 'MH1', 2, '0.4'))).toEqual([]);
    expect(await agreed(setCell(example, 'JUNCTIONS', 'MH1', 2, '0'))).toEqual([]);
    // The weir over the bank of a pond counts where the pond may be surcharged: its top is 1.6 + 0.5 m up.
    expect(await agreed(setCell(setCell(example, 'STORAGE', 'Pond', 2, '2'), 'STORAGE', 'Pond', 6, '0.5'))).toEqual(['2 Pond']);
    expect(await agreed(setCell(example, 'STORAGE', 'Pond', 2, '2'))).toEqual([]);
  }, 240_000);

  it('names an opening below the node it leads to, and SWMM gives its warning 10', async () => {
    // The orifice sits on the bottom of the pond at 98.60, and MH11 is now at 98.90.
    const doc = setCell(example, 'JUNCTIONS', 'MH11', 1, '98.9');
    expect(await agreed(doc)).toEqual(['10 O1']);
    expect(kinds(auditOf(doc), 'crest')).toEqual(['The opening of O1 lies 0.3 m below the bottom of MH11, the node it leads to. SWMM raises it to that.']);
  }, 60_000);

  it('names the pipes below the least slope of the options, and SWMM gives its warning 05 for each', async () => {
    const doc = setOption(example, 'MIN_SLOPE', '0.55');
    // 0.5% and less: P1, P2, P7, P8, and the two pipes at the pond. The others fall 0.6% and more.
    expect(await agreed(doc)).toEqual(['5 P1', '5 P10', '5 P11', '5 P2', '5 P7', '5 P8']);
    expect(kinds(auditOf(doc), 'gentle')[0]).toBe('P1 has less than the least slope of the options, 0.55%.');
  }, 60_000);

  it('says several things of one model, each once', async () => {
    let doc = setCell(example, 'CONDUITS', 'P1', 6, '0.5');
    doc = setCell(doc, 'CONDUITS', 'P5', 5, '-0.1');
    doc = setCell(doc, 'CONDUITS', 'P5', 6, '-0.1');
    doc = setCell(doc, 'JUNCTIONS', 'MH9', 2, '0.4');
    expect(await agreed(doc)).toEqual(['2 MH9', '3 P5', '4 P1']);
  }, 60_000);
});

describe('pipes that run uphill', () => {
  it('names one, SWMM runs it with its dynamic wave and warns of nothing, and water that runs down it has a minus', async () => {
    // P1 ends 1 m over the bottom of MH2, at 103.50: half a metre higher than it starts.
    const doc = setCell(example, 'CONDUITS', 'P1', 6, '1');
    expect(await agreed(doc)).toEqual([]);
    expect(kinds(auditOf(doc), 'uphill')).toEqual(['P1 starts at 103 and ends at 103.5, 0.5 m higher.']);
    const flowsOf = async (model: Doc, link: string): Promise<number[]> => {
      const output = readOutput((await runCore(withAllResults(writeDoc(model)), new Map(), () => {}, { wasmBinary })).output as ArrayBuffer);
      return [...output.series('link', output.links.findIndex(({ id }) => id === link), 'flow')];
    };
    // MH1 fills until it pushes its water up the pipe, from the start of the pipe to its end: no minus.
    const pushed = await flowsOf(doc, 'P1');
    expect(Math.max(...pushed)).toBeGreaterThan(10);
    expect(Math.min(...pushed)).toBeGreaterThanOrEqual(0);
    // P3 turned around is the same pipe drawn from its low end: what ran down it at up to some 300 L/s still does, with a minus.
    const turned = reverse(example, { kind: 'conduit', id: 'P3' });
    expect(kinds(auditOf(turned), 'uphill')).toEqual(['P3 starts at 101.4 and ends at 102, 0.6 m higher.']);
    const [as, back] = [await flowsOf(example, 'P3'), await flowsOf(turned, 'P3')];
    expect(Math.max(...as)).toBeGreaterThan(100);
    expect(Math.min(...back)).toBeCloseTo(-Math.max(...as), 0);
    expect(Math.max(...back)).toBeLessThanOrEqual(0.5);
  }, 60_000);

  it('says that SWMM stops at one when its wave only runs downhill, and SWMM does', async () => {
    const slow = setOption(example, 'FLOW_ROUTING', 'KINWAVE');
    expect(kinds(auditOf(slow), 'stops')).toEqual([]);
    expect(errorsOf((await run(slow)).report)).toEqual([]);
    const doc = setCell(slow, 'CONDUITS', 'P1', 6, '1');
    expect(kinds(auditOf(doc), 'stops')).toEqual(['P1 runs uphill, from 103 to 103.5. SWMM runs that only with its dynamic wave.']);
    expect(kinds(auditOf(doc), 'uphill')).toEqual([]);
    expect(errorsOf((await run(doc)).report).join(' ')).toMatch(/P1\b/);
  }, 120_000);
});

describe('the lay of the links', () => {
  const slow = setOption(example, 'FLOW_ROUTING', 'KINWAVE');

  it('says that SWMM stops at an outfall with two links, and SWMM does', async () => {
    const doc = addLink(example, 'conduit', 'MH10', 'Creek').doc;
    expect(kinds(auditOf(doc), 'stops')).toEqual(['Creek has 2 links: P11, P12. SWMM stops at an outfall with more than one.']);
    expect(errorsOf((await run(doc)).report).join(' ')).toMatch(/Creek\b/);
  }, 60_000);

  it('says what a wave that only runs downhill does not take: two ways out of a junction, an opening that leaves one', async () => {
    const two = addLink(slow, 'conduit', 'MH8', 'MH11').doc;
    expect(kinds(auditOf(two), 'stops')).toEqual(['2 links leave MH8: P8, P12. SWMM runs that only with its dynamic wave.']);
    expect(errorsOf((await run(two)).report).join(' ')).toMatch(/MH8\b/);
    // With the dynamic wave the same model runs, and the page has nothing to say of the junction.
    expect(kinds(auditOf(addLink(example, 'conduit', 'MH8', 'MH11').doc), 'stops')).toEqual([]);
    const opening = setCell(remove(slow, { kind: 'conduit', id: 'P10' }).doc, 'ORIFICES', 'O1', 1, 'MH10');
    expect(kinds(auditOf(opening), 'stops')).toEqual(['O1 leaves MH10, which is no storage node. SWMM runs that only with its dynamic wave.']);
    expect(errorsOf((await run(opening)).report).join(' ')).toMatch(/O1\b/);
  }, 180_000);

  it('says where water leaves the model without a word: a node that nothing leaves, under a wave that only runs downhill', async () => {
    // Without P1, MH1 has no link, and Maple_1 still drains to it.
    const alone = remove(slow, { kind: 'conduit', id: 'P1' }).doc;
    expect(kinds(auditOf(alone), 'alone')).toEqual(['No link starts or ends at MH1. SWMM takes the water that is put into it out of the model, as at an outfall, and says nothing.']);
    const gone = (await run(alone)).report;
    expect(errorsOf(gone)).toEqual([]);
    expect(left(gone) - atCreek(gone)).toBeGreaterThan(0.1);
    // With the dynamic wave it stays in the model, and what leaves is what the creek gets.
    const kept = remove(example, { kind: 'conduit', id: 'P1' }).doc;
    expect(kinds(auditOf(kept), 'alone')).toEqual(['No link starts or ends at MH1. Water that is put into it can only rise there.']);
    const stays = (await run(kept)).report;
    expect(Math.abs(left(stays) - atCreek(stays))).toBeLessThan(0.01);
    // A pipe that ends at a node which nothing leaves: P1 turned around, MH1 lower than MH2, and P2 gone so that MH2 has one way out.
    let end = remove(slow, { kind: 'conduit', id: 'P2' }).doc;
    end = setCell(reverse(end, { kind: 'conduit', id: 'P1' }), 'JUNCTIONS', 'MH1', 1, '102');
    expect(kinds(auditOf(end), 'deadend')).toEqual(['1 link ends at MH1 and none starts there. SWMM takes the water that gets there out of the model, as at an outfall, and says nothing.']);
    expect(kinds(auditOf(end), 'stops')).toEqual([]);
    const lost = (await run(end)).report;
    expect(errorsOf(lost)).toEqual([]);
    expect(left(lost) - atCreek(lost)).toBeGreaterThan(0.2);
  }, 240_000);

  it('names a pipe that is smaller than one that runs into it', () => {
    // P4 takes P3 (0.525 m) and P6 (0.45 m).
    const doc = setCell(example, 'XSECTIONS', 'P4', 2, '0.45');
    expect(kinds(auditOf(doc), 'smaller')).toEqual(['P4 is 0.45 m across and takes the water of P3, which is 0.525 m.']);
    expect(kinds(auditOf(setCell(example, 'XSECTIONS', 'P4', 2, '0.525')), 'smaller')).toEqual([]);
  });
});

describe('the control rules', () => {
  /** The example with a second gauge, that no subcatchment takes its rain from, and with rules below its links. */
  const ruled = (rules: string): Doc => parseDoc(EXAMPLE.replace(/^Gauge .*$/m, '$&\nSecond  INTENSITY  0:10  1.0  TIMESERIES  Other').replace('[TIMESERIES]', '[TIMESERIES]\nOther  0:00  5\nOther  1:00  0').replace('\n[CURVES]\n', `\n[CONTROLS]\n${rules}\n\n[CURVES]\n`));
  const GATE = 'THEN ORIFICE O1 SETTING = 0.5';

  it('says that SWMM stops at a rule that still names a part which is gone, and SWMM does', async () => {
    const doc = ruled(`VARIABLE Deep = NODE MH10 DEPTH\nRULE Hold\nIF GAGE Second INTENSITY >= 0\nAND LINK P10 FLOW > 5\n${GATE}\nRULE Free\nIF Deep < 0.1\nTHEN ORIFICE O1 SETTING = 1`);
    expect(kinds(auditOf(doc), 'stops')).toEqual([]);
    expect(errorsOf((await run(doc)).report)).toEqual([]);
    const rainless = remove(doc, { kind: 'gage', id: 'Second' }).doc;
    expect(kinds(auditOf(rainless), 'stops')).toEqual(['Control rule Hold: The model has no rain gauge “Second”.']);
    expect(errorsOf((await run(rainless)).report).join(' ')).toMatch(/ERROR 209.*Second\b/);
    // A node takes its pipes along: each line that names one of them is a place where SWMM stops.
    const without = remove(doc, { kind: 'junction', id: 'MH10' }).doc;
    expect(kinds(auditOf(without), 'stops')).toEqual(['Named value Deep: The model has no node “MH10”.', 'Control rule Hold: The model has no link “P10”.']);
    expect(errorsOf((await run(without)).report).join(' ')).toMatch(/ERROR 209.*MH10\b.*ERROR 209.*P10\b/);
    // One sentence for a rule that names the part more than once.
    const shut = remove(ruled(`RULE Hold\nIF SIMULATION TIME > 1\n${GATE}\nELSE ORIFICE O1 SETTING = 1`), { kind: 'orifice', id: 'O1' }).doc;
    expect(kinds(auditOf(shut), 'stops')).toEqual(['Control rule Hold: The model has no link “O1”.']);
  }, 60_000);

  it('says what SWMM would stop at in the lines around the rules', async () => {
    const doc = ruled(`WHEN it rains\nVARIABLE\nRULE\nIF SIMULATION TIME > 1\n${GATE}\nPRIORITY high\n\u00a0`);
    expect(kinds(auditOf(doc), 'stops')).toEqual([
      'The control rules have the line “WHEN it rains”. SWMM does not know “WHEN” at the start of a line of a rule. A line begins with RULE, IF, AND, OR, THEN, ELSE or PRIORITY.',
      'Control rules: The line looks empty, and has a blank that does not break, as web pages have them. SWMM takes it for a word. Take the line out.',
      'The control rules have the line “VARIABLE”. A named value reads: VARIABLE, its name, an equals sign, and what it looks at.',
      'A control rule: The rule has no name.',
      'A control rule: The priority “high” is not a number.',
    ]);
    expect(errorsOf((await run(doc)).report)).not.toEqual([]);
  }, 60_000);

  it('says what SWMM takes for something else, and which rule never does anything', async () => {
    const doc = ruled(`EXPRESSION Twice = 3 × 2\nRULE Hold\nIF GAGE Second INTENSITY > 5\nAND SIMULATION DATE > 7/1/26\n${GATE}\nPRIORITY −1\nRULE Idle\nIF SIMULATION TIME > 1`);
    expect(kinds(auditOf(doc), 'stops')).toEqual([]);
    expect(kinds(auditOf(doc), 'wrong')).toEqual([
      'Formula Twice: SWMM reads the formula only up to “×”, which it does not know, and leaves out the rest.',
      expect.stringMatching(/^Control rule Hold: SWMM takes −1 for 0/),
      'Control rule Hold: No subcatchment takes its rain from Second, and for a rule SWMM takes the rain of such a gauge for 0, all through the run.',
      'Control rule Hold: SWMM takes 7/1/26 for a day of the year 26. Write all four digits of a year.',
    ]);
    expect(kinds(auditOf(doc), 'never')).toEqual(['Control rule Idle: The rule does nothing yet: it has no line that begins with THEN.']);
    // The gauge is used by the rule, and what that comes to is said above.
    expect(kinds(auditOf(doc), 'unused')).toEqual([]);
    expect(kinds(auditOf(ruled(`RULE Hold\nIF SIMULATION TIME > 1\n${GATE}`)), 'unused')).toEqual(['No subcatchment takes its rain from Second.']);
    expect(errorsOf((await run(doc)).report)).toEqual([]);
  }, 60_000);

  it('says of a line that SWMM stops at only that', async () => {
    const doc = ruled(`RULE Hold\nIF GAGE Second INTENSITY > high\n${GATE}`);
    expect(kinds(auditOf(doc), 'stops')).toEqual(['Control rule Hold: “high” is not a number.']);
    expect(kinds(auditOf(doc), 'wrong')).toEqual([]);
    expect(errorsOf((await run(doc)).report).join(' ')).toContain('high');
  }, 60_000);

  it('says once that a rule has the series of a gauge in use, where the gauge is', async () => {
    const doc = ruled('RULE Hold\nIF SIMULATION TIME > 1\nTHEN ORIFICE O1 SETTING = TIMESERIES Storm');
    expect(kinds(auditOf(doc), 'stops')).toEqual(['The time series Storm is the rain of Gauge, and the rule Hold as well. SWMM stops when the series of a rain gauge in use is anything else.']);
    expect(errorsOf((await run(doc)).report).join(' ')).toContain('ERROR 158');
    // What else is wrong with the same line is said of the rule.
    const gone = ruled('RULE Hold\nIF SIMULATION TIME > 1\nTHEN ORIFICE Gone SETTING = TIMESERIES Storm');
    expect(kinds(auditOf(gone), 'stops')).toEqual([expect.stringContaining('The time series Storm is the rain of Gauge'), 'Control rule Hold: The model has no link “Gone”.']);
    const twice = ruled(`RULE Hold\nIF SIMULATION TIME > 1\n${GATE}\nELSE ORIFICE O1 SETTING = 1\nELSE ORIFICE O1 SETTING = TIMESERIES Storm`);
    expect(kinds(auditOf(twice), 'stops')).toEqual([expect.stringContaining('The time series Storm is the rain of Gauge'), 'Control rule Hold: ELSE is out of place: a rule goes RULE, IF, THEN, and then ELSE and PRIORITY if it has them.']);
    expect(errorsOf((await run(twice)).report).join(' ')).toContain('ERROR 217');
  }, 60_000);
});

describe('what SWMM runs with and says nothing about', () => {
  it('names ground with no width or no slope, and SWMM lets nothing run off it', async () => {
    const before = ranOff((await run(example)).report, 'Maple_1');
    expect(before).toBeGreaterThan(5);
    for (const [at, what] of [[5, 'a width of 0'], [6, 'a slope of 0']] as const) {
      const doc = setCell(example, 'SUBCATCHMENTS', 'Maple_1', at, '0');
      expect(kinds(auditOf(doc), 'ground')).toEqual([`Maple_1 has ${what}, so nothing runs off it: the rain stays where it fell.`]);
      const { report } = await run(doc);
      expect(errorsOf(report)).toEqual([]);
      expect(ranOff(report, 'Maple_1')).toBe(0);
    }
  }, 180_000);

  it('names what the model has and nothing uses', () => {
    let doc = addTable(example, 'curve').doc;
    doc = addAquifer(doc).doc;
    doc = addSnowpack(doc).doc;
    doc = addLid(doc).doc;
    doc = addGage(doc, { x: 0, y: 0 }).doc;
    expect(kinds(auditOf(doc), 'unused')).toEqual([
      'No subcatchment takes its rain from Gauge1.',
      'No subcatchment sits on the aquifer Aquifer1.',
      'No subcatchment has the snow pack Snow1.',
      'No subcatchment has the LID control LID1.',
      'Nothing uses the curve Curve2.',
    ]);
  });

  it('says that snow never falls where the air follows no temperature, and that a build-up has nothing to wash off after 0 dry days', async () => {
    const pack = addSnowpack(example);
    const snowy = setPack(pack.doc, 'Maple_1', pack.name);
    if ('problem' in snowy) throw new Error(snowy.problem);
    expect(kinds(auditOf(snowy), 'never')).toEqual(['Snow packs lie on the ground and the air follows no temperature, so nothing ever falls as snow. The Data tab has the air, under Snow packs.']);
    const quality = (dry: string): Doc => setOption(parseDoc(EXAMPLE.replace('\n[SUBAREAS]\n', '\n[POLLUTANTS]\nTSS MG/L 0 0 0 0 NO * 0 0 0\n\n[LANDUSES]\nResidential 0 0 0\n\n[COVERAGES]\nMaple_1 Residential 100\n\n[BUILDUP]\nResidential TSS POW 50 2 1 AREA\n\n[WASHOFF]\nResidential TSS EXP 0.1 1 0 0\n\n[SUBAREAS]\n')), 'DRY_DAYS', dry);
    expect(kinds(auditOf(quality('0')), 'never')).toHaveLength(1);
    expect(kinds(auditOf(quality('5')), 'never')).toEqual([]);
    const start = (text: string): number => Number(/Initial Buildup \.+\s+([\d.]+)/.exec(text)?.[1] ?? Number.NaN);
    expect(start((await run(quality('0'))).report)).toBe(0);
    expect(start((await run(quality('5'))).report)).toBeGreaterThan(0);
  }, 120_000);
});

describe('what a run adds', () => {
  const REPORT = [
    '  WARNING 04: minimum elevation drop used for Conduit P1',
    '  WARNING 04: minimum elevation drop used for Conduit P1',
    '  WARNING 09: time series interval greater than recording interval for Rain Gage Gauge',
    '  WARNING 06: dry weather time step increased to the wet weather time step',
    '',
    '  **************************        Volume         Depth',
    '  Runoff Quantity Continuity     hectare-m            mm',
    '  **************************     ---------       -------',
    '  Total Precipitation ......         0.329        34.000',
    '  Continuity Error (%) .....        -0.044',
    '',
    '  **************************        Volume        Volume',
    '  Flow Routing Continuity        hectare-m      10^6 ltr',
    '  **************************     ---------     ---------',
    '  External Outflow .........         0.338         3.384',
    '  Continuity Error (%) .....        12.500',
    '',
    '  % of Steps Not Converging   :    22.03',
  ].join('\n');

  it('reads the warnings of a report, each once, with the part each names', () => {
    expect(warningsIn(REPORT)).toEqual([{ number: 4, id: 'P1' }, { number: 9, id: 'Gauge' }, { number: 6, id: '' }]);
  });

  it('adds the warnings that the file did not give away, a balance that does not close and steps without an answer', () => {
    const flat = setCell(example, 'CONDUITS', 'P1', 6, '0.5');
    const found = auditOfRun(REPORT, modelOf(flat), auditOf(flat));
    expect(found.map(({ says }) => says)).toEqual([
      'The series of the rain gauge Gauge has longer intervals than the gauge says.',
      'SWMM made the dry-weather step as long as the wet-weather step.',
      'The flow routing does not add up: SWMM’s own balance is 12.5% off. Past some 10% its manual says the results must be questioned. Steps that are too long and pipes that are too short are the usual reasons.',
      'SWMM left 22.03% of its routing steps without settling on an answer. A shorter routing step settles more of them.',
    ]);
    expect(found.map(({ ref }) => ref)).toEqual([{ kind: 'gage', id: 'Gauge' }, null, null, null]);
    // Without the look at the file, the flat pipe is news.
    expect(auditOfRun(REPORT, modelOf(flat), [])[0]).toMatchObject({ kind: 'run', warning: 4, ref: { kind: 'conduit', id: 'P1' }, says: 'P1 had no fall, and SWMM gave it its least.' });
  });

  it('does not take the balance of the pipes for that of a runoff that comes from a file', () => {
    // As SWMM writes it then (report_writeRunoffError in report.c): one line under the heading, and no balance.
    const [first, last] = [REPORT.indexOf('  **************************        Volume         Depth'), REPORT.indexOf('  **************************        Volume        Volume')];
    const report = `${REPORT.slice(0, first)}  **************************\n  Runoff Quantity Continuity\n  **************************\n  Runoff supplied by interface file runoff.dat\n\n${REPORT.slice(last)}`;
    const says = auditOfRun(report, modelOf(example), []).map((one) => one.says).filter((one) => one.includes('does not add up'));
    expect(says).toEqual([expect.stringMatching(/^The flow routing does not add up: SWMM’s own balance is 12\.5% off/)]);
  });
});
