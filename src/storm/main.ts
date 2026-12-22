import data from '../data/stations.json';
import { createCopyButton } from '../shared/copy';
import { byId, h, say } from '../shared/dom';
import type { Child } from '../shared/dom';
import { createEcho } from '../shared/echo';
import { createNumberField } from '../shared/fields';
import { createGauge } from '../shared/gauge';
import { DURATIONS, curveFor } from '../shared/idf';
import type { DepthCurve } from '../shared/idf';
import { whatIsMissing } from '../shared/missing';
import { createPlacePicker } from '../shared/place';
import { OFFERED_DURATIONS, periodOf, rangeOf } from '../shared/rarity';
import type { Period } from '../shared/rarity';
import { headline, rangeSentence } from '../shared/rarity-words';
import { labelOf, parseStations } from '../shared/stations';
import type { Station } from '../shared/stations';
import { durationAdjective, durationName, millimetres } from '../shared/words';
import { explain } from './how';
import { createMap } from './map';
import type { StormMap } from './map';
import { readStorm, writeStorm } from './state';
import type { Storm } from './state';
import {
  WORLD_RECORD_MM, oneYear, overMortgage, rankIn, rankSentence, readDepth,
} from './words';

const stations = parseStations(data);
const stationById = new Map(stations.map((station) => [station.id, station]));
const stationOf = (storm: Storm): Station => stationById.get(storm.station) as Station;

const storm = readStorm(location.search, (id) => stationById.has(id));

const form = byId<HTMLFormElement>('storm');
const depthInput = byId<HTMLInputElement>('depth');
const minutesField = byId<HTMLSelectElement>('minutes');
const verdict = byId('verdict');
const missing = byId('missing');
const meaning = byId('facts');
const echo = createEcho(byId('announcement'));
const how = byId('how-body');

// ---------------------------------------------------------------- yearly records, one small file for each station
interface YearlyRecord {
  years: number[];
  /** For each of DURATIONS, one value for each year. */
  maxima: ((number | null)[] | null)[];
}
const records = new Map<string, YearlyRecord | 'loading' | 'failed'>();

function loadRecord(id: string): void {
  records.set(id, 'loading');
  fetch(`/data/years/${id}.json`)
    .then((response) => {
      if (!response.ok) throw new Error(String(response.status));
      return response.json() as Promise<YearlyRecord>;
    })
    .then((record) => records.set(id, record), () => records.set(id, 'failed'))
    .then(() => {
      if (id === storm.station) showRecord();
    });
}

function recordFact(station: Station, minutes: number, depth: number): Child[] {
  const index = (DURATIONS as readonly number[]).indexOf(minutes);
  if (index < 0) return [`ECCC keeps no yearly ${durationAdjective(minutes)} record, only ones for its nine durations.`];
  const record = records.get(station.id);
  if (record === undefined || record === 'loading') return ['looking up the heaviest rain of each year…'];
  if (record === 'failed') {
    const retry = h('button', { type: 'button', class: 'text-button' }, 'Try again');
    retry.addEventListener('click', () => {
      loadRecord(station.id);
      showRecord();
      goToAnswer();
    });
    return ['the yearly record didn’t load. ', retry];
  }
  const rank = rankIn({ years: record.years, maxima: record.maxima[index] ?? [] }, depth);
  if (!rank) return ['there are no yearly values for this duration.'];
  const most = h('button', { type: 'button', class: 'text-button' }, millimetres(rank.most));
  most.addEventListener('click', () => {
    setDepth(rank.most);
    render();
    goToAnswer();
  });
  return [`${rankSentence(rank, depth)} `, rank.most === depth ? millimetres(rank.most) : most, ` in ${rank.mostYear}.`];
}

// ---------------------------------------------------------------- the answer
const facts = {
  oneYear: byId('fact-one-year'), mortgage: byId('fact-mortgage'), record: byId('fact-record'), range: byId('fact-range'),
};

/** The button just used is gone from the page. Without a new place, the keyboard would start again from the top. */
const goToAnswer = (): void => verdict.focus({ preventScroll: true });

/** Fills in the yearly record when it arrives, and touches nothing else the reader may be using. */
function showRecord(): void {
  const read = readDepth(storm.depth);
  if (read.ok && curve !== null) say(facts.record, ...recordFact(stationOf(storm), storm.minutes, read.mm));
}

function showAnswer(station: Station, minutes: number, depth: number, curve: DepthCurve, period: Period): void {
  say(verdict, headline(period));
  say(facts.oneYear, oneYear(period, minutes));
  say(facts.mortgage, overMortgage(period));
  say(facts.record, ...recordFact(station, minutes, depth));
  say(facts.range, rangeSentence(rangeOf(curve, depth), curve.years));
}

