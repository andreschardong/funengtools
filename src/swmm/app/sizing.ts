// The tool that sizes the round pipes among the parts that are taken together. SWMM runs, the sizes follow its own peak
// flows, and it runs again until no pipe changes (edit/sizing.ts has the rule). All of it is one change of the model.
import { isMetric } from '../../compare/model';
import { count, list } from '../../compare/words';
import { h } from '../../shared/dom';
import { modelOf } from '../edit/doc';
import type { Doc } from '../edit/doc';
import { write } from '../edit/objects';
import { diameterOf, onList, readSizes, sizePipes, sizesOf } from '../edit/sizing';
import type { Sized } from '../edit/sizing';
import type { Report } from '../results/report';
import { fieldRow } from './panel';

export interface SizingHost {
  /** The model as it is now. */
  doc: () => Doc | null;
  /** SWMM's report on the model as it is now, where it has run as it is. */
  report: () => Report | null;
  /** Runs SWMM on a model and gives its report, and says how far it is on the way. It fails with the signal's reason when the signal stops it. */
  run: (doc: Doc, signal: AbortSignal, onProgress: (share: number) => void) => Promise<Report>;
  /** Takes the model with its new sizes as one change, with a line about it. */
  apply: (doc: Doc, note: string) => void;
  /** A line about a sizing that changed nothing. */
  say: (note: string) => void;
}

/** What was last asked for. The form is drawn again with every change of the page, and these stay. */
const asked = { fullest: '80', sizes: { mm: '', in: '' }, shrink: false, downstream: true };
/** The sizing that is under way, and what it last said. */
let working: { stop: AbortController; said: string } | null = null;
/** What the last sizing came to, for which pipes, and the model that it left. The form says it too: the map may be far. */
let last: { doc: Doc; pipes: string; said: string } | null = null;

/** Which pipes the form on the page is for: what a sizing came to is said in the form of those pipes only. */
const formOf = new WeakMap<Element, string>();

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];
const some = (ids: readonly string[]): string => `${list(ids.slice(0, 4))}${ids.length > 4 ? ' and others' : ''}`;

/** What a sizing did, in a few sentences. Sizes are named as the list has them: millimetres or inches. */
export function sizedWords(doc: Doc, made: Sized, among: number, limit: number): string {
  const model = modelOf(doc);
  const unit = isMetric(model) ? 'mm' : 'in';
  const shown = (diameter: number): string => write(onList(model, diameter), 1);
  const runs = `${count(made.runs, 'run')} of SWMM`;
  const share = `${write(limit * 100, 1)}%`;
  const parts: string[] = [];
  if (made.changes.length === 0) parts.push(`No size changed: at its peak ${among === 1 ? 'the pipe carries' : 'each of them carries'} ${share} of its full flow or less${made.over.length ? ', but for those named here' : ''}.`);
  else {
    const named = made.changes.slice(0, 4).map(({ id, from, to }) => `${id} ${shown(from)} to ${shown(to)}`);
    parts.push(`${count(made.changes.length, 'pipe')} of ${among} ${made.changes.length === 1 ? 'has' : 'have'} another size after ${runs}, in ${unit}: ${named.join(', ')}${made.changes.length > 4 ? `, and ${made.changes.length - 4} more` : ''}.`);
  }
  if (made.left.length) parts.push(`${some(made.left)}: SWMM’s report has no peak flow for ${made.left.length === 1 ? 'it, so it is as it was' : 'them, so they are as they were'}.`);
  if (made.beyond.length) parts.push(`${some(made.beyond)} would need more than the largest size of the list, so the sizing left ${made.beyond.length === 1 ? 'it' : 'them'} alone.`);
  const still = made.over.filter((id) => !made.beyond.includes(id));
  if (still.length) parts.push(`${some(still)} still ${still.length === 1 ? 'carries' : 'carry'} more than ${share}: the sizing gave up after ${runs}.`);
  return parts.join(' ');
}

