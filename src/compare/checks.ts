// What looks wrong in a model. Each check says whether SWMM would stop at it, or run and say nothing useful.
// The rules and the numbers of the errors are those of EPA's own source code, version 5.2.
import {
  hasElevationOffsets, isDynamic, isMetric, key, numberOf, optionOf, rowsOf,
} from './model';
import type { Model, Row, Section } from './model';
import {
  dayRead, gaugesOf, hoursRead, momentOf, seriesOf,
} from './rain';
import type { Kind } from './parts';

export interface Item {
  kind: Kind;
  name: string;
  detail: string;
}

export interface Finding {
  id: string;
  /** SWMM stops at it, or it is only worth a look. */
  level: 'stop' | 'look';
  one: string;
  many: string;
  why: string;
  joke?: string;
  items: Item[];
}

interface Node {
  kind: Kind;
  name: string;
  invert: number;
  depth: number | null;
  initial: number;
}
interface Link {
  kind: Kind;
  name: string;
  from: string;
  to: string;
}
interface Conduit extends Link {
  length: number;
  roughness: number;
  shape: string;
  /** Diameter or height. */
  height: number | null;
  /** Elevation of its two ends. Null when a node is missing. */
  inlet: number | null;
  outlet: number | null;
}

const number = (word: string | undefined, otherwise = 0): number => numberOf(word) ?? otherwise;
const short = (value: number, decimals = 3): string => String(Number(value.toFixed(decimals)));

const LINKS: readonly (readonly [Section, Kind])[] = [['CONDUITS', 'Conduit'], ['PUMPS', 'Pump'], ['ORIFICES', 'Orifice'], ['WEIRS', 'Weir'], ['OUTLETS', 'Outlet']];
const OPEN = ['RECT_OPEN', 'TRAPEZOIDAL', 'TRIANGULAR', 'PARABOLIC', 'POWER', 'IRREGULAR', 'STREET'];
/** The drop below which SWMM uses 0.001 ft instead. */
const LEAST_DROP_FT = 0.001;
const FT = 0.3048;

