// Small DOM helpers. All text goes through text nodes, never innerHTML.

type AttrValue = string | number | boolean | null | undefined;
export type Attrs = Record<string, AttrValue>;
export type Child = Node | string | number | null | undefined | false;

const SVG_NS = 'http://www.w3.org/2000/svg';

function fill<T extends Element>(node: T, attrs: Attrs | null | undefined, children: readonly Child[]): T {
  for (const [name, value] of Object.entries(attrs ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    node.setAttribute(name, value === true ? '' : String(value));
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

/** h('p', { class: 'x' }, 'text', child) -> HTMLElement */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  return fill(document.createElement(tag), attrs, children);
}

/** s('path', { d: '...' }) -> SVGElement */
export function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs?: Attrs | null, ...children: Child[]): SVGElementTagNameMap[K] {
  return fill(document.createElementNS(SVG_NS, tag), attrs, children);
}

/** Text whose hyphenated words stay on one line: browsers may break "2-hour" after the hyphen. */
export const unbroken = (text: string): Child[] => text
  .split(/(\S+-[^\s.,:]+)/)
  .map((part, i) => (i % 2 === 1 ? h('span', { class: 'nowrap' }, part) : part));

/** Replaces what an element says. */
export function say(element: Element, ...parts: Child[]): void {
  element.replaceChildren(...parts
    .flatMap((part) => (typeof part === 'string' ? unbroken(part) : [part]))
    .filter((part) => part !== null && part !== undefined && part !== false)
    .map((part) => (part instanceof Node ? part : String(part))));
}

export function byId<T extends Element = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id} in the page`);
  return element as unknown as T;
}

/** What the keyboard was doing in a field: what it holds, whether that was typed and is not taken yet, and where the cursor is. */
export interface Typing { value: string; typed: boolean; from: number | null; to: number | null }

/** The typing in a field, to put back after the form around it is drawn again. */
export function typingOf(element: Element | null): Typing | null {
  if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) return null;
  return { value: element.value, typed: element.value !== element.defaultValue, from: element.selectionStart, to: element.selectionEnd };
}

/**
 * Puts the typing back into the field that stands where the old one stood. A form that is drawn again a moment after
 * a change meets a keyboard that has moved on: the field it came to keeps its selection, so that the next key takes
 * the place of what is there, and keeps what was typed into it meanwhile.
 */
export function retype(element: Element | null | undefined, typing: Typing | null): void {
  if (!typing || !(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) return;
  if (typing.typed) element.value = typing.value;
  if (typing.from === null || typing.to === null || element.value !== typing.value) return;
  try {
    element.setSelectionRange(typing.from, typing.to);
  } catch {
    // A field for a date or a number has no cursor to place.
  }
}
