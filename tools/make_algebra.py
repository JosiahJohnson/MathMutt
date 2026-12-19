# Dev helper: builds equivalent.json, degree.json and roots.json with verified answers.
# Polynomials are kept as {power: coefficient}; every cell is checked by evaluating it.
import json, random, re, itertools

rnd = random.Random(2026)
MINUS = '−'
SUP = {2: '²', 3: '³'}
LEVELS = [[1, 4], [5, 8], [9, 12], [13, 16], [17, 25]]


def ev(s, x):
    """Evaluate a cell such as 3(x+2), x²−4x or (x−3)² at x."""
    e = s.replace(MINUS, '-').replace('²', '**2').replace('³', '**3')
    e = re.sub(r'(\d)(x|\()', r'\1*\2', e)
    e = re.sub(r'(x|\))(\d|x|\()', r'\1*\2', e)
    e = re.sub(r'(x|\))(\d|x|\()', r'\1*\2', e)
    return eval(e, {}, {'x': x})


XS = [-3, -1, 0, 2, 5]
num = lambda v: f'{MINUS}{-v}' if v < 0 else str(v)
same = lambda a, b: all(ev(a, x) == ev(b, x) for x in XS)


def term(c, k, first):
    if c == 0:
        return ''
    sign = (MINUS if c < 0 else '') if first else (MINUS if c < 0 else '+')
    a = abs(c)
    if k == 0:
        body = str(a)
    else:
        body = ('' if a == 1 else str(a)) + 'x' + SUP.get(k, '')
    return sign + body


def fmt(terms):
    """terms: list of (coef, power) in display order."""
    out, first = '', True
    for c, k in terms:
        t = term(c, k, first)
        if t:
            out += t
            first = False
    return out or '0'


def poly_terms(p):
    return [(c, k) for k, c in sorted(p.items(), reverse=True) if c]


def degree_of(p):
    ks = [k for k, c in p.items() if c]
    return max(ks) if ks else 0


def variants(p, limit=40):
    """Ways to write the same polynomial: reorder terms, split a term in two, x+x for 2x.
    Splitting the number (4x+5+7) is kept to a few, so most cells are about the x terms."""
    base = poly_terms(p)
    out = set()
    for perm in itertools.permutations(base):
        out.add(fmt(perm))
    split_x, split_n = set(), set()
    for i, (c, k) in enumerate(base):
        out_ = split_n if k == 0 else split_x
        if abs(c) >= 2:
            for u in range(1, abs(c)):
                v = abs(c) - u
                sgn = 1 if c > 0 else -1
                parts = base[:i] + [(sgn * u, k), (sgn * v, k)] + base[i + 1:]
                for perm in itertools.permutations(parts):
                    out_.add(fmt(perm))
    short = lambda xs: [v for v in xs if len([*v]) <= 7]
    return short(out) + pick(short(split_x), 6) + pick(short(split_n - split_x), 3)


def pick(lst, n):
    lst = list(dict.fromkeys(lst))
    rnd.shuffle(lst)
    lst.sort(key=len)          # prefer shorter cells, then mix again
    lst = lst[:max(n, 12)]
    rnd.shuffle(lst)
    return lst[:n]


