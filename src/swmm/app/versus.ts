// What the page says about two runs of a model: the version that was kept, and the one on the map.
import type { Difference } from '../../compare/diff';
import { key } from '../../compare/model';
import type { Model } from '../../compare/model';
import type { Kind as PartKind } from '../../compare/parts';
import { count, list, percentText, valueText } from '../../compare/words';
import { digits, numeral } from '../../shared/numbers';
import type { Family } from '../edit/objects';
import type { Change, Comparison, Flag, FlagType } from '../results/compare';
import type { Output } from '../results/read';

/** The units of a run, as the page writes them. */
export interface Units { flow: string; depth: string; volume: string; rain: string; speed: string }

/** With a real minus sign, and never a minus before a zero. */
export const signed = (value: number, decimals: number): string => numeral(Math.abs(value), decimals).replace(/^(?=.*[1-9])/, value < 0 ? '−' : '');
export function span(hours: number): string {
  const minutes = hours * 60;
  if (minutes < 1) return 'under a minute';
  return minutes < 90 ? `${numeral(minutes, 0)} min` : `${numeral(hours, 1)} h`;
}

type Measured = Pick<Change, 'measure'>;
const unitOf = ({ measure }: Measured, unit: Units): string => (
  measure === 'flow' ? unit.flow : measure === 'volume' ? unit.volume : measure === 'length' ? unit.depth : measure === 'velocity' ? unit.speed : measure === 'rain' ? unit.rain : ''
);

/** One value of a comparison, with its unit. */
export function valueOf(change: Measured, value: number, unit: Units): string {
  if (change.measure === 'ratio') return `${numeral(value * 100, 0)}%`;
  if (change.measure === 'percent') return `${signed(value, 1)}%`;
  if (change.measure === 'hours') return value > 0 ? span(value) : 'never';
  const name = unitOf(change, unit);
  return value === 0 ? `0${name && ` ${name}`}` : `${digits(value, 3)}${name && ` ${name}`}`;
}

const FLAG_WORDS: Partial<Record<FlagType, string>> = {
  'newly-flooded': 'floods now', 'no-longer-flooded': 'no longer floods', 'newly-surcharged-link': 'runs full now', 'no-longer-surcharged-link': 'no longer full',
  'newly-surcharged-node': 'surcharged now', 'no-longer-surcharged-node': 'no longer surcharged',
};

/** How far a value moved, in the fewest words that say it. */
export function moveOf(change: Change, flag: FlagType | null, unit: Units): string {
  const words = flag && FLAG_WORDS[flag];
  if (words) return words;
  // Under the line that tells a change from noise. The two numbers can still read differently.
  if (!change.changed) return valueOf(change, change.before, unit) === valueOf(change, change.after, unit) ? 'same' : 'about the same';
  const up = change.difference > 0;
  // A share that goes from 80% to 95% is up 15 points. "Up 19%" would be read as 99%.
  if (change.measure === 'ratio' || change.measure === 'percent') {
    const points = Math.abs(change.difference) * (change.measure === 'ratio' ? 100 : 1);
    return `${up ? '+' : '−'}${numeral(points, points < 10 ? 1 : 0)} ${points === 1 ? 'point' : 'points'}`;
  }
  if (change.percent !== null) return percentText(change.percent);
  return `${up ? '+' : '−'}${valueOf(change, Math.abs(change.difference), unit)}`;
}

const share = ({ before, after }: { before: number; after: number }): string => {
  const percent = (Math.abs(after - before) / Math.abs(before)) * 100;
  return `${numeral(percent, percent < 10 ? 1 : 0)}%`;
};

