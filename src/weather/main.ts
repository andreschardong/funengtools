import { createCombobox } from '../shared/combobox';
import type { Suggestion } from '../shared/combobox';
import { createCopyButton } from '../shared/copy';
import { byId, h, say } from '../shared/dom';
import { numeral } from '../shared/numbers';
import { createPlaceSearch } from '../shared/search';
import type { PlaceSearch } from '../shared/search';
import { labelOf, nearestStation, parseTowns } from '../shared/stations';
import { PROVINCES, kilometres, millimetres } from '../shared/words';
import { download, fileName, workbook } from '../shared/xlsx';
import { fetchRows } from './eccc';
import type { Period } from './eccc';
import {
  MONTHS, csvOf, hecRain, sheetsOf, stampText, swmmClimate, swmmRain,
} from './files';
import {
  FLAGS, compareWithDaily, doubtsOf, monthsOf, recordOf, summaryOf, valueAt,
} from './record';
import type { Gap, Summary, WeatherRecord } from './record';
import {
  TORONTO, hasRain, parseWeatherStations, recordOf as spanOf, weightOf,
} from './stations';
import type { Step, WeatherStation } from './stations';

const verdict = byId('verdict');
const more = byId('more');
const warning = byId('warning');
const others = byId('others');
const problem = byId('problem');
const stationNote = byId('station-note');
const [stepField, fromField, toField] = [byId<HTMLSelectElement>('step'), byId<HTMLInputElement>('from'), byId<HTMLInputElement>('to')];
const show = (id: string, visible: boolean): void => {
  byId(id).hidden = !visible;
};
const today = (): string => new Date().toISOString().slice(0, 10);

// ---------------------------------------------------------------- the question
let station = TORONTO;
const isStep = (text: string | null): text is Step => text === 'hour' || text === 'day';
const isDay = (text: string | null): text is string => text !== null && /^\d{4}-\d\d-\d\d$/.test(text) && !Number.isNaN(Date.parse(text));

const asked = new URLSearchParams(location.search);
stepField.value = isStep(asked.get('every')) ? asked.get('every') as Step : 'hour';
fromField.value = isDay(asked.get('from')) ? asked.get('from') as string : '2024-07-01';
toField.value = isDay(asked.get('to')) ? asked.get('to') as string : '2024-07-31';
for (const field of [fromField, toField]) field.max = today();

const stepNow = (): Step => stepField.value as Step;
const yearOf = (day: string): number => Number(day.slice(0, 4));
const fits = (candidate: WeatherStation): boolean => (isDay(fromField.value) && isDay(toField.value)
  ? hasRain(candidate, stepNow(), yearOf(fromField.value), yearOf(toField.value))
  : candidate.rainSeen > 0);

let stations: WeatherStation[] = [];
let search: PlaceSearch<WeatherStation> | null = null;
let loading: Promise<void> | null = null;
/** The list of every station is large, so it comes when somebody starts looking for one. */
const loadStations = (): Promise<void> => {
  loading ??= Promise.all([
    fetch('/data/weather-stations.json').then((response) => {
      if (!response.ok) throw new Error(String(response.status));
      return response.json() as Promise<{ stations: unknown[] }>;
    }),
    import('../data/towns.json'),
  ]).then(([file, towns]) => {
    stations = parseWeatherStations(file);
    search = createPlaceSearch(stations, weightOf);
    search.addTowns(parseTowns(towns.default));
  }).catch(() => {
    loading = null;
    stationNote.textContent = 'The list of stations didn’t load. Check your connection and try again.';
  });
  return loading;
};

function pick(chosen: WeatherStation, note = ''): void {
  station = chosen;
  field.show(labelOf(chosen));
  stationNote.textContent = note || `${labelOf(chosen)} has ${spanOf(chosen)}.`;
}
const suggest = (text: string): Suggestion[] => (search?.find(text, fits) ?? []).map((match) => {
  if (match.kind === 'station') return { title: match.station.name, detail: `${PROVINCES[match.station.province] ?? match.station.province}, ${spanOf(match.station)}`, pick: () => pick(match.station) };
  const { town, nearest } = match;
  return {
    title: town.name,
    detail: `${PROVINCES[town.province]}, ${kilometres(nearest.km)} from ${nearest.station.name}`,
    pick: () => pick(nearest.station, `The closest station to ${labelOf(town)} with this kind of rain data, ${kilometres(nearest.km)} away. It has ${spanOf(nearest.station)}.`),
  };
});
const field = createCombobox({
  input: byId<HTMLInputElement>('station'), list: byId('station-list'), suggest, onOpen: loadStations, onType: () => {
    stationNote.textContent = '';
  },
});
field.show(labelOf(station));

