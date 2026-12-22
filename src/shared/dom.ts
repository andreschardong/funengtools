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
