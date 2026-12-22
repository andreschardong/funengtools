/** Makes a button copy a link to what is on the page. `address` gives its question, or null while it has none. */
export function createCopyButton(button: HTMLButtonElement, address: () => string | null): void {
  const label = button.textContent;
  let shown = 0;
  const say = (text: string): void => {
    button.textContent = text;
    window.clearTimeout(shown);
    shown = window.setTimeout(() => {
      button.textContent = label;
    }, 2500);
  };
  const failed = (): void => say('Copying is blocked. Use the address bar.');
  button.addEventListener('click', () => {
    const link = new URL(address() ?? '', location.href.split(/[?#]/)[0]).href;
    if (navigator.clipboard) navigator.clipboard.writeText(link).then(() => say('Link copied'), failed);
    else failed();
  });
}
