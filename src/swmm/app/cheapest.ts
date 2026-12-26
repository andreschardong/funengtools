// The tool that looks for the cheapest way to stop the flooding (edit/cheapest.ts has the search). SWMM runs a few hundred
// designs, some at a time, and the model stays as it is until one of the answers is taken, which is one step to undo.
import { isMetric, rowsOf } from '../../compare/model';
import type { Model } from '../../compare/model';
import { count, list, percentText } from '../../compare/words';
import { h } from '../../shared/dom';
import type { Child } from '../../shared/dom';
import { numeral, threeDigits } from '../../shared/numbers';
import { cheapest, check, freeDepth, hasRain, noTanks, rainFromFile, readPrices, roughPrices, writePrices } from '../edit/cheapest';
import type { Answer, Check, Found, Prices, Progress } from '../edit/cheapest';
import { modelOf } from '../edit/doc';
import type { Doc } from '../edit/doc';
import { write } from '../edit/objects';
import { diameterOf, onList, sizesOf } from '../edit/sizing';
import { unitsOf } from '../edit/units';
import type { Report } from '../results/report';
import { fieldRow } from './panel';

/** Engines that run models for the search. `run` gives nothing once they were stopped. */
export interface Runner { run: (doc: Doc) => Promise<Report | null>; stop: () => void }
export interface FixHost {
  /** The model as it is now. */
  doc: () => Doc | null;
  /** Starts so many engines, for the files that the model has with it. */
  start: (engines: number) => Runner;
  /** Takes a model as one change, with a line about it. */
  apply: (doc: Doc, note: string) => void;
}

/** What is asked for, as it was typed. The prices are for one system of units each, and stay in this browser. */
interface Asked { margin: string; minutes: string; outfall: string; tanks: boolean; downstream: boolean; open: boolean; own: Record<'metric' | 'us', { pipes: string; deeper: string; tank: string; volume: string; cover: string }> }
const asked: Asked = {
  margin: '20', minutes: '2', outfall: '', tanks: true, downstream: true, open: false,
  own: {
    metric: { pipes: '', deeper: '10', tank: '100000', volume: '1000', cover: '0.3' },
    us: { pipes: '', deeper: '3', tank: '100000', volume: '28', cover: '1' },
  },
};
const KEPT = 'swmm-web.prices';
function keepPrices(): void {
  try {
    localStorage.setItem(KEPT, JSON.stringify(asked.own));
  } catch {
    // Then the prices last as long as the page does.
  }
}
let recalled = false;
function recallPrices(): void {
  if (recalled) return;
  recalled = true;
  try {
    const found = JSON.parse(localStorage.getItem(KEPT) ?? '{}') as Partial<Record<string, Partial<Record<string, unknown>>>>;
    for (const system of ['metric', 'us'] as const) {
      const own = asked.own[system];
      for (const name of Object.keys(own) as (keyof typeof own)[]) {
        const value = found[system]?.[name];
        if (typeof value === 'string') own[name] = value;
      }
    }
  } catch {
    // What was kept cannot be read: the page starts from its own numbers.
  }
}

/** The search that is under way: how to stop it, what it last said, and how far it is. */
let working: { stop: () => void; said: string; far: string } | null = null;
/**
 * What the last search came to, for the model that it was asked of: what was asked, how often SWMM ran for that question
 * in all, and the limit for the outfalls that it kept to.
 */
let last: { doc: Doc; asking: string; runs: number; said: string; margin: number; limit: number | null; found: Found; checks: (Check | null | undefined)[] } | null = null;
/** What was said of a search that has no answers, and for which model. */
let told: { doc: Doc; said: string } | null = null;

