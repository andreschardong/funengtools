/**
 * Typing and dragging change an answer many times a second. This tells screen readers, and keeps the question in the
 * address, only where it comes to rest. An address of null means that there is no question to keep yet.
 */
export function createEcho(announcement: HTMLElement): (answer: () => string, address: () => string | null) => void {
  let announcing = 0;
  let addressing = 0;
  return (answer, address) => {
    window.clearTimeout(announcing);
    announcing = window.setTimeout(() => {
      const text = answer();
      if (announcement.textContent !== text) announcement.textContent = text;
    }, 700);
    window.clearTimeout(addressing);
    addressing = window.setTimeout(() => {
      const search = address();
      // Browsers limit how often a page may do this, and refusing is harmless.
      try {
        if (search && search !== location.search) history.replaceState(null, '', search);
      } catch { /* keep the old address */ }
    }, 300);
  };
}
