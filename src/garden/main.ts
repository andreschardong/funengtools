import data from '../data/stations.json';
import { createCopyButton } from '../shared/copy';
import { byId, h, say } from '../shared/dom';
import { createEcho } from '../shared/echo';
import { createNumberField, stepFor } from '../shared/fields';
import type { NumberField } from '../shared/fields';
import { PERIODS, curveFor } from '../shared/idf';
import { gapAt } from '../shared/lengths';
import { whatIsMissing } from '../shared/missing';
import type { Reading } from '../shared/numbers';
import { createPlacePicker } from '../shared/place';
import { createPlay } from '../shared/play';
import { labelOf, parseStations } from '../shared/stations';
import type { Station } from '../shared/stations';
import { durationAdjective } from '../shared/words';
import { createGardenDrawing } from './drawing';
import { BARREL_LITRES, momentAt } from './garden';
import { createHoleTest } from './hole';
import { explain } from './how';
import {
  hoursToSoak, needFor, needsFor, rainOf, rangeFor, sizeFor, spillFor,
} from './size';
import type { Dip, Roof } from './size';
import { SOAK, TESTED, soakOf } from './soils';
import {
  MOST_BARRELS, SOIL_NAMES, readQuestion, writeQuestion,
} from './state';
import { createStormRow } from './storms';
import {
  DEEP, ROOF, UNITS, biggerThan, drySentence, headline, overflowSentence, pictureSentence, rainSentence, rangeSentence, readDeep,
  readRoof, readSoak, soilSentence, thumbSentence, waterSentence,
} from './words';
import type { Answer, Unit } from './words';

const stations = parseStations(data);
const stationById = new Map(stations.map((station) => [station.id, station]));
const question = readQuestion(location.search, (id) => stationById.has(id));
const stationNow = (): Station => stationById.get(question.station) as Station;

const verdict = byId('verdict');
const missing = byId('missing');
const [yearsField, unitField] = [byId<HTMLSelectElement>('years'), byId<HTMLSelectElement>('unit')];
const [barrelsField, soilField] = [byId<HTMLSelectElement>('barrels'), byId<HTMLSelectElement>('soil')];
const [roofInput, deepInput, soakInput] = [byId<HTMLInputElement>('roof'), byId<HTMLInputElement>('deep'), byId<HTMLInputElement>('soak')];
const rainButton = h('button', { type: 'button', class: 'button is-quiet' }, 'Let it rain');
const echo = createEcho(byId('announcement'));
const facts = {
  picture: byId('fact-picture'), rain: byId('fact-rain'), water: byId('fact-water'), dry: byId('fact-dry'), soil: byId('fact-soil'), overflow: byId('fact-overflow'), thumb: byId('fact-thumb'), range: byId('fact-range'),
};
type Fact = keyof typeof facts;

/** The button just used is gone from the page. Without a new place, the keyboard would start again from the top. */
const goToAnswer = (): void => verdict.focus({ preventScroll: true });

/** What is typed, as numbers, or the first thing that is wrong with it. */
function readNumbers(): { roof: Roof; dip: Dip } | string {
  const [roof, deep, soak] = [readRoof(question.roof, question.unit), readDeep(question.deep), readSoak(question.soak)];
  for (const [input, read] of [[roofInput, roof], [deepInput, deep], [soakInput, soak]] as const) input.setAttribute('aria-invalid', String(!read.ok));
  if (!roof.ok) return roof.problem;
  if (!deep.ok) return deep.problem;
  if (!soak.ok) return soak.problem;
  return {
    roof: { area: roof.value * UNITS[question.unit].metres, barrels: question.barrels * BARREL_LITRES },
    dip: { depth: deep.value * 10, soak: soak.value },
  };
}

/** The facts that make sense for a garden, for none at all, and where none is big enough. */
function factsFor({ size: { area } }: Answer): readonly Fact[] {
  if (area === 0) return ['water'];
  return area === Infinity ? ['rain', 'dry', 'soil'] : Object.keys(facts) as Fact[];
}