const address = (): string => `?${new URLSearchParams({ station: station.id, every: stepNow(), from: fromField.value, to: toField.value })}`;

function readPeriod(): Period | null {
  const [from, to] = [fromField.value, toField.value];
  const wrong = !isDay(from) || !isDay(to) ? 'Pick both dates.'
    : from > to ? 'The first date is after the last one.'
      : from > today() ? 'That’s the future. ECCC only has the past.' : '';
  problem.textContent = wrong;
  for (const field of [fromField, toField]) field.toggleAttribute('aria-invalid', Boolean(wrong));
  if (wrong) for (const field of [fromField, toField]) field.setAttribute('aria-invalid', 'true');
  return wrong ? null : { from, to: to > today() ? today() : to };
}

// ---------------------------------------------------------------- the answer
const unit = (count: number, step: Step): string => `${numeral(count, 0)} ${step}${count === 1 ? '' : 's'}`;

const LONG = new Intl.DateTimeFormat('en-CA', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayName = (hours: number): string => LONG.format(hours * 3_600_000);
const hourName = (end: number): string => `${stampText(end - 1, true).slice(11)} to ${stampText(end, true).slice(11)} on ${dayName(end - 1)}`;

function headline({ slots, known, gaps }: Summary, step: Step): string {
  if (!known) return `No ${step === 'hour' ? 'hourly' : 'daily'} rain here.`;
  if (known === slots) return `All ${unit(slots, step)}, nothing missing.`;
  return `${unit(slots - known, step)} missing of ${numeral(slots, 0)}, in ${numeral(gaps.length, 0)} ${gaps.length === 1 ? 'gap' : 'gaps'}.`;
}

function details({ total, most, mostInDay, known }: Summary, step: Step): string {
  if (!known) return '';
  if (!most) return 'Not a drop in the hours it has.';
  const wettest = step === 'hour' ? `The wettest hour had ${millimetres(most.amount)}, ${hourName(most.stamp)}.` : `The wettest day was ${dayName(most.stamp)}, with ${millimetres(most.amount)}.`;
  const day = mostInDay ? ` The wettest 24 hours in a row had ${millimetres(mostInDay.amount)}.` : '';
  return `${millimetres(total)} in total. ${wettest}${day}`;
}

/** Offers the stations around that do have the rain. */
function offerOthers(step: Step, period: Period): void {
  void loadStations().then(() => {
    const [from, to] = [yearOf(period.from), yearOf(period.to)];
    const found: { station: WeatherStation; km: number }[] = [];
    for (let i = 0; i < 3; i += 1) {
      const next = nearestStation(stations, station, (other) => other.id !== station.id && hasRain(other, step, from, to) && !found.some((one) => one.station === other));
      if (next) found.push(next);
    }
    others.replaceChildren(...(found.length ? ['Close by, with rain:'] : []), ...found.map(({ station: other, km }) => {
      const button = h('button', { type: 'button', class: 'text-button' }, `${labelOf(other)}, ${kilometres(km)}`);
      button.addEventListener('click', () => {
        pick(other);
        void get();
      });
      return button;
    }));
    others.hidden = !found.length;
  });
}

function showGaps(summary: Summary, step: Step): void {
  const { gaps, known } = summary;
  show('gaps-part', known > 0);
  say(byId('gaps-lead'), gaps.length
    ? `In Excel and CSV these ${step}s are empty. SWMM will take them as dry.`
    : `Every ${step} has a number. Frame it.`);
  const text = (stamp: number): string => stampText(stamp, step === 'hour');
  const row = ({ first, last, count }: Gap): HTMLElement => h('tr', null, h('td', null, text(first)), h('td', null, text(last)), h('td', null, numeral(count, 0)));
  // The longest are the ones that matter.
  const sorted = [...gaps].sort((a, b) => b.count - a.count || a.first - b.first);
  const body = h('tbody', null, ...sorted.slice(0, 10).map(row));
  byId('gaps').replaceChildren(h('thead', null, h('tr', null, ...[step === 'hour' ? 'First missing hour, ending' : 'First missing day', step === 'hour' ? 'Last, ending' : 'Last', step === 'hour' ? 'Hours' : 'Days'].map((title) => h('th', { scope: 'col' }, title)))), body);
  show('gaps-scroll', gaps.length > 0);
  const all = byId('gaps-more');
  all.hidden = gaps.length <= 10;
  if (!all.hidden) {
    const button = h('button', { type: 'button', class: 'text-button' }, `Show all ${numeral(gaps.length, 0)} gaps, by date`);
    button.addEventListener('click', () => {
      body.replaceChildren(...gaps.map(row));
      all.hidden = true;
      byId('gaps-scroll').focus({ preventScroll: true });
    });
    all.replaceChildren(button);
  }
}

function showMonths(record: WeatherRecord, known: number): void {
  show('months-part', known > 0);
  const months = monthsOf(record);
  const years = [...new Set(months.map(({ year }) => year))];
  const short = record.step === 'hour' ? 'h' : 'd';
  say(byId('months-lead'), `Millimetres of rain and melted snow.${months.some(({ missing }) => missing) ? ` Where ${record.step}s are missing, their number is in red, and the real total may be higher.` : ''}`);
  const cell = (year: number, month: number): HTMLElement => {
    const found = months.find((one) => one.year === year && one.month === month);
    if (!found) return h('td');
    return h('td', { class: found.missing ? 'is-short' : null }, found.missing === found.slots ? '–' : numeral(found.total, 0), found.missing > 0 && h('span', { class: 'short' }, `${numeral(found.missing, 0)} ${short}`, h('span', { class: 'visually-hidden' }, ' missing')));
  };
  const used = MONTHS.map((name, month) => ({ name, month })).filter(({ month }) => months.some((one) => one.month === month));
  byId('months').replaceChildren(
    h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Year'), ...used.map(({ name }) => h('th', { scope: 'col' }, name)), used.length > 1 && h('th', { scope: 'col' }, 'Total'))),
    h('tbody', null, ...years.map((year) => {
      const own = months.filter((one) => one.year === year);
      return h('tr', null, h('th', { scope: 'row' }, year), ...used.map(({ month }) => cell(year, month)), used.length > 1 && h('td', { class: own.some(({ missing }) => missing) ? 'is-short' : null }, numeral(own.reduce((sum, { total }) => sum + total, 0), 0)));
    })),
  );
}

function showCheck(hours: WeatherRecord, days: WeatherRecord): void {
  const { days: count, hourly, daily, apart } = compareWithDaily(hours, days);
  show('check-part', count > 0);
  if (!count) return;
  const off = daily ? ((hourly - daily) / daily) * 100 : 0;
  say(byId('check-lead'), `Over the ${unit(count, 'day')} with both, the hours add up to ${millimetres(hourly)}, and ECCC’s daily record says ${millimetres(daily)}${Math.abs(off) >= 0.5 ? `, a difference of ${numeral(Math.abs(off), 0)}%` : ''}. ${apart.length
    ? `${unit(apart.length, 'day')} ${apart.length === 1 ? 'differs' : 'differ'} by more than 5${'\u00a0'}mm. The daily record is often from a better gauge or was corrected later, so look at those first.`
    : 'No day differs by more than 5\u00a0mm.'}`);
  show('check-scroll', apart.length > 0);
  byId('check').replaceChildren(
    h('thead', null, h('tr', null, ...['Day', 'Hours added up', 'Daily record'].map((title) => h('th', { scope: 'col' }, title)))),
    h('tbody', null, ...apart.slice(0, 10).map((one) => h('tr', null, h('th', { scope: 'row' }, stampText(one.day, false)), h('td', null, millimetres(one.hourly)), h('td', null, millimetres(one.daily))))),
  );
}

function showFiles(record: WeatherRecord, known: number): void {
  const { step, period } = record;
  const name = fileName(`${station.name}-${step === 'hour' ? 'hourly' : 'daily'}-${period.from}-to-${period.to}`);
  const text = (content: string, type = 'text/plain'): Promise<Blob> => Promise.resolve(new Blob([content], { type: `${type};charset=utf-8` }));
  const file = (title: string, ending: string, make: () => Promise<Blob>, ...about: Parameters<typeof h>[2][]): HTMLElement => {
    const button = h('button', { type: 'button', class: 'button' }, title);
    button.addEventListener('click', () => {
      button.disabled = true;
      void make().then((content) => download(content, `${name}${ending}`)).finally(() => {
        button.disabled = false;
      });
    });
    return h('li', null, button, h('p', null, ...about));
  };
  show('files-part', record.rows.some(Boolean));
  const temperatures = record.rows.some((row) => valueAt(row, 'MAX_TEMPERATURE') !== null);
  byId('files').replaceChildren(
    file('Excel', '.xlsx', () => workbook(sheetsOf(station, record, today())), `Every ${step}, with ${step === 'hour' ? 'temperature, wind, humidity and pressure' : 'rain, snow and temperatures'} where the station has them. The gaps and the monthly totals are on their own sheets.`),
    file('CSV', '.csv', () => text(csvOf(record), 'text/csv'), 'The same rows as plain text, for Python, R and everything else.'),
    ...(known ? [
      file('SWMM rain file', '-swmm.dat', () => text(swmmRain(station, record)), 'In the rain gauge, choose ', h('code', null, 'VOLUME'), ', interval ', h('code', null, step === 'hour' ? '1:00' : '24:00'), ', source ', h('code', null, 'FILE'), ', station ', h('code', null, station.id), ', units ', h('code', null, 'MM'), '.'),
      file('HEC-HMS and DSSVue', '-hec.csv', () => text(hecRain(record), 'text/csv'), `Date, time and millimetres. Paste it into a ${step === 'hour' ? '1-hour' : '1-day'} precipitation gauge, or import it with HEC-DSSVue as `, h('code', null, 'PER-CUM'), '.'),
    ] : []),
    ...(temperatures ? [file('SWMM climate file', '-swmm-climate.dat', () => text(swmmClimate(station, record)), 'Highest and lowest temperature of each day, for snowmelt and evaporation in a metric model.')] : []),
  );
}

let running: AbortController | null = null;
/** So that a slow answer to an old question never lands on a new one. */
async function get(): Promise<void> {
  const period = readPeriod();
  if (!period) return;
  running?.abort();
  const own = new AbortController();
  running = own;
  const step = stepNow();
  for (const id of ['files-part', 'gaps-part', 'months-part', 'check-part', 'warning', 'others']) show(id, false);
  show('stop-row', true);
  say(verdict, 'Asking ECCC…');
  more.textContent = '';
  history.replaceState(null, '', address());
  verdict.focus({ preventScroll: true });
  try {
    const raw = await fetchRows(station.id, step, period, {
      signal: own.signal, onProgress: (done, all) => {
        if (all > 1) more.textContent = `${done} of ${all} parts are here.`;
      },
    });
    const record = recordOf(raw, step, period);
    const summary = summaryOf(record);
    say(verdict, headline(summary, step));
    say(more, summary.known ? details(summary, step) : raw.length
      ? `${labelOf(station)} reports other weather for these dates, but not how much it rained.${step === 'hour' ? ' Its daily rain may be there: try “every day”.' : ''}`
      : `ECCC has no rows for ${labelOf(station)} on these dates. The station has ${spanOf(station)}.`);
    const doubts = [...doubtsOf(record)];
    const notes = [
      doubts.length ? `ECCC marked ${doubts.map(([letter, count]) => `${unit(count, step)} “${(FLAGS[letter] ?? `flag ${letter}`).replace(/;.*/, '').toLowerCase()}”`).join(' and ')}. The Excel file shows which.` : '',
      raw.length && period.to >= today() ? 'The last days are fresh, and ECCC may still change them.' : '',
    ].filter(Boolean);
    say(warning, notes.join(' '));
    show('warning', notes.length > 0);
    if (!summary.known) offerOthers(step, period);
    showFiles(record, summary.known);
    showGaps(summary, step);
    showMonths(record, summary.known);
    show('stop-row', false);
    if (step === 'hour' && summary.known) {
      // A second look for free: does the hourly gauge agree with the daily record? Without an answer the page is still right.
      const daily = await fetchRows(station.id, 'day', period, { signal: own.signal, onProgress: () => undefined }).catch(() => []);
      if (!own.signal.aborted) showCheck(record, recordOf(daily, 'day', period));
    }
  } catch {
    if (running !== own) return;
    show('stop-row', false);
    say(verdict, own.signal.aborted ? 'Stopped.' : 'ECCC isn’t answering.');
    say(more, own.signal.aborted ? 'Press “Get the data” to try again.' : 'Its data service has bad days too. Wait a minute and try again. Your question is still there.');
  }
}

byId<HTMLFormElement>('question').addEventListener('submit', (event) => {
  event.preventDefault();
  void get();
});
byId('stop').addEventListener('click', () => running?.abort());
createCopyButton(byId<HTMLButtonElement>('copy'), address);

// A link to some data opens with that data.
const linked = asked.get('station');
if (linked && linked !== TORONTO.id) {
  void loadStations().then(() => {
    const found = stations.find(({ id }) => id === linked.toUpperCase());
    if (found) {
      pick(found);
      void get();
    } else stationNote.textContent = `There’s no station with the climate ID ${linked}.`;
  });
} else if (linked) void get();
