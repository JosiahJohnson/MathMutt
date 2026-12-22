// Loads question data (data/modes/*.json) and builds the 30 cells for a level.
export const COLS = 6;
export const ROWS = 5;
export const CELLS = COLS * ROWS;
export const MAX_LEVEL = 20;           // a run ends after this level; every mode's bands must reach it
export const MAX_CELL = 7;             // most characters a cell's text may have

// (dx, dy) of one step → 'left', 'right', 'up' or 'down'
export const dirOf = (dx, dy) => (dx > 0 ? 'right' : dx < 0 ? 'left' : dy > 0 ? 'down' : 'up');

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
    return { id: entry.id, kind: 'mixed', parts };
  }
  if (!cache.has(entry.id)) {
    const res = await fetch(`data/modes/${entry.file}`);
    if (!res.ok) throw new Error(`Could not load ${entry.file}`);
    cache.set(entry.id, await res.json());
  }
  return cache.get(entry.id);
}

export const rand = n => Math.floor(Math.random() * n);
export const pickOne = list => list[rand(list.length)];
const shuffle = a => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const fillIn = (template, vars) => template.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
export const bandFor = (data, level) =>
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
    const part = pickOne(choices);
    usedRules.lastMode = part.id;
    usedRules.parts ??= new Map();
    if (!usedRules.parts.has(part.id)) usedRules.parts.set(part.id, new Set());
    return buildLevel(part, level, usedRules.parts.get(part.id));
  }
  return data.kind === 'generated' ? generated(data, level, usedRules) : authored(data, level, usedRules);
}

// Every a+b and a−b a band allows that equals value: [{ text, value, op, regroup }]
function expressions(band, value) {
  const out = new Map();
  const lowest = digits => 10 ** (digits - 1), highest = digits => 10 ** digits - 1;
  const carries = (a, b) => { for (; a && b; a = Math.floor(a / 10), b = Math.floor(b / 10)) if (a % 10 + b % 10 > 9) return true; return false; };
  const put = (text, op, regroup) => out.set(text, { text, value, op, regroup });
  for (const [p, q] of band.add ?? []) for (let b = lowest(q); b <= highest(q); b++) {
    const a = value - b;
    if (a < lowest(p) || a > highest(p)) continue;
    put(`${a}+${b}`, '+', carries(a, b));
    put(`${b}+${a}`, '+', carries(a, b));
  }
  for (const [p, q] of band.sub ?? []) for (let b = lowest(q); b <= highest(q); b++) {
    const a = value + b;
    if (a < lowest(p) || a > Math.min(highest(p), band.maxMinuend ?? Infinity)) continue;
    put(`${a}−${b}`, '−', carries(value, b));      // a − b borrows exactly when value + b carries
  }
  return [...out.values()];
}

// n expressions, half additions and half subtractions as far as there are enough different ones
function mixOps(list, n) {
  const plus = list.filter(x => x.op === '+'), minus = list.filter(x => x.op === '−');
  let m = Math.min(Math.round(n / 2), minus.length);
  const p = Math.min(n - m, plus.length);
  m = Math.min(n - p, minus.length);
  const out = [...draw(plus, p), ...draw(minus, m)];
  return out.length < n ? [...out, ...draw(list, n - out.length)] : out;
}