# ---------------------------------------------------------------- equivalent expressions
def eq_family(band):
    """Returns (rule text shown, polynomial, extra correct forms, slip forms)."""
    while True:
        if band == 0:
            a, b = rnd.randint(2, 5), rnd.randint(1, 6)
            return f'{a}(x+{b})', {1: a, 0: a * b}, [f'{a}({b}+x)'], [f'{a}x+{b}', f'x+{a * b}', f'{a}x+{a + b}', f'{b}x+{a}', f'{a + b}x', f'{a}x{MINUS}{a * b}']
        if band == 1:
            if rnd.random() < 0.5:
                a, b = rnd.randint(2, 5), rnd.randint(1, 6)
                return f'{a}(x{MINUS}{b})', {1: a, 0: -a * b}, [], [f'{a}x{MINUS}{b}', f'{a}x+{a * b}', f'x{MINUS}{a * b}', f'{a}x{MINUS}{a + b}']
            c, d = rnd.randint(2, 6), rnd.randint(2, 6)
            return f'{c}x+{d}x', {1: c + d}, [], [f'{c + d}x²', f'{c * d}x', f'{c + d}', f'{c + d}+x', f'{c}x²+{d}']
        if band == 2:
            if rnd.random() < 0.5:
                b = rnd.randint(1, 7)
                return f'x(x+{b})', {2: 1, 1: b}, [f'x({b}+x)'], [f'x²+{b}', f'2x+{b}', f'x+{b}x', f'x²+{b}x²', f'{b}x²+x']
            a, b, c = rnd.randint(2, 4), rnd.randint(1, 5), rnd.randint(1, 6)
            return f'{a}(x+{b})+{c}', {1: a, 0: a * b + c}, [], [f'{a}x+{b + c}', f'{a}x+{a * (b + c)}', f'x+{a * b + c}']
        if band == 3:
            if rnd.random() < 0.5:
                a, b, c = rnd.randint(2, 4), rnd.randint(2, 3), rnd.randint(1, 5)
                return f'{a}({b}x+{c})', {1: a * b, 0: a * c}, [], [f'{a * b}x+{c}', f'{b}x+{a * c}', f'{a + b}x+{a * c}', f'{a * b}x+{a + c}']
            b = rnd.randint(1, 7)
            return f'x(x{MINUS}{b})', {2: 1, 1: -b}, [], [f'x²{MINUS}{b}', f'2x{MINUS}{b}', f'x²+{b}x', f'x{MINUS}{b}x']
        # band 4: harder mixes
        if rnd.random() < 0.5:
            b, c = rnd.randint(1, 5), rnd.randint(1, 6)
            if len(f'x(x+{b})+{c}') <= 9:
                return f'x(x+{b})+{c}', {2: 1, 1: b, 0: c}, [], [f'x²+{b + c}', f'x²+{b}+{c}x', f'2x+{b + c}']
        a, b, c = rnd.randint(2, 4), rnd.randint(2, 3), rnd.randint(1, 4)
        return f'{a}({b}x{MINUS}{c})', {1: a * b, 0: -a * c}, [], [f'{a * b}x{MINUS}{c}', f'{a * b}x+{a * c}', f'{b}x{MINUS}{a * c}']


def make_equivalent():
    bands, n = [], 0
    for bi, levels in enumerate(LEVELS):
        rules, seen, tries = [], set(), 0
        while len(rules) < 9:
            tries += 1
            if tries > 4000:
                raise SystemExit(f'equivalent band {levels}: only {len(rules)} rules')
            text, p, extra, slips = eq_family(bi)
            if text in seen:
                continue
            ref = fmt(poly_terms(p))
            good = [c for c in variants(p) + extra if same(c, text)]
            # more slips: nudge one coefficient of the true polynomial
            for k in list(p) + [0]:
                for d in (-2, -1, 1, 2):
                    q = dict(p); q[k] = q.get(k, 0) + d
                    slips.append(fmt(poly_terms(q)))
            bad = [c for c in dict.fromkeys(slips) if len([*c]) <= 7 and not same(c, text)]
            if len(good) < 8 or len(bad) < 10:
                continue
            seen.add(text); n += 1
            wrong = []
            for c in pick(bad, 14):
                x = next(x for x in (1, 2, 3, 0, -1) if ev(c, x) != ev(text, x))
                wrong.append({'cell': c, 'why': f'Try x = {num(x)}: {c} = {num(ev(c, x))}, but {text} = {num(ev(text, x))}'})
            rules.append({'id': f'eqv-{n:03d}', 'text': f'Same as {text}', 'vars': {'expr': text},
                          'correct': pick(good, 12), 'wrong': wrong})
        bands.append({'levels': levels, 'rules': rules})
    return {'version': 1, 'id': 'equivalent', 'kind': 'authored', 'whyWrong': '{cell} is not the same as {expr}', 'bands': bands}


# ---------------------------------------------------------------- polynomial degree
def rand_poly(maxdeg, nterms, cmax):
    ks = rnd.sample(range(0, maxdeg + 1), min(nterms, maxdeg + 1))
    return {k: rnd.choice([1, 1, 2, 3, 4, 5, -1, -2][: cmax + 3]) for k in ks}


def show_poly(p, shuffle):
    t = poly_terms(p)
    if shuffle:
        rnd.shuffle(t)
    return fmt(t)


