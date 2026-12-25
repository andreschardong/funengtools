// What SWMM checks of a rain gauge that something uses (gage_validate in gage.c). It passes over the others, so a gauge can
// stand in a model for years, and stop it on the day that a subcatchment or a unit hydrograph takes its rain. And what it
// makes of the rain of a gauge for a unit hydrograph, which it looks at once in every wet step (getRainfall in rdii.c).
import { key, numberOf, rowsOf } from '../../compare/model';
import type { Row } from '../../compare/model';
import { hoursRead } from '../../compare/rain';
import { modelOf, once } from './doc';
import type { Doc } from './doc';
import { clashOf } from './named';
import { optionText, usedGauges } from './objects';
import { leastStep, lengthSaid, lengthWord } from './tables';

const begins = (word: string | undefined, start: string): boolean => key(word ?? '').startsWith(start);
const FORMS = [['INTENSITY', 'intensities'], ['VOLUME', 'the rain of each interval'], ['CUMULATIVE', 'the rain so far']] as const;
const formOf = (row: Row): string => FORMS.find(([form]) => begins(row[1], form))?.[1] ?? '';
/** A length of time of the file in whole seconds, as SWMM rounds it. */
const secondsOf = (word: string | undefined): number | null => {
  const hours = hoursRead(word ?? '');
  return hours === null ? null : Math.floor(hours * 3600 + 0.5);
};
/** The same for a gauge that reads a file, where SWMM cuts a plain number of hours off to whole seconds. */
const secondsInFile = (word: string | undefined): number | null => {
  const hours = numberOf(word);
  return hours === null ? secondsOf(word) : Math.trunc(hours * 3600);
};

export interface GaugeStop {
  gauge: string;
  /** The time series that the gauge reads. */
  series: string;
  /** What of the gauge it is about: the form of its readings, its time series, or the time between its readings. */
  about: 'form' | 'series' | 'interval';
  /** What SWMM stops at, as a sentence. */
  says: string;
  /** Whether it is that the evaporation follows its series, which has a sentence of its own. */
  byEvaporation: boolean;
}
interface Checked {
  stops: readonly GaugeStop[];
  /** The step of the runoff in rain in seconds, which SWMM cuts to the shortest interval of the gauges with a time series (warning 01). */
  wetStep: number;
  /** The seconds between two readings of each gauge, by the key of its name, and the gauge whose line has them: the first one on its series, or on its station of a file. */
  apart: ReadonlyMap<string, { readonly gauge: string; readonly seconds: number }>;
}

const checked = (doc: Doc): Checked => {
  const model = modelOf(doc);
  return once(model, 'gauges:checked', () => {
    const used = usedGauges(model);
    const first = new Map<string, Row>();
    const stations = new Map<string, Row>();
    const stops: GaugeStop[] = [];
    const apart = new Map<string, { readonly gauge: string; readonly seconds: number }>();
    const stop = (gauge: string, series: string, about: GaugeStop['about'], says: string, byEvaporation = false): number => stops.push({ gauge, series, about, says, byEvaporation });
    let wetStep = secondsOf(optionText(model, 'WET_STEP')) ?? 300;
    for (const row of rowsOf(model, 'RAINGAGES')) {
      const [gauge, , interval, , source, series, station = ''] = row;
      const inFile = begins(source, 'FILE');
      if (inFile && !stations.has(station)) stations.set(station, row);
      if (gauge === undefined || !used.has(key(gauge))) continue;
      if (inFile) {
        // Of the gauges on one station the first has the interval for all of them, used or not (findGageInFile in rain.c).
        const [name, , word] = stations.get(station) as Row;
        const seconds = secondsInFile(word);
        if (seconds !== null && seconds > 0) apart.set(key(gauge), { gauge: name as string, seconds });
      }
      if (series === undefined || !begins(source, 'TIMESERIES')) continue;
      const other = first.get(key(series));
      if (other) {
        const own = apart.get(key(other[0] as string));
        if (own) apart.set(key(gauge), own);
        // It takes the rain of the gauge before it, and SWMM looks at nothing else of it.
        if (formOf(other) !== formOf(row)) stop(gauge, series, 'form', `${gauge} reads the time series ${series} as ${formOf(row)}, and ${other[0]} reads it as ${formOf(other)}. SWMM stops at that.`);
        continue;
      }
      first.set(key(series), row);
      const clash = clashOf(doc, 'rain', series);
      if (clash) stop(gauge, series, 'series', `The time series ${series} is the rain of ${gauge}, and ${clash.uses} as well. SWMM stops when the series of a rain gauge in use is anything else.`, clash.byEvaporation);
      const [step, least] = [secondsOf(interval), leastStep(model, series)];
      if (step === null || step <= 0) continue;
      if (least !== null && least > 0 && step > least) stop(gauge, series, 'interval', `${gauge} has ${lengthWord(step)} between its readings, and those of ${series} come ${lengthWord(least)} apart. SWMM stops when the time of the gauge is the longer one.`);
      wetStep = Math.min(wetStep, step);
      apart.set(key(gauge), { gauge, seconds: step });
    }
    return { stops, wetStep, apart };
  });
};

