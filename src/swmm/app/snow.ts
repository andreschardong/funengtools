// The snow of the Data tab: the air that makes rain into snow, and the snow packs one at a time, with what the snow does on
// each kind of ground and where the plow takes it. The form of a subcatchment (fields.ts) gives a subcatchment a pack. The
// menu of the tab (data.ts) shows and hides this part.
import { key, rowsOf } from '../../compare/model';
import type { Model } from '../../compare/model';
import { byId, h, retype, typingOf } from '../../shared/dom';
import { modelOf } from '../edit/doc';
import type { Doc } from '../edit/doc';
import { unitsOf } from '../edit/fields';
import { clashOf, seriesFor, takenLabel } from '../edit/named';
import { namesOf } from '../edit/objects';
import {
  SURFACE_WORDS, addSnowpack, airOf, lyingOn, meltValue, removalValue, removeSnowpack, renameSnowpack, setAirSeries, setMelt, setRemoval, setSnow, snowValue, snowpackNamed, snowpacksOf,
} from '../edit/snow';
import type { MeltField, RemovalField, SnowField, Snowpack, Surface } from '../edit/snow';
import type { Outcome } from '../edit/tables';
import { box, capital, field, menu, some } from './quality';

export interface Host {
  /** The model as it is now, or nothing where there is none. */
  doc: () => Doc | null;
  apply: (next: Doc, note?: string) => void;
}
export interface SnowForm {
  /** Shows the snow of the model as it is now, where the tab shows it. */
  show(): void;
}