/** What the change did, in one sentence without its full stop. Null when no number moved far enough to count. */
export function headlineOf(found: Comparison, unit: Units): string | null {
  const of = (type: FlagType): Flag[] => found.flags.filter((flag) => flag.type === type);
  const parts: string[] = [];
  const tell = (flags: readonly Flag[], one: (id: string) => string, many: (number: number) => string): void => {
    if (flags.length === 1) parts.push(one((flags[0] as Flag).id));
    else if (flags.length > 1) parts.push(many(flags.length));
  };
  tell(of('no-longer-flooded'), (id) => `${id} no longer floods`, (n) => `${numeral(n, 0)} nodes no longer flood`);
  tell(of('newly-flooded'), (id) => `${id} floods now`, (n) => `${numeral(n, 0)} nodes flood that did not`);
  // A larger pipe often only moves the water to the next manhole. The total says whether it helped.
  const floods = found.objects.flatMap(({ changes }) => changes.filter((change) => change.key === 'floodVolume'));
  const [before, after] = [floods.reduce((sum, change) => sum + change.before, 0), floods.reduce((sum, change) => sum + change.after, 0)];
  if (before > 0 && after > 0 && Math.abs(after - before) > 0.01 * before) parts.push(`${share({ before, after })} ${after < before ? 'less' : 'more'} water comes out in all`);
  tell(of('no-longer-surcharged-link'), (id) => `${id} no longer runs full`, (n) => `${numeral(n, 0)} pipes no longer run full`);
  tell(of('newly-surcharged-link'), (id) => `${id} runs full now`, (n) => `${numeral(n, 0)} pipes run full that did not`);

  const peaks = of('outfall-peak');
  if (peaks.length > 2) parts.push(`the peak changed at ${numeral(peaks.length, 0)} outfalls`);
  else {
    for (const flag of peaks) {
      parts.push(flag.before === 0 ? `${flag.id} now peaks at ${digits(flag.after, 3)} ${unit.flow}` : `the peak at ${flag.id} is ${flag.after > flag.before ? 'up' : 'down'} ${share(flag)}`);
    }
  }
  // An outfall whose peak held and whose volume did not.
  const volumes = of('outfall-volume').filter(({ id }) => !peaks.some((peak) => key(peak.id) === key(id)));
  if (volumes.length > 2) parts.push(`${numeral(volumes.length, 0)} outfalls take another volume`);
  else for (const flag of volumes) if (flag.before !== 0) parts.push(`${flag.id} takes ${share(flag)} ${flag.after > flag.before ? 'more' : 'less'} water`);

  if (parts.length) return list(parts);
  const moved = found.objects.filter(({ changed }) => changed).length;
  return moved ? `no flood or full pipe came or went, but ${count(moved, 'part')} changed by more than 1%` : null;
}

const FAMILY: Partial<Record<PartKind, Family>> = {
  Conduit: 'link', Pump: 'link', Orifice: 'link', Weir: 'link', Outlet: 'link', Junction: 'node', Outfall: 'node', Storage: 'node', Divider: 'node',
  Subcatchment: 'subcatchment', 'Rain gauge': 'gage',
};
/** Where a part of the model is on the map, when it is anywhere on it. */
export const familyOfPart = (kind: PartKind): Family | null => FAMILY[kind] ?? null;
/** The page calls a conduit a pipe. */
export const partName = (kind: PartKind): string => (kind === 'Conduit' ? 'Pipe' : kind);

/** What became of one part of the model: its first few changes, or that it came or went. */
export function differenceText({ how, was, changes }: Difference, model: Model, most = 3): string {
  if (how === 'added') return 'new';
  if (how === 'removed') return 'gone';
  if (how === 'renamed') return `was ${was}`;
  const told = changes.slice(0, most).map(({ label, before, after, unit, percent }) => {
    const moved = percentText(percent);
    return `${label}: ${valueText(before, unit, model)} → ${valueText(after, unit, model)}${moved && ` (${moved})`}`;
  });
  return `${told.join('; ')}${changes.length > most ? `; and ${count(changes.length - most, 'more change')}` : ''}`;
}

/**
 * Puts a series of the version before on the report times of the run that is shown. Null when the two do not report at
 * the same times: a line drawn then would be a line of something else.
 */
export function alignerOf(now: Output, was: Output): ((values: ArrayLike<number>) => Float64Array) | null {
  if (now.reportStep !== was.reportStep || now.periods === 0 || was.periods === 0) return null;
  const ahead = (now.time(0) - was.time(0)) / (now.reportStep * 1000);
  if (!Number.isInteger(ahead) || ahead >= was.periods || -ahead >= now.periods) return null;
  return (values) => {
    const placed = new Float64Array(now.periods).fill(NaN);
    for (let period = Math.max(0, -ahead); period < now.periods && period + ahead < was.periods; period += 1) placed[period] = values[period + ahead] as number;
    return placed;
  };
}
