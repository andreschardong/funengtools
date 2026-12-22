// The same street in each of ECCC's storms, drawn to scale. Each one is a button that puts its storm on the street.
import { h, s } from '../shared/dom';
import { PERIODS } from '../shared/idf';
import { NB } from '../shared/words';
import type { StormOutcome } from './outcome';
import { DEEPEST, STREET } from './street';
import { depthName } from './words';

// In centimetres, with the gutter at 20, 42.
const VIEW = { width: 62, height: 48 };
const GUTTER = { x: 20, y: 42 };
const CURB_TOP = GUTTER.y - STREET.curb * 100;

export interface StormRow {
  update: (outcomes: readonly StormOutcome[], years: number) => void;
}

export function createStormRow(container: Element, onYears: (years: number) => void): StormRow {
  const right = GUTTER.y - (VIEW.width - GUTTER.x) * STREET.crossSlope;
  // The same seven buttons stay on the page, so that the one in use keeps the keyboard.
  const buttons = PERIODS.map((years) => {
    const water = s('rect', { class: 'storm-water', x: 0, width: VIEW.width, height: VIEW.height });
    const picture = s(
      'svg',
      { viewBox: `0 0 ${VIEW.width} ${VIEW.height}`, 'aria-hidden': 'true' },
      s('rect', { class: 'storm-air', width: VIEW.width, height: VIEW.height }),
      water,
      s('path', { class: 'storm-ground', d: `M0 ${CURB_TOP}H${GUTTER.x - 1.4}L${GUTTER.x} ${GUTTER.y}L${VIEW.width} ${right}V${VIEW.height}H0Z` }),
      s('path', { class: 'storm-line', d: `M0 ${CURB_TOP}H${GUTTER.x - 1.4}L${GUTTER.x} ${GUTTER.y}L${VIEW.width} ${right}` }),
    );
    const depth = h('span');
    const button = h('button', { type: 'button', class: 'other', value: years }, picture, h('strong', null, `${years}${NB}years`), ' ', depth);
    button.addEventListener('click', () => onYears(years));
    return { years, button, water, depth };
  });
  container.replaceChildren(...buttons.map(({ button }) => h('li', null, button)));

  return {
    update(outcomes, chosen) {
      buttons.forEach(({
        years, button, water, depth,
      }, i) => {
        const outcome = outcomes[i];
        if (!outcome) return;
        const deep = outcome.water?.depth ?? DEEPEST;
        water.setAttribute('y', String(outcome.street > 0 ? GUTTER.y - deep * 100 : VIEW.height));
        button.setAttribute('aria-pressed', String(years === chosen));
        depth.textContent = outcome.street === 0 ? 'dry' : outcome.water ? depthName(deep).replace('less than', 'under') : `over ${DEEPEST * 100}${NB}cm`;
      });
    },
  };
}
