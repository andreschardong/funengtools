/**
 * Moves the water in a drawing: its `handle` can be dragged up and down, and a tap on one of `taps` moves it there.
 * `onMove` gets the height in the units of the drawing. Every drawing's number field does the same by keyboard.
 */
export function makeDraggable(svg: SVGSVGElement, {
  handle, tag, taps, onMove,
}: {
  handle: SVGElement;
  /** The part of the handle whose middle marks the level. */
  tag: Element;
  taps: readonly SVGElement[];
  onMove: (y: number) => void;
}): void {
  const moveTo = (clientX: number, clientY: number): void => {
    const matrix = svg.getScreenCTM();
    if (matrix) onMove(new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse()).y);
  };
  let grabbedAt = 0;
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    svg.classList.add('is-dragging');
    // Keep the handle under the finger where it was grabbed instead of jumping its middle there.
    const box = tag.getBoundingClientRect();
    grabbedAt = event.clientY - (box.top + box.height / 2);
  });
  handle.addEventListener('pointermove', (event) => {
    if (handle.hasPointerCapture(event.pointerId)) moveTo(event.clientX, event.clientY - grabbedAt);
  });
  const release = (): void => svg.classList.remove('is-dragging');
  handle.addEventListener('pointerup', release);
  handle.addEventListener('pointercancel', release);
  for (const target of taps) target.addEventListener('click', (event) => moveTo(event.clientX, event.clientY));
}
