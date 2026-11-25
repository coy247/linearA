# Calibration protocol

Goal: know, per corpus, whether any method places group boundaries better than a naive cut.

## Score
lift = method F1 − max(every-sign F1, best fixed-length F1), same scored stream. Lift > 0 or it is not a result.

## Order of work (cheapest first)
1. Offline methods (no GPU, no paused miners): lookup rule, statistical segmenter. All five corpora.
2. The best offline lift per corpus is the bar.
3. A model or prompt gets a GPU session only with a stated reason it could beat the bar, a
   pre-registered pass condition committed first, and one corpus per session.

## Fixed split
First 30 groups of the 8000-char window are examples/training; the rest is scored. Never both.

## Rules for every agent
- Work only in this repo on the current branch. No commits; the lead commits.
- Never start gpu-session, never call Ollama, never write `data/scores/ledger.json` or `calibration.json`.
- New files only unless told otherwise; check a path does not exist before writing it.
- Reuse `score`, `baselines`, `readTruth`, `windowGroups`, `splitExamples` from `scripts/calibrate.ts`.
- House style: no `if`; guards are written as `while (cond) { ...; break/return; }`.
- Run with `deno run --config deno.json --allow-read --allow-env=K_MODEL,K_OLLAMA,K_CAL_OUT --allow-write=<the one output file>`.
- Report in 10 lines or fewer: files written, one table, anything that failed. No narrative.
