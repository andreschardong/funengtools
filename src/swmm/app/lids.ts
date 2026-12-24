// The LID controls of the Data tab: one control at a time, with its kind, its layers as fields and as a picture to
// scale, and the subcatchments that it is put into. The menu of the tab (data.ts) shows and hides this part.
import { key, rowsOf } from '../../compare/model';
import type { Model } from '../../compare/model';
import { count, list } from '../../compare/words';
import { byId, h, retype, s, typingOf } from '../../shared/dom';
import { digits } from '../../shared/numbers';
import { modelOf } from '../edit/doc';
import type { Doc } from '../edit/doc';
import { unitsOf } from '../edit/fields';
import type { Units } from '../edit/fields';
import { KIND_WORDS, LAYERS, LAYER_WORDS, LID_KINDS, VALUES, addLid, addSpot, coverOf, isCovered, lidNamed, lidsOf, removeLid, removeSpot, renameLid, setLidKind, setLidValue, setSpot, spotProblems, spotValue, spotsFor } from '../edit/lids';
import type { Layer, Lid, LidKind, Spot, SpotField, Unit } from '../edit/lids';
import type { Outcome } from '../edit/tables';

export interface Host {
  /** The model as it is now, or nothing where there is none. */
  doc: () => Doc | null;
  apply: (next: Doc, note?: string) => void;
}
export interface LidForm {
  /** Shows the controls of the model as it is now, where the tab shows them. */
  show(): void;
}

/** More names than this in a menu help nobody: a large model gets a blank to type the name in. */
const OFFERED = 400;

const unitOf = (unit: Unit, units: Units): string => (unit === 'depth' ? units.depth : unit === 'rate' ? units.rate : unit === 'percent' ? '%' : unit === 'hours' ? 'h' : unit === 'days' ? 'days' : '');

/** What a number of a layer is called for a kind of control, where the kind makes it something of its own. */
function wordsOf(kind: LidKind, layer: Layer, index: number): { label: string; unit: Unit; hint: string } {
  const value = VALUES[layer][index] as (typeof VALUES)[Layer][number];
  const own: Partial<Record<string, { label: string; unit?: Unit; hint?: string }>> = {
    'VS SURFACE 0': { label: 'Depth of the swale', hint: '' },
    'RD SURFACE 0': { label: 'Depth that the roof holds', hint: '' },
    'RB STORAGE 0': { label: 'Height of the barrel', hint: '' },
    'RB STORAGE 1': { label: 'Void ratio', hint: 'A barrel does not use it, but SWMM stops when it is 0.' },
    'RD DRAIN 0': { label: 'Most that its downspouts take', unit: 'rate', hint: 'What they take goes where the drain goes, and the rest runs off the roof. With 0 they take nothing.' },
    'RB DRAIN 0': { label: 'Flow coefficient', hint: 'With 0 the barrel is never emptied.' },
  };
  const mine = own[`${kind} ${layer} ${index}`];
  return { label: mine?.label ?? value.label, unit: mine?.unit ?? value.unit, hint: mine?.hint ?? value.hint ?? '' };
}

const field = (id: string, label: string, control: HTMLElement, unit: string, hint: string, wide = false): HTMLElement => {
  if (hint !== '') control.setAttribute('aria-describedby', `${id}-hint`);
  return h('div', { class: wide ? 'field is-wide' : 'field' },
    h('label', { for: id }, label),
    h('div', { class: 'field-box' }, control, unit === '' ? null : h('span', { class: 'unit' }, unit)),
    hint === '' ? null : h('p', { class: 'field-hint', id: `${id}-hint` }, hint));
};
const box = (id: string, value: string, data: Record<string, string>): HTMLInputElement => h('input', { id, type: 'text', inputmode: 'decimal', value, autocomplete: 'off', spellcheck: 'false', 'data-key': id, ...data });
const menu = (id: string, value: string, choices: readonly (readonly [string, string])[], data: Record<string, string>): HTMLSelectElement => h('select', { id, 'data-key': id, ...data },
  ...choices.map(([word, words]) => h('option', { value: word, selected: word === value }, words)));

