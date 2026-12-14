// Enemy types, how many appear per level, and how fast they move.
import { COLS, ROWS } from './rules.js';

// 1 enemy on levels 1–3, 2 on 4–6, 3 on 7–9, 4 from level 10.
export const maxEnemies = level => Math.min(4, 1 + Math.floor((level - 1) / 3));

// Step interval shrinks from 1.2 s at level 1 to 0.5 s at level 20 (the last level).
export const stepMs = level => Math.round(1200 - (Math.min(level, 20) - 1) * (700 / 19));

export const WARN_MS = 1000;           // red flash before an enemy enters
export const FIRST_SPAWN_MS = 2000;    // quiet time at the start of a level
export const spawnGapMs = () => 1500 + Math.random() * 2000;

const CAT_CHASE_STEPS = 7;             // the cat gives up and wanders off after this many steps
const CAT_DISTRACTED = 0.3;            // chance each step that the cat sits still instead of chasing
const MOLE_STEPS = 12;                 // the mole wanders this many steps, then digs its way out
const SQUIRREL_HOPS = 10;              // the squirrel hops this many times, then scampers off

// A random entry point just outside one edge, heading straight in.
function edgeEntry() {
  const side = ['left', 'right', 'top', 'bottom'][Math.floor(Math.random() * 4)];
  const lane = Math.floor(Math.random() * (side === 'left' || side === 'right' ? ROWS : COLS));
  switch (side) {
    case 'left': return { c: -1, r: lane, dx: 1, dy: 0, side };
    case 'right': return { c: COLS, r: lane, dx: -1, dy: 0, side };
    case 'top': return { c: lane, r: -1, dx: 0, dy: 1, side };
    default: return { c: lane, r: ROWS, dx: 0, dy: -1, side };
  }
}

const straight = e => ({ c: e.c + e.dx, r: e.r + e.dy });

// Head for the nearest edge and keep going until off the board.
export function leave(e) {
  const exits = [
    { d: e.c + 1, dx: -1, dy: 0 }, { d: COLS - e.c, dx: 1, dy: 0 },
    { d: e.r + 1, dx: 0, dy: -1 }, { d: ROWS - e.r, dx: 0, dy: 1 },
  ].sort((a, b) => a.d - b.d);
  e.leaving = true;
  e.dx = exits[0].dx;
  e.dy = exits[0].dy;
}

export const TYPES = {
  // Walker: crosses the board in a straight line, then leaves.
  mower: {
    sprite: 'enemy_mower',
    unlockLevel: 1,
    pace: 1,
    hitText: 'Run over by the lawnmower!',
    spawn: edgeEntry,
    step: straight,
  },

  // Chaser: steps toward Pup one cell at a time, then wanders off.
  cat: {
    sprite: 'enemy_cat',
    unlockLevel: 3,
    pace: 1.6,
    leavesAfterHit: true,
    hitText: 'Swatted by the cat!',
    spawn: edgeEntry,
    step(e, pup) {
      if (!e.entered || e.leaving) return straight(e);
      e.steps = (e.steps ?? 0) + 1;
      if (e.steps > CAT_CHASE_STEPS) { leave(e); return straight(e); }
      if (Math.random() < CAT_DISTRACTED) return { c: e.c, r: e.r };   // stops to lick a paw
      const dc = pup.c - e.c, dr = pup.r - e.r;
      if (!dc && !dr) return { c: e.c, r: e.r };
      const horizontal = Math.abs(dc) > Math.abs(dr) || (Math.abs(dc) === Math.abs(dr) && Math.random() < 0.5);
      e.dx = horizontal ? Math.sign(dc) : 0;
      e.dy = horizontal ? 0 : Math.sign(dr);
      return straight(e);
    },
  },
};

  // Wanderer: moves at random and digs a new value into each empty cell it passes.
TYPES.mole = {
  sprite: 'enemy_mole',
  unlockLevel: 5,
  pace: 1.1,
  digs: true,
  hitText: 'Tripped over the mole!',
  spawn: edgeEntry,
  step(e) {
    if (!e.entered || e.leaving) return straight(e);
    e.steps = (e.steps ?? 0) + 1;
    if (e.steps > MOLE_STEPS) { leave(e); return straight(e); }
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => {
      const c = e.c + dx, r = e.r + dy;
      return c >= 0 && c < COLS && r >= 0 && r < ROWS;
    });
    // avoid turning straight back unless there is no other way
    const ahead = dirs.filter(([dx, dy]) => !(dx === -e.dx && dy === -e.dy));
    const pick = (ahead.length ? ahead : dirs)[Math.floor(Math.random() * (ahead.length || dirs.length))];
    [e.dx, e.dy] = pick;
    return straight(e);
  },
};

// Swapper: hops to a neighbouring cell (diagonals too), preferring cells that still hold a value,
// and swaps that value for a different one from the current rule.
TYPES.squirrel = {
  sprite: 'enemy_squirrel',
  unlockLevel: 7,
  pace: 0.9,
  swaps: true,
  hitText: 'Bonked by the squirrel!',
  spawn: edgeEntry,
  step(e, pup, isFull) {
    if (!e.entered || e.leaving) return straight(e);
    e.steps = (e.steps ?? 0) + 1;
    if (e.steps > SQUIRREL_HOPS) { leave(e); return straight(e); }
    const hops = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const c = e.c + dx, r = e.r + dy;
      if ((dx || dy) && c >= 0 && c < COLS && r >= 0 && r < ROWS) hops.push({ dx, dy, full: isFull(c, r) });
    }
    const full = hops.filter(h => h.full);
    const list = full.length ? full : hops;
    const pick = list[Math.floor(Math.random() * list.length)];
    e.dx = pick.dx;
    e.dy = pick.dy;
    return straight(e);
  },
};

export const onBoard = e => e.c >= 0 && e.c < COLS && e.r >= 0 && e.r < ROWS;

// Enemy types available at a level.
export const typesFor = level => Object.entries(TYPES).filter(([, t]) => level >= t.unlockLevel).map(([id]) => id);
