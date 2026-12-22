// The same site in each of ECCC's storms: from above, with the water it has to hold, to scale. Each one is a button that picks its
// storm.
import { h, s } from '../shared/dom';
import { PERIODS } from '../shared/idf';
import { NB } from '../shared/words';
import type { Answer } from './answer';
import { volumeName } from './words';

/** The site is drawn as a square of this size. */
const SITE = 100;

export interface StormRow {
  update: (answers: readonly Answer[], hectares: number, years: number) => void;
}

export function createStormRow(container: Element, onYears: (years: number) => void): StormRow {
  // The same seven buttons stay on the page, so that the one in use keeps the keyboard.
  const buttons = PERIODS.map((years) => {
    const water = s('rect', { class: 'storm-water' });
    const picture = s(
      'svg',
      { viewBox: `0 0 ${SITE} ${SITE}`, 'aria-hidden': 'true' },
      s('rect', { class: 'storm-site', width: SITE, height: SITE }),
      water,
    );
    const amount = h('span');
    const button = h('button', { type: 'button', class: 'other', value: years }, picture, h('strong', null, `${years}${NB}years`), ' ', amount);
    button.addEventListener('click', () => onYears(years));
    return { years, button, water, amount };
  });
  container.replaceChildren(...buttons.map(({ button }) => h('li', null, button)));

  return {
    update(answers, hectares, chosen) {
      const scale = SITE / Math.sqrt(hectares * 10_000);
      buttons.forEach(({
        years, button, water, amount,
      }, i) => {
        const answer = answers[i];
        if (!answer) return;
        const { held, kind } = answer;
        // Puddles are drawn as one, as big as all of them.
        const side = held && kind === 'lot' ? Math.sqrt(held.footprint.area) : 0;
        const [length, width] = held ? [side || held.footprint.length, side || held.footprint.width].map((metres) => Math.min(metres * scale, SITE)) as [number, number] : [0, 0];
        for (const [name, value] of Object.entries({
          x: (SITE - length) / 2, y: (SITE - width) / 2, width: length, height: width,
        })) water.setAttribute(name, value.toFixed(2));
        button.setAttribute('aria-pressed', String(years === chosen));
        amount.textContent = held ? volumeName(held.room.volume) : 'none';
      });
    },
  };
}
