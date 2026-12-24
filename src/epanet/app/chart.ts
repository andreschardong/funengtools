// What one part of the network does through the run: a strip for each number, each with its own units, on the same report
// times. Two numbers never share an axis. Where there is little height the strips stand side by side.
import { s } from '../../shared/dom';
import { timeText } from './words';

export type Tone = 'ink' | 'second' | 'water';
export interface Line {
  name: string;
  /** A value that is not a number is a time without one: the line stops there. */
  values: ArrayLike<number>;
  look: 'line' | 'area';
  tone: Tone;
}
export interface Strip {
  /** With its units: "Flow (L/s)". */
  title: string;
  lines: Line[];
  /** The axis starts near the lowest value and not at 0: for heights over the sea. */
  close?: boolean;
  /** A height to mark across the strip, such as the pressure that is enough. */
  level?: { value: number; label: string };
}
export interface Plot {
  strips: Strip[];
  periods: number;
  /** Seconds from the start of the run. */
  time: (period: number) => number;
  label: string;
  number: (value: number) => string;
}
export interface Drawn {
  svg: SVGSVGElement;
  /** The period under a place on the screen. */
  indexAt: (clientX: number) => number;
  /** Moves the line that follows the pointer; -1 takes it away. */
  point: (period: number) => void;
  /** Moves the dotted line of the time that the map shows; -1 takes it away. */
  mark: (period: number) => void;
}

const RIGHT = 12;
const AXIS = 26;
const TITLE = 22;
const GAP = 12;
/** A strip lower than this is a smudge, and one narrower than that has no room for its times. */
const LOW = 84;
const NARROW = 210;
const MINUTE = 60;
const HOUR = 60 * MINUTE;
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 240, 360, 720, 1440, 2880, 7200, 14_400, 43_200, 86_400, 172_800, 525_600].map((minutes) => minutes * MINUTE);

/** Round steps of 1, 2 or 5 that give about `count` lines. */
export function stepOf(span: number, count: number): number {
  const rough = span / count;
  const ten = 10 ** Math.floor(Math.log10(rough));
  return ([1, 2, 5].find((step) => step * ten >= rough * (1 - 1e-9)) ?? 10) * ten;
}

/** Round times that fit on the axis, as hours of the run. */
export function ticksOf(start: number, end: number, room: number): { time: number; label: string }[] {
  const span = Math.max(end - start, MINUTE);
  const step = STEPS.find((size) => span / size <= room) ?? STEPS.at(-1) as number;
  const ticks: { time: number; label: string }[] = [];
  for (let time = Math.ceil(start / step) * step; time <= end; time += step) ticks.push({ time, label: step >= HOUR && end >= 100 * HOUR ? String(time / HOUR) : timeText(time) });
  return ticks;
}

