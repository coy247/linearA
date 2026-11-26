# Pre-registration: model swap on the short Linear B control

Written 2026-11-25 19:59:56 CST, before any request to these models. The commit that adds this file is the timestamp.

## Question

gemma4-hermes-32k-gpu echoed Linear B at both window sizes. Does a different model family, already
installed on this machine, attempt the task and beat the counting rule?

Stated reason (PROTOCOL.md step 3), and it is a weak one: the echo looks like a habit of this one
fine-tune, not a limit of the task, and the Qwen models are a different family. Each test costs
about two minutes of paused miners. Nothing is downloaded.

## What is run

Same corpus, split and prompt as the short run: `control_linear_b --prompt v3 --max-chars 2200`
(30 example words, 190 scored words, 677 signs). Temperature 0.2, top_k 20, `--num-ctx 16384` because
these models' default context is too small for prompt plus reply. One gpu-session per model, in this order:

1. `qwen2.5:7b`
2. `qwen3:8b`

## Bar (unchanged, no model)

Lookup rule lift **+0.1325** (F1 0.5694 against a best naive cut of 0.4370).

## Outcomes, per model

| Result | Reading |
|---|---|
| lift > 0.1325 | Candidate. Repeat once, then the English control and the full window before any wider use |
| 0 < lift <= 0.1325 | Attempts the task, counting is as good or better: use the rule |
| lift <= 0, echo, not_json or degenerate | No use for segmentation |

If neither model passes, the model lane for segmentation is closed on this machine: the lookup rule is
the method, and no further model sessions are run for it.

Carried over: exit 124 or an HTTP error is no result (rerun once); dropped + invented above 5% is
inconclusive; a margin under 0.02 is not distinguishable on one sample.
Scorer change in the same commit: an answer with fewer than a tenth of the true group count is now
labelled `echo` (the two gemma4 Linear B records were labelled `segmented` under the old rule).

## Result (added 2026-11-25 20:03:14 CST, after both runs)

| Model | Verdict | Groups / words | Lift | Time |
|---|---|---|---|---|
| qwen2.5:7b | echo | 1 / 190 | −0.437 | 47s |
| qwen3:8b | not_json | 0 / 190 | −0.437 | 129s |

qwen2.5 returned the whole stream as one string (4 signs dropped). qwen3 began one string holding the
stream and never closed it, so the reply is not valid JSON; it is the same echo. Neither passes.
Per this file: the model lane for segmentation is closed on this machine. The lookup rule is the method.
