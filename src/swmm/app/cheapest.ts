// The tool that looks for the cheapest way to stop the flooding (edit/cheapest.ts has the search). SWMM runs a few hundred
// designs, some at a time, and the model stays as it is until one of the answers is taken, which is one step to undo.
import { isMetric, key, rowsOf } from '../../compare/model';
import type { Model } from '../../compare/model';
import { count, list, percentText } from '../../compare/words';
import { h } from '../../shared/dom';
import type { Child } from '../../shared/dom';
import { numeral, threeDigits } from '../../shared/numbers';
import { amountOf, cheapest, check, freeDepth, hasRain, joined, noTanks, rainFromFile, readPrices, roughPrices, tankDepth, writePrices } from '../edit/cheapest';
import type { Answer, Check, Found, Prices, Progress } from '../edit/cheapest';
import { modelOf } from '../edit/doc';
import type { Doc } from '../edit/doc';
import { write } from '../edit/objects';
import { diameterOf, onList, sizesOf } from '../edit/sizing';
import { unitsOf } from '../edit/units';
import { crashLine } from '../engine/result';
import { readReport } from '../results/report';
import type { Report } from '../results/report';
import { fieldRow } from './panel';

/**
 * SWMM's report as the search takes it. An engine that gave up says so in a line of its own, which is no error of
 * SWMM's: the search takes it for one, and says it as the reason that the model did not run.
 */
export function reportOf(text: string): Report {
  const [read, crashed] = [readReport(text), crashLine(text)];
  return crashed === null ? read : { ...read, errors: [crashed, ...read.errors] };
}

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

/**
 * The pipes that a search is of: their names in the order of the file, whether they are all of the model, and how
 * many.
 */
interface Scope { pipes: string; whole: boolean; round: number }
const aboutOf = ({ whole, round }: Scope): string => (whole ? 'the whole model' : `${count(round, 'round pipe')} taken together`);
/**
 * The search that is under way: the model and the pipes that it is a search of, how to stop it, what it last said, and
 * how far it is.
 */
interface Working { doc: Doc; scope: Scope; stop: () => void; said: string; far: string; left: boolean }
let working: Working | null = null;
/**
 * What the last search that has answers came to, for the model and the pipes that it was asked of: what was asked, how
 * often SWMM ran for that question in all, and the limit for the outfalls that it kept to. `after` is what a later
 * search of the same model and pipes said that came to nothing and did not judge these answers, so that they stay. One
 * of the same question that SWMM ran is taken together with them instead, and one that a change of the model ended
 * leaves `after` as it was.
 */
interface Last { doc: Doc; scope: Scope; asking: string; runs: number; said: string; after: string; margin: number; limit: number | null; found: Found; checks: (Check | null | undefined)[] }
let last: Last | null = null;
/**
 * What was said of the latest search, where it has no answers to show: for which model and of which pipes. Where the
 * model changed under the search, it is the model as it is now, and `kept` says what the model as it was has for
 * those pipes: the answers of that search, those from before it, or none.
 */
let told: { doc: Doc; scope: Scope; said: string; changed: boolean; kept: 'own' | 'before' | null } | null = null;
/** The engines that look what other rain does to the answers. */
const checking = new Set<Runner>();

/** Which pipes the form on the page is for: what a search came to is said in the form of those pipes only. */
const formOf = new WeakMap<Element, Scope>();
/** What the list of answers on the page was made from, so that it is made again only for something else. */
const listed = new WeakMap<Element, Last | null>();

/**
 * Another model is on the page, or the model has other files: a search that is under way ends, and what the last one
 * came to is forgotten with it.
 */
