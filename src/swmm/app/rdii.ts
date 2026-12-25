// The unit hydrographs of the Data tab, one at a time: the rain gauge that it answers to and its three responses, for
// all months or for one month. The form of a node (fields.ts) has a node take water by one. The menu of the tab
// (data.ts) shows and hides this part.
import { key, numberOf, rowsOf } from '../../compare/model';
import type { Model } from '../../compare/model';
import { byId, h, retype, typingOf } from '../../shared/dom';
import { digits } from '../../shared/numbers';
import { modelOf } from '../edit/doc';
import type { Doc } from '../edit/doc';
import { unitsOf } from '../edit/fields';
import { roughRain, wetStepOf } from '../edit/gauges';
import { namesOf } from '../edit/objects';
import { MONTH_NAMES, RESPONSES, addHydrograph, broughtIn, dropUnread, endOf, hydrographNamed, hydrographsOf, leakOf, leaksLeftOut, likeAllMonths, losesFirst, removeHydrograph, renameHydrograph, setHydrographGauge, setShape, shapeValue, takersOf } from '../edit/rdii';
import type { Hydrograph, Response, ShapeField } from '../edit/rdii';
import { lengthSaid } from '../edit/tables';
import type { Outcome } from '../edit/tables';
import { box, capital, field, menu, some } from './quality';

export interface Host {
  /** The model as it is now, or nothing where there is none. */
  doc: () => Doc | null;
  apply: (next: Doc, note?: string) => void;
}
export interface HydrographForm {
  /** Shows the unit hydrographs of the model as it is now, where the tab shows them. */
  show(): void;
}

const RESPONSE_TITLES = ['Short: the fast answer', 'Medium', 'Long: the slow answer'] as const;

