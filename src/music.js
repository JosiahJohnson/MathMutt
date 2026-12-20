// Background music: one loop for the menus, one for gameplay and one for the game-over pop-up.
// Played through Web Audio so the loops are seamless and the volume can be lowered while paused.
// Browsers only allow sound after the player has touched or pressed something, so the music
// starts on the first tap or key press. The on/off choice is saved.
import { load, save } from './storage.js';

const TRACKS = {
  menu: { url: 'assets/audio/MathMuttMenu.ogg', volume: 0.8 },
  game: { url: 'assets/audio/MathMuttTheme.ogg', volume: 0.7 },
  over: { url: 'assets/audio/MathMuttGameOver.ogg', volume: 0.8 },
};
const MASTER = 0.6;    // overall loudness when on
const DUCKED = 0.35;   // share of that while the game is paused
const FADE = 0.5;      // seconds to fade between tracks

let enabled = load('music', true);
let wanted = null;     // the track the current screen asks for
let ducked = false;
let ctx = null, master = null;
let current = null;    // { name, src, gain }
const buffers = {};    // name -> Promise<AudioBuffer | null>

function setup() {
  if (ctx) return true;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);
  return true;
}

// Load and decode a track once; null if it can't be loaded or played (e.g. .ogg on older Safari).
// A failed try isn't kept, so the next screen change tries again.
function buffer(name) {
  buffers[name] ??= fetch(TRACKS[name].url)
    .then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
    .then(data => new Promise((ok, fail) => ctx.decodeAudioData(data, ok, fail)))
    .catch(() => { delete buffers[name]; return null; });
  return buffers[name];
}

function ramp(param, to, secs) {
  const now = ctx.currentTime;
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(to, now + secs);
}

function setMaster() {
  if (ctx) ramp(master.gain, enabled ? MASTER * (ducked ? DUCKED : 1) : 0, 0.25);
}

function stopCurrent() {
  if (!current) return;
  const { src, gain } = current;
  current = null;
  if (!src) return;              // still loading: sync() sees the slot changed and won't start it
  ramp(gain.gain, 0, FADE);
  try { src.stop(ctx.currentTime + FADE + 0.05); } catch { /* already stopped */ }
  src.onended = () => gain.disconnect();
}

// Bring playback in line with what is wanted: the right track, or silence.
async function sync() {
  if (!ctx || ctx.state !== 'running') return;
  const name = enabled ? wanted : null;
  if (current?.name === name) return;
  stopCurrent();
  if (!name) return;
  current = { name };            // claim the slot so repeat calls don't start it twice
  const claim = current;
  const buf = await buffer(name);
  if (current !== claim) return; // the screen changed while loading
  if (!buf) { current = null; return; }
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(master);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.connect(gain);
  src.start();
  ramp(gain.gain, TRACKS[name].volume, FADE);
  Object.assign(claim, { src, gain });
}

// Start (or restart) sound after a tap or key press. The volume is set here too: the context may come up
// already running, and nothing else would raise it from 0.
function unlock() {
  if (!enabled || document.hidden || !setup()) return;
  const go = () => { setMaster(); sync(); };
  if (ctx.state === 'running') go();
  else ctx.resume().then(go).catch(() => {});
}
['pointerdown', 'keydown', 'touchend'].forEach(type => window.addEventListener(type, unlock, { capture: true }));

// no music while the game is in the background
document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) ctx.suspend().catch(() => {});
  else if (enabled) ctx.resume().then(() => { setMaster(); sync(); }).catch(() => {});
});

/** Which loop the current screen wants: 'menu', 'game', 'over' or null for silence. */
export function setTrack(name) { wanted = name; sync(); }

/** Quieter music while the game is paused. */
export function setDucked(on) { ducked = on; setMaster(); }

export function isEnabled() { return enabled; }

export function setEnabled(on) {
  enabled = on;
  save('music', on);
  setMaster();
  if (on) unlock();       // called from a click, so the browser lets sound start
  else if (ctx) { stopCurrent(); setTimeout(() => { if (!enabled) ctx.suspend().catch(() => {}); }, 400); }
}
