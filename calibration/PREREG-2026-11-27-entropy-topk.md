# PREREG 2026-11-27: entropy segmentation with a fixed cut count (top-k)

Status: written after H30 and H32 had already scored Linear A. This is not a blind test. What is fixed in advance is the rule that sets how many cuts are made, and the pass criteria below. Nothing in this file may change after the run.

Why: H32 showed the frozen variant beats random cuts on Linear A (margin +0.0931) but makes too few cuts (2488 against 4255 true boundaries), so it loses to the every-sign baseline. This test asks whether the same score, given a cut count chosen without Linear A's truth, beats the baselines.

## Method
- Score: H30 frozen variant, Harris successor variety, n = 1, direction = both. Unchanged.
- Cuts: rank every internal position by score, highest first, ties broken by lower position first. Cut the top k.
- Loader: identical to calibrate.ts readTruth (one group per line, '#' and ';' lines dropped, signs split by '.').

## Cut count k
- Primary (sets the verdict): k = round((L - 1) * D_B), where L is the corpus's sign count and D_B = (true boundaries in control_linear_b) / (signs in control_linear_b - 1), computed from calibration/controls/control_linear_b_flat.txt at run time. No Linear A truth is used.
- Secondary (diagnostic only, never the verdict): k = the corpus's own true boundary count (oracle count).

## Scores
- Lift = F1 minus the better of the every-sign and fixed-length baselines (as in H30).
- Noise margin = F1 minus the 95th percentile of 1000 random cut sets with the same k, seed 20261127 (as in H32).

## Gate (control_linear_b, its own density)
Passes only if lift > 0 and noise margin > 0. If the gate fails, Linear A is not run and the result is recorded as not run.

## Verdict on Linear A (primary k)
Positive only if lift > 0 and noise margin > 0. Anything else is negative. No retuning of the score, the rank rule, k or the baselines.

## Context runs (no verdict)
control_english and the five synthetic corpora are scored the same way and reported for context only.

## Freeze
The script that runs this test is committed after this file. Its output is recorded in a RESULT file that cites this file's commit.
