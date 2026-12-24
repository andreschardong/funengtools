// The aquifers of the Data tab, one at a time: the soil, what leaves it, and where its water stands at the start. The
// form of a subcatchment (fields.ts) puts a subcatchment on one. The menu of the tab (data.ts) shows and hides this part.
import { key, rowsOf } from '../../compare/model';
import type { Model } from '../../compare/model';
import { byId, h, retype, typingOf } from '../../shared/dom';
import { modelOf } from '../edit/doc';
import type { Doc } from '../edit/doc';
import { unitsOf } from '../edit/fields';
import { addAquifer, aquiferNamed, aquiferValue, aquifersOf, removeAquifer, renameAquifer, restingOn, setAquifer } from '../edit/groundwater';
import type { Aquifer, AquiferField } from '../edit/groundwater';
import { patternsOf } from '../edit/named';
import type { Outcome } from '../edit/tables';
import { box, capital, field, menu, some } from './quality';

export interface Host {
  /** The model as it is now, or nothing where there is none. */
  doc: () => Doc | null;
  apply: (next: Doc, note?: string) => void;
}
export interface AquiferForm {
  /** Shows the aquifers of the model as it is now, where the tab shows them. */
  show(): void;
}

export function watchAquifers(host: Host): AquiferForm {
  const part = byId('aquifers-part');
  const show$ = byId<HTMLSelectElement>('data-show');
  const add = byId<HTMLButtonElement>('aquifer-add');
  const note = byId('aquifers-note');
  const problem = byId('aquifers-problem');
  const frame = byId('aquifers');
  let picked = '';
  let drawn = '';
  /** Where the keyboard goes after the next drawing: to a field that has just come. */
  let next: (() => HTMLElement | null | undefined) | null = null;

  const chosen = (model: Model): Aquifer | undefined => aquiferNamed(model, picked) ?? aquifersOf(model)[0];

  function card(model: Model, aquifer: Aquifer): HTMLElement[] {
    const all = aquifersOf(model);
    const units = unitsOf(model);
    const on = restingOn(model, aquifer.name);
    const number = (name: AquiferField, label: string, of = '', hint = ''): HTMLElement => field(`aquifer-${name}`, label, box(`aquifer-${name}`, aquiferValue(aquifer, name), { 'data-field': 'aquifer', 'data-part': name }), of, hint);
    const months = patternsOf(model).filter((one) => one.type === 'MONTHLY');
    const follows = aquiferValue(aquifer, 'pattern');
    return [
      h('label', { class: 'control is-inline table-pick' }, h('span', null, 'Aquifer'),
        h('select', { id: 'aquifer-pick', 'data-key': 'pick' }, ...all.map((one) => h('option', { value: one.name, selected: one === aquifer }, `${one.name}${one.problem === null ? '' : ' (SWMM would stop)'}`))),
        h('span', { class: 'table-count' }, all.length === 1 ? 'the only one' : `of ${all.length}`)),
      h('div', { class: 'table-card quality-card', 'data-name': aquifer.name },
        h('div', { class: 'table-head' },
          h('label', { class: 'control is-inline table-name' }, h('span', null, 'Name'), h('input', { type: 'text', value: aquifer.name, 'data-field': 'name', 'data-key': 'name', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' })),
          h('button', { class: 'edit', type: 'button', 'data-do': 'drop', 'data-key': 'drop', 'aria-label': `Remove the aquifer ${aquifer.name}` }, 'Remove')),
        h('p', { class: 'table-uses' }, on.length === 0 ? 'No subcatchment sits on it yet, so SWMM does nothing with it. The form of a subcatchment puts one on.' : `${capital(some(on))} ${on.length === 1 ? 'sits' : 'sit'} on it.`),
        h('p', { class: 'field-problem table-problem', role: 'alert', 'data-said': aquifer.problem ?? '' }, aquifer.problem ?? ''),
        h('div', { class: 'quality-groups' },
          h('div', { class: 'lid-layer is-tall', role: 'group', 'aria-labelledby': 'aquifer-soil' },
            h('h3', { id: 'aquifer-soil' }, 'The soil'),
            number('porosity', 'Porosity', '', 'The part of the soil that is pores, such as 0.46.'),
            number('capacity', 'Field capacity', '', 'What the soil holds against draining. Below the porosity.'),
            number('wilting', 'Wilting point', '', 'What no plant gets out of it. Below the field capacity.'),
            number('conductivity', 'Conductivity when soaked', units.rate),
            number('conductSlope', 'Conductivity slope', '', 'How fast the conductivity falls as the soil dries.'),
            number('tensionSlope', 'Tension slope', units.length, units.metric ? 'SWMM’s code reads this in metres. Its manual says millimetres.' : 'SWMM’s code reads this in feet. Its manual says inches.')),
          h('div', { class: 'lid-layer', role: 'group', 'aria-labelledby': 'aquifer-levels' },
            h('h3', { id: 'aquifer-levels' }, 'Where it is, and how wet at the start'),
            number('bottom', 'Bottom', units.length, 'As a level, like the inverts of the nodes.'),
            number('table', 'Water table', units.length, 'A subcatchment can have its own.'),
            number('moisture', 'Moisture above the water table', '', 'From the wilting point to the porosity.')),
          h('div', { class: 'lid-layer', role: 'group', 'aria-labelledby': 'aquifer-leaves' },
            h('h3', { id: 'aquifer-leaves' }, 'What leaves it'),
            number('upperEvap', 'Part of the evaporation that its top gives', '', 'Such as 0.35. Of the model’s evaporation, which is 0 unless the file says otherwise.'),
            months.length === 0 && follows === '' ? null : field('aquifer-pattern', 'Changed through the year by', menu('aquifer-pattern', follows, [['', 'Nothing'], ...(follows !== '' && !months.some((one) => key(one.name) === key(follows)) ? [[follows, `${follows}, which is no pattern of months`] as const] : []), ...months.map((one) => [one.name, one.name] as const)], { 'data-field': 'aquifer', 'data-part': 'pattern' }), '', '', true),
            number('lowerEvapDepth', 'Evaporation reaches down to', units.length, 'Below the ground. A water table deeper than this loses nothing to the air.'),
            number('loss', 'Lost downwards when it is full', units.rate, 'To deeper ground, for good.')))),
    ];
  }

  function draw(doc: Doc): void {
    const model = modelOf(doc);
    const wrong = aquifersOf(model).filter((one) => one.problem !== null).map((one) => one.name);
    note.textContent = wrong.length > 0 ? `SWMM would stop at ${some(wrong)}, and not run.` : aquifersOf(model).length === 0 ? 'The model has no aquifers yet.' : '';
    note.classList.toggle('is-wrong', wrong.length > 0);
    const held = document.activeElement instanceof HTMLElement && frame.contains(document.activeElement) ? document.activeElement.dataset['key'] : undefined;
    const typing = held === undefined ? null : typingOf(document.activeElement);
    const one = chosen(model);
    frame.replaceChildren(...(one ? card(model, one) : []));
    const wanted = next ? next() : held === undefined ? null : frame.querySelector<HTMLElement>(`[data-key="${held}"]`);
    wanted?.focus();
    if (!next) retype(wanted, typing);
    next = null;
  }

  function show(force = false): void {
    const doc = host.doc();
    if (!doc || show$.value !== 'aquifer' || part.hidden) {
      drawn = '';
      return;
    }
    const model = modelOf(doc);
    const sign = JSON.stringify([picked, rowsOf(model, 'AQUIFERS'), rowsOf(model, 'GROUNDWATER'), patternsOf(model), unitsOf(model)]);
    if (!force && sign === drawn) return;
    drawn = sign;
    draw(doc);
  }

  /** Takes a change, or says at the top of the card why it goes nowhere. */
  function take(outcome: Outcome, control: Element | null, words = ''): void {
    const doc = host.doc();
    // What an earlier refusal said goes: the line says again what the file has it say.
    for (const said of frame.querySelectorAll<HTMLElement>('[data-said]')) said.textContent = said.dataset['said'] ?? '';
    problem.textContent = '';
    if ('problem' in outcome) {
      (frame.querySelector('.table-problem') ?? problem).textContent = outcome.problem;
      // A menu goes back to what the file has. What was typed stays, to be mended.
      if (control instanceof HTMLSelectElement) control.value = [...control.options].find((option) => option.defaultSelected)?.value ?? control.value;
      else control?.setAttribute('aria-invalid', 'true');
      return;
    }
    if (outcome === doc) show(true);
    else host.apply(outcome, words);
  }

  // The menu of the tab shows this part and hides it: data.ts hears the same change first.
  show$.addEventListener('change', () => show(true));

  frame.addEventListener('change', (event) => {
    const control = event.target as HTMLInputElement | HTMLSelectElement;
    const doc = host.doc();
    if (!doc) return;
    if (control.id === 'aquifer-pick') {
      picked = control.value;
      show(true);
      return;
    }
    const now = chosen(modelOf(doc))?.name;
    const name = control.dataset['field'];
    if (now === undefined || !name) return;
    control.removeAttribute('aria-invalid');
    if (name === 'name') {
      const wanted = control.value.trim();
      const outcome = renameAquifer(doc, now, wanted);
      if (!('problem' in outcome)) picked = wanted;
      take(outcome, control, `${now} is now ${wanted}, under the subcatchments too.`);
    } else take(setAquifer(doc, now, control.dataset['part'] as AquiferField, control.value), control);
  });

  frame.addEventListener('keydown', (event) => {
    // Enter takes what was typed, as leaving the field does.
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.target.blur();
  });

  frame.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-do="drop"]');
    const doc = host.doc();
    if (!button || !doc) return;
    const all = aquifersOf(modelOf(doc));
    const one = chosen(modelOf(doc));
    if (!one) return;
    const outcome = removeAquifer(doc, one.name);
    if (!('problem' in outcome)) {
      const at = all.findIndex((other) => other === one);
      picked = (all[at + 1] ?? all[at - 1])?.name ?? '';
      next = () => frame.querySelector<HTMLElement>('#aquifer-pick') ?? add;
    }
    take(outcome, null, `The aquifer ${one.name} is out. Undo brings it back.`);
  });

  add.addEventListener('click', () => {
    const doc = host.doc();
    if (!doc) return;
    const added = addAquifer(doc);
    picked = added.name;
    problem.textContent = '';
    next = () => frame.querySelector<HTMLElement>('[data-field="name"]');
    host.apply(added.doc, `The aquifer ${added.name} is added, under the lowest node of the model. No subcatchment sits on it yet.`);
  });

  return { show: () => show() };
}
