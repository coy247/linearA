# Rebuild of the H30 peak-picking entropy scorer (2026-11-27), validated against published numbers.
# load / f1 / scores / baselines are copied unchanged from scripts/entropy_topk_2026-11-27.py.
import sys, os
from collections import defaultdict
DELIM="."; COMMENTS=("#",";"); REPEATED=2; FROZEN=(1,"both")
def path_of(root,cid):
    for p in (f"{root}/calibration/controls/{cid}_flat.txt", f"{root}/corpus/{cid}/{cid}_flat.txt"):
        if os.path.isfile(p): return p
def load(path):
    lines=[l.strip() for l in open(path,encoding="utf-8")]
    groups=[[s.strip() for s in l.split(DELIM) if s.strip()] for l in lines if l and not l.startswith(COMMENTS)]
    groups=[g for g in groups if g]; s=[]; truth=set()
    for g in groups:
        if s: truth.add(len(s))
        s.extend(g)
    return groups,s,truth
def f1(pred,truth):
    tp=len(pred&truth)
    if tp==0: return 0.0
    p,r=tp/len(pred),tp/len(truth); return 2*p*r/(p+r)
def scores(s,n,direction):
    succ=[defaultdict(set) for _ in range(n+1)]; pred=[defaultdict(set) for _ in range(n+1)]; cnt=[defaultdict(int) for _ in range(n+1)]
    for k in range(1,n+1):
        for i in range(len(s)-k+1):
            c=tuple(s[i:i+k]); cnt[k][c]+=1
            if i+k<len(s): succ[k][c].add(s[i+k])
            if i>0: pred[k][c].add(s[i-1])
    fwd=[0.0]*(len(s)+1); bwd=[0.0]*(len(s)+1)
    for b in range(1,len(s)):
        for k in range(1,n+1):
            if b-k>=0:
                c=tuple(s[b-k:b])
                if cnt[k][c]>=REPEATED: fwd[b]+=len(succ[k][c])/n
            if b+k<=len(s):
                c=tuple(s[b:b+k])
                if cnt[k][c]>=REPEATED: bwd[b]+=len(pred[k][c])/n
    return {"forward":fwd,"backward":bwd,"both":[a+b for a,b in zip(fwd,bwd)]}[direction]
def baselines(groups,s,truth):
    every=f1(set(range(1,len(s))),truth); kmax=max(len(g) for g in groups)+1
    return every,max(f1(set(range(k,len(s),k)),truth) for k in range(2,kmax+1))
# The harness baseline (scripts/calibrate.ts `baselines`): fixed length k = 2..12 only.
def fixed_harness(s,truth): return max(f1(set(range(k,len(s),k)),truth) for k in range(2,13))
RULES={
 "A":lambda l,c,r: c>l and c>r,
 "B":lambda l,c,r: c>=l and c>r,
 "C":lambda l,c,r: c>l and c>=r,
 "D":lambda l,c,r: c>=l and c>=r and (c>l or c>r),
 "E":lambda l,c,r: c>=l and c>=r,
}
def peaks(sc,L,rule): return {b for b in range(1,L) if RULES[rule](sc[b-1],sc[b],sc[b+1])}
def topk(sc,L,k): return set(sorted(range(1,L),key=lambda b:(-sc[b],b))[:k])

# Frozen by validation on 2026-12-13: rule B (score >= left neighbour and > right neighbour) is the only
# one of five candidates that reproduces all 7 published F1 values and the 699 Linear B cuts of
# calibration/RESULT-2026-11-27-entropy-linear-a.md. Not validated on linear_a (its flat file is not in git).
PEAK_RULE = "B"
def run(path):
    groups, s, truth = load(path); L = len(s); sc = scores(s, *FROZEN)
    p = peaks(sc, L, PEAK_RULE); every, fixed = baselines(groups, s, truth); f = f1(p, truth)
    fh = fixed_harness(s, truth)
    return dict(groups=len(groups), signs=L, cuts=len(p), f1=f, every=every, fixed=fixed, lift=f - max(every, fixed),
                fixed_h=fh, lift_h=f - max(every, fh))
if __name__ == "__main__":
    for path in sys.argv[1:]:
        r = run(path)
        print(f"{path}: groups={r['groups']} signs={r['signs']} cuts={r['cuts']} F1={r['f1']:.4f} every={r['every']:.4f} fixed(2..maxlen+1)={r['fixed']:.4f} lift={r['lift']:+.4f} | harness fixed(2..12)={r['fixed_h']:.4f} lift_harness={r['lift_h']:+.4f}")
