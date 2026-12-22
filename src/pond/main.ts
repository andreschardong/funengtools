import data from '../data/stations.json';
import { createCopyButton } from '../shared/copy';
import { byId, h, say } from '../shared/dom';
import { createEcho } from '../shared/echo';
import { createNumberField, stepFor } from '../shared/fields';
import type { NumberField } from '../shared/fields';
import { PERIODS, curveFor } from '../shared/idf';
import type { DepthCurve } from '../shared/idf';
import { SHORTEST, gapAt } from '../shared/lengths';
import { POND_SITE, pipeFor } from '../shared/links';
import { whatIsMissing } from '../shared/missing';
import type { Reading } from '../shared/numbers';
import { createPlacePicker } from '../shared/place';
import { createPlay } from '../shared/play';
import { readCoefficient } from '../shared/runoff-words';
import { labelOf, parseStations } from '../shared/stations';
import type { Station } from '../shared/stations';
import { SURFACES, SURFACE_GROUPS, UNITS } from '../shared/surfaces';
import type { Unit } from '../shared/surfaces';
import { durationAdjective } from '../shared/words';
import { answerFor } from './answer';
import type { Answer } from './answer';
import { createPondDrawing } from './drawing';
import { historyOf, shareAt } from './history';
import type { History } from './history';
import { explain } from './how';
import { HOLDINGS } from './kinds';
import type { Kind } from './kinds';
import {
  needFor, needsFor, rainOf, rangeFor,
} from './need';
import type { Release, Site } from './need';
import {
  MIX, RELEASES, isTyped, readQuestion, typicalOf, writeQuestion,
} from './state';
import type { Shape } from './storage';
import { createStormRow } from './storms';
import {
  LARGEST_FLOW, deepSentence, emptySentence, headline, holeSentence, landSentence, leaveSentence, pictureSentence, rainSentence,
  rangeSentence, readArea, readDepth, readFlow,
} from './words';

const stations = parseStations(data);
const stationById = new Map(stations.map((station) => [station.id, station]));
const question = readQuestion(location.search, (id) => stationById.has(id));
const stationNow = (): Station => stationById.get(question.station) as Station;

const verdict = byId('verdict');
const missing = byId('missing');
const [yearsField, unitField, surfaceField] = [byId<HTMLSelectElement>('years'), byId<HTMLSelectElement>('unit'), byId<HTMLSelectElement>('surface')];
const [kindField, releaseField] = [byId<HTMLSelectElement>('kind'), byId<HTMLSelectElement>('release')];
const [areaInput, coefficientInput, depthInput, flowInput] = [byId<HTMLInputElement>('area'), byId<HTMLInputElement>('coefficient'), byId<HTMLInputElement>('depth'), byId<HTMLInputElement>('flow')];
const flowPiece = byId('flow-piece');
const rainButton = h('button', { type: 'button', class: 'button is-quiet' }, 'Let it rain');
const pipe = byId<HTMLAnchorElement>('pipe');
const echo = createEcho(byId('announcement'));
const facts = {
  picture: byId('fact-picture'), leave: byId('fact-leave'), land: byId('fact-land'), rain: byId('fact-rain'), hole: byId('fact-hole'), empty: byId('fact-empty'), deep: byId('fact-deep'), range: byId('fact-range'),
};

/** The button just used is gone from the page. Without a new place, the keyboard would start again from the top. */
const goToAnswer = (): void => verdict.focus({ preventScroll: true });

/** Shows the paragraph that a fact is in, or takes it away. */
function show(fact: HTMLElement, shown: boolean): void {
  (fact.closest('p') as HTMLElement).hidden = !shown;
}

interface Numbers {
  site: Site;
  shape: Shape;
  release: Release;
}

