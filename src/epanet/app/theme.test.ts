import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readOutput } from '../results/read';
import { extremesOf, farthest, rangeOf } from './extremes';
import { MEASURES, atTime, classOf, classesOf, measureOf, ofRun, placesOf, tonesOf } from './theme';
import type { Classes, Measure } from './theme';

const out = (name: string) => readOutput(new Uint8Array(readFileSync(new URL(`../results/fixtures/${name}.out`, import.meta.url))).buffer);
const write = (value: number, places: number): string => value.toFixed(places);

describe('the classes of a number', () => {
  it('gives a few short numbers a class each', () => {
    expect(classesOf([100, 150, 100, 200], write)).toMatchObject({ names: ['100', '150', '200'], edges: [125, 175], tones: [1, 3, 5] });
  });
  it('splits many numbers at round ones, about as many in each', () => {
    const values = Array.from({ length: 200 }, (_, i) => 20 + i / 7);
    const classes = classesOf(values, write) as Classes;
    expect(classes.names).toHaveLength(5);
    expect(classes.names[0]).toMatch(/^under /);
    expect(classes.names[4]).toMatch(/ and over$/);
    const counts = [0, 0, 0, 0, 0];
    for (const value of values) counts[classOf(value, classes.edges)] = (counts[classOf(value, classes.edges)] as number) + 1;
    expect(Math.min(...counts)).toBeGreaterThan(30);
  });
  it('splits a few long numbers at round edges, and does not name classes by them', () => {
    const classes = classesOf([41.283947, 43.120394, 58.203948], write) as Classes;
    expect(classes.names.join(' ')).not.toMatch(/\d\.\d{3}/);
    expect(classes.names.length).toBeGreaterThan(1);
  });
  it('is not thrown by a few numbers that are far off', () => {
    // The velocities of a town, in ft/s: most pipes between 0.3 and 2.3, and one valve that the water shoots through.
    const classes = classesOf([...Array.from({ length: 200 }, (_, i) => 0.3 + i * 0.01), 36.3], write) as Classes;
    expect(classes.edges).toEqual([0.7, 1.1, 1.5, 1.9]);
    expect(classes.names).toEqual(['under 0.7', '0.7 to 1.1', '1.1 to 1.5', '1.5 to 1.9', '1.9 and over']);
  });
  it('has an edge at zero when there is something on both sides', () => {
    expect((classesOf([-3.21, -1.234, 5.5, 8.125, 12.3, 20.07, 30.4], write) as Classes).edges).toContain(0);
  });
  it('is darker for less where less is worse', () => {
    const values = Array.from({ length: 50 }, (_, i) => i * 1.37);
    expect((classesOf(values, write) as Classes).tones).toEqual([1, 2, 3, 4, 5]);
    expect((classesOf(values, write, { reversed: true }) as Classes).tones).toEqual([5, 4, 3, 2, 1]);
  });
  it('takes one number, zeros and nothing', () => {
    expect(classesOf([16.753214], write)).toMatchObject({ names: ['16.8'], edges: [], tones: [3] });
    expect(classesOf([0, 0, 0], write)).toMatchObject({ names: ['0'], tones: [3] });
    expect(classesOf([NaN], write)).toBeNull();
  });
  it('leaves what is not a number without a colour', () => {
    const classes = classesOf([1, 2, 3], write) as Classes;
    expect([...tonesOf([1, NaN, 3], classes)]).toEqual([1, 0, 5]);
  });
});

describe('the numbers on the map', () => {
  const output = out('valves');
  const extremes = extremesOf(output);
  const names = output.nodes.map(({ id }) => id).toReversed();
  const links = output.links.map(({ id }) => id);

  it('agree with each series, by name and not by place', () => {
    for (const measure of MEASURES) {
      const own = measure.of === 'node' ? names : links;
      const places = placesOf(output, measure.of, [...own, 'nobody']);
      const whole = ofRun(measure, output, extremes, places);
      expect(whole.at(-1)).toBeNaN();
      const record = new Float32Array(output.recordLength);
      const now = new Float64Array(own.length + 1);
      output.record(1, record);
      atTime(measure, output, places)(record, now);
      own.forEach((id, i) => {
        if (Number.isNaN(whole[i])) {
          expect(now[i]).toBeNaN();
          return;
        }
        const index = (measure.of === 'node' ? output.nodes : output.links).findIndex((one) => one.id === id);
        const series = [...output.series(measure.of, index, measure.id as never)];
        const sized = measure.of === 'link' ? series.map(Math.abs) : series;
        expect(whole[i], `${measure.id} of ${id}`).toBe(measure.of === 'link' || measure.id === 'demand' ? Math.max(...sized) : Math.min(...sized));
        expect(now[i]).toBe(sized[1]);
      });
    }
  });

  it('leave out what a part does not have', () => {
    const without = (id: string): string[] => {
      const measure = MEASURES.find((one) => one.id === id) as Measure;
      const own = measure.of === 'node' ? names : links;
      return own.filter((_, i) => Number.isNaN(ofRun(measure, output, extremes, placesOf(output, measure.of, own))[i])).toSorted();
    };
    expect(without('pressure')).toEqual(['Source', 'Tower']);
    expect(without('demand')).toEqual(['Source', 'Tower']);
    expect(without('head')).toEqual([]);
    expect(without('velocity')).toEqual(['PU1']);
    expect(without('flow')).toEqual([]);
    expect(without('headloss')).toEqual(['FCV1', 'GPV1', 'PRV1', 'PU1', 'TCV1']);
    expect(measureOf('node', 'flow')).toBeNull();
  });

  it('keep the sign of a flow that turns round', () => {
    const net = out('Net1');
    const index = net.links.findIndex(({ id }) => id === '110');
    const range = rangeOf(net, extremesOf(net), 'link', index, 'flow');
    const series = [...net.series('link', index, 'flow')];
    expect([range.low, range.high]).toEqual([Math.min(...series), Math.max(...series)]);
    expect(range.low).toBeLessThan(0);
    expect(Math.abs(farthest(range))).toBe(Math.max(...series.map(Math.abs)));
  });

  it('know the lowest pressure of any junction at each time', () => {
    const net = out('Net1');
    const { lowestPressure } = extremesOf(net);
    for (const period of [0, 6, 24]) expect(lowestPressure[period]).toBe(Math.min(...net.nodes.flatMap(({ type }, i) => (type === 'junction' ? [net.value('node', i, 'pressure', period)] : []))));
  });
});
