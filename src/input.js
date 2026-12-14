// Maps keyboard, swipes and taps to game actions: move(dx, dy), munch(), pause().
const KEYS = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
  a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1],
  A: [-1, 0], D: [1, 0], W: [0, -1], S: [0, 1],
};

const SWIPE_MIN = 24;     // px a finger must travel to count as a swipe
const TAP_MAX = 12;       // px a tap may wander
const TAP_TIME = 250;     // ms a tap may last
const AFTER_SWIPE = 150;  // ms after a swipe in which taps are ignored

export function attachInput(touchArea, actions) {
  window.addEventListener('keydown', e => {
    if (e.target.closest?.('input, select, textarea')) return;
    const dir = KEYS[e.key];
    if (dir) { e.preventDefault(); actions.move(...dir); return; }
    if (e.key === ' ' || e.key === 'Enter') {
      if (e.target.closest?.('button')) return;   // let the focused button handle it
      e.preventDefault();
      actions.munch();
      return;
    }
    if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') { e.preventDefault(); actions.pause(); }
  });

  let start = null;
  let lastSwipe = 0;
  touchArea.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    start = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
  });
  touchArea.addEventListener('pointerup', e => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    const dist = Math.hypot(dx, dy), dt = performance.now() - start.t;
    start = null;
    if (dist >= SWIPE_MIN) {
      lastSwipe = performance.now();
      if (Math.abs(dx) > Math.abs(dy)) actions.move(Math.sign(dx), 0);
      else actions.move(0, Math.sign(dy));
    } else if (dist < TAP_MAX && dt < TAP_TIME && performance.now() - lastSwipe > AFTER_SWIPE) {
      actions.munch();
    }
  });
  touchArea.addEventListener('pointercancel', () => { start = null; });
  // stop iOS from scrolling or zooming while playing
  touchArea.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
}