export function checkModel(model: Model): Finding[] {
  const metric = isMetric(model);
  const long = metric ? 'm' : 'ft';
  const foot = metric ? FT : 1;
  const dynamic = isDynamic(model);
  const findings: Finding[] = [];
  const add = (id: string, level: Finding['level'], one: string, many: string, why: string, items: Item[], joke?: string): void => {
    if (items.length) findings.push({ id, level, one, many, why, items, ...(joke && { joke }) });
  };

  // ---------------------------------------------------------------- what there is
  const nodes = new Map<string, Node>();
  const twice: Item[] = [];
  const addNode = (kind: Kind, name: string, invert: string | undefined, depth: string | undefined, initial: string | undefined): void => {
    if (nodes.has(key(name))) twice.push({ kind, name, detail: `is also a ${(nodes.get(key(name)) as Node).kind.toLowerCase()}` });
    nodes.set(key(name), { kind, name, invert: number(invert), depth: numberOf(depth), initial: number(initial) });
  };
  for (const row of rowsOf(model, 'JUNCTIONS')) addNode('Junction', row[0] as string, row[1], row[2], row[3]);
  for (const row of rowsOf(model, 'STORAGE')) addNode('Storage', row[0] as string, row[1], row[2], row[3]);
  for (const row of rowsOf(model, 'OUTFALLS')) addNode('Outfall', row[0] as string, row[1], undefined, undefined);
  for (const row of rowsOf(model, 'DIVIDERS')) addNode('Divider', row[0] as string, row[1], undefined, undefined);

  const shapes = new Map(rowsOf(model, 'XSECTIONS').map((row) => [key(row[0] as string), row]));
  const links = new Map<string, Link>();
  const conduits: Conduit[] = [];
  for (const [section, kind] of LINKS) {
    for (const row of rowsOf(model, section)) {
      const link: Link = { kind, name: row[0] as string, from: row[1] ?? '', to: row[2] ?? '' };
      if (links.has(key(link.name))) twice.push({ kind, name: link.name, detail: `is also a ${(links.get(key(link.name)) as Link).kind.toLowerCase()}` });
      links.set(key(link.name), link);
      if (kind !== 'Conduit') continue;
      const shape = shapes.get(key(link.name));
      const end = (node: string, word: string | undefined): number | null => {
        const at = nodes.get(key(node));
        if (!at) return null;
        const offset = numberOf(word);
        if (hasElevationOffsets(model)) return offset === null ? at.invert : Math.max(offset, at.invert);
        return at.invert + Math.max(offset ?? 0, 0);
      };
      conduits.push({
        ...link,
        length: number(row[3]),
        roughness: number(row[4]),
        shape: key(shape?.[1] ?? ''),
        height: numberOf(shape?.[2]),
        inlet: end(link.from, row[5]),
        outlet: end(link.to, row[6]),
      });
    }
  }
  const areas = rowsOf(model, 'SUBCATCHMENTS');
  const catchments = new Map<string, Row>();
  for (const row of areas) {
    if (catchments.has(key(row[0] as string))) twice.push({ kind: 'Subcatchment', name: row[0] as string, detail: 'is there twice' });
    catchments.set(key(row[0] as string), row);
  }
  const series = seriesOf(model);
  const curves = new Set(rowsOf(model, 'CURVES').map((row) => key(row[0] as string)));
  const gauges = gaugesOf(model);
  const real = conduits.filter(({ shape }) => shape !== 'DUMMY');

  // ---------------------------------------------------------------- names that lead nowhere
  add('twice', 'stop', 'name is used twice', 'names are used twice', 'SWMM stops with error 207.', twice);
  const lost: Item[] = [];
  for (const { kind, name, from, to } of links.values()) {
    for (const node of [from, to]) if (!nodes.has(key(node))) lost.push({ kind, name, detail: `connects to ${node || 'nothing'}, which is not in the file` });
  }
  for (const [name = '', gauge = '', outlet = ''] of areas) {
    if (!nodes.has(key(outlet)) && !catchments.has(key(outlet))) lost.push({ kind: 'Subcatchment', name, detail: `drains to ${outlet || 'nothing'}, which is not in the file` });
    if (gauge !== '*' && !gauges.some((other) => key(other.name) === key(gauge))) lost.push({ kind: 'Subcatchment', name, detail: `gets its rain from ${gauge || 'nothing'}, which is not in the file` });
  }
  for (const gauge of gauges) if (gauge.series !== null && !series.has(key(gauge.series))) lost.push({ kind: 'Rain gauge', name: gauge.name, detail: `reads the time series ${gauge.series}, which is not in the file` });
  for (const row of rowsOf(model, 'STORAGE')) if (key(row[4] ?? '').startsWith('TAB') && !curves.has(key(row[5] ?? ''))) lost.push({ kind: 'Storage', name: row[0] as string, detail: `uses the curve ${row[5] ?? ''}, which is not in the file` });
  for (const row of rowsOf(model, 'PUMPS')) if (row[3] && row[3] !== '*' && !curves.has(key(row[3]))) lost.push({ kind: 'Pump', name: row[0] as string, detail: `uses the curve ${row[3]}, which is not in the file` });
  add('lost', 'stop', 'thing points to a name that isn’t there', 'things point to a name that isn’t there', 'SWMM stops with error 209. It usually comes from deleting or renaming something in a text editor.', lost);

  add('shapeless', 'stop', 'conduit has no shape', 'conduits have no shape', 'SWMM stops with error 117: every conduit needs a line under [XSECTIONS].', conduits.filter(({ name }) => !shapes.has(key(name))).map(({ kind, name }) => ({ kind, name, detail: 'has no cross-section' })));
  add('impossible', 'stop', 'conduit has an impossible number', 'conduits have an impossible number', 'SWMM stops, with an error such as 111, 113 or 211. A length, a roughness and a height all have to be more than zero.', real.flatMap(({ kind, name, length, roughness, shape, height }) => [
    ...(length <= 0 ? [{ kind, name, detail: `is ${short(length)} ${long} long` }] : []),
    ...(roughness <= 0 && !['IRREGULAR', 'STREET'].includes(shape) ? [{ kind, name, detail: `has a roughness of ${short(roughness)}` }] : []),
    ...(shape && height !== null && height <= 0 && !['IRREGULAR', 'STREET'].includes(shape) ? [{ kind, name, detail: `is ${short(height)} ${long} high` }] : []),
  ]));

  // ---------------------------------------------------------------- the way down
  const level = real.filter((conduit): conduit is Conduit & { inlet: number; outlet: number } => conduit.inlet !== null && conduit.outlet !== null && conduit.length > 0);
  add('uphill', dynamic ? 'look' : 'stop', 'conduit runs uphill', 'conduits run uphill', dynamic
    ? 'SWMM doesn’t complain. With dynamic wave routing it turns the conduit around and carries on. Some are meant, such as the low point of a siphon. Most are a typing mistake.'
    : 'With this kind of routing SWMM stops with error 115.', level.filter(({ inlet, outlet }) => inlet < outlet - 1e-9).map(({ kind, name, inlet, outlet, length }) => ({
    kind, name, detail: `rises ${short(outlet - inlet)} ${long} over ${short(length, 1)} ${long}`,
  })), 'Water has not agreed to this.');
  add('flat', 'look', 'conduit is flat', 'conduits are flat', `Both ends are at the same elevation, so SWMM quietly gives it a drop of ${metric ? '0.3 mm' : '0.001 ft'} (warning 04).`, level.filter(({ inlet, outlet }) => Math.abs(inlet - outlet) < LEAST_DROP_FT * foot).map(({ kind, name, inlet }) => ({ kind, name, detail: `starts and ends at ${short(inlet)} ${long}` })));
  add('steep', 'look', 'conduit drops more than its own length', 'conduits drop more than their own length', 'SWMM runs with it (warning 08), but either an elevation or the length is wrong.', level.filter(({ inlet, outlet, length }) => Math.abs(inlet - outlet) >= length).map(({ kind, name, inlet, outlet, length }) => ({
    kind, name, detail: `drops ${short(Math.abs(inlet - outlet), 2)} ${long} over ${short(length, 1)} ${long}`,
  })), 'That is a well.');

  const sinking: Item[] = [];
  for (const [section, kind, first] of [['CONDUITS', 'Conduit', 5], ['ORIFICES', 'Orifice', 4], ['WEIRS', 'Weir', 4], ['OUTLETS', 'Outlet', 3]] as const) {
    for (const row of rowsOf(model, section)) {
      for (const [node, word] of [[row[1], row[first]], ...(section === 'CONDUITS' ? [[row[2], row[6]] as const] : [])] as const) {
        const [at, offset] = [nodes.get(key(node ?? '')), numberOf(word)];
        if (!at || offset === null) continue;
        const under = hasElevationOffsets(model) ? at.invert - offset : -offset;
        if (under > LEAST_DROP_FT * foot) sinking.push({ kind, name: row[0] as string, detail: `is ${short(under)} ${long} below the bottom of ${at.name}` });
      }
    }
  }
  add('sinking', 'look', 'link ends below the bottom of its node', 'links end below the bottom of their node', 'SWMM ignores the offset and puts the link at the bottom (warning 03).', sinking);

  const rims: Item[] = [];
  for (const { kind, name, from, to, inlet, outlet, height, shape } of level) {
    if (height === null || ['IRREGULAR', 'STREET', 'CUSTOM'].includes(shape)) continue;
    for (const [node, end] of [[from, inlet], [to, outlet]] as const) {
      const at = nodes.get(key(node));
      if (!at?.depth || at.kind === 'Outfall') continue;
      const above = end + height - (at.invert + at.depth);
      if (above > 0.01 * foot) rims.push({ kind, name, detail: `sticks out ${short(above, 2)} ${long} above the top of ${at.name}` });
    }
  }
  add('rim', 'look', 'conduit is higher than the top of its node', 'conduits are higher than the top of their node', 'SWMM makes a junction deeper to fit (warning 02), so water that should be on the street stays in the pipe.', rims);

  const shrinks: Item[] = [];
  const round = level.filter(({ shape, height }) => ['CIRCULAR', 'FORCE_MAIN'].includes(shape) && height);
  for (const conduit of round) {
    // The way they are drawn: one that runs uphill is on another list already.
    const out = conduit.to;
    const next = round.filter((other) => other !== conduit && key(other.from) === key(out));
    const wide = Math.max(...next.map(({ height }) => height as number));
    if (next.length && wide < (conduit.height as number) - 1e-6) shrinks.push({ kind: 'Conduit', name: conduit.name, detail: `is ${short(conduit.height as number)} ${long} wide and flows into ${short(wide)} ${long} at ${out}` });
  }
  add('shrinks', 'look', 'pipe gets smaller downstream', 'pipes get smaller downstream', 'Most cities don’t allow it: what fits through the first pipe can get stuck in the next.', shrinks);

  add('rough', 'look', 'conduit has an odd roughness', 'conduits have an odd roughness', 'Closed pipes are usually between 0.009 and 0.035, and channels between 0.01 and 0.2.', real.filter(({ roughness, shape }) => roughness > 0 && !['IRREGULAR', 'STREET', 'FORCE_MAIN'].includes(shape) && (roughness < 0.009 || roughness > (OPEN.includes(shape) ? 0.2 : 0.035)))
    .map(({ kind, name, roughness }) => ({ kind, name, detail: `has n = ${short(roughness, 5)}` })), 'Smoother than glass or rougher than a hedge.');

  // ---------------------------------------------------------------- where the water ends up
  const reaches = new Set([...nodes].filter(([, { kind }]) => kind === 'Outfall').map(([id]) => id));
  if (!reaches.size && nodes.size) add('no-outfall', 'stop', 'model has no outfall', 'models have no outfall', 'SWMM stops with error 145: the water needs somewhere to go.', [{ kind: 'Outfall', name: 'None', detail: 'in the whole file' }]);
  // Backwards from the outfalls. A conduit that runs uphill counts for the way it is drawn.
  const into = new Map<string, string[]>();
  for (const { from, to } of links.values()) into.set(key(to), [...(into.get(key(to)) ?? []), key(from)]);
  const queue = [...reaches];
  for (let node = queue.pop(); node !== undefined; node = queue.pop()) {
    for (const from of into.get(node) ?? []) {
      if (reaches.has(from)) continue;
      reaches.add(from);
      queue.push(from);
    }
  }
  const connected = new Set([...links.values()].flatMap(({ from, to }) => [key(from), key(to)]));
  const alone = [...nodes].filter(([id, { kind }]) => !connected.has(id) && kind !== 'Outfall');
  add('alone', 'look', 'node isn’t connected to anything', 'nodes aren’t connected to anything', 'Water that gets there stays there.', alone.map(([, { kind, name }]) => ({ kind, name, detail: 'has no links' })));
  if ([...nodes.values()].some(({ kind }) => kind === 'Outfall')) add('stuck', 'look', 'node has no way to an outfall', 'nodes have no way to an outfall', 'Following the links the way they are drawn, the water never leaves. That is fine for a pond that soaks away, and wrong for most others.', [...nodes].filter(([id]) => connected.has(id) && !reaches.has(id)).map(([, { kind, name }]) => ({ kind, name, detail: 'leads to no outfall' })), 'The water checks in and never checks out.');
  const outfallLinks = new Map<string, number>();
  for (const { from, to } of links.values()) for (const node of [from, to]) if (nodes.get(key(node))?.kind === 'Outfall') outfallLinks.set(key(node), (outfallLinks.get(key(node)) ?? 0) + 1);
  if (dynamic) add('busy', 'stop', 'outfall has more than one link', 'outfalls have more than one link', 'SWMM stops with error 141. Join the pipes at a junction first.', [...outfallLinks].filter(([, count]) => count > 1).map(([id, count]) => ({ kind: 'Outfall', name: (nodes.get(id) as Node).name, detail: `has ${count} links` })));

  const circles: Item[] = [];
  for (const [id, row] of catchments) {
    const seen = new Set([id]);
    for (let next = key(row[2] ?? ''); catchments.has(next) && !nodes.has(next); next = key((catchments.get(next) as Row)[2] ?? '')) {
      if (next === id) {
        circles.push({ kind: 'Subcatchment', name: row[0] as string, detail: seen.size === 1 ? 'drains to itself' : `comes back to itself after ${seen.size} subcatchments` });
        break;
      }
      if (seen.has(next)) break;
      seen.add(next);
    }
  }
  add('circles', 'look', 'subcatchment drains to itself', 'subcatchments drain to themselves', 'Their runoff never reaches the pipes.', circles, 'Self-reliant, but not in a good way.');

  // ---------------------------------------------------------------- subcatchments
  const ground = (id: string, one: string, many: string, why: string, says: (row: Row) => string | null, joke?: string): void => add(id, 'look', one, many, why, areas.flatMap((row) => {
    const detail = says(row);
    return detail ? [{ kind: 'Subcatchment' as const, name: row[0] as string, detail }] : [];
  }), joke);
  ground('fraction', 'subcatchment is less than 1% impervious', 'subcatchments are less than 1% impervious', 'SWMM wants a percentage. 0.65 means 0.65%, not 65%.', (row) => {
    const percent = number(row[4]);
    return percent > 0 && percent < 1 ? `is ${short(percent)}% impervious` : null;
  });
  ground('too-much', 'subcatchment is more than 100% impervious', 'subcatchments are more than 100% impervious', 'There is only so much ground to pave.', (row) => (number(row[4]) > 100 ? `is ${short(number(row[4]))}% impervious` : null));
  ground('no-size', 'subcatchment gives no runoff', 'subcatchments give no runoff', 'With an area, a width or a slope of zero, the water has no way off it.', (row) => {
    const missing = [['area', row[3]], ['width', row[5]], ['slope', row[6]]].filter(([, word]) => number(word) <= 0).map(([label]) => label);
    return missing.length ? `has no ${missing.join(' and no ')}` : null;
  });
  const furthest = metric ? 500 : 1640;
  ground('far', 'subcatchment is very long', 'subcatchments are very long', `Area divided by width is how far the water runs over the ground. Past about 150 ${metric ? 'm' : 'm (500 ft)'} it has usually found a ditch or a gutter. These are over ${furthest} ${long}, so the width may be too small.`, (row) => {
    const [area, width] = [number(row[3]) * (metric ? 10_000 : 43_560), number(row[5])];
    return width > 0 && area / width > furthest ? `sends its water ${Math.round(area / width).toLocaleString('en-CA')} ${long} over the ground` : null;
  });
  const lids = new Map<string, number>();
  for (const row of rowsOf(model, 'LID_USAGE')) lids.set(key(row[0] as string), (lids.get(key(row[0] as string)) ?? 0) + number(row[2]) * number(row[3]));
  add('lids', 'stop', 'subcatchment has more LID than ground', 'subcatchments have more LID than ground', 'SWMM stops with error 187.', [...lids].flatMap(([id, area]) => {
    const row = catchments.get(id);
    const size = number(row?.[3]) * (metric ? 10_000 : 43_560);
    return row && area > size * 1.001 ? [{ kind: 'Subcatchment' as const, name: row[0] as string, detail: `has ${Math.round(area).toLocaleString('en-CA')} ${long}² of LID on ${Math.round(size).toLocaleString('en-CA')} ${long}²` }] : [];
  }));
  add('drowned', 'stop', 'node starts deeper than it is', 'nodes start deeper than they are', 'SWMM stops with error 138: the initial depth is more than the maximum depth.', [...nodes.values()].filter(({ depth, initial, kind }) => (kind === 'Storage' || depth) && depth !== null && initial > depth).map(({ kind, name, depth, initial }) => ({ kind, name, detail: `starts with ${short(initial)} ${long} of water in ${short(depth as number)} ${long}` })));

  // ---------------------------------------------------------------- time and rain
  if (optionOf(model, 'IGNORE_RAINFALL') === 'YES' && areas.length) add('ignored', 'look', 'setting turns the rain off', 'settings turn the rain off', 'IGNORE_RAINFALL is YES, so nothing runs off in this model.', [{ kind: 'Option', name: 'IGNORE_RAINFALL', detail: 'is YES' }], 'The cheapest flood protection there is.');
  const moment = (day: string, time: string, otherwise: number | null): number | null => {
    const start = dayRead(optionOf(model, day));
    return start === null ? otherwise : start + (hoursRead(optionOf(model, time)) ?? 0);
  };
  const start = moment('START_DATE', 'START_TIME', null);
  const end = moment('END_DATE', 'END_TIME', null);
  if (start !== null && end !== null && end <= start) add('backwards', 'stop', 'run ends before it starts', 'runs end before they start', 'SWMM stops with error 191.', [{ kind: 'Option', name: 'END_DATE', detail: `ends ${momentOf(end, true)}, starts ${momentOf(start, true)}` }]);
  const missed: Item[] = [];
  const cut: Item[] = [];
  const pace: Item[] = [];
  for (const gauge of gauges) {
    const own = gauge.series === null ? undefined : series.get(key(gauge.series));
    if (!own?.points.length || !areas.some((row) => key(row[1] ?? '') === key(gauge.name))) continue;
    // Series without dates count from the start of the run.
    const wet = own.points.filter(([, value]) => value > 0).map(([hour]) => (own.dated ? hour : hour + (start ?? 0)));
    const [first, last] = [wet[0], wet.at(-1)];
    if (first !== undefined && last !== undefined && end !== null && start !== null) {
      if (first >= end || last < start) missed.push({ kind: 'Rain gauge', name: gauge.name, detail: own.dated ? `rains from ${momentOf(first, true)} to ${momentOf(last, true)}` : `starts to rain ${short(first - start, 2)} hours in` });
      else if (last >= end) cut.push({ kind: 'Rain gauge', name: gauge.name, detail: own.dated ? `still has rain on ${momentOf(last, true)}` : `still has rain ${short(last - start, 2)} hours in` });
    }
    const step = own.points.reduce((least, [hour], i) => (i === 0 ? least : Math.min(least, hour - (own.points[i - 1] as readonly [number, number])[0])), Infinity);
    // Times that do not go up have no pace.
    if (gauge.interval && step > 0 && step !== Infinity && Math.abs(step - gauge.interval) > 1 / 3600) pace.push({ kind: 'Rain gauge', name: gauge.name, detail: `is set to ${momentOf(gauge.interval, false)}, but its rain comes every ${momentOf(step, false)}` });
  }
  add('missed', 'look', 'rain gauge misses the run', 'rain gauges miss the run', `The run goes from ${start === null ? '?' : momentOf(start, true)} to ${end === null ? '?' : momentOf(end, true)}, and all the rain falls outside it.`, missed, 'A dry run, literally.');
  add('cut', 'look', 'run ends while it’s still raining', 'gauges still have rain when the run ends', 'What falls after the end is not in the results, and neither is the flow it makes.', cut);
  add('pace', 'look', 'rain gauge has the wrong interval', 'rain gauges have the wrong interval', 'If the setting is longer, SWMM stops with error 159. If it is shorter, each value only rains for part of its time, and intensities give too little rain.', pace);

  return findings.sort((a, b) => Number(b.level === 'stop') - Number(a.level === 'stop'));
}
