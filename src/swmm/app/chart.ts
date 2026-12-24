// What one part of the model does through the run: strips one above the other, each with its own units, on one row of
// report times. Two measures never share an axis.
import { s } from '../../shared/dom';
import type { Span } from './span';

/** The three of one part, and the eight that tell several parts apart. */
export type Tone = 'ink' | 'second' | 'water' | `s${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`;
export interface Line {
  name: string;
  /** A value that is not a number is a time without one: the line stops there. */
  values: ArrayLike<number>;
  /** Dashes are for the version that this one is compared with. */
  look: 'line' | 'area' | 'bars' | 'dashes';
  tone: Tone;
  /** What `raise` knows the line by. */
  mark?: string;
}
/** Values that were measured, at their own times: dots beside the lines. */
export interface Points {
  name: string;
  /** On the clock of `Plot.time`, rising. */
  times: ArrayLike<number>;
  values: ArrayLike<number>;
}
export interface Strip {
  /** With its units: "Flow (L/s)". */
  title: string;
  lines: Line[];
  points?: Points[];
  /** Rain hangs from the top. */
  hanging?: boolean;
  /** A height to mark across the strip, such as the rim of a manhole. */
  level?: { value: number; label: string };
}
export interface Plot {
  strips: Strip[];
  periods: number;
  /** When a period ends, as milliseconds of a UTC clock that reads the model's own time. */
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
  /** Moves the dotted line of the time that the other pictures show; -1 takes it away. */
  mark: (period: number) => void;
  /** Makes the line with this mark stand out from the others, so that it is found without its colour; null puts all back. */
  raise: (mark: string | null) => void;
  /** Shades the stretch between two periods, as a drag across the chart takes it; -1 takes the shade away. */
  band: (from: number, to: number) => void;
}

const RIGHT = 12;
const AXIS = 26;
const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const STEPS = [...[1, 2, 5, 10, 15, 30].map((short) => short * 1000), ...[1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 7200, 14_400, 43_200, 86_400, 172_800, 525_600].map((minutes) => minutes * MINUTE)];

/** Round steps of 1, 2 or 5 that give about `count` lines. */
export function stepOf(top: number, count: number): number {
  const rough = top / count;
  const ten = 10 ** Math.floor(Math.log10(rough));
  return ([1, 2, 5].find((step) => step * ten >= rough) ?? 10) * ten;
}

const clock = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const seconds = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', month: 'short', year: 'numeric' });

/** Round times that fit on the axis, with the day wherever it changes. */
export function ticksOf(start: number, end: number, room: number): { time: number; label: string }[] {
  const span = Math.max(end - start, 1000);
  const step = STEPS.find((size) => span / size <= room) ?? STEPS.at(-1) as number;
  const ticks: { time: number; label: string }[] = [];
  let lastDay = '';
  for (let time = Math.ceil(start / step) * step; time <= end; time += step) {
    const today = day.format(time);
    const label = step >= 30 * DAY ? month.format(time) : step >= DAY ? today : today === lastDay || lastDay === '' ? (step < MINUTE ? seconds : clock).format(time) : today;
    lastDay = today;
    ticks.push({ time, label });
  }
  return ticks;
}

