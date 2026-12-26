// A formula of named values, read step by step as SWMM reads it (mathexpr.c), which has ways of its own. The first sign
// or word that it does not know is the end of the formula to it, or the end of the brackets that it stands in, and it says
// nothing of that. And it takes a minus right before a digit for the sign of a number wherever no value stands before it,
// so after a bracket too: (A + B) -5 is two numbers with nothing between them, and SWMM stops.

const FUNCTIONS: ReadonlySet<string> = new Set([
  'COS', 'SIN', 'TAN', 'COT', 'ABS', 'SGN', 'SQRT', 'LOG', 'EXP', 'ASIN', 'ACOS', 'ATAN', 'ACOT', 'SINH', 'COSH', 'TANH', 'COTH', 'LOG10', 'STEP',
]);
const SIGNS = '()+-*/^';
/** A number, from its first digit or point on. */
const NUMBER = /^\d*(?:\.\d*)?(?:e[+-]?\d*)?/i;

/** One of the signs, or what else a formula is made of. Nothing is its end, or something that SWMM does not know. */
type Token = '(' | ')' | '+' | '-' | '*' | '/' | '^' | 'number' | 'value' | 'function' | null;

/** How SWMM gets on with a formula. */
export interface FormulaRead {
  /** Whether it stops at it. */
  readonly stops: boolean;
  /** The formula from the first sign or word on that it does not know. */
  readonly rest: string;
  /** Whether that stands in brackets. */
  readonly isInside: boolean;
}

/** Reads a formula as SWMM does. `isValue` is asked for every word that is no function. */
export function readFormula(formula: string, isValue: (word: string) => boolean): FormulaRead {
  // SWMM goes by bytes: a sign beyond ASCII is two or three things that it does not know, and each can end a bracket.
  const bytes = new TextEncoder().encode(formula);
  const text = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  let at = 0;
  let [before, now, token]: [Token, Token, Token] = [null, null, null];
  let open = 0;
  let isWrong = false;
  let unknown: { at: number; isInside: boolean } | null = null;

  function read(): Token {
    while (text[at] === ' ') at += 1;
    if (at >= text.length) return null;
    const rest = text.slice(at);
    const sign = rest[0] as string;
    let [found, length]: [Token, number] = [null, 1];
    if (/^-\d/.test(rest) && now !== 'number' && now !== 'value' && now !== 'function') [found, length] = ['number', 1 + (NUMBER.exec(rest.slice(1))?.[0].length ?? 0)];
    else if (SIGNS.includes(sign)) found = sign as Token;
    else if (/[\d.]/.test(sign)) [found, length] = ['number', NUMBER.exec(rest)?.[0].length ?? 1];
    else {
      const word = /^[a-z_]\w*/i.exec(rest)?.[0];
      if (word !== undefined) [found, length] = [FUNCTIONS.has(word.toUpperCase()) ? 'function' : isValue(word) ? 'value' : null, word.length];
    }
    if (found === null) unknown ??= { at, isInside: open > 0 };
    at += length;
    [before, now] = [now, found];
    return found;
  }

  /** A number, a value, a function of something in brackets, or something in brackets, and the power it is raised to. */
  function single(): void {
    if (token === 'function') token = read();
    else if (token === 'number' || token === 'value') {
      power();
      return;
    }
    if (token !== '(') {
      isWrong = true;
      return;
    }
    open += 1;
    sum();
    power();
  }
  function power(): void {
    token = read();
    if (token !== '^') return;
    token = read();
    single();
  }
  function product(): void {
    token = read();
    // A sign of its own can stand at the start and after a bracket.
    if ((before === null || before === '(') && (token === '-' || token === '+')) token = read();
    single();
    while (!isWrong && (token === '*' || token === '/')) {
      token = read();
      single();
    }
  }
  function sum(): void {
    do product(); while (!isWrong && (token === '+' || token === '-'));
    if (token === ')') open -= 1;
    else if (token !== null) isWrong = true;
  }

  sum();
  const met = unknown as { at: number; isInside: boolean } | null;
  return { stops: isWrong || open !== 0, rest: met ? new TextDecoder().decode(bytes.subarray(met.at)) : '', isInside: met?.isInside ?? false };
}