export const generators = {
  // multiples and factors get their number (band.n) from the mode's pool schedule
  multiples(band) {
    // nothing on the board, right or wrong, is bigger than max: the times-th multiple (12 → 3, 6 … 36 for n = 3)
    const { n } = band;
    const max = band.times ? n * band.times : band.max;
    const good = [];
    // skipFirst: 2 leaves out n and 2n, the easiest ones
    for (let v = n * (1 + (band.skipFirst ?? 0)); v <= max; v += n) good.push(v);
    const bad = new Set();
    // near misses: one or two away from a multiple, and multiples of neighbouring numbers
    for (let g = n; g <= max; g += n) for (const d of [-2, -1, 1, 2]) {
      const v = g + d;
      if (v > 1 && v <= max && v % n !== 0) bad.add(v);
    }
    for (const m of [n - 1, n + 1]) if (m > 1) for (let v = m; v <= max; v += m) if (v % n !== 0) bad.add(v);
    if (!band.nearMiss) return { vars: { n }, good, bad: [...bad] };
    // nearMiss bands: most wrong cells are 1–3 away from a multiple; the rest anything else in range
    const near = [], far = [];
    for (let v = 2; v <= max; v++) {
      if (v % n === 0) continue;
      const off = Math.min(v % n, n - (v % n));
      (off <= 3 ? near : far).push(v);
    }
    const nearBag = near.filter(v => v >= good[0] - 3);    // close to the multiples actually on the board
    return { vars: { n }, good, bad: [...nearBag, ...nearBag, ...nearBag, ...far.filter((_, i) => i % 2 === 0)] };
  },

  factors(band) {
    const { n } = band;
    // only numbers up to maxCell go on the board: with maxCell 12, factors of 24 are 1, 2, 3, 4, 6, 8 and 12
    const cap = Math.min(band.maxCell ?? n, n);
    const good = [];
    for (let d = 1; d <= cap; d++) if (n % d === 0) good.push(d);
    const bad = new Set();
    // near misses: next to a factor, or multiples of a small factor that don't divide n
    for (const g of good) for (const d of [-1, 1, 2]) { const v = g + d; if (v > 1 && v < n && v <= cap && n % v) bad.add(v); }
    for (const f of [2, 3, 5]) for (let v = f; v < n && v <= cap; v += f) if (n % v) bad.add(v);
    return { vars: { n }, good, bad: [...bad] };
  },

  // Addition and subtraction expressions equal to a target. The band gives:
  // targets (a list) or range [lowest, highest]: a target from a range is never used twice in a run;
  // add, sub: the digit counts of the two numbers, e.g. [[2, 1]] for 14+3 or 3+14, and 17−3;
  // maxRegroup: most cells on the board that need carrying or borrowing;
  // halfPlain: nearly half the cells need no carrying or borrowing.
  addsub(band, last, history = []) {
    let targets = band.targets ?? Array.from({ length: band.range[1] - band.range[0] + 1 }, (_, i) => band.range[0] + i);
    targets = targets.filter(n => n !== last && !(band.range && history.includes(n)));
    const target = pickOne(targets);
    // wrong answers are near the target, or ten away for two-digit numbers and up (a forgotten carry or borrow)
    const offsets = band.targets && target < 10 ? [-3, -2, -1, 1, 2, 3] : [-10, -2, -1, 1, 2, 10];
    const good = expressions(band, target);
    const bad = offsets.filter(d => target + d > 0).flatMap(d => expressions(band, target + d));

    const k = correctCount(band.correct), w = CELLS - k;
    const easy = list => list.filter(x => !x.regroup), hard = list => list.filter(x => x.regroup);
    let cells, from = { good, bad };
    if (band.halfPlain) {
      const kEasy = Math.floor((k - 1) / 2), wEasy = Math.floor(w / 2);
      cells = { good: [...mixOps(easy(good), kEasy), ...mixOps(hard(good), k - kEasy)],
        bad: [...mixOps(easy(bad), wEasy), ...mixOps(hard(bad), w - wEasy)] };
    } else if (band.maxRegroup) {
      const total = band.maxRegroup - rand(3);
      const kHard = hard(good).length ? Math.round(total * k / CELLS) : 0;    // nothing that makes 99 needs a carry
      cells = { good: [...mixOps(hard(good), kHard), ...mixOps(easy(good), k - kHard)],
        bad: [...mixOps(hard(bad), total - kHard), ...mixOps(easy(bad), w - total + kHard)] };
      from = { good: easy(good), bad: easy(bad) };      // digs and swaps can't push the board over the limit
    } else cells = { good: mixOps(good, k), bad: mixOps(bad, w) };

    const value = new Map(bad.map(x => [x.text, x.value]));
    const texts = list => list.map(x => x.text);
    return { vars: { key: target, target }, good: texts(from.good), bad: texts(from.bad),
      cells: { good: texts(cells.good), bad: texts(cells.bad) }, why: t => `${t} = ${value.get(t)}, not ${target}` };
  },

  // Equivalent fractions: 2/3 = 4/6 = 10/15; wrong ones are classic slips
  fractions(band, last) {
    const choices = band.targets.filter(([p, q]) => `${p}/${q}` !== last);
    const [p, q] = pickOne(choices);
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
    const [p, q] = pickOne(choices);
    const v = p / q;
    const dec = x => String(Number(x.toFixed(6)));
    const pct = x => `${Number((x * 100).toFixed(4))}%`;
    const value = new Map();          // cell text -> its value, for the wrong-answer message
    const add = (list, t, x) => { if ([...t].length <= MAX_CELL && !value.has(t)) { value.set(t, x); list.push(t); } };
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
    const shown = pickOne(band.show);
    const target = { fraction: `${p}/${q}`, decimal: dec(v), percent: pct(v) }[shown];
    return { vars: { key: `${p}/${q}` }, good, bad: wrong, ruleText: `Equal to ${target}`,
      why: t => (t === dec(value.get(t)) ? `${t} is not ${dec(v)}` : `${t} = ${dec(value.get(t))}, not ${dec(v)}`) };
  },
};

