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