def make_degree():
    plan = [  # degrees used as rules, highest power, terms per cell, shuffled order, cancellation tricks
        ([1, 2], 2, 2, False, False),
        ([0, 1, 2], 2, 2, True, False),
        ([1, 2, 3], 3, 3, True, False),
        ([0, 1, 2, 3], 3, 3, True, False),
        ([0, 1, 2, 3], 3, 3, True, True),
    ]
    bands, n = [], 0
    for levels, (degs, maxdeg, nterms, shuffle, tricks) in zip(LEVELS, plan):
        pool = {}
        for _ in range(6000):
            p = rand_poly(maxdeg, rnd.randint(1, nterms), 2)
            s = show_poly(p, shuffle)
            if len([*s]) <= 7:
                pool.setdefault(s, degree_of(p))
        for c in range(2, 10):                      # plain numbers are degree 0
            pool.setdefault(str(c), 0)
        if tricks:                                   # terms that cancel: 2x+5−2x is degree 0
            for a in range(1, 4):
                for c in range(1, 9):
                    pool.setdefault(f'{a if a > 1 else ""}x+{c}{MINUS}{a if a > 1 else ""}x', 0)
                    pool.setdefault(f'x²+{c}x{MINUS}x²', 1)
                    pool.setdefault(f'x³+x²{MINUS}x³', 2)
        pool = {s: d for s, d in pool.items() if len([*s]) <= 7}
        rules = []
        for i in range(9):
            d = degs[i % len(degs)]
            good = [s for s, dd in pool.items() if dd == d]
            bad = [s for s, dd in pool.items() if dd != d]
            n += 1
            ws = pick(bad, 14)
            rules.append({'id': f'deg-{n:03d}', 'text': f'Degree {d}', 'vars': {'target': d},
                          'correct': pick(good, 12), 'wrong': [{'cell': s, 'value': pool[s]} for s in ws]})
        bands.append({'levels': levels, 'rules': rules})
    return {'version': 1, 'id': 'degree', 'kind': 'authored', 'whyWrong': '{cell} has degree {value}, not {target}', 'bands': bands}


# ---------------------------------------------------------------- roots
def lin(k, r):
    """k(x − r) expanded: kx − kr."""
    return fmt([(k, 1), (-k * r, 0)])


def make_roots():
    plan = [(1, 9, False), (1, 9, True), (-5, 6, True), (-7, 7, True), (-9, 9, True)]
    bands, n = [], 0
    for levels, (rlo, rhi, quads) in zip(LEVELS, plan):
        rules, used, tries = [], set(), 0
        while len(rules) < 9:
            tries += 1
            if tries > 4000:
                raise SystemExit(f'roots band {levels}: only {len(rules)} rules')
            r = rnd.randint(rlo, rhi)
            if r == 0 or r in used:
                continue
            good = set()
            for k in (1, 2, 3, 4, 5):
                good.add(lin(k, r)); good.add(lin(-k, r))
            rs = f'x{MINUS}{r}' if r > 0 else f'x+{-r}'
            good |= {f'x({rs})', f'({rs})²', fmt([(1, 2), (-r, 1)]), fmt([(-r, 1), (1, 2)])}
            if quads:
                for s in range(-6, 8):
                    good.add(fmt([(1, 2), (-(r + s), 1), (r * s, 0)]))
                if r * r <= 81:
                    good.add(fmt([(1, 2), (-r * r, 0)]))
            good = [g for g in good if len([*g]) <= 7 and ev(g, r) == 0]
            bad = set()
            for g in good:
                for d in (-1, 1, 2):
                    bad.add(lin(1, r + d)); bad.add(lin(2, r + d))
                    bad.add(fmt([(1, 2), (-(r + d) * (r + d), 0)]))
            bad.add(f'x+{r}' if r > 0 else f'x{MINUS}{-r}')
            bad.add(fmt([(1, 2), (r * r, 0)]))
            for s in range(-4, 6):
                for d in (-1, 1):
                    bad.add(fmt([(1, 2), (-(r + s), 1), (r * s + d, 0)]))
            bad = [b for b in bad if len([*b]) <= 7 and ev(b, r) != 0]
            if len(good) < 8 or len(bad) < 10:
                continue
            used.add(r); n += 1
            shown = f'{MINUS}{-r}' if r < 0 else str(r)
            ws = pick(bad, 14)
            rules.append({'id': f'root-{n:03d}', 'text': f'Has a root at x = {shown}', 'vars': {'x': r},
                          'correct': pick(good, 12), 'wrong': [{'cell': b, 'value': ev(b, r), 'why': f'At x = {shown}, {b} = {num(ev(b, r))}, not 0'} for b in ws]})
        bands.append({'levels': levels, 'rules': rules})
    return {'version': 1, 'id': 'roots', 'kind': 'authored', 'whyWrong': 'At x = {x}, {cell} = {value}, not 0', 'bands': bands}


if __name__ == '__main__':
    for name, data in (('equivalent', make_equivalent()), ('degree', make_degree()), ('roots', make_roots())):
        json.dump(data, open(f'data/modes/{name}.json', 'w'), ensure_ascii=False, indent=1)
        print(name, sum(len(b['rules']) for b in data['bands']), 'rules')
