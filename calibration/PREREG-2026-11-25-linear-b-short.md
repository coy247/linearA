# Pre-registration: Linear B control, short window, prompt v3

Written 2026-11-25 16:11:15 CST, before the request was sent. The commit that adds this file is the timestamp.
Ed asked for this run after the full-window fail (PREREG-2026-11-25-linear-b-control.md), which that file's
table would otherwise have closed.

## Question

The full window (2,469 signs) came back as an echo. Was that the length or the material?

## What is run

One run: `control_linear_b --prompt v3 --max-chars 2200`, one gpu-session, default lease. Model and options
unchanged. 30 example words, then 190 scored words (677 signs; the English control was 563 letters).

## Bar, measured before the run (no model, same split)

Best naive cut F1 0.4370. Lookup rule F1 0.5694, **lift +0.1325**. PMI cut +0.0281.

## Outcomes

| Model result | Reading | Next |
|---|---|---|
| lift > 0.1325 | Length caused the echo; on real text the model beats counting | Model lane continues on short windows; repeat once to confirm |
| 0 < lift <= 0.1325 | Length caused the echo, but counting is as good or better | Use the rule for segmentation |
| lift <= 0 with many groups | The model cuts, but worse than a naive cut on this material | Use the rule; model swap needs its own reason |
| echo: fewer than 20 groups for 190 words | Not length; the model does not attempt this material | Same |

Carried over: exit 124 or HTTP error is no result (rerun once); dropped + invented above 5% is inconclusive;
a margin under 0.02 either side of a threshold is not distinguishable on one sample.

## Result (added 2026-11-25 16:12:49 CST, after the run)

One run, 81s, exit 0, no signs dropped or invented. 2 groups for 190 words (45 signs, then 632 signs as one
string). F1 0, **lift −0.437**. Fourth row: echo. Length was not the cause; the model does not attempt
this material. The lookup rule (+0.1325) stands for segmentation with this model.
