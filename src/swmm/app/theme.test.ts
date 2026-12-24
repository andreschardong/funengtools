// The numbers that colour the map, on a model that EPA's own SWMM 5.2.4 ran: fixtures/pond.inp and its results.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseModel } from '../../compare/model';
import { slopeFor } from '../edit/slopes';
import { readOutput } from '../results/read';
import { readReport } from '../results/report';
import { summarize } from '../results/summary';
import { MEASURES, THEMED, TONES, atTime, classOf, classesOf, measureOf, ofModel, ofRun, throughRun, tonesOf } from './theme';
import type { Measure, Themed } from './theme';

const bytesOf = (name: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(new URL(`../engine/fixtures/${name}`, import.meta.url)));
const textOf = (name: string): string => new TextDecoder().decode(bytesOf(name));
const model = parseModel(textOf('pond.inp'));
const output = readOutput(bytesOf('pond.out').buffer);
const run = { output, summary: summarize(output), report: readReport(textOf('pond.rpt')) };
const the = (of: Themed, id: string): Measure => {
  const found = measureOf(of, id);
  if (!found) throw new Error(`No measure ${id} of a ${of}.`);
  return found;
};
const plain = (value: number, places: number): string => value.toFixed(places);

describe('the classes of a colour scale', () => {
  it('gives a few different numbers a class each, by their own value', () => {
    const classes = classesOf([0.45, 0.3, 0.45, 0.6, 0.3], plain);
    expect(classes).toEqual({ edges: [0.375, 0.525], names: ['0.30', '0.45', '0.60'], tones: [1, 3, 5], places: 2 });
    expect(tonesOf([0.3, 0.45, 0.6, NaN], classes as NonNullable<typeof classes>)).toEqual(Uint8Array.of(1, 3, 5, 0));
  });

  it('gives one number the middle of the scale', () => {
    expect(classesOf([2, 2, 2], plain)).toEqual({ edges: [], names: ['2'], tones: [3], places: 0 });
  });

  it('splits many numbers at round edges, with about as many in each class', () => {
    const values = Array.from({ length: 100 }, (_, i) => 3 + i * 1.07);
    const classes = classesOf(values, plain) as NonNullable<ReturnType<typeof classesOf>>;
    expect(classes.edges).toEqual([25, 45, 65, 90]);
    expect(classes.names).toEqual(['under 25', '25 to 45', '45 to 65', '65 to 90', '90 and over']);
    expect(classes.tones).toEqual([1, 2, 3, 4, 5]);
    const counts = [0, 0, 0, 0, 0];
    for (const value of values) counts[classOf(value, classes.edges)] = (counts[classOf(value, classes.edges)] ?? 0) + 1;
    for (const count of counts) expect(count).toBeGreaterThanOrEqual(18);
  });

  it('keeps the decimals that tell the numbers apart', () => {
    const classes = classesOf([103.21, 103.4, 103.62, 103.8, 104.04, 104.3, 104.7], plain) as NonNullable<ReturnType<typeof classesOf>>;
    expect(classes.edges.every((edge) => edge > 103.21 && edge <= 104.7)).toBe(true);
    expect(new Set(classes.names).size).toBe(classes.names.length);
    expect(classes.names[0]).toMatch(/^under 103\.\d\d$/);
  });

  it('puts an edge at zero when the numbers are on both sides of it', () => {
    const classes = classesOf([-2.5, -1.2, -0.4, 0.3, 0.8, 1.1, 1.9, 2.6, 3.4, 4.2], plain) as NonNullable<ReturnType<typeof classesOf>>;
    expect(classes.edges).toContain(0);
    expect(classes.edges.length).toBeLessThanOrEqual(TONES - 1);
    expect([...classes.edges].sort((a, b) => a - b)).toEqual(classes.edges);
  });

  it('is not thrown by a few numbers that are far off', () => {
    // The slopes of a town, in percent: most pipes between a half and two, a few uphill, two that fall like a waterfall.
    const slopes = [-3, -0.2, ...Array.from({ length: 200 }, (_, i) => 0.3 + i * 0.01), 45, 120];
    const classes = classesOf(slopes, plain) as NonNullable<ReturnType<typeof classesOf>>;
    expect(classes.edges).toEqual([0, 1.1, 1.5, 1.9]);
    expect(classes.names).toEqual(['under 0', '0 to 1.1', '1.1 to 1.5', '1.5 to 1.9', '1.9 and over']);
  });

  it('is in fewer classes when many parts share one number', () => {
    const classes = classesOf([...Array.from({ length: 40 }, () => 0), 1, 2, 3, 4, 5, 6, 7, 8], plain) as NonNullable<ReturnType<typeof classesOf>>;
    expect(classes.names.length).toBeLessThan(TONES);
    expect(classes.names.length).toBe(classes.tones.length);
    expect(classes.names.length).toBe(classes.edges.length + 1);
  });

  it('takes the edges that a measure brings, and turns the scale round when less is worse', () => {
    const classes = classesOf([5, 30, 55, 80, 135, 60, 61], plain, { edges: [25, 50, 75, 100] });
    expect(classes?.names).toEqual(['under 25', '25 to 50', '50 to 75', '75 to 100', '100 and over']);
    expect(classesOf([0, 0.4, 0.9, 1.3, 1.8, 2.2, 2.9], plain, { reversed: true })?.tones).toEqual([5, 4, 3, 2, 1]);
  });

  it('has no classes without a number, and no class for what is not one', () => {
    expect(classesOf([NaN, Infinity], plain)).toBeNull();
    expect(classesOf([], plain)).toBeNull();
    expect(classOf(NaN, [1, 2])).toBe(-1);
    expect([0.5, 1, 1.5, 2, 9].map((value) => classOf(value, [1, 2]))).toEqual([0, 1, 1, 2, 2]);
  });
});

