# Dev helper: builds data/modes/solve.json with verified answers.
import json, random
rnd = random.Random(11)
def eqs(xmax, forms, amax, bmax, maxlen):
    out = {}
    def add(t, sol):
        if len(t) <= maxlen and t not in out: out[t] = sol
    for x in range(1, xmax + 1):
        for a in range(2, amax + 1):
            for b in range(1, bmax + 1):
                if 'x+b' in forms: add(f'x+{b}={x + b}', x)
                if 'x-b' in forms and x > b: add(f'x−{b}={x - b}', x)
                if 'ax' in forms: add(f'{a}x={a * x}', x)
                if 'ax+b' in forms: add(f'{a}x+{b}={a * x + b}', x)
                if 'ax-b' in forms and a * x > b: add(f'{a}x−{b}={a * x - b}', x)
                if 'b-x' in forms and b > x: add(f'{b}−x={b - x}', x)
    return out
BANDS = [  # levels, solutions, equation forms, max coefficient, max constant, longest cell
    ([1, 4],  (1, 9),  ['x+b', 'x-b', 'ax'], 5, 9, 6),
    ([5, 8], (2, 10), ['x+b', 'x-b', 'ax', 'ax+b'], 6, 12, 6),
    ([9, 12], (2, 11), ['ax', 'ax+b', 'ax-b', 'b-x'], 7, 20, 7),
    ([13, 16], (3, 12), ['ax+b', 'ax-b', 'b-x'], 9, 20, 7),
    ([17, 20], (4, 14), ['ax+b', 'ax-b'], 9, 30, 7),
]
bands, n = [], 0
for levels, (xlo, xhi), forms, amax, bmax, maxlen in BANDS:
    pool = eqs(xhi + 2, forms, amax, bmax, maxlen)
    rules, used, tries = [], set(), 0
    want = min(9, xhi - xlo + 1)
    while len(rules) < want:
        tries += 1
        if tries > 5000: raise SystemExit(f'band {levels}: only {len(rules)} rules')
        x = rnd.randint(xlo, xhi)
        if x in used: continue
        good = [e for e, s in pool.items() if s == x]
        near = [(e, s) for e, s in pool.items() if s != x and abs(s - x) <= 2 and s >= 1]
        rnd.shuffle(good); rnd.shuffle(near)
        good.sort(key=len); good = good[:12]; rnd.shuffle(good)
        near.sort(key=lambda p: len(p[0])); near = near[:14]; rnd.shuffle(near)
        if len(good) < 8 or len(near) < 10: continue
        used.add(x); n += 1
        rules.append({"id": f"sv-{n:03d}", "text": f"Solution is x = {x}", "vars": {"x": x},
                      "correct": good, "wrong": [{"cell": e, "value": s} for e, s in near]})
    bands.append({"levels": levels, "rules": rules})
json.dump({"version": 1, "id": "solve", "kind": "authored", "whyWrong": "{cell} means x = {value}, not {x}", "bands": bands},
          open('data/modes/solve.json', 'w'), ensure_ascii=False, indent=1)
print(n, 'rules')
