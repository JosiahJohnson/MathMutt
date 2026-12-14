// Loads question data (data/modes/*.json) and builds the 30 cells for a level.
export const COLS = 6;
export const ROWS = 5;
export const CELLS = COLS * ROWS;

const cache = new Map();

export async function loadIndex() {
  const res = await fetch('data/modes/index.json');
  if (!res.ok) throw new Error('Could not load the mode list');
  return res.json();
}

export async function loadMode(entry) {
  if (!cache.has(entry.id)) {
    const res = await fetch(`data/modes/${entry.file}`);
    if (!res.ok) throw new Error(`Could not load ${entry.file}`);
    cache.set(entry.id, await res.json());
  }
  return cache.get(entry.id);
}

const rand = n => Math.floor(Math.random() * n);
const shuffle = a => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const fillIn = (template, vars) => template.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
const bandFor = (data, level) =>
  data.bands.find(b => level >= b.levels[0] && level <= b.levels[1]) ?? data.bands[data.bands.length - 1];

// 11–15 correct cells out of 30 (37–50%).
const correctCount = () => 11 + rand(5);

// Takes n items from a list, using every item once before any repeats.
function draw(list, n) {
  const out = [];
  let bag = [];
  while (out.length < n) {
    if (!bag.length) bag = shuffle([...list]);
    out.push(bag.pop());
  }
  return out;
}

// level -> { rule, cells: [{ text, correct, why }], pool: { correct: [...], wrong: [...] } }
// The pool holds every cell the rule can produce; the mole digs new cells from it.
export function buildLevel(data, level, usedRules) {
  return data.kind === 'generated' ? generated(data, level, usedRules) : authored(data, level, usedRules);
}

const generators = {
  multiples(band, last) {
    const choices = band.n.length > 1 ? band.n.filter(n => `n${n}` !== last) : band.n;
    const n = choices[rand(choices.length)];
    const good = [];
    for (let v = n; v <= band.max; v += n) good.push(v);
    const bad = new Set();
    // near misses: one or two away from a multiple, and multiples of neighbouring numbers
    for (const g of good) for (const d of [-2, -1, 1, 2]) {
      const v = g + d;
      if (v > 1 && v <= band.max + 2 && v % n !== 0) bad.add(v);
    }
    for (const m of [n - 1, n + 1]) if (m > 1) for (let v = m; v <= band.max; v += m) if (v % n !== 0) bad.add(v);
    return { vars: { n }, good, bad: [...bad] };
  },

  factors(band, last) {
    const choices = band.n.length > 1 ? band.n.filter(n => `n${n}` !== last) : band.n;
    const n = choices[rand(choices.length)];
    const good = [];
    for (let d = 1; d <= n; d++) if (n % d === 0) good.push(d);
    const bad = new Set();
    // near misses: next to a factor, or multiples of a small factor that don't divide n
    for (const g of good) for (const d of [-1, 1, 2]) { const v = g + d; if (v > 1 && v < n && n % v) bad.add(v); }
    for (const f of [2, 3, 5]) for (let v = f; v < n; v += f) if (n % v) bad.add(v);
    return { vars: { n }, good, bad: [...bad] };
  },

  primes(band, last) {
    const isPrime = v => { if (v < 2) return false; for (let d = 2; d * d <= v; d++) if (v % d === 0) return false; return true; };
    const good = [], bad = [];
    for (let v = 1; v <= band.max; v++) (isPrime(v) ? good : bad).push(v);
    // mostly odd non-primes (9, 15, 21 …): they look prime; a few evens and 1
    const tricky = bad.filter(v => v % 2 === 1 || v === 2);
    const evens = bad.filter(v => v % 2 === 0);
    const wrong = [...tricky, ...tricky, ...evens.filter((_, i) => i % 3 === 0)];
    const why = v => {
      if (v === 1) return '1 is not prime: a prime has exactly two factors';
      for (let d = 2; d * d <= v; d++) if (v % d === 0) return `${v} = ${d} × ${v / d}, so it is not prime`;
      return `${v} is not prime`;
    };
    return { vars: { max: band.max }, good, bad: wrong, why };
  },
};

function generated(data, level, usedRules) {
  const make = generators[data.id];
  if (!make) throw new Error(`No generator for mode "${data.id}"`);
  // usedRules.last keeps the previous level's rule so it is not repeated straight away
  const { vars, good, bad, why } = make(bandFor(data, level), usedRules.last);
  usedRules.last = Object.entries(vars).map(([k, v]) => k + v).join();
  const pool = {
    correct: good.map(v => ({ text: String(v), correct: true })),
    wrong: bad.map(v => ({ text: String(v), correct: false, why: why ? why(v) : fillIn(data.whyWrong, { ...vars, cell: v }) })),
  };
  return { rule: fillIn(data.ruleText, vars), cells: fromPool(pool), pool };
}

function authored(data, level, usedRules) {
  const band = bandFor(data, level);
  let choices = band.rules.filter(r => !usedRules.has(r.id));
  if (!choices.length) choices = band.rules;
  const rule = choices[rand(choices.length)];
  usedRules.add(rule.id);
  const pool = {
    correct: rule.correct.map(text => ({ text, correct: true })),
    wrong: rule.wrong.map(w => ({
      text: w.cell,
      correct: false,
      why: w.why ?? fillIn(data.whyWrong, { ...rule.vars, cell: w.cell, value: w.value }),
    })),
  };
  return { rule: rule.text, cells: fromPool(pool), pool };
}

function fromPool(pool) {
  const k = correctCount();
  return shuffle([...draw(pool.correct, k), ...draw(pool.wrong, CELLS - k)].map(c => ({ ...c })));
}

// One new cell for the mole or squirrel: right about 40% of the time,
// and never the same text as `avoid` (so a swap always changes something).
export function digCell(pool, avoid) {
  for (let tries = 0; tries < 10; tries++) {
    const list = Math.random() < 0.4 ? pool.correct : pool.wrong;
    const cell = list[rand(list.length)];
    if (cell.text !== avoid) return { ...cell };
  }
  const all = [...pool.correct, ...pool.wrong].filter(c => c.text !== avoid);
  return { ...all[rand(all.length)] };
}
