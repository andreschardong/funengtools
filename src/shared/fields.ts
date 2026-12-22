// The blanks in a tool's sentence.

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

/** One press of an arrow key moves a number by a tenth of its first digit's place: 2 by 0.1, 25 by 1 and 1,200 by 100. */
export const stepFor = (from: number): number => 10 ** Math.floor(Math.log10(Math.max(from, 0.01))) / 10;

export interface NumberField {
  /** Shows a number that was not typed here, such as one that was dragged to. */
  show: (text: string) => void;
}

/** A blank for a number: as wide as what it says, and moved up and down with the arrow keys, ten times as far with Shift. */
export function createNumberField(input: HTMLInputElement, {
  text, read, step, min, max, onChange,
}: {
  text: string;
  /** What the text means, or null when it is not a number the tool can use. */
  read: (text: string) => number | null;
  /** How far one press of an arrow key goes from a number. */
  step: (from: number) => number;
  /** How far the arrow keys go. A function, where another blank decides that. */
  min: number | (() => number);
  max: number | (() => number);
  onChange: (text: string) => void;
}): NumberField {
  const limit = (end: number | (() => number)): number => (typeof end === 'number' ? end : end());
  const show = (shown: string): void => {
    input.value = shown;
    input.style.width = `calc(${Math.max(2, shown.length) + 0.9} * var(--zero))`;
  };
  show(text);
  selectOnEntry(input);
  input.addEventListener('input', () => {
    show(input.value);
    onChange(input.value);
  });
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    const from = read(input.value);
    if (from === null) return;
    event.preventDefault();
    const by = (event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 10 : 1) * step(from);
    // Seven digits hide the leftovers of binary arithmetic: 0.1 + 0.2 is 0.3.
    const to = String(Number(Math.min(Math.max(from + by, limit(min)), limit(max)).toPrecision(7)));
    show(to);
    onChange(to);
  });
  return { show };
}
