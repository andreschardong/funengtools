/** Makes a button copy a text, and say for a moment whether that worked. */
export function createCopier(button: HTMLButtonElement, text: () => string, { copied, blocked }: { copied: string; blocked: string }): void {
  const label = button.textContent;
  let shown = 0;
  const say = (message: string): void => {
    button.textContent = message;
    window.clearTimeout(shown);
    shown = window.setTimeout(() => {
      button.textContent = label;
    }, 2500);
  };
  const failed = (): void => say(blocked);
  button.addEventListener('click', () => {
    if (navigator.clipboard) navigator.clipboard.writeText(text()).then(() => say(copied), failed);
    else failed();
  });
}

/** Makes a button copy a link to what is on the page. `address` gives its question, or null while it has none. */
export function createCopyButton(button: HTMLButtonElement, address: () => string | null): void {
  createCopier(button, () => new URL(address() ?? '', location.href.split(/[?#]/)[0]).href, {
    copied: 'Link copied', blocked: 'Copying is blocked. Use the address bar.',
  });
}