describe('the numbers of the model', () => {
  it('has a measure for every menu, each with a name of its own', () => {
    for (const of of THEMED) {
      const own = MEASURES.filter((one) => one.of === of);
      expect(own.length).toBeGreaterThan(3);
      expect(new Set(own.map(({ id }) => id)).size).toBe(own.length);
      expect(new Set(own.map(({ name }) => name)).size).toBe(own.length);
    }
    expect(measureOf('link', 'depth')).toBeNull();
  });

  it('reads the size, the length and the roughness of the links', () => {
    expect(Object.fromEntries(ofModel(model, the('link', 'size')))).toEqual({ P1: 0.45, P2: 0.525, P3: 0.45, O1: 0.15, W1: 0.5 });
    expect(Object.fromEntries(ofModel(model, the('link', 'length')))).toEqual({ P1: 60, P2: 45, P3: 70 });
    expect(Object.fromEntries(ofModel(model, the('link', 'roughness')))).toEqual({ P1: 0.013, P2: 0.013, P3: 0.013 });
  });

  it('works out the slope of a pipe from its nodes and its offsets, in percent', () => {
    const slopes = ofModel(model, the('link', 'slope'));
    // SWMM's slope: the length of a pipe is its length along the slope, so 0.4 m in 60 m is a hair more than 0.6667%.
    expect(slopes.get('P1')).toBeCloseTo(slopeFor(101 - 100.6, 60) * 100, 10);
    expect(slopes.get('P1')).toBeCloseTo(0.66668, 5);
    // It ends 0.2 m above the bottom of the pond.
    expect(slopes.get('P2')).toBeCloseTo(slopeFor(100.6 - 99.6, 45) * 100, 10);
    expect(slopes.get('P3')).toBeCloseTo(slopeFor(0.7, 70) * 100, 10);
    expect(slopes.size).toBe(3);
  });

  it('takes an offset that is an elevation as the invert of the pipe', () => {
    const lifted = parseModel(textOf('pond.inp').replace('[OPTIONS]', '[OPTIONS]\nLINK_OFFSETS ELEVATION').replace(/^P2 .*$/m, 'P2        Fossé_2  Pond     45  0.013  *  99.6'));
    expect(ofModel(lifted, the('link', 'slope')).get('P2')).toBeCloseTo(slopeFor(100.6 - 99.6, 45) * 100, 10);
  });

  it('reads the inverts of all nodes, and the rim of those that have one', () => {
    expect(Object.fromEntries(ofModel(model, the('node', 'invert')))).toEqual({ J1: 101, 'FOSSÉ_2': 100.6, J3: 98.9, CREEK: 98.2, POND: 99.4 });
    expect(Object.fromEntries(ofModel(model, the('node', 'rim')))).toEqual({ J1: 2, 'FOSSÉ_2': 1.8, J3: 2.2, POND: 1.8 });
  });

  it('reads the area and the impervious share of the subcatchments', () => {
    expect([...ofModel(model, the('area', 'area')).keys()]).toEqual(['LOT_1', 'LOT_2']);
    for (const value of ofModel(model, the('area', 'imperv')).values()) expect(value).toBeGreaterThanOrEqual(0);
  });
});