export const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a));

function generated(data, level, usedRules) {
  const make = generators[data.id];
  if (!make) throw new Error(`No generator for mode "${data.id}"`);
  let band = bandFor(data, level);
  if (data.pool) {
    // the mode's schedule picks the number; the band only sets limits for this level
    usedRules.picks ??= [];
    const n = pickFromPool(data.pool, level, usedRules.picks, data.freshUntil);
    usedRules.picks.push(n);
    band = { ...band, n };
  }
  // usedRules.last keeps the previous level's rule so it is not repeated straight away
  usedRules.history ??= [];
  const { vars, good, bad, why, ruleText, cells } = make(band, usedRules.last, usedRules.history);
  usedRules.last = vars.key ?? Object.entries(vars).map(([k, v]) => k + v).join();
  usedRules.history.push(usedRules.last);
  const toPool = lists => ({
    correct: lists.good.map(v => ({ text: String(v), correct: true })),
    wrong: lists.bad.map(v => ({ text: String(v), correct: false, why: why ? why(v) : fillIn(data.whyWrong, { ...vars, cell: v }) })),
  });
  const pool = toPool({ good, bad });
  // a generator may choose the board's cells itself; otherwise they are drawn from the pool
  const chosen = cells && toPool(cells);
  return { rule: ruleText ?? fillIn(data.ruleText, vars), pool,
    cells: chosen ? shuffle([...chosen.correct, ...chosen.wrong]) : fromPool(pool, band.correct) };
}

function authored(data, level, usedRules) {
  const band = bandFor(data, level);
  let choices = band.rules.filter(r => !usedRules.has(r.id));
  if (!choices.length) choices = band.rules;
  const rule = pickOne(choices);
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

// The goblin's swap: a right answer becomes a different right answer and a wrong one a different wrong one,
// so the number of answers left to eat never changes. Returns null if there's nothing else of that kind.
export function swapCell(pool, old) {
  const list = (old.correct ? pool.correct : pool.wrong).filter(c => c.text !== old.text);
  return list.length ? { ...pickOne(list) } : null;
}

// The sasquatch's dig: a new cell that is right about 40% of the time.
export const digCell = pool => ({ ...pickOne(Math.random() < 0.4 ? pool.correct : pool.wrong) });
