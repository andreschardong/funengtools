// The soil test: how fast a hole full of water empties says how fast the garden will.
import { byId, say } from '../shared/dom';
import { createNumberField, stepFor } from '../shared/fields';
import { numeral, readNumber } from '../shared/numbers';
import { NB } from '../shared/words';
import { SOAK } from './soils';
import { soakName } from './words';

/** The Toronto region's guide divides what a test finds by this, or by more where the soil changes further down. */
const SAFETY = 2.5;
/** mm that the water may drop. */
const DROP = { least: 1, most: 1000 } as const;
/** Minutes that it may take. */
const TIME = { least: 1, most: 2880 } as const;

export function readIn(text: string, { least, most }: { least: number; most: number }): number | null {
  const typed = readNumber(text, /\s*(mm|min(utes)?)\.?$/i);
  return typed.ok && typed.value >= least && typed.value <= most ? typed.value : null;
}

/** mm/h to count on, from how far the water dropped, or null for soil that hardly soaks up any. */
export function soakFrom(drop: number, minutes: number): number | null {
  const soak = Number(((drop * 60) / minutes / SAFETY).toPrecision(2));
  return soak < SOAK.least ? null : Math.min(soak, SOAK.most);
}

export function holeSentence(drop: number, minutes: number): string {
  const measured = `That’s ${soakName((drop * 60) / minutes)}.`;
  const soak = soakFrom(drop, minutes);
  if (soak === null) return `${measured} In soil this slow, the water would stand in a garden for days.`;
  return `${measured} The Toronto region’s guide divides a test like this by at least ${SAFETY}, to be safe. So count on ${soakName(soak)}.`;
}

export interface HoleTest {
  /** What the garden's soil soaks up now, in mm/h, or null while that cannot be read. */
  update: (soak: number | null) => void;
}

export function createHoleTest(onSoak: (soak: number) => void): HoleTest {
  const [dropInput, minutesInput] = [byId<HTMLInputElement>('drop'), byId<HTMLInputElement>('minutes')];
  const answer = byId('hole-answer');
  const [use, see] = [byId<HTMLButtonElement>('hole-use'), byId('hole-see')];
  let used: number | null = null;
  let found: number | null = null;

  function show(): void {
    const [drop, minutes] = [readIn(dropInput.value, DROP), readIn(minutesInput.value, TIME)];
    dropInput.setAttribute('aria-invalid', String(drop === null));
    minutesInput.setAttribute('aria-invalid', String(minutes === null));
    found = drop !== null && minutes !== null ? soakFrom(drop, minutes) : null;
    if (drop === null) say(answer, `Type how far the water dropped, from ${DROP.least} to ${numeral(DROP.most, 0)}${NB}mm.`);
    else if (minutes === null) say(answer, `Type how long that took, from ${TIME.least} to ${numeral(TIME.most, 0)}${NB}minutes.`);
    else say(answer, holeSentence(drop, minutes));
    use.hidden = found === null;
    see.hidden = found === null || found !== used;
    if (found === null) return;
    use.textContent = `${found === used ? 'Using' : 'Use'} ${soakName(found)}`;
    use.disabled = found === used;
  }

  for (const [input, { least, most }] of [[dropInput, DROP], [minutesInput, TIME]] as const) {
    createNumberField(input, {
      text: input.value, read: (text) => readIn(text, { least, most }), step: stepFor, min: least, max: most, onChange: show,
    });
  }
  byId<HTMLFormElement>('hole-form').addEventListener('submit', (event) => event.preventDefault());
  use.addEventListener('click', () => {
    if (found !== null) onSoak(found);
  });

  return {
    update(soak) {
      used = soak;
      show();
    },
  };
}
