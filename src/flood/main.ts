import data from '../data/stations.json';
import { createCopyButton } from '../shared/copy';
import { byId, h, say } from '../shared/dom';
import { createEcho } from '../shared/echo';
import { createNumberField } from '../shared/fields';
import { PERIODS, curveFor } from '../shared/idf';
import { pipeFor } from '../shared/links';
import { fill, smallestFor } from '../shared/manning';
import type { Pipe } from '../shared/manning';
import { whatIsMissing } from '../shared/missing';
import { createPlacePicker } from '../shared/place';
import { createPlay } from '../shared/play';
import { peaksFor } from '../shared/runoff';
import { labelOf, parseStations } from '../shared/stations';
import type { Station } from '../shared/stations';
import { SURFACES } from '../shared/surfaces';
import type { Surface } from '../shared/surfaces';
import { durationAdjective, sizeName } from '../shared/words';
import { createStreetDrawing } from './drawing';
import { explain } from './how';
import {
  INLET_MINUTES, PIPE_ROUGHNESS, outcomeOf, outcomesOf,
} from './outcome';
import type { StormOutcome } from './outcome';
import {
  NEIGHBOURS, SIZES, readQuestion, writeQuestion,
} from './state';
import { createStormRow } from './storms';
import {
  aloneSentence, childSentence, dryName, headline, leavesSentence, readArea, readSlope, ruleSentence, splitSentence,
} from './words';

const stations = parseStations(data);
const stationById = new Map(stations.map((station) => [station.id, station]));
const question = readQuestion(location.search, (id) => stationById.has(id));
const stationNow = (): Station => stationById.get(question.station) as Station;

const verdict = byId('verdict');
const missing = byId('missing');
const [yearsField, surfaceField, sizeField] = [byId<HTMLSelectElement>('years'), byId<HTMLSelectElement>('surface'), byId<HTMLSelectElement>('size')];
const [areaInput, slopeInput] = [byId<HTMLInputElement>('area'), byId<HTMLInputElement>('slope')];
const rainButton = h('button', { type: 'button', class: 'button is-quiet' }, 'Let it rain');
const echo = createEcho(byId('announcement'));
const facts = {
  split: byId('fact-split'), rule: byId('fact-rule'), child: byId('fact-child'), alone: byId('fact-alone'), dry: byId('fact-dry'), leaves: byId('fact-leaves'),
};

/** The button just used is gone from the page. Without a new place, the keyboard would start again from the top. */
const goToAnswer = (): void => verdict.focus({ preventScroll: true });

/** Shows the paragraph that a fact is in, or takes it away. */
function show(fact: HTMLElement, shown: boolean): void {
  (fact.closest('p') as HTMLElement).hidden = !shown;
}

/** What would take the whole storm: a size to try here, or a look at the pipe tool for one that is bigger than these. */
function dryWay(flow: number, slope: number): HTMLElement | null {
  const size = smallestFor(flow, PIPE_ROUGHNESS, slope, SIZES);
  if (size === null) return h('a', { href: pipeFor(flow, slope) }, 'Find a pipe for it');
  const button = h('button', { type: 'button', class: 'text-button' }, `Try ${sizeName(size)}`);
  button.addEventListener('click', () => {
    setSize(size);
    goToAnswer();
  });
  return button;
}

/** The storm and the pipe on the page, or null while there is no answer. */
interface Answer {
  outcome: StormOutcome;
  outcomes: readonly StormOutcome[];
  pipe: Pipe;
}

function showAnswer({ outcome, outcomes, pipe }: Answer): void {
  const wet = outcome.street > 0;
  const { flow } = outcome.peak;
  say(verdict, headline(outcome));
  say(facts.split, splitSentence(outcome, fill(pipe, flow)?.level ?? null));
  for (const fact of [facts.rule, facts.child, facts.dry]) show(fact, wet);
  if (wet) {
    say(facts.rule, ruleSentence(outcome.water, question.years));
    say(facts.child, childSentence(outcome.water));
    const size = smallestFor(flow, PIPE_ROUGHNESS, pipe.slope, SIZES);
    say(facts.dry, dryName(size), ' ', dryWay(flow, pipe.slope));
  }
  say(facts.alone, aloneSentence(outcomes));
  say(facts.leaves, leavesSentence(outcomeOf(flow, pipe, 0.5)));
}

/** Puts a share of the storm's worst moment on the street. */
function draw({ outcome: { peak }, pipe }: Answer, share: number, minute: number | null): void {
  const flow = peak.flow * share;
  street.update(pipe.size, {
    outcome: outcomeOf(flow, pipe), inPipe: fill(pipe, flow), minute,
  });
}

let answer: Answer | null = null;
let frame = 0;
let resting = 0;

