// The slope of a pipe, worked out from how far it drops over its length.
import { byId, h, say } from '../shared/dom';
import { createNumberField, stepFor } from '../shared/fields';
import { slopeFor } from '../shared/manning';
import type { Pipe } from '../shared/manning';
import { sizeName, slopeName } from '../shared/words';
import { SLOWEST, readMetres, readSlope } from './words';

/** The flattest slope in % on which a full pipe still runs at a speed in m/s. */
export function flattestFor(size: number, roughness: number, speed: number): number {
  const litres = speed * (Math.PI / 4) * (size / 1000) ** 2 * 1000;
  return slopeFor(litres, size, roughness);
}

export interface SlopeHelper {
  /** `pipe` is null while the page has no answer, and `slope` while it cannot be read. */
  update: (pipe: Pipe | null, slope: number | null) => void;
}

export function createSlopeHelper(onSlope: (slope: number) => void): SlopeHelper {
  const [dropInput, lengthInput] = [byId<HTMLInputElement>('drop'), byId<HTMLInputElement>('length')];
  const [answer, clean] = [byId('slope-answer'), byId('slope-clean')];
  const use = byId<HTMLButtonElement>('slope-use');
  let used: number | null = null;
  let found: number | null = null;

  function show(): void {
    const [drop, length] = [readMetres(dropInput.value), readMetres(lengthInput.value)];
    dropInput.setAttribute('aria-invalid', String(drop === null));
    lengthInput.setAttribute('aria-invalid', String(length === null));
    const slope = drop !== null && length !== null ? Number(((drop / length) * 100).toPrecision(3)) : null;
    const read = slope === null ? null : readSlope(String(slope));
    found = read?.ok ? read.value : null;
    use.hidden = found === null;
    if (slope === null || !read) say(answer, 'Type a drop and a length in metres above 0.');
    else if (!read.ok) say(answer, h('strong', null, `That’s ${slopeName(slope)}.`), ` ${read.problem}`);
    else say(answer, h('strong', null, `That’s a ${slopeName(slope)} slope.`));
    if (found === null) return;
    use.disabled = found === used;
    use.textContent = found === used ? `Using ${slopeName(found)}` : `Use ${slopeName(found)}`;
  }

  for (const input of [dropInput, lengthInput]) {
    createNumberField(input, {
      text: input.value, read: readMetres, step: stepFor, min: 0.01, max: 100_000, onChange: show,
    });
  }
  byId<HTMLFormElement>('slope-form').addEventListener('submit', (event) => event.preventDefault());
  use.addEventListener('click', () => {
    if (found !== null) onSlope(found);
  });

  return {
    update(pipe, slope) {
      used = slope;
      show();
      clean.hidden = !pipe;
      if (pipe) say(clean, `A full ${sizeName(pipe.size)} pipe stays clean, at ${SLOWEST}\u00a0m/s, from a slope of ${slopeName(flattestFor(pipe.size, pipe.roughness, SLOWEST))}.`);
    },
  };
}
