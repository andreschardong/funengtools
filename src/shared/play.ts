// "Let it rain": plays a storm on a drawing.

export interface Play {
  /** Ends it at once, for example because the question changed. */
  stop: () => void;
}

/**
 * Makes a button play the storm in `length` ms. `onShare` gets how much of that has passed, from 0 to 1. `onEnd` is called when
 * it has played, or was stopped with the button.
 */
export function createPlay(button: HTMLButtonElement, {
  length, onStart, onShare, onEnd,
}: {
  length: number;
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
    button.textContent = 'Stop the storm';
    onStart();
    let began = 0;
    const next = (now: number): void => {
      began ||= now;
      const share = (now - began) / length;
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