/** The station has no data for this duration: say what it does have, and offer the closest station that can answer. */
function showMissing(station: Station, minutes: number): void {
  say(verdict, `No ${durationAdjective(minutes)} data at ${station.name}`);
  say(missing, ...whatIsMissing({
    station,
    minutes,
    stations,
    otherwise: 'choose another duration',
    onUse: (other) => {
      place.pick(other);
      goToAnswer();
    },
  }));
}

let map: StormMap | null = null;
let mapInView = false;
let curve: DepthCurve | null = null;
let curveIsFor = '';
let frame = 0;
let resting = 0;

/** `moving` while the depth is being typed or dragged: what is off the screen then waits for a pause, so slow phones keep up. */
function render(moving = false): void {
  window.cancelAnimationFrame(frame);
  const station = stationOf(storm);
  const { minutes } = storm;
  const read = readDepth(storm.depth);
  const depth = read.ok ? read.mm : null;

  if (curveIsFor !== `${station.id} ${minutes}`) {
    curveIsFor = `${station.id} ${minutes}`;
    curve = curveFor(station.fits, minutes);
    for (const option of minutesField.options) {
      const value = Number(option.value);
      option.disabled = value !== minutes && curveFor(station.fits, value) === null;
    }
    missing.hidden = curve !== null;
    missing.replaceChildren();
    if (curve === null) showMissing(station, minutes);
  }
  const answered = curve !== null && depth !== null;
  depthInput.setAttribute('aria-invalid', String(!read.ok && curve !== null));

  document.body.classList.toggle('has-answer', answered);
  meaning.hidden = !answered;
  byId('how').hidden = !answered;
  if (curve !== null && !read.ok) say(verdict, read.problem);
  if (curve !== null && depth !== null) showAnswer(station, minutes, depth, curve, periodOf(curve, depth));
  gauge.update(curve, depth);

  const showRest = (): void => {
    if (curve !== null && depth !== null) explain(how, station, minutes, curve, depth, periodOf(curve, depth));
    map?.update(depth, minutes, station);
  };
  window.clearTimeout(resting);
  if (moving) {
    resting = window.setTimeout(showRest, 150);
    if (mapInView) map?.update(depth, minutes, station);
  } else {
    showRest();
  }
  if (!records.has(station.id)) loadRecord(station.id);

  echo(
    () => (answered ? `${verdict.textContent} at ${labelOf(station)}.` : `${verdict.textContent} ${missing.textContent}`.trim()),
    () => writeStorm(storm),
  );
}

function renderSoon(): void {
  window.cancelAnimationFrame(frame);
  frame = window.requestAnimationFrame(() => render(true));
}

function setDepth(mm: number): void {
  storm.depth = String(mm);
  depthField.show(storm.depth);
  renderSoon();
}

// ---------------------------------------------------------------- the sentence
const gauge = createGauge(byId('gauge'), setDepth);

const depthField = createNumberField(depthInput, {
  text: storm.depth,
  read: (text) => {
    const read = readDepth(text);
    return read.ok ? read.mm : null;
  },
  step: () => 1,
  min: 0.1,
  max: WORLD_RECORD_MM,
  onChange: (text) => {
    storm.depth = text;
    renderSoon();
  },
});

minutesField.replaceChildren(...OFFERED_DURATIONS.map((minutes) => h('option', { value: minutes }, durationName(minutes))));
minutesField.value = String(storm.minutes);
minutesField.addEventListener('change', () => {
  storm.minutes = Number(minutesField.value);
  render();
});

const place = createPlacePicker({
  stations,
  start: stationOf(storm),
  onPick: (station) => {
    storm.station = station.id;
    render();
  },
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (matchMedia('(pointer: coarse)').matches) depthInput.blur();
});

createCopyButton(byId<HTMLButtonElement>('copy'), () => writeStorm(storm));

render();

// The outlines of the map are only needed further down the page.
void import('../data/canada.json').then(({ default: canada }) => {
  map = createMap({
    frame: byId('map'), legend: byId('legend'), summary: byId('map-summary'), area: byId<HTMLSelectElement>('area'), table: byId('map-table'),
  }, stations, canada, (station) => place.pick(station));
  document.body.classList.add('has-map');
  new IntersectionObserver((entries) => {
    mapInView = entries.some((entry) => entry.isIntersecting);
  }).observe(byId('map'));
  const read = readDepth(storm.depth);
  map.update(read.ok ? read.mm : null, storm.minutes, stationOf(storm));
}, () => {
  // Some browsers never ask again for a file that failed, so only a reload helps. The address brings the storm back.
  const reload = h('button', { type: 'button', class: 'text-button' }, 'Reload the page');
  reload.addEventListener('click', () => location.reload());
  say(byId('map-summary'), 'The map didn’t load. ', reload, ' to try again.');
  document.body.classList.add('no-map');
});