export function leaveFix(): void {
  const mine = working;
  [working, last, told] = [null, null, null];
  if (mine) {
    mine.left = true;
    mine.stop();
  }
  for (const looking of checking) looking.stop();
  checking.clear();
  // A form that is still on the page has nothing to say of it any more: the model with other files is the same model,
  // and nothing draws its form again.
  const [line, far, button, answers] = ['fix-status', 'fix-far', 'find-fix', 'fix-answers'].map((id) => document.getElementById(id));
  put(line, '');
  put(far, '');
  put(button, START);
  if (answers) {
    answers.replaceChildren();
    listed.set(answers, null);
  }
}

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
  // Where nothing reached the outfalls before, there is no share to name.
  const rise = before > 0 ? `, ${percentText((after / before - 1) * 100)}` : '';
  return `${was === now ? `The peak at the outfalls stays at ${now} ${unit}.` : `The peak at the outfalls goes from ${was} to ${now} ${unit}${rise}.`}${one}`;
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
  // A search that went on from an earlier one has its cheapest design from there, unless it found a cheaper one.
  if (at === 0) return `The ${count(runs, 'run')} of this search found nothing cheaper.`;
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
  // Pipes that cannot get larger where the file has no depth for a node, at their own ends or further down: the reason
  // is not one that the search can do anything about.
  const one = found.rimless.pipes === 1;
  const rimless = found.rimless.pipes ? ` ${count(found.rimless.pipes, 'of the pipes', 'of the pipes')} ${one ? 'stays as it is' : 'stay as they are'} because of ${found.rimless.nodes.length === 1 ? 'a node' : 'nodes'} without a depth: SWMM takes the top of the highest pipe there for the rim, so a larger pipe would only raise the rim. Give ${some(found.rimless.nodes, 4)} a depth.` : '';
  // Runs that SWMM did not get through say nothing of their designs. It comes last: what SWMM said has no full stop.
  const failed = found.failed ? ` SWMM did not get through ${count(found.failed.runs, 'of the runs', 'of the runs')}: ${found.failed.problem}` : '';
  // Where that was most of them, the search has nothing to say of what else could be done.
  if (found.answers.length === 0 && found.failed && found.failed.runs * 2 > found.runs) return `${now} No design held in ${runs}.${rimless}${failed}`;
  // A search that came to its own end has nothing left that more minutes could try.
  if (found.answers.length === 0 && high) return `${now} No design held in ${runs}. Some kept every node from flooding, but in the best of them ${high}, more than you allow: the water that no longer comes out of the nodes gets there. ${found.ended ? 'The search found nothing more to try: allow more at the outfalls.' : 'Allow more at the outfalls, or give it more minutes.'}${rimless}${failed}`;
  if (found.answers.length === 0) {
    // What else there is to try: tanks, where the search had none and one could stand, and less cover, where that
    // would give a pipe a larger size.
    const ways = [...(!found.tanks.tried && found.tanks.places > 0 ? ['tanks'] : []), ...(found.lessCover ? ['less cover over the pipes'] : [])];
    const metric = isMetric(model);
    const shallow = found.tanks.tried && found.tanks.places === 0 ? ` No junction at these pipes is deep enough for a tank, which takes ${write(tankDepth(metric), 1)} ${metric ? 'm' : 'ft'}.` : '';
    const advice = found.ended ? `The search found nothing more to try${ways.length === 2 ? ': tanks may help, or less cover over the pipes' : ways.length === 1 ? `: ${ways[0]} may help` : ''}.`
      : `More minutes may help${ways.map((way) => `, or ${way}`).join('')}.`;
    return `${now} No design held in ${runs}. ${found.nearest.length ? `${some(found.nearest, 4)} still ${found.nearest.length === 1 ? 'floods' : 'flood'} in the one that came nearest. ` : ''}${advice}${shallow}${rimless}${failed}`;
  }
  // What may bring a design of pipes alone: less cover where that gives a pipe a larger size, and less rain to hold.
  const looser = [...(found.lessCover ? ['less cover over the pipes'] : []), ...(margin > 0 && hasRain(model) ? ['a smaller margin'] : [])].join(' or ');
  const alone = high ? ` Larger pipes alone stop the flooding only with more at the outfalls than you allow: in the best of them ${high}.`
    : found.alone.length ? ` No design of larger pipes alone held: ${some(found.alone, 4)} still ${found.alone.length === 1 ? 'floods' : 'flood'} in the one that came nearest.${looser ? ` ${looser.charAt(0).toUpperCase()}${looser.slice(1)} may bring one.` : ''}` : '';
  return `${now} ${found.answers.length === 1 ? 'This' : 'These'} held, the cheapest of ${runs}. ${settledWords(found)}${alone}${found.sized && found.sized.pipes > 0 ? ` ${sizedWords(found.sized)}` : ''}${rimless}${failed}`;
}

/** The search of the model that is on the page, where one is under way. */
const busyWith = (now: Doc | null): Working | null => (working !== null && working.doc === now ? working : null);
/** What a search that is under way says in a form: in one of other pipes, whose search it is. */
const busyWords = (busy: Working, pipes: string): string => (busy.scope.pipes === pipes ? busy.said : `A search of ${aboutOf(busy.scope)} is under way. ${busy.said}`);
/** Whether the page has the model that a search came to its answers for, or one of those answers. */
const isOf = (found: Last, now: Doc): boolean => found.doc === now || found.found.answers.some(({ doc }) => doc === now);
/**
 * What the last search came to, where it was a search of these pipes and the page has its model, or one of its
 * answers.
 */