function showAnswer(answer: Answer, station: Station): void {
  const { years, roof, dip } = answer;
  const shown = factsFor(answer);
  say(verdict, headline(answer, question.unit));
  for (const [name, fact] of Object.entries(facts)) (fact.closest('p') as HTMLElement).hidden = !shown.includes(name as Fact);
  if (shown.includes('picture')) say(facts.picture, pictureSentence(answer, question.unit));
  if (shown.includes('rain')) say(facts.rain, rainSentence(answer));
  if (shown.includes('water')) say(facts.water, waterSentence(answer, needFor({ ...roof, barrels: 0 }, dip, station, years).area));
  if (shown.includes('dry')) say(facts.dry, drySentence(dip));
  if (shown.includes('soil')) say(facts.soil, soilSentence(dip));
  if (shown.includes('thumb')) say(facts.thumb, thumbSentence(answer));
}

let answer: Answer | null = null;
let frame = 0;
let resting = 0;

/** Shows the water at its highest, when the rain stops. */
function drawFull(): void {
  const minutes = answer?.size.rain.minutes ?? 0;
  garden.fill({ ...(answer ? momentAt(answer.size, answer.dip, minutes) : { barrels: 0, depth: 0 }), raining: true, minutes: null });
}

/** `moving` while a number is being typed: what is further down the page then waits for a pause, so slow phones keep up. */
function render(moving = false): void {
  window.cancelAnimationFrame(frame);
  play.stop();
  garden.rain(false);
  garden.play(false);
  const station = stationNow();
  const numbers = readNumbers();
  const gap = gapAt(station);
  answer = null;
  missing.hidden = true;
  if (typeof numbers === 'string') say(verdict, numbers);
  else if (gap !== null) {
    say(verdict, `No ${durationAdjective(gap)} data at ${station.name}`);
    missing.hidden = false;
    say(missing, 'The page tries every length of rain up to a day. ', ...whatIsMissing({
      station,
      minutes: gap,
      stations,
      isUsable: (other) => gapAt(other) === null,
      onUse: (other) => {
        place.pick(other);
        goToAnswer();
      },
    }));
  } else {
    const { roof, dip } = numbers;
    answer = {
      years: question.years, roof, dip, size: needFor(roof, dip, station, question.years),
    };
    showAnswer(answer, station);
  }
  document.body.classList.toggle('has-answer', answer !== null);
  for (const part of ['facts', 'how', 'others']) byId(part).hidden = answer === null;
  rainButton.disabled = answer === null;
  garden.update(answer && { ...answer, unit: question.unit });
  drawFull();

  const showRest = (): void => {
    hole.update(typeof numbers === 'string' ? null : numbers.dip.soak);
    if (!answer) return;
    const { years, roof, dip, size } = answer;
    row.update(needsFor(roof, dip, station), roof.area, years, question.unit);
    if (size.area > 0 && size.area < Infinity) {
      const bigger = biggerThan(years);
      say(facts.overflow, overflowSentence(bigger, bigger === null ? undefined : spillFor(size.area, roof, dip, station, bigger)));
      const slow = needFor(roof, { ...dip, soak: dip.soak / 2 }, station, years).area;
      say(facts.range, rangeSentence(rangeFor(roof, dip, station, years), curveFor(station.fits, size.rain.minutes)?.years ?? 0, slow, question.unit));
    }
    explain(byId('how-body'), {
      answer, unit: question.unit, station, sizeAt: (minutes) => sizeFor(rainOf(station, minutes, years), roof, dip),
    });
  };
  window.clearTimeout(resting);
  if (moving) resting = window.setTimeout(showRest, 150);
  else showRest();

  echo(
    () => {
      if (answer) return `${verdict.textContent}, in a ${question.years}-year storm at ${labelOf(station)}.`;
      return missing.hidden ? verdict.textContent ?? '' : `${verdict.textContent}. ${missing.textContent}`;
    },
    () => writeQuestion(question),
  );
}

function renderSoon(): void {
  window.cancelAnimationFrame(frame);
  frame = window.requestAnimationFrame(() => render(true));
}

// ---------------------------------------------------------------- the sentence
function setYears(years: number): void {
  question.years = years;
  yearsField.value = String(years);
  render();
}