const WIDTH = 300;
/** The layers of a control from the top down, each as thick as it is, with a least height that its name fits in. */
function picture(lid: Lid, kind: LidKind, units: Units): HTMLElement | null {
  const bands = LAYERS[kind].flatMap((layer) => {
    const thick = Number(lid.layers.get(layer)?.[0] ?? NaN);
    return layer === 'DRAIN' || !(thick > 0) ? [] : [{ layer, thick }];
  });
  if (bands.length === 0) return null;
  const all = bands.reduce((sum, band) => sum + band.thick, 0);
  const LEAST = 30;
  const room = Math.max(170, LEAST * bands.length + 40);
  // Thin layers get the least height, and the others share what is left by their thickness.
  let heights = bands.map((band) => (band.thick / all) * room);
  for (let pass = 0; pass < 4; pass += 1) {
    const thin = heights.map((height) => height < LEAST);
    const left = room - thin.filter(Boolean).length * LEAST;
    const rest = bands.reduce((sum, band, i) => (thin[i] ? sum : sum + band.thick), 0);
    heights = bands.map((band, i) => (thin[i] ? LEAST : (band.thick / rest) * left));
  }
  const drain = lid.layers.get('DRAIN');
  const drained = LAYERS[kind].includes('DRAIN') && Number(drain?.[0] ?? 0) > 0;
  let y = 6;
  const marks: SVGElement[] = [];
  bands.forEach(({ layer, thick }, i) => {
    const height = heights[i] as number;
    const words = `${layer === 'SURFACE' ? 'Water can stand' : LAYER_WORDS[layer]} ${digits(thick, 4)} ${units.depth}`;
    marks.push(s('rect', { class: `lp-band is-${layer.toLowerCase()}`, x: 1, y, width: WIDTH - 2, height, rx: 2 }, s('title', null, words)));
    marks.push(s('text', { class: 'lp-name', x: 12, y: y + height / 2 + 5 }, words));
    // The drain lies in the storage, as high above its bottom as its line says, or under a barrel.
    if (layer === 'STORAGE' && drained) {
      const up = Math.min(Math.max(Number(drain?.[2] ?? 0) / thick, 0), 1);
      const cy = y + height - 9 - up * Math.max(height - 18, 0);
      marks.push(s('circle', { class: 'lp-drain', cx: WIDTH - 22, cy, r: 6 }, s('title', null, 'The drain')));
      marks.push(s('text', { class: 'lp-name is-drain', x: WIDTH - 34, y: cy + 5, 'text-anchor': 'end' }, 'Drain'));
    }
    y += height + 2;
  });
  const spoken = `${KIND_WORDS[kind]}, from the top down: ${list(bands.map(({ layer, thick }) => `${layer === 'SURFACE' ? 'room for water' : LAYER_WORDS[layer].toLowerCase()} ${digits(thick, 4)} ${units.depth}`))}${drained ? ', with a drain' : ''}.`;
  return h('figure', { class: 'table-figure lid-figure' },
    h('figcaption', null, 'Its layers, each as thick as it is'),
    s('svg', { class: 'lid-chart', viewBox: `0 0 ${WIDTH} ${y + 4}`, role: 'img', 'aria-label': spoken }, ...marks));
}

