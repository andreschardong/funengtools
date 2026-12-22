// The pieces that every tool's "How it's worked out" is made of.
import { h } from './dom';
import type { Child } from './dom';

/** A letter that stands for a number in a formula. */
export const v = (name: string): HTMLElement => h('var', null, name);

/** A formula in pieces that each start with an operator, so that a narrow screen breaks the line there and nowhere else. */
export const formula = (...pieces: Child[][]): HTMLElement => h('p', { class: 'formula' }, ...pieces.flatMap((piece) => [h('span', { class: 'nowrap' }, ...piece), ' ']));