/** The form of the tool for these pipes, or nothing where none of them is round. */
export function sizingTool(host: SizingHost, pipes: readonly string[]): HTMLElement | null {
  const doc = host.doc();
  if (!doc) return null;
  const model = modelOf(doc);
  const round = pipes.filter((id) => diameterOf(model, id) !== null);
  if (round.length === 0) return null;
  const unit = isMetric(model) ? 'mm' : 'in';
  const one = round.length === 1;
  const these = round.join('\n');
  const start = one ? 'Size it' : 'Size them';
  const status = h('p', { id: 'size-status', class: 'field-hint', role: 'status' }, working?.said ?? (last && last.doc === doc && last.pipes === these ? last.said : ''));
  const go = h('button', { id: 'size-pipes', class: 'button is-quiet', type: 'button', 'data-start': start }, working ? 'Stop' : start);
  formOf.set(status, these);
  const downstream = h('input', { id: 'size-downstream', type: 'checkbox', checked: asked.downstream });
  downstream.addEventListener('change', () => { asked.downstream = downstream.checked; });
  const shrink = h('input', { id: 'size-shrink', type: 'checkbox', checked: asked.shrink });
  shrink.addEventListener('change', () => { asked.shrink = shrink.checked; });

  const limitRow = fieldRow('size-fullest', 'At its peak, at most', 'number', asked.fullest, (typed) => {
    const value = Number(typed.trim().replace(',', '.'));
    if (!(value >= 10 && value <= 100)) return 'Between 10 and 100 percent.';
    asked.fullest = typed.trim();
    return null;
  }, { unit: '%', hint: 'Of what the pipe carries just full: SWMM’s own Max/Full Flow.' });
  const listRow = fieldRow('size-list', 'Sizes to choose from', 'table', asked.sizes[unit] || sizesOf(model).join(', '), (typed) => {
    if (readSizes(typed) === null) return 'Numbers over 0, with commas between them.';
    asked.sizes[unit] = typed.trim();
    return null;
  }, { unit, hint: 'Diameters as pipe is sold. Take out what the yard does not stock.' });

  go.addEventListener('click', () => {
    if (working) {
      working.stop.abort(new DOMException('Stopped', 'AbortError'));
      return;
    }
    const from = host.doc();
    if (!from) return;
    // What the two fields say now: a number that was refused is still in its field, and nothing runs on another.
    const [limitField, listField] = [limitRow.querySelector('input'), listRow.querySelector('textarea')];
    const fullest = Number((limitField?.value ?? '').trim().replace(',', '.'));
    const sizes = readSizes(listField?.value ?? '');
    if (!(fullest >= 10 && fullest <= 100) || sizes === null) {
      // The field says what is wrong with it, under itself, and gets the keyboard.
      const wrong = fullest >= 10 && fullest <= 100 ? listField : limitField;
      wrong?.dispatchEvent(new Event('change', { bubbles: true }));
      wrong?.focus();
      return;
    }
    const mine = { stop: new AbortController(), said: 'SWMM is running…' };
    working = mine;
    go.textContent = 'Stop';
    status.textContent = mine.said;
    // The form may be drawn again while SWMM runs: what is said goes to the one that is on the page.
    const onPage = (said: string, done: boolean): void => {
      const [line, button] = [document.getElementById('size-status'), document.getElementById('size-pipes')];
      // While SWMM runs, any form says so, since any form can stop it. The end is said where it was asked for.
      if (line) line.textContent = !done || formOf.get(line) === these ? said : '';
      if (button && done) button.textContent = button.dataset.start ?? start;
    };
    let [time, shown] = ['', -1];
    const tell = (runs: number): void => {
      [time, shown] = [`SWMM is running, for the ${ORDINALS[runs - 1] ?? `${runs}th`} time`, -1];
      mine.said = `${time}…`;
      onPage(mine.said, false);
    };
    // A run of a large model takes minutes: the line says how far it is, a percent at a time.
    const far = (share: number): void => {
      const percent = Math.floor(share * 100);
      if (working !== mine || percent === shown) return;
      shown = percent;
      mine.said = `${time}: ${percent}%`;
      onPage(mine.said, false);
    };
    const end = (said: string, next: Doc | null = null): void => {
      working = null;
      last = { doc: next ?? from, pipes: these, said };
      if (next) host.apply(next, said);
      else {
        // Nothing changed, so nothing draws the form again: its own line and button are put right here.
        host.say(said);
        onPage(said, true);
      }
    };
    const limit = fullest / 100;
    sizePipes(from, round, { fullest: limit, sizes, shrink: asked.shrink, downstream: asked.downstream }, (next) => host.run(next, mine.stop.signal, far), host.report(), tell).then((made) => {
      // Somebody changed the model while SWMM ran: the sizes belong to a model that is no more.
      if (host.doc() !== from) end('The model changed while SWMM was sizing its pipes, so no size was changed.');
      else if (made.problem) end(`SWMM stopped while sizing: ${made.problem} No size was changed.`);
      else end(sizedWords(from, made, round.length, limit), made.changes.length ? made.doc : null);
    }, (error: unknown) => {
      end(mine.stop.signal.aborted ? 'The sizing was stopped, and no size was changed.' : `SWMM could not run${error instanceof Error && error.message ? `: ${error.message}` : '.'} No size was changed.`);
    });
  });

  return h('fieldset', { class: 'group size-tool' },
    h('legend', null, one ? 'A size for it' : `Sizes for the ${count(round.length, 'round pipe')}`),
    h('p', { class: 'field-hint' }, `SWMM runs, ${one ? 'the pipe gets' : 'each pipe gets'} the smallest size of the list that keeps its peak under the limit, and SWMM runs again until nothing changes: a larger pipe sends more water on. It is one step to undo.`),
    limitRow,
    listRow,
    h('label', { class: 'check' }, downstream, ' No pipe smaller than one that runs into it'),
    h('label', { class: 'check' }, shrink, ' Pipes with room to spare get smaller'),
    h('p', { class: 'buttons' }, go),
    status);
}
