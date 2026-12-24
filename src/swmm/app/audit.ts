// The Audit tab: a second look at the model, in lists by kind. What SWMM would stop at, what it warns of, and what it
// runs with and says nothing about (edit/audit.ts has the rules). A part that a line names can be shown on the map.
import { count } from '../../compare/words';
import { byId, h } from '../../shared/dom';
import { FINDING_KINDS, FINDING_NOTES, FINDING_TITLES, auditOf, auditOfRun } from '../edit/audit';
import type { Finding } from '../edit/audit';
import { rowsOf } from '../../compare/model';
import { modelOf } from '../edit/doc';
import type { Doc } from '../edit/doc';
import { namesOf } from '../edit/objects';
import type { Ref } from '../edit/objects';

/** So many lines of a kind are shown at first. A town's model can have thousands of one kind. */
const AT_FIRST = 100;
/** A model with more pipes than this is looked at a moment after it changed, not at every change of it. */
const LARGE = 2000;

export interface Host {
  /** The model as it is now, or nothing where there is none. */
  doc: () => Doc | null;
  /** SWMM's report on the model as it is now, or nothing where it has not run as it is. */
  report: () => string | null;
  /** Shows a part on the map, with its form. */
  select: (ref: Ref) => void;
}
export interface AuditPane {
  /** Shows the audit of the model as it is now. */
  show(): void;
}

export function watchAudit(host: Host): AuditPane {
  const [part, lead, list, tab] = [byId('audit-part'), byId('audit-lead'), byId('audit'), byId('tab-audit')];
  /** What the lists were last made from: they are made again only when one of the two is another. */
  let drawn: { doc: Doc | null; report: string | null } | null = null;
  /** The look at the file, which a run does not change. */
  let looked: { doc: Doc; found: Finding[] } | null = null;
  /** The look at a large model that is still to come. */
  let later = 0;
  /** The lines of a kind that are not on the page yet. */
  const held = new Map<string, Finding[]>();
  const lineOf = ({ ref, says }: Finding): HTMLElement => h('li', null,
    h('span', null, says),
    ref ? h('button', { class: 'text-button', type: 'button', 'data-kind': ref.kind, 'data-id': ref.id, 'aria-label': `${ref.id}, show it on the map` }, 'On the map') : null);

  list.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-id], button[data-more]');
    if (!button) return;
    const more = button.dataset['more'];
    if (more === undefined) {
      host.select({ kind: button.dataset['kind'] as Ref['kind'], id: button.dataset['id'] as string });
      return;
    }
    // The rest of a long list, where the button for it was.
    const rest = held.get(more) ?? [];
    held.delete(more);
    const ul = button.closest('section')?.querySelector('ul');
    button.closest('p')?.remove();
    ul?.append(...rest.map(lineOf));
    (ul?.children[AT_FIRST]?.querySelector('button') as HTMLButtonElement | null)?.focus();
  });

  function show(): void {
    const [doc, report] = [host.doc(), host.report()];
    if (drawn && drawn.doc === doc && drawn.report === report) return;
    window.clearTimeout(later);
    // A large model is not looked at again at every key: the look comes when the changes have paused.
    if (doc !== null && looked !== null && looked.doc !== doc && rowsOf(modelOf(doc), 'CONDUITS').length > LARGE) {
      lead.textContent = 'Looking at the model again…';
      later = window.setTimeout(() => draw(doc, report), 400);
      return;
    }
    draw(doc, report);
  }

  function draw(doc: Doc | null, report: string | null): void {
    drawn = { doc, report };
    held.clear();
    // A model with nothing in it has nothing to audit, and the tab says what will come.
    const empty = doc === null || namesOf(modelOf(doc), 'node').length === 0;
    part.hidden = empty;
    if (empty) {
      tab.textContent = 'Audit';
      list.replaceChildren();
      return;
    }
    if (looked?.doc !== doc) looked = { doc, found: auditOf(doc) };
    const found = [...looked.found, ...(report === null ? [] : auditOfRun(report, modelOf(doc), looked.found))];
    const stops = found.filter(({ kind }) => kind === 'stops').length;
    tab.textContent = found.length ? `Audit (${found.length})` : 'Audit';
    lead.textContent = `${found.length === 0 ? 'Nothing to remark. This is a list that came up empty, not a certificate.'
      : stops === found.length ? `${count(stops, 'thing')} that SWMM would stop at.`
        : stops ? `${count(stops, 'thing')} that SWMM would stop at, and ${count(found.length - stops, 'remark')} besides.`
          : `${count(found.length, 'remark')}. SWMM runs the model with ${found.length === 1 ? 'it' : 'all of them'}.`}${report === null ? ' What a run adds comes when the model has run as it is now.' : ''}`;
    list.replaceChildren(...FINDING_KINDS.flatMap((kind) => {
      const lines = found.filter((finding) => finding.kind === kind);
      if (lines.length === 0) return [];
      return [h('section', { class: 'audit-kind', 'data-kind': kind },
        h('h3', null, FINDING_TITLES[kind], ' ', h('span', { class: 'audit-count' }, String(lines.length))),
        FINDING_NOTES[kind] === '' ? null : h('p', { class: 'hint' }, FINDING_NOTES[kind]),
        h('ul', { class: 'audit-list' }, ...lines.slice(0, AT_FIRST).map(lineOf)),
        lines.length > AT_FIRST && held.set(kind, lines.slice(AT_FIRST)) ? h('p', { class: 'buttons' }, h('button', { class: 'text-button', type: 'button', 'data-more': kind }, `Show the other ${lines.length - AT_FIRST}`)) : null)];
    }));
  }

  return { show };
}
