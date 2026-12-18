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

// Mixed loads every other mode and picks one of them for each level.
export async function loadMode(entry, allEntries = []) {
  if (entry.mixed) {
    const parts = await Promise.all(allEntries.filter(m => m.file && !m.mixed).map(m => loadMode(m)));
    return { version: 1, id: entry.id, kind: 'mixed', parts };
  }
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

// 11–15 correct cells out of 30 (37–50%) unless the band sets "correct": [min, max].
const correctCount = (range = [11, 15]) => range[0] + rand(range[1] - range[0] + 1);

// A mode's "pool" lists when numbers join and leave the selection: [{ from: 5, add: [36], remove: [12] }, ...].
// Returns the numbers in play at a level.
export function poolAt(schedule, level) {
  const pool = new Set();
  for (const step of schedule) {
    if (step.from > level) break;
    for (const n of step.add ?? []) pool.add(n);
    for (const n of step.remove ?? []) pool.delete(n);
  }
  return [...pool];
}

// Picks the next number from the pool. history holds earlier picks, oldest first.
// Never the same as last level; before level `freshUntil` never a number already used;
// otherwise numbers never used are most likely, then ones not used in the past three levels.
export function pickFromPool(schedule, level, history, freshUntil = 0) {
  const pool = poolAt(schedule, level);
  const last = history[history.length - 1];
  let choices = pool.filter(n => n !== last);
  if (level <= freshUntil) {
    const fresh = choices.filter(n => !history.includes(n));
    if (fresh.length) choices = fresh;
  }
  if (!choices.length) choices = pool;
  const weight = n => {
    const ago = history.length - history.lastIndexOf(n);      // 1 = last level
    if (!history.includes(n)) return 6;
    return ago > 3 ? 3 : 1;
  };
  let r = Math.random() * choices.reduce((s, n) => s + weight(n), 0);
  for (const n of choices) if ((r -= weight(n)) < 0) return n;
  return choices[choices.length - 1];
}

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
// The pool holds every cell the rule can produce; the sasquatch digs new cells from it.
export function buildLevel(data, level, usedRules) {
  if (data.kind === 'mixed') {
    // a different mode from the last level; each mode keeps its own list of used rules
    const choices = data.parts.filter(p => p.id !== usedRules.lastMode);
    const part = choices[rand(choices.length)];
    usedRules.lastMode = part.id;
    usedRules.parts ??= new Map();
    if (!usedRules.parts.has(part.id)) usedRules.parts.set(part.id, new Set());
    return buildLevel(part, level, usedRules.parts.get(part.id));
  }
  return data.kind === 'generated' ? generated(data, level, usedRules) : authored(data, level, usedRules);
}

export const generators = {
  multiples(band, last) {
    const choices = band.n.length > 1 ? band.n.filter(n => `n${n}` !== last) : band.n;
    const n = choices[rand(choices.length)];
    // easy bands stick to the times table: multiples of 3 go up to 3 × 10 = 30, and nothing on the board is bigger
    const max = band.times ? n * band.times : band.max;
    const top = band.times || band.capWrong ? max : max + 2;
    const good = [];
    // skipFirst: 2 leaves out n and 2n, the easiest ones
    for (let v = n * (1 + (band.skipFirst ?? 0)); v <= max; v += n) good.push(v);
    const bad = new Set();
    // near misses: one or two away from a multiple, and multiples of neighbouring numbers
    for (let g = n; g <= max; g += n) for (const d of [-2, -1, 1, 2]) {
      const v = g + d;
      if (v > 1 && v <= top && v % n !== 0) bad.add(v);
    }
    for (const m of [n - 1, n + 1]) if (m > 1) for (let v = m; v <= max; v += m) if (v % n !== 0) bad.add(v);
    if (!band.nearMiss) return { vars: { n }, good, bad: [...bad] };
    // nearMiss bands: most wrong cells are 1–3 away from a multiple; the rest anything else in range
    const near = [], far = [];
    for (let v = 2; v <= top; v++) {
      if (v % n === 0) continue;
      const off = Math.min(v % n, n - (v % n));
      (off <= 3 ? near : far).push(v);
    }
    const nearBag = near.filter(v => v >= good[0] - 3);    // close to the multiples actually on the board
    return { vars: { n }, good, bad: [...nearBag, ...nearBag, ...nearBag, ...far.filter((_, i) => i % 2 === 0)] };
  },

  factors(band, last) {
    const choices = band.n.length > 1 ? band.n.filter(n => `n${n}` !== last) : band.n;
    const n = choices[rand(choices.length)];
    // easy bands only put numbers up to maxCell (10) on the board: factors of 24 are then 1, 2, 3, 4, 6 and 8
    const cap = Math.min(band.maxCell ?? n, n);
    const good = [];
    for (let d = 1; d <= cap; d++) if (n % d === 0) good.push(d);
    const bad = new Set();
    // near misses: next to a factor, or multiples of a small factor that don't divide n
    for (const g of good) for (const d of [-1, 1, 2]) { const v = g + d; if (v > 1 && v < n && v <= cap && n % v) bad.add(v); }
    for (const f of [2, 3, 5]) for (let v = f; v < n && v <= cap; v += f) if (n % v) bad.add(v);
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

  // Greater than / less than / between / at least / at most, with negatives in later bands
  inequality(band, last) {
    const fmt = v => (v < 0 ? `−${-v}` : String(v));
    const lo = band.neg ? -Math.floor(band.max / 2) : 0, hi = band.max;
    const kinds = band.kinds.filter(k => !String(last).startsWith(k)) ;
    const kind = (kinds.length ? kinds : band.kinds)[rand((kinds.length ? kinds : band.kinds).length)];
    const gap = kind === 'between' ? 10 + rand(Math.max(2, Math.floor((hi - lo) * 0.15))) : 0;
    const n = lo + 9 + rand(Math.max(1, hi - lo - 18 - gap));       // leave room on both sides
    const m = n + gap;                                             // upper end for "between"
    const test = { gt: v => v > n, lt: v => v < n, ge: v => v >= n, le: v => v <= n, between: v => v > n && v < m }[kind];
    const phrase = { gt: `greater than ${fmt(n)}`, lt: `less than ${fmt(n)}`, ge: `at least ${fmt(n)}`, le: `at most ${fmt(n)}`, between: `between ${fmt(n)} and ${fmt(m)}` }[kind];
    // values near the boundary make the best questions
    const w = Math.max(9, Math.floor((hi - lo) * 0.3));
    const good = [], bad = [];
    for (let v = Math.max(lo, n - w); v <= Math.min(hi, (kind === 'between' ? m : n) + w); v++) (test(v) ? good : bad).push(v);
    for (const edge of kind === 'between' ? [n, m] : [n]) if (!test(edge)) bad.push(edge, edge);   // the boundary itself, twice
    const ruleText = phrase[0].toUpperCase() + phrase.slice(1);
    return { vars: { key: kind + n }, good: good.map(fmt), bad: bad.map(fmt), ruleText,
      why: v => `${v} is not ${phrase}` };
  },

  // Equivalent fractions: 2/3 = 4/6 = 10/15; wrong ones are classic slips
  fractions(band, last) {
    const choices = band.targets.filter(([p, q]) => `${p}/${q}` !== last);
    const [p, q] = choices[rand(choices.length)];
    const good = [], bad = new Set();
    for (let k = 1; k <= 12 && k * q < 100; k++) {
      const a = k * p, b = k * q;
      good.push(`${a}/${b}`);
      for (const [x, y] of [[a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1], [b, a], [p + k, q + k], [a + k, b]]) {
        if (x > 0 && y > 1 && x * q !== y * p) bad.add(`${x}/${y}`);
      }
    }
    const wrong = [...bad].filter(t => t.length <= 5);
    const why = t => {
      const [x, y] = t.split('/').map(Number), g = gcd(x, y);
      const simple = y / g === 1 ? `${x / g}` : `${x / g}/${y / g}`;
      return g > 1 ? `${t} simplifies to ${simple}, not ${p}/${q}` : `${t} is already in lowest terms, so it is not ${p}/${q}`;
    };
    return { vars: { key: `${p}/${q}` }, good, bad: wrong, why, ruleText: `Equal to ${p}/${q}` };
  },

  // The same amount as a fraction, decimal or percent: 1/4 = 0.25 = 25%
  decimals(band, last) {
    const choices = band.targets.filter(([p, q]) => `${p}/${q}` !== last);
    const [p, q] = choices[rand(choices.length)];
    const v = p / q;
    const dec = x => String(Number(x.toFixed(6)));
    const pct = x => `${Number((x * 100).toFixed(4))}%`;
    const value = new Map();          // cell text -> its value, for the wrong-answer message
    const add = (list, t, x) => { if (t.length <= 7 && !value.has(t)) { value.set(t, x); list.push(t); } };
    const good = [], wrong = [];
    add(good, `${p}/${q}`, v); add(good, dec(v), v); add(good, pct(v), v);
    for (let k = 2; k * q < 100 && good.length < 10; k++) add(good, `${k * p}/${k * q}`, v);
    if (100 % q === 0) add(good, `${(100 / q) * p}/100`, v);       // the percent as a fraction
    const slips = [
      [dec(v * 10), v * 10], [dec(v / 10), v / 10], [pct(v / 10), v / 10], [pct(v * 10), v * 10],
      [`0.${q}`, Number(`0.${q}`)], [`${p}.${q}`, Number(`${p}.${q}`)], [`${q}/${p}`, q / p],
      [`${p + 1}/${q}`, (p + 1) / q], [`${p}/${q + 1}`, p / (q + 1)], [`${q}%`, q / 100], [`${p}${q}%`, Number(`${p}${q}`) / 100],
    ];
    for (const [t, x] of slips) if (Math.abs(x - v) > 1e-9) add(wrong, t, x);
    const shown = band.show[rand(band.show.length)];
    const target = { fraction: `${p}/${q}`, decimal: dec(v), percent: pct(v) }[shown];
    return { vars: { key: `${p}/${q}` }, good, bad: wrong, ruleText: `Equal to ${target}`,
      why: t => (t === dec(value.get(t)) ? `${t} is not ${dec(v)}` : `${t} = ${dec(value.get(t))}, not ${dec(v)}`) };
  },
};

const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a));

