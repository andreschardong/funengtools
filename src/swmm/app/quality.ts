// The pollutants and the land uses of the Data tab: one of them at a time. A pollutant is where it comes from and what
// becomes of it. A land use is how each pollutant builds up on it between rains and how the runoff washes it off. The
// menu of the tab (data.ts) shows and hides this part.
import { key, rowsOf } from '../../compare/model';
import type { Model } from '../../compare/model';
import { count, list } from '../../compare/words';
import { byId, h, retype, typingOf } from '../../shared/dom';
import { modelOf } from '../edit/doc';
import type { Doc } from '../edit/doc';
import { optionText } from '../edit/objects';
import { unitsOf } from '../edit/fields';
import type { Units } from '../edit/fields';
import { clashOf, seriesFor, takenLabel } from '../edit/named';
import {
  CONCENTRATIONS, CONCENTRATION_WORDS, addLanduse, addPollutant, buildupOf, coveredBy, coverOf, landuseNamed, landuseTrouble, landusesOf, massOf, pollutantNamed, pollutantUses, pollutantValue, pollutantsOf,
  removeLanduse, removePollutant, renameLanduse, renamePollutant, setBuildup, setPollutant, setSweeping, setWashoff, strayLines, washoffOf,
} from '../edit/quality';
import type { BuildupField, BuildupKind, Landuse, Pollutant, PollutantField, SweepField, WashoffField, WashoffKind } from '../edit/quality';
import type { Outcome } from '../edit/tables';

export interface Host {
  /** The model as it is now, or nothing where there is none. */
  doc: () => Doc | null;
  apply: (next: Doc, note?: string) => void;
}
export interface QualityForm {
  /** Shows the pollutants or the land uses of the model as it is now, where the tab shows them. */
  show(): void;
}
type Showing = 'pollutant' | 'landuse';

const LEAD: Record<Showing, string> = {
  pollutant: 'A pollutant is something that the water carries: solids, a metal, bacteria. It comes with the rain, off the land, with sewage or at a node, and SWMM follows it through the pipes.',
  landuse: 'A land use says how the pollutants build up on the ground between rains and how the runoff washes them off. A subcatchment’s form says how much of it is of each land use.',
};

export const field = (id: string, label: string, control: HTMLElement, unit: string, hint: string, wide = false): HTMLElement => {
  if (hint !== '') control.setAttribute('aria-describedby', `${id}-hint`);
  return h('div', { class: wide ? 'field is-wide' : 'field' },
    h('label', { for: id }, label),
    h('div', { class: 'field-box' }, control, unit === '' ? null : h('span', { class: 'unit' }, unit)),
    hint === '' ? null : h('p', { class: 'field-hint', id: `${id}-hint` }, hint));
};
export const box = (id: string, value: string, data: Record<string, string>): HTMLInputElement => h('input', { id, type: 'text', inputmode: 'decimal', value, autocomplete: 'off', spellcheck: 'false', 'data-key': id, ...data });
export const menu = (id: string, value: string, choices: readonly (readonly [string, string])[], data: Record<string, string>): HTMLSelectElement => h('select', { id, 'data-key': id, ...data },
  ...choices.map(([word, words]) => h('option', { value: word, selected: word === value }, words)));
export const some = (names: readonly string[]): string => (names.length <= 3 ? list(names) : `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`);
/** The second half of a group of fields, a step below the first. */
const second = (row: HTMLElement): HTMLElement => {
  row.classList.add('is-second');
  return row;
};
export const capital = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);
/** A name as a part of an id: letters and digits stay, and the place among its kind keeps two names apart. */
const slug = (name: string, at: number): string => `${at}-${name.replace(/[^A-Za-z0-9]/g, '')}`;

const BUILDUP_WORDS: Record<BuildupKind, string> = { NONE: 'not at all', POW: 'by a power of the dry days', EXP: 'fast at first, towards a most', SAT: 'towards a most, half of it in so many days', EXT: 'as a time series says' };
const WASHOFF_WORDS: Record<WashoffKind, string> = { NONE: 'not at all', EXP: 'from what has built up, faster in more runoff', RC: 'by the flow of the runoff alone', EMC: 'at one concentration' };