/** What is typed, as numbers, or the first thing that is wrong with it. */
function readNumbers(): Numbers | string {
  const [area, coefficient, depth, flow] = [readArea(question.area, question.unit), readCoefficient(question.coefficient), readDepth(question.depth, question.kind), readFlow(question.flow)];
  for (const [input, read] of [[areaInput, area], [coefficientInput, coefficient], [depthInput, depth], [flowInput, flow]] as const) input.setAttribute('aria-invalid', String(!read.ok));
  if (!area.ok) return area.problem;
  if (!coefficient.ok) return coefficient.problem;
  if (!depth.ok) return depth.problem;
  const { release: kind } = question;
  let release: Release;
  if (kind === 'flow' || kind === 'rate') {
    if (!flow.ok) return flow.problem;
    release = { kind, flow: flow.value };
  } else release = { kind };
  const { shape, metres } = HOLDINGS[question.kind];
  return {
    site: { hectares: area.value * UNITS[question.unit].hectares, coefficient: coefficient.value, raise: true },
    shape: { ...shape, depth: depth.value * metres },
    release,
  };
}

function showAnswer(answer: Answer, { site, shape, release }: Numbers): void {
  const { held, kind } = answer;
  say(verdict, headline(answer));
  say(facts.leave, leaveSentence(answer, release));
  for (const [name, fact] of Object.entries(facts)) show(fact, name === 'leave' || held !== null);
  pipe.href = pipeFor(answer.need.release);
  pipe.hidden = !held;
  if (!held) return;
  say(facts.picture, pictureSentence(held));
  say(facts.land, landSentence({ ...answer, held }, site.hectares));
  say(facts.rain, rainSentence(answer, held));
  say(facts.hole, holeSentence(answer, held));
  say(facts.empty, emptySentence(answer, held));
  say(facts.deep, deepSentence(kind, shape.depth));
}

let answer: Answer | null = null;
let history: History | null = null;
let frame = 0;
let resting = 0;

/** Shows the water at its highest. */
function drawFull(): void {
  pond.fill({ share: answer?.held ? 1 : 0, inflow: answer?.held?.rain.inflow ?? 0, minutes: null });
}

