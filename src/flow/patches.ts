// The surfaces in the sentence: "2 ha of single-family homes C 0.4", and as many more as the site needs.
import { h } from '../shared/dom';
import { createNumberField, stepFor } from '../shared/fields';
import { MOST_PATCHES, largestArea } from './state';
import type { Patch, Site } from './state';
import { readCoefficient } from '../shared/runoff-words';
import { SURFACES, SURFACE_GROUPS, UNITS } from '../shared/surfaces';
import type { Unit } from '../shared/surfaces';
import { readArea } from './words';

export interface PatchFields {
  /** The fields of each surface, in the order of `site.patches`, so that the page can mark what it cannot read. */
  inputs: () => readonly { area: HTMLInputElement; coefficient: HTMLInputElement }[];
}

/** What a new surface starts as: the first of these that is not in the sentence yet. */
const NEXT = ['pavement', 'roof', 'clay-sloped', 'park', 'gravel', 'homes'];

export function createPatchFields(container: HTMLElement, add: HTMLButtonElement, site: Site, onChange: (moving: boolean) => void): PatchFields {
  let inputs: { area: HTMLInputElement; coefficient: HTMLInputElement }[] = [];

  function rowFor(patch: Patch, i: number): HTMLElement {
    // With one surface the labels need no numbers.
    const which = site.patches.length > 1 ? ` of surface ${i + 1}` : '';
    const field = (label: string): HTMLInputElement => h('input', {
      class: 'blank number', type: 'text', inputmode: 'decimal', enterkeyhint: 'done', 'aria-label': `${label}${which}`, 'aria-describedby': 'verdict',
    });
    const area = field('Area');
    const largest = largestArea(site.unit);
    createNumberField(area, {
      text: patch.area,
      read: (text) => {
        const read = readArea(text, largest, '');
        return read.ok ? read.value : null;
      },
      step: stepFor,
      min: 0.001,
      max: largest,
      onChange: (text) => {
        patch.area = text;
        onChange(true);
      },
    });

    const coefficient = field('Runoff coefficient');
    const shown = createNumberField(coefficient, {
      text: patch.coefficient,
      read: (text) => {
        const read = readCoefficient(text);
        return read.ok ? read.value : null;
      },
      step: () => 0.01,
      min: 0.01,
      max: 1,
      onChange: (text) => {
        patch.coefficient = text;
        onChange(true);
      },
    });

    const surface = h(
      'select',
      { class: 'blank', 'aria-label': `Surface${which && ` ${i + 1}`}` },
      ...SURFACE_GROUPS.map(({ label, surfaces }) => h('optgroup', { label }, ...surfaces.map(({ id, name }) => h('option', { value: id }, name)))),
    );
    surface.value = patch.surface;
    surface.addEventListener('change', () => {
      patch.surface = surface.value;
      patch.coefficient = String(SURFACES.get(surface.value)?.typical);
      shown.show(patch.coefficient);
      onChange(false);
    });

    // One unit for the whole site. It is chosen in the first line and repeated in the others.
    const unit = h('select', { class: 'blank', 'aria-label': 'Unit of area' }, ...Object.entries(UNITS).map(([id, { label }]) => h('option', { value: id }, label)));
    unit.value = site.unit;
    unit.addEventListener('change', () => {
      site.unit = unit.value as Unit;
      show();
      container.querySelector<HTMLSelectElement>('.patch-unit select')?.focus();
      onChange(false);
    });

    const remove = h('button', { type: 'button', class: 'remove', 'aria-label': `Remove surface ${i + 1}` });
    remove.addEventListener('click', () => {
      site.patches.splice(i, 1);
      show();
      inputs[Math.min(i, inputs.length - 1)]?.area.focus();
      onChange(false);
    });

    inputs.push({ area, coefficient });
    return h(
      'span',
      { class: 'phrase patch' },
      h('span', { class: 'piece' }, i > 0 && 'and ', area, i === 0 ? h('span', { class: 'select patch-unit' }, unit) : UNITS[site.unit].label, ' of'),
      h('span', { class: 'select' }, surface),
      h('span', { class: 'piece' }, 'C ', coefficient, site.patches.length > 1 && remove),
    );
  }

  function show(): void {
    inputs = [];
    container.replaceChildren(...site.patches.map(rowFor));
    add.hidden = site.patches.length >= MOST_PATCHES;
  }

  add.addEventListener('click', () => {
    const used = new Set(site.patches.map(({ surface }) => surface));
    const next = NEXT.find((id) => !used.has(id)) ?? 'park';
    site.patches.push({ surface: next, area: site.patches[0]?.area || '1', coefficient: String(SURFACES.get(next)?.typical) });
    show();
    inputs.at(-1)?.area.focus();
    onChange(false);
  });
  show();
  return { inputs: () => inputs };
}
