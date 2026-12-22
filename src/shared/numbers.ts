// Writing numbers for people, and reading the numbers people type.

/** Making a number format takes far longer than using it, and dragging a drawing writes dozens of numbers a frame. */
const formats = new Map<string, Intl.NumberFormat>();
function formatted(value: number, key: string, options: Intl.NumberFormatOptions): string {
  let format = formats.get(key);
  if (!format) {
    format = new Intl.NumberFormat('en-CA', options);
    formats.set(key, format);
  }
  return format.format(value);
}

/** A number with at most `decimals` decimals: "61.3", "1,825". */
export const numeral = (value: number, decimals = 1): string => formatted(value, `d${decimals}`, { maximumFractionDigits: decimals });

/** A number rounded to its first `count` digits: "352.1", "35.21", "0.03521". */
export const digits = (value: number, count: number): string => formatted(value, `s${count}`, { maximumSignificantDigits: count });

/** A number rounded to its first three digits, for estimates: "352", "35.2", "0.0352". */
export const threeDigits = (value: number): string => digits(value, 3);

export type Typed = { ok: true; value: number } | { ok: false; empty: boolean };

/** What a tool makes of a typed number: its value, or what is wrong with it as the page says it. */
export type Reading = { ok: true; value: number } | { ok: false; problem: string };
export const problem = (text: string): Reading => ({ ok: false, problem: text });

/** "1,000" and "1 000" are a thousand, but "60,5" is sixty and a half and "0,125" an eighth. */
const THOUSANDS = /^[1-9]\d{0,2}([,\s]\d{3})+(\.\d*)?$/;

/** Reads a number of 0 or more, typed the English or the French way. The `unit` may follow it. */
export function readNumber(text: string, unit?: RegExp): Typed {
  const typed = (unit ? text.trim().replace(unit, '') : text).trim();
  const cleaned = THOUSANDS.test(typed) ? typed.replace(/[,\s]/g, '') : typed.replace(',', '.');
  if (cleaned === '') return { ok: false, empty: true };
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(cleaned)) return { ok: false, empty: false };
  return { ok: true, value: Number(cleaned) };
}
