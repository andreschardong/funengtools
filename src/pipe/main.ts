import { createCopyButton } from '../shared/copy';
import { byId, h, say } from '../shared/dom';
import { createEcho } from '../shared/echo';
import { createNumberField, stepFor } from '../shared/fields';
import { flowName, sizeName } from '../shared/words';
import { createPipeDrawing } from './drawing';
import { explain } from './how';
import {
  MATERIALS, capacity, fill, shareOfFull, smallestFor,
} from '../shared/manning';
import type { Pipe } from '../shared/manning';
import { createSizeStrip, sizesAround } from './sizes';
import { createSlopeHelper } from './slope';
import {
  UNITS, materialOf, readQuestion, writeQuestion,
} from './state';
import type { Unit } from './state';
import {
  depthSentence, headline, limitSentence, otherWays, overflowSentence, readFlow, readRoughness, readSlope, roomSentence, speedSentence,
} from './words';

const question = readQuestion(location.search);

const verdict = byId('verdict');
const more = byId('more');
const [flowInput, roughnessInput, slopeInput] = [byId<HTMLInputElement>('flow'), byId<HTMLInputElement>('roughness'), byId<HTMLInputElement>('slope')];
const [unitField, materialField] = [byId<HTMLSelectElement>('unit'), byId<HTMLSelectElement>('material')];
const echo = createEcho(byId('announcement'));
const facts = {
  full: byId('fact-full'),
  fullTitle: byId('fact-full-title'),
  speed: byId('fact-speed'),
  limit: byId('fact-limit'),
  room: byId('fact-room'),
  other: byId('fact-other'),
  otherTitle: byId('fact-other-title'),
  street: byId('fact-street'),
};

/** The button just used is gone from the page. Without a new place, the keyboard would start again from the top. */
const goToAnswer = (): void => verdict.focus({ preventScroll: true });

/** Shows the paragraph that a fact is in, or takes it away. */
function show(fact: HTMLElement, shown: boolean): void {
  (fact.closest('p') as HTMLElement).hidden = !shown;
}

function useSmallest(size: number): HTMLElement {
  const button = h('button', { type: 'button', class: 'text-button' }, `Use ${sizeName(size)}`);
  button.addEventListener('click', () => {
    question.size = null;
    render();
    goToAnswer();
  });
  return button;
}

/** `smallest` is the smallest size that fits, and `below` the next one down. */
function showAnswer(pipe: Pipe, flow: number, smallest: number | null, below: number | null): void {
  const water = fill(pipe, flow);
  say(verdict, headline(smallest, question.size));
  more.hidden = smallest !== null || question.size !== null;
  if (!more.hidden) say(more, `The largest standard size, ${sizeName(pipe.size)}, carries ${flowName(capacity(pipe))} on this slope.`);

  facts.fullTitle.textContent = water ? 'How full?' : 'What happens?';
  say(facts.full, water ? depthSentence(water) : overflowSentence(pipe, flow));
  show(facts.speed, water !== null);
  if (water) say(facts.speed, speedSentence(water));
  say(facts.limit, limitSentence(pipe));
  show(facts.room, water !== null);
  say(facts.room, roomSentence(pipe, flow));

  const other = otherWays(pipe, flow, smallest, below);
  show(facts.other, other !== null);
  facts.otherTitle.textContent = other?.title ?? '';
  say(facts.other, other?.text ?? '', ...(smallest !== null && pipe.size !== smallest ? [' ', useSmallest(smallest)] : []));
  facts.street.hidden = pipe.size >= 300;
}

let frame = 0;
let resting = 0;

/** `moving` while a number is typed or the water is dragged: the working then waits for a pause, so slow phones keep up. */
function render(moving = false): void {
  window.cancelAnimationFrame(frame);
  const [flow, roughness, slope] = [readFlow(question.flow), readRoughness(question.roughness), readSlope(question.slope)];
  for (const [input, read] of [[flowInput, flow], [roughnessInput, roughness], [slopeInput, slope]] as const) input.setAttribute('aria-invalid', String(!read.ok));
  const { sizes } = materialOf(question.material);
  const answered = flow.ok && roughness.ok && slope.ok;

  document.body.classList.toggle('has-answer', answered);
  byId('facts').hidden = !answered;
  byId('how').hidden = !answered;
  byId('others').hidden = !answered;
  let explainIt: (() => void) | null = null;
  let shown: Pipe | null = null;
  if (!answered) {
    const [problem] = [flow, roughness, slope].flatMap((read) => (read.ok ? [] : [read.problem]));
    say(verdict, problem ?? '');
    more.hidden = true;
    drawing.update(null);
  } else {
    const litres = flow.value * UNITS[question.unit].litres;
    const on = { roughness: roughness.value, slope: slope.value };
    const smallest = smallestFor(litres, on.roughness, on.slope, sizes);
    const below = smallest === null ? null : sizes[sizes.indexOf(smallest) - 1] ?? null;
    const pipe: Pipe = { ...on, size: question.size ?? smallest ?? sizes.at(-1) as number };
    const water = fill(pipe, litres);
    shown = pipe;
    showAnswer(pipe, litres, smallest, below);
    drawing.update({
      size: pipe.size, material: question.material, water, needed: smallest,
    });
    const around = sizesAround(sizes, smallest, question.size).map((size) => ({ pipe: { ...on, size }, water: fill({ ...on, size }, litres) }));
    strip.update(around.map(({ pipe: { size }, water: inside }) => ({ size, water: inside })), pipe.size);
    explainIt = () => explain(byId('how-body'), {
      pipe, flow: litres, water, smallest, below, around,
    });
  }

  const showRest = (): void => {
    explainIt?.();
    slopeHelper.update(shown, slope.ok ? slope.value : null);
  };
  window.clearTimeout(resting);
  if (moving) resting = window.setTimeout(showRest, 150);
  else showRest();

  echo(() => `${verdict.textContent}${answered ? '.' : ''} ${more.hidden ? '' : more.textContent}`.trim(), () => writeQuestion(question));
}

