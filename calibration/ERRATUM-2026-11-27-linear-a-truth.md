# ERRATUM 2026-11-27: the Linear A truth stream was line breaks, not words

## What was found

corpus/linear_a/linear_a_flat.txt, the Linear A stream scored in RESULT-2026-11-27-entropy-linear-a.md and summarized in SUMMARY-2026-11-27-entropy-segmentation.md, says in its header that it was extracted from the parsedInscription fields. Its groups follow inscription lines, and its signs include Aegean numeral signs.

- Flat file: 4256 groups, 10628 signs, D = 0.4004.
- parsedInscription lines with Linear A and Aegean signs, dividers removed: 3902 lines, 10548 signs.
- Words rule (scripts/build_corpus.ts): 4905 words, 8885 signs.
- HT1, first 6 lines, Linear A plus numeral signs per line: [3, 5, 3, 6, 5, 6]. Flat file first 6 group lengths: [3, 5, 3, 6, 5, 6].

The flat file's builder is not identified; its totals are close to, but not equal to, the line reconstruction. The match on the first inscription and the sign total point to lines with numerals.

## What it changes

The Linear A numbers in those two documents measure recovery of line breaks in a stream that includes numerals. They are not evidence about Linear A word segmentation, for or against. The Linear B gate results, the English control and the synthetic corpora are unaffected by this erratum. The method has never been scored against Linear A word truth, but its sign sequences overlap the old stream, so a held-out split remains the cleaner test.

## Corrected streams

Built from the words field by the build_corpus.ts rule, in corpus/linear_a_words/:

| stream | words | signs L | D | every-sign floor 2D/(1+D) |
|---|---|---|---|---|
| all | 4905 | 8885 | 0.5520 | 0.7113 |
| ht | 2840 | 4462 | 0.6364 | 0.7778 |
| other | 2065 | 4423 | 0.4668 | 0.6364 |

Any further Linear A test uses these streams under a new pre-registration.