/** An amount of money in round numbers: these are estimates. */
export function money(amount: number): string {
  if (amount >= 999_500) return `$${numeral(amount / 1e6, 2)} million`;
  const step = amount >= 100_000 ? 1000 : 100;
  return `$${numeral(Math.round(amount / step) * step, 0)}`;
}
const percent = (share: number): string => `${write(share * 100, 1)}%`;
const volumeUnit = (model: Model): string => (isMetric(model) ? 'm³' : 'ft³');
const some = (parts: readonly string[], most: number): string => (parts.length > most ? `${parts.slice(0, most).join(', ')} and ${parts.length - most} more` : list(parts));
/** "4 larger pipes and 2 tanks" */
const worksOf = (pipes: number, tanks: number): string => list([...(pipes ? [count(pipes, 'larger pipe')] : []), ...(tanks ? [count(tanks, 'tank')] : [])]);

/** What a design is made of, in a sentence for its pipes and one for its tanks. */
export function answerWords(model: Model, { changes, tanks }: Answer): string[] {
  const metric = isMetric(model);
  const size = (diameter: number): string => write(onList(model, diameter), 1);
  return [
    ...(changes.length ? [`Pipes, in ${metric ? 'mm' : 'in'}: ${some(changes.map(({ id, from, to }) => `${id} ${size(from)} to ${size(to)}`), 6)}.`] : []),
    ...(tanks.length ? [`Tanks: ${some(tanks.map(({ node, volume, surface }) => `${numeral(volume, 0)} ${volumeUnit(model)} at ${node}, on ${threeDigits(surface)} ${metric ? 'm²' : 'ft²'} of ground`), 6)}.`] : []),
  ];
}
/** What a design does to the outfalls: water that stays in the pipes gets there. Where there are several, the one that gets most more too. */
export function outflowWords(model: Model, before: number, after: number, most: Answer['most'] = null): string {
  const [was, now, unit] = [threeDigits(before), threeDigits(after), unitsOf(model).flow];
  const one = rowsOf(model, 'OUTFALLS').length < 2 || most === null || most.rise < 0.005 ? '' : ` ${most.outfall} gets the most more: ${Number.isFinite(most.rise) ? percentText(most.rise * 100) : 'it has none now'}.`;
  return `${was === now || before <= 0 ? `The peak at the outfalls stays at ${now} ${unit}.` : `The peak at the outfalls goes from ${was} to ${now} ${unit}, ${percentText((after / before - 1) * 100)}.`}${one}`;
}
/** What happens under more rain than the design was made for. */
export function beyondWords(model: Model, checked: Check): string {
  const own = checked.own ? `With the rain of the model itself, ${count(checked.own, 'node')} ${checked.own === 1 ? 'floods' : 'flood'}: look at it before you use it. ` : '';
  if (!checked.beyond) return own.trim();
  const { margin, nodes, volume } = checked.beyond;
  return `${own}With ${percent(margin)} more rain, ${nodes === 0 ? 'it still holds' : `${count(nodes, 'node')} ${nodes === 1 ? 'floods' : 'flood'}, ${threeDigits(volume)} ${volumeUnit(model)} in all`}.`;
}

/** The other way to go about it, for comparison: the tool that sizes each pipe for its own peak, by the same prices. */
function sizedWords({ cost, pipes, bare, nodes }: NonNullable<Found['sized']>): string {
  const but = [...(bare ? [`${count(bare, 'of them', 'of them')} with less cover than you ask for`] : []), ...(nodes ? [`and ${count(nodes, 'node')} still flooded`] : [])];
  return `Sizing each pipe for its own peak instead would cost ${money(cost)} for ${count(pipes, 'larger pipe')}${but.length ? `, ${but.join(', ')}` : ''}.`;
}

/** Whether more searching is likely to bring a cheaper design. */
export function settledWords({ runs, last: at, ended }: Found): string {
  if (ended) return 'The search came to its end: it found nothing more to try.';
  const since = runs - at;
  return since < Math.max(runs * 0.3, 30) ? 'It was still finding cheaper ones when it stopped: search on, and the answer may get cheaper.' : `The last ${count(since, 'run')} found nothing cheaper.`;
}

