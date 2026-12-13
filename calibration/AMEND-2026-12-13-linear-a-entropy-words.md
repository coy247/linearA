# Amendment 2026-12-13 to PREREG-2026-11-29-linear-a-entropy-words.md

Written before any score on the `linear_a_words_ms` streams exists. The commit that adds this file is the
timestamp. The pre-registration file itself is not edited.

## Why an amendment is needed

The pre-registration names its scorer as "the entropy test committed in 3b9dd9a". That commit added only
`calibration/RESULT-2026-11-27-entropy-linear-a.md`. The peak-picking scorer that produced that result
(H30) is in no commit. "No code or parameter changes" could not be audited against a file.

## What is fixed by this amendment

1. **Scorer.** `scripts/entropy_peaks_rebuild.py`, sha256
   `a137796617c80e2c45ac970059f596b022240406a09cb9f82b002b0e7835625c`. Its `load`, `f1`, `scores` and
   `baselines` are copied from `scripts/entropy_topk_2026-11-27.py` (commit 1579836). Parameters: n = 1,
   direction both, hapax rule (count >= 2), as frozen on Linear B in H30.
2. **Peak rule.** A cut at internal position b when score[b] >= score[b-1] and score[b] > score[b+1].
   This rule was recovered, not read: of five candidate rules written down before testing, it is the only
   one that reproduces the published 2026-11-27 table on the seven corpora whose files are in git
   (all seven F1 values to 4 decimals, and the 699 cuts on control_linear_b). The other four match none.
3. **Baseline that sets the verdict.** Lift = F1 minus max(every-sign F1, best fixed-length F1 with
   k = 2..12), the rule of `baselines` in `scripts/calibrate.ts` ("computed by the harness"). The script
   also prints the 2026-11-27 variant (k = 2..longest group + 1) for comparison; it does not set the
   verdict. On the seven validation corpora the two agree to 4 decimals.

## What is not changed

Streams, stream rules, lanes, metric, gate (lane `all`, PASS if lift > 0), the descriptive random-cut null
and the refutation condition are as written on 2026-11-29.

## Known limits, recorded before the run

- The rebuilt scorer was not checked against the eighth published row (linear_a, F1 0.3989, 2488 cuts):
  `corpus/linear_a/linear_a_flat.txt` is not in git. That row was voided by the erratum in any case.
- Agreement on seven corpora does not prove the original code had no behaviour those corpora never
  exercise. If the original H30 script is found, it is run on the same three streams and any difference is
  reported next to this result.
- Stream rule 4 (keep tokens with at least 2 signs) was written after the every-sign floor was known and
  lowers that floor from 0.7113 to 0.5112 on lane `all`. The remaining words were not all adjacent on the
  tablets. A PASS is a statement about this filtered stream.