describe('the numbers of a run', () => {
  it('has the peaks of SWMM\'s own report for the links', () => {
    expect(Object.fromEntries(ofRun(the('link', 'flow'), run))).toEqual({ P1: 142.86, P2: 170.01, P3: 41.43, O1: 41.43, W1: 0 });
    // The report has no velocity for an orifice or a weir.
    expect(Object.fromEntries(ofRun(the('link', 'velocity'), run))).toEqual({ P1: 1.85, P2: 2.48, P3: 1.28 });
    expect(Object.fromEntries(ofRun(the('link', 'used'), run))).toEqual({ P1: 61, P2: 27, P3: 15 });
  });

  it('has how full each pipe got, in percent, and nothing for what is not a pipe', () => {
    const filled = ofRun(the('link', 'filled'), run);
    expect([...filled.keys()]).toEqual(['P1', 'P2', 'P3']);
    for (const [id, value] of filled) {
      const index = output.links.findIndex((link) => link.id === id);
      expect(value).toBeCloseTo(Math.max(...output.series('link', index, 'capacity')) * 100, 4);
    }
  });

  it('has the deepest water, the highest level and the least room under the rim of the nodes', () => {
    expect(Object.fromEntries(ofRun(the('node', 'depth'), run))).toEqual({ J1: 0.26, 'FOSSÉ_2': 0.18, J3: 0.12, CREEK: 0.12, POND: 0.73 });
    expect(ofRun(the('node', 'head'), run).get('POND')).toBe(100.13);
    const room = ofRun(the('node', 'room'), run);
    expect(room.get('J1')).toBeCloseTo(101 + 2 - 101.26, 4);
    expect(room.get('POND')).toBeCloseTo(99.4 + 1.8 - 100.13, 4);
    // An outfall has no rim to stay under.
    expect(room.has('CREEK')).toBe(false);
  });

  it('has the runoff of the subcatchments', () => {
    expect(Object.fromEntries(ofRun(the('area', 'runoff'), run))).toEqual({ LOT_1: 17.6, LOT_2: 6.19 });
    expect(Object.fromEntries(ofRun(the('area', 'peak'), run))).toEqual({ LOT_1: 141.71, LOT_2: 27.63 });
    expect(ofRun(the('area', 'share'), run).get('LOT_1')).toBeCloseTo(62.1, 10);
  });
});

describe('the numbers of one report time', () => {
  const record = new Float32Array(output.recordLength);
  const at = (measure: Measure, names: readonly string[], period: number): Float32Array => {
    const read = atTime(measure, output, names);
    if (!read) throw new Error(`${measure.id} has no time.`);
    const into = new Float32Array(names.length);
    output.record(period, record);
    read(record, into);
    return into;
  };
  const link = (id: string): number => output.links.findIndex((one) => one.id === id);
  const node = (id: string): number => output.nodes.findIndex((one) => one.id === id);

  it('gives one part through the whole run the numbers that the map has of each time', () => {
    const names = { link: output.links.map(({ id }) => id), node: output.nodes.map(({ id }) => id), area: output.subcatchments.map(({ id }) => id) };
    let lines = 0;
    for (const measure of MEASURES.filter(({ timed }) => timed)) {
      const whole = names[measure.of].map((name) => throughRun(measure, output, name));
      for (const period of [0, 7, 20, output.periods - 1]) {
        const now = at(measure, names[measure.of], period);
        whole.forEach((line, i) => {
          // No line where the map has no number, and the same number where it has one.
          if (line === null) expect(now[i]).toBeNaN();
          else expect(line[period]).toBe(now[i]);
        });
      }
      lines += whole.filter((line) => line !== null).length;
      expect(whole.every((line) => line === null || line.length === output.periods)).toBe(true);
    }
    expect(lines).toBeGreaterThan(10);
    expect(throughRun(the('link', 'flow'), output, 'nobody')).toBeNull();
    expect(throughRun(the('link', 'slope'), output, 'P1')).toBeNull();
    // A weir is never "full", and the flow of a pipe that runs backwards is still a flow.
    expect(throughRun(the('link', 'filled'), output, 'W1')).toBeNull();
    expect(Math.min(...(throughRun(the('link', 'flow'), output, 'P1') as Float32Array))).toBeGreaterThanOrEqual(0);
  });

  it('has the flow without its sign and how full a pipe is in percent, in the order that is asked for', () => {
    const names = ['P3', 'W1', 'P1', 'nobody'];
    for (const period of [5, 20, output.periods - 1]) {
      const flows = at(the('link', 'flow'), names, period);
      expect(flows[0]).toBeCloseTo(Math.abs(output.value('link', link('P3'), 'flow', period)), 4);
      expect(flows[2]).toBeCloseTo(Math.abs(output.value('link', link('P1'), 'flow', period)), 4);
      expect(flows[3]).toBeNaN();
      const filled = at(the('link', 'filled'), names, period);
      expect(filled[0]).toBeCloseTo(output.value('link', link('P3'), 'capacity', period) * 100, 3);
      // The setting of a weir is in the same column of the file, and it is not how full anything is.
      expect(filled[1]).toBeNaN();
    }
  });

  it('has the room that is left under the rim of a node, and none for an outfall', () => {
    const room = at(the('node', 'room'), ['J1', 'Creek', 'Pond'], 20);
    expect(room[0]).toBeCloseTo(103 - output.value('node', node('J1'), 'head', 20), 3);
    expect(room[1]).toBeNaN();
    expect(room[2]).toBeCloseTo(99.4 + 1.8 - output.value('node', node('Pond'), 'head', 20), 3);
  });

  it('has the runoff of a subcatchment, and no time for what is a total of the run', () => {
    const index = output.subcatchments.findIndex((one) => one.id === 'Lot_1');
    expect(at(the('area', 'peak'), ['Lot_1'], 20)[0]).toBeCloseTo(output.value('subcatchment', index, 'runoff', 20), 4);
    expect(atTime(the('area', 'runoff'), output, ['Lot_1'])).toBeNull();
    expect(atTime(the('link', 'slope'), output, ['P1'])).toBeNull();
  });
});
