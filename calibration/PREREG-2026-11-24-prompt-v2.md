# Pre-registration: prompt v2 vs. the echo problem (written before the run)

Written 2026-11-24, before any v2 request was sent. The commit that adds this file is the timestamp.

## Goal

Get the calibration lane to a state where a score means something.

Today it does not: on 2026-11-24, `gemma4-hermes-32k-gpu` with prompt v1 returned the input stream as
one unsegmented line for all five synthetic corpora (boundary F1 = 0, rawLines = 1). That is "the
model did not attempt the task", which says nothing about how hard the scripts are.

The goal is met when both hold:

1. **The instrument works.** On the control (plain English, spaces removed) the reply is valid JSON,
   verdict `segmented`, boundary F1 >= 0.80.
2. **We know what to change next**, by the outcome table below, with no after-the-fact reading.

Out of scope for this step: swapping the model, changing the scorer, touching `ledger.json`.

## What is run

- Model unchanged: `gemma4-hermes-32k-gpu`. Request options unchanged (temperature 0.2, top_k 20).
- Prompt-only change: `--prompt v2` (three worked examples; output must be a JSON array of groups).
- Two runs only: `control_english` and `byblos_syllabary`. One gpu-session each, default 1800s lease.

## Definitions (fixed now)

Each record gets a `verdict` from `verdictOf` in `scripts/calibrate.ts`:

| verdict      | meaning                                                         | counts as |
|--------------|-----------------------------------------------------------------|-----------|
| `not_json`   | reply is not a JSON array (a plain echo lands here)             | echoes    |
| `echo`       | JSON, but 0 or 1 group                                          | echoes    |
| `degenerate` | JSON, but about one group per token (>= 90% of stream length)   | echoes    |
| `segmented`  | JSON with a real number of groups                               | segments  |

## Outcomes and what each one decides

| control    | byblos     | decision                                                                 |
|------------|------------|--------------------------------------------------------------------------|
| echoes     | (any)      | The model cannot follow the format. Swap the model.                      |
| segments   | echoes     | The task is too hard for this setup as it stands.                        |
| segments   | segments   | Rerun all five corpora with prompt v2.                                   |

Added by Claude (not in the original three outcomes), to close a gap:

- Control is `segmented` but F1 < 0.80: **inconclusive**. Inspect the raw reply and the scorer before
  deciding anything; do not swap the model and do not rerun the five on this result.
- A lease expiry (exit 124) or an HTTP error is **no result**, not an echo. Rerun that corpus.
- For byblos, `segmented` only means the model attempted the task. Whether its F1 is better than a
  naive baseline is a question for the five-corpus rerun, not this step.

## Known limits

- One run per corpus at temperature 0.2: a single sample, not a rate.
- The control is in English and example 1 is in English, so the control is deliberately easy.
- v1 records and v2 records are not comparable by F1 alone; compare `verdict` first.

---

## Addendum, 2026-11-24 23:23:51 CST (appended after the v2 run; nothing above was edited)

**Result of the v2 run** (records at 2026-11-25T04:25Z and 04:30Z in `data/scores/calibration.json`):

| corpus             | verdict   | F1     | every-sign F1 | best fixed-length F1 | lift    |
|--------------------|-----------|--------|---------------|----------------------|---------|
| `control_english`  | segmented | 0.6512 | 0.3920        | 0.3519 (k=3)         | +0.2592 |
| `byblos_syllabary` | segmented | 0.2687 | 0.3179        | 0.2577 (k=2)         | −0.0492 |

**Provenance of the 0.80 bar.** The original outcome table (from Ed) had three rows, and "segments"
meant only "valid JSON with a real number of groups" — a test of the format, not of the task. The
0.80 control bar and the "inconclusive" row were added by Claude in this file before the v2 run, not
by Ed. Ed adopted them after seeing the result (message of 2026-11-24, evening): the gap was in the
outcome table, and the five-corpus rerun is held. From here on the bar is superseded by lift (below).

**What the v2 run decided.** By the inconclusive row: no model swap, no five-corpus rerun.
Reading agreed afterwards: the control shows the model can follow the instruction (precision 0.90,
lift +0.26; recall 0.51 is under-splitting). Byblos is a length prior, not structure: 410 of 462
groups are pairs, lift −0.05. Ed's inference, not tested: another general model probably will not
change the byblos result either.

**Change of score.** F1 alone is retired as the score: a boundary after every sign already earns
0.27–0.43 on these corpora. The score is now lift = model F1 − max(every-sign F1, best fixed-length F1),
stored on every record. Next step is pre-registered in PREREG-2026-11-24-prompt-v3.md.
