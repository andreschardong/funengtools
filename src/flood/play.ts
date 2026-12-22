// "Let it rain": plays the storm from its first drop to its worst moment.

/** How long the page takes for it, in ms. */
const LENGTH = 6500;

export interface Play {
  /** Ends it at once, for example because the question changed. */
  stop: () => void;
}

/**
 * Makes a button play the storm. `onShare` gets how far the flow has come on its way to the peak, from 0 to 1: with the
 * rational method, a storm as long as the inlet time makes it grow evenly. `onEnd` is called when it has played, or was stopped
 * with the button.
 */
export function createPlay(button: HTMLButtonElement, { onStart, onShare, onEnd }: {
  onStart: () => void;
  onShare: (share: number) => void;
  onEnd: () => void;
}): Play {
  const label = button.textContent;
  let frame = 0;
  let playing = false;

  function stop(): void {
    window.cancelAnimationFrame(frame);
    playing = false;
    button.textContent = label;
  }
  function start(): void {
    playing = true;
    button.textContent = 'Stop the rain';
    onStart();
    let began = 0;
    const next = (now: number): void => {
      began ||= now;
      const share = (now - began) / LENGTH;
      if (share >= 1) {
        stop();
        onEnd();
        return;
      }
      onShare(share);
      frame = window.requestAnimationFrame(next);
    };
    frame = window.requestAnimationFrame(next);
  }
  button.addEventListener('click', () => {
    if (!playing) {
      start();
      return;
    }
    stop();
    onEnd();
  });
  return { stop };
}
