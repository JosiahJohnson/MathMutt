// Local leaderboards: one top-10 list and one hi score per mode, saved on this device.
// Later this module can gain an online backend (Talo) behind the same functions.
import { load, save } from './storage.js';

const SIZE = 10;

export function getBoard(mode) {
  return load(`lb.${mode}`, []);
}

export function qualifies(mode, score) {
  if (score <= 0) return false;
  const board = getBoard(mode);
  return board.length < SIZE || score > board[board.length - 1].score;
}

// Adds an entry and returns its id if it made the top 10, otherwise null.
export function addScore(mode, { name, score, level }) {
  const entry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name, score, level,
    date: new Date().toLocaleDateString(),
  };
  const board = [...getBoard(mode), entry].sort((a, b) => b.score - a.score).slice(0, SIZE);
  save(`lb.${mode}`, board);
  return board.some(e => e.id === entry.id) ? entry.id : null;
}

export function getHi(mode) {
  return load(`hi.${mode}`, 0);
}

export function setHi(mode, score) {
  if (score > getHi(mode)) save(`hi.${mode}`, score);
}
