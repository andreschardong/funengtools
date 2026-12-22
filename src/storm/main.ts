import data from '../data/stations.json';
import {
  byId, h, selectOnEntry, unbroken,
} from '../dom';
import type { Child } from '../dom';
import { createCombobox } from './combobox';
import type { Suggestion } from './combobox';
import { createGauge } from './gauge';
import { explain } from './how';
import { createMap } from './map';
import type { StormMap } from './map';
import {
  DURATIONS, OFFERED_DURATIONS, curveFor, periodOf, rangeOf,
} from './rarity';
import type { DepthCurve, Period } from './rarity';
import { createPlaceSearch } from './search';
import {
  labelOf, nearestStation, parseStations, parseTowns, recordLength,
} from './stations';
import type { Nearest, Station } from './stations';
import { readStorm, writeStorm } from './state';
import type { Storm } from './state';
import {
  PROVINCES, WORLD_RECORD_MM, durationAdjective, durationName, headline, kilometres, millimetres, oneYear, overMortgage, rangeSentence,
  rankIn, rankSentence, readDepth,
} from './words';

const stations = parseStations(data);
const stationById = new Map(stations.map((station) => [station.id, station]));
const stationOf = (storm: Storm): Station => stationById.get(storm.station) as Station;

const storm = readStorm(location.search, (id) => stationById.has(id));

const form = byId<HTMLFormElement>('storm');
const depthField = byId<HTMLInputElement>('depth');
const minutesField = byId<HTMLSelectElement>('minutes');
const stationField = byId<HTMLInputElement>('station');
const verdict = byId('verdict');
const missing = byId('missing');
const meaning = byId('facts');
const announcement = byId('announcement');
const placeNote = byId('place-note');
const how = byId('how-body');
/** Replaces what an element says. */
const say = (element: Element, ...parts: Child[]): void => {
  element.replaceChildren(...parts.flatMap((part) => (typeof part === 'string' ? unbroken(part) : [part])).filter((part) => part !== null && part !== undefined && part !== false).map((part) => (part instanceof Node ? part : String(part))));
};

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
  const has = OFFERED_DURATIONS.filter((offered) => curveFor(station.fits, offered));
  const shortest = has[0];
  const all = has.length === OFFERED_DURATIONS.filter((offered) => offered >= (shortest ?? 0)).length;
  const coverage = shortest !== undefined && all && shortest > minutes
    ? `ECCC’s analysis there starts at ${durationName(shortest)}. `
    : 'ECCC’s analysis there skips this duration. ';
  const next = nearestStation(stations, station, (other) => curveFor(other.fits, minutes) !== null);
  if (!next) {
    say(missing, coverage);
    return;
  }
  const button = h('button', { type: 'button', class: 'text-button' }, `Use ${labelOf(next.station)}`);
  button.addEventListener('click', () => {
    setStation(next.station);
    goToAnswer();
  });
  say(missing, coverage, button, ` instead, ${kilometres(next.km)} away, or choose another duration.`);
}

let map: StormMap | null = null;
let mapInView = false;
let curve: DepthCurve | null = null;
let curveIsFor = '';
let frame = 0;
let resting = 0;
let announcing = 0;
let addressing = 0;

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
  depthField.setAttribute('aria-invalid', String(!read.ok && curve !== null));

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

  // Dragging and typing change the answer many times a second. Say and save only where it settles.
  window.clearTimeout(announcing);
  announcing = window.setTimeout(() => {
    const text = answered ? `${verdict.textContent} at ${labelOf(station)}.` : `${verdict.textContent} ${missing.textContent}`.trim();
    if (announcement.textContent !== text) announcement.textContent = text;
  }, 700);
  window.clearTimeout(addressing);
  addressing = window.setTimeout(() => {
    const address = writeStorm(storm);
    // Browsers limit how often a page may do this, and refusing is harmless.
    try {
      if (address && address !== location.search) history.replaceState(null, '', address);
    } catch { /* keep the old address */ }
  }, 300);
}

function renderSoon(): void {
  window.cancelAnimationFrame(frame);
  frame = window.requestAnimationFrame(() => render(true));
}

function fitDepthField(): void {
  depthField.style.width = `${Math.max(2, depthField.value.length) + 0.9}ch`;
}

function setDepth(mm: number): void {
  storm.depth = String(mm);
  depthField.value = storm.depth;
  fitDepthField();
  renderSoon();
}

/** Counts the places asked for, so that a location that arrives late can tell that it is no longer wanted. */
let placeRequests = 0;