export function watchLids(host: Host): LidForm {
  const part = byId('lids-part');
  const add = byId<HTMLButtonElement>('lid-add');
  const note = byId('lids-note');
  const problem = byId('lids-problem');
  const frame = byId('lids');
  let picked = '';
  let drawn = '';
  /** Where the keyboard goes after the next drawing: to a field that has just come. */
  let next: (() => HTMLElement | null | undefined) | null = null;

  const pickedOf = (model: Model): Lid | undefined => lidNamed(model, picked) ?? lidsOf(model)[0];
  const subcatchments = (model: Model): string[] => rowsOf(model, 'SUBCATCHMENTS').map((row) => row[0] ?? '');

  function layerOf(lid: Lid, kind: LidKind, layer: Layer, units: Units): HTMLElement {
    const numbers = lid.layers.get(layer);
    const shown = VALUES[layer].flatMap((value, index) => (value.only && !value.only.includes(kind) ? [] : [index]));
    return h('div', { class: 'lid-layer', role: 'group', 'aria-labelledby': `lid-layer-${layer}` },
      h('h3', { id: `lid-layer-${layer}` }, LAYER_WORDS[layer]),
      numbers ? null : h('p', { class: 'field-hint' }, 'The file leaves this layer out. Its first number puts it in.'),
      ...shown.map((index) => {
        const { label, unit, hint } = wordsOf(kind, layer, index);
        const id = `lid-${layer}-${index}`;
        const data = { 'data-field': 'value', 'data-layer': layer, 'data-index': String(index) };
        const word = numbers?.[index] ?? (numbers ? (VALUES[layer][index] as { start: readonly [string, string] }).start[units.metric ? 0 : 1] : '');
        const control = layer === 'STORAGE' && index === 4
          ? menu(id, isCovered(lid) ? 'YES' : 'NO', [['YES', 'Yes'], ['NO', 'No, rain falls into it']], data)
          : box(id, word, data);
        return field(id, label, control, unitOf(unit, units), hint);
      }));
  }

  function spotOf(model: Model, spot: Spot, units: Units, names: readonly string[], wrong: string | undefined): HTMLElement {
    const id = (name: SpotField): string => `lid-spot-${spot.at}-${name}`;
    const data = (name: SpotField): Record<string, string> => ({ 'data-field': 'spot', 'data-at': String(spot.at), 'data-spot': name });
    const number = (name: SpotField, label: string, unit: string, hint = ''): HTMLElement => field(id(name), label, box(id(name), spotValue(spot, name), data(name)), unit, hint);
    const known = names.find((name) => key(name) === key(spot.subcatchment));
    const where = names.length <= OFFERED
      ? menu(id('subcatchment'), known ?? spot.subcatchment, [...(known === undefined ? [[spot.subcatchment, `${spot.subcatchment}, which the model has not`] as const] : []), ...names.map((name) => [name, name] as const)], data('subcatchment'))
      : h('input', { id: id('subcatchment'), type: 'text', value: spot.subcatchment, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'data-key': id('subcatchment'), ...data('subcatchment') });
    const { area, part: share } = coverOf(model, spot);
    const units_ = Number.parseInt(spot.row[2] ?? '0', 10) || 0;
    const square = units.metric ? 'm²' : 'ft²';
    const cover = units_ === 0 ? 'No units: SWMM reads no further on this line.'
      : `${count(units_, 'unit')} of ${digits(Number(spot.row[3] ?? 0), 4)} ${square} ${units_ === 1 ? 'is' : 'are'} ${digits(area, 4)} ${square}${share === null ? '' : `, ${digits(share * 100, 2)}% of ${spot.subcatchment}`}.`;
    return h('div', { class: 'lid-spot', role: 'group', 'aria-label': `In ${spot.subcatchment}`, 'data-at': String(spot.at) },
      h('div', { class: 'lid-spot-fields' },
        field(id('subcatchment'), 'Subcatchment', where, '', ''),
        number('units', 'Units', ''),
        number('area', 'Area of each', square),
        number('width', 'Width of each', units.length, 'Across the way that water leaves it.'),
        number('wet', 'Wet at the start', '%'),
        number('paved', 'Takes the water of its roofs and paving', '%'),
        number('rest', 'Takes the water of its open ground', '%'),
        field(id('back'), 'What leaves it runs', menu(id('back'), spotValue(spot, 'back'), [['0', 'to the outlet'], ['1', 'over the open ground first']], data('back')), '', '', true),
        field(id('drain'), 'Its drain goes to', h('input', { id: id('drain'), type: 'text', value: spotValue(spot, 'drain'), placeholder: 'the same outlet', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'data-key': id('drain'), ...data('drain') }), '', 'The name of a node or a subcatchment. Empty for the outlet of the subcatchment.', true)),
      h('p', { class: 'hint lid-cover' }, cover),
      h('p', { class: 'field-problem lid-spot-problem', role: 'alert', 'data-said': wrong ?? '' }, wrong ?? ''),
      h('p', null, h('button', { class: 'edit', type: 'button', 'data-do': 'unplace', 'data-at': String(spot.at), 'data-key': `lid-unplace-${spot.at}` }, `Take it out of ${spot.subcatchment}`)));
  }

  function draw(doc: Doc): void {
    const model = modelOf(doc);
    const all = lidsOf(model);
    const lid = pickedOf(model);
    const wrong = all.filter((one) => one.problem !== null);
    const spotted = spotProblems(model);
    note.textContent = all.length === 0 ? 'The model has no LID controls yet.'
      : wrong.length + spotted.size === 0 ? '' : `SWMM would stop at ${list([...wrong.map((one) => one.name), ...[...spotted.keys()].map((name) => `what ${subcatchments(model).find((one) => key(one) === name) ?? name} has`)].slice(0, 4))}${wrong.length + spotted.size > 4 ? ` and ${wrong.length + spotted.size - 4} more` : ''}, and not run.`;
    note.classList.toggle('is-wrong', wrong.length + spotted.size > 0);
    const held = document.activeElement instanceof HTMLElement && frame.contains(document.activeElement) ? document.activeElement.dataset['key'] : undefined;
    const typing = held === undefined ? null : typingOf(document.activeElement);
    if (!lid) frame.replaceChildren();
    else {
      const units = unitsOf(model);
      const spots = spotsFor(model, lid.name);
      const names = subcatchments(model);
      const places = [...new Set(spots.map((spot) => spot.subcatchment))];
      const kinds: (readonly [string, string])[] = [...(lid.kind === null ? [['', 'Not said'] as const] : []), ...LID_KINDS.map((kind) => [kind, KIND_WORDS[kind]] as const)];
      frame.replaceChildren(
        h('label', { class: 'control is-inline table-pick' }, h('span', null, 'LID control'),
          h('select', { id: 'lid-pick', 'data-key': 'pick' }, ...all.map((one) => h('option', { value: one.name, selected: one === lid }, `${one.name}${one.problem === null ? '' : ' (SWMM would stop)'}`))),
          h('span', { class: 'table-count' }, all.length === 1 ? 'the only one' : `of ${all.length}`)),
        h('div', { class: 'table-card lid-card', 'data-name': lid.name },
          h('div', { class: 'table-head' },
            h('label', { class: 'control is-inline table-name' }, h('span', null, 'Name'), h('input', { type: 'text', value: lid.name, 'data-field': 'name', 'data-key': 'name', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' })),
            h('label', { class: 'control is-inline table-type' }, h('span', null, 'Kind'), menu('lid-kind', lid.kind ?? '', kinds, { 'data-field': 'kind' })),
            h('button', { class: 'edit', type: 'button', 'data-do': 'drop', 'data-key': 'drop', 'aria-label': `Remove the LID control ${lid.name}` }, 'Remove')),
          h('p', { class: 'table-uses' }, places.length === 0 ? 'No subcatchment has it yet, so SWMM does nothing with it.' : `It is in ${places.length <= 4 ? list(places) : `${places.slice(0, 3).join(', ')} and ${places.length - 3} more`}.`),
          h('p', { class: 'field-problem table-problem', role: 'alert', 'data-said': lid.problem ?? '' }, lid.problem ?? ''),
          lid.kind === null ? null : h('div', { class: 'lid-body' },
            h('div', { class: 'lid-layers' }, ...LAYERS[lid.kind].map((layer) => layerOf(lid, lid.kind as LidKind, layer, units))),
            picture(lid, lid.kind, units)),
          lid.removals.length === 0 ? null : h('p', { class: 'hint' }, `The file also has what it takes out of the water, for ${count(lid.removals.reduce((sum, row) => sum + Math.floor((row.length - 2) / 2), 0), 'pollutant')}: that stays as it is.`),
          h('div', { class: 'lid-spots', role: 'group', 'aria-labelledby': 'lid-spots-title' },
            h('h3', { id: 'lid-spots-title' }, 'Where it is'),
            h('p', { class: 'field-hint' }, 'A control is a design. A subcatchment gets it as a number of units of one size, which take the place of some of its ground.'),
            ...spots.map((spot) => spotOf(model, spot, units, names, spotted.get(key(spot.subcatchment)))),
            h('p', null, h('button', { class: 'edit', type: 'button', 'data-do': 'place', 'data-key': 'place', disabled: names.length === 0 }, 'Put it into a subcatchment')))));
    }
    const wanted = next ? next() : held === undefined ? null : frame.querySelector<HTMLElement>(`[data-key="${held}"]`);
    wanted?.focus();
    if (!next) retype(wanted, typing);
    next = null;
  }

  function show(force = false): void {
    const doc = host.doc();
    if (!doc || part.hidden) {
      drawn = '';
      return;
    }
    const model = modelOf(doc);
    const lid = pickedOf(model);
    const sign = JSON.stringify([lidsOf(model).map((one) => [one.name, one.problem]), lid && [lid.kind, [...lid.layers], lid.removals.length, spotsFor(model, lid.name)], [...spotProblems(model)], subcatchments(model).length <= OFFERED ? subcatchments(model) : null, unitsOf(model)]);
    if (!force && sign === drawn) return;
    drawn = sign;
    draw(doc);
  }

  /** Takes a change, or says why it goes nowhere: under the control, or under the subcatchment that it is about. */
  function take(outcome: Outcome, control: Element | null, words = ''): void {
    const doc = host.doc();
    // What an earlier refusal said goes: each line says again what the file has it say.
    for (const said of frame.querySelectorAll<HTMLElement>('[data-said]')) said.textContent = said.dataset['said'] ?? '';
    problem.textContent = '';
    if ('problem' in outcome) {
      const said = control?.closest('.lid-spot')?.querySelector('.lid-spot-problem') ?? frame.querySelector('.table-problem') ?? problem;
      said.textContent = outcome.problem;
      control?.setAttribute('aria-invalid', 'true');
      return;
    }
    if (outcome === doc) show(true);
    else host.apply(outcome, words);
  }

  // The menu of the tab shows this part and hides it: data.ts hears the same change first.
  byId<HTMLSelectElement>('data-show').addEventListener('change', () => show(true));

  frame.addEventListener('change', (event) => {
    const control = event.target as HTMLInputElement | HTMLSelectElement;
    const doc = host.doc();
    if (!doc) return;
    if (control.id === 'lid-pick') {
      picked = control.value;
      show(true);
      return;
    }
    const lid = pickedOf(modelOf(doc));
    const name = control.dataset['field'];
    if (!lid || !name) return;
    control.removeAttribute('aria-invalid');
    if (name === 'name') {
      const wanted = control.value.trim();
      const outcome = renameLid(doc, lid.name, wanted);
      if (!('problem' in outcome)) picked = wanted;
      take(outcome, control, `${lid.name} is now ${wanted}${spotsFor(modelOf(doc), lid.name).length === 0 ? '' : ', and the subcatchments that have it know it by that name'}.`);
    } else if (name === 'kind') {
      take(setLidKind(doc, lid.name, control.value), control, `${lid.name} is a ${(KIND_WORDS[control.value as LidKind] ?? '').toLowerCase()} now, with the layers of one.`);
    } else if (name === 'value') {
      take(setLidValue(doc, lid.name, control.dataset['layer'] as Layer, Number(control.dataset['index']), control.value), control);
    } else if (name === 'spot') {
      take(setSpot(doc, Number(control.dataset['at']), control.dataset['spot'] as SpotField, control.value), control);
    }
  });

  frame.addEventListener('keydown', (event) => {
    // Enter takes what was typed, as leaving the field does.
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.target.blur();
  });

  frame.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-do]');
    const doc = host.doc();
    if (!button || !doc) return;
    const model = modelOf(doc);
    const lid = pickedOf(model);
    if (!lid) return;
    if (button.dataset['do'] === 'drop') {
      const outcome = removeLid(doc, lid.name);
      if (!('problem' in outcome)) {
        const all = lidsOf(model);
        const at = all.indexOf(lid);
        picked = (all[at + 1] ?? all[at - 1])?.name ?? '';
        next = () => frame.querySelector<HTMLElement>('#lid-pick') ?? add;
      }
      take(outcome, null, `The LID control ${lid.name} is out. Undo brings it back.`);
    } else if (button.dataset['do'] === 'place') {
      // The first subcatchment that has none of it yet, or the first of all.
      const names = subcatchments(model);
      const has = new Set(spotsFor(model, lid.name).map((spot) => key(spot.subcatchment)));
      const where = names.find((name) => !has.has(key(name))) ?? names[0] ?? '';
      const at = rowsOf(model, 'LID_USAGE').length;
      const outcome = addSpot(doc, lid.name, where);
      if (!('problem' in outcome)) next = () => frame.querySelector<HTMLElement>(`#lid-spot-${at}-subcatchment`);
      take(outcome, button, `${lid.name} is in ${where}: one unit. Which subcatchment, how many and how large are yours to change.`);
    } else if (button.dataset['do'] === 'unplace') {
      const at = Number(button.dataset['at']);
      const where = spotsFor(model, lid.name).find((spot) => spot.at === at)?.subcatchment ?? '';
      next = () => frame.querySelector<HTMLElement>('[data-do="place"]');
      take(removeSpot(doc, at), null, `${lid.name} is out of ${where}. Undo brings it back.`);
    }
  });

  add.addEventListener('click', () => {
    const doc = host.doc();
    if (!doc) return;
    const added = addLid(doc);
    picked = added.name;
    problem.textContent = '';
    next = () => frame.querySelector<HTMLElement>('[data-field="name"]');
    host.apply(added.doc, `The LID control ${added.name} is added: a bio-retention cell. SWMM uses it once a subcatchment has it.`);
  });

  return { show: () => show() };
}
