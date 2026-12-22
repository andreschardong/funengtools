import data from '../data/stations.json';
import { createCopyButton } from '../shared/copy';
import { byId, h, say } from '../shared/dom';
import { createEcho } from '../shared/echo';
import { createNumberField } from '../shared/fields';
import { PERIODS, curveFor } from '../shared/idf';
import type { DepthCurve } from '../shared/idf';
import { pipeFor, pondFor } from '../shared/links';
import { whatIsMissing } from '../shared/missing';
import { createPlacePicker } from '../shared/place';
import { labelOf, parseStations } from '../shared/stations';
import type { Station } from '../shared/stations';
import { durationAdjective } from '../shared/words';
import { explain } from './how';
import { createPatchFields } from './patches';
import { createRack } from './rack';
import {
  LARGEST_SITE, peaksFor, raiseFor, siteOf,
} from '../shared/runoff';
import type { Part, Peak } from '../shared/runoff';
import { readCoefficient } from '../shared/runoff-words';
import { largestArea, readSite, writeSite } from './state';
import { SURFACES, UNITS } from '../shared/surfaces';
import type { Surface } from '../shared/surfaces';
import { createTimeHelper } from './time';
import {
  headline, picture, rainSentence, raiseSentence, rangeSentence, readArea, readMinutes, shareSentence,
} from './words';

const stations = parseStations(data);
const stationById = new Map(stations.map((station) => [station.id, station]));
const site = readSite(location.search, (id) => stationById.has(id));
const stationNow = (): Station => stationById.get(site.station) as Station;

const verdict = byId('verdict');
const missing = byId('missing');
const minutesInput = byId<HTMLInputElement>('minutes');
const yearsField = byId<HTMLSelectElement>('years');
const raise = byId<HTMLButtonElement>('raise');
const [pipe, pond] = [byId<HTMLAnchorElement>('pipe'), byId<HTMLAnchorElement>('pond')];
const echo = createEcho(byId('announcement'));
const facts = {
  big: byId('fact-big'), picture: byId('fact-picture'), rain: byId('fact-rain'), share: byId('fact-share'), raise: byId('fact-raise'), range: byId('fact-range'),
};

/** The button just used is gone from the page. Without a new place, the keyboard would start again from the top. */
const goToAnswer = (): void => verdict.focus({ preventScroll: true });

/** Reads the surfaces, marks what cannot be read, and gives the first problem instead of the parts. */
function readParts(): Part[] | string {
  let problem = '';
  const parts = site.patches.map((patch, i): Part => {
    const [area, coefficient] = [readArea(patch.area, largestArea(site.unit), UNITS[site.unit].label), readCoefficient(patch.coefficient)];
    const input = patches.inputs()[i];
    input?.area.setAttribute('aria-invalid', String(!area.ok));
    input?.coefficient.setAttribute('aria-invalid', String(!coefficient.ok));
    if (!area.ok) problem ||= area.problem;
    if (!coefficient.ok) problem ||= coefficient.problem;
    return area.ok && coefficient.ok ? { hectares: area.value * UNITS[site.unit].hectares, coefficient: coefficient.value } : { hectares: 0, coefficient: 0 };
  });
  return problem || parts;
}

function showAnswer(station: Station, minutes: number, curve: DepthCurve, parts: readonly Part[], peak: Peak): void {
  say(verdict, headline(peak.flow));
  facts.big.hidden = siteOf(parts).hectares <= LARGEST_SITE;
  say(facts.picture, picture(peak.flow));
  say(facts.rain, rainSentence(peak, minutes, station.name));
  say(facts.share, shareSentence(peak.coefficient, site.patches.map(({ surface }) => SURFACES.get(surface) as Surface)));
  const more = raiseFor(site.years) > 1;
  facts.raise.hidden = !more || !site.raise;
  raise.hidden = !more;
  if (more) say(facts.raise, raiseSentence(site.years));
  raise.textContent = site.raise ? 'Leave that out' : 'Add the usual extra for a storm this rare';
  say(facts.range, rangeSentence(peak, curve.years));
  pipe.href = pipeFor(peak.flow);
  // The pond tool adds the extra for a rare storm itself.
  const { hectares, coefficient } = siteOf(parts);
  const [first, ...others] = site.patches;
  const address = pondFor({
    hectares, coefficient, surface: first && !others.length ? first.surface : 'mix', station: station.id, years: site.years,
  });
  pond.hidden = address === null;
  if (address) pond.href = address;
}

