// The data as files: for Excel, as plain text, and the way SWMM and HEC's programs want it.
import type { Cell, Sheet } from '../shared/xlsx';
import { labelOf } from '../shared/stations';
import {
  COLUMNS, FLAGS, gapsOf, monthsOf, rainField, valueAt,
} from './record';
import type { WeatherRecord } from './record';
import type { WeatherStation } from './stations';

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const two = (number: number): string => String(number).padStart(2, '0');
const partsOf = (hours: number): [year: number, month: number, day: number, hour: number] => {
  const date = new Date(hours * 3_600_000);
  return [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), date.getUTCHours()];
};
/** "2024-07-16", with "11:00" for an hour. */
export function stampText(hours: number, withHour: boolean): string {
  const [year, month, day, hour] = partsOf(hours);
  return `${year}-${two(month)}-${two(day)}${withHour ? ` ${two(hour)}:00` : ''}`;
}

/** Columns in which the station has at least one value. */
const usedColumns = ({ rows, step }: WeatherRecord): (typeof COLUMNS)[WeatherRecord['step']] => COLUMNS[step].filter(({ field }, i) => i === 0 || rows.some((row) => valueAt(row, field) !== null));

function* cellsOf(record: WeatherRecord): Generator<Cell[]> {
  const columns = usedColumns(record);
  const flagged = columns.filter(({ flag }) => flag);
  for (const [i, row] of record.rows.entries()) {
    const stamp = record.start + i * record.every;
    const flags = flagged.flatMap(({ flag, title }) => (row?.[flag as string] ? [`${title.replace(/ \(.*/, '')}: ${row[flag as string]}`] : []));
    yield [record.step === 'hour' ? { moment: stamp } : { day: stamp }, ...columns.map(({ field }) => valueAt(row, field)), flags.join(', ') || null];
  }
}
const headOf = (record: WeatherRecord): string[] => [record.step === 'hour' ? 'Hour ending (standard time)' : 'Day', ...usedColumns(record).map(({ title }) => title), 'ECCC’s flags'];

const SOURCE = 'Data Source: Environment and Climate Change Canada';

export function sheetsOf(station: WeatherStation, record: WeatherRecord, today: string): Sheet[] {
  const hourly = record.step === 'hour';
  const gaps = gapsOf(record, rainField(record.step));
  return [
    { name: hourly ? 'Hourly' : 'Daily', widths: [18, ...usedColumns(record).map(() => 14), 26], head: headOf(record), rows: cellsOf(record) },
    { name: 'Rain gaps', widths: [22, 22, 14], head: hourly ? ['First missing hour, ending', 'Last missing hour, ending', 'Hours missing'] : ['First missing day', 'Last missing day', 'Days missing'], rows: gaps.map(({ first, last, count }) => (hourly ? [{ moment: first }, { moment: last }, count] : [{ day: first }, { day: last }, count])) },
    { name: 'Months', widths: [8, 8, 20, 16], head: ['Year', 'Month', 'Precipitation (mm)', hourly ? 'Hours missing' : 'Days missing'], rows: monthsOf(record).map(({ year, month, total, missing }) => [year, month + 1, Number(total.toFixed(1)), missing]) },
    {
      name: 'About',
      widths: [26, 100],
      head: null,
      rows: [
        ['Station', `${labelOf(station)}, climate ID ${station.id}`],
        ['Place', `${station.lat}, ${station.lon}`],
        ['Period', `${record.period.from} to ${record.period.to}`],
        ['Downloaded', `${today}, with funengtools.com`],
        ['Source', SOURCE],
        ['Time', hourly ? 'Standard time at the station all year, never daylight saving time. Each amount fell in the hour that ENDS at its time.' : 'ECCC’s day. At stations that report every hour it runs from 06:00 to 06:00 UTC. Observers who read a gauge once or twice a day have a day of their own.'],
        ['Precipitation', 'Rain and melted snow together.'],
        ['Empty cells', 'ECCC has no value. An empty cell is not a zero.'],
        ...Object.entries(FLAGS).map(([letter, meaning]) => [`Flag ${letter}`, meaning]),
      ],
    },
  ];
}

const quoted = (text: string): string => (/[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);

/** Excel needs the mark at the start to read ° right. */
export function csvOf(record: WeatherRecord): string {
  const lines = [headOf(record).map(quoted).join(',')];
  for (const cells of cellsOf(record)) {
    lines.push(cells.map((cell) => {
      if (cell === null) return '';
      if (typeof cell === 'object') return 'moment' in cell ? stampText(cell.moment, true) : stampText(cell.day, false);
      return typeof cell === 'number' ? String(cell) : quoted(cell);
    }).join(','));
  }
  return `\ufeff${lines.join('\r\n')}\r\n`;
}

/** SWMM's own rain file: station, date, time and amount. SWMM takes a time as the START of the interval, and ECCC gives its end. */
export function swmmRain(station: WeatherStation, record: WeatherRecord): string {
  const lines = [`;${SOURCE}, ${labelOf(station)}, climate ID ${station.id}`, `;Rain gage: VOLUME, interval ${record.step === 'hour' ? '1:00' : '24:00'}, units MM, station ID ${station.id}. Times are the start of each interval.`];
  for (const [i, row] of record.rows.entries()) {
    const amount = valueAt(row, rainField(record.step));
    if (amount === null) continue;
    const [year, month, day, hour] = partsOf(record.start + i * record.every - (record.step === 'hour' ? 1 : 0));
    lines.push(`${station.id} ${year} ${two(month)} ${two(day)} ${two(hour)} 00 ${amount}`);
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** SWMM's own climate file: maximum and minimum temperature, and a star for what is not there. */
export function swmmClimate(station: WeatherStation, record: WeatherRecord): string {
  const lines: string[] = [];
  for (const [i, row] of record.rows.entries()) {
    const [year, month, day] = partsOf(record.start + i * record.every);
    const [most, least] = [valueAt(row, 'MAX_TEMPERATURE'), valueAt(row, 'MIN_TEMPERATURE')];
    lines.push(`${station.id} ${year} ${two(month)} ${two(day)} ${most ?? '*'} ${least ?? '*'} * *`);
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** The number that HEC's programs read as "missing". */
const HEC_MISSING = -901;

/** Date and time the way HEC writes them, at the END of the interval. Midnight is 24:00 of the day that ends. */
export function hecRain(record: WeatherRecord): string {
  const lines = ['Date,Time,Precipitation (mm)'];
  for (const [i, row] of record.rows.entries()) {
    const end = record.start + i * record.every + (record.step === 'hour' ? 0 : 24);
    const midnight = end % 24 === 0;
    const [year, month, day, hour] = partsOf(midnight ? end - 24 : end);
    lines.push(`${two(day)}${MONTHS[month - 1]}${year},${midnight ? '24:00' : `${two(hour)}:00`},${valueAt(row, rainField(record.step)) ?? HEC_MISSING}`);
  }
  return `${lines.join('\r\n')}\r\n`;
}
