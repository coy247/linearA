# Pre-registration: Linear B control (real deciphered text), prompt v3

Written 2026-11-25 15:15:59 CST, before any request on this corpus was sent. The commit that adds this file is the timestamp.

## Why this run

The five synthetic corpora carry only one kind of signal: which signs tend to open or close a group.
A counting rule reads that directly, so a language model losing to it there says little. Linear B is a
real language with a known answer, so it can show whether the model adds anything beyond counting.

Reason the model could beat the bar (PROTOCOL.md step 3): on the English control it had lift +0.26 with
prompt v2, where the same counting rule gets +0.13 (v3 split). Real words are something it can know.

## What is run

- One run: `control_linear_b`, `--prompt v3`, one gpu-session, default 1800s lease.
- Model and options unchanged: `gemma4-hermes-32k-gpu`, temperature 0.2, top_k 20.
- Corpus: `calibration/controls/control_linear_b_flat.txt`, built by `scripts/build_linear_b_control.ts`
  (36 tablets, 724 words; selection rule in that file, fixed before scoring). First 30 words are the
  worked examples; the remaining 694 words (8000-char window) are scored.

## Bar, measured before the run (no model)

On the same split: best naive cut F1 0.4385. Lookup rule F1 0.5583, **lift +0.1198**. PMI cut lift +0.0388.

## Outcomes

| Model result | Reading | Next |
|---|---|---|
| segmented, lift > 0.1198 | The model adds knowledge beyond counting on real text | Repeat once to confirm, then it is a candidate for the target lane |
| segmented, 0 < lift <= 0.1198 | It segments, but the counting rule does as well or better | Use the rule; no further model sessions for segmentation |
| lift <= 0, or not_json / echo / degenerate | No use for this model on segmentation at this length | Same; a model swap needs its own stated reason |

## Rules carried over (Claude's, as in the v3 file)

- Lease expiry (exit 124) or an HTTP error is no result; rerun once.
- Dropped + invented signs above 5% of the scored stream: inconclusive.
- One sample at temperature 0.2: a margin under 0.02 either side of the bar is "not distinguishable".

## Known limits, recorded before the run

- The model may have seen Linear B transliterations in training. That is the knowledge under test, but
  it means a pass here does not transfer automatically to an undeciphered script.
- The source omits ideograms and numerals, so some neighbouring words were not adjacent on the tablet.
- The scored stream is about 2,400 signs; the English control was 563 letters. A length failure
  (truncated or abandoned output) would show as dropped signs and fall under the 5% rule.
- Source repo states no licence: the control file is for local use and is not pushed.

## Result (added 2026-11-25 15:26:57 CST, after the run)

One run, 631s, exit 0, no signs dropped or invented. F1 0.0029, **lift −0.4356**. Third row of the table: fail.

The model returned 3 groups for 694 words: two short ones (7 and 38 signs), then the remaining 2,424
signs as a single string. That is an echo in JSON form, not wrong boundaries. The scorer labelled it
`segmented` because the array had more than one entry; the label is too lenient and should not be read
as the model having attempted the task.

Not separated by this run: whether the cause is the stream length (2,469 signs; the English control that
worked was 563 letters) or the material. byblos v3 at a similar length did produce 225 groups, so length
alone does not explain it. No further session was run; per the table, the lookup rule (+0.1198) stands.
