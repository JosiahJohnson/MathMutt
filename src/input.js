// Maps keyboard, swipes and taps to game actions: move(dx, dy), munch(), pause(), music().
const KEYS = {
  arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1],
  a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1],
};

const SWIPE_MIN = 24;     // px a finger must travel to count as a swipe
const TAP_MAX = 12;       // px a tap may wander
const TAP_TIME = 250;     // ms a tap may last
const AFTER_SWIPE = 150;  // ms after a swipe in which taps are ignored

// Calls swipe(dx, dy) with one of (±1, 0) or (0, ±1) for a swipe on el, and tap() for a short, still press.
export function onSwipe(el, { swipe, tap }) {
  let start = null;
  let lastSwipe = 0;
  el.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    start = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
    // a swipe may end outside el: keep its pointerup coming here
    try { el.setPointerCapture(e.pointerId); } catch { /* not supported: swipes must end inside el */ }
  });
  el.addEventListener('pointerup', e => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    const dist = Math.hypot(dx, dy), dt = performance.now() - start.t;
    start = null;
    if (dist >= SWIPE_MIN) {
      lastSwipe = performance.now();
      if (Math.abs(dx) > Math.abs(dy)) swipe(Math.sign(dx), 0);
      else swipe(0, Math.sign(dy));
    } else if (tap && dist < TAP_MAX && dt < TAP_TIME && performance.now() - lastSwipe > AFTER_SWIPE) {
      tap();
    }
  });
  el.addEventListener('pointercancel', () => { start = null; });
}

export function attachInput(touchArea, actions) {
  window.addEventListener('keydown', e => {
    if (e.target.closest?.('input, select, textarea')) return;
    const key = e.key.toLowerCase();
    const dir = KEYS[key];
    if (dir) { e.preventDefault(); actions.move(...dir); return; }
    if (key === ' ' || key === 'enter') {
      if (e.target.closest?.('button')) return;   // let the focused button handle it
      e.preventDefault();
      actions.munch();
      return;
    }
    if (key === 'p' || key === 'escape') { e.preventDefault(); actions.pause(); return; }
    if (key === 'm' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) actions.music();
  });

  onSwipe(touchArea, { swipe: actions.move, tap: actions.munch });
  // stop iOS from scrolling or zooming while playing
  touchArea.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
}
