// What a storm does to a street: the pipe takes what it can carry, and the rest stays on top.
import { capacity } from '../shared/manning';
import type { Pipe } from '../shared/manning';
import type { Peak } from '../shared/runoff';
import { waterFor } from './street';
import type { Water } from './street';

/** Manning's n of new concrete or plastic pipe. */
export const PIPE_ROUGHNESS = 0.013;

/** Minutes that rain takes to reach the catch basins of a local street: what Toronto designs its storm sewers with. */
export const INLET_MINUTES = 10;

export interface Outcome {
  /** L/s through the pipe. */
  piped: number;
  /** L/s along the curbs. */
  street: number;
  /** The water on the street, or null when it is deeper than the page goes. */
  water: Water | null;
}

/** What becomes of a flow in L/s. `open` is the share of the catch basins that is not blocked, from 0 to 1. */
export function outcomeOf(flow: number, pipe: Pipe, open = 1): Outcome {
  const most = capacity(pipe) * open;
  // A pipe that was picked because it carries this flow has to come out dry, whatever the rounding.
  const street = flow > most * (1 + 1e-9) ? flow - most : 0;
  return { piped: flow - street, street, water: waterFor(street, pipe.slope) };
}

/** A storm on the page: its flow, and what becomes of it. */
export interface StormOutcome extends Outcome {
  peak: Peak;
}

export const outcomesOf = (peaks: readonly Peak[], pipe: Pipe): StormOutcome[] => peaks.map((peak) => ({ peak, ...outcomeOf(peak.flow, pipe) }));
