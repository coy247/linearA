# RESULT 2026-11-27: entropy segmentation, Linear A (negative)

Pre-registered in H27 (2026-11-27), before any corpus was scored:
- Method: Harris successor variety, forward + backward, boundary at a local peak. Deterministic, CPU only.
- Gate: variant chosen on control_linear_b, then frozen. Linear A is run only if control_linear_b lift > 0.
- Lift = boundary F1 minus the better of the every-sign and fixed-length baselines.

Run: H30, full flat files, loader identical to calibrate.ts readTruth.
Frozen variant: n = 1, direction = both (n capped at 1 by the hapax rule).

| corpus | kind | groups | signs | F1 | every-sign | fixed | lift |
|---|---|---|---|---|---|---|---|
| control_linear_b | real, deciphered | 724 | 2564 | 0.4979 | 0.4400 | 0.3772 | +0.0578 |
| control_english | synthetic control | 138 | 563 | 0.3854 | 0.3920 | 0.3519 | -0.0066 |
| byblos_syllabary | synthetic | 180 | 948 | 0.1698 | 0.3179 | 0.2577 | -0.1481 |
| cretan_hieroglyphic | synthetic | 900 | 3322 | 0.2452 | 0.4261 | 0.3384 | -0.1809 |
| indus_valley | synthetic | 4000 | 25300 | 0.0771 | 0.2730 | 0.2433 | -0.1959 |
| proto_elamite | synthetic | 9600 | 54562 | 0.1349 | 0.2992 | 0.2593 | -0.1643 |
| rongorongo | synthetic | 4500 | 18032 | 0.1712 | 0.3994 | 0.3354 | -0.2281 |
| linear_a | see header | 4256 | 10628 | 0.3989 | 0.5718 | 0.4436 | -0.1729 |

Gate: PASS (+0.0578). Weak: the variant was chosen on control_linear_b itself from 3 candidates, and no random-cut noise margin has been set (open question Q1).

Result: under the frozen variant, entropy segmentation does not beat a boundary after every sign on Linear A (lift -0.1729). Recorded as negative. No retuning, per the pre-registration.

Context: the LLM segmentation design (prompts v1 to v3; gemma4-hermes, qwen2.5:7b, qwen3:8b) also failed control_linear_b and was closed 2026-11-26.

Caveats: lifts on synthetic corpora measure their generators, not the real scripts. Two calibration records (control_linear_b 694 groups, byblos 150 groups) do not match the current files; likely older file versions (not verified).
