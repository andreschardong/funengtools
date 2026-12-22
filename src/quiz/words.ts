// Every sentence of the quiz that depends on the numbers.
import { numeral } from '../shared/numbers';
import { CLASSES } from '../shared/rarity';
import type { Period } from '../shared/rarity';
import { headline, oddsName } from '../shared/rarity-words';
import { durationName, millimetres } from '../shared/words';
import { total } from './points';

/** An answer as it stands in the sentence "That comes once in ... years": "2 to 10", "100 or more" */
export const choiceName = (rarity: number): string => (CLASSES[rarity]?.label ?? '').replace(' years', '');

/** What a typical year brings, which is all the visitor gets to go by. */
export function clue(typical: number, minutes: number): string {
  const heaviest = minutes === 60 ? 'hour there brings' : `${durationName(minutes)} there bring`;
  return `In a typical year, the heaviest ${heaviest} ${millimetres(typical)}.`;
}

/** The verdict on an answer, by its points. */
export const verdictOn = (points: number, period: Period): string => `${['No.', 'Close!', 'Right!'][points]} ${headline(period)}`;

export const pointsSentence = (points: number): string => ['No points for this one.', '1 point, for the answer next to it.', '2 points.'][points] as string;

export const hundredSentence = (hundred: number, typical: number, minutes: number): string => `${millimetres(hundred)} in ${durationName(minutes)}, ${numeral(hundred / typical)} times what a typical year brings.`;

/** What a player gets on average who picks answers blindly, and one who follows the best rule there is for the clue. */
export const BLIND = 3.5;
export const SHARP = 8;

export function remark(score: number): string {
  if (score >= SHARP) return `That’s hard to beat. The best rule for reading the clue gets ${SHARP} on average.`;
  if (score > 4) return `Better than blind guessing, which gets ${BLIND} on average.`;
  if (score >= 3) return `Blind guessing does about as well. It gets ${BLIND} on average.`;
  return `Blind guessing gets ${BLIND} on average. Rare storms are sneaky.`;
}

/** A storm on the scorecard: "35 mm in 6 hours, 1 in 60 years" */
export const summary = (depth: number, minutes: number, period: Period): string => `${millimetres(depth)} in ${durationName(minutes)}, ${oddsName(period)}`;

/** The result as people paste it in a message. The address opens the same round on any day. */
export const result = (points: readonly number[], address: string): string => [
  `Can you spot a 100-year storm? ${total(points)} out of ${2 * points.length}`,
  points.map((value) => ['⬜', '🟨', '🟦'][value]).join(''),
  address,
].join('\n');