const shownFor = (now: Doc | null, pipes: string): Last | null => (now !== null && last !== null && last.scope.pipes === pipes && isOf(last, now) ? last : null);

/** What SWMM made of an answer under other rain than it was made for, as far as it has looked. */
const checkWords = (model: Model, margin: number, checked: Check | null | undefined): string => `${hasRain(model) ? `Holds with ${percent(margin)} more rain. ` : ''}${checked === undefined ? 'SWMM is looking what more rain does…' : checked === null ? '' : beyondWords(model, checked)}`;

function answersOf(host: FixHost, shown: Last | null): Child[] {
  const now = host.doc();
  if (!shown || !now) return [];
  const { doc, found, checks, margin, limit } = shown;
  const model = modelOf(doc);
  const before = found.now?.outflow ?? 0;
  return found.answers.map((answer, i) => {
    const works = worksOf(answer.changes.length, answer.tanks.length);
    const use = h('button', { class: 'button', type: 'button', 'data-fix': answer.kind }, 'Use this one');
    use.addEventListener('click', () => host.apply(answer.doc, `${works} in the model now, for about ${money(answer.cost)}. Undo takes ${answer.changes.length + answer.tanks.length === 1 ? 'it' : 'them'} out again.`));
    return h('li', { class: 'fix' },
      h('p', { class: 'fix-cost' }, h('strong', null, money(answer.cost)), ` ${works}`),
      ...answerWords(model, answer).map((words) => h('p', null, words)),
      h('p', { class: 'fix-check' }, checkWords(model, margin, checks[i])),
      // Where no limit was set and a good deal more comes down, the answer says where to look.
      h('p', null, `${outflowWords(model, before, answer.outflow, answer.most)}${limit === null && (answer.most?.rise ?? 0) > 0.05 ? ' Look at what lies below, or set a limit for the outfalls and search again.' : limit === null ? '' : ` That is within the ${percent(limit)} more that you allow at each outfall.`}`),
      answer.doc === now ? h('p', { class: 'fix-used' }, 'This one is in the model.') : h('p', { class: 'buttons' }, use));
  });
}

const START = 'Find the cheapest fix';
/**
 * What the button says: a search of the model that has answers for these pipes goes on from them. One of other pipes
 * shows what it has in their form.
 */
const buttonOf = (now: Doc | null, pipes: string): string => {
  const busy = busyWith(now);
  if (busy) return busy.scope.pipes === pipes ? 'Stop, and show what it has' : 'Stop the search';
  return now !== null && last?.doc === now && last.scope.pipes === pipes ? 'Search on for a cheaper one' : START;
};
/**
 * Words are written where they are others. A line that says the same is not read out again, and a button whose words
 * are put anew while it is held down loses the press in Safari.
 */
const put = (element: Element | null | undefined, words: string): void => {
  if (element && element.textContent !== words) element.textContent = words;
};
/** What the forms on the page say, wherever the search was started. */
function tell(host: FixHost): void {
  const now = host.doc();
  const [line, far, button, answers] = ['fix-status', 'fix-far', 'find-fix', 'fix-answers'].map((id) => document.getElementById(id));
  const { pipes, whole } = (line && formOf.get(line)) || { pipes: '', whole: false };
  const busy = busyWith(now);
  put(line, busy ? busyWords(busy, pipes) : statusOf(now, pipes, whole));
  put(far, busy?.far ?? '');
  put(button, buttonOf(now, pipes));
  if (!answers) return;
  const shown = busy ? null : shownFor(now, pipes);
  if (listed.get(answers) !== shown) {
    answers.replaceChildren(...answersOf(host, shown) as Node[]);
    listed.set(answers, shown);
  } else if (shown) {
    // The same answers, and SWMM has looked at one of them: only that sentence changes, and whoever is on a button
    // stays there.
    const model = modelOf(shown.doc);
    answers.querySelectorAll('.fix-check').forEach((sentence, i) => put(sentence, checkWords(model, shown.margin, shown.checks[i])));
  }
}
/**
 * What the form of these pipes says of the last search, where none is under way. `whole` is whether it is the form of
 * the whole model.
 */