/** `moving` while a number is being typed: what is further down the page then waits for a pause, so slow phones keep up. */
function render(moving = false): void {
  window.cancelAnimationFrame(frame);
  play.stop();
  street.rain(false);
  const station = stationNow();
  const surface = SURFACES.get(question.surface) as Surface;
  const [area, slope] = [readArea(question.area), readSlope(question.slope)];
  for (const [input, read] of [[areaInput, area], [slopeInput, slope]] as const) input.setAttribute('aria-invalid', String(!read.ok));

  const curve = curveFor(station.fits, INLET_MINUTES);
  answer = null;
  missing.hidden = true;
  if (!area.ok) say(verdict, area.problem);
  else if (!slope.ok) say(verdict, slope.problem);
  else if (!curve) {
    say(verdict, `No ${durationAdjective(INLET_MINUTES)} data at ${station.name}`);
    missing.hidden = false;
    say(missing, ...whatIsMissing({
      station,
      minutes: INLET_MINUTES,
      stations,
      onUse: (other) => {
        place.pick(other);
        goToAnswer();
      },
    }));
  } else {
    const pipe: Pipe = { size: question.size, roughness: PIPE_ROUGHNESS, slope: slope.value };
    const outcomes = outcomesOf(peaksFor([{ hectares: area.value, coefficient: surface.typical }], curve, INLET_MINUTES, true), pipe);
    answer = { outcome: outcomes.find(({ peak }) => peak.years === question.years) as StormOutcome, outcomes, pipe };
    showAnswer(answer);
    row.update(outcomes, question.years);
  }
  document.body.classList.toggle('has-answer', answer !== null);
  for (const part of ['facts', 'how', 'others']) byId(part).hidden = answer === null;
  rainButton.disabled = answer === null;
  if (answer) draw(answer, 1, null);
  else street.update(question.size, null);

  const showRest = (): void => {
    if (answer && area.ok) {
      explain(byId('how-body'), {
        ...answer, hectares: area.value, surface, station,
      });
    }
  };
  window.clearTimeout(resting);
  if (moving) resting = window.setTimeout(showRest, 150);
  else showRest();

  echo(
    () => (answer ? `${verdict.textContent}, in a ${question.years}-year storm at ${labelOf(station)}.` : `${verdict.textContent} ${missing.hidden ? '' : missing.textContent}`.trim()),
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
function setSize(size: number): void {
  question.size = size;
  sizeField.value = String(size);
  render();
}

yearsField.replaceChildren(...PERIODS.map((years) => h('option', { value: years }, `${years}-year`)));
yearsField.value = String(question.years);
yearsField.addEventListener('change', () => setYears(Number(yearsField.value)));

surfaceField.replaceChildren(...NEIGHBOURS.map(({ id, name }) => h('option', { value: id }, name)));
surfaceField.value = question.surface;
surfaceField.addEventListener('change', () => {
  question.surface = surfaceField.value;
  render();
});

sizeField.replaceChildren(...SIZES.map((size) => h('option', { value: size }, sizeName(size))));
sizeField.value = String(question.size);
sizeField.addEventListener('change', () => setSize(Number(sizeField.value)));

const toRead = (read: typeof readArea) => (text: string): number | null => {
  const reading = read(text);
  return reading.ok ? reading.value : null;
};
createNumberField(areaInput, {
  text: question.area,
  read: toRead(readArea),
  step: () => 0.1,
  min: 0.1,
  max: 10,
  onChange: (text) => {
    question.area = text;
    renderSoon();
  },
});
createNumberField(slopeInput, {
  text: question.slope,
  read: toRead(readSlope),
  step: () => 0.1,
  min: 0.1,
  max: 20,
  onChange: (text) => {
    question.slope = text;
    renderSoon();
  },
});

const place = createPlacePicker({
  stations,
  start: stationNow(),
  onPick: (station) => {
    question.station = station.id;
    render();
  },
});

// ---------------------------------------------------------------- the street
const street = createStreetDrawing(byId('street'));
byId('street').append(rainButton);
const row = createStormRow(byId('storms'), setYears);
const play = createPlay(rainButton, {
  length: 6500,
  onStart: () => street.rain(true),
  // With the rational method, a storm as long as the inlet time makes the flow grow evenly until its worst moment.
  onShare: (share) => {
    if (answer) draw(answer, share, Math.floor(share * INLET_MINUTES));
  },
  onEnd: () => {
    street.rain(false);
    if (answer) draw(answer, 1, null);
  },
});

byId<HTMLFormElement>('question').addEventListener('submit', (event) => {
  event.preventDefault();
  if (matchMedia('(pointer: coarse)').matches && document.activeElement instanceof HTMLElement) document.activeElement.blur();
});

createCopyButton(byId<HTMLButtonElement>('copy'), () => writeQuestion(question));

render();
