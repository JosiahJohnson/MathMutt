// Enemy types, how many appear per level, and how fast they move.
import { COLS, ROWS } from './rules.js';

// Which enemies can be on the board at a level (issue #1). Each entry holds from its level until the next one.
// max: enemies at once. caps: most of each type at once (a type that isn't listed hasn't arrived yet).
// oneOf: these types share a single place, so only one of them can be on the board at a time.
const WAVES = [
  { from: 1, max: 1, caps: { robot: 1 } },
  { from: 3, max: 1, caps: { robot: 1, wolf: 1 } },
  { from: 5, max: 2, caps: { robot: 2, wolf: 1 } },
  { from: 8, max: 2, caps: { robot: 2, wolf: 1, sasquatch: 1 } },
  { from: 13, max: 2, caps: { robot: 2, wolf: 1, sasquatch: 1, goblin: 1 }, oneOf: ['wolf', 'sasquatch', 'goblin'] },
  { from: 16, max: 3, caps: { robot: 2, wolf: 2, sasquatch: 1, goblin: 1 } },
  { from: 21, max: 4, caps: { robot: 3, wolf: 2, sasquatch: 1, goblin: 1 } },    // to the last level
];
const waveFor = level => WAVES.findLast(w => level >= w.from) ?? WAVES[0];

export const maxEnemies = level => waveFor(level).max;

// Types that may join the enemies already on the board (a list of their types) at this level.
export function spawnableTypes(level, current) {
  const { max, caps, oneOf } = waveFor(level);
  if (current.length >= max) return [];
  const count = t => current.filter(c => c === t).length;
  const sharedTaken = oneOf ? current.some(c => oneOf.includes(c)) : false;
  return Object.keys(caps).filter(t => count(t) < caps[t] && !(sharedTaken && oneOf.includes(t)));
}

// Step interval shrinks from 1.2 s at level 1 to 0.5 s at level 20, then stays there to the last level.
export const stepMs = level => Math.round(1200 - (Math.min(level, 20) - 1) * (700 / 19));

export const WARN_MS = 1000;           // red flash before an enemy enters
export const FIRST_SPAWN_MS = 2000;    // quiet time at the start of a level
export const spawnGapMs = () => 1500 + Math.random() * 2000;

const WOLF_CHASE_STEPS = 10;           // the wolf gives up and wanders off after this many steps
const WOLF_DISTRACTED = 0.15;          // chance each step that the wolf stops to sniff instead of chasing
const SASQUATCH_STEPS = 12;            // the sasquatch wanders this many steps, then leaves
const SASQUATCH_DIGS = 2;              // most cells he digs into per visit; after that he just wanders
const SASQUATCH_DIG_CHANCE = 0.5;      // chance he stops to dig on each empty cell he lands on
const GOBLIN_HOPS = 10;                // the goblin hops this many times, then sneaks off
const GOBLIN_SWAP_CHANCE = 0.5;        // chance he stops to swap on each cell with a value he lands on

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
  // Walker: the wind-up robot marches straight across the board, then leaves.
  robot: {
    sprite: 'enemy_robot_right',
    // one picture per direction of travel (no flipping)
    sprites: { right: 'enemy_robot_right', left: 'enemy_robot_left', down: 'enemy_robot_down', up: 'enemy_robot_up' },
    big: true,           // 1.5-cell frame, but the robot itself is drawn smaller than one cell
    unlockLevel: 1,
    pace: 1,
    hitText: 'Bumped by the robot!',
    spawn: edgeEntry,
    step: straight,
  },

  // Chaser: the wolf steps toward Pup one cell at a time, then wanders off.
  wolf: {
    sprite: 'enemy_wolf_right',
    // one picture per direction; the back view is 1.5 cells tall
    sprites: { right: 'enemy_wolf_right', left: 'enemy_wolf_left', down: 'enemy_wolf_down', up: 'enemy_wolf_up' },
    tall: ['up'],
    unlockLevel: 3,
    pace: 1.2,           // steps a little slower than the robot
    leavesAfterHit: true,
    hitText: 'Nipped by the wolf!',
    spawn: edgeEntry,
    step(e, pup) {
      if (!e.entered || e.leaving) return straight(e);
      e.steps = (e.steps ?? 0) + 1;
      if (e.steps > WOLF_CHASE_STEPS) { leave(e); return straight(e); }
      if (Math.random() < WOLF_DISTRACTED) return { c: e.c, r: e.r };   // stops to sniff the air
      const dc = pup.c - e.c, dr = pup.r - e.r;
      if (!dc && !dr) return { c: e.c, r: e.r };
      const horizontal = Math.abs(dc) > Math.abs(dr) || (Math.abs(dc) === Math.abs(dr) && Math.random() < 0.5);
      e.dx = horizontal ? Math.sign(dc) : 0;
      e.dy = horizontal ? 0 : Math.sign(dr);
      return straight(e);
    },
  },
};

  // Wanderer: the sasquatch moves at random and digs a new value into each empty cell it passes.
TYPES.sasquatch = {
  sprite: 'enemy_sasquatch_down',
  sprites: { right: 'enemy_sasquatch_right', left: 'enemy_sasquatch_left', down: 'enemy_sasquatch_down', up: 'enemy_sasquatch_up' },
  big: true,             // every view is 1.5 cells square: a little taller than a cell, feet on the cell
  // on an empty cell he stands still for a moment, then shows one dig picture; the new value appears halfway through it.
  // null = keep the current picture. He doesn't move until the dig is over.
  digFrames: [[null, 400], ['enemy_sasquatch_dig1', 700]],
  digsAtEnd: true,
  digAt: 400 + 350,      // ms after he stops: the value appears halfway through the dig picture
  maxDigs: SASQUATCH_DIGS,
  digChance: SASQUATCH_DIG_CHANCE,
  unlockLevel: 8,
  pace: 1.1,
  digs: true,
  hitText: 'Grabbed by the sasquatch!',
  spawn: edgeEntry,
  step(e) {
    if (!e.entered || e.leaving) return straight(e);
    e.steps = (e.steps ?? 0) + 1;
    if (e.steps > SASQUATCH_STEPS) { leave(e); return straight(e); }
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

// Swapper: the goblin hops to a neighbouring cell (diagonals too), preferring cells that still hold a value,
// and swaps that value for a different one from the current rule, stuffing the old one in its sack.
TYPES.goblin = {
  sprite: 'enemy_goblin_down',
  sprites: { right: 'enemy_goblin_right', left: 'enemy_goblin_left', down: 'enemy_goblin_down', up: 'enemy_goblin_up' },
  big: true,             // 1.5-cell frame, but the goblin itself is drawn smaller than one cell
  // on a cell with a value he stands still for a moment, then holds up the stolen value over his sack;
  // the new value appears halfway through that picture. null = keep the current picture. He doesn't move meanwhile.
  digFrames: [[null, 400], ['enemy_goblin_swap', 700]],
  swapsAtEnd: true,
  swapAt: 400 + 350,     // ms after he stops: the value changes halfway through the swap picture
  swapChance: GOBLIN_SWAP_CHANCE,
  frameClass: '',        // the swap picture fits the normal 1.5-cell frame
  unlockLevel: 13,
  pace: 0.9,
  swaps: true,
  hitText: 'Tripped by the goblin!',
  spawn: edgeEntry,
  step(e, pup, isFull) {
    if (!e.entered || e.leaving) return straight(e);
    e.steps = (e.steps ?? 0) + 1;
    if (e.steps > GOBLIN_HOPS) { leave(e); return straight(e); }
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
