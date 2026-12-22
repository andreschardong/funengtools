// The station field: type part of a name, choose from the list. An ARIA combobox with a list that selects its first
// suggestion by itself, so Enter, Tab or simply moving on takes the highlighted place, and Escape drops it.
import { h } from './dom';
import { selectOnEntry } from './fields';

export interface Suggestion {
  title: string;
  detail: string;
  pick: () => void;
}

export interface Combobox {
  /** The text shown while the field is not being edited. */
  show: (text: string) => void;
}

export function createCombobox({
  input, list, suggest, onOpen, onType,
}: {
  input: HTMLInputElement;
  list: HTMLElement;
  suggest: (text: string) => Suggestion[];
  /** Runs when the field is first used, so that anything it needs can load. */
  onOpen: () => Promise<void>;
  onType: () => void;
}): Combobox {
  let settled = input.value;
  let suggestions: Suggestion[] = [];
  let active = -1;
  let made = 0;

  function close(): void {
    list.hidden = true;
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function activate(index: number): void {
    active = index;
    [...list.children].forEach((option, i) => {
      if (option.getAttribute('role') === 'option') option.setAttribute('aria-selected', String(i === index));
    });
    const option = list.children[index];
    if (!option) return;
    input.setAttribute('aria-activedescendant', option.id);
    option.scrollIntoView({ block: 'nearest' });
  }

  function pick(index: number): void {
    const suggestion = suggestions[index];
    if (!suggestion) return;
    close();
    suggestion.pick();
    // On a phone the keyboard would cover the answer.
    if (matchMedia('(pointer: coarse)').matches) input.blur();
  }

  /** `sameText` when the list only grew: then the place highlighted so far stays highlighted. */
  function open(sameText = false): void {
    const typed = input.value;
    if (typed.trim() === '') {
      close();
      return;
    }
    const before = sameText ? suggestions[active] : undefined;
    suggestions = suggest(typed);
    list.replaceChildren(...suggestions.map(({ title, detail }, i) => {
      // A new id each time, so that a screen reader hears that the active option has changed.
      made += 1;
      const option = h('li', { id: `place-${made}`, role: 'option', 'aria-selected': 'false' }, h('span', { class: 'option-title' }, title), h('span', { class: 'option-detail' }, detail));
      option.addEventListener('click', () => pick(i));
      return option;
    }));
    if (!suggestions.length) list.append(h('li', { class: 'option-none', role: 'option', 'aria-disabled': 'true', 'aria-selected': 'false' }, 'No station or town by that name. Try a bigger town nearby.'));
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    const kept = suggestions.findIndex(({ title, detail }) => title === before?.title && detail === before.detail);
    if (suggestions.length) activate(Math.max(kept, 0));
    else input.removeAttribute('aria-activedescendant');
  }

  // Pressing on the list must not take the focus from the field, or it would close before the click arrives.
  list.addEventListener('mousedown', (event) => event.preventDefault());

  selectOnEntry(input);
  input.addEventListener('focus', () => {
    void onOpen().then(() => {
      if (!list.hidden) open(true);
    });
  });
  input.addEventListener('input', () => {
    onType();
    open();
  });
  input.addEventListener('blur', () => {
    // Another window may only be in front for a moment. The field is still the one in use then.
    if (document.activeElement === input) return;
    if (!list.hidden) pick(active);
    close();
    input.value = settled;
  });
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    const last = suggestions.length - 1;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (list.hidden) open();
      else if (last >= 0) activate(event.key === 'ArrowDown' ? (active + 1) % (last + 1) : (active <= 0 ? last : active - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (!list.hidden) pick(active);
    } else if (event.key === 'Escape' && (!list.hidden || input.value !== settled)) {
      event.preventDefault();
      close();
      input.value = settled;
      input.select();
    }
  });

  return {
    show(text) {
      settled = text;
      input.value = text;
    },
  };
}