/** What SWMM stops at among the rain gauges that something uses. */
export const gaugeStops = (doc: Doc): readonly GaugeStop[] => checked(doc).stops;
/**
 * What a change would have SWMM stop at among the rain gauges and did not before, or nothing. With one gauge out of use SWMM
 * can stop for the same reason at the next gauge on its series, which is nothing new. One more gauge that it stops at is.
 */
export function newGaugeStop(before: Doc, after: Doc): string | null {
  const signOf = ({ series, about }: GaugeStop): string => `${about} ${key(series)}`;
  const had = gaugeStops(before);
  const left = new Map<string, number>();
  for (const stop of had) left.set(signOf(stop), (left.get(signOf(stop)) ?? 0) + 1);
  const known = new Set(had.map((stop) => `${signOf(stop)} ${key(stop.gauge)}`));
  const isKnown = (stop: GaugeStop): boolean => known.has(`${signOf(stop)} ${key(stop.gauge)}`);
  const now = gaugeStops(after);
  // Each stop has one of before to stand for it: those at the same gauge first, so that what is said is said of the new one.
  for (const stop of [...now.filter(isKnown), ...now.filter((one) => !isKnown(one))]) {
    const more = left.get(signOf(stop)) ?? 0;
    if (more === 0) return stop.says;
    left.set(signOf(stop), more - 1);
  }
  return null;
}
/** The step of the runoff in rain as SWMM has it in the end, in seconds. */
export const wetStepOf = (doc: Doc): number => checked(doc).wetStep;

/** Whether steps of one length fill another, or all but a fiftieth of it: 0.0833 hours are 299 seconds to SWMM, and were meant for 5 minutes. */
function fills(step: number, seconds: number): boolean {
  const steps = Math.round(seconds / step);
  return steps > 0 && Math.abs(seconds / (steps * step) - 1) <= 1 / 50;
}
/** The longest step up to another that fits a length of time, in whole minutes where one does. Nothing below ten seconds. */
function fittingStep(seconds: number, most: number): number | null {
  const isEven = (step: number): boolean => seconds % step === 0;
  for (const [whole, fits] of [[60, isEven], [60, (step: number) => fills(step, seconds)], [1, isEven]] as const) {
    for (let step = most - (most % whole); step >= 10; step -= whole) if (fits(step)) return step;
  }
  return null;
}
/**
 * What comes of the rain of a gauge for a unit hydrograph, where that is not the rain as it falls. SWMM looks at the gauge
 * once in every wet step and has what it finds for the whole of the step, so a reading counts for as long as it lasts only
 * where the steps go evenly into the time between two of them. It cuts the wet step to that time for a gauge with a time
 * series, and not for one that reads a file.
 *
 * One thing the page does not say. SWMM has the moment of a look in two ways, in parts of a day, and in a run that starts
 * at 8:00, for one, the last digit of the two can differ: it takes a reading twice then and leaves out the next.
 */
export function roughRain(doc: Doc, name: string): string | null {
  const { apart, wetStep } = checked(doc);
  const own = apart.get(key(name));
  if (!own || wetStep <= 0 || fills(wetStep, own.seconds)) return null;
  const { gauge, seconds } = own;
  const isCut = wetStep < (secondsOf(optionText(modelOf(doc), 'WET_STEP')) ?? 300);
  const better = fittingStep(seconds, wetStep);
  return `For a unit hydrograph SWMM looks at the rain of ${gauge} once in every ${lengthSaid(wetStep)}, ${isCut ? 'to which it cuts' : 'which is'} the runoff step in rain. By the line of ${gauge} its readings are ${lengthWord(seconds)} apart, so a reading ${
    seconds < wetStep ? 'is passed over or counts for longer' : 'counts for longer or for less'} than it lasts, by when it falls.${better === null ? '' : ` A step of ${lengthWord(better)} would fit.`}`;
}
