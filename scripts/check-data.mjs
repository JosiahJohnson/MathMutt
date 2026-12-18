// Checks every question file before a build: structure, cell length, counts and the maths.
// Run with: node scripts/check-data.mjs   (exits with code 1 on any error)
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generators, poolAt, CELLS } from '../src/rules.js';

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
// Generated modes with rule text: run each band's generator many times and test every cell
const num = t => Number(String(t).replace('−', '-'));
const valueOf = t => (t.endsWith('%') ? num(t.slice(0, -1)) / 100 : t.includes('/') ? num(t.split('/')[0]) / num(t.split('/')[1]) : num(t));
const close = (a, b) => Math.abs(a - b) < 1e-9;
function runGenerator(id, b, at, oracle, least = 8) {
  let last;
  for (let i = 0; i < 200; i++) {
    const g = generators[id](b, last);
    last = g.vars.key;
    if (g.good.length < least) return fail(at, `only ${g.good.length} correct values for "${g.ruleText}"`);
    if (new Set(g.bad).size < 6) return fail(at, `only ${new Set(g.bad).size} wrong values for "${g.ruleText}"`);
    for (const c of [...g.good, ...g.bad]) if ([...String(c)].length > 7) return fail(at, `"${c}" is longer than 7 characters`);
    for (const c of g.good) if (!oracle(g, c)) return fail(at, `"${c}" marked correct for "${g.ruleText}"`);
    for (const c of g.bad) if (oracle(g, c)) return fail(at, `"${c}" marked wrong for "${g.ruleText}"`);
    if (g.why) for (const c of g.bad) if (!g.why(c)) return fail(at, `no message for "${c}"`);
  }
}
const newGenerated = {
  inequality: (b, at) => runGenerator('inequality', b, at, (g, c) => {
    const ns = g.ruleText.match(/−?\d+/g).map(num), v = num(c), t = g.ruleText;
    if (t.startsWith('Greater')) return v > ns[0];
    if (t.startsWith('Less')) return v < ns[0];
    if (t.startsWith('At least')) return v >= ns[0];
    if (t.startsWith('At most')) return v <= ns[0];
    if (t.startsWith('Between')) return v > ns[0] && v < ns[1];
    throw new Error('unknown rule ' + t);
  }),
  fractions: (b, at) => {
    for (const [p, q] of b.targets) {
      let g = p, h = q; while (h) [g, h] = [h, g % h];
      if (g !== 1) fail(at, `${p}/${q} is not in lowest terms`);
    }
    runGenerator('fractions', b, at, (g, c) => close(valueOf(c), valueOf(g.vars.key)));
  },
  decimals: (b, at) => {
    for (const [, q] of b.targets) { let d = q; while (d % 2 === 0) d /= 2; while (d % 5 === 0) d /= 5; if (d !== 1) fail(at, `1/${q} does not end as a decimal`); }
    runGenerator('decimals', b, at, (g, c) => close(valueOf(c), valueOf(g.vars.key)), 6);
  },
};

