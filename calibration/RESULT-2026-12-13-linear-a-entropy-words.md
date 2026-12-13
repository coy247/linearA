# RESULT 2026-12-13: Linear A entropy test on word streams (negative)

Pre-registration: calibration/PREREG-2026-11-29-linear-a-entropy-words.md (commit c45909d), amended by
calibration/AMEND-2026-12-13-linear-a-entropy-words.md (commit f0d025c, 2026-12-13T01:35:40Z).
Scorer: scripts/entropy_peaks_rebuild.py at f0d025c, sha256 a137796617c80e2c45ac970059f596b022240406a09cb9f82b002b0e7835625c.
Run started 2026-12-13T01:36:14Z on a clean checkout of f0d025c.

Positive control, same script, same run: control_linear_b 699 cuts, F1 0.4979, lift +0.0578 (as published 2026-11-27).

| lane | words | signs | cuts | precision | recall | F1 | every-sign | fixed (k=2..12) | lift |
|---|---|---|---|---|---|---|---|---|---|
| all (gate) | 1416 | 4122 | 1158 | 0.4940 | 0.4042 | 0.4446 | 0.5112 | 0.4075 | -0.0666 |
| ht | 725 | 1923 | 602 | 0.6080 | 0.5055 | 0.5520 | 0.5472 | 0.4261 | +0.0048 |
| other | 691 | 2199 | 567 | 0.4286 | 0.3522 | 0.3866 | 0.4778 | 0.3812 | -0.0912 |

Primary gate (lane all): FAIL (lift <= 0). Lanes ht and other do not change the verdict.
The 2026-11-27 fixed-length variant (k = 2..longest group + 1) gives the same lift on all three lanes.

Random-cut null (descriptive, not a gate): 1000 draws, same cut count, p95, random.Random("20261129:<lane>:<cuts>").

| lane | null mean | null p95 | margin | draws >= F1 |
|---|---|---|---|---|
| all | 0.3095 | 0.3265 | +0.1182 | 0/1000 |
| ht | 0.3417 | 0.3650 | +0.1870 | 0/1000 |
| other | 0.2837 | 0.3103 | +0.0764 | 0/1000 |

Reading, per the pre-registration: the entropy test finds no word-boundary signal in Linear A beyond the
baselines. The score ranks boundaries above chance on all three lanes but does not clear the every-sign floor.

Not established by this run: the ht/other difference (seen after scoring, exploratory); equivalence of the
rebuilt scorer with the original H30 code beyond the seven corpora it was validated on.
No retuning. Any further variant on these streams would be tuned on seen data.
