# RESULT 2026-11-27: top-k entropy segmentation

Pre-registration: calibration/PREREG-2026-11-27-entropy-topk.md at commit f9a5928. Script: 1579836. Not a blind test (Linear A was scored in H30/H32 before this rule was written).

D_B (Linear B boundary density) = 723 / 2563 = 0.282091. Primary k = round((L - 1) * D_B).

| corpus | role | signs | k | F1 | best baseline | lift | null p95 | margin | oracle k | oracle F1 | oracle lift |
|---|---|---|---|---|---|---|---|---|---|---|---|
| control_linear_b | gate | 2564 | 723 | 0.4315 | 0.4400 | -0.0085 | 0.3071 | +0.1245 | 723 | 0.4315 | -0.0085 |
| control_english | context | 563 | 159 | 0.3784 | 0.3920 | -0.0136 | 0.3108 | +0.0676 | 137 | 0.3650 | -0.0270 |
| byblos_syllabary | context | 948 | 267 | 0.2287 | 0.3179 | -0.0892 | 0.2646 | -0.0359 | 179 | 0.1899 | -0.1280 |
| cretan_hieroglyphic | context | 3322 | 937 | 0.2996 | 0.4261 | -0.1265 | 0.2974 | +0.0022 | 899 | 0.2959 | -0.1302 |
| indus_valley | context | 25300 | 7137 | 0.1320 | 0.2730 | -0.1410 | 0.2105 | -0.0785 | 3999 | 0.0950 | -0.1780 |
| proto_elamite | context | 54562 | 15391 | 0.1856 | 0.2992 | -0.1136 | 0.2219 | -0.0363 | 9599 | 0.1553 | -0.1439 |
| rongorongo | context | 18032 | 5086 | 0.2089 | 0.3994 | -0.1905 | 0.2738 | -0.0649 | 4499 | 0.2034 | -0.1960 |

Gate (control_linear_b): FAIL (needs lift > 0 and margin > 0).
Verdict (linear_a, primary k): not run (gate failed). No retuning, per the pre-registration.
Oracle columns are diagnostic only and do not set the verdict. Synthetic corpora measure their generators, not the real scripts.
