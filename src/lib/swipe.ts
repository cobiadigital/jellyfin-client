/** Swipe a row to the right to trigger an action. The row needs a `.slide` child (moved) and a `.swipe-hint` child (revealed). */
export function swipeRight(node: HTMLElement, opts: { onSwipe: () => void }) {
  const THRESHOLD = 72;
  const MAX = 110;
  const slide = node.querySelector<HTMLElement>('.slide');
  const hint = node.querySelector<HTMLElement>('.swipe-hint');
  let startX = 0;
  let startY = 0;
  let id = -1;
  let active = false; // horizontal swipe locked in

  function set(dx: number, animate = false) {
    if (!slide) return;
    slide.style.transition = animate ? 'transform 0.18s ease' : 'none';
    slide.style.transform = dx ? `translateX(${dx}px)` : '';
    if (hint) {
      hint.style.opacity = String(Math.min(dx / THRESHOLD, 1));
      hint.style.transform = `scale(${0.7 + 0.3 * Math.min(dx / THRESHOLD, 1)})`;
    }
  }

  function down(e: PointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    id = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    active = false;
  }

  function move(e: PointerEvent) {
    if (e.pointerId !== id) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!active) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) return void (id = -1);
      if (dx < 10 || dx < Math.abs(dy)) return;
      active = true;
      node.setPointerCapture(id);
    }
    set(Math.min(Math.max(dx - 10, 0), MAX));
  }

  function end(e: PointerEvent) {
    if (e.pointerId !== id) return;
    const wasActive = active;
    const dx = e.clientX - startX - 10;
    id = -1;
    active = false;
    if (!wasActive) return;
    set(0, true);
    if (e.type === 'pointerup' && dx >= THRESHOLD) opts.onSwipe();
    // The release would otherwise count as a tap on the track.
    const stop = (ev: Event) => ev.stopPropagation();
    node.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => node.removeEventListener('click', stop, { capture: true }), 0);
  }

  node.addEventListener('pointerdown', down);
  node.addEventListener('pointermove', move);
  node.addEventListener('pointerup', end);
  node.addEventListener('pointercancel', end);
  return {
    update(o: { onSwipe: () => void }) {
      opts = o;
    },
    destroy() {
      node.removeEventListener('pointerdown', down);
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerup', end);
      node.removeEventListener('pointercancel', end);
    },
  };
}
