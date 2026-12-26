// The control rules as a form: a rule is its conditions, what it does when they hold and what it does otherwise. A
// change is one line of the file, read the way SWMM reads it, and what SWMM would stop at, or take for something else,
// is said under the clause and goes nowhere.
import { key, numberOf } from '../../compare/model';
import type { Model } from '../../compare/model';
import { count } from '../../compare/words';
import { byId, h, retype, typingOf } from '../../shared/dom';
import type { Child } from '../../shared/dom';
import { modelOf } from '../edit/doc';
import type { Doc } from '../edit/doc';
import { find } from '../edit/objects';
import {
  RELATIONS, actionText, addClause, addRule, asksOf, clauseAt, conditionText, fitAction, fitCondition, hazardsOf, namesFor, removeClause, removeRule, renameRule, rulesOf, rulesText, setClause,
  setJoin, setPriority, setRulesText, subjectsOf, unitOf, valuesAbove,
} from '../edit/rules';
import type { Acted, Action, Clause, Condition, Relation, Rule, Subject } from '../edit/rules';
import type { Outcome } from '../edit/tables';
import { unitsOf } from '../edit/units';
import type { Units } from '../edit/units';

export interface Host {
  /** The model as it is now, or nothing where there is none. */
  doc: () => Doc | null;
  apply: (next: Doc, note?: string) => void;
}
export interface RulesForm {
  /** Shows the rules of the model as it is now. */
  show(): void;
}

const SUBJECT: Record<Subject, string> = { NODE: 'Node', LINK: 'Link', CONDUIT: 'Conduit', PUMP: 'Pump', ORIFICE: 'Orifice', WEIR: 'Weir', OUTLET: 'Outlet', GAGE: 'Rain gauge', SIMULATION: 'The run' };
const ASK: Record<string, string> = {
  DEPTH: 'depth', HEAD: 'head', VOLUME: 'volume', INFLOW: 'lateral inflow', MAXDEPTH: 'full depth', FLOW: 'flow', VELOCITY: 'velocity', STATUS: 'status', FULLFLOW: 'full flow',
  FULLDEPTH: 'full depth', LENGTH: 'length', SLOPE: 'slope', TIMEOPEN: 'time open', TIMECLOSED: 'time closed', SETTING: 'setting', TIME: 'hours run', CLOCKTIME: 'time of day',
  DATE: 'date', MONTH: 'month', DAY: 'day of the week', DAYOFYEAR: 'day of the year', INTENSITY: 'rain intensity',
};
const askName = (ask: string): string => {
  const hours = /^(\d+)-HR_DEPTH$/.exec(ask);
  return hours ? `rain in ${hours[1]} h` : ASK[ask] ?? ask.toLowerCase();
};
const RELATION: Record<Relation, string> = { '=': '=', '<>': '≠', '<': '<', '<=': '≤', '>': '>', '>=': '≥' };
const FAMILY = (subject: Subject): 'node' | 'link' | 'gage' | null => (subject === 'NODE' ? 'node' : subject === 'GAGE' ? 'gage' : subject === 'SIMULATION' ? null : 'link');
const THING: Record<Subject, string> = { NODE: 'node', LINK: 'link', CONDUIT: 'link', PUMP: 'link', ORIFICE: 'link', WEIR: 'link', OUTLET: 'link', GAGE: 'rain gauge', SIMULATION: '' };
/** More names than this are typed, with the names of the model offered, and not picked from a menu. */
const MENU = 60;
/** The names that a field offers while somebody types. */
const OFFERED = 1500;

/** What a value looks like, where it is not a plain number. */
const exampleOf = (ask: string): string => (ask === 'CLOCKTIME' ? '22:45' : ask === 'DATE' ? '7/1/2026' : ask === 'DAYOFYEAR' ? '7/1' : ask === 'DAY' ? '1 to 7' : ask === 'MONTH' ? '1 to 12' : '');

type Control = HTMLInputElement | HTMLSelectElement;

