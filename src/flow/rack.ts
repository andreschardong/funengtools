// The drawing: a rack with one test tube for each of ECCC's storms, filled to the flow that storm sends off the site.
import { s } from '../shared/dom';
import { PERIODS } from '../shared/idf';
import { threeDigits } from '../shared/numbers';
import { flowName } from '../shared/words';
import type { Peak } from '../shared/runoff';

// In the units of the drawing, which is about as wide as a phone.
const WIDTH = 348;
const HEIGHT = 462;
const SLOT = 48;
const HALF = 14;
const RIM = 78;
const BOTTOM = 396;
const FLAG_Y = 50;
const middleOf = (i: number): number => (WIDTH - SLOT * PERIODS.length) / 2 + SLOT * (i + 0.5);

/**
 * How full the fullest tube is, from 0 to 1. The tubes always compare with each other in true proportion. The rack as a
 * whole fills up slowly with the size of the flow, from 1 litre a second to 10,000, so more water always looks like more.
 */
export const fullness = (largest: number): number => 0.3 + 0.67 * Math.min(1, Math.max(0, Math.log10(largest) / 4));

export interface Rack {
  /** Without peaks the tubes are empty. */
  update: (peaks: readonly Peak[] | null, years: number) => void;
}

export function createRack(container: Element, onYears: (years: number) => void): Rack {
  const glass = `M${-HALF} ${RIM}V${BOTTOM - HALF}a${HALF} ${HALF} 0 0 0 ${2 * HALF} 0V${RIM}`;
  const tubes = PERIODS.map((years, i) => {
    const water = s('g', { class: 'rack-water' }, s('rect', { x: -HALF, y: 0, width: 2 * HALF, height: BOTTOM }), s('path', { class: 'rack-surface', d: `M${-HALF} 0q7 4 14 0t14 0` }));
    const amount = s('text', { y: FLAG_Y });
    const tube = s(
      'g',
      { class: 'rack-tube', transform: `translate(${middleOf(i)} 0)` },
      s('rect', { class: 'rack-touch', x: -SLOT / 2, y: FLAG_Y - 26, width: SLOT, height: BOTTOM + 40 - FLAG_Y }),
      s('path', { class: 'rack-glass', d: `${glass}z` }),
      s('g', { 'clip-path': 'url(#inside-rack-tube)' }, water),
      s('path', { class: 'rack-outline', d: `M${-HALF - 5} ${RIM}h5${glass.slice(glass.indexOf('V'))}h5` }),
      s('path', { class: 'rack-flag', d: `M-19 ${FLAG_Y - 19}h38q5 0 5 5v18q0 5 -5 5h-13l-6 9l-6 -9h-13q-5 0 -5 -5v-18q0 -5 5 -5z` }),
      amount,
      s('rect', { class: 'rack-chosen', x: -20, y: BOTTOM + 6, width: 40, height: 26, rx: 5 }),
      s('text', { class: 'rack-years', y: BOTTOM + 24.5 }, String(years)),
    );
    tube.addEventListener('click', () => onYears(years));
    return { years, tube, water, amount };
  });
  const caption = s('text', { class: 'rack-caption', x: WIDTH / 2, y: 12 });
  const svg = s(
    'svg',
    { class: 'drawing rack', viewBox: `0 0 ${WIDTH} ${HEIGHT}`, role: 'img' },
    s('defs', null, s('clipPath', { id: 'inside-rack-tube' }, s('path', { d: `${glass}z` }))),
    s('path', { class: 'rack-bar', d: `M4 ${BOTTOM}V150M${WIDTH - 4} ${BOTTOM}V150M4 156H${WIDTH - 4}` }),
    s('path', { class: 'rack-base', d: `M6 ${BOTTOM - 6}h${WIDTH - 12}q6 0 6 6v32q0 6 -6 6h-${WIDTH - 12}q-6 0 -6 -6v-32q0 -6 6 -6z` }),
    ...tubes.map(({ tube }) => tube),
    caption,
    s('text', { class: 'rack-caption', x: WIDTH / 2, y: HEIGHT - 4 }, 'years between storms like it'),
  );
  container.replaceChildren(svg);

  return {
    update(peaks, chosen) {
      const largest = Math.max(...(peaks ?? []).map(({ flow }) => flow), 0);
      // One unit for all seven, or the numbers could not be compared.
      const cubic = flowName(largest).endsWith('m³/s');
      caption.textContent = cubic ? 'cubic metres a second' : 'litres a second';
      svg.classList.toggle('is-empty', !peaks);
      tubes.forEach(({
        years, tube, water, amount,
      }, i) => {
        const flow = peaks?.[i]?.flow ?? 0;
        const depth = largest > 0 ? (flow / largest) * fullness(largest) * (BOTTOM - RIM - 8) : 0;
        water.style.transform = `translateY(${BOTTOM - depth}px)`;
        amount.textContent = peaks ? threeDigits(cubic ? flow / 1000 : flow) : '';
        tube.classList.toggle('is-chosen', years === chosen);
      });
      const listed = (peaks ?? []).map(({ years, flow }) => `${flowName(flow)} in a ${years}-year storm`).join(', ');
      svg.setAttribute('aria-label', peaks ? `Test tubes filled to the flow of each storm: ${listed}.` : 'A rack of empty test tubes.');
    },
  };
}
