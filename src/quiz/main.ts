import rounds from '../data/quiz.json';
import data from '../data/stations.json';
import { createCopier } from '../shared/copy';
import { byId, h, say } from '../shared/dom';
import { createGauge } from '../shared/gauge';
import type { Gauge } from '../shared/gauge';
import { toReduced } from '../shared/gumbel';
import { stormAt } from '../shared/links';
import { CLASSES, rangeOf } from '../shared/rarity';
import { rangeSentence } from '../shared/rarity-words';
import { labelOf, parseStations } from '../shared/stations';
import { durationName, millimetres } from '../shared/words';
import { createMemory } from './memory';
import { pointsFor, total } from './points';
import { anotherRound, readRound, roundOn, stormsOf } from './rounds';
import type { PastStorm, StormRow } from './rounds';
import {
  choiceName, clue, hundredSentence, pointsSentence, remark, result, summary, verdictOn,
} from './words';

const today = roundOn(new Date(), rounds.length);
const round = readRound(location.search, rounds.length) ?? today;
const storms = stormsOf(rounds[round - 1] as unknown as readonly StormRow[], new Map(parseStations(data).map((station) => [station.id, station])));
const memory = createMemory(storms.length);
const answers = memory.read(round);
const points = (): number[] => answers.map((answer, i) => pointsFor(answer, (storms[i] as PastStorm).rarity));

const question = byId('question');
const [storm, hint, choices, score] = [byId('storm'), byId('clue'), byId('choices'), byId('points')];
const [verdict, note, plate, facts] = [byId('verdict'), byId('note'), byId('gauge'), byId('facts')];
const [next, copy, more] = [byId<HTMLButtonElement>('next'), byId<HTMLButtonElement>('copy'), byId<HTMLAnchorElement>('more')];
const [hundred, range, everywhere] = [byId('fact-hundred'), byId('fact-range'), byId<HTMLAnchorElement>('fact-map')];

/** The answers are the blank in the sentence. The first class, an ordinary storm, is never asked for. */
const buttons = CLASSES.slice(1).map((_, i) => {
  const rarity = i + 1;
  const button = h('button', { type: 'button', class: `choice rarity-${rarity}`, 'aria-label': `${choiceName(rarity)} years` }, choiceName(rarity));
  button.addEventListener('click', () => answer(rarity));
  return button;
});
byId('choice-list').replaceChildren(...buttons);

/** One square for each storm, with its points once it has an answer. `at` is the storm on the page. */
function drawPoints(at: number): void {
  const given = points();
  score.replaceChildren(...storms.map((_, i) => {
    const value = given[i];
    return h(
      'li',
      { class: `point${value === undefined ? '' : ` is-${value}`}`, 'aria-current': i === at ? 'step' : null },
      h('span', { class: 'visually-hidden' }, `Storm ${i + 1}: `),
      value === undefined ? h('span', { class: 'visually-hidden' }, 'no answer yet') : value,
    );
  }));
}

let gauge: Gauge | null = null;
/** The storm on the page. */
let at = Math.min(answers.length, storms.length);

function showStorm(): void {
  const {
    station, year, minutes, depth, curve, period, rarity,
  } = storms[at] as PastStorm;
  const given = answers[at];
  const typical = curve.depth(toReduced(2));
  say(
    storm,
    h('span', null, `In ${year}, `, h('strong', null, millimetres(depth)), ' of rain'),
    ' ',
    h('span', null, 'fell in ', h('strong', null, durationName(minutes)), ' at'),
    ' ',
    h('span', null, h('strong', null, labelOf(station)), '.'),
  );
  say(hint, clue(typical, minutes));
  buttons.forEach((button, i) => {
    const isRight = i + 1 === rarity;
    button.disabled = given !== undefined;
    button.classList.toggle('is-right', given !== undefined && isRight);
    button.classList.toggle('is-wrong', given === i + 1 && !isRight);
  });
  drawPoints(at);
  document.body.classList.toggle('has-answer', given !== undefined);
  gauge ??= createGauge(plate);
  next.hidden = given === undefined;
  facts.hidden = given === undefined;
  if (given === undefined) {
    say(verdict, `Storm ${at + 1} of ${storms.length}`);
    say(note, `At least one of ${round === today ? 'today’s' : 'these'} five was a 100-year storm.`);
    gauge.ask(curve, depth);
    return;
  }
  const earned = pointsFor(given, rarity);
  say(verdict, verdictOn(earned, period));
  say(note, pointsSentence(earned));
  next.textContent = at + 1 < storms.length ? 'Next storm' : 'See your score';
  gauge.update(curve, depth);
  say(hundred, hundredSentence(curve.depth(toReduced(100)), typical, minutes));
  say(range, rangeSentence(rangeOf(curve, depth), curve.years));
  everywhere.href = stormAt(depth, minutes, station.id);
}

function showScore(): void {
  const given = points();
  const sum = total(given);
  say(storm, h('span', null, 'You scored ', h('strong', { class: 'blank' }, sum), ` out of ${2 * storms.length}.`));
  say(hint, remark(sum));
  choices.hidden = true;
  score.hidden = true;
  facts.hidden = true;
  next.hidden = true;
  copy.hidden = false;
  more.hidden = false;
  document.body.classList.remove('has-answer');
  const done = memory.done();
  more.href = `?round=${anotherRound(new Set([...done, today]), round, rounds.length)}`;
  say(verdict, round === today ? 'Five new storms tomorrow' : `That was round ${round}`);
  say(note, ...(round === today || done.has(today)
    ? ['Did a storm just pass over your place? ', h('a', { href: '/how-rare-was-that-storm/' }, 'See how rare it was'), '.']
    : ['Have you played ', h('a', { href: './' }, 'today’s five storms'), '?']));
  gauge = null;
  plate.classList.replace('gauge', 'card');
  plate.replaceChildren(
    h('h3', null, `Round ${round}`),
    h('ol', null, ...storms.map(({
      station, year, minutes, depth, period, rarity,
    }, i) => h(
      'li',
      null,
      h('span', { class: `point is-${given[i]}` }, given[i], h('span', { class: 'visually-hidden' }, given[i] === 1 ? ' point' : ' points')),
      h(
        'p',
        null,
        h('a', { href: stormAt(depth, minutes, station.id) }, `${labelOf(station)}, ${year}`),
        h('br'),
        summary(depth, minutes, period),
        answers[i] === rarity ? null : h('span', { class: 'card-guess' }, ` You said ${choiceName(answers[i] as number)}.`),
      ),
    ))),
  );
}

const show = (): void => (at < storms.length ? showStorm() : showScore());

function answer(rarity: number): void {
  if (answers.length !== at) return;
  answers.push(rarity);
  memory.write(round, answers);
  show();
  // The keyboard goes on from here, and a phone brings it into view.
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: 'nearest' });
}

next.addEventListener('click', () => {
  at += 1;
  show();
  question.focus({ preventScroll: true });
  question.scrollIntoView({ block: 'nearest' });
});
createCopier(copy, () => result(points(), new URL(`?round=${round}`, location.href).href), { copied: 'Result copied', blocked: 'Copying is blocked here.' });

show();