const option = (value: string | number, text: string): HTMLOptionElement => h('option', { value }, text);
yearsField.replaceChildren(...PERIODS.map((years) => option(years, `${years}-year`)));
yearsField.value = String(question.years);
yearsField.addEventListener('change', () => setYears(Number(yearsField.value)));

unitField.replaceChildren(...Object.entries(UNITS).map(([id, { label }]) => option(id, label)));
unitField.value = question.unit;
unitField.addEventListener('change', () => {
  question.unit = unitField.value as Unit;
  render();
});

const barrelsName = (count: number): string => `${count === 0 ? 'no' : count} rain barrel${count > 1 ? 's' : ''}`;
barrelsField.replaceChildren(...Array.from({ length: MOST_BARRELS + 1 }, (_, count) => option(count, barrelsName(count))));
barrelsField.value = String(question.barrels);
barrelsField.addEventListener('change', () => {
  question.barrels = Number(barrelsField.value);
  render();
});

soilField.replaceChildren(...SOIL_NAMES.map(({ id, name }) => option(id, name)));
soilField.value = question.soil;
function setSoil(id: string, rate: number | null): void {
  question.soil = id;
  soilField.value = id;
  if (rate !== null) {
    question.soak = String(rate);
    soak.show(question.soak);
  }
  render();
}
soilField.addEventListener('change', () => setSoil(soilField.value, soakOf(soilField.value)));

const place = createPlacePicker({
  stations,
  start: stationNow(),
  onPick: (station) => {
    question.station = station.id;
    render();
  },
});

/** A blank for one of the question's numbers. */
const numberField = (
  input: HTMLInputElement, name: 'roof' | 'deep' | 'soak', read: (text: string) => Reading, reach: Pick<Parameters<typeof createNumberField>[1], 'step' | 'min' | 'max'>,
): NumberField => createNumberField(input, {
  ...reach,
  text: question[name],
  read: (text) => {
    const reading = read(text);
    return reading.ok ? reading.value : null;
  },
  onChange: (text) => {
    question[name] = text;
    renderSoon();
  },
});
numberField(roofInput, 'roof', (text) => readRoof(text, question.unit), {
  step: stepFor, min: () => Math.ceil(ROOF.least / UNITS[question.unit].metres), max: () => Math.floor(ROOF.most / UNITS[question.unit].metres),
});
numberField(deepInput, 'deep', readDeep, { step: () => 1, min: DEEP.least, max: DEEP.most });
const soak = numberField(soakInput, 'soak', readSoak, { step: stepFor, min: SOAK.least, max: SOAK.most });

// ---------------------------------------------------------------- the garden
const garden = createGardenDrawing(byId('garden'));
byId('garden').append(rainButton);
const row = createStormRow(byId('storms'), setYears);
/** The rain gets this share of the playing time, and the longer wait after it the rest. */
const RAIN_SHARE = 0.55;
const play = createPlay(rainButton, {
  length: 9000,
  onStart: () => {
    garden.play(true);
    garden.rain(true);
  },
  onShare: (share) => {
    if (!answer) return;
    const { size, dip } = answer;
    // Where the barrels hold it all, there is nothing to wait for after the rain.
    const rainShare = size.area === 0 ? 1 : RAIN_SHARE;
    const raining = share < rainShare;
    // It starts slowly, because the barrels are full so soon.
    const minutes = raining
      ? size.rain.minutes * (share / rainShare) ** 2
      : size.rain.minutes + (hoursToSoak(dip) * 60 * (share - rainShare)) / (1 - rainShare);
    garden.rain(raining);
    garden.fill({ ...momentAt(size, dip, minutes), raining, minutes });
  },
  onEnd: () => {
    garden.play(false);
    garden.rain(false);
    drawFull();
  },
});

const hole = createHoleTest((rate) => setSoil(TESTED.id, rate));

byId<HTMLFormElement>('question').addEventListener('submit', (event) => {
  event.preventDefault();
  if (matchMedia('(pointer: coarse)').matches && document.activeElement instanceof HTMLElement) document.activeElement.blur();
});

createCopyButton(byId<HTMLButtonElement>('copy'), () => writeQuestion(question));

render();
