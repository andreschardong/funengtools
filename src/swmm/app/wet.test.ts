// The water of one report time, on a model that EPA's own SWMM 5.2.4 ran: fixtures/pond.inp and its results.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseModel } from '../../compare/model';
import { readOutput } from '../results/read';
import { summarize } from '../results/summary';
import { networkOf } from './network';
import { FULL, framesOf } from './wet';

const bytesOf = (name: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(new URL(`../engine/fixtures/${name}`, import.meta.url)));
// The file has no map, and the water is asked for in the order of one.
const text = `${new TextDecoder().decode(bytesOf('pond.inp'))}\n[COORDINATES]\nCreek 400 0\nJ3 300 0\nPond 200 0\nFossé_2 100 0\nJ1 0 0\n`;
const model = parseModel(text);
const output = readOutput(bytesOf('pond.out').buffer);
const summary = summarize(output);
const network = networkOf(model);
const at = framesOf(output, summary, network);
const indexOf = (id: string): number => output.links.findIndex((link) => link.id === id);
const drawn = (id: string): number => network.links.findIndex((link) => link.id === id);

describe('the water of one report time', () => {
  it('has the share of every pipe that is filled, in the order of the map', () => {
    expect(network.links.map(({ id }) => id)).toEqual(['P1', 'P2', 'P3', 'O1', 'W1']);
    expect(network.nodes).toHaveLength(5);
    for (const period of [0, 5, 20, output.periods - 1]) {
      const { wet } = at(period);
      expect(wet.fullness).toHaveLength(network.links.length);
      for (const id of ['P1', 'P2', 'P3']) expect(wet.fullness[drawn(id)]).toBe(output.value('link', indexOf(id), 'capacity', period));
    }
  });

  it('has no share for what is not a pipe', () => {
    const { wet } = at(20);
    // The setting of an orifice or of a weir is in the same column of the file, and it is not how full anything is.
    expect(wet.fullness[drawn('O1')]).toBeNaN();
    expect(wet.fullness[drawn('W1')]).toBeNaN();
  });

  it('has what comes out of every node, and the most that ever does', () => {
    const { wet } = at(20);
    expect(wet.flooding).toHaveLength(network.nodes.length);
    network.nodes.forEach(({ id }, i) => expect(wet.flooding[i]).toBe(output.value('node', output.nodes.findIndex((node) => node.id === id), 'flooding', 20)));
    expect(wet.most).toBe(Math.max(...summary.nodes.map(({ flooding }) => flooding.value)));
  });

  it('counts the nodes that water comes out of and the pipes that are full', () => {
    const pipes = output.links.filter(({ type }) => type === 'conduit');
    expect(at(0).pipes).toBe(pipes.length);
    for (let period = 0; period < output.periods; period += 1) {
      const { spilling, full } = at(period);
      expect(spilling).toBe(output.nodes.filter((_, i) => output.value('node', i, 'flooding', period) > 0).length);
      expect(full).toBe(output.links.filter(({ type }, i) => type === 'conduit' && output.value('link', i, 'capacity', period) >= FULL).length);
    }
  });

  it('agrees with the summary of the run on when a pipe was full', () => {
    const hours = output.reportStep / 3600;
    let times = 0;
    for (let period = 0; period < output.periods; period += 1) times += at(period).full;
    expect(times * hours).toBeCloseTo(summary.links.reduce((sum, { hoursFull }) => sum + hoursFull, 0), 6);
  });

  it('leaves out what the results do not have, and stays inside the run', () => {
    const more = networkOf(parseModel(`${text}\n[JUNCTIONS]\nNEW 100 2\n[CONDUITS]\nPX J1 NEW 50 0.013 0 0\n[COORDINATES]\nNEW 5 5\n`));
    const frames = framesOf(output, summary, more);
    const { wet } = frames(20);
    expect(wet.fullness[more.links.findIndex(({ id }) => id === 'PX')]).toBeNaN();
    expect(wet.flooding[more.nodes.findIndex(({ id }) => id === 'NEW')]).toBe(0);
    expect(frames(-3).full).toBe(frames(0).full);
    expect(frames(1e6).spilling).toBe(frames(output.periods - 1).spilling);
  });
});