/** What a search came to, in a few sentences. `earlier` is how often SWMM ran in the searches that this one went on from. */
export function foundWords(model: Model, found: Found, margin: number, earlier = 0): string {
  const runs = `${count(found.runs + earlier, 'run')} of SWMM`;
  const rain = hasRain(model) ? `With ${percent(margin)} more rain` : 'With the flows of the model';
  if (found.problem) return `SWMM could not run the model: ${found.problem}`;
  if (found.now === null) return 'SWMM did not get through one run of the model in that time. Give it more minutes.';
  if (found.now.nodes === 0) return `${rain} nothing floods, so there is nothing to fix.`;
  const now = `${rain}, ${count(found.now.nodes, 'node')} ${found.now.nodes === 1 ? 'floods' : 'flood'} as the model is, ${threeDigits(found.now.volume)} ${volumeUnit(model)} in all.`;
  // The limit for the outfalls is what stood in the way: by how much the best of the dry designs went over it.
  const high = found.limited === null ? '' : Number.isFinite(found.limited.rise) ? `the peak at ${found.limited.outfall} rises by ${percent(found.limited.rise)}` : `water comes to ${found.limited.outfall}, which has none now`;
  if (found.answers.length === 0 && high) return `${now} No design held in ${runs}. Some kept every node from flooding, but in the best of them ${high}, more than you allow: the water that no longer comes out of the nodes gets there. Allow more at the outfalls, or give it more minutes.`;
  if (found.answers.length === 0) return `${now} No design held in ${runs}. ${found.nearest.length ? `${some(found.nearest, 4)} still ${found.nearest.length === 1 ? 'floods' : 'flood'} in the one that came nearest. ` : ''}More minutes may help, or tanks, or less cover over the pipes.`;
  const alone = high ? ` Larger pipes alone stop the flooding only with more at the outfalls than you allow: in the best of them ${high}.`
    : found.alone.length ? ` No design of larger pipes alone held: ${some(found.alone, 4)} still ${found.alone.length === 1 ? 'floods' : 'flood'} in the one that came nearest. Less cover over the pipes or a smaller margin may bring one.` : '';
  return `${now} ${found.answers.length === 1 ? 'This' : 'These'} held, the cheapest of ${runs}. ${settledWords(found)}${alone}${found.sized && found.sized.pipes > 0 ? ` ${sizedWords(found.sized)}` : ''}`;
}

function answersOf(host: FixHost): Child[] {
  const now = host.doc();
  if (!last || !now) return [];
  const { doc, found, checks, margin, limit } = last;
  if (now !== doc && !found.answers.some((answer) => answer.doc === now)) return [];
  const model = modelOf(doc);
  const before = found.now?.outflow ?? 0;
  return found.answers.map((answer, i) => {
    const checked = checks[i];
    const works = worksOf(answer.changes.length, answer.tanks.length);
    const use = h('button', { class: 'button', type: 'button', 'data-fix': answer.kind }, 'Use this one');
    use.addEventListener('click', () => host.apply(answer.doc, `${works} in the model now, for about ${money(answer.cost)}. Undo takes ${answer.changes.length + answer.tanks.length === 1 ? 'it' : 'them'} out again.`));
    return h('li', { class: 'fix' },
      h('p', { class: 'fix-cost' }, h('strong', null, money(answer.cost)), ` ${works}`),
      ...answerWords(model, answer).map((words) => h('p', null, words)),
      h('p', null, `${hasRain(model) ? `Holds with ${percent(margin)} more rain. ` : ''}${checked === undefined ? 'SWMM is looking what more rain does…' : checked === null ? '' : beyondWords(model, checked)}`),
      // Where no limit was set and a good deal more comes down, the answer says where to look.
      h('p', null, `${outflowWords(model, before, answer.outflow, answer.most)}${limit === null && (answer.most?.rise ?? 0) > 0.05 ? ' Look at what lies below, or set a limit for the outfalls and search again.' : limit === null ? '' : ` That is within the ${percent(limit)} more that you allow at each outfall.`}`),
      answer.doc === now ? h('p', { class: 'fix-used' }, 'This one is in the model.') : h('p', { class: 'buttons' }, use));
  });
}