let frame = 0;
let resting = 0;

/** `moving` while a number is being typed: what is further down the page then waits for a pause, so slow phones keep up. */
function render(moving = false): void {
  window.cancelAnimationFrame(frame);
  const station = stationNow();
  const parts = readParts();
  const minutes = readMinutes(site.minutes);
  minutesInput.setAttribute('aria-invalid', String(!minutes.ok));

  const curve = minutes.ok ? curveFor(station.fits, minutes.value) : null;
  const peaks = curve && minutes.ok && typeof parts !== 'string' ? peaksFor(parts, curve, minutes.value, site.raise) : null;
  const peak = peaks?.find(({ years }) => years === site.years);
  document.body.classList.toggle('has-answer', Boolean(peak));
  byId('facts').hidden = !peak;
  byId('how').hidden = !peak;
  missing.hidden = true;
  if (typeof parts === 'string') say(verdict, parts);
  else if (!minutes.ok) say(verdict, minutes.problem);
  else if (!curve) {
    say(verdict, `No ${durationAdjective(minutes.value)} data at ${station.name}`);
    missing.hidden = false;
    say(missing, ...whatIsMissing({
      station,
      minutes: minutes.value,
      stations,
      otherwise: 'type a longer time',
      onUse: (other) => {
        place.pick(other);
        goToAnswer();
      },
    }));
  } else if (peak) showAnswer(station, minutes.value, curve, parts, peak);
  rack.update(peaks, site.years);

  const showRest = (): void => {
    time.update(typeof parts === 'string' ? null : siteOf(parts), minutes.ok ? minutes.value : null);
    if (peak && peaks && curve && minutes.ok && typeof parts !== 'string') {
      explain(byId('how-body'), {
        station, parts, minutes: minutes.value, curve, peaks, peak, raise: site.raise,
      });
    }
  };
  window.clearTimeout(resting);
  if (moving) resting = window.setTimeout(showRest, 150);
  else showRest();

  echo(
    () => (peak ? `${verdict.textContent} in a ${site.years}-year storm at ${labelOf(station)}.` : `${verdict.textContent} ${missing.hidden ? '' : missing.textContent}`.trim()),
    () => writeSite(site),
  );
}

function renderSoon(): void {
  window.cancelAnimationFrame(frame);
  frame = window.requestAnimationFrame(() => render(true));
}

// ---------------------------------------------------------------- the sentence
function setYears(years: number): void {
  site.years = years;
  yearsField.value = String(years);
  render();
}
function setMinutes(minutes: number): void {
  site.minutes = String(minutes);
  minutesField.show(site.minutes);
  render();
}

const rack = createRack(byId('rack'), setYears);
const time = createTimeHelper(setMinutes);
const patches = createPatchFields(byId('patches'), byId<HTMLButtonElement>('add'), site, (moving) => (moving ? renderSoon() : render()));

yearsField.replaceChildren(...PERIODS.map((years) => h('option', { value: years }, `${years}-year`)));
yearsField.value = String(site.years);
yearsField.addEventListener('change', () => setYears(Number(yearsField.value)));

const minutesField = createNumberField(minutesInput, {
  text: site.minutes,
  read: (text) => {
    const read = readMinutes(text);
    return read.ok ? read.value : null;
  },
  step: () => 1,
  min: 5,
  max: 1440,
  onChange: (text) => {
    site.minutes = text;
    renderSoon();
  },
});

const place = createPlacePicker({
  stations,
  start: stationNow(),
  onPick: (station) => {
    site.station = station.id;
    render();
  },
});

raise.addEventListener('click', () => {
  site.raise = !site.raise;
  render();
});

byId<HTMLFormElement>('site').addEventListener('submit', (event) => {
  event.preventDefault();
  if (matchMedia('(pointer: coarse)').matches && document.activeElement instanceof HTMLElement) document.activeElement.blur();
});

createCopyButton(byId<HTMLButtonElement>('copy'), () => writeSite(site));

render();