/** `moving` while a number is being typed: what is further down the page then waits for a pause, so slow phones keep up. */
function render(moving = false): void {
  window.cancelAnimationFrame(frame);
  play.stop();
  pond.rain(false);
  pond.play(false);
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
    const { site, shape, release } = numbers;
    answer = answerFor(needFor(site, station, question.years, release, shape), question.kind, shape);
    showAnswer(answer, numbers);
  }
  const held = answer?.held ?? null;
  history = answer && held ? historyOf(held.room, answer.shape, held.rain.inflow, answer.need.release) : null;
  document.body.classList.toggle('has-answer', answer !== null);
  for (const part of ['facts', 'how', 'others']) byId(part).hidden = answer === null;
  rainButton.disabled = held === null;
  pond.update(answer);
  drawFull();

  const showRest = (): void => {
    if (!answer || typeof numbers === 'string') return;
    const { site, shape, release } = numbers;
    const { need: { years, coefficient } } = answer;
    const rainAt = (minutes: number, storm = years, ground = coefficient) => rainOf(curveFor(station.fits, minutes) as DepthCurve, minutes, storm, { hectares: site.hectares, coefficient: ground });
    row.update(needsFor(site, station, release, shape).map((need) => answerFor(need, question.kind, shape)), site.hectares, years);
    if (answer.held) say(facts.range, rangeSentence(rangeFor(site, station, years, release, shape), curveFor(station.fits, answer.held.rain.minutes)?.years ?? 0));
    explain(byId('how-body'), {
      answer, release, hectares: site.hectares, coefficient: site.coefficient, station, surface: SURFACES.get(question.surface)?.name ?? null, rainAt, fieldRain: (storm) => rainAt(SHORTEST, storm),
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

surfaceField.replaceChildren(
  ...SURFACE_GROUPS.map(({ label, surfaces }) => h('optgroup', { label }, ...surfaces.map(({ id, name }) => option(id, name)))),
  option(MIX.id, MIX.name),
);
surfaceField.value = question.surface;
surfaceField.addEventListener('change', () => {
  question.surface = surfaceField.value;
  question.coefficient = String(typicalOf(question.surface));
  coefficient.show(question.coefficient);
  render();
});

kindField.replaceChildren(...Object.entries(HOLDINGS).map(([id, { where }]) => option(id, where)));
kindField.value = question.kind;
const showDepthUnit = (): void => {
  const { unit } = HOLDINGS[question.kind];
  byId('depth-unit').textContent = unit;
  depthInput.setAttribute('aria-label', `Depth of the water in ${unit === 'cm' ? 'centimetres' : 'metres'}`);
};
showDepthUnit();
kindField.addEventListener('change', () => {
  const before = HOLDINGS[question.kind];
  question.kind = kindField.value as Kind;
  const now = HOLDINGS[question.kind];
  // A depth in metres stays between a pond and a tank. Metres of water on a parking lot would make no sense.
  if (now.unit !== before.unit || !readDepth(question.depth, question.kind).ok) {
    question.depth = now.usual;
    depth.show(question.depth);
  }
  showDepthUnit();
  render();
});

releaseField.replaceChildren(...RELEASES.map(({ kind, name }) => option(kind, name)));
releaseField.value = question.release;
const showFlow = (): void => {
  flowPiece.hidden = !isTyped(question.release);
};
showFlow();
releaseField.addEventListener('change', () => {
  question.release = releaseField.value as Release['kind'];
  // The first number to type over is the flow that the page already works with.
  const area = readArea(question.area, question.unit);
  if (isTyped(question.release) && answer && area.ok) {
    const each = question.release === 'rate' ? area.value * UNITS[question.unit].hectares : 1;
    question.flow = String(Math.max(0.1, Number((answer.need.release / each).toPrecision(3))));
    flow.show(question.flow);
  }
  showFlow();
  render();
});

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
  input: HTMLInputElement, name: 'area' | 'coefficient' | 'depth' | 'flow', read: (text: string) => Reading, reach: Pick<Parameters<typeof createNumberField>[1], 'step' | 'min' | 'max'>,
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
numberField(areaInput, 'area', (text) => readArea(text, question.unit), {
  step: stepFor, min: () => POND_SITE.least / UNITS[question.unit].hectares, max: () => POND_SITE.most / UNITS[question.unit].hectares,
});
const coefficient = numberField(coefficientInput, 'coefficient', readCoefficient, { step: () => 0.01, min: 0.01, max: 1 });
const depth = numberField(depthInput, 'depth', (text) => readDepth(text, question.kind), {
  step: () => (HOLDINGS[question.kind].unit === 'cm' ? 1 : 0.1), min: () => HOLDINGS[question.kind].least, max: () => HOLDINGS[question.kind].most,
});
const flow = numberField(flowInput, 'flow', readFlow, { step: stepFor, min: 0.1, max: LARGEST_FLOW });

// ---------------------------------------------------------------- the pond
const pond = createPondDrawing(byId('pond'));
byId('pond').append(rainButton);
const row = createStormRow(byId('storms'), setYears);
/** The rain gets this share of the playing time, and the longer wait after it the rest. */
const RAIN_SHARE = 0.45;
const play = createPlay(rainButton, {
  length: 9000,
  onStart: () => {
    pond.play(true);
    pond.rain(true);
  },
  onShare: (share) => {
    if (!history || !answer?.held) return;
    const raining = share < RAIN_SHARE;
    const levels = raining ? history.filling : history.emptying;
    const [start, end] = [levels[0]?.minutes ?? 0, levels.at(-1)?.minutes ?? 0];
    const minutes = start + (end - start) * (raining ? share / RAIN_SHARE : (share - RAIN_SHARE) / (1 - RAIN_SHARE));
    pond.rain(raining);
    pond.fill({ share: shareAt(levels, minutes), inflow: raining ? answer.held.rain.inflow : 0, minutes });
  },
  onEnd: () => {
    pond.play(false);
    pond.rain(false);
    drawFull();
  },
});

byId<HTMLFormElement>('question').addEventListener('submit', (event) => {
  event.preventDefault();
  if (matchMedia('(pointer: coarse)').matches && document.activeElement instanceof HTMLElement) document.activeElement.blur();
});

createCopyButton(byId<HTMLButtonElement>('copy'), () => writeQuestion(question));

render();
