# Dev helper: builds data/modes/evaluate.json with verified answers.
import json, random, itertools
rnd = random.Random(42)
SUP = {2: '²'}
def fmt_lin(a, b, sign):          # a x (+|-) b
    ax = 'x' if a == 1 else f'{a}x'
    if b == 0: return ax
    return f'{ax}{"+" if sign > 0 else "−"}{b}'
def candidates(x, allow_sq, allow_paren, amax=9, bmax=20, sub_first=True):
    out = []
    for a in range(1, amax + 1):
        for b in range(0, bmax + 1):
            out.append((fmt_lin(a, b, +1), a*x + b))
            if b: out.append((fmt_lin(a, b, -1), a*x - b))
            if b > 0 and sub_first:
                ax = 'x' if a == 1 else f'{a}x'
                out.append((f'{b}−{ax}', b - a*x))
    for b in range(0, 21):
        out.append((f'x+x+{b}' if b else 'x+x', 2*x + b))
    if allow_sq:
        for a in (1, 2, 3):
            for b in range(0, 21):
                ax2 = 'x²' if a == 1 else f'{a}x²'
                out.append((ax2 if b == 0 else f'{ax2}+{b}', a*x*x + b))
                if b: out.append((f'{ax2}−{b}', a*x*x - b))
    if allow_paren:
        for a in range(2, 6):
            for b in range(1, 10):
                out.append((f'{a}(x+{b})', a*(x+b)))
                out.append((f'{a}(x−{b})', a*(x-b)))
    seen = {}
    for t, v in out:
        if len(t) <= 7 and t not in seen: seen[t] = v
    return list(seen.items())
BANDS = [  # levels, x choices, target range, x², parentheses, max coefficient, max constant, allow b−ax
    ([1, 4],  [1, 2, 3],    (6, 16),  False, False, 7, 15, False),
    ([5, 8], [2, 3, 4],    (8, 25),  False, False, 7, 16, True),
    ([9, 12], [2, 3, 4, 5], (10, 30), True,  False, 9, 20, True),
    ([13, 16], [3, 4, 5, 6], (12, 40), True,  True,  9, 20, True),
    ([17, 20], [4, 5, 6, 7], (15, 60), True,  True,  9, 20, True),
]
bands, n = [], 0
for levels, xs, (tlo, thi), sq, par, amax, bmax, sub in BANDS:
    rules, used, tries = [], set(), 0
    while len(rules) < 9:
        tries += 1
        if tries > 20000: raise SystemExit(f'band {levels}: only found {len(rules)} rules; loosen its limits')
        x = rnd.choice(xs); target = rnd.randint(tlo, thi)
        if (x, target) in used: continue
        cand = candidates(x, sq, par, amax, bmax, sub)
        good = [t for t, v in cand if v == target]
        near = [(t, v) for t, v in cand if v != target and 0 < abs(v - target) <= 3 and v >= 0]
        if len(good) < 8 or len(near) < 10: continue
        # prefer variety: shuffle, keep shorter-ish mix
        rnd.shuffle(good); rnd.shuffle(near)
        good.sort(key=len); near.sort(key=lambda p: len(p[0]))  # shorter cells first
        good = good[:12]; rnd.shuffle(good)
        used.add((x, target)); n += 1
        rules.append({
            "id": f"ev-{n:03d}",
            "text": f"Equals {target} when x = {x}",
            "vars": {"x": x, "target": target},
            "correct": good[:12],
            "wrong": [{"cell": t, "value": v} for t, v in near[:14]],
        })
    bands.append({"levels": levels, "rules": rules})
data = {"version": 1, "id": "evaluate", "kind": "authored",
        "whyWrong": "{cell} = {value} when x = {x}, not {target}", "bands": bands}
json.dump(data, open('data/modes/evaluate.json', 'w'), ensure_ascii=False, indent=1)
print(n, 'rules')
