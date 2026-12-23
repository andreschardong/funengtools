// Asks ECCC's public service for the data of a station, a year at a time and no more than two years at once.
import type { Step } from './stations';

const API = 'https://api.weather.gc.ca/collections';
/** The most rows that ECCC sends at once. */
const MOST = 10_000;
const AT_ONCE = 2;
/** Its server says "try again later" now and then, and a moment later it answers. */
const PAUSES = [1500, 4000, 10_000];

export type Raw = Readonly<Record<string, string | number | null>>;

export interface Period {
  /** Days as "2024-07-16". Both are part of the period. */
  from: string;
  to: string;
}

const DAY = 86_400_000;
export const dayAfter = (day: string): string => new Date(Date.parse(day) + DAY).toISOString().slice(0, 10);

/** Pieces of a period that each fit in one answer. */
export function piecesOf({ from, to }: Period, step: Step): Period[] {
  const years = step === 'hour' ? 1 : 20;
  const pieces: Period[] = [];
  for (let start = from; start <= to;) {
    const end = `${Number(start.slice(0, 4)) + years - 1}-12-31`;
    pieces.push({ from: start, to: end < to ? end : to });
    start = dayAfter(end);
  }
  return pieces;
}

const FIELDS: Record<Step, readonly string[]> = {
  hour: ['LOCAL_DATE', 'UTC_DATE', 'PRECIP_AMOUNT', 'PRECIP_AMOUNT_FLAG', 'TEMP', 'TEMP_FLAG', 'DEW_POINT_TEMP', 'RELATIVE_HUMIDITY', 'WIND_SPEED', 'WIND_DIRECTION', 'STATION_PRESSURE'],
  day: ['LOCAL_DATE', 'TOTAL_PRECIPITATION', 'TOTAL_PRECIPITATION_FLAG', 'TOTAL_RAIN', 'TOTAL_RAIN_FLAG', 'TOTAL_SNOW', 'TOTAL_SNOW_FLAG', 'SNOW_ON_GROUND', 'MAX_TEMPERATURE', 'MAX_TEMPERATURE_FLAG', 'MIN_TEMPERATURE', 'MIN_TEMPERATURE_FLAG', 'MEAN_TEMPERATURE'],
};

export function addressOf(station: string, step: Step, { from, to }: Period, offset = 0): string {
  // ECCC stamps an hour at its end, so the last hour of a day has the stamp 00:00 of the next.
  const range = step === 'hour' ? `${from} 01:00:00/${dayAfter(to)} 00:00:00` : `${from}/${to}`;
  const query = new URLSearchParams({
    f: 'json', skipGeometry: 'true', sortby: 'LOCAL_DATE', limit: String(MOST), CLIMATE_IDENTIFIER: station, datetime: range, properties: FIELDS[step].join(','),
  });
  if (offset) query.set('offset', String(offset));
  return `${API}/climate-${step === 'hour' ? 'hourly' : 'daily'}/items?${query}`;
}

const wait = (ms: number, signal: AbortSignal): Promise<void> => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal.addEventListener('abort', () => {
    clearTimeout(timer);
    reject(signal.reason as Error);
  }, { once: true });
});

interface Answer {
  numberMatched: number;
  features: readonly { properties: Raw }[];
}

async function ask(address: string, signal: AbortSignal): Promise<Answer> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const response = await fetch(address, { signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]) });
      if (!response.ok) throw new Error(`ECCC answered ${response.status}`);
      return await response.json() as Answer;
    } catch (error) {
      const pause = PAUSES[attempt];
      if (signal.aborted || pause === undefined) throw error;
      await wait(pause, signal);
    }
  }
}

export async function fetchRows(station: string, step: Step, period: Period, { signal, onProgress }: { signal: AbortSignal; onProgress: (done: number, all: number) => void }): Promise<Raw[]> {
  const pieces = piecesOf(period, step);
  const answers: Raw[][] = pieces.map(() => []);
  let next = 0;
  let done = 0;
  const work = async (): Promise<void> => {
    while (next < pieces.length) {
      const index = next;
      next += 1;
      const rows = answers[index] as Raw[];
      for (let matched = Infinity; rows.length < matched;) {
        const answer = await ask(addressOf(station, step, pieces[index] as Period, rows.length), signal);
        matched = answer.features.length ? answer.numberMatched : 0;
        rows.push(...answer.features.map(({ properties }) => properties));
      }
      done += 1;
      onProgress(done, pieces.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, pieces.length) }, work));
  return answers.flat();
}