const START = 'Find the cheapest fix';
/** What the button says: a search of the model that has answers goes on from them. */
const buttonOf = (now: Doc | null): string => (working ? 'Stop, and show what it has' : now !== null && last?.doc === now ? 'Search on for a cheaper one' : START);
/** What the forms on the page say, wherever the search was started. */
function tell(host: FixHost): void {
  const now = host.doc();
  const [line, far, button, answers] = ['fix-status', 'fix-far', 'find-fix', 'fix-answers'].map((id) => document.getElementById(id));
  const said = working?.said ?? statusOf(now);
  // A line that says the same is left alone: it is read out when it changes.
  if (line && line.textContent !== said) line.textContent = said;
  if (far) far.textContent = working?.far ?? '';
  if (button) button.textContent = buttonOf(now);
  answers?.replaceChildren(...(working ? [] : answersOf(host)) as Node[]);
}
function statusOf(now: Doc | null): string {
  if (now !== null && last && (last.doc === now || last.found.answers.some(({ doc }) => doc === now))) return last.said;
  return now !== null && told?.doc === now ? told.said : '';
}

const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
/** One engine for each core but one, which the page keeps. */
const enginesFor = (model: Model): number => Math.min(Math.max((navigator.hardwareConcurrency || 4) - 1, 1), (model.sections.get('CONDUITS')?.length ?? 0) > 5000 ? 3 : 8);

const roundOf = (model: Model, among: readonly string[]): string[] => among.filter((id) => diameterOf(model, id) !== null);
/** Whether the form of the whole model has the tool: one pipe has the other tool, for its size. */
export const canFix = (model: Model): boolean => roundOf(model, rowsOf(model, 'CONDUITS').flatMap(([name]) => (name === undefined ? [] : [name]))).length >= 2;