export function watchSnow(host: Host): SnowForm {
  const part = byId('snow-part');
  const show$ = byId<HTMLSelectElement>('data-show');
  const add = byId<HTMLButtonElement>('snowpack-add');
  const note = byId('snow-note');
  const problem = byId('snow-problem');
  const frame = byId('snow');
  let picked = '';
  let drawn = '';
  /** Where the keyboard goes after the next drawing: to a field that has just come. */
  let next: (() => HTMLElement | null | undefined) | null = null;

  const chosen = (model: Model): Snowpack | undefined => snowpackNamed(model, picked) ?? snowpacksOf(model)[0];

  /** The air of the whole model: what its temperature follows, and the numbers of SWMM's snow melt. */
  function air(doc: Doc): HTMLElement {
    const model = modelOf(doc);
    const units = unitsOf(model);
    const degree = units.metric ? '°C' : '°F';
    const now = airOf(model);
    const free = seriesFor(doc, 'other');
    const isTaken = now.source === 'series' && !free.some((one) => key(one) === key(now.name));
    const clash = isTaken ? clashOf(doc, 'other', now.name) : null;
    const number = (name: MeltField, label: string, of = '', hint = ''): HTMLElement => field(`air-${name}`, label, box(`air-${name}`, meltValue(model, name), { 'data-field': 'melt', 'data-part': name }), of, hint);
    const warm = units.metric ? '21 °C' : '70 °F';
    const follows = now.source === 'file'
      ? h('p', { class: 'table-uses' }, `The air temperature comes from the climate file ${now.name}, which the page keeps as the file names it.`)
      : field('air-series', 'Air temperature follows', menu('air-series', now.source === 'series' ? now.name : '', [
        ['', `Nothing: ${warm} all through`],
        ...(isTaken ? [[now.name, takenLabel(doc, 'other', now.name)] as const] : []),
        ...free.map((one) => [one, one] as const),
      ], { 'data-field': 'series' }), '', free.length === 0 && now.source !== 'series'
        ? `A time series of temperatures in ${degree}, made under Time series in the menu above. Without one nothing falls as snow.`
        : `A time series of temperatures in ${degree}. Without one nothing falls as snow.${clash ? ` ${clash.why} Pick another, or make one under Time series in the menu above.` : ''}`, true);
    return h('div', { class: 'table-card quality-card snow-air', role: 'group', 'aria-labelledby': 'air-title' },
      h('h3', { id: 'air-title' }, 'The air, for the whole model'),
      h('p', { class: 'field-problem table-problem', role: 'alert', 'data-said': now.problem ?? '' }, now.problem ?? ''),
      h('div', { class: 'quality-groups' },
        h('div', { class: 'lid-layer' },
          follows,
          number('divide', 'Rain falls as snow below', degree),
          number('latitude', 'Latitude', '° N', 'It counts only with a climate file. SWMM takes 40 where the file says nothing; its manual says 50.'),
          number('elevation', 'Height above the sea', units.length)),
        h('div', { class: 'lid-layer' },
          number('weight', 'How much the cold of the days before counts', '', 'From 0 to 1. Less for deep snow, which the air reaches slowly. The manual calls it the ATI weight.'),
          number('ratio', 'Heat into snow that is not melting', '', 'As a part of what goes into melting snow, from 0 to 1. The manual’s negative melt ratio.'),
          number('correction', 'Sun behind the clock by', 'min', '4 minutes for each degree of longitude west of the meridian of the time zone. It counts only with a climate file of daily lows and highs.'))));
  }

  function surface(pack: Snowpack, model: Model, on: Surface): HTMLElement {
    const units = unitsOf(model);
    const degree = units.metric ? '°C' : '°F';
    const id = on.toLowerCase();
    const number = (name: SnowField, label: string, of = '', hint = ''): HTMLElement => field(`snow-${id}-${name}`, label, box(`snow-${id}-${name}`, snowValue(pack, on, name), { 'data-field': 'snow', 'data-on': on, 'data-part': name }), of, hint);
    return h('div', { class: 'lid-layer', role: 'group', 'aria-labelledby': `snow-${id}-title` },
      h('h3', { id: `snow-${id}-title` }, `On the ${SURFACE_WORDS[on]}`),
      on === 'PLOWABLE' ? number('extra', 'Part of the paved ground that is plowed', '', 'From 0 to 1. With 0 none of this group counts.') : null,
      number('least', 'Least melt for a degree', `${units.rate} per ${degree}`),
      number('most', 'Most melt for a degree', `${units.rate} per ${degree}`),
      number('base', 'Melting starts above', degree),
      number('holds', 'Water that the snow holds back', '', 'As a part of the snow, from 0 to 1. Melt runs off once the snow holds this much.'),
      number('depth', 'Snow at the start', units.depth, 'As a depth of water.'),
      number('water', 'Melt water in it at the start', units.depth),
      on === 'PLOWABLE' ? null : number('extra', 'Covers all of it from a depth of', units.depth, 'Thinner snow leaves ground bare, where the file has curves for that. Without them all is covered.'));
  }

  function plowing(pack: Snowpack, model: Model): HTMLElement {
    const units = unitsOf(model);
    const number = (name: RemovalField, label: string, of = '', hint = ''): HTMLElement => field(`plow-${name}`, label, box(`plow-${name}`, removalValue(pack, name), { 'data-field': 'plow', 'data-part': name }), of, hint);
    const other = removalValue(pack, 'other');
    const all = namesOf(model, 'subcatchment');
    return h('div', { class: 'lid-layer', role: 'group', 'aria-labelledby': 'plow-title' },
      h('h3', { id: 'plow-title' }, 'Where the plow takes it'),
      number('starts', 'The plow comes at a depth of', units.depth, 'Then all the snow on the plowed ground is moved, as the parts below say. What they leave out stays.'),
      number('out', 'Part taken out of the model', ''),
      number('toImpervious', 'Part to the rest of the paved ground', ''),
      number('toPervious', 'Part to the open ground', ''),
      number('melts', 'Part that melts at once', ''),
      field('plow-other', 'Another subcatchment gets some', menu('plow-other', other, [['', 'None'], ...(other !== '' && !all.some((one) => key(one) === key(other)) ? [[other, `${other} (not in the model)`] as const] : []), ...all.map((one) => [one, one] as const)], { 'data-field': 'plow', 'data-part': 'other' }), '', 'On its open ground, and only where it has a snow pack too.', true),
      number('toOther', 'Part to that subcatchment', ''));
  }

  function card(model: Model, pack: Snowpack): HTMLElement[] {
    const all = snowpacksOf(model);
    const on = lyingOn(model, pack.name);
    const said = pack.problem ?? pack.hazard ?? '';
    return [
      h('label', { class: 'control is-inline table-pick' }, h('span', null, 'Snow pack'),
        h('select', { id: 'snowpack-pick', 'data-key': 'pick' }, ...all.map((one) => h('option', { value: one.name, selected: one === pack }, `${one.name}${one.problem === null ? '' : ' (SWMM would stop)'}`))),
        h('span', { class: 'table-count' }, all.length === 1 ? 'the only one' : `of ${all.length}`)),
      h('div', { class: 'table-card quality-card', 'data-name': pack.name },
        h('div', { class: 'table-head' },
          h('label', { class: 'control is-inline table-name' }, h('span', null, 'Name'), h('input', { type: 'text', value: pack.name, 'data-field': 'name', 'data-key': 'name', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' })),
          h('button', { class: 'edit', type: 'button', 'data-do': 'drop', 'data-key': 'drop', 'aria-label': `Remove the snow pack ${pack.name}` }, 'Remove')),
        h('p', { class: 'table-uses' }, on.length === 0 ? 'No subcatchment has it yet, so SWMM does nothing with it. The form of a subcatchment says which snow pack it has.' : `${capital(some(on))} ${on.length === 1 ? 'has' : 'have'} it.`),
        h('p', { class: 'hint' }, 'The melt for a degree goes with the sun: least on 21 December, most on 21 June.'),
        h('p', { class: 'field-problem table-problem', role: 'alert', 'data-said': said }, said),
        h('div', { class: 'quality-groups' },
          surface(pack, model, 'PLOWABLE'),
          surface(pack, model, 'IMPERVIOUS'),
          surface(pack, model, 'PERVIOUS'),
          plowing(pack, model))),
    ];
  }

  function draw(doc: Doc): void {
    const model = modelOf(doc);
    const packs = snowpacksOf(model);
    const wrong = packs.filter((one) => one.problem !== null).map((one) => one.name);
    const now = airOf(model);
    note.textContent = wrong.length > 0 ? `SWMM would stop at ${some(wrong)}, and not run.`
      : packs.length === 0 ? 'The model has no snow packs yet.'
        : now.source === 'none' ? 'The air follows no temperature, so nothing falls as snow yet.' : '';
    note.classList.toggle('is-wrong', wrong.length > 0);
    const held = document.activeElement instanceof HTMLElement && frame.contains(document.activeElement) ? document.activeElement.dataset['key'] : undefined;
    const typing = held === undefined ? null : typingOf(document.activeElement);
    const one = chosen(model);
    // The air is of no account to SWMM while the model has no snow pack: it is shown with the first one.
    frame.replaceChildren(...(one ? [air(doc), ...card(model, one)] : rowsOf(model, 'TEMPERATURE').length > 0 ? [air(doc)] : []));
    const wanted = next ? next() : held === undefined ? null : frame.querySelector<HTMLElement>(`[data-key="${held}"]`);
    wanted?.focus();
    if (!next) retype(wanted, typing);
    next = null;
  }

  function show(force = false): void {
    const doc = host.doc();
    if (!doc || show$.value !== 'snowpack' || part.hidden) {
      drawn = '';
      return;
    }
    const model = modelOf(doc);
    // The menu of the air says what else its series is, by the names of the parts that have it.
    const { source, name: follows } = airOf(model);
    const taken = source === 'series' ? [takenLabel(doc, 'other', follows), clashOf(doc, 'other', follows)] : null;
    const sign = JSON.stringify([picked, rowsOf(model, 'SNOWPACKS'), rowsOf(model, 'TEMPERATURE'), rowsOf(model, 'SUBCATCHMENTS').map((row) => [row[0], row[8]]), seriesFor(doc, 'other'), taken, unitsOf(model)]);
    if (!force && sign === drawn) return;
    drawn = sign;
    draw(doc);
  }

  /** Takes a change, or says why it goes nowhere: under the field that it was typed in, for a card of this length, or at the top of the card for its name and its Remove button. */
  function take(outcome: Outcome, control: Element | null, words = ''): void {
    const doc = host.doc();
    // What an earlier refusal said goes: each line says again what the file has it say.
    for (const said of frame.querySelectorAll<HTMLElement>('[data-said]')) said.textContent = said.dataset['said'] ?? '';
    for (const said of frame.querySelectorAll('.snow-refusal')) said.remove();
    problem.textContent = '';
    if ('problem' in outcome) {
      const row = control?.closest('.field');
      if (row) row.after(h('p', { class: 'field-problem snow-refusal', role: 'alert' }, outcome.problem));
      else (control?.closest('.table-card')?.querySelector('.table-problem') ?? frame.querySelector('.table-card[data-name] .table-problem') ?? problem).textContent = outcome.problem;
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
    if (control.id === 'snowpack-pick') {
      picked = control.value;
      show(true);
      return;
    }
    const name = control.dataset['field'];
    if (!name) return;
    control.removeAttribute('aria-invalid');
    if (name === 'series') return take(setAirSeries(doc, control.value), control);
    if (name === 'melt') return take(setMelt(doc, control.dataset['part'] as MeltField, control.value), control);
    const now = chosen(modelOf(doc))?.name;
    if (now === undefined) return;
    if (name === 'name') {
      const wanted = control.value.trim();
      const outcome = renameSnowpack(doc, now, wanted);
      if (!('problem' in outcome)) picked = wanted;
      take(outcome, control, `${now} is now ${wanted}, in the subcatchments too.`);
    } else if (name === 'snow') take(setSnow(doc, now, control.dataset['on'] as Surface, control.dataset['part'] as SnowField, control.value), control);
    else if (name === 'plow') take(setRemoval(doc, now, control.dataset['part'] as RemovalField, control.value), control);
  });

  frame.addEventListener('keydown', (event) => {
    // Enter takes what was typed, as leaving the field does.
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.target.blur();
  });

  frame.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-do="drop"]');
    const doc = host.doc();
    if (!button || !doc) return;
    const all = snowpacksOf(modelOf(doc));
    const one = chosen(modelOf(doc));
    if (!one) return;
    const outcome = removeSnowpack(doc, one.name);
    if (!('problem' in outcome)) {
      const at = all.findIndex((other) => other === one);
      picked = (all[at + 1] ?? all[at - 1])?.name ?? '';
      next = () => frame.querySelector<HTMLElement>('#snowpack-pick') ?? add;
    }
    take(outcome, button, `The snow pack ${one.name} is out. Undo brings it back.`);
  });

  add.addEventListener('click', () => {
    const doc = host.doc();
    if (!doc) return;
    const added = addSnowpack(doc);
    picked = added.name;
    problem.textContent = '';
    next = () => frame.querySelector<HTMLElement>('[data-field="name"]');
    host.apply(added.doc, `The snow pack ${added.name} is added. No subcatchment has it yet.`);
  });

  return { show: () => show() };
}
