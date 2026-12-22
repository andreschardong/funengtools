// How long the far corner takes to drain: typical times to choose from, or worked out from a distance and a slope.
import { byId, h, say } from '../shared/dom';
import { createNumberField, stepFor } from '../shared/fields';
import { numeral } from '../shared/numbers';
import { NB } from '../shared/words';
import { HARD_GROUND, airport, bransbyWilliams } from '../shared/runoff';
import type { Part } from '../shared/runoff';
import { readMetres, readSlope } from './words';

const FASTEST = 5;
const SLOWEST = 1440;

export interface Estimate {
  /** Whole minutes to use in the sentence, inside ECCC's durations. */
  minutes: number;
  /** What the formula itself gives. */
  exact: number;
  formula: string;
  /** Which sites that formula is for. */
  usual: string;
  other: { formula: string; exact: number };
}

/** The minutes by both formulas, with the one that suits the ground first. */
export function estimate({ hectares, coefficient }: Part, metres: number, slope: number): Estimate {
  const byAirport = { formula: 'the Airport formula', usual: `the usual one for C under ${HARD_GROUND}`, exact: airport(coefficient, metres, slope) };
  const byBransbyWilliams = { formula: 'the Bransby Williams formula', usual: `the usual one for C from ${HARD_GROUND} up`, exact: bransbyWilliams(hectares, metres, slope) };
  const [first, other] = coefficient < HARD_GROUND ? [byAirport, byBransbyWilliams] : [byBransbyWilliams, byAirport];
  return { ...first, minutes: Math.min(SLOWEST, Math.max(FASTEST, Math.round(first.exact))), other };
}

const minutesName = (exact: number): string => (exact < 1 ? `under 1${NB}minute` : `${numeral(exact, 0)}${NB}minute${Math.round(exact) === 1 ? '' : 's'}`);

export interface TimeHelper {
  /** `site` without the extra for rare storms; null while it cannot be read. */
  update: (site: Part | null, minutes: number | null) => void;
}

export function createTimeHelper(onMinutes: (minutes: number) => void): TimeHelper {
  const choices = [...document.querySelectorAll<HTMLButtonElement>('.choice')];
  for (const choice of choices) choice.addEventListener('click', () => onMinutes(Number(choice.value)));

  const answer = byId('time-answer');
  const use = byId<HTMLButtonElement>('time-use');
  const [metresInput, slopeInput] = [byId<HTMLInputElement>('metres'), byId<HTMLInputElement>('slope')];
  let site: Part | null = null;
  let minutes: number | null = null;
  let found: Estimate | null = null;

  function show(): void {
    const [metres, slope] = [readMetres(metresInput.value), readSlope(slopeInput.value)];
    metresInput.setAttribute('aria-invalid', String(metres === null));
    slopeInput.setAttribute('aria-invalid', String(slope === null));
    found = site && metres !== null && slope !== null ? estimate(site, metres, slope) : null;
    use.hidden = found === null;
    if (!found) {
      say(answer, site ? 'Type a distance in metres and a slope in % above 0.' : 'Fill in the site above first.');
      return;
    }
    const { exact, formula, usual, other } = found;
    const limit = exact < FASTEST - 0.5 ? ` ECCC’s data starts at ${FASTEST}${NB}minutes, so use that.` : '';
    say(answer, h('strong', null, `About ${minutesName(exact)}`), ` by ${formula}, ${usual}.${limit} ${other.formula.replace('the', 'The')} gives ${minutesName(other.exact)}.`);
    use.textContent = found.minutes === minutes ? `Using ${found.minutes}${NB}minutes` : `Use ${found.minutes}${NB}minutes`;
    use.disabled = found.minutes === minutes;
  }

  createNumberField(metresInput, {
    text: metresInput.value, read: readMetres, step: stepFor, min: 1, max: 100_000, onChange: show,
  });
  createNumberField(slopeInput, {
    text: slopeInput.value, read: readSlope, step: () => 0.1, min: 0.1, max: 100, onChange: show,
  });
  byId<HTMLFormElement>('time-form').addEventListener('submit', (event) => event.preventDefault());
  use.addEventListener('click', () => {
    if (found) onMinutes(found.minutes);
  });

  return {
    update(nextSite, nextMinutes) {
      site = nextSite;
      minutes = nextMinutes;
      for (const choice of choices) choice.setAttribute('aria-pressed', String(Number(choice.value) === minutes));
      show();
    },
  };
}
