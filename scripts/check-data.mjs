// Checks every question file before a build: structure, cell length, counts and the maths.
// Run with: node scripts/check-data.mjs   (exits with code 1 on any error)
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generators, buildLevel, pickNumber, blockFor, gcd, CELLS, MAX_LEVEL, MAX_CELL } from '../src/rules.js';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'modes');
const errors = [];
const fail = (where, msg) => errors.push(`${where}: ${msg}`);
const readJson = f => JSON.parse(readFileSync(join(dir, f), 'utf8'));

// ---- tiny expression evaluator: numbers, x, + − × ÷, ( ), ², ³, implicit multiplication ----
function evaluate(src, vars) {
  const s = src.replace(/−/g, '-').replace(/×/g, '*').replace(/÷/g, '/');
  let i = 0;
  const peek = () => s[i];
  function expr() {
    let v = term();
    while (peek() === '+' || peek() === '-') { const op = s[i++]; const t = term(); v = op === '+' ? v + t : v - t; }
    return v;
  }
  function term() {
    let v = power();
    for (;;) {
      const c = peek();
      if (c === '*' || c === '/') { i++; const p = power(); v = c === '*' ? v * p : v / p; }
      else if (c && /[0-9a-z(]/i.test(c)) v *= power();          // implicit: 3x, 2(x+1)
      else return v;
    }
  }
  function power() {
    let v = atom();
    while (peek() === '²' || peek() === '³') v = v ** (s[i++] === '²' ? 2 : 3);
    return v;
  }
  function atom() {
    const c = peek();
    if (c === '-') { i++; return -power(); }           // −x² means −(x²)
    if (c === '(') { i++; const v = expr(); if (s[i++] !== ')') throw new Error('missing )'); return v; }
    if (/[0-9]/.test(c)) { let n = ''; while (/[0-9.]/.test(peek() ?? '')) n += s[i++]; return Number(n); }
    if (/[a-z]/i.test(c)) { i++; if (!(c in vars)) throw new Error(`unknown variable ${c}`); return vars[c]; }
    throw new Error(`unexpected "${c ?? 'end'}"`);
  }
  const v = expr();
  if (i !== s.length) throw new Error(`unexpected "${s[i]}"`);
  return v;
}

// ---- checks ----
const index = readJson('index.json');
if (index.version !== 1) fail('index.json', 'version must be 1');
const ids = new Set();
const tooLong = c => [...String(c)].length > MAX_CELL;
// Generated modes without picks: a check for each band
const bandChecks = {
  primes: (b, at) => {
    const isPrime = v => Array.from({ length: v }, (_, i) => i + 1).filter(d => v % d === 0).length === 2;
    const g = generators.primes(b);
    for (let v = 1; v <= b.max; v++) {
      if (g.good.includes(v) !== isPrime(v)) fail(at, `${v} should ${isPrime(v) ? '' : 'not '}be marked prime`);
      if (g.bad.includes(v) === isPrime(v)) fail(at, `${v} should ${isPrime(v) ? 'not ' : ''}be marked wrong`);
    }
    if ([...g.good, ...g.bad].some(v => v < 1 || v > b.max)) fail(at, `numbers must be 1 to ${b.max}`);
    if (g.good.length < 4) fail(at, `only ${g.good.length} primes`);
    for (const v of g.bad) {
      const [, x, y] = g.why(v).match(/= (\d+) × (\d+),/) ?? [];
      if (v !== 1 && !(x > 1 && y > 1 && x * y === v)) fail(at, `bad message for ${v}: ${g.why(v)}`);
    }
  },
};

// Blocks of levels must cover every level, 1 to MAX_LEVEL, without gaps
function checkLevels(blocks, name, where) {
  let next = 1;
  for (const b of blocks) {
    if (b.levels[0] !== next) fail(where, `${name} leave a gap before level ${b.levels[0]}`);
    next = b.levels[1] + 1;
  }
  if (next !== MAX_LEVEL + 1) fail(where, `${name} must end at level ${MAX_LEVEL}`);
}

// Modes with picks: plays whole runs of choices, looking for repeats
function checkPicks(data, where) {
  checkLevels(data.picks, 'picks', where);
  for (let run = 0; run < 500; run++) {
    const history = [];
    for (let level = 1; level <= MAX_LEVEL; level++) history.push({ level, n: pickNumber(data.picks, level, history) });
    for (const p of data.picks) {
      const [a, b] = p.levels, chosen = history.slice(a - 1, b).map(h => h.n), at = `${where} levels ${a}-${b}`;
      if (chosen.some(n => !p.numbers.includes(n))) return fail(at, `chose ${chosen}`);
      if (new Set(chosen).size !== Math.min(chosen.length, p.numbers.length)) return fail(at, `${chosen} repeats too soon`);
      if (p.unused && history.slice(0, a - 1).some(h => chosen.includes(h.n))) return fail(at, `${chosen} was used earlier`);
    }
    const twice = history.find((h, i) => i && h.n === history[i - 1].n);
    if (twice) return fail(`${where} level ${twice.level}`, `${twice.n} comes up twice in a row`);
  }
}

// Fractions & Decimals: builds boards for every target at every level and checks each cell against the level's limits
function checkFracdec(data) {
  const num = t => (t.includes('/') ? t.split('/')[0] / t.split('/')[1] : t.endsWith('%') ? t.slice(0, -1) / 100 : Number(t));
  for (let level = 1; level <= MAX_LEVEL; level++) for (const n of blockFor(data.picks, level).numbers) {
    const b = blockFor(data.bands, level), at = `${data.id} level ${level}, target ${n}`;
    if (!b.maxDen[n]) { fail(at, 'no largest denominator'); continue; }
    const only = { ...data, picks: [{ levels: [1, MAX_LEVEL], numbers: [n] }] };
    for (let run = 0; run < 10; run++) {
      const lv = buildLevel(only, level, new Set());
      if (lv.rule !== `Equal to ${n}`) return fail(at, `rule is "${lv.rule}"`);
      const pool = run ? [] : [...lv.pool.correct, ...lv.pool.wrong];
      for (const c of [...lv.cells, ...pool]) {
        const t = c.text, v = num(t);
        if (!/^([1-9]\d*\/[1-9]\d*|0\.\d+%?|[1-9]\d*(\.\d+)?%)$/.test(t)) return fail(at, `cannot read "${t}"`);
        if (t.includes('/')) {
          const [x, y] = t.split('/').map(Number);
          if (y > b.maxDen[n]) return fail(at, `"${t}" has a denominator above ${b.maxDen[n]}`);
          if (x >= y && !b.improper) return fail(at, `"${t}" is improper`);
        } else if (t.endsWith('%') ? !b.percents : !b.decimals) return fail(at, `"${t}" is not allowed yet`);
        if ((Math.abs(v - num(n)) < 1e-9) !== c.correct) return fail(at, `"${t}" marked ${c.correct ? 'correct' : 'wrong'}`);
        if (!c.correct) {
          // a message that gives another form of the value must give the right one
          const [, same] = c.why.match(/(?:simplifies to|=) (\d+(?:\/\d+)?),/) ?? [];
          if (same ? Math.abs(num(same) - v) > 1e-9 : !c.why.includes('already in lowest terms') || gcd(...t.split('/').map(Number)) !== 1) return fail(at, `bad message for "${t}": ${c.why}`);
        }
        if (tooLong(t)) return fail(at, `"${t}" is longer than ${MAX_CELL} characters`);
      }
      const right = lv.cells.filter(c => c.correct).length;
      if (lv.cells.length !== CELLS || right < b.correct[0] || right > b.correct[1]) return fail(at, `${right} correct of ${lv.cells.length} cells`);
      if (lv.pool.correct.length < 5 || lv.pool.wrong.length < 6) return fail(at, `only ${lv.pool.correct.length} correct and ${lv.pool.wrong.length} wrong cells`);
    }
  }
}

// Equals: builds boards for every number at every level and checks each cell against the level's limits
function checkEquals(data) {
  const digits = n => String(n).length;
  const OPS = { '+': ['add', (a, b) => a + b], '−': ['sub', (a, b) => a - b], '×': ['mul', (a, b) => a * b], '÷': ['div', (a, b) => a / b] };
  for (let level = 1; level <= MAX_LEVEL; level++) for (const n of blockFor(data.picks, level).numbers) {
    const b = blockFor(data.bands, level), at = `${data.id} level ${level}, target ${n}`;
    const only = { ...data, picks: [{ levels: [1, MAX_LEVEL], numbers: [n] }] };
    for (let run = 0; run < 10; run++) {
      const lv = buildLevel(only, level, new Set());
      if (lv.rule !== `Equals ${n}`) return fail(at, `rule is "${lv.rule}"`);
      // the pool is the same every run; only the board's cells change
      const pool = run ? [] : [...lv.pool.correct, ...lv.pool.wrong];
      for (const c of [...lv.cells, ...pool]) {
        const [, x, op, y] = c.text.match(/^([1-9]\d*)([+−×÷])([1-9]\d*)$/) ?? [];
        if (!op) return fail(at, `cannot read "${c.text}"`);
        const [key, work] = OPS[op], v = work(Number(x), Number(y));
        const swaps = op === '+' || op === '×';
        const fits = (b[key] ?? []).some(([p, q]) => (digits(x) === p && digits(y) === q) || (swaps && digits(x) === q && digits(y) === p));
        if (!fits) return fail(at, `"${c.text}" has the wrong operation or size of numbers`);
        if (op === '−' && x > (b.maxMinuend ?? Infinity)) return fail(at, `"${c.text}" starts above ${b.maxMinuend}`);
        if (op === '÷' && x > (b.maxDividend ?? Infinity)) return fail(at, `"${c.text}" starts above ${b.maxDividend}`);
        if (!Number.isInteger(v) || v <= 0) return fail(at, `"${c.text}" is not a positive whole number`);
        if ((v === n) !== c.correct) return fail(at, `"${c.text}" marked ${c.correct ? 'correct' : 'wrong'}`);
        if (!c.correct && c.why !== `${c.text} = ${v}, not ${n}`) return fail(at, `bad message for "${c.text}": ${c.why}`);
        if (tooLong(c.text)) return fail(at, `"${c.text}" is longer than ${MAX_CELL} characters`);
      }
      const right = lv.cells.filter(c => c.correct).length;
      if (lv.cells.length !== CELLS || right < b.correct[0] || right > b.correct[1]) return fail(at, `${right} correct of ${lv.cells.length} cells`);
      if (lv.pool.correct.length < 6) return fail(at, `only ${lv.pool.correct.length} different correct cells`);
    }
  }
}

for (const m of index.modes) {
  if (ids.has(m.id)) fail('index.json', `duplicate mode id ${m.id}`);
  ids.add(m.id);
  if (!m.file) continue;
  const data = readJson(m.file);
  const where = m.file;
  if (data.version !== 1) fail(where, 'version must be 1');
  if (data.id !== m.id) fail(where, `id "${data.id}" does not match index "${m.id}"`);
  checkLevels(data.bands, 'bands', where);

  if (data.picks) {
    checkPicks(data, where);
    if (data.id === 'equals') { checkEquals(data); continue; }
    if (data.id === 'fracdec') { checkFracdec(data); continue; }
    // multiples and factors: check every number in play at every level against that level's band
    for (let level = 1; level <= MAX_LEVEL; level++) {
      const b = blockFor(data.bands, level);
      const ns = blockFor(data.picks, level).numbers;
      const at = `${where} level ${level}`;
      if (b.correct && !(b.correct[0] >= 1 && b.correct[1] >= b.correct[0] && b.correct[1] < CELLS)) fail(at, 'bad "correct" range');
      for (const n of ns) {
        const g = generators[data.id]({ ...b, n });
        if (g.good.length < 4) fail(at, `${n} gives only ${g.good.length} correct values`);
        if (new Set(g.bad).size < 4) fail(at, `${n} gives only ${new Set(g.bad).size} wrong values`);
        for (const v of g.good) if (v <= 0 || (data.id === 'multiples' ? v % n : n % v)) fail(at, `${v} marked correct for ${n}`);
        for (const v of g.bad) if (v <= 0 || !(data.id === 'multiples' ? v % n : n % v)) fail(at, `${v} marked wrong for ${n}`);
        for (const v of [...g.good, ...g.bad]) if (tooLong(v)) fail(at, `"${v}" is too long for a cell`);
      }
    }
    continue;
  }

  if (data.kind === 'generated') {
    for (const b of data.bands) {
      const at = `${where} band ${b.levels}`;
      if (bandChecks[data.id]) bandChecks[data.id](b, at);
      else fail(at, `no generator check for mode "${data.id}"`);
    }
    continue;
  }

  const ruleIds = new Set();
    // equivalent: every correct cell matches the expression at several x; wrong cells differ somewhere
  const XS = [-3, -1, 0, 1, 2, 5];
  const sameAs = (a, b) => XS.every(x => evaluate(a, { x }) === evaluate(b, { x }));
  // degree by finite differences: the n-th difference of a degree-n polynomial is constant and non-zero
  const degreeOf = c => {
    let ys = [0, 1, 2, 3, 4, 5, 6].map(x => evaluate(c, { x }));
    for (let d = 0; d <= 5; d++) {
      if (ys.every(y => y === ys[0])) return ys[0] === 0 && d === 0 ? -1 : d;
      ys = ys.slice(1).map((y, i) => y - ys[i]);
    }
    return 99;
  };
  for (const b of data.bands) for (const r of b.rules) {
    const at = `${where} ${r.id}`;
    if (ruleIds.has(r.id)) fail(at, 'duplicate rule id');
    ruleIds.add(r.id);
    if (r.correct.length < 8) fail(at, `only ${r.correct.length} correct cells (need 8)`);
    if (r.wrong.length < 10) fail(at, `only ${r.wrong.length} wrong cells (need 10)`);
    const cells = [...r.correct, ...r.wrong.map(w => w.cell)];
    for (const c of cells) if (tooLong(c)) fail(at, `"${c}" is longer than ${MAX_CELL} characters`);
    // runs a test on each cell (text, or a wrong-cell object), reporting cells the evaluator can't read
    const tryAll = (list, test) => {
      for (const c of list) { try { test(c); } catch (e) { fail(at, `cannot read "${c.cell ?? c}": ${e.message}`); } }
    };
    // evaluate: each cell must (or must not) give the target with the rule's variables (such as x) filled in
    if (data.id === 'evaluate') {
      const { target, ...vars } = r.vars;
      tryAll(r.correct, c => { const v = evaluate(c, vars); if (v !== target) fail(at, `correct cell "${c}" = ${v}, not ${target}`); });
      tryAll(r.wrong, w => {
        const v = evaluate(w.cell, vars);
        if (v === target) fail(at, `wrong cell "${w.cell}" actually equals ${target}`);
        if (w.value !== undefined && w.value !== v) fail(at, `wrong cell "${w.cell}" says value ${w.value}, but it is ${v}`);
      });
    }
    // solve: each cell is an equation; correct ones hold at x = target, wrong ones at x = value instead
    if (data.id === 'solve') {
      const holds = (eq, x) => {
        const [lhs, rhs, extra] = eq.split('=');
        if (rhs === undefined || extra !== undefined) throw new Error('needs exactly one =');
        return evaluate(lhs, { x }) === evaluate(rhs, { x });
      };
      tryAll(r.correct, c => { if (!holds(c, r.vars.x)) fail(at, `correct cell "${c}" is not solved by x = ${r.vars.x}`); });
      tryAll(r.wrong, w => {
        if (holds(w.cell, r.vars.x)) fail(at, `wrong cell "${w.cell}" is actually solved by x = ${r.vars.x}`);
        if (w.value !== undefined && !holds(w.cell, w.value)) fail(at, `wrong cell "${w.cell}" is not solved by its value x = ${w.value}`);
      });
    }
    if (data.id === 'equivalent') {
      tryAll(r.correct, c => { if (!sameAs(c, r.vars.expr)) fail(at, `correct cell "${c}" is not the same as ${r.vars.expr}`); });
      tryAll(r.wrong.map(w => w.cell), c => { if (sameAs(c, r.vars.expr)) fail(at, `wrong cell "${c}" is actually the same as ${r.vars.expr}`); });
    }
    if (data.id === 'degree') {
      tryAll(r.correct, c => { const d = degreeOf(c); if (d !== r.vars.target) fail(at, `correct cell "${c}" has degree ${d}`); });
      tryAll(r.wrong, w => { const d = degreeOf(w.cell); if (d === r.vars.target || d !== w.value) fail(at, `wrong cell "${w.cell}" has degree ${d}, file says ${w.value}`); });
    }
    if (data.id === 'roots') {
      const x = r.vars.x;
      tryAll(r.correct, c => { if (evaluate(c, { x }) !== 0) fail(at, `correct cell "${c}" is not 0 at x = ${x}`); });
      tryAll(r.wrong, w => { const v = evaluate(w.cell, { x }); if (v === 0 || v !== w.value) fail(at, `wrong cell "${w.cell}" = ${v} at x = ${x}`); });
    }
  }
}

if (errors.length) {
  console.error(`check-data: ${errors.length} problem(s)\n` + errors.map(e => `  - ${e}`).join('\n'));
  process.exit(1);
}
console.log('check-data: all question files OK');
