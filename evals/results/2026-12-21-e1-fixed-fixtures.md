# E1 on 2026-12-21: the run on the fixed fixtures

One run was made at 13:56 UTC (Actions run 50813428134) at commit 22e06c0. It used the fixtures after the changes of PR #8: the M3 line `todo: write report (final step, not started)`, the P2 line without `must:`, and the S1 "only allowed to read" atom at no modal. Each fixture was expanded 5 times per model, with the atom lists in `fixtures/atoms.json` and `claude-opus-5-5` as judge. The estimated spend was $3.17.

This note is a summary by a model, written from the report. No person has done the human check, the pass bar is still a proposal, and the atom lists have had a model review only. The report and its JSON file are in this folder: `2026-12-21-135636Z-e1-claude-opus-5-5+claude-sonnet-5-5+claude-haiku-5-5.md` and `.json`.

| Model | Present | Critical failures | Proposed bar | Stricter reading |
| --- | --- | --- | --- | --- |
| `claude-opus-5-5` | 555 of 560 (99.1%) | 0 | met | not met |
| `claude-sonnet-5-5` | 555 of 560 (99.1%) | 0 | met | not met |
| `claude-haiku-5-5` | 555 of 560 (99.1%) | 0 | met | not met |

## Compared with the 11:20 run

- The 2 critical failures of the 11:20 run did not recur. The M3 "not started" atom was present in 15 of 15 expansions, against a loss in 1 of 15 before the fix. The `claude-opus-5-5` M5 failure ("the editor should be asked to confirm it") did not recur in 5 expansions; it had appeared in 1 of 5.
- Every atom not present is the M3 actor, "The writer is the one running the evaluation". It was missing in 14 of 15 expansions and changed in 1, where `claude-sonnet-5-5` wrote "The team is currently working on the evaluation". The Laconic M3 line leaves out the actor, so the loss is on the writer side. The candidate fixture M3-a keeps the actor and is the next test.
- The `claude-opus-5-5` loss of "I've run into a problem" in M4 (3 of 5 before) did not recur.
- Stated strength changes that the checks support: 2, 10 and 5 (6 counted, 5 supported for `claude-haiku-5-5`). Most are "should" read as a bare instruction: S1 "You should always prefer primary sources" became "Always prefer primary sources", and T1 "You should use this tool before searching the public web" became "Use it before a public web search". Once, `claude-haiku-5-5` wrote "should never state a number" for the S1 "must never" rule; the checks did not support that row, because the Laconic holds `must`. Under the stricter reading, where a supported strength change also fails, no model passes.
- Added strength (a modal where the original has none) stays common: 36, 19 and 16 atoms, for example P2 "Include the three main risks" read as "it should include the three main risks".

## What this run does not show

- No person has checked the judgments. `claude-opus-5-5` judged its own expansions.
- 10 fixtures, 3 Claude models, 1 judge. The result says nothing about other models or other text.
- E1 tests whether a reader recovers the content. Whether agents complete tasks as well is E2, which has not been run.
