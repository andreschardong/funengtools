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

/** Selects the whole field when it is entered, so that typing replaces what it says. */
export function selectOnEntry(input: HTMLInputElement): void {
  let entering = false;
  let returning = false;
  input.addEventListener('pointerdown', () => {
    entering = document.activeElement !== input;
  });
  // Behind another window the field is still the active one, and coming back must not select half-typed text.
  input.addEventListener('blur', () => {
    returning = document.activeElement === input;
  });
  input.addEventListener('focus', () => {
    if (!returning) input.select();
    returning = false;
  });
  // Safari would now drop the selection and put the cursor where the press was. A part chosen by dragging stays.
  input.addEventListener('mouseup', (event) => {
    if (entering && input.selectionStart === 0 && input.selectionEnd === input.value.length) event.preventDefault();
  });
  // Phones place the cursor in their own time, so look once more after the tap, unless typing has begun.
  input.addEventListener('click', () => {
    if (!entering) return;
    entering = false;
    const before = input.value;
    setTimeout(() => {
      if (document.activeElement === input && input.value === before && input.selectionStart === input.selectionEnd) input.select();
    });
  });
}

export function byId<T extends Element = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id} in the page`);
  return element as unknown as T;
}
