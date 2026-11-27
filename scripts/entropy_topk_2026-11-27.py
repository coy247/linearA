# Top-k entropy segmentation test. Follows calibration/PREREG-2026-11-27-entropy-topk.md exactly.
import sys, os, random
from collections import defaultdict

# ---- frozen defaults (from the prereg) ----
OUTF, PREREG, PREREG_COMMIT, SCRIPT_COMMIT = sys.argv[1:5]
DELIM = "."; COMMENTS = ("#", ";")
REPEATED = 2
FROZEN = (1, "both")
NULL_DRAWS = 1000
NULL_QUANTILE = 0.95
NULL_SEED = 20261127
PASS = 0
GATE_ID = "control_linear_b"
TARGET_ID = "linear_a"
CONTEXT_IDS = ["control_english", "byblos_syllabary", "cretan_hieroglyphic", "indus_valley", "proto_elamite", "rongorongo"]
CONTROLS_DIR = "calibration/controls"; CORPUS_DIR = "corpus"

def path_of(cid):
    for p in (f"{CONTROLS_DIR}/{cid}_flat.txt", f"{CORPUS_DIR}/{cid}/{cid}_flat.txt"):
        while os.path.isfile(p): return p
    return None

def load(path):
    lines = [l.strip() for l in open(path, encoding="utf-8")]
    groups = [[s.strip() for s in l.split(DELIM) if s.strip()] for l in lines if l and not l.startswith(COMMENTS)]
    groups = [g for g in groups if g]
    s, truth = [], set()
    for g in groups:
        while s: truth.add(len(s)); break
        s.extend(g)
    return groups, s, truth

def f1(pred, truth):
    tp = len(pred & truth)
    while tp == 0: return 0.0
    p, r = tp / len(pred), tp / len(truth)
    return 2 * p * r / (p + r)

def scores(s, n, direction):
    succ = [defaultdict(set) for _ in range(n + 1)]; pred = [defaultdict(set) for _ in range(n + 1)]; cnt = [defaultdict(int) for _ in range(n + 1)]
    for k in range(1, n + 1):
        for i in range(len(s) - k + 1):
            c = tuple(s[i:i+k]); cnt[k][c] += 1
            while i + k < len(s): succ[k][c].add(s[i+k]); break
            while i > 0: pred[k][c].add(s[i-1]); break
    fwd = [0.0] * (len(s) + 1); bwd = [0.0] * (len(s) + 1)
    for b in range(1, len(s)):
        for k in range(1, n + 1):
            while b - k >= 0:
                c = tuple(s[b-k:b])
                while cnt[k][c] >= REPEATED: fwd[b] += len(succ[k][c]) / n; break
                break
            while b + k <= len(s):
                c = tuple(s[b:b+k])
                while cnt[k][c] >= REPEATED: bwd[b] += len(pred[k][c]) / n; break
                break
    return {"forward": fwd, "backward": bwd, "both": [a + b for a, b in zip(fwd, bwd)]}[direction]

def topk(sc, L, k):
    ranked = sorted(range(1, L), key=lambda b: (-sc[b], b))   # highest score first, ties to lower position
    return set(ranked[:k])

def baselines(groups, s, truth):
    every = f1(set(range(1, len(s))), truth)
    kmax = max(len(g) for g in groups) + 1
    fixed = max(f1(set(range(k, len(s), k)), truth) for k in range(2, kmax + 1))
    return every, fixed

def null_q(cid, L, k, truth):
    rng = random.Random(f"{NULL_SEED}:{cid}:{k}")
    null = sorted(f1(set(rng.sample(range(1, L), k)), truth) for _ in range(NULL_DRAWS))
    return null[int(NULL_QUANTILE * NULL_DRAWS) - 1]

def run(cid, density):
    p = path_of(cid)
    while p is None: return None
    groups, s, truth = load(p)
    while not truth: return None
    L = len(s); sc = scores(s, *FROZEN)
    every, fixed = baselines(groups, s, truth); base = max(every, fixed)
    k = round((L - 1) * density); k = max(1, min(k, L - 1))
    f = f1(topk(sc, L, k), truth); q = null_q(cid, L, k, truth)
    ko = len(truth); fo = f1(topk(sc, L, ko), truth)
    r = dict(id=cid, groups=len(groups), signs=L, k=k, f1=f, every=every, fixed=fixed, lift=f - base, q=q, margin=f - q, ko=ko, f1o=fo, lifto=fo - base)
    print(f"[{cid}] signs={L} k={k} F1={f:.4f} every={every:.4f} fixed={fixed:.4f} lift={r['lift']:+.4f} null p95={q:.4f} margin={r['margin']:+.4f} | oracle k={ko} F1={fo:.4f} lift={r['lifto']:+.4f}")
    return r

# D_B from Linear B truth
gp = path_of(GATE_ID)
while gp is None: print(f"absent: {GATE_ID} stream not found"); sys.exit(1)
_, sB, tB = load(gp)
D_B = len(tB) / (len(sB) - 1)
print(f"D_B = {len(tB)} / {len(sB) - 1} = {D_B:.6f}")

gate = run(GATE_ID, D_B)
gate_pass = gate is not None and gate["lift"] > PASS and gate["margin"] > PASS
print(f"gate ({GATE_ID}): {'PASS' if gate_pass else 'FAIL'}")
target = None
while gate_pass: target = run(TARGET_ID, D_B); break
verdict = "not run (gate failed)" if not gate_pass else ("absent (no Linear A stream)" if target is None else ("POSITIVE" if target["lift"] > PASS and target["margin"] > PASS else "NEGATIVE"))
print(f"verdict ({TARGET_ID}): {verdict}")
ctx = [r for r in (run(c, D_B) for c in CONTEXT_IDS) if r]

row = lambda r, role: f"| {r['id']} | {role} | {r['signs']} | {r['k']} | {r['f1']:.4f} | {max(r['every'], r['fixed']):.4f} | {r['lift']:+.4f} | {r['q']:.4f} | {r['margin']:+.4f} | {r['ko']} | {r['f1o']:.4f} | {r['lifto']:+.4f} |"
md = [f"# RESULT 2026-11-27: top-k entropy segmentation", "",
      f"Pre-registration: {PREREG} at commit {PREREG_COMMIT}. Script: {SCRIPT_COMMIT}. Not a blind test (Linear A was scored in H30/H32 before this rule was written).", "",
      f"D_B (Linear B boundary density) = {len(tB)} / {len(sB) - 1} = {D_B:.6f}. Primary k = round((L - 1) * D_B).", "",
      "| corpus | role | signs | k | F1 | best baseline | lift | null p95 | margin | oracle k | oracle F1 | oracle lift |",
      "|---|---|---|---|---|---|---|---|---|---|---|---|"]
md += [row(gate, "gate")] if gate else []
md += [row(target, "verdict")] if target else []
md += [row(r, "context") for r in ctx]
md += ["", f"Gate ({GATE_ID}): {'PASS' if gate_pass else 'FAIL'} (needs lift > 0 and margin > 0).",
       f"Verdict ({TARGET_ID}, primary k): {verdict}. No retuning, per the pre-registration.",
       "Oracle columns are diagnostic only and do not set the verdict. Synthetic corpora measure their generators, not the real scripts."]
open(OUTF, "w", encoding="utf-8").write("\n".join(md) + "\n")
print(f"wrote {OUTF}")
