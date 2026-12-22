// The rounds of the quiz: which one is on today, and the storms in it.
import { curveFor } from '../shared/idf';
import type { DepthCurve } from '../shared/idf';
import { classOf, periodOf } from '../shared/rarity';
import type { Period } from '../shared/rarity';
import type { Station } from '../shared/stations';

/** A storm as scripts/build-quiz.mjs writes it: ECCC climate ID, year, minutes, mm. */
export type StormRow = readonly [station: string, year: number, minutes: number, depth: number];

export interface PastStorm {
  station: Station;
  year: number;
  minutes: number;
  depth: number;
  curve: DepthCurve;
  period: Period;
  /** Which of the rarity classes is the right answer. */
  rarity: number;
}

export function stormsOf(rows: readonly StormRow[], stations: ReadonlyMap<string, Station>): PastStorm[] {
  return rows.map(([id, year, minutes, depth]) => {
    const station = stations.get(id);
    const curve = station && curveFor(station.fits, minutes);
    if (!curve) throw new Error(`The quiz asks for ${minutes} minutes at ${id}, which has no data for it.`);
    const period = periodOf(curve, depth);
    return { station, year, minutes, depth, curve, period, rarity: classOf(period) };
  });
}

const DAY = 86_400_000;
/** The day of round 1. */
const FIRST_DAY = Date.UTC(2026, 11, 22);

/** The round for a day in the visitor's own calendar, from 1 to `count`. After the last one they start again. */
export function roundOn(date: Date, count: number): number {
  const days = (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - FIRST_DAY) / DAY;
  return (((days % count) + count) % count) + 1;
}

/** The round that an address asks for, or null. */
export function readRound(search: string, count: number): number | null {
  const text = new URLSearchParams(search).get('round') ?? '';
  const round = /^\d{1,4}$/.test(text) ? Number(text) : 0;
  return round >= 1 && round <= count ? round : null;
}

/** A round to go on with: any that is not done yet, or any other one when all are. */
export function anotherRound(done: ReadonlySet<number>, current: number, count: number, random: () => number = Math.random): number {
  const others = Array.from({ length: count }, (_, i) => i + 1).filter((round) => round !== current);
  const open = others.filter((round) => !done.has(round));
  const from = open.length > 0 ? open : others;
  return from[Math.floor(random() * from.length)] as number;
}