export function draw({ strips, periods, time, label, number }: Plot, width: number, height: number): Drawn {
  const count = Math.max(strips.length, 1);
  const beside = height / count < LOW + TITLE && width / count >= NARROW;
  const columns = beside ? count : 1;
  const rows = beside ? 1 : count;
  const wide = width / columns;
  const compact = height < 300 || beside;
  const left = compact ? 48 : 60;
  const inner = Math.max(wide - left - RIGHT, 10);
  const last = Math.max(periods - 1, 1);
  const xOf = (period: number): number => left + (period / last) * inner;
  const fix = (value: number): string => value.toFixed(1);
  const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, width, height, role: 'img', 'aria-label': label, tabindex: 0 });
  const each = Math.max((height - AXIS - rows * TITLE - (rows - 1) * GAP) / rows, 40);

  // With more periods than pixels, each pixel shows the lowest and the highest of its periods, so that no peak is lost.
  const perPixel = Math.max(1, Math.floor(periods / inner));
  const pathOf = (values: ArrayLike<number>, x: (period: number) => number, y: (value: number) => number): string => {
    let d = '';
    let pen = false;
    const put = (i: number): void => {
      d += `${pen ? 'L' : 'M'}${fix(x(i))} ${fix(y(values[i] as number))}`;
      pen = true;
    };
    for (let i = 0; i < periods; i += perPixel) {
      let [min, max] = [-1, -1];
      for (let j = i; j < Math.min(i + perPixel, periods); j += 1) {
        if (Number.isNaN(values[j] as number)) continue;
        if (min < 0 || (values[j] as number) < (values[min] as number)) min = j;
        if (max < 0 || (values[j] as number) > (values[max] as number)) max = j;
      }
      if (min < 0) {
        pen = false;
        continue;
      }
      put(Math.min(min, max));
      if (min !== max) put(Math.max(min, max));
    }
    return d;
  };

  const dots: { circle: SVGCircleElement; values: ArrayLike<number>; x: (period: number) => number; y: (value: number) => number }[] = [];
  const boxes: { x: (period: number) => number; top: number; bottom: number }[] = [];
  const [start, end] = [time(0), time(periods - 1)];
  strips.forEach((strip, at) => {
    const side = beside ? at * wide : 0;
    const right = side + wide - RIGHT;
    const top = 4 + (beside ? 0 : at * (TITLE + each + GAP));
    const boxTop = top + TITLE;
    const bottom = boxTop + each;
    const x = (period: number): number => side + xOf(period);

    let [low, high] = [strip.close ? Infinity : 0, strip.close ? -Infinity : 0];
    for (const { values } of strip.lines) {
      for (let i = 0; i < periods; i += 1) {
        const value = values[i] as number;
        if (value < low) low = value;
        if (value > high) high = value;
      }
    }
    if (strip.level) [low, high] = [Math.min(low, strip.level.value), Math.max(high, strip.level.value)];
    if (!Number.isFinite(low) || !Number.isFinite(high)) [low, high] = [0, 1];
    // A line that does not move still needs an axis with two ends.
    if (high - low < Math.max(Math.abs(high), Math.abs(low)) * 1e-4 || high === low) [low, high] = strip.close ? [low - 1, high + 1] : [Math.min(low, 0), high > 0 ? high : low < 0 ? 0 : 1];
    const step = stepOf(high - low, compact || each < 90 ? 2 : 4);
    const [floor, ceiling] = [Math.floor(low / step + 1e-9) * step, Math.ceil(high / step - 1e-9) * step];
    const y = (value: number): number => bottom - ((value - floor) / (ceiling - floor)) * each;

    svg.append(s('text', { class: 'axis-title', x: fix(side + left), y: top + 14 }, strip.title));
    const count = Math.round((ceiling - floor) / step);
    for (let line = 0; line <= count; line += 1) {
      const value = Number((floor + line * step).toPrecision(12));
      svg.append(
        s('path', { class: line === 0 || value === 0 ? 'grid is-base' : 'grid', d: `M${fix(side + left)} ${fix(y(value))}H${fix(right)}` }),
        s('text', { x: fix(side + left - 8), y: fix(y(value) + 5), 'text-anchor': 'end' }, number(value)),
      );
    }
    for (const { values, look, tone } of strip.lines) {
      const d = pathOf(values, x, y);
      const base = fix(y(Math.min(Math.max(0, floor), ceiling)));
      if (look === 'area') svg.append(s('path', { class: `area is-${tone}`, d: `${d}L${fix(x(periods - 1))} ${base}L${fix(x(0))} ${base}z` }));
      svg.append(s('path', { class: `line is-${tone}`, d }));
      dots.push({ circle: s('circle', { class: `dot is-${tone}`, r: 0 }), values, x, y });
    }
    if (strip.level) {
      const place = y(strip.level.value);
      svg.append(
        s('path', { class: 'level', d: `M${fix(side + left)} ${fix(place)}H${fix(right)}` }),
        s('text', { class: 'level-name', x: fix(right - 4), y: fix(place - 5 < boxTop + 8 ? place + 15 : place - 5), 'text-anchor': 'end' }, strip.level.label),
      );
    }
    boxes.push({ x, top: boxTop, bottom });
    if (!beside && at < rows - 1) return;
    for (const tick of ticksOf(start, end, Math.max(Math.floor(inner / (beside ? 58 : 76)), 2))) {
      const across = side + left + ((tick.time - start) / Math.max(end - start, 1)) * inner;
      // The last label would run off the paper, or into the axis of the next strip.
      const late = across > right - 10;
      svg.append(s('path', { class: 'grid is-time', d: `M${fix(across)} ${fix(bottom)}v5` }), s('text', { x: fix(late ? right + 4 : across), y: fix(bottom + 20), 'text-anchor': late ? 'end' : 'middle' }, tick.label));
    }
  });
  const moment = s('path', { class: 'moment', d: '' });
  const cursor = s('path', { class: 'cursor', d: '' });
  svg.append(moment, cursor, ...dots.map(({ circle }) => circle));
  /** A line across every strip at one time. */
  const across = (period: number): string => (period < 0 || period >= periods ? '' : boxes.map(({ x, top, bottom }) => `M${fix(x(period))} ${fix(top)}V${fix(bottom)}`).join(''));

  return {
    svg,
    indexAt: (clientX) => {
      const box = svg.getBoundingClientRect();
      const x = ((clientX - box.left) / Math.max(box.width, 1)) * width;
      const side = beside ? Math.min(Math.max(Math.floor(x / wide), 0), columns - 1) * wide : 0;
      return Math.min(Math.max(Math.round(((x - side - left) / inner) * last), 0), periods - 1);
    },
    mark: (period) => moment.setAttribute('d', across(period)),
    point: (period) => {
      cursor.setAttribute('d', across(period));
      for (const { circle, values, x, y } of dots) {
        const there = period >= 0 && !Number.isNaN(values[period] as number);
        circle.setAttribute('r', there ? '4.5' : '0');
        if (!there) continue;
        circle.setAttribute('cx', fix(x(period)));
        circle.setAttribute('cy', fix(y(values[period] as number)));
      }
    },
  };
}