function setStation(station: Station, note = ''): void {
  placeRequests += 1;
  storm.station = station.id;
  picker.show(labelOf(station));
  placeNote.textContent = note;
  render();
}

// ---------------------------------------------------------------- the sentence
const gauge = createGauge(byId('gauge'), setDepth);

depthField.value = storm.depth;
fitDepthField();
depthField.addEventListener('input', () => {
  storm.depth = depthField.value;
  fitDepthField();
  renderSoon();
});
selectOnEntry(depthField);
depthField.addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
  const read = readDepth(storm.depth);
  if (!read.ok) return;
  event.preventDefault();
  const step = (event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 10 : 1);
  setDepth(Number(Math.min(Math.max(read.mm + step, 0.1), WORLD_RECORD_MM).toFixed(2)));
});

minutesField.replaceChildren(...OFFERED_DURATIONS.map((minutes) => h('option', { value: minutes }, durationName(minutes))));
minutesField.value = String(storm.minutes);
minutesField.addEventListener('change', () => {
  storm.minutes = Number(minutesField.value);
  render();
});

const search = createPlaceSearch(stations);
let townsLoading: Promise<void> | null = null;
const loadTowns = (): Promise<void> => {
  townsLoading ??= import('../data/towns.json').then((towns) => search.addTowns(parseTowns(towns.default)), () => {
    // Stations still work without towns; try again the next time the field is used.
    townsLoading = null;
  });
  return townsLoading;
};

/** Beyond this the closest gauge says little about the place. */
const FAR_KM = 50;
const closestNote = (place: string, { km }: Nearest): string => (km > FAR_KM
  ? `The closest station to ${place} is ${kilometres(km)} away. Storms can be very different that far apart.`
  : `The closest station to ${place}, ${kilometres(km)} away.`);

const suggest = (text: string): Suggestion[] => search.find(text).map((match) => {
  if (match.kind === 'station') {
    const { station } = match;
    return {
      title: station.name, detail: `${PROVINCES[station.province]}, ${recordLength(station)} years of data`, pick: () => setStation(station),
    };
  }
  const { town, nearest } = match;
  return {
    title: town.name,
    detail: `${PROVINCES[town.province]}, ${kilometres(nearest.km)} from ${nearest.station.name}`,
    pick: () => setStation(nearest.station, closestNote(labelOf(town), nearest)),
  };
});
const picker = createCombobox({
  input: stationField,
  list: byId('station-list'),
  suggest,
  onOpen: loadTowns,
  onType: () => {
    placeRequests += 1;
    placeNote.textContent = '';
  },
});
picker.show(labelOf(stationOf(storm)));

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (matchMedia('(pointer: coarse)').matches) depthField.blur();
});

// ---------------------------------------------------------------- location and link
const locate = byId<HTMLButtonElement>('locate');
locate.hidden = !('geolocation' in navigator);
locate.addEventListener('click', () => {
  placeNote.textContent = 'Finding the closest station…';
  placeRequests += 1;
  const request = placeRequests;
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    if (request !== placeRequests) return;
    const nearest = nearestStation(stations, { lat: coords.latitude, lon: coords.longitude });
    if (nearest) setStation(nearest.station, closestNote('you', nearest));
  }, ({ code, PERMISSION_DENIED }) => {
    if (request !== placeRequests) return;
    placeNote.textContent = code === PERMISSION_DENIED
      ? 'Your browser is keeping your location private. Type a town or station instead.'
      : 'Your location isn’t available right now. Type a town or station instead.';
  }, { timeout: 12_000, maximumAge: 600_000 });
});

const copy = byId<HTMLButtonElement>('copy');
let copied = 0;
copy.addEventListener('click', () => {
  const address = new URL(writeStorm(storm) ?? '', location.href.split(/[?#]/)[0]).href;
  const show = (text: string): void => {
    copy.textContent = text;
    window.clearTimeout(copied);
    copied = window.setTimeout(() => {
      copy.textContent = 'Copy link to this storm';
    }, 2500);
  };
  const failed = (): void => show('Copying is blocked. Use the address bar.');
  if (navigator.clipboard) navigator.clipboard.writeText(address).then(() => show('Link copied'), failed);
  else failed();
});

render();

// The outlines of the map are only needed further down the page.
void import('../data/canada.json').then(({ default: canada }) => {
  map = createMap({
    frame: byId('map'), legend: byId('legend'), summary: byId('map-summary'), area: byId<HTMLSelectElement>('area'), table: byId('map-table'),
  }, stations, canada, (station) => setStation(station));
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