export function watchQuality(host: Host): QualityForm {
  const part = byId('quality-part');
  const show$ = byId<HTMLSelectElement>('data-show');
  const adds: Record<Showing, HTMLButtonElement> = { pollutant: byId<HTMLButtonElement>('pollutant-add'), landuse: byId<HTMLButtonElement>('landuse-add') };
  const lead = byId('quality-lead');
  const note = byId('quality-note');
  const problem = byId('quality-problem');
  const frame = byId('quality');
  const picked: Record<Showing, string> = { pollutant: '', landuse: '' };
  let drawn = '';
  /** Where the keyboard goes after the next drawing: to a field that has just come. */
  let next: (() => HTMLElement | null | undefined) | null = null;

  const showing = (): Showing | null => (show$.value === 'pollutant' || show$.value === 'landuse' ? show$.value : null);
  const pollutantOf = (model: Model): Pollutant | undefined => pollutantNamed(model, picked.pollutant) ?? pollutantsOf(model)[0];
  const landuseOf = (model: Model): Landuse | undefined => landuseNamed(model, picked.landuse) ?? landusesOf(model)[0];

  function pollutantCard(model: Model, pollutant: Pollutant): HTMLElement[] {
    const all = pollutantsOf(model);
    const unit = pollutant.units ? CONCENTRATION_WORDS[pollutant.units] : '';
    const uses = pollutantUses(model, pollutant.name);
    const off = landusesOf(model).filter((use) => washoffOf(model, use.name, pollutant.name).kind !== 'NONE').map((use) => use.name);
    const number = (name: PollutantField, label: string, of: string, hint = ''): HTMLElement => field(`pollutant-${name}`, label, box(`pollutant-${name}`, pollutantValue(pollutant, name), { 'data-field': 'pollutant', 'data-part': name }), of, hint);
    const others = all.filter((one) => one !== pollutant);
    const comes = pollutantValue(pollutant, 'with');
    return [
      h('label', { class: 'control is-inline table-pick' }, h('span', null, 'Pollutant'),
        h('select', { id: 'pollutant-pick', 'data-key': 'pick' }, ...all.map((one) => h('option', { value: one.name, selected: one === pollutant }, `${one.name}${one.problem === null ? '' : ' (SWMM would stop)'}`))),
        h('span', { class: 'table-count' }, all.length === 1 ? 'the only one' : `of ${all.length}`)),
      h('div', { class: 'table-card quality-card', 'data-name': pollutant.name },
        h('div', { class: 'table-head' },
          h('label', { class: 'control is-inline table-name' }, h('span', null, 'Name'), h('input', { type: 'text', value: pollutant.name, 'data-field': 'name', 'data-key': 'name', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' })),
          h('label', { class: 'control is-inline table-type' }, h('span', null, 'Measured in'), menu('pollutant-units', pollutantValue(pollutant, 'units'), [
            ...(pollutant.units === null ? [[pollutantValue(pollutant, 'units'), `${pollutantValue(pollutant, 'units')}, which SWMM does not know`] as const] : []),
            ...CONCENTRATIONS.map((one) => [one, CONCENTRATION_WORDS[one]] as const),
          ], { 'data-field': 'pollutant', 'data-part': 'units' })),
          h('button', { class: 'edit', type: 'button', 'data-do': 'drop', 'data-key': 'drop', 'aria-label': `Remove the pollutant ${pollutant.name}` }, 'Remove')),
        h('p', { class: 'table-uses' }, [
          off.length > 0 ? `The runoff washes it off ${some(off)}.` : landusesOf(model).length > 0 ? 'No land use washes it off yet: the land uses say how.' : 'No land use washes it off: the model has none yet.',
          ...(uses.length > 0 ? [`${capital(list(uses))}.`] : []),
        ].join(' ')),
        h('p', { class: 'field-problem table-problem', role: 'alert', 'data-said': pollutant.problem ?? '' }, pollutant.problem ?? ''),
        h('div', { class: 'quality-groups' },
          h('div', { class: 'lid-layer', role: 'group', 'aria-labelledby': 'pollutant-from' },
            h('h3', { id: 'pollutant-from' }, 'How much of it is in'),
            number('rain', 'The rain', unit),
            number('groundwater', 'Groundwater', unit),
            number('rdii', 'Water that leaks into the sewers', unit, 'What SWMM calls RDII: rain that finds its way in through joints and cracks.'),
            number('dwf', 'The steady inflow of a node', unit, 'Sewage, mostly. A node can say otherwise.'),
            number('start', 'All the pipes at the start', unit)),
          h('div', { class: 'lid-layer', role: 'group', 'aria-labelledby': 'pollutant-fate' },
            h('h3', { id: 'pollutant-fate' }, 'What becomes of it'),
            number('decay', 'Decays by', 'a day', 'As a part of what is there. Below 0 for something that grows.'),
            field('pollutant-snow', 'Builds up only where there is snow', menu('pollutant-snow', pollutantValue(pollutant, 'snow'), [['NO', 'No'], ['YES', 'Yes, as road salt does']], { 'data-field': 'pollutant', 'data-part': 'snow' }), '', '', true),
            others.length === 0 && comes === '' ? null : field('pollutant-with', 'Comes with', menu('pollutant-with', comes, [['', 'Nothing else'], ...(comes !== '' && !others.some((one) => key(one.name) === key(comes)) ? [[comes, `${comes}, which the model has not`] as const] : []), ...others.map((one) => [one.name, one.name] as const)], { 'data-field': 'pollutant', 'data-part': 'with' }), '', 'A metal that sticks to the solids is washed off with them.', true),
            comes === '' ? null : number('share', `For each unit of ${comes}`, '', `What is washed off of ${comes} brings this much of ${pollutant.name} with it, in the units of the two.`)))),
    ];
  }

  function functionsOf(model: Model, landuse: Landuse, pollutant: Pollutant, at: number, units: Units): HTMLElement {
    const id = slug(pollutant.name, at);
    const [up, off] = [buildupOf(model, landuse.name, pollutant.name), washoffOf(model, landuse.name, pollutant.name)];
    const mass = massOf(pollutant.units, units.metric);
    const unit = pollutant.units ? CONCENTRATION_WORDS[pollutant.units] : '';
    const per = `${mass}/${up.per === 'CURB' ? 'curb' : units.area}`;
    const data = (kind: 'buildup' | 'washoff', name: string): Record<string, string> => ({ 'data-field': kind, 'data-pollutant': pollutant.name, 'data-part': name });
    const grows = (name: BuildupField, label: string, of: string, hint = ''): HTMLElement => field(`up-${id}-${name}`, label, box(`up-${id}-${name}`, up.numbers[{ c1: 0, c2: 1, c3: 2 }[name as 'c1' | 'c2' | 'c3']] ?? '', data('buildup', name)), of, hint);
    const goes = (name: WashoffField, label: string, of: string, hint = ''): HTMLElement => field(`off-${id}-${name}`, label, box(`off-${id}-${name}`, off.numbers[{ c1: 0, c2: 1, sweep: 2, bmp: 3 }[name as 'c1' | 'c2' | 'sweep' | 'bmp']] ?? '', data('washoff', name)), of, hint);
    const doc = host.doc() as Doc;
    const series = seriesFor(doc, 'other');
    const dry = (Number(optionText(model, 'DRY_DAYS')) || 0) === 0;
    const follows = up.numbers[2];
    const isTaken = up.kind === 'EXT' && !series.some((name) => key(name) === key(follows));
    const clash = isTaken ? clashOf(doc, 'other', follows) : null;
    const said = [up.problem, off.problem].filter((one): one is string => one !== null).join(' ');
    return h('div', { class: 'lid-layer quality-pair', role: 'group', 'aria-label': pollutant.name, 'data-pollutant': pollutant.name },
      h('h3', null, pollutant.name),
      h('p', { class: 'field-problem pair-problem', role: 'alert', 'data-said': said }, said),
      field(`up-${id}-kind`, 'Builds up between rains', menu(`up-${id}-kind`, up.kind ?? '', [
        ...(up.kind === null ? [['', `${up.row?.[2] ?? ''}, which SWMM does not know`] as const] : []),
        ...(['NONE', 'POW', 'EXP', 'SAT', 'EXT'] as const).map((kind) => [kind, capital(BUILDUP_WORDS[kind])] as const),
      ], data('buildup', 'kind')), '', up.kind === null || up.kind === 'NONE' ? '' : `The runoff washes off no more than has built up, whatever is said below.${dry ? ' The model has no dry days before its run, so it starts on clean ground, but for what a subcatchment says is on it.' : ''}`, true),
      ...(up.kind === null || up.kind === 'NONE' ? [] : [
        grows('c1', 'The most that builds up', per),
        ...(up.kind === 'POW' ? [grows('c2', 'In the first dry day', per, 'With 0 nothing ever builds up.'), grows('c3', 'Power of the days', '', 'With 1 it builds up evenly, and below 1 ever more slowly.')] : []),
        ...(up.kind === 'EXP' ? [grows('c2', 'Rate', 'a day', 'The part of what is still missing that comes in a day, roughly.')] : []),
        ...(up.kind === 'SAT' ? [grows('c3', 'Half of it is there after', 'days')] : []),
        ...(up.kind === 'EXT' ? [
          field(`up-${id}-c3`, 'Time series', menu(`up-${id}-c3`, follows, [...(isTaken ? [[follows, takenLabel(doc, 'other', follows)] as const] : []), ...series.map((name) => [name, name] as const)], data('buildup', 'c3')), '', `What builds up in a day, in ${per}, as the series has it.${clash ? ` ${clash.why} Pick another, or make one under Time series in the menu above.` : ''}`, true),
          grows('c2', 'The series is multiplied by', ''),
        ] : []),
        field(`up-${id}-per`, 'Counted for each', menu(`up-${id}-per`, up.per, [['AREA', `${units.area === 'ha' ? 'hectare' : 'acre'} of the land use`], ['CURB', 'unit of curb length']], data('buildup', 'per')), '', '', true),
      ]),
      second(field(`off-${id}-kind`, 'The runoff washes it off', menu(`off-${id}-kind`, off.kind ?? '', [
        ...(off.kind === null ? [['', `${off.row?.[2] ?? ''}, which SWMM does not know`] as const] : []),
        ...(['NONE', 'EXP', 'RC', 'EMC'] as const).map((kind) => [kind, capital(WASHOFF_WORDS[kind])] as const),
      ], data('washoff', 'kind')), '', '', true)),
      ...(off.kind === null || off.kind === 'NONE' ? [] : [
        off.kind === 'EMC' ? goes('c1', 'Concentration of the runoff', unit) : goes('c1', 'Coefficient', ''),
        ...(off.kind === 'EMC' ? [] : [goes('c2', 'Exponent', '', off.kind === 'EXP' ? `What is washed off in an hour is the coefficient, times the runoff in ${units.rate} to this power, times what has built up.` : `What is washed off in a second is the coefficient times the runoff in ${units.flow} to this power, in ${mass === 'counts' ? 'counts' : pollutant.units === 'UG/L' ? 'µg' : 'mg'}.`)]),
        goes('sweep', 'A sweeping takes out', '%', 'Of what has built up and can be swept.'),
        goes('bmp', 'A treatment on the ground takes out', '%', 'Of what is washed off: a filter strip or the like.'),
      ]));
  }

  function landuseCard(model: Model, landuse: Landuse): HTMLElement[] {
    const all = landusesOf(model);
    const units = unitsOf(model);
    const places = coveredBy(model, landuse.name);
    const whole = places.length === 1 && Number(coverOf(model, places[0] as string, landuse.name)) === 100;
    const pollutants = pollutantsOf(model);
    const sweep = (name: SweepField, at: number, label: string, of: string, hint = ''): HTMLElement => field(`sweep-${name}`, label, box(`sweep-${name}`, landuse.row[at] ?? '0', { 'data-field': 'sweep', 'data-part': name }), of, hint);
    return [
      h('label', { class: 'control is-inline table-pick' }, h('span', null, 'Land use'),
        h('select', { id: 'landuse-pick', 'data-key': 'pick' }, ...all.map((one) => h('option', { value: one.name, selected: one === landuse }, `${one.name}${one.problem === null && landuseTrouble(model, one.name).length === 0 ? '' : ' (SWMM would stop)'}`))),
        h('span', { class: 'table-count' }, all.length === 1 ? 'the only one' : `of ${all.length}`)),
      h('div', { class: 'table-card quality-card', 'data-name': landuse.name },
        h('div', { class: 'table-head' },
          h('label', { class: 'control is-inline table-name' }, h('span', null, 'Name'), h('input', { type: 'text', value: landuse.name, 'data-field': 'name', 'data-key': 'name', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' })),
          h('button', { class: 'edit', type: 'button', 'data-do': 'drop', 'data-key': 'drop', 'aria-label': `Remove the land use ${landuse.name}` }, 'Remove')),
        h('p', { class: 'table-uses' }, places.length === 0 ? 'No subcatchment is of it yet, so SWMM does nothing with it. The form of a subcatchment says how much of it is of each land use.' : whole ? `All of ${places[0]} is of it.` : `${capital(some(places))} ${places.length === 1 ? 'is' : 'are'} of it, in part or in all.`),
        h('p', { class: 'field-problem table-problem', role: 'alert', 'data-said': landuse.problem ?? '' }, landuse.problem ?? ''),
        h('div', { class: 'quality-groups' },
          ...pollutants.map((pollutant, at) => functionsOf(model, landuse, pollutant, at, units)),
          pollutants.length === 0 ? h('p', { class: 'hint' }, 'The model has no pollutants yet. With one, this is where it builds up and washes off.') : null,
          h('div', { class: 'lid-layer', role: 'group', 'aria-labelledby': 'sweep-title' },
            h('h3', { id: 'sweep-title' }, 'Street sweeping'),
            sweep('every', 1, 'Swept every', 'days', '0 for never.'),
            sweep('part', 2, 'Part that a sweeping can reach', '', 'From 0 to 1. What a sweeping takes of that is said for each pollutant.'),
            sweep('since', 3, 'Last swept before the start', 'days')))),
    ];
  }

  function draw(doc: Doc, what: Showing): void {
    const model = modelOf(doc);
    lead.textContent = LEAD[what];
    const wrong = [
      ...pollutantsOf(model).filter((one) => one.problem !== null).map((one) => one.name),
      ...landusesOf(model).filter((one) => one.problem !== null || landuseTrouble(model, one.name).length > 0).map((one) => one.name),
    ];
    const stray = strayLines(model);
    const empty = (what === 'pollutant' ? pollutantsOf(model) : landusesOf(model)).length === 0;
    note.textContent = wrong.length + stray.length > 0 ? `SWMM would stop${wrong.length > 0 ? ` at ${some(wrong)}` : ''}, and not run.${stray.length > 0 ? ` ${stray.slice(0, 2).join(' ')}${stray.length > 2 ? ` And ${count(stray.length - 2, 'more line')} like that.` : ''}` : ''}`
      : empty ? (what === 'pollutant' ? 'The model has no pollutants yet.' : 'The model has no land uses yet.') : '';
    note.classList.toggle('is-wrong', wrong.length + stray.length > 0);
    const held = document.activeElement instanceof HTMLElement && frame.contains(document.activeElement) ? document.activeElement.dataset['key'] : undefined;
    const typing = held === undefined ? null : typingOf(document.activeElement);
    const one = what === 'pollutant' ? pollutantOf(model) : landuseOf(model);
    frame.replaceChildren(...(!one ? [] : what === 'pollutant' ? pollutantCard(model, one as Pollutant) : landuseCard(model, one as Landuse)));
    const wanted = next ? next() : held === undefined ? null : frame.querySelector<HTMLElement>(`[data-key="${held}"]`);
    wanted?.focus();
    if (!next) retype(wanted, typing);
    next = null;
  }

  function show(force = false): void {
    const doc = host.doc();
    const what = showing();
    if (!doc || !what || part.hidden) {
      drawn = '';
      return;
    }
    const model = modelOf(doc);
    // What the form says depends on every line of these sections, on the series that are free, on what else the series of a
    // build-up is, which its menu says by the names of the parts that have it, and on the units.
    const taken = rowsOf(model, 'BUILDUP').flatMap((row) => (key(row[2] ?? '').startsWith('EXT') ? [[takenLabel(doc, 'other', row[5] ?? ''), clashOf(doc, 'other', row[5] ?? '')]] : []));
    const sign = JSON.stringify([what, picked[what], (['POLLUTANTS', 'LANDUSES', 'BUILDUP', 'WASHOFF', 'COVERAGES', 'LOADINGS', 'TREATMENT'] as const).map((section) => rowsOf(model, section)), pollutantsOf(model).map((one) => pollutantUses(model, one.name)), seriesFor(doc, 'other'), taken, unitsOf(model), optionText(model, 'DRY_DAYS')]);
    if (!force && sign === drawn) return;
    drawn = sign;
    draw(doc, what);
  }

  /** Takes a change, or says why it goes nowhere: at the pollutant of a land use that it is about, or at the top of the card. */
  function take(outcome: Outcome, control: Element | null, words = ''): void {
    const doc = host.doc();
    // What an earlier refusal said goes: each line says again what the file has it say.
    for (const said of frame.querySelectorAll<HTMLElement>('[data-said]')) said.textContent = said.dataset['said'] ?? '';
    problem.textContent = '';
    if ('problem' in outcome) {
      const said = control?.closest('.quality-pair')?.querySelector('.pair-problem') ?? frame.querySelector('.table-problem') ?? problem;
      said.textContent = outcome.problem;
      // A menu goes back to what the file has, since the fields under it are of that. What was typed stays, to be mended.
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
    const what = showing();
    if (!doc || !what) return;
    if (control.id === 'pollutant-pick' || control.id === 'landuse-pick') {
      picked[what] = control.value;
      show(true);
      return;
    }
    const model = modelOf(doc);
    const name = control.dataset['field'];
    const now = (what === 'pollutant' ? pollutantOf(model) : landuseOf(model))?.name;
    if (now === undefined || !name) return;
    control.removeAttribute('aria-invalid');
    const of = control.dataset['part'] ?? '';
    if (name === 'name') {
      const wanted = control.value.trim();
      const outcome = what === 'pollutant' ? renamePollutant(doc, now, wanted) : renameLanduse(doc, now, wanted);
      if (!('problem' in outcome)) picked[what] = wanted;
      take(outcome, control, `${now} is now ${wanted}, on every line that names it.`);
    } else if (name === 'pollutant') take(setPollutant(doc, now, of as PollutantField, control.value), control);
    else if (name === 'sweep') take(setSweeping(doc, now, of as SweepField, control.value), control);
    else if (name === 'buildup') take(setBuildup(doc, now, control.dataset['pollutant'] ?? '', of as BuildupField, control.value), control);
    else if (name === 'washoff') take(setWashoff(doc, now, control.dataset['pollutant'] ?? '', of as WashoffField, control.value), control);
  });

  frame.addEventListener('keydown', (event) => {
    // Enter takes what was typed, as leaving the field does.
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.target.blur();
  });

  frame.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-do="drop"]');
    const doc = host.doc();
    const what = showing();
    if (!button || !doc || !what) return;
    const model = modelOf(doc);
    const all = what === 'pollutant' ? pollutantsOf(model) : landusesOf(model);
    const one = what === 'pollutant' ? pollutantOf(model) : landuseOf(model);
    if (!one) return;
    const outcome = what === 'pollutant' ? removePollutant(doc, one.name) : removeLanduse(doc, one.name);
    if (!('problem' in outcome)) {
      const at = all.findIndex((other) => other === one);
      picked[what] = (all[at + 1] ?? all[at - 1])?.name ?? '';
      next = () => frame.querySelector<HTMLElement>(`#${what}-pick`) ?? adds[what];
    }
    const places = what === 'landuse' ? coveredBy(model, one.name) : [];
    take(outcome, null, what === 'pollutant' ? `The pollutant ${one.name} is out, with how it builds up and washes off. Undo brings it back.`
      : `The land use ${one.name} is out${places.length > 0 ? `, and ${count(places.length, 'subcatchment')} ${places.length === 1 ? 'has' : 'have'} no share of it any more` : ''}. Undo brings it back.`);
  });

  for (const what of ['pollutant', 'landuse'] as const) {
    adds[what].addEventListener('click', () => {
      const doc = host.doc();
      if (!doc) return;
      const added = what === 'pollutant' ? addPollutant(doc) : addLanduse(doc);
      picked[what] = added.name;
      problem.textContent = '';
      next = () => frame.querySelector<HTMLElement>('[data-field="name"]');
      host.apply(added.doc, what === 'pollutant' ? `The pollutant ${added.name} is added, in mg/L. Nothing brings it into the water yet.` : `The land use ${added.name} is added. No subcatchment is of it yet.`);
    });
  }

  return { show: () => show() };
}