function renderSoon(): void {
  window.cancelAnimationFrame(frame);
  frame = window.requestAnimationFrame(() => render(true));
}

// ---------------------------------------------------------------- the sentence
const toRead = (read: typeof readFlow) => (text: string): number | null => {
  const reading = read(text);
  return reading.ok ? reading.value : null;
};
const flowField = createNumberField(flowInput, {
  text: question.flow,
  read: toRead(readFlow),
  step: stepFor,
  min: 0.001,
  max: 1e8,
  onChange: (text) => {
    question.flow = text;
    renderSoon();
  },
});
const roughnessField = createNumberField(roughnessInput, {
  text: question.roughness,
  read: toRead(readRoughness),
  step: () => 0.001,
  min: 0.005,
  max: 0.1,
  onChange: (text) => {
    question.roughness = text;
    renderSoon();
  },
});
const slopeField = createNumberField(slopeInput, {
  text: question.slope,
  read: toRead(readSlope),
  step: (from) => (from < 0.995 ? 0.01 : 0.1),
  min: 0.01,
  max: 100,
  onChange: (text) => {
    question.slope = text;
    renderSoon();
  },
});

unitField.replaceChildren(...Object.entries(UNITS).map(([id, { label }]) => h('option', { value: id }, label)));
unitField.value = question.unit;
unitField.addEventListener('change', () => {
  // The same water in the other unit, so that nothing but the way it is written changes.
  const flow = readFlow(question.flow);
  const from = UNITS[question.unit].litres;
  question.unit = unitField.value as Unit;
  if (flow.ok) {
    question.flow = String(Number(((flow.value * from) / UNITS[question.unit].litres).toPrecision(7)));
    flowField.show(question.flow);
  }
  render();
});

materialField.replaceChildren(...MATERIALS.map(({ id, name }) => h('option', { value: id }, name)));
materialField.value = question.material;
materialField.addEventListener('change', () => {
  const material = materialOf(materialField.value);
  question.material = material.id;
  question.roughness = String(material.roughness);
  roughnessField.show(question.roughness);
  if (question.size !== null && !material.sizes.includes(question.size)) question.size = null;
  render();
});

// ---------------------------------------------------------------- the water and the sizes
const drawing = createPipeDrawing(byId('pipe'), (level) => {
  const [roughness, slope] = [readRoughness(question.roughness), readSlope(question.slope)];
  const size = question.size ?? shownSize();
  if (!roughness.ok || !slope.ok || size === null) return;
  // Raising the water means sending more of it through the same pipe, so the size stays.
  const litres = shareOfFull(level) * capacity({ size, roughness: roughness.value, slope: slope.value });
  question.size = size;
  question.flow = String(Number((litres / UNITS[question.unit].litres).toPrecision(3)));
  flowField.show(question.flow);
  renderSoon();
});

/** The size that the page picked, or null while there is no answer. */
function shownSize(): number | null {
  const [flow, roughness, slope] = [readFlow(question.flow), readRoughness(question.roughness), readSlope(question.slope)];
  if (!flow.ok || !roughness.ok || !slope.ok) return null;
  const { sizes } = materialOf(question.material);
  return smallestFor(flow.value * UNITS[question.unit].litres, roughness.value, slope.value, sizes) ?? sizes.at(-1) ?? null;
}

const strip = createSizeStrip(byId('sizes'), (size) => {
  question.size = size;
  render();
});

const slopeHelper = createSlopeHelper((slope) => {
  question.slope = String(slope);
  slopeField.show(question.slope);
  render();
});

byId<HTMLFormElement>('question').addEventListener('submit', (event) => {
  event.preventDefault();
  if (matchMedia('(pointer: coarse)').matches && document.activeElement instanceof HTMLElement) document.activeElement.blur();
});

createCopyButton(byId<HTMLButtonElement>('copy'), () => writeQuestion(question));

render();