export function watchRules(host: Host): RulesForm {
  const box = byId('rules');
  const lists = byId('rules-lists');
  const note = byId('rules-note');
  const problem = byId('rules-problem');
  const text = byId<HTMLTextAreaElement>('rules-text');
  const textProblem = byId('rules-text-problem');
  /** What is on the page, so that a change somewhere else in the model draws nothing again. */
  let drawn = '';
  /** What gets the keyboard after the next drawing, where the control that had it is gone. */
  let next: (() => HTMLElement | null | undefined) | null = null;
  /** The text of the rules as it was put into its box, which tells typing from a change of the model. */
  let written = '';

  const menu = (values: readonly string[], now: string, label: (value: string) => string, attrs: Record<string, string>): HTMLSelectElement => {
    const all = values.some((value) => key(value) === key(now)) ? values : [...values, now];
    const select = h('select', attrs, ...all.map((value) => h('option', { value }, label(value))));
    select.value = all.find((value) => key(value) === key(now)) ?? now;
    return select;
  };

  /** The names of one kind of thing: a menu of them, or a field that offers them where a menu would be endless. */
  function nameField(model: Model, subject: Subject, id: string, attrs: Record<string, string>, needed: Set<Subject>): HTMLElement {
    const names = namesFor(model, subject);
    const label = { ...attrs, 'data-field': 'id', 'aria-label': `Name of the ${THING[subject]}` };
    // A part that is gone from the model is still in the rule until another one is picked.
    const isThere = (name: string): boolean => find(model, FAMILY(subject) ?? 'node', name) !== null;
    if (names.length <= MENU) return menu(names, id, (name) => (isThere(name) ? name : `${name} (not in the model)`), { ...label, class: isThere(id) ? 'clause-name' : 'clause-name is-gone' });
    needed.add(subject);
    return h('input', { ...label, class: 'clause-name', type: 'text', value: id, list: `rules-names-${subject}`, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
  }

  /** A status as SWMM reads one: by its first letters. */
  const statusOf = (word: string): string => ['OFF', 'ON', 'CLOSED', 'OPEN'].find((one) => key(word).startsWith(one)) ?? word;

  function conditionFields(model: Model, units: Units, { left, relation, right }: Condition, needed: Set<Subject>): Child[] {
    const attrs = {};
    const subjects = subjectsOf(model).conditions;
    const unit = numberOf(right) === null ? '' : unitOf(left.ask, units);
    return [
      menu(subjects, left.subject, (subject) => SUBJECT[subject as Subject] ?? subject, { ...attrs, 'data-field': 'subject', 'aria-label': 'What the condition looks at' }),
      left.subject === 'SIMULATION' ? null : nameField(model, left.subject, left.id, attrs, needed),
      menu(asksOf(model, left.subject, left.id), left.ask, askName, { ...attrs, 'data-field': 'ask', 'aria-label': 'What of it' }),
      menu(RELATIONS, relation, (one) => RELATION[one as Relation] ?? one, { ...attrs, 'data-field': 'relation', class: 'clause-relation', 'aria-label': 'Comparison' }),
      left.ask === 'STATUS'
        ? menu(left.subject === 'PUMP' ? ['ON', 'OFF'] : ['OPEN', 'CLOSED'], statusOf(right), (one) => one.toLowerCase(), { ...attrs, 'data-field': 'value', 'aria-label': 'Status' })
        : h('span', { class: 'clause-amount' },
          h('input', { ...attrs, 'data-field': 'value', class: 'clause-value', type: 'text', value: right, placeholder: exampleOf(left.ask), autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': `Value${unit && `, in ${unit}`}` }),
          unit ? h('span', { class: 'unit' }, unit) : null),
    ];
  }

  function actionFields(model: Model, { subject, id, what, value }: Action, needed: Set<Subject>): Child[] {
    const attrs = {};
    return [
      menu(subjectsOf(model).actions, subject, (one) => SUBJECT[one as Subject] ?? one, { ...attrs, 'data-field': 'subject', 'aria-label': 'The kind of link that is acted on' }),
      nameField(model, subject, id, attrs, needed),
      subject === 'PUMP' ? menu(['STATUS', 'SETTING'], what, (one) => one.toLowerCase(), { ...attrs, 'data-field': 'what', 'aria-label': 'What is changed' }) : h('span', { class: 'clause-word' }, what.toLowerCase()),
      h('span', { class: 'clause-word', 'aria-hidden': 'true' }, '='),
      what === 'STATUS'
        ? menu(subject === 'PUMP' ? ['ON', 'OFF'] : ['OPEN', 'CLOSED'], statusOf(value), (one) => one.toLowerCase(), { ...attrs, 'data-field': 'value', 'aria-label': 'Status' })
        : h('input', { ...attrs, 'data-field': 'value', class: 'clause-value is-setting', type: 'text', value, placeholder: subject === 'PUMP' ? '1' : '0 to 1', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Setting' }),
    ];
  }

  function clauseRow(model: Model, units: Units, rule: Rule, ri: number, clause: Clause, ci: number, alone: boolean, needed: Set<Subject>): HTMLElement {
    const row = `r${ri}c${ci}`;
    const attrs = (field: string): Record<string, string> => ({ 'data-key': `${row}${field}` });
    const fields = (group: Child[]): Child[] => group.map((child) => {
      if (!(child instanceof HTMLElement)) return child;
      for (const control of child.matches('[data-field]') ? [child] : child.querySelectorAll<HTMLElement>('[data-field]')) control.dataset['key'] = `${row}${control.dataset['field'] as string}`;
      return child;
    });
    const first = rule.clauses.find((one) => one.part === clause.part) === clause;
    const lead = clause.part !== 'if' || first
      ? h('span', { class: 'clause-join' }, first ? (clause.part === 'if' ? 'If' : clause.part === 'then' ? 'Then' : 'Else') : 'and')
      : menu(['AND', 'OR'], clause.join ?? 'AND', (one) => one.toLowerCase(), { ...attrs('join'), 'data-field': 'join', class: 'clause-join', 'aria-label': 'And, or' });
    const what = clause.part === 'if' ? 'condition' : 'action';
    const wrong = clause.problem ?? clause.hazard;
    return h('li', { class: wrong ? 'clause is-wrong' : 'clause', 'data-at': String(clause.at), 'data-row': row, 'data-part': clause.part },
      lead,
      h('div', { class: 'clause-fields' }, ...(clause.condition ? fields(conditionFields(model, units, clause.condition, needed))
        : clause.action ? fields(actionFields(model, clause.action, needed))
          : [h('input', { ...attrs('text'), 'data-field': 'text', class: 'clause-text', type: 'text', value: clause.text, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': `The ${what}, as SWMM writes it` })])),
      alone ? null : h('button', { ...attrs('out'), class: 'edit clause-out', type: 'button', 'data-do': 'out', title: `Remove this ${what}`, 'aria-label': `Remove the ${what} ${clause.text}` }, '×'),
      h('p', { class: 'field-problem', role: 'alert' }, wrong ?? ''));
  }

  function ruleCard(model: Model, units: Units, rule: Rule, ri: number, needed: Set<Subject>): HTMLElement {
    const partOf = (part: Clause['part'], title: string, add: string): HTMLElement => {
      const own = rule.clauses.filter((clause) => clause.part === part);
      return h('div', { class: 'rule-part' },
        own.length === 0 ? null : h('ul', { class: 'clauses', 'aria-label': title }, ...own.map((clause) => clauseRow(model, units, rule, ri, clause, rule.clauses.indexOf(clause), own.length === 1 && part !== 'else', needed))),
        h('button', { class: 'text-button', type: 'button', 'data-do': 'add', 'data-part': part, 'data-key': `r${ri}add-${part}` }, add));
    };
    const has = (part: Clause['part']): boolean => rule.clauses.some((clause) => clause.part === part);
    return h('section', { class: 'rule', 'data-rule': rule.name, 'data-index': String(ri), 'aria-label': `Rule ${rule.name}` },
      h('div', { class: 'rule-head' },
        h('label', { class: 'control is-inline rule-name' }, h('span', null, 'Rule'), h('input', { type: 'text', value: rule.name, 'data-field': 'name', 'data-key': `r${ri}name`, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' })),
        h('label', { class: 'control is-inline rule-priority', title: 'Between two rules that want different things of one link, the higher number wins.' }, h('span', null, 'Priority'),
          h('input', { type: 'text', inputmode: 'decimal', value: rule.priority, 'data-field': 'priority', 'data-key': `r${ri}priority`, autocomplete: 'off' })),
        h('button', { class: 'edit', type: 'button', 'data-do': 'drop', 'data-key': `r${ri}drop`, 'aria-label': `Remove the rule ${rule.name}` }, 'Remove the rule')),
      h('p', { class: 'field-problem rule-problem', role: 'alert' }, [...rule.problems, rule.hazard, rule.idle].filter((says) => says !== null).join(' ')),
      partOf('if', 'Conditions', has('if') ? 'Add a condition' : 'Add its condition'),
      partOf('then', 'What it does', has('then') ? 'Add an action' : 'Add what it does'),
      partOf('else', 'What it does otherwise', has('else') ? 'Add an action otherwise' : 'Add what it does otherwise'));
  }

  function draw(doc: Doc): void {
    const model = modelOf(doc);
    const units = unitsOf(model);
    const { rules, named, stray, problems, hazards } = rulesOf(doc);
    const needed = new Set<Subject>();
    const cards = rules.map((rule, ri) => ruleCard(model, units, rule, ri, needed));
    const aside = (title: string, lines: { text: string; problem: string | null }[], hint: string): HTMLElement | null => (lines.length === 0 ? null : h('div', { class: 'rules-aside' },
      h('h3', null, title),
      h('ul', null, ...lines.map((line) => h('li', { class: line.problem ? 'is-wrong' : null }, line.text === '' ? null : h('code', null, line.text), line.problem ? h('p', { class: 'field-problem' }, line.problem) : null))),
      h('p', { class: 'hint' }, hint)));
    const held = document.activeElement instanceof HTMLElement && box.contains(document.activeElement) ? document.activeElement.dataset['key'] : undefined;
    const typing = held === undefined ? null : typingOf(document.activeElement);
    box.replaceChildren(...[
      aside('Named values and formulas', named.map((one) => ({ text: `${one.kind} ${one.text}`, problem: one.problem ?? one.hazard })), 'A condition can look at them by their names. They are written in the text of the rules, below.'),
      aside('Lines that SWMM stops at', stray, 'They are put right in the text of the rules, below.'),
      ...cards,
    ].filter((child): child is HTMLElement => child !== null));
    lists.replaceChildren(...[...needed].map((subject) => h('datalist', { id: `rules-names-${subject}` }, ...namesFor(model, subject).slice(0, OFFERED).map((name) => h('option', { value: name })))));
    note.textContent = rules.length === 0 && named.length + stray.length === 0
      ? 'The model has no rules: a pump runs by its own start and stop depths, and a gate stays as it is.'
      : `${count(rules.length, 'rule')}. ${problems > 0 ? `SWMM would stop at ${count(problems, 'place')}, marked below, and not run.`
        : hazards > 0 ? `SWMM runs, and does not take ${count(hazards, 'place')}, marked below, as ${hazards === 1 ? 'it stands' : 'they stand'}.`
          : `SWMM takes ${rules.length === 1 ? 'it as it stands' : 'them as they stand'}.`}`;
    note.classList.toggle('is-wrong', problems + hazards > 0);
    const wanted = next ? next() : held === undefined ? null : box.querySelector<HTMLElement>(`[data-key="${held}"]`);
    wanted?.focus();
    if (!next) retype(wanted, typing);
    next = null;
    if (document.activeElement !== text || text.value === written) {
      written = rulesText(doc);
      text.value = written;
      text.rows = Math.min(Math.max(written.split('\n').length + 1, 5), 24);
    }
  }

  function show(force = false): void {
    const doc = host.doc();
    if (!doc) {
      drawn = '';
      return;
    }
    // What the form says depends on the rules and on the names and units of the model, and on nothing else.
    const model = modelOf(doc);
    const { rules, named, stray } = rulesOf(doc);
    const units = unitsOf(model);
    const sign = JSON.stringify([rules, named, stray, units, subjectsOf(model), (['NODE', 'LINK', 'GAGE'] as const).map((subject) => namesFor(model, subject).join('\n'))]);
    if (!force && sign === drawn) return;
    drawn = sign;
    draw(doc);
  }

  /** Takes a change, or says under the clause, or under the rule, why it goes nowhere. */
  function take(outcome: Outcome, said: Element | null, control: Element | null, words = ''): void {
    const doc = host.doc();
    problem.textContent = '';
    if ('problem' in outcome) {
      if (said) said.textContent = outcome.problem;
      else problem.textContent = outcome.problem;
      control?.setAttribute('aria-invalid', 'true');
      return;
    }
    if (outcome === doc) show(true);
    else host.apply(outcome, words);
  }

  const valueOf = (row: HTMLElement, field: string): string => row.querySelector<Control>(`[data-field="${field}"]`)?.value.trim() ?? '';

  /** The clause that a row of fields says, after one of them changed. A kind of thing or what is asked of it takes the rest of the row along. */
  function clauseOf(doc: Doc, at: number, row: HTMLElement, changed: string): string | { problem: string } {
    const model = modelOf(doc);
    const subject = valueOf(row, 'subject') as Subject;
    const typed = valueOf(row, 'id');
    const family = FAMILY(subject);
    // What was asked of a name that is missing went nowhere, and the row still has the value of what was asked before.
    const now = clauseAt(doc, at);
    const [was, asked] = now?.condition ? [now.condition.left.subject, now.condition.left.ask] : [now?.action?.subject, now?.action?.what];
    const settles = changed === 'subject' || subject !== was || (valueOf(row, 'ask') || valueOf(row, 'what') || asked) !== asked;
    const found = family ? find(model, family, typed) : null;
    // Another kind of thing gets a name of its own. For any other change the name has to be there: none is put in its place unasked.
    if (changed !== 'subject' && family && !found) return { problem: typed === '' ? `The ${THING[subject]} needs a name.` : `The model has no ${THING[subject]} “${typed}”.` };
    // The name goes into the rule as the model writes it.
    const id = found?.id ?? typed;
    if (row.dataset['part'] === 'if') {
      const wanted: Condition = { left: { subject, id, ask: valueOf(row, 'ask') }, relation: valueOf(row, 'relation') as Relation, right: valueOf(row, 'value') };
      return conditionText(settles ? fitCondition(model, wanted, valuesAbove(doc, at), hazardsOf(now)) : wanted);
    }
    const what = (valueOf(row, 'what') || (subject === 'CONDUIT' ? 'STATUS' : 'SETTING')) as Action['what'];
    const wanted: Action = { subject: subject as Acted, id, what, value: valueOf(row, 'value') };
    return actionText(settles ? fitAction(model, wanted) : wanted);
  }

  box.addEventListener('change', (event) => {
    const control = event.target as Control;
    const field = control.dataset['field'];
    const doc = host.doc();
    if (!field || !doc) return;
    control.removeAttribute('aria-invalid');
    const card = control.closest<HTMLElement>('.rule');
    if (field === 'name' || field === 'priority') {
      const which = Number(card?.dataset['index']);
      take(field === 'name' ? renameRule(doc, which, control.value) : setPriority(doc, which, control.value), card?.querySelector('.rule-problem') ?? null, control);
      return;
    }
    const row = control.closest<HTMLElement>('.clause');
    if (!row) return;
    const at = Number(row.dataset['at']);
    const said = row.querySelector('.field-problem');
    if (field === 'join') take(setJoin(doc, at, control.value as 'AND' | 'OR'), said, control);
    else if (field === 'text') take(setClause(doc, at, control.value), said, control);
    else {
      const clause = clauseOf(doc, at, row, field);
      const outcome = typeof clause === 'string' ? setClause(doc, at, clause) : clause;
      take(outcome, said, control);
      // The other fields of the row are those of the kind of thing that it was, so a new one that goes nowhere does not stay.
      if (field === 'subject' && 'problem' in outcome) {
        const now = clauseAt(doc, at);
        control.value = now?.condition?.left.subject ?? now?.action?.subject ?? control.value;
        control.removeAttribute('aria-invalid');
        if (said) said.textContent = `${outcome.problem} The clause is left as it was.`;
      }
    }
  });

  box.addEventListener('keydown', (event) => {
    // Enter in a field takes what was typed, as leaving the field does.
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.target.blur();
  });

  box.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-do]');
    const doc = host.doc();
    const card = button?.closest<HTMLElement>('.rule');
    if (!button || !doc || !card) return;
    // A rule is known by its place: two can have one name until somebody gives one of them another.
    const ri = Number(card.dataset['index']);
    const said = card.querySelector('.rule-problem');
    if (button.dataset['do'] === 'add') {
      const partName = button.dataset['part'] as Clause['part'];
      // The keyboard goes to the first field of the new clause.
      next = () => [...box.querySelectorAll<HTMLElement>(`.rule[data-index="${ri}"] .clause[data-part="${partName}"]`)].at(-1)?.querySelector<HTMLElement>('select:not(.clause-join), input');
      const outcome = addClause(doc, ri, partName);
      if ('problem' in outcome) next = null;
      take(outcome, said, null);
    } else if (button.dataset['do'] === 'out') {
      const row = button.closest<HTMLElement>('.clause') as HTMLElement;
      const partName = row.dataset['part'] as Clause['part'];
      next = () => box.querySelector<HTMLElement>(`[data-key="r${ri}add-${partName}"]`);
      take(removeClause(doc, Number(row.dataset['at'])), row.querySelector('.field-problem'), null);
    } else if (button.dataset['do'] === 'drop') {
      next = () => box.querySelector<HTMLElement>(`[data-key="r${ri}name"]`) ?? box.querySelector<HTMLElement>(`[data-key="r${ri - 1}name"]`) ?? byId('rule-add');
      host.apply(removeRule(doc, ri), `The rule ${card.dataset['rule'] ?? ''} is out. Undo brings it back.`);
    }
  });

  byId('rule-add').addEventListener('click', () => {
    const doc = host.doc();
    if (!doc) return;
    const added = addRule(doc);
    problem.textContent = 'problem' in added ? added.problem : '';
    if ('problem' in added) return;
    next = () => {
      const name = [...box.querySelectorAll<HTMLElement>('.rule')].at(-1)?.querySelector<HTMLElement>('[data-field="name"]');
      name?.closest('.rule')?.scrollIntoView({ block: 'nearest' });
      return name;
    };
    host.apply(added.doc, `The rule ${added.name} is added: from the start of the run on. Its condition and what it does are yours to change.`);
  });

  byId('rules-take').addEventListener('click', () => {
    const doc = host.doc();
    if (!doc) return;
    const outcome = setRulesText(doc, text.value);
    textProblem.textContent = 'problem' in outcome ? outcome.problem : '';
    if ('problem' in outcome) return;
    written = text.value;
    if (outcome === doc) show(true);
    else host.apply(outcome, 'The rules are as the text has them.');
  });

  return { show: () => show() };
}
