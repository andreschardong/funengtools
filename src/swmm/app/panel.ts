// The form beside the map: the numbers of the part that is selected, or of the run as a whole. A change is taken when
// the field is left or Enter is pressed, and a number that SWMM would refuse is said under the field and goes nowhere.
import { h } from '../../shared/dom';
import type { Child } from '../../shared/dom';
import type { Doc } from '../edit/doc';
import type { Field, Group } from '../edit/fields';

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** SWMM writes dates as month/day/year, and a date field of a browser wants year-month-day. */
const toField = (date: string): string => {
  const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(date);
  return parts ? `${parts[3]}-${(parts[1] as string).padStart(2, '0')}-${(parts[2] as string).padStart(2, '0')}` : '';
};
const toFile = (date: string): string => {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  return parts ? `${parts[2]}/${parts[3]}/${parts[1]}` : '';
};

/** One field with its label, unit, hint and the place for what is wrong with it. `take` gets what was typed and answers with the trouble, if any. */
export function fieldRow(id: string, label: string, type: Field['type'], value: string, take: (typed: string) => string | null, extra: { unit?: string; hint?: string; choices?: Field['choices'] } = {}): HTMLElement {
  const hint = extra.hint === undefined ? null : h('p', { class: 'field-hint', id: `${id}-hint` }, extra.hint);
  const problem = h('p', { class: 'field-problem', id: `${id}-problem`, role: 'alert' });
  const described = `${hint ? `${id}-hint ` : ''}${id}-problem`;
  let control: Control;
  if (type === 'choice') {
    control = h('select', { id, 'aria-describedby': described }, ...(extra.choices ?? []).map(([choice, text]) => h('option', { value: choice }, text)));
    control.value = value;
  } else if (type === 'table') {
    control = h('textarea', { id, rows: Math.min(Math.max(value.split('\n').length + 1, 4), 12), spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off', 'aria-describedby': described });
    control.value = value;
  } else {
    control = h('input', {
      id, type: type === 'date' ? 'date' : 'text', inputmode: type === 'number' ? 'decimal' : null, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
      value: type === 'date' ? toField(value) : value, 'aria-describedby': described,
    });
  }
  let taken = control.value;
  const commit = (): void => {
    if (control.value === taken) {
      // Back at what was taken before: whatever was wrong with the typing in between is gone with it.
      problem.textContent = '';
      control.removeAttribute('aria-invalid');
      return;
    }
    const wrong = take(type === 'date' ? toFile(control.value) : control.value);
    problem.textContent = wrong ?? '';
    if (wrong === null) {
      taken = control.value;
      // What was typed is taken: a form that is drawn again a moment later does not carry it over as typing.
      if (!(control instanceof HTMLSelectElement)) control.defaultValue = control.value;
      control.removeAttribute('aria-invalid');
    } else control.setAttribute('aria-invalid', 'true');
  };
  control.addEventListener('change', commit);
  if (type !== 'table' && type !== 'choice') {
    control.addEventListener('keydown', (event) => {
      if ((event as KeyboardEvent).key === 'Enter') commit();
    });
  }
  const wide = type !== 'number';
  return h('div', { class: wide ? `field is-wide${type === 'table' ? ' is-table' : ''}` : 'field' },
    h('label', { for: id }, label),
    h('span', { class: 'field-box' }, control, extra.unit === undefined ? null : h('span', { class: 'unit' }, extra.unit)),
    hint, problem);
}

export interface PanelParts {
  title: string;
  /** What comes before the groups: the menu of parts and the name. */
  top: Child[];
  groups: Group[];
  facts: [string, string][];
  /** What comes after them: the buttons. */
  bottom: Child[];
}

/** Fills the panel. `doc` gives the model as it is when a field is left, which may be later than when the panel was made. */
export function fillPanel(box: HTMLElement, parts: PanelParts, doc: () => Doc, apply: (next: Doc) => void): void {
  const shown: Child[] = [
    h('h2', { id: 'props-title' }, parts.title),
    ...parts.top,
    ...parts.groups.map(({ title, fields }) => h('fieldset', { class: 'group' },
      h('legend', null, title),
      ...fields.map((field) => fieldRow(`f-${field.id}`, field.label, field.type, field.value, (typed) => {
        const outcome = field.set(doc(), typed);
        if ('problem' in outcome) return outcome.problem;
        apply(outcome);
        return null;
      }, { ...(field.unit === undefined ? {} : { unit: field.unit }), ...(field.hint === undefined ? {} : { hint: field.hint }), ...(field.choices === undefined ? {} : { choices: field.choices }) })))),
    parts.facts.length ? h('dl', { class: 'facts is-derived' }, ...parts.facts.map(([name, value]) => h('div', null, h('dt', null, name), h('dd', null, value)))) : null,
    ...parts.bottom,
  ];
  box.replaceChildren(...shown.flatMap((part) => (part === null || part === undefined || part === false ? [] : [part instanceof Node ? part : String(part)])));
}
