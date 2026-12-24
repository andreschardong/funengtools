// What the model itself says of a part, in words and with units, read from the rows of the .inp file as EPANET 2.2
// reads them.
import { flowUnits, headLossFormula, isMetric, matches, numberOf, optionOf, pressureUnits, qualityOf, rowsOf } from '../model/model';
import type { Model, Row, Section } from '../model/model';
import { unitOf } from '../results/units';
import type { Variable } from '../results/units';
import type { LinkKind, NodeKind, ValveType } from './network';
import type { Ref } from './map';
import { count, timeText, secondsOf } from './words';

export type Fact = readonly [name: string, value: string];

export const KINDS: Readonly<Record<NodeKind | LinkKind, string>> = { junction: 'Junction', reservoir: 'Reservoir', tank: 'Tank', pipe: 'Pipe', pump: 'Pump', valve: 'Valve' };
const VALVES: Readonly<Record<ValveType, string>> = {
  PRV: 'pressure reducing (PRV)', PSV: 'pressure sustaining (PSV)', PBV: 'pressure breaker (PBV)', FCV: 'flow control (FCV)', TCV: 'throttle control (TCV)', GPV: 'general purpose (GPV)',
};

const find = (model: Model, sections: readonly Section[], id: string): Row | null => {
  for (const section of sections) {
    const row = rowsOf(model, section).find(([name]) => name === id);
    if (row) return row;
  }
  return null;
};

/** The rows of [CONTROLS] and the names of the [RULES] in which a part is named. */
function namedIn(model: Model, { kind, id }: Ref): Fact[] {
  const words = kind === 'link' ? ['LINK', 'PIPE', 'PUMP', 'VALVE'] : ['NODE', 'JUNC', 'RESE', 'TANK'];
  const names = (row: Row): boolean => row.some((word, i) => words.some((one) => matches(word, one)) && row[i + 1] === id);
  const controls = rowsOf(model, 'CONTROLS').filter(names).map((row) => row.join(' '));
  const rules = new Set<string>();
  let rule = '';
  for (const row of rowsOf(model, 'RULES')) {
    if (matches(row[0], 'RULE')) rule = row[1] ?? '';
    else if (names(row)) rules.add(rule);
  }
  return [...controls.map((text): Fact => ['Control', text]), ...(rules.size ? [[rules.size === 1 ? 'Named in rule' : 'Named in rules', [...rules].join(', ')] as Fact] : [])];
}

