# Pre-registration: prompt v3 (in-script worked examples) on byblos_syllabary

Written 2026-11-24 23:23:51 CST, before any v3 request was sent. The commit that adds this file is the timestamp.

## Question

When the worked examples come from byblos's own labelled groups instead of English, does the model
place boundaries better than a naive cut?

## What is run

- One run: `byblos_syllabary`, `--prompt v3`, one gpu-session, default 1800s lease.
- Model and request options unchanged: `gemma4-hermes-32k-gpu`, temperature 0.2, top_k 20.
- v3 shows the corpus's first 30 groups as three worked examples (10 groups each) and scores only the
  remaining 150 groups. The examples are never in the scored stream.
- Output format as v2: a JSON array of groups.

## Score

lift = model F1 − max(F1 of a boundary after every sign, F1 of the best fixed-length cut, k = 2..12),
all three computed on the same scored stream. The best k is chosen with the truth in hand, so the
baseline is generous.

## Pass condition (Ed's)

**Pass: verdict `segmented` and lift > 0.**

- Pass → rerun all five corpora with prompt v3.
- Fail (lift <= 0, or verdict `not_json` / `echo` / `degenerate`) → do not rerun the five.

## Added by Claude, to close gaps (not Ed's)

- A lease expiry (exit 124) or an HTTP error is no result. Rerun; it is neither pass nor fail.
- If dropped + invented signs exceed 5% of the scored stream, the run is inconclusive: the model
  changed the text, so its boundaries are not being compared on the same stream.
- This is one sample at temperature 0.2. "lift > 0" has no margin, so a pass by less than 0.02 should
  be read as "not distinguishable from zero on one sample" and repeated before the five-corpus rerun.

## Context recorded before the run

- The task is not impossible. An offline probe (no model): learn "this sign usually opens / closes a
  group" from the same 30 example groups and apply it to the other 150. That lookup rule scores
  F1 about 0.41 against a best naive cut of about 0.32. So a lift near +0.09 is available to a
  simple method; a general model that reads the examples has that much signal to find.
- 18 of byblos's 113 signs are strongly positional (over 60% of their occurrences open or close a group).
- v3 and v2 are scored on different streams (150 vs 180 groups); compare lift, not F1.

## Result (added 2026-11-25 15:15:59 CST, after the run)

byblos_syllabary, prompt v3, 2026-11-24: verdict segmented, F1 0.2198, lift −0.1023. **Fail.** 132 of the
model's 225 groups were exactly three signs long: a length habit, not boundaries read from the signs.
The five-corpus rerun was not done. Offline lookup rule on the same split: lift +0.091.
