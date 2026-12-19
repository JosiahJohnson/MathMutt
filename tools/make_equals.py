# Dev helper: builds data/modes/equals.json with verified answers.
import json, random
rnd = random.Random(7)
def candidates(ops, nmax, three):
    out = {}
    def add(t, v):
        if len(t) <= 7 and v == int(v) and v >= 0: out.setdefault(t, int(v))
    for a in range(1, nmax + 1):
        for b in range(1, nmax + 1):
            if '+' in ops: add(f'{a}+{b}', a + b)
            if '−' in ops and a > b: add(f'{a}−{b}', a - b)
            if '×' in ops and a > 1 and b > 1 and a <= 12 and b <= 12: add(f'{a}×{b}', a * b)
            if '÷' in ops and b > 1 and a % b == 0 and a // b > 1: add(f'{a}÷{b}', a // b)
            if three and a <= 12 and 1 < b <= 12:
                for c in range(1, 15):
                    add(f'{a}×{b}+{c}', a * b + c)
                    if a * b > c: add(f'{a}×{b}−{c}', a * b - c)
    return out
BANDS = [  # levels, operators, biggest operand, target range, two-step expressions
    ([1, 4],  '+−',   20,  (6, 18),  False),
    ([5, 8], '+−×',  30,  (10, 30), False),
    ([9, 12], '+−×÷', 60,  (12, 40), False),
    ([13, 16], '+−×÷', 99,  (20, 60), False),
    ([17, 25], '+−×÷', 99,  (24, 80), True),
]
bands, n = [], 0
for levels, ops, nmax, (lo, hi), three in BANDS:
    cand = candidates(ops, nmax, three)
    rules, used, tries = [], set(), 0
    while len(rules) < 9:
        tries += 1
        if tries > 5000: raise SystemExit(f'band {levels}: only {len(rules)} rules')
        t = rnd.randint(lo, hi)
        if t in used: continue
        good = [e for e, v in cand.items() if v == t]
        near = [(e, v) for e, v in cand.items() if v != t and abs(v - t) <= 2]
        # use every operator the band allows, mixed evenly
        def spread(lst, key):
            by = {}
            for x in lst: by.setdefault(next((o for o in '×÷+−' if o in key(x)), '+'), []).append(x)
            for v in by.values(): rnd.shuffle(v)
            out = []
            while any(by.values()):
                for k in list(by):
                    if by[k]: out.append(by[k].pop())
            return out
        good = spread(good, lambda e: e)[:12]
        near = spread(near, lambda p: p[0])[:14]
        if len(good) < 8 or len(near) < 10: continue
        used.add(t); n += 1
        rules.append({"id": f"eq-{n:03d}", "text": f"Equals {t}", "vars": {"target": t},
                      "correct": good, "wrong": [{"cell": e, "value": v} for e, v in near]})
    bands.append({"levels": levels, "rules": rules})
json.dump({"version": 1, "id": "equals", "kind": "authored", "whyWrong": "{cell} = {value}, not {target}", "bands": bands},
          open('data/modes/equals.json', 'w'), ensure_ascii=False, indent=1)
print(n, 'rules')
