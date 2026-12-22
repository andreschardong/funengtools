// The same water in the sizes around the answer, drawn to scale. Each one is a button that tries it.
import { h, s } from '../shared/dom';
import { percent } from '../shared/words';
import type { Fill } from './manning';
import { sizeName } from './words';

const SHOWN = 7;

/** Seven sizes in a row: two below the one that is needed, and the one being tried among them. */
export function sizesAround(sizes: readonly number[], needed: number | null, chosen: number | null): number[] {
  const last = sizes.length - SHOWN;
  const at = needed === null ? sizes.length : sizes.indexOf(needed);
  let start = Math.min(last, Math.max(0, at - 2));
  if (chosen !== null) {
    const tried = sizes.indexOf(chosen);
    if (tried < start || tried >= start + SHOWN) start = Math.min(last, Math.max(0, tried - 2));
  }
  return sizes.slice(start, start + SHOWN);
}

/** The water in a circle of radius 1 around 0, 0. */
export function waterPath(angle: number): string {
  const [x, y] = [Math.sin(angle / 2), Math.cos(angle / 2)].map((value) => Number(value.toFixed(4))) as [number, number];
  return `M${-x} ${y}A1 1 0 ${angle > Math.PI ? 1 : 0} 0 ${x} ${y}Z`;
}

export interface SizeStrip {
  update: (pipes: readonly { size: number; water: Fill | null }[], chosen: number | null) => void;
}

export function createSizeStrip(container: Element, onSize: (size: number) => void): SizeStrip {
  // The same seven buttons stay on the page, so that the one in use keeps the keyboard.
  const buttons = Array.from({ length: SHOWN }, () => {
    const water = s('path', { class: 'size-water' });
    const picture = s(
      'svg',
      { viewBox: '-1.12 -1.12 2.24 2.24', 'aria-hidden': 'true' },
      s('circle', { class: 'size-air', r: 1 }),
      water,
      s('circle', { class: 'size-wall', r: 1.05 }),
    );
    const [name, share] = [h('strong'), h('span')];
    const button = h('button', { type: 'button', class: 'size' }, picture, name, ' ', share);
    button.addEventListener('click', () => onSize(Number(button.value)));
    return { button, picture, water, name, share };
  });
  container.replaceChildren(...buttons.map(({ button }) => h('li', null, button)));

  return {
    update(pipes, chosen) {
      const largest = pipes.at(-1)?.size ?? 1;
      buttons.forEach(({
        button, picture, water, name, share,
      }, i) => {
        const pipe = pipes[i];
        if (!pipe) return;
        button.value = String(pipe.size);
        button.setAttribute('aria-pressed', String(pipe.size === chosen));
        button.classList.toggle('is-over', !pipe.water);
        picture.style.width = `calc(var(--largest) * ${(pipe.size / largest).toFixed(4)})`;
        water.setAttribute('d', pipe.water ? waterPath(pipe.water.angle) : 'M-1 0a1 1 0 0 0 2 0a1 1 0 0 0 -2 0Z');
        name.textContent = sizeName(pipe.size);
        share.textContent = pipe.water ? `${percent(pipe.water.level)} full` : 'too small';
      });
    },
  };
}
