# SUMMARY 2026-11-27: entropy segmentation of Linear A

Scope: two pre-registered tests of Harris successor-variety segmentation (frozen variant n=1, direction=both, chosen on Linear B only). Metric: internal-boundary F1. Lift = F1 minus the best of every-sign and fixed-length baselines. Gate corpus: control_linear_b.

## Results

1. Peak-picking test (RESULT-2026-11-27-entropy-linear-a.md, commits 3b9dd9a, 8abe45f).
   Linear B passed the gate (lift +0.058). Linear A: F1 0.399 vs every-sign 0.572, lift -0.173. NEGATIVE.
   Post hoc random-cut null (1000 draws, p95, seed 20261127): Linear A margin +0.093, so the score carries signal, but the method cut 2488 boundaries against about 4255 true ones.
2. Top-k test (PREREG-2026-11-27-entropy-topk.md at f9a5928, script 1579836, RESULT-2026-11-27-entropy-topk.md at e5469ad).
   Cut count fixed from Linear B density. Linear B: F1 0.4315 vs every-sign 0.4400, lift -0.0085, margin +0.1245. Gate FAILED, so Linear A was not scored. No verdict.

## Finding: the every-sign floor

With T true boundaries among L - 1 gaps, density D = T / (L - 1). Cutting every gap gives precision D and recall 1, so F1 = 2D / (1 + D). A method that cuts exactly T gaps has precision = recall = F1, so it beats every-sign only if its precision exceeds 2D / (1 + D). Short words (high D) raise this floor.

| corpus | role | signs L | boundaries T | D | every-sign floor 2D/(1+D) |
|---|---|---|---|---|---|
| control_linear_b | gate, real deciphered | 2564 | 723 | 0.2821 | 0.4400 |
| linear_a | target, real | 10628 | 4255 | 0.4004 | 0.5718 |
| control_english | control | 563 | 137 | 0.2438 | 0.3920 |

The variety score ranks boundaries above chance on both Linear B and Linear A, but not precisely enough to clear this floor at the true cut count.

## Status

Entropy segmentation of Linear A is closed: one negative result and one gate failure, both pre-registered. Any further variant scored on the full Linear A stream would be tuned on seen data. A fair continuation needs held-out Linear A, for example a split by findspot, with a new pre-registration before the held-out part is scored.

The five synthetic corpora measure their generators, not the real scripts, and carry no evidential weight here.