export function watchHydrographs(host: Host): HydrographForm {
  const part = byId('hydrographs-part');
  const show$ = byId<HTMLSelectElement>('data-show');
  const add = byId<HTMLButtonElement>('hydrograph-add');
  const note = byId('hydrographs-note');
  const problem = byId('hydrographs-problem');
  const frame = byId('hydrographs');
  let picked = '';
  /** The month whose numbers the form shows, 0 for January, or nothing for all months. */
  let month: number | null = null;
  let drawn = '';
  /** The model that a change was refused for. What the card says of that goes with the next change, wherever that is made. */
  let refused: Doc | null = null;
  /** Where the keyboard goes after the next drawing: to a field that has just come. */
  let next: (() => HTMLElement | null | undefined) | null = null;

  const chosen = (model: Model): Hydrograph | undefined => hydrographNamed(model, picked) ?? hydrographsOf(model)[0];
  /** The gauge that SWMM takes the rain of: the one that a line names, or else the first of the model. */
  const gaugeOf = (model: Model, one: Hydrograph): string => one.gauge || (namesOf(model, 'gage')[0] ?? '');

  /** What the responses bring between them for all months or for the one that is shown, and what SWMM makes of some without a word. */
  function sum(doc: Doc, one: Hydrograph): string {
    const wetStep = wetStepOf(doc);
    const { share, said, step, uneven } = broughtIn(one, month, wetStep);
    const rain = one.still === null ? roughRain(doc, gaugeOf(modelOf(doc), one)) : null;
    const when = month === null ? '' : ` in ${MONTH_NAMES[month]}`;
    const others = month === null ? [...one.own.keys()].filter((m) => broughtIn(one, m, wetStep).share > 0).sort((a, b) => a - b).map((m) => MONTH_NAMES[m] as string) : [];
    const brings = share > 0 ? `Between them the responses bring ${uneven || rain !== null ? 'about ' : ''}${digits(share * 100, 3)}% of the rain on the area into the sewer${when}${losesFirst(one, month) ? ', counted after the rain that is lost first' : ''}.`
      : others.length > 0 ? `No response brings any rain in outside ${some(others)}.` : `No response brings any rain in${when}.`;
    const rough = said === null ? null : `Their R says ${digits(said * 100, 3)}%, but SWMM adds the responses up in steps of ${lengthSaid(step)}, which is rough for one this short.`;
    return [brings, share > 0 ? rain : null, rough, one.idle, one.cut].filter((words) => words !== null).join(' ');
  }

  function card(doc: Doc, model: Model, one: Hydrograph): HTMLElement[] {
    const all = hydrographsOf(model);
    const units = unitsOf(model);
    const gauges = namesOf(model, 'gage');
    const takers = takersOf(model, one.name);
    const area = takers.reduce((sum, node) => sum + (numberOf(leakOf(model, node)?.area) ?? 0), 0);
    const leftOut = leaksLeftOut(model);
    const own = month !== null && one.own.has(month);
    const unread = one.lines.filter((line) => line.wrong !== null).length;
    const number = (k: Response, name: ShapeField, label: string, of = '', hint = ''): HTMLElement => field(`uh-${RESPONSES[k]}-${name}`, label,
      box(`uh-${RESPONSES[k]}-${name}`, shapeValue(one, month, k, name), { 'data-field': 'shape', 'data-k': String(k), 'data-part': name }), of, hint);
    const response = (k: Response): HTMLElement => {
      const end = endOf(one, month, k);
      return h('div', { class: 'lid-layer', role: 'group', 'aria-labelledby': `uh-${RESPONSES[k]}` },
        h('h3', { id: `uh-${RESPONSES[k]}` }, RESPONSE_TITLES[k]),
        number(k, 'r', 'Share of the rain (R)', '', k === 0 ? 'Such as 0.01 for a hundredth. Empty for no such response.' : ''),
        number(k, 't', 'Hours to its peak (T)', 'h'),
        number(k, 'k', 'Falls this many times as long (K)', '', end === null ? '' : `It ends ${digits(end, 3)} h after its rain.`),
        number(k, 'dmax', 'Rain lost before any comes in, at most', units.depth, k === 0 ? 'What wets the ground first. 0 for none.' : ''),
        number(k, 'drec', 'Of that, back in a day', units.depth),
        number(k, 'd0', 'Lost already at the start', units.depth));
    };
    const known = gauges.find((gauge) => key(gauge) === key(one.gauge));
    return [
      h('label', { class: 'control is-inline table-pick' }, h('span', null, 'Unit hydrograph'),
        h('select', { id: 'hydrograph-pick', 'data-key': 'pick' }, ...all.map((other) => h('option', { value: other.name, selected: other === one }, `${other.name}${other.problem === null ? '' : ' (SWMM would stop)'}`))),
        h('span', { class: 'table-count' }, all.length === 1 ? 'the only one' : `of ${all.length}`)),
      h('div', { class: 'table-card quality-card', 'data-name': one.name },
        h('div', { class: 'table-head' },
          h('label', { class: 'control is-inline table-name' }, h('span', null, 'Name'), h('input', { type: 'text', value: one.name, 'data-field': 'name', 'data-key': 'name', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' })),
          h('button', { class: 'edit', type: 'button', 'data-do': 'drop', 'data-key': 'drop', 'aria-label': `Remove the unit hydrograph ${one.name}` }, 'Remove')),
        h('p', { class: 'table-uses' }, takers.length === 0 ? 'No node takes water by it yet, so it brings nothing into the sewer. The form of a node has a node take water by one.'
          : `${capital(some(takers))} ${takers.length === 1 ? 'takes' : 'take'} water by it, from the rain on ${digits(area, 4)} ${units.area}${takers.length === 1 ? '' : ' between them'}.${leftOut === null ? '' : ` ${capital(leftOut)}, so it brings nothing in.`}`),
        h('p', { class: 'field-problem table-problem', role: 'alert', 'data-said': one.problem ?? '' }, one.problem ?? ''),
        unread === 0 ? null : h('p', null, h('button', { class: 'edit', type: 'button', 'data-do': 'unread', 'data-key': 'unread' }, `Take out the ${unread === 1 ? 'line' : `${unread} lines`} that SWMM cannot read`)),
        h('div', { class: 'quality-groups' },
          h('div', { class: 'uh-top' },
            field('hydrograph-gauge', 'Answers to the rain of', menu('hydrograph-gauge', known ?? one.gauge, [
              ...(one.gauge === '' ? [['', gauges[0] === undefined ? 'No gauge' : `${gauges[0]}, the first of the model: no line says which`] as const] : []),
              ...(one.gauge !== '' && known === undefined ? [[one.gauge, `${one.gauge}, which the model has not`] as const] : []),
              ...gauges.map((gauge) => [gauge, gauge] as const),
            ], { 'data-field': 'gauge' }), '', one.still ?? '', true),
            one.still === null || gauges.length === 0 ? null : h('p', null, h('button', { class: 'edit', type: 'button', 'data-do': 'follow', 'data-key': 'follow' }, `Have SWMM follow the rain of ${gaugeOf(model, one)}`)),
            field('hydrograph-month', 'The numbers below are for', menu('hydrograph-month', month === null ? '' : String(month), [
              ['', 'All months'],
              ...MONTH_NAMES.map((name, m) => [String(m), one.own.has(m) ? `${name}, which has its own` : name] as const),
            ], {}), '', month === null ? (one.own.size === 0 ? '' : `${capital(some([...one.own.keys()].sort((a, b) => a - b).map((m) => MONTH_NAMES[m] as string)))} ${one.own.size === 1 ? 'has' : 'have'} numbers of ${one.own.size === 1 ? 'its' : 'their'} own.`)
              : own ? `${MONTH_NAMES[month]} has numbers of its own.` : `${MONTH_NAMES[month]} has the numbers of all months. A number typed here gives it its own.`, true),
            own ? h('p', null, h('button', { class: 'edit', type: 'button', 'data-do': 'like', 'data-key': 'like' }, `Give ${MONTH_NAMES[month as number]} the numbers of all months`)) : null),
          h('p', { class: 'hint uh-sum' }, sum(doc, one)),
          response(0), response(1), response(2))),
    ];
  }

  function draw(doc: Doc): void {
    const model = modelOf(doc);
    const wrong = hydrographsOf(model).filter((one) => one.problem !== null).map((one) => one.name);
    note.textContent = wrong.length > 0 ? `SWMM would stop at ${some(wrong)}, and not run.` : hydrographsOf(model).length === 0 ? 'The model has no unit hydrographs yet.' : '';
    note.classList.toggle('is-wrong', wrong.length > 0);
    const held = document.activeElement instanceof HTMLElement && frame.contains(document.activeElement) ? document.activeElement.dataset['key'] : undefined;
    const typing = held === undefined ? null : typingOf(document.activeElement);
    const one = chosen(model);
    frame.replaceChildren(...(one ? card(doc, model, one) : []));
    const wanted = next ? next() : held === undefined ? null : frame.querySelector<HTMLElement>(`[data-key="${held}"]`);
    wanted?.focus();
    if (!next) retype(wanted, typing);
    next = null;
  }

  function show(force = false): void {
    const doc = host.doc();
    if (!doc || show$.value !== 'hydrograph' || part.hidden) {
      drawn = '';
      return;
    }
    const model = modelOf(doc);
    const one = chosen(model);
    const sign = JSON.stringify([picked, month, rowsOf(model, 'HYDROGRAPHS'), rowsOf(model, 'RDII'), namesOf(model, 'gage'), namesOf(model, 'node'), unitsOf(model), leaksLeftOut(model), wetStepOf(doc), one && [one.still, roughRain(doc, gaugeOf(model, one))]]);
    const isOver = refused !== null && refused !== doc;
    if (!force && sign === drawn && !isOver) return;
    if (isOver) problem.textContent = '';
    refused = null;
    drawn = sign;
    draw(doc);
  }

  /** Takes a change, or says at the top of the card why it goes nowhere. */
  function take(outcome: Outcome, control: Element | null, words = ''): void {
    const doc = host.doc();
    // What an earlier refusal said goes: the line says again what the file has it say.
    for (const said of frame.querySelectorAll<HTMLElement>('[data-said]')) said.textContent = said.dataset['said'] ?? '';
    problem.textContent = '';
    refused = 'problem' in outcome ? doc : null;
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
    if (control.id === 'hydrograph-pick') {
      picked = control.value;
      month = null;
      show(true);
      return;
    }
    if (control.id === 'hydrograph-month') {
      month = control.value === '' ? null : Number(control.value);
      show(true);
      return;
    }
    const now = chosen(modelOf(doc))?.name;
    const name = control.dataset['field'];
    if (now === undefined || !name) return;
    control.removeAttribute('aria-invalid');
    if (name === 'name') {
      const wanted = control.value.trim();
      const outcome = renameHydrograph(doc, now, wanted);
      if (!('problem' in outcome)) picked = wanted;
      take(outcome, control, `${now} is now ${wanted}, at the nodes that take water by it too.`);
    } else if (name === 'gauge') take(setHydrographGauge(doc, now, control.value), control);
    else take(setShape(doc, now, month, Number(control.dataset['k']) as Response, control.dataset['part'] as ShapeField, control.value), control);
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
    const all = hydrographsOf(model);
    const one = chosen(model);
    if (!one) return;
    // The button goes with what it did, and the keyboard goes on to what is left. A refusal leaves both where they are.
    const done = (outcome: Outcome, words: string, to: () => HTMLElement | null): void => {
      if (!('problem' in outcome)) next = to;
      take(outcome, null, words);
    };
    const act = button.dataset['do'];
    if (act === 'like') {
      if (month !== null) done(likeAllMonths(doc, one.name, month), `${MONTH_NAMES[month]} has the numbers of all months again.`, () => frame.querySelector<HTMLElement>('#hydrograph-month'));
    } else if (act === 'follow') {
      const gauge = gaugeOf(model, one);
      done(setHydrographGauge(doc, one.name, gauge), `SWMM follows the rain of ${gauge} now.`, () => frame.querySelector<HTMLElement>('#hydrograph-gauge'));
    } else if (act === 'unread') {
      done(dropUnread(doc, one.name), `What SWMM could not read of ${one.name} is out. Undo brings it back.`, () => frame.querySelector<HTMLElement>('[data-field="name"]'));
    } else {
      const outcome = removeHydrograph(doc, one.name);
      if (!('problem' in outcome)) {
        const at = all.indexOf(one);
        picked = (all[at + 1] ?? all[at - 1])?.name ?? '';
        month = null;
      }
      done(outcome, `The unit hydrograph ${one.name} is out. Undo brings it back.`, () => frame.querySelector<HTMLElement>('#hydrograph-pick') ?? add);
    }
  });

  add.addEventListener('click', () => {
    const doc = host.doc();
    if (!doc) return;
    const added = addHydrograph(doc);
    problem.textContent = '';
    refused = 'problem' in added ? doc : null;
    if ('problem' in added) {
      problem.textContent = added.problem;
      return;
    }
    picked = added.name;
    month = null;
    next = () => frame.querySelector<HTMLElement>('[data-field="name"]');
    host.apply(added.doc, `The unit hydrograph ${added.name} is added: three responses of a hundredth of the rain each, to start from. No node takes water by it yet.`);
  });

  return { show: () => show() };
}