for (const m of index.modes) {
  if (ids.has(m.id)) fail('index.json', `duplicate mode id ${m.id}`);
  ids.add(m.id);
  if (!m.file) continue;
  const data = readJson(m.file);
  const where = m.file;
  if (data.version !== 1) fail(where, 'version must be 1');
  if (data.id !== m.id) fail(where, `id "${data.id}" does not match index "${m.id}"`);
  // bands must cover levels 1–20 without gaps
  let next = 1;
  for (const b of data.bands) {
    if (b.levels[0] !== next) fail(where, `bands leave a gap before level ${b.levels[0]}`);
    next = b.levels[1] + 1;
  }
  if (next !== 21) fail(where, 'bands must end at level 20');

  if (data.kind === 'generated' && data.pool) {
    // scheduled modes: check every number in play at every level against that level's band
    let from = 0;
    for (const step of data.pool) {
      if (!(step.from > from)) fail(where, `pool steps must be in level order (step at ${step.from})`);
      from = step.from;
    }
    for (let level = 1; level <= 20; level++) {
      const b = data.bands.find(x => level >= x.levels[0] && level <= x.levels[1]);
      const ns = poolAt(data.pool, level);
      const at = `${where} level ${level}`;
      if (ns.length < 2) fail(at, `only ${ns.length} number(s) in the pool, so a repeat can't be avoided`);
      if (b.correct && !(b.correct[0] >= 1 && b.correct[1] >= b.correct[0] && b.correct[1] < CELLS)) fail(at, 'bad "correct" range');
      for (const n of ns) {
        const g = generators[data.id]({ ...b, n: [n] });
        if (g.good.length < 4) fail(at, `${n} gives only ${g.good.length} correct values`);
        if (new Set(g.bad).size < 4) fail(at, `${n} gives only ${new Set(g.bad).size} wrong values`);
        for (const v of g.good) if (v <= 0 || (data.id === 'multiples' ? v % n : n % v)) fail(at, `${v} marked correct for ${n}`);
        for (const v of g.bad) if (v <= 0 || !(data.id === 'multiples' ? v % n : n % v)) fail(at, `${v} marked wrong for ${n}`);
        for (const v of [...g.good, ...g.bad]) if (String(v).length > 7) fail(at, `"${v}" is too long for a cell`);
      }
    }
    continue;
  }

  if (data.kind === 'generated') {
    for (const b of data.bands) {
      const at = `${where} band ${b.levels}`;
      if (data.id === 'multiples') {
        if (!b.n?.length) fail(at, 'no n values');
        if (b.times) { if (b.times < 4) fail(at, 'times must be at least 4'); }
        else for (const n of b.n) if (b.max / n < 4) fail(at, `n=${n} has too few multiples up to ${b.max}`);
      } else if (data.id === 'factors') {
        if (!b.n?.length) fail(at, 'no n values');
        for (const n of b.n) {
          let k = 0;
          const cap = b.maxCell ?? n;
          for (let d = 1; d <= Math.min(n, cap); d++) if (n % d === 0) k++;
          if (k < (b.maxCell ? 5 : 6)) fail(at, `${n} has only ${k} factors${b.maxCell ? ` up to ${cap}` : ''}`);
        }
      } else if (data.id === 'primes') {
        if (!(b.max >= 20)) fail(at, 'max must be at least 20');
      } else if (newGenerated[data.id]) {
        newGenerated[data.id](b, at);
      } else fail(at, `no generator check for mode "${data.id}"`);
      const biggest = Math.max(b.max ?? 0, ...(b.n ?? [0]).map(n => n * (b.times ?? 1)));
      if (String(biggest + 2).length > 7) fail(at, 'numbers too long for a cell');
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
    for (const c of cells) if ([...c].length > 7) fail(at, `"${c}" is longer than 7 characters`);
    // equals: each cell is arithmetic that must (or must not) give the target
    if (data.id === 'equals') {
      const { target } = r.vars;
      for (const c of r.correct) {
        try { const v = evaluate(c, {}); if (v !== target) fail(at, `correct cell "${c}" = ${v}, not ${target}`); }
        catch (e) { fail(at, `cannot read "${c}": ${e.message}`); }
      }
      for (const w of r.wrong) {
        try {
          const v = evaluate(w.cell, {});
          if (v === target) fail(at, `wrong cell "${w.cell}" actually equals ${target}`);
          if (w.value !== undefined && w.value !== v) fail(at, `wrong cell "${w.cell}" says value ${w.value}, but it is ${v}`);
        } catch (e) { fail(at, `cannot read "${w.cell}": ${e.message}`); }
      }
    }
    // solve: each cell is an equation; correct ones hold at x = target, wrong ones at x = value instead
    if (data.id === 'solve') {
      const holds = (eq, x) => {
        const [lhs, rhs, extra] = eq.split('=');
        if (rhs === undefined || extra !== undefined) throw new Error('needs exactly one =');
        return evaluate(lhs, { x }) === evaluate(rhs, { x });
      };
      for (const c of r.correct) {
        try { if (!holds(c, r.vars.x)) fail(at, `correct cell "${c}" is not solved by x = ${r.vars.x}`); }
        catch (e) { fail(at, `cannot read "${c}": ${e.message}`); }
      }
      for (const w of r.wrong) {
        try {
          if (holds(w.cell, r.vars.x)) fail(at, `wrong cell "${w.cell}" is actually solved by x = ${r.vars.x}`);
          if (w.value !== undefined && !holds(w.cell, w.value)) fail(at, `wrong cell "${w.cell}" is not solved by its value x = ${w.value}`);
        } catch (e) { fail(at, `cannot read "${w.cell}": ${e.message}`); }
      }
    }
    const tryAll = (list, test) => {
      for (const c of list) { try { test(c); } catch (e) { fail(at, `cannot read "${c}": ${e.message}`); } }
    };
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
    if (data.id === 'evaluate') {
      const { target, ...vars } = r.vars;
      for (const c of r.correct) {
        try { const v = evaluate(c, vars); if (v !== target) fail(at, `correct cell "${c}" = ${v}, not ${target}`); }
        catch (e) { fail(at, `cannot read "${c}": ${e.message}`); }
      }
      for (const w of r.wrong) {
        try {
          const v = evaluate(w.cell, vars);
          if (v === target) fail(at, `wrong cell "${w.cell}" actually equals ${target}`);
          if (w.value !== undefined && w.value !== v) fail(at, `wrong cell "${w.cell}" says value ${w.value}, but it is ${v}`);
        } catch (e) { fail(at, `cannot read "${w.cell}": ${e.message}`); }
      }
    }
  }
}

if (errors.length) {
  console.error(`check-data: ${errors.length} problem(s)\n` + errors.map(e => `  - ${e}`).join('\n'));
  process.exit(1);
}
console.log('check-data: all question files OK');
