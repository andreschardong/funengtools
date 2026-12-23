// The run of pipes of a profile, on a model that EPA's own SWMM 5.2.4 ran: fixtures/pond.inp and its results.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { key, parseModel } from '../../compare/model';
import { readOutput } from '../results/read';
import { summarize } from '../results/summary';
import { below, fullest, inPipe, routeOf, through, wayDown, webOf } from './route';
import type { Edge } from './route';

const bytesOf = (name: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(new URL(`../engine/fixtures/${name}`, import.meta.url)));
const text = new TextDecoder().decode(bytesOf('pond.inp'));
const model = parseModel(text);
const output = readOutput(bytesOf('pond.out').buffer);
const web = webOf(model, output);
const peaks = new Map(summarize(output).links.map(({ id, flow }) => [key(id), Math.abs(flow.value)]));
const weight = ({ id }: Edge): number => peaks.get(key(id)) ?? 0;
const J2 = key('Fossé_2');

describe('what joins what', () => {
  it('knows every link of the model by the nodes at its ends', () => {
    expect([...web.down.entries()].map(([from, edges]) => [from, edges.map(({ id, kind, to }) => `${id} ${kind} ${to}`)])).toEqual([
      ['J1', [`P1 conduit ${J2}`]],
      [J2, ['P2 conduit POND']],
      ['J3', ['P3 conduit CREEK']],
      ['POND', ['O1 orifice J3', 'W1 weir J3']],
    ]);
    expect(web.up.get('J3')?.map(({ id }) => id)).toEqual(['O1', 'W1']);
  });

  it('leaves out a link that the results do not have', () => {
    const fewer = { ...output, links: output.links.filter(({ id }) => id !== 'P2') };
    expect(webOf(model, fewer).down.has(J2)).toBe(false);
  });

  it('lists what is downstream of a node, the nearest first', () => {
    const reached = below(web, J2);
    expect([...reached.keys()]).toEqual(['POND', 'J3', 'CREEK']);
    expect(wayDown(reached, J2, 'CREEK')?.map(({ id }) => id)).toEqual(['P2', 'O1', 'P3']);
    expect(wayDown(reached, J2, 'POND')?.map(({ id }) => id)).toEqual(['P2']);
    // Water does not run up.
    expect(wayDown(reached, J2, 'J1')).toBeNull();
    expect(below(web, 'CREEK').size).toBe(0);
  });
});

describe('the run through a node', () => {
  it('starts at the far end above it and follows the most water down to the outfall', () => {
    const { from, edges } = through(web, 'POND', output, weight);
    expect(from).toBe('J1');
    // The orifice carries more at its peak than the weir, which this storm never reaches.
    expect(edges.map(({ id }) => id)).toEqual(['P1', 'P2', 'O1', 'P3']);
    expect(through(web, 'POND', output, ({ id }) => (id === 'W1' ? 1 : 0)).edges.map(({ id }) => id)).toEqual(['P1', 'P2', 'W1', 'P3']);
    expect(through(web, 'CREEK', output, weight)).toMatchObject({ from: 'J1' });
    expect(through(web, 'J1', output, weight).edges).toHaveLength(4);
  });

  it('goes through a link that is asked for, whatever it carries', () => {
    const weir = web.down.get('POND')?.find(({ id }) => id === 'W1') as Edge;
    expect(through(web, weir, output, weight)).toMatchObject({ from: 'J1', edges: [{ id: 'P1' }, { id: 'P2' }, { id: 'W1' }, { id: 'P3' }] });
  });

  it('follows a trunk of thousands of pipes', () => {
    const count = 6000;
    const long = parseModel(`[CONDUITS]\n${Array.from({ length: count }, (_, i) => `C${i} N${i} N${i + 1} 50 0.013 0 0`).join('\n')}`);
    const results = { ...output, nodes: Array.from({ length: count + 1 }, (_, i) => ({ id: `N${i}`, type: 'junction' as const, invert: count - i, maxDepth: 2 })), links: Array.from({ length: count }, (_, i) => ({ id: `C${i}`, type: 'conduit' as const, inOffset: 0, outOffset: 0, maxDepth: 0.5, length: 50 })) };
    const trunk = webOf(long, results);
    const run = through(trunk, `N${count / 2}`, results, () => 1);
    expect(run.from).toBe('N0');
    expect(run.edges).toHaveLength(count);
    expect(below(trunk, 'N0').size).toBe(count);
    expect(wayDown(below(trunk, 'N0'), 'N0', `N${count}`)).toHaveLength(count);
  });

  it('ends where a loop would start again', () => {
    const loop = parseModel(text.replace(/^P3 +J3 +Creek/m, 'P3        J3       J1   '));
    // All the way round, and not a second time.
    const around = through(webOf(loop, output), 'J1', output, weight);
    expect(around.from).toBe(J2);
    expect(around.edges.map(({ id }) => id)).toEqual(['P2', 'O1', 'P3']);
  });
});

