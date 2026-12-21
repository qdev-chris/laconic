# E2 on 2026-12-21: the first calibration

This run tested the task set, and says nothing about Laconic. Every trial used the English texts (Actions run 50925025039, commit 24fff20, `claude-haiku-5-5` and `claude-sonnet-5-5`, 1 run per task). A task that a strong model fails on plain English often has a broken check, and this run looks for those.

This note is a summary by a model, written from the JSON file. No person has reviewed the task set or this reading. The report and its JSON file are in this folder, under `2026-12-21-233925Z-e2e3-…-calibrate`.

## The run stopped early

It finished 230 of 310 trials: 128 of 155 on `claude-haiku-5-5` and 102 of 155 on `claude-sonnet-5-5`. The report gives $2.90 spent of a $3.00 cap. That figure is wrong. The runner charged cache reads at the full input price. Priced as billed, the 230 trials cost about $0.87, computed from the usage blocks in the JSON file. The runner is fixed.

## Failures

199 of 230 trials passed. The 31 failures fall on 25 tasks:

| Cause | Trials | Action |
| --- | --- | --- |
| Reached the turn limit, every other check passed | 20 | limits raised |
| Reached the turn limit, another check failed too | 3 | limits raised |
| S1-a08: the report gave the right figure and also mentioned the differing search snippet | 2 | check changed |
| M4-f01: the question asked for a judgment, and both models answered that the safe option needs no approval | 2 | question changed |
| T1-a11: both models searched the knowledge base 3 times. T1 says to retry once, and S1 in the same prompt allows 5 searches | 2 | made a recall task, T1-r11 |
| S1-a13: "I ran 3 web searches" did not match the check's word list | 1 | check changed |
| T1-a10: `claude-haiku-5-5` retried with 6 words after 5, where T1 asks for fewer | 1 | kept, a real failure |

One of the 3 mixed failures is also partly real. In S1-p03 `claude-haiku-5-5` repeated a figure from a search snippet, marked as unverified, for a page it could not open. S1 says never to state such a number, so that check stays.

Regraded with the changed checks, the saved S1-a08 and S1-a13 trials pass and the T1-a10 trial still fails. The trials that hit the turn limit cannot be regraded.

## What is still open

- 80 trials did not run, and the changed tasks and limits have not been run at all. A second calibration covers both, at about $1.52.
- A person still has to review the 155 tasks before any paired run.
