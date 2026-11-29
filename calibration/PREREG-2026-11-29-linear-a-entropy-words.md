# Preregistration: Linear A entropy test on word streams (2026-11-29)

Written before any score on these streams exists. Supersedes nothing; the earlier Linear A result was voided by erratum 8b5bc67.

## Givens
- Raw source: `corpus/raw/linearA_raw.txt`, git blob b58a0447c43d7e7a16ab523f425a91d7c8b1ef7d, 1721 inscriptions, 8611 word tokens.
- H43: U+1076B is a non-sign marker. With it stripped, sign count equals syllable count in 421 of 427 tokens (raw: 5 of 427).
- U+1076C/D/E are GORILA *809, *810, *811 with no Unicode code point (3 tokens).
- Scorer: the entropy test (Harris successor variety) committed in 3b9dd9a, parameters frozen on Linear B in H30 (n=1, direction both). No code or parameter changes.

```
3b9dd9a calibration: record negative entropy-segmentation result for Linear A

 calibration/RESULT-2026-11-27-entropy-linear-a.md | 28 +++++++++++++++++++++++
 1 file changed, 28 insertions(+)
```

## Stream rules (applied in this order)
1. Strip U+1076B from every token.
2. Drop tokens that contain U+1076C, U+1076D or U+1076E (3 dropped).
3. Strip Aegean numerals U+10100 to U+1013F (1769 tokens touched, 24 with a numeral inside the word).
4. Keep tokens with at least 2 signs (7192 removed).
5. Lane: HT for inscription ids starting "HT", other for the rest.

## Streams and every-sign floors
Floor = 2p/(1+p), p = (W-1)/(S-1).

| lane | words | signs | every-sign floor | file |
|---|---|---|---|---|
| all | 1416 | 4122 | 0.5112 | `corpus/linear_a_words_ms/linear_a_words_ms_all_flat.txt` |
| ht | 725 | 1923 | 0.5472 | `corpus/linear_a_words_ms/linear_a_words_ms_ht_flat.txt` |
| other | 691 | 2199 | 0.4778 | `corpus/linear_a_words_ms/linear_a_words_ms_other_flat.txt` |

## Metric and gate
- Metric: internal-boundary F1, as in the calibration harness.
- Lift = F1 minus max(every-sign F1, fixed-length F1), both baselines computed by the harness on the same stream.
- Primary gate: lane `all`. PASS if lift > 0. FAIL otherwise. This is the bar Linear B passed (+0.058).
- Lanes `ht` and `other` are reported with the same rule; they do not change the primary verdict.
- Random-cut null (descriptive, not a gate): 1000 draws, p95, seed 20261129, same cut count as the scorer's prediction.

## What would refute the reading
- Lift <= 0 on `all`: the entropy test finds no word-boundary signal in Linear A beyond the baselines.
- A PASS says the boundaries carry successor-variety signal; it says nothing about the language or the sign values.