describe('how high everything is along a run', () => {
  const { from, edges } = through(web, 'POND', output, weight);
  const route = routeOf(model, output, web, from, edges);

  it('puts the nodes at the lengths of the pipes, and gives what is not a pipe a short step', () => {
    expect(route?.stops.map(({ id, at }) => [id, Number(at.toFixed(2))])).toEqual([['J1', 0], ['Fossé_2', 60], ['Pond', 105], ['J3', 110.25], ['Creek', 180.25]]);
    expect(route?.length).toBeCloseTo(180.25, 6);
  });

  it('has the ground at the top of each node and the pipes at their offsets', () => {
    // The results file keeps seven digits of a number.
    expect(route?.stops.map(({ invert, ground }) => [Number(invert.toFixed(3)), Number(ground.toFixed(3))])).toEqual([[101, 103], [100.6, 102.4], [99.4, 101.2], [98.9, 101.1], [98.2, 98.65]]);
    expect(route?.reaches.map(({ id, kind, inInvert, outInvert, height }) => [id, kind, Number(inInvert.toFixed(3)), Number(outInvert.toFixed(3)), Number(height.toFixed(3))])).toEqual([
      ['P1', 'conduit', 101, 100.6, 0.45],
      ['P2', 'conduit', 100.6, 99.6, 0.525],
      ['O1', 'orifice', 99.4, 98.9, 0],
      ['P3', 'conduit', 98.9, 98.2, 0.45],
    ]);
    expect(route?.low).toBeCloseTo(98.2, 4);
    expect(route?.high).toBeCloseTo(103, 4);
  });

  it('reads offsets as heights above the sea when the model says so', () => {
    const lifted = parseModel(text.replace('[OPTIONS]', '[OPTIONS]\nLINK_OFFSETS ELEVATION').replace(/^(P2 .*0\.013 +)0 +0\.2/m, '$1100.9  *'));
    const web2 = webOf(lifted, output);
    const run = through(web2, 'POND', output, weight);
    const pipe = routeOf(lifted, output, web2, run.from, run.edges)?.reaches[1];
    expect(pipe?.inInvert).toBe(100.9);
    // A star is the bottom of the node.
    expect(pipe?.outInvert).toBeCloseTo(99.4, 4);
  });

  it('starts a weir at its crest', () => {
    const over = through(web, 'POND', output, ({ id }) => (id === 'W1' ? 1 : 0));
    const weir = routeOf(model, output, web, over.from, over.edges)?.reaches[2];
    expect(weir).toMatchObject({ id: 'W1', kind: 'weir', height: 0 });
    expect(weir?.inInvert).toBeCloseTo(99.4 + 1.3, 4);
    expect(weir?.outInvert).toBeCloseTo(98.9, 4);
  });

  it('is nothing when the links do not follow each other', () => {
    expect(routeOf(model, output, web, 'J1', [...edges].reverse())).toBeNull();
    expect(routeOf(model, output, web, 'J1', [])).toBeNull();
    expect(routeOf(model, output, web, 'NOWHERE', edges)).toBeNull();
  });

  it('finds the time with the most water in the run', () => {
    if (!route) throw new Error('no route');
    const when = fullest(output, route);
    const held = (period: number): number => route.stops.reduce((sum, { node }) => sum + output.value('node', node, 'depth', period), 0);
    for (let period = 0; period < output.periods; period += 1) expect(held(period)).toBeLessThanOrEqual(held(when));
    expect(held(when)).toBeGreaterThan(0);
  });
});

describe('the water in a pipe', () => {
  const pipe = { id: 'P', link: 0, kind: 'conduit' as const, run: 50, inInvert: 10, outInvert: 9, height: 0.5 };

  it('is at the head of each end while the pipe is not full', () => {
    expect(inPipe(pipe, 10.2, 9.3)).toEqual({ up: 10.2, down: 9.3 });
  });

  it('stops at the top of a pipe under pressure, and at its bottom when the node is lower', () => {
    expect(inPipe(pipe, 11.4, 9.9)).toEqual({ up: 10.5, down: 9.5 });
    expect(inPipe(pipe, 9.7, 8.8)).toEqual({ up: 10, down: 9 });
  });
});