function generated(data, level, usedRules) {
  const make = generators[data.id];
  if (!make) throw new Error(`No generator for mode "${data.id}"`);
  let band = bandFor(data, level);
  if (data.pool) {
    // the mode's schedule picks the number; the band only sets limits for this level
    usedRules.picks ??= [];
    const n = pickFromPool(data.pool, level, usedRules.picks, data.freshUntil);
    usedRules.picks.push(n);
    band = { ...band, n: [n] };
  }
  // usedRules.last keeps the previous level's rule so it is not repeated straight away
  const { vars, good, bad, why, ruleText } = make(band, usedRules.last);
  usedRules.last = vars.key ?? Object.entries(vars).map(([k, v]) => k + v).join();
  const pool = {
    correct: good.map(v => ({ text: String(v), correct: true })),
    wrong: bad.map(v => ({ text: String(v), correct: false, why: why ? why(v) : fillIn(data.whyWrong, { ...vars, cell: v }) })),
  };
  return { rule: ruleText ?? fillIn(data.ruleText, vars), cells: fromPool(pool, band.correct), pool };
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

function fromPool(pool, range) {
  const k = correctCount(range);
  return shuffle([...draw(pool.correct, k), ...draw(pool.wrong, CELLS - k)].map(c => ({ ...c })));
}

// One new cell for the sasquatch or goblin: right about 40% of the time,
// and never the same text as `avoid` (so a swap always changes something).
// The goblin's swap: a right answer becomes a different right answer and a wrong one a different wrong one,
// so the number of answers left to eat never changes. Returns null if there's nothing else of that kind.
export function swapCell(pool, old) {
  const list = (old.correct ? pool.correct : pool.wrong).filter(c => c.text !== old.text);
  return list.length ? { ...list[rand(list.length)] } : null;
}

export function digCell(pool, avoid) {
  for (let tries = 0; tries < 10; tries++) {
    const list = Math.random() < 0.4 ? pool.correct : pool.wrong;
    const cell = list[rand(list.length)];
    if (cell.text !== avoid) return { ...cell };
  }
  const all = [...pool.correct, ...pool.wrong].filter(c => c.text !== avoid);
  return { ...all[rand(all.length)] };
}
