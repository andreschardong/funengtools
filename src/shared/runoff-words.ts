// What the tools about runoff ask for in the same words.
import { problem, readNumber } from './numbers';
import type { Reading } from './numbers';

export function readCoefficient(text: string): Reading {
  const typed = readNumber(text);
  if (!typed.ok) return problem(typed.empty ? 'Type a runoff coefficient from 0.01 to 1.' : 'That isn’t a runoff coefficient. Try something like 0.4.');
  if (typed.value > 1) return problem('A runoff coefficient can’t be more than 1: no more water runs off than falls.');
  if (typed.value < 0.01) return problem('Type a runoff coefficient from 0.01 to 1.');
  return typed;
}
