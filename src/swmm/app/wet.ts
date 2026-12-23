// The water of one report time, for the map: how full each pipe is and what comes out of each node.
import { key } from '../../compare/model';
import type { Output } from '../results/read';
import type { Summary } from '../results/summary';
import type { Network } from './network';

/** The water of one report time, in the order of the links and of the nodes of the network that is drawn. */
export interface Wet {
  /** The share of each pipe that is filled, from 0 to 1. Not a number for what is not a pipe, or has no results. */
  fullness: ArrayLike<number>;
  /** What comes out of each node. */
  flooding: ArrayLike<number>;
  /** The most that comes out of any node at any time: the size of the largest puddle. */
  most: number;
}
export interface Frame {
  wet: Wet;
  /** Of everything that the results have, on the map or not: the nodes that water comes out of, the pipes that are full, and the pipes. */
  spilling: number;
  full: number;
  pipes: number;
}
/** The water of any report time. The arrays of a frame are used again for the next one. */
export type Frames = (period: number) => Frame;

/** A pipe with this share of it filled is full, as in the summary of a run. */
export const FULL = 0.999;

export function framesOf(output: Output, summary: Summary, network: Network): Frames {
  const nodeOf = new Map(output.nodes.map(({ id }, i) => [key(id), i]));
  const linkOf = new Map(output.links.map(({ id }, i) => [key(id), i]));
  // Where the two numbers are in a record of the file: of everything, and of what is drawn.
  const spills = Int32Array.from(output.nodes, (_, i) => output.column('node', i, 'flooding'));
  const pipes = Int32Array.from(output.links.flatMap(({ type }, i) => (type === 'conduit' ? [output.column('link', i, 'capacity')] : [])));
  const drawnNodes = Int32Array.from(network.nodes, ({ id }) => {
    const index = nodeOf.get(key(id));
    return index === undefined ? -1 : spills[index] as number;
  });
  const drawnLinks = Int32Array.from(network.links, ({ id }) => {
    const index = linkOf.get(key(id));
    return index === undefined || output.links[index]?.type !== 'conduit' ? -1 : output.column('link', index, 'capacity');
  });
  const record = new Float32Array(output.recordLength);
  const fullness = new Float32Array(drawnLinks.length);
  const flooding = new Float32Array(drawnNodes.length);
  const most = summary.nodes.reduce((largest, node) => Math.max(largest, node.flooding.value), 0);
  return (period) => {
    output.record(Math.min(Math.max(period, 0), output.periods - 1), record);
    let [spilling, full] = [0, 0];
    for (const column of spills) if ((record[column] as number) > 0) spilling += 1;
    for (const column of pipes) if ((record[column] as number) >= FULL) full += 1;
    drawnLinks.forEach((column, i) => { fullness[i] = column < 0 ? NaN : record[column] as number; });
    drawnNodes.forEach((column, i) => { flooding[i] = column < 0 ? 0 : record[column] as number; });
    return { wet: { fullness, flooding, most }, spilling, full, pipes: pipes.length };
  };
}
