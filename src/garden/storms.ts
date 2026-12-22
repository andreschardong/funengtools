// The same roof in each of ECCC's storms: from above, with the garden it needs on top, to scale. Each one is a button that picks its
// storm.
import { h, s } from '../shared/dom';
import { PERIODS } from '../shared/idf';
import { NB } from '../shared/words';
import type { StormSize } from './size';
import { areaName } from './words';
import type { Unit } from './words';

/** The roof is drawn as a square of this size. */
const ROOF = 100;

export interface StormRow {
  update: (sizes: readonly StormSize[], roof: number, years: number, unit: Unit) => void;
}

export function createStormRow(container: Element, onYears: (years: number) => void): StormRow {
  // The same seven buttons stay on the page, so that the one in use keeps the keyboard.
  const buttons = PERIODS.map((years) => {
    const garden = s('rect', { class: 'storm-garden' });
    const picture = s(
      'svg',
      { viewBox: `0 0 ${ROOF} ${ROOF}`, 'aria-hidden': 'true' },
      s('rect', { class: 'storm-roof', width: ROOF, height: ROOF }),
      s('path', { class: 'storm-ridge', d: `M0 ${ROOF / 2}H${ROOF}` }),
      garden,
    );
    const amount = h('span');
    const button = h('button', { type: 'button', class: 'other', value: years }, picture, h('strong', null, `${years}${NB}years`), ' ', amount);
    button.addEventListener('click', () => onYears(years));
    return { years, button, garden, amount };
  });
  container.replaceChildren(...buttons.map(({ button }) => h('li', null, button)));

  return {
    update(sizes, roof, chosen, unit) {
      buttons.forEach(({
        years, button, garden, amount,
      }, i) => {
        const area = sizes[i]?.size.area ?? 0;
        const side = Math.min(ROOF, ROOF * Math.sqrt(area / roof));
        for (const [name, value] of Object.entries({
          x: (ROOF - side) / 2, y: (ROOF - side) / 2, width: side, height: side,
        })) garden.setAttribute(name, value.toFixed(2));
        button.setAttribute('aria-pressed', String(years === chosen));
        if (area === 0) amount.textContent = 'none';
        else amount.textContent = area === Infinity ? 'too much' : areaName(area, unit);
      });
    },
  };
}
