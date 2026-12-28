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
// The entry that covers a level in a list of { levels: [first, last], ... }
export const blockFor = (blocks, level) =>
  blocks.find(b => level >= b.levels[0] && level <= b.levels[1]) ?? blocks[blocks.length - 1];

// 11–15 correct cells out of 30 (37–50%) unless the band sets "correct": [min, max].
const correctCount = (range = [11, 15]) => range[0] + rand(range[1] - range[0] + 1);

// A mode's "picks" list the numbers each block of levels chooses from: [{ levels: [1, 3], numbers: [12, 18, 20] }, ...].
// No number comes up twice in a block (unless it has fewer numbers than levels) or on two levels in a row.
// A block marked "unused" also leaves out every number used earlier in the run.
// history holds the run's earlier picks: [{ level, n }, ...], oldest first.
export function pickNumber(picks, level, history) {
  const block = blockFor(picks, level);
  const last = history[history.length - 1]?.n;
  const used = new Set(history.filter(h => block.unused || h.level >= block.levels[0]).map(h => h.n));
  const others = block.numbers.filter(n => n !== last);
  const fresh = others.filter(n => !used.has(n));
  return pickOne([fresh, others, block.numbers].find(list => list.length));
}

// Takes n items from a list, using every item once before any repeats and taking turns between kinds.
function draw(list, n, kindOf = () => '') {
  const out = [];
  let bags = [];
  while (list.length && out.length < n) {
    if (!bags.length) bags = shuffle([...new Set(list.map(kindOf))]).map(k => shuffle(list.filter(x => kindOf(x) === k)));
    for (const bag of bags) if (out.length < n) out.push(bag.pop());
    bags = bags.filter(bag => bag.length);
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

// Every expression a band allows that equals value: [{ text, value }]. add, sub, mul and div give the digit counts
// of the two numbers, e.g. [[2, 1]] for 14+3 or 3+14, 17−3, 12×2 or 2×12, and 28÷2.
function expressions(band, value) {
  const out = new Map();
  const lowest = digits => 10 ** (digits - 1), highest = digits => 10 ** digits - 1;
  const put = (a, op, b) => out.set(`${a}${op}${b}`, { text: `${a}${op}${b}`, value });
  // first(b) is the number that goes with b to make the value
  const each = (sizes, first, max, use) => {
    for (const [p, q] of sizes ?? []) for (let b = lowest(q); b <= highest(q); b++) {
      const a = first(b);
      if (Number.isInteger(a) && a >= lowest(p) && a <= Math.min(highest(p), max ?? Infinity)) use(a, b);
    }
  };
  each(band.add, b => value - b, null, (a, b) => { put(a, '+', b); put(b, '+', a); });
  each(band.sub, b => value + b, band.maxMinuend, (a, b) => put(a, '−', b));
  each(band.mul, b => value / b, null, (a, b) => { put(a, '×', b); put(b, '×', a); });
  each(band.div, b => value * b, band.maxDividend, (a, b) => put(a, '÷', b));
  return [...out.values()];
}

export const generators = {
  // multiples, factors and equals get their number (band.n) from the mode's picks
  multiples(band) {
    // nothing on the board, right or wrong, is bigger than max: the times-th multiple (12 → 3, 6 … 36 for n = 3)
    const { n } = band;
    const max = n * band.times;
    const good = [];
    for (let v = n; v <= max; v += n) good.push(v);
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
    return { vars: { n }, good, bad: [...near, ...near, ...near, ...far.filter((_, i) => i % 2 === 0)] };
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

  // Every number up to max, prime or not
  primes(band) {
    const factorOf = v => { for (let d = 2; d * d <= v; d++) if (v % d === 0) return d; return null; };
    const good = [], bad = [];
    for (let v = 1; v <= band.max; v++) (v > 1 && !factorOf(v) ? good : bad).push(v);
    // odd non-primes (9, 15, 21 …) look prime, so they come up twice as often
    const tricky = bad.filter(v => v > 1 && v % 2 === 1);
    const why = v => (v === 1 ? '1 is not prime: a prime has exactly two factors'
      : `${v} = ${factorOf(v)} × ${v / factorOf(v)}, so it is not prime`);
    return { vars: {}, good, bad: [...bad, ...tricky], why };
  },

  // Expressions equal to n, in the operations and number sizes the band allows
  equals(band) {
    const { n } = band;
    // wrong answers are near n, or ten away once numbers have two digits (a forgotten carry or borrow)
    const offsets = n <= 10 ? [-3, -2, -1, 1, 2, 3] : [-10, -2, -1, 1, 2, 10];
    const good = expressions(band, n);
    const bad = offsets.filter(d => n + d > 0).flatMap(d => expressions(band, n + d));
    const value = new Map(bad.map(x => [x.text, x.value]));
    return { vars: { n }, good: good.map(x => x.text), bad: bad.map(x => x.text),
      kindOf: cell => cell.text.match(/[+−×÷]/)[0], why: t => `${t} = ${value.get(t)}, not ${n}` };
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
  let band = blockFor(data.bands, level);
  if (data.picks) {
    // the mode's picks give the number; the band only sets limits for this level
    usedRules.picks ??= [];
    const n = pickNumber(data.picks, level, usedRules.picks);
    usedRules.picks.push({ level, n });
    band = { ...band, n };
  }
  // usedRules.last keeps the previous target of modes without picks, so it is not repeated straight away.
  // kindOf, if the generator gives one, sorts cells into kinds for the board to mix evenly.
  const { vars, good, bad, why, ruleText, kindOf } = make(band, usedRules.last);
  usedRules.last = vars.key;
  const pool = {
    correct: good.map(v => ({ text: String(v), correct: true })),
    wrong: bad.map(v => ({ text: String(v), correct: false, why: why ? why(v) : fillIn(data.whyWrong, { ...vars, cell: v }) })),
  };
  return { rule: ruleText ?? fillIn(data.ruleText, vars), pool, cells: fromPool(pool, band.correct, kindOf) };
}

function authored(data, level, usedRules) {
  const band = blockFor(data.bands, level);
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

function fromPool(pool, range, kindOf) {
  const k = correctCount(range);
  return shuffle([...draw(pool.correct, k, kindOf), ...draw(pool.wrong, CELLS - k, kindOf)].map(c => ({ ...c })));
}

// The goblin's swap: a right answer becomes a different right answer and a wrong one a different wrong one,
// so the number of answers left to eat never changes. Returns null if there's nothing else of that kind.
export function swapCell(pool, old) {
  const list = (old.correct ? pool.correct : pool.wrong).filter(c => c.text !== old.text);
  return list.length ? { ...pickOne(list) } : null;
}

// The sasquatch's dig: a new cell that is right about 40% of the time.
export const digCell = pool => ({ ...pickOne(Math.random() < 0.4 ? pool.correct : pool.wrong) });