export function factsOf(model: Model, ref: Ref): Fact[] {
  const units = { flowUnits: flowUnits(model), pressureUnits: pressureUnits(model) };
  const facts: Fact[] = [];
  /** A number of a row with its unit, or the word as it stands. */
  const put = (name: string, word: string | undefined, variable?: Variable): void => {
    if (word === undefined || word === '') return;
    const unit = variable && numberOf(word) !== null ? unitOf(variable, units) : '';
    facts.push([name, `${word}${unit && ` ${unit}`}`]);
  };
  const { id } = ref;
  if (ref.kind === 'node') {
    const junction = find(model, ['JUNCTIONS'], id);
    const other = junction ? null : find(model, ['TANKS', 'RESERVOIRS'], id);
    if (junction) {
      put('Elevation', junction[1] ?? '0', 'elevation');
      // The demands of [DEMANDS] take the place of the one beside the junction.
      const more = rowsOf(model, 'DEMANDS').filter(([name]) => name === id);
      const usual = optionOf(model, 'PATT');
      for (const [demand, pattern] of more.length ? more.map((row) => [row[1], row[2]]) : [[junction[2] ?? '0', junction[3]]]) {
        const follows = pattern ?? usual;
        facts.push(['Base demand', `${demand} ${unitOf('demand', units)}${follows && numberOf(demand) !== 0 ? `, pattern ${follows}` : ''}`]);
      }
      put('Emitter coefficient', find(model, ['EMITTERS'], id)?.[1]);
    } else if (other && (other.length <= 3 || numberOf(other[5]) === 0)) {
      put('Head', other[1], 'head');
      put('Head pattern', other[2]);
    } else if (other) {
      put('Bottom elevation', other[1], 'elevation');
      put('Level at the start', other[2], 'level');
      put('Lowest level allowed', other[3], 'level');
      put('Highest level allowed', other[4], 'level');
      put('Diameter', other[5], 'length');
      if (numberOf(other[6]) !== 0) put('Volume at the lowest level', other[6], 'volume');
      if (other[7] !== '*') put('Volume curve', other[7]);
    }
  } else {
    const pipe = find(model, ['PIPES'], id);
    const pump = pipe ? null : find(model, ['PUMPS'], id);
    const valve = pipe || pump ? null : find(model, ['VALVES'], id);
    const row = pipe ?? pump ?? valve;
    if (row) facts.push(['From', row[1] ?? ''], ['To', row[2] ?? '']);
    if (pipe) {
      put('Length', pipe[3], 'length');
      put('Diameter', pipe[4], 'diameter');
      const rough = headLossFormula(model) === 'D-W' ? (isMetric(model) ? ' mm' : ' thousandths of a foot') : '';
      facts.push([{ 'H-W': 'Roughness (Hazen-Williams C)', 'D-W': 'Roughness', 'C-M': 'Roughness (Manning’s n)' }[headLossFormula(model)], `${pipe[5] ?? ''}${rough}`]);
      // The seventh word is a loss or a status, as EPANET tells them apart.
      const loss = numberOf(pipe[6]) === null ? undefined : pipe[6];
      if (loss !== undefined && numberOf(loss) !== 0) put('Minor loss', loss);
      const status = pipe[7] ?? (loss === undefined ? pipe[6] : undefined);
      if (status && !matches(status, 'OPEN')) facts.push(['Status', matches(status, 'CV') ? 'lets water one way only (check valve)' : status.toLowerCase()]);
    } else if (pump) {
      // The words after the two nodes come in pairs. An old file has one power, or the points of a curve.
      if (numberOf(pump[3]) !== null) facts.push(pump.length === 4 ? ['Power', `${pump[3]} ${unitOf('power', units)}`] : ['Curve points', pump.slice(3).join(' ')]);
      else {
        for (let i = 3; i + 1 < pump.length; i += 2) {
          const [word, value] = [pump[i], pump[i + 1] as string];
          if (matches(word, 'HEAD')) put('Head curve', value);
          else if (matches(word, 'POWE')) put('Power', value, 'power');
          else if (matches(word, 'SPEE')) put('Speed', value);
          else if (matches(word, 'PATT')) put('Speed pattern', value);
        }
      }
    } else if (valve) {
      const type = (Object.keys(VALVES) as ValveType[]).find((one) => matches(valve[4], one));
      put('Diameter', valve[3], 'diameter');
      put('Kind', type ? VALVES[type] : valve[4]);
      if (type === 'GPV') put('Head loss curve', valve[5]);
      else if (type) facts.push([type === 'TCV' ? 'Loss coefficient' : 'Setting', `${valve[5] ?? ''}${type === 'TCV' ? '' : ` ${unitOf(type === 'FCV' ? 'flow' : 'pressure', units)}`}`]);
      if (numberOf(valve[6]) !== 0) put('Minor loss', valve[6]);
    }
    put('Status at the start', rowsOf(model, 'STATUS').findLast(([name]) => name === id)?.[1]?.toLowerCase());
  }
  const tag = rowsOf(model, 'TAGS').find(([kind, name]) => matches(kind, ref.kind === 'link' ? 'LINK' : 'NODE') && name === id)?.[2];
  put('Tag', tag);
  return [...facts, ...namedIn(model, ref)];
}

const timeOf = (model: Model, ...keywords: string[]): number | null => {
  const row = rowsOf(model, 'TIMES').findLast((words) => keywords.every((word, i) => matches(words[i], word)) && words.length > keywords.length);
  return row ? secondsOf(row[keywords.length], row[keywords.length + 1]) : null;
};

/** The model as a whole. */
export function wholeOf(model: Model): Fact[] {
  const sizes = ([['JUNCTIONS', 'junction'], ['RESERVOIRS', 'reservoir'], ['TANKS', 'tank'], ['PIPES', 'pipe'], ['PUMPS', 'pump'], ['VALVES', 'valve']] as const)
    .flatMap(([section, name]) => (rowsOf(model, section).length ? [count(rowsOf(model, section).length, name)] : []));
  const duration = timeOf(model, 'DURA') ?? 0;
  const quality = qualityOf(model);
  return [
    ['In it', sizes.join(', ')],
    ['Units', `flow in ${unitOf('flow', { flowUnits: flowUnits(model) })}, pressure in ${unitOf('pressure', { flowUnits: flowUnits(model), pressureUnits: pressureUnits(model) })}, lengths in ${unitOf('length', { flowUnits: flowUnits(model) })}`],
    ['Head loss', { 'H-W': 'Hazen-Williams', 'D-W': 'Darcy-Weisbach', 'C-M': 'Chezy-Manning' }[headLossFormula(model)]],
    ['Length of the run', duration ? `${timeText(duration)} hours` : 'one moment'],
    ...(quality.type === 'none' ? [] : [['Water quality', { chemical: quality.name, age: 'age of the water', trace: `share from ${quality.traceNode}` }[quality.type]] as Fact]),
  ];
}