/** The form of the tool: for the pipes that are taken together, or for all of the model. Nothing where no pipe is round. */
export function fixTool(host: FixHost, among: readonly string[], whole: boolean): HTMLElement | null {
  const doc = host.doc();
  if (!doc) return null;
  const model = modelOf(doc);
  const round = roundOf(model, among);
  if (round.length < 2) return null;
  recallPrices();
  const metric = isMetric(model);
  const own = asked.own[metric ? 'metric' : 'us'];
  const [length, volume] = [metric ? 'm' : 'ft', volumeUnit(model)];
  const without = noTanks(model);

  // Each number with its field, the least and the most it can be, and where it is kept.
  const numbers = new Map<string, { row: HTMLElement; least: number; most: number; empty: boolean }>();
  const typedIn = (id: string): number => Number((numbers.get(id)?.row.querySelector('input')?.value ?? '').trim().replace(',', '.') || NaN);
  const number = (id: string, label: string, value: string, unit: string, [least, most, wrong]: [number, number, string], keep: (typed: string) => void, hint?: string, empty = false): HTMLElement => {
    const row = fieldRow(id, label, 'number', value, (typed) => {
      const read = typed.trim() === '' ? NaN : Number(typed.trim().replace(',', '.'));
      if (!(read >= least && read <= most) && !(empty && typed.trim() === '')) return wrong;
      keep(typed.trim());
      return null;
    }, { unit, ...(hint === undefined ? {} : { hint }) });
    numbers.set(id, { row, least, most, empty });
    return row;
  };
  const ownNumber = (id: string, name: 'deeper' | 'tank' | 'volume' | 'cover', label: string, unit: string, range: [number, number, string], hint?: string): HTMLElement => number(id, label, own[name], unit, range, (typed) => {
    own[name] = typed;
    keepPrices();
  }, hint);
  const tick = (id: string, name: 'tanks' | 'downstream', label: string): HTMLElement => {
    const box = h('input', { id, type: 'checkbox', checked: asked[name] && !(name === 'tanks' && without !== null), disabled: name === 'tanks' && without !== null });
    box.addEventListener('change', () => { asked[name] = box.checked; });
    return h('label', { class: 'check' }, box, ` ${label}`);
  };
  const rough = writePrices(roughPrices(metric, sizesOf(model)));
  const prices = fieldRow('fix-prices', `Pipe in the ground, for each ${metric ? 'metre' : 'foot'}`, 'table', own.pipes || rough, (typed) => {
    // An empty list brings the page's own numbers back.
    if (typed.trim() !== '' && readPrices(typed) === null) return 'On each line a size and its price, such as 300 580.';
    own.pipes = typed.trim() === rough ? '' : typed.trim();
    keepPrices();
    return null;
  }, { unit: '$', hint: `A size in ${metric ? 'mm' : 'inches'} and its price on each line. Only these sizes are used. The numbers here are rough guesses until you put in yours, which stay in this browser.` });

  const box = h('details', { id: 'fix-more', open: asked.open },
    h('summary', null, 'Prices and rules'),
    prices,
    ownNumber('fix-deeper', 'deeper', `More for each ${metric ? 'metre' : 'foot'} below ${freeDepth(metric)} ${length}`, '%', [0, 200, 'Between 0 and 200 percent.']),
    ownNumber('fix-tank', 'tank', 'A tank, to begin with', '$', [0, 1e9, 'A price of 0 or more.']),
    ownNumber('fix-volume', 'volume', `And for each ${volume} of it`, '$', [0, 1e6, 'A price of 0 or more.']),
    ownNumber('fix-cover', 'cover', 'Least cover over a new pipe', length, [0, 20, `Between 0 and 20 ${length}.`], 'Between the top of the pipe and the rim, at both ends.'),
    tick('fix-downstream', 'downstream', 'No new pipe runs into a smaller one'));
  box.addEventListener('toggle', () => { asked.open = box.open; });

  const go = h('button', { id: 'find-fix', class: 'button is-quiet', type: 'button' }, buttonOf(doc));
  const form = h('fieldset', { class: 'group fix-tool' },
    h('legend', null, 'The cheapest way to stop the flooding'),
    h('p', { class: 'field-hint' }, `SWMM tries hundreds of mixes of larger pipes and tanks${whole ? '' : ` for the ${count(round.length, 'round pipe')} taken together`}, and the cheapest that keeps every node from flooding is shown. Search again and it goes on from there. The model stays as it is until you use one.`),
    number('fix-margin', 'More rain than the model has', asked.margin, '%', [0, 200, 'Between 0 and 200 percent.'], (typed) => { asked.margin = typed; }, hasRain(model) ? `What it must hold. Flows that the file gives to a node stay as they are.${rainFromFile(model) ? ' The rain comes from a file here, and SWMM takes its first two readings without the extra.' : ''}` : 'This model has no rain of its own, so this changes nothing: the flows of the file count.'),
    number('fix-outfall', 'Most that the peak at an outfall may rise', asked.outfall, '%', [0, 500, 'Between 0 and 500 percent, or empty for no limit.'], (typed) => { asked.outfall = typed; },
      'Empty for no limit. Water that no longer comes out of a node reaches the outfall, and larger pipes bring it there faster.', true),
    number('fix-minutes', 'Search for', asked.minutes, 'min', [0.1, 600, 'Between 0.1 and 600 minutes.'], (typed) => { asked.minutes = typed; }),
    tick('fix-tanks', 'tanks', 'Storage tanks too, not only pipes'),
    without === null ? null : h('p', { class: 'field-hint' }, without),
    box,
    h('p', { class: 'buttons' }, go),
    h('p', { id: 'fix-status', class: 'field-hint', role: 'status' }, working?.said ?? statusOf(doc)),
    h('p', { id: 'fix-far', class: 'field-hint', 'aria-hidden': 'true' }, working?.far ?? ''),
    h('ul', { id: 'fix-answers', class: 'fixes' }, ...(working ? [] : answersOf(host))));

  go.addEventListener('click', () => {
    if (working) {
      working.stop();
      return;
    }
    const from = host.doc();
    if (!from) return;
    // What the fields say now: a number that was refused is still in its field, and nothing runs on another.
    const list = form.querySelector<HTMLTextAreaElement>('#fix-prices')?.value ?? '';
    const pipes = readPrices(list.trim() === '' ? rough : list);
    const wrong = pipes === null ? form.querySelector<HTMLTextAreaElement>('#fix-prices')
      : [...numbers].filter(([id, { least, most, empty, row }]) => !(typedIn(id) >= least && typedIn(id) <= most) && !(empty && (row.querySelector('input')?.value ?? '').trim() === '')).map(([, { row }]) => row.querySelector('input'))[0];
    if (pipes === null || wrong) {
      if (wrong && box.contains(wrong)) box.open = true;
      wrong?.dispatchEvent(new Event('change', { bubbles: true }));
      wrong?.focus();
      return;
    }
    const paid: Prices = { pipes, deeper: typedIn('fix-deeper') / 100, tank: typedIn('fix-tank'), volume: typedIn('fix-volume') };
    void search(host, from, round, { prices: paid, margin: typedIn('fix-margin') / 100, tanks: asked.tanks && without === null, downstream: asked.downstream, cover: typedIn('fix-cover'), outfall: Number.isNaN(typedIn('fix-outfall')) ? null : typedIn('fix-outfall') / 100 }, typedIn('fix-minutes') * 60);
  });
  return form;
}