/** A height under 300 gives the small chart of a phone. `span` is a closer look: the periods from one to another, and no others. */
export function draw({ strips, periods, time, label, number }: Plot, width: number, height: number, span: Span | null = null): Drawn {
  const compact = height < 300;
  const left = compact ? 48 : 60;
  const inner = Math.max(width - left - RIGHT, 10);
  // The first and the last period on the paper.
  const from = span ? Math.min(Math.max(Math.round(span.from), 0), Math.max(periods - 2, 0)) : 0;
  const to = span ? Math.min(Math.max(Math.round(span.to), from + 1), Math.max(periods - 1, 0)) : Math.max(periods - 1, 0);
  const last = Math.max(to - from, 1);
  const count = to - from + 1;
  const xOf = (period: number): number => left + ((period - from) / last) * inner;
  const fix = (value: number): string => value.toFixed(1);
  const [start, end] = [time(from), time(to)];
  /** A time of the run on the paper. The report times are a step apart, so this is where `xOf` puts them. */
  const xAt = (at: number): number => left + ((at - start) / Math.max(end - start, 1)) * inner;
  const within = ({ times, values }: Points, i: number): boolean => (times[i] as number) >= start && (times[i] as number) <= end && !Number.isNaN(values[i] as number);
  const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, width, height, role: 'img', 'aria-label': label, tabindex: 0 });

  // The rain takes a thin strip; the others share what is left.
  const TITLE = 22;
  const GAP = compact ? 10 : 16;
  const rainHeight = compact ? 34 : 54;
  const others = strips.filter(({ hanging }) => !hanging).length || 1;
  const hung = strips.length - strips.filter(({ hanging }) => !hanging).length;
  const free = height - AXIS - strips.length * TITLE - (strips.length - 1) * GAP - hung * rainHeight;
  const each = Math.max(free / others, 40);

  // With more periods than pixels, each pixel shows the lowest and the highest of its periods, so that no peak is lost.
  const perPixel = Math.max(1, Math.floor(count / inner));
  const pathOf = (values: ArrayLike<number>, y: (value: number) => number): string => {
    let d = '';
    let pen = false;
    const put = (i: number): void => {
      d += `${pen ? 'L' : 'M'}${fix(xOf(i))} ${fix(y(values[i] as number))}`;
      pen = true;
    };
    for (let i = from; i <= to; i += perPixel) {
      let [min, max] = [-1, -1];
      for (let j = i; j < Math.min(i + perPixel, to + 1); j += 1) {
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

  const dots: { circle: SVGCircleElement; values: ArrayLike<number>; y: (value: number) => number }[] = [];
  const marked: { mark: string; path: SVGPathElement; circle: SVGCircleElement }[] = [];
  let top = 4;
  let bottom = 0;
  for (const strip of strips) {
    const boxTop = top + TITLE;
    const boxHeight = strip.hanging ? rainHeight : each;
    bottom = boxTop + boxHeight;
    let peak = strip.level?.value ?? 0;
    // The scale is for what is on the paper: a closer look at a quiet hour shows the quiet hour.
    for (const { values } of strip.lines) for (let i = from; i <= to; i += 1) if ((values[i] as number) > peak) peak = values[i] as number;
    for (const points of strip.points ?? []) for (let i = 0; i < points.times.length; i += 1) if (within(points, i) && (points.values[i] as number) > peak) peak = points.values[i] as number;
    if (!(peak > 0)) peak = 1;
    const step = stepOf(peak, strip.hanging || compact ? 2 : 4);
    const ceiling = Math.ceil(peak / step - 1e-9) * step;
    const y = strip.hanging
      ? (value: number): number => boxTop + (Math.max(value, 0) / ceiling) * boxHeight
      : (value: number): number => bottom - (Math.max(value, 0) / ceiling) * boxHeight;

    svg.append(s('text', { class: 'axis-title', x: left, y: top + 14 }, strip.title));
    for (let line = 0; line * step <= ceiling * 1.0001; line += 1) {
      const value = Number((line * step).toPrecision(12));
      svg.append(
        s('path', { class: line === 0 ? 'grid is-base' : 'grid', d: `M${left} ${fix(y(value))}H${width - RIGHT}` }),
        s('text', { x: left - 8, y: fix(y(value) + 5), 'text-anchor': 'end' }, number(value)),
      );
    }
    if (strip.level) {
      svg.append(
        s('path', { class: 'level', d: `M${left} ${fix(y(strip.level.value))}H${width - RIGHT}` }),
        s('text', { class: 'level-name', x: width - RIGHT - 4, y: fix(y(strip.level.value) - 5), 'text-anchor': 'end' }, strip.level.label),
      );
    }
    for (const { values, look, tone, mark } of strip.lines) {
      if (look === 'bars') {
        const wide = Math.max(inner / count - 1, 1);
        let d = '';
        for (let i = from; i <= to; i += perPixel) {
          let value = 0;
          for (let j = i; j < Math.min(i + perPixel, to + 1); j += 1) value = Math.max(value, values[j] as number);
          // A period ends at its time, so its bar is before it. The first bar of a closer look ends at the axis.
          const room = from > 0 ? Math.min(wide, xOf(i) - left) : wide;
          if (value > 0 && room > 0) d += `M${fix(xOf(i) - room)} ${fix(y(0))}h${fix(room)}V${fix(y(value))}h${fix(-room)}z`;
        }
        svg.append(s('path', { class: `bars is-${tone}`, d }));
        continue;
      }
      const d = pathOf(values, y);
      if (look === 'area') svg.append(s('path', { class: `area is-${tone}`, d: `${d}L${fix(xOf(to))} ${fix(y(0))}L${fix(xOf(from))} ${fix(y(0))}z` }));
      const path = s('path', { class: look === 'dashes' ? `line is-${tone} is-before` : `line is-${tone}`, d });
      const circle = s('circle', { class: look === 'dashes' ? `dot is-${tone} is-before` : `dot is-${tone}`, r: 0 });
      svg.append(path);
      dots.push({ circle, values, y });
      if (mark !== undefined) marked.push({ mark, path, circle });
    }
    for (const points of strip.points ?? []) {
      const seen: number[] = [];
      for (let i = 0; i < points.times.length; i += 1) if (within(points, i)) seen.push(i);
      // Measurements of another time than the run leave nothing on the paper.
      if (seen.length === 0) continue;
      // Dots that would run into each other are a thin line.
      const many = seen.length > inner / 4;
      const d = seen.map((i, n) => {
        const place = `${fix(xAt(points.times[i] as number))} ${fix(y(points.values[i] as number))}`;
        return many ? `${n ? 'L' : 'M'}${place}` : `M${place}h0.01`;
      }).join('');
      // A ring of paper around each dot keeps it apart from the line that it lies on.
      if (!many) svg.append(s('path', { class: 'measured is-ring', d }));
      svg.append(s('path', { class: many ? 'measured is-many' : 'measured', d }));
    }
    top = bottom + GAP;
  }

  for (const tick of ticksOf(start, end, Math.max(Math.floor(inner / 86), 2))) {
    const x = left + ((tick.time - start) / Math.max(end - start, 1)) * inner;
    // The last label would run off the paper.
    const late = x > width - 26;
    svg.append(s('path', { class: 'grid is-time', d: `M${fix(x)} ${bottom}v5` }), s('text', { x: late ? width - 1 : fix(x), y: bottom + 20, 'text-anchor': late ? 'end' : 'middle' }, tick.label));
  }
  const moment = s('path', { class: 'moment', d: '' });
  const cursor = s('path', { class: 'cursor', d: '' });
  const band = s('rect', { class: 'band', x: left, y: TITLE, width: 0, height: Math.max(bottom - TITLE, 0) });
  svg.append(band, moment, cursor, ...dots.map(({ circle }) => circle));
  const seen = (period: number): boolean => period >= from && period <= to;

  return {
    svg,
    indexAt: (clientX) => {
      const box = svg.getBoundingClientRect();
      const x = ((clientX - box.left) / Math.max(box.width, 1)) * width;
      return Math.min(Math.max(from + Math.round(((x - left) / inner) * last), from), to);
    },
    mark: (period) => {
      moment.setAttribute('d', seen(period) ? `M${fix(xOf(period))} ${TITLE}V${bottom}` : '');
    },
    band: (one, other) => {
      const [low, high] = [Math.min(one, other), Math.max(one, other)];
      band.setAttribute('x', fix(xOf(Math.max(low, from))));
      band.setAttribute('width', one < 0 || other < 0 ? '0' : fix(Math.max(xOf(Math.min(high, to)) - xOf(Math.max(low, from)), 0)));
    },
    raise: (mark) => {
      const found = mark !== null && marked.some((one) => one.mark === mark);
      for (const one of marked) {
        const up = found && one.mark === mark;
        for (const part of [one.path, one.circle]) {
          part.classList.toggle('is-up', up);
          part.classList.toggle('is-down', found && !up);
        }
        // Over the others, and under the lines of the pointer.
        if (up) svg.insertBefore(one.path, moment);
      }
    },
    point: (period) => {
      cursor.setAttribute('d', seen(period) ? `M${fix(xOf(period))} ${TITLE}V${bottom}` : '');
      for (const { circle, values, y } of dots) {
        const there = seen(period) && !Number.isNaN(values[period] as number);
        circle.setAttribute('r', there ? '4.5' : '0');
        if (!there) continue;
        circle.setAttribute('cx', fix(xOf(period)));
        circle.setAttribute('cy', fix(y(values[period] as number)));
      }
    },
  };
}
