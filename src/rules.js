// Loads question data (data/modes/*.json) and builds the 30 cells for a level.
export const COLS = 6;
export const ROWS = 5;
export const CELLS = COLS * ROWS;
export const MAX_LEVEL = 20;           // a run ends after this level; every mode's bands must reach it
export const MAX_CELL = 7;             // most characters on one line of a cell

// A cell's text as one line, or two split before the operator if it is long: −16+(−12) → −16 and +(−12)
export const cellLines = text => (text.length >= MAX_CELL ? text.match(/^(−?\d+)([+−×÷].+)$/)?.slice(1) : null) ?? [text];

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
    // a different mode from the last level; each mode keeps its own list of used targets
    const choices = data.parts.filter(p => p.id !== usedRules.lastMode);
    const part = pickOne(choices);
    usedRules.lastMode = part.id;
    usedRules.parts ??= new Map();
    if (!usedRules.parts.has(part.id)) usedRules.parts.set(part.id, {});
    return buildLevel(part, level, usedRules.parts.get(part.id));
  }
  return generated(data, level, usedRules);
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
  // every mode here but primes gets its number or target (band.n) from the mode's picks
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

  // Two integers, positive or negative, that make n. The band gives the operations, and the largest size of number
  // (maxDiv is for division, if it differs).
  integers(band) {
    const { n } = band;
    const show = v => (v < 0 ? `−${-v}` : String(v));
    const write = (a, op, b) => `${show(a)}${op}${b < 0 ? `(${show(b)})` : b}`;
    // the number that goes before b to make v
    const first = { '+': (v, b) => v - b, '−': (v, b) => v + b, '×': (v, b) => v / b, '÷': (v, b) => v * b };
    const making = v => [...band.ops].flatMap(op => {
      const max = op === '÷' ? band.maxDiv ?? band.max : band.max, out = [];
      for (let b = -max; b <= max; b++) {
        const a = first[op](v, b);
        if (Number.isInteger(a) && Math.abs(a) <= max && (b || op !== '÷')) out.push({ a, op, b, v });
      }
      return out;
    });
    const good = making(n);
    // wrong answers are near n, have the wrong sign, or make n if you miss the second number's minus sign
    const bad = [-2, -1, 1, 2, -2 * n].flatMap(d => making(n + d));
    for (const { a, op, b } of good) if (b > 0 && '+−'.includes(op)) bad.push({ a, op, b: -b, v: op === '+' ? a - b : a + b });
    const value = new Map(bad.map(x => [write(x.a, x.op, x.b), x.v]));
    return { vars: { n: show(n) }, good: good.map(x => write(x.a, x.op, x.b)), bad: [...value.keys()],
      kindOf: cell => cell.text.match(/\d([+−×÷])/)[1], why: t => `${t} = ${show(value.get(t))}, not ${show(n)}` };
  },

  // The same amount as a fraction, decimal or percent: 1/4 = 3/12 = 0.25 = 25%. The target (n) is a fraction or
  // decimal. The band gives the largest denominator for each target, and turns on decimals, percents and
  // improper fractions (wrong answers only).
  fracdec(band) {
    const target = band.n, maxDen = band.maxDen[target];
    const lowestTerms = (x, y) => { const g = gcd(x, y); return [x / g, y / g]; };
    const [p, q] = target.includes('/') ? target.split('/').map(Number) : lowestTerms(Math.round(target * 1000), 1000);
    const v = p / q;
    const dec = x => String(Number(x.toFixed(6)));
    const pct = x => `${Number((x * 100).toFixed(4))}%`;
    const good = [], bad = new Set();

    for (let k = 1; k * q <= maxDen; k++) {
      const a = k * p, b = k * q;
      good.push(`${a}/${b}`);
      // classic slips: one part off by one, or adding instead of multiplying
      const slips = [[a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1], [p + k, q + k], [a + k, b], [a - k, b]];
      if (band.improper) slips.push([b, a], [b + 1, b]);
      for (const [x, y] of slips) {
        if (x > 0 && y > 1 && y <= maxDen && (x < y || (band.improper && x > y)) && x * q !== y * p) bad.add(`${x}/${y}`);
      }
    }

    // decimals and percents: digits borrowed from the fraction, a misplaced point, and common values near the target
    const common = [0.1, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 0.75, 0.8, 0.9, ...(q === 8 ? [0.125, 0.375, 0.625, 0.875] : [])];
    const near = common.sort((a, b) => Math.abs(a - v) - Math.abs(b - v)).slice(0, 9);
    const wrong = [Number(`0.${q}`), Number(`0.${p}${q}`), v / 10, ...near]
      .filter(x => dec(x).length <= 6 && Math.abs(x - v) >= 0.02);      // nothing that could pass for a rounded 1/3 or 1/12
    const exact = Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-9;     // 1/3 and 1/12 never end as decimals
    if (band.decimals) {
      if (exact) good.push(dec(v), ...(dec(v).length === 3 ? [`${dec(v)}0`] : []));      // 0.5 and 0.50
      for (const x of wrong) bad.add(dec(x));
    }
    if (band.percents) {
      if (exact) good.push(pct(v));
      for (const x of wrong) bad.add(pct(x));
      if (exact) bad.add(`${dec(v)}%`);                                 // 0.4% for 0.4
    }

    const shown = target.includes('/') ? target : `${p}/${q} (${target})`;
    const why = t => {
      const fraction = t.includes('/');
      const [x, y] = fraction ? t.split('/').map(Number) : [Math.round(parseFloat(t) * 1e6), t.endsWith('%') ? 1e8 : 1e6];
      const [a, b] = lowestTerms(x, y);
      if (fraction && b === y) return `${t} is already in lowest terms, so it is not ${shown}`;
      return `${t} ${fraction ? 'simplifies to' : '='} ${b === 1 ? a : `${a}/${b}`}, not ${shown}`;
    };
    const kindOf = cell => (cell.text.includes('/') ? 'fraction' : cell.text.endsWith('%') ? 'percent' : 'decimal');
    return { vars: { n: target }, good, bad: [...bad], why, kindOf };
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
  // kindOf, if the generator gives one, sorts cells into kinds for the board to mix evenly.
  const { vars, good, bad, why, kindOf } = make(band);
  const pool = {
    correct: good.map(v => ({ text: String(v), correct: true })),
    wrong: bad.map(v => ({ text: String(v), correct: false, why: why ? why(v) : fillIn(data.whyWrong, { ...vars, cell: v }) })),
  };
  return { rule: fillIn(data.ruleText, vars), pool, cells: fromPool(pool, band.correct, kindOf) };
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