function statusOf(now: Doc | null, pipes: string, whole: boolean): string {
  if (now === null) return '';
  const said = told?.doc === now ? told : null;
  // The latest search was of this model and these pipes, and has no answers of its own: what it said. Answers of an
  // earlier search of the model as it was stay in the list where this model is one of them.
  if (said && !said.changed && said.scope.pipes === pipes) return said.said;
  const shown = shownFor(now, pipes);
  // What SWMM said has no full stop of its own.
  if (shown) return shown.after ? `${shown.said}${/[.!?…]$/.test(shown.said) ? '' : '.'} ${shown.after}` : shown.said;
  // The model changed under a search: every form of the model as it is now says so, and the form that the search was
  // started in says what comes back with the model as it was: what the search had found, or the answers from before
  // it. The whole model may have other pipes by now, or other names for them.
  if (said?.changed) {
    const back = said.kept && (said.scope.pipes === pipes || (said.scope.whole && whole));
    return `${said.said}${back ? ` ${said.kept === 'own' ? 'What it had found is' : 'The answers from before are'} shown again when Undo or Redo takes the model back to what it was.` : ''}`;
  }
  // A form of other pipes says where to look for what the last search came to.
  const other = said?.scope ?? (last !== null && isOf(last, now) ? last.scope : null);
  return other ? `The last search was of ${aboutOf(other)}, and what it came to is shown ${other.whole ? 'in the form of the model' : 'when those pipes are taken together again'}.` : '';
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
  // In the order of the file, however they were taken together: the same pipes are the same question.
  const picked = new Set(among.map(key));
  const round = roundOf(model, rowsOf(model, 'CONDUITS').flatMap(([name]) => (name !== undefined && picked.has(key(name)) ? [name] : [])));
  // A search is a search of one model. Once the page has another, what it finds is for a model that is no more.
  if (working && working.doc !== doc) working.stop();
  if (round.length < 2) return null;
  const scope: Scope = { pipes: round.join('\n'), whole, round: round.length };
  const these = scope.pipes;
  recallPrices();
  const metric = isMetric(model);
  const own = asked.own[metric ? 'metric' : 'us'];
  const [length, volume] = [metric ? 'm' : 'ft', volumeUnit(model)];
  const without = noTanks(model);

  // Each number with its field, the least and the most it can be, and where it is kept.
  const numbers = new Map<string, { row: HTMLElement; least: number; most: number; empty: boolean }>();
  const typedIn = (id: string): number => amountOf(numbers.get(id)?.row.querySelector('input')?.value ?? '');
  const number = (id: string, label: string, value: string, unit: string, [least, most, wrong]: [number, number, string], keep: (typed: string) => void, hint?: string, empty = false): HTMLElement => {
    const row = fieldRow(id, label, 'number', value, (typed) => {
      // "100,000" is a hundred thousand here, as in the price list, and not a hundred.
      const read = amountOf(typed);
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

  const go = h('button', { id: 'find-fix', class: 'button is-quiet', type: 'button' }, buttonOf(doc, these));
  const busy = busyWith(doc);
  const shown = busy ? null : shownFor(doc, these);
  const status = h('p', { id: 'fix-status', class: 'field-hint', role: 'status' }, busy ? busyWords(busy, these) : statusOf(doc, these, whole));
  const answers = h('ul', { id: 'fix-answers', class: 'fixes' }, ...answersOf(host, shown));
  formOf.set(status, scope);
  listed.set(answers, shown);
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
    status,
    h('p', { id: 'fix-far', class: 'field-hint', 'aria-hidden': 'true' }, busy?.far ?? ''),
    answers);

  go.addEventListener('click', () => {
    const from = host.doc();
    if (working) {
      // The search of this model stops here. One of a model that is no more ends too, and this press starts another.
      working.stop();
      if (working.doc === from) return;
    }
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
    void search(host, from, round, scope, { prices: paid, margin: typedIn('fix-margin') / 100, tanks: asked.tanks && without === null, downstream: asked.downstream, cover: typedIn('fix-cover'), outfall: Number.isNaN(typedIn('fix-outfall')) ? null : typedIn('fix-outfall') / 100 }, typedIn('fix-minutes') * 60);
  });
  return form;
}

async function search(host: FixHost, from: Doc, pipes: readonly string[], scope: Scope, wish: Parameters<typeof cheapest>[2], seconds: number): Promise<void> {
  const model = modelOf(from);
  const lanes = enginesFor(model);
  const engines = host.start(lanes);
  const end = performance.now() + seconds * 1000;
  let stopped = false;
  const mine: Working = {
    doc: from, scope, said: 'SWMM is running the model as it is…', far: '', left: false,
    stop: () => {
      stopped = true;
      engines.stop();
    },
  };
  working = mine;
  // A search of the model and the pipes that were searched before goes on from those answers. Where the question is
  // the same as well, its runs count on, and what both found is taken together. What the search before came to stays
  // until this one has something to put in its place.
  const asking = JSON.stringify([pipes, wish]);
  const earlier = last?.doc === from && last.scope.pipes === scope.pipes ? last : null;
  const same = earlier?.asking === asking ? earlier : null;
  told = null;
  let progress: Progress = { runs: 0, best: null };
  const show = (): void => {
    // The page has another model by now, so what this search finds is for one that is no more: it ends here.
    if (host.doc() !== from) {
      mine.stop();
      return;
    }
    mine.far = `${count(progress.runs, 'run')}, ${clock(Math.max(end - performance.now(), 0) / 1000)} left`;
    const { best } = progress;
    if (best) mine.said = `The cheapest so far: ${money(best.cost)}, ${worksOf(best.pipes, best.tanks)}.`;
    else if (progress.runs > 1) mine.said = 'SWMM is looking for a design that holds…';
    tell(host);
  };
  // The page says how far the search is every second, and what it found every few: a line that changes is read out.
  const ticking = window.setInterval(show, 1000);
  const over = window.setTimeout(mine.stop, seconds * 1000);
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
  const superseded = working !== mine;
  if (!superseded) working = null;
  // Another model was opened meanwhile, this one got other files, or the model was changed and another search of it
  // has begun: nothing of this search is kept, and the page is not its to write on.
  if (mine.left || superseded) return;
  // Whether the search has run the model as it is, and whether it has judged the answers of the search before under
  // its own question. Where it has not, it says nothing of them: SWMM did not run the model, nothing floods in it,
  // the search was stopped or lost a run before it was through them, or the model changed under it, and what it came
  // to is said in no form.
  const here = host.doc() === from;
  const ran = found !== null && !found.problem && found.now !== null ? found : null;
  const judged = here && ran !== null && (ran.now?.nodes ?? 0) > 0 && ran.judged;
  const said = found === null ? `The search broke off${failed ? `: ${failed}` : '.'}` : foundWords(model, found, wish.margin);
  let mineLast: Last | null = null;
  if (same && ran) {
    // The same question once more: what the two searches found is taken together, and what SWMM made of an answer
    // that stays is kept with it. One that SWMM could not look at is looked at again.
    const both = joined(same.found, ran);
    const looked = (answer: Answer): Check | undefined => same.checks[same.found.answers.findIndex(({ doc }) => doc === answer.doc)] ?? undefined;
    mineLast = { doc: from, scope, asking, runs: same.runs + ran.runs, said: foundWords(model, both, wish.margin, same.runs), after: '', margin: wish.margin, limit: wish.outfall, found: both, checks: both.answers.map(looked) };
  } else if (found !== null && found.answers.length > 0) {
    mineLast = { doc: from, scope, asking, runs: found.runs, said: foundWords(model, found, wish.margin), after: '', margin: wish.margin, limit: wish.outfall, found, checks: found.answers.map(() => undefined) };
  } else if (earlier && !judged) {
    // What the search before came to stays, and this one says beside it why it came to nothing. One that the change
    // of the model ended says nothing: the form of the model as it is says that.
    if (here) earlier.after = `A search after that came to nothing. ${said}`;
  } else {
    // Another question of these pipes, and what the search before found is no answer to it: SWMM ran again each of
    // them that these prices and rules allow, and none held. Answers for other pipes, or for the model as it was,
    // stay where they are.
    if (earlier) last = null;
    told = { doc: from, scope, said, changed: false, kept: null };
  }
  if (mineLast) last = mineLast;
  // The model was changed while SWMM was searching. What was found is for the model as it was, and is shown again
  // when the model is that one again; the forms of the model as it is say why there is nothing. A search that went on
  // from the same question and found nothing cheaper has the answers from before to show, and none of its own.
  const now = host.doc();
  const keeps = last !== null && last.doc === from && last.scope.pipes === scope.pipes;
  const own = mineLast !== null && !(same !== null && mineLast.found.last === 0);
  if (now !== null && now !== from) told = { doc: now, scope, said: 'The model changed while SWMM was searching, so the search stopped.', changed: true, kept: !keeps ? null : own ? 'own' : 'before' };
  tell(host);
  if (!mineLast) return;
  // Then each answer that SWMM has not looked at yet, under the rain of the model itself and under more rain than it
  // was made for. These engines go with the model too.
  const [shown, looking] = [mineLast, host.start(Math.min(lanes, 4))];
  checking.add(looking);
  await Promise.all(shown.found.answers.map(async (answer, i) => {
    if (shown.checks[i] !== undefined) return;
    shown.checks[i] = await check(answer.doc, wish.margin, looking.run).catch(() => null);
    if (last === shown) tell(host);
  }));
  looking.stop();
  checking.delete(looking);
}
