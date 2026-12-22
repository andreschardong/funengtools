// What the page says about one storm: the room it needs, and everything that follows from that.
import { HOLDINGS, deepestPuddle, footprintOf } from './kinds';
import type { Footprint, Kind } from './kinds';
import type { Need, Rain } from './need';
import { holeFor, minutesToEmpty } from './outlet';
import type { Room, Shape } from './storage';

/** The water at its highest. */
export interface Held {
  /** The rain that fills the room. */
  rain: Rain;
  room: Room;
  footprint: Footprint;
  /** Metres of water over the middle of the hole. */
  head: number;
  /** The round hole that lets out what may leave, in mm across. */
  hole: number;
  /** Minutes from the end of the rain until the water is gone. */
  empty: number;
}

export interface Answer {
  kind: Kind;
  shape: Shape;
  need: Need;
  /** Null when all of the water may leave at once. */
  held: Held | null;
}

export function answerFor(need: Need, kind: Kind, shape: Shape): Answer {
  if (!need.worst) return { kind, shape, need, held: null };
  const { rain, room: needed } = need.worst;
  const room = kind === 'lot' ? { ...needed, depth: deepestPuddle(needed.volume, shape.depth) } : needed;
  const head = room.depth + HOLDINGS[kind].below;
  return {
    kind,
    shape,
    need,
    held: {
      rain, room, footprint: footprintOf(kind, room), head, hole: holeFor(need.release, head), empty: minutesToEmpty(room, shape, need.release),
    },
  };
}