async function search(host: FixHost, from: Doc, pipes: readonly string[], wish: Parameters<typeof cheapest>[2], seconds: number): Promise<void> {
  const model = modelOf(from);
  const lanes = enginesFor(model);
  const engines = host.start(lanes);
  const end = performance.now() + seconds * 1000;
  let stopped = false;
  const stop = (): void => {
    stopped = true;
    engines.stop();
  };
  const mine = { stop, said: 'SWMM is running the model as it is…', far: '' };
  working = mine;
  // A search of the model as it was searched before goes on from those answers. Where the question is the same as well,
  // its runs count on, and what was found then stays if this one is stopped before it has anything.
  const asking = JSON.stringify([pipes, wish]);
  const earlier = last?.doc === from ? last : null;
  const same = earlier?.asking === asking ? earlier : null;
  [last, told] = [null, null];
  let progress: Progress = { runs: 0, best: null };
  const show = (): void => {
    mine.far = `${count(progress.runs, 'run')}, ${clock(Math.max(end - performance.now(), 0) / 1000)} left`;
    const { best } = progress;
    if (best) mine.said = `The cheapest so far: ${money(best.cost)}, ${worksOf(best.pipes, best.tanks)}.`;
    else if (progress.runs > 1) mine.said = 'SWMM is looking for a design that holds…';
    tell(host);
  };
  // The page says how far the search is every second, and what it found every few: a line that changes is read out.
  const ticking = window.setInterval(show, 1000);
  const over = window.setTimeout(stop, seconds * 1000);
  tell(host);
  let found: Found | null = null;
  let failed = '';
  try {
    found = await cheapest(from, pipes, wish, { run: engines.run, lanes, more: () => !stopped, onNews: (news) => { progress = news; }, from: earlier?.found.answers ?? [] });
  } catch (error) {
    failed = error instanceof Error ? error.message : String(error);
  }
  window.clearInterval(ticking);
  window.clearTimeout(over);
  engines.stop();
  working = null;
  if (found === null) told = { doc: from, said: `The search broke off${failed ? `: ${failed}` : '.'}` };
  else if (host.doc() !== from) told = { doc: host.doc() ?? from, said: 'The model changed while SWMM was searching, so what it found is not shown.' };
  else if (found.answers.length === 0 && same) last = same;
  else if (found.answers.length === 0) told = { doc: from, said: foundWords(model, found, wish.margin) };
  else last = { doc: from, asking, runs: (same?.runs ?? 0) + found.runs, said: foundWords(model, found, wish.margin, same?.runs ?? 0), margin: wish.margin, limit: wish.outfall, found, checks: found.answers.map(() => undefined) };
  tell(host);
  if (!last || last.found !== found || found === null) return;
  // Then each answer under the rain of the model itself, and under more rain than it was made for.
  const [mineLast, checking] = [last, host.start(Math.min(lanes, 4))];
  await Promise.all(found.answers.map(async (answer, i) => {
    mineLast.checks[i] = await check(answer.doc, wish.margin, checking.run).catch(() => null);
    if (last === mineLast && !working) tell(host);
  }));
  checking.stop();
}

