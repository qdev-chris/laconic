# E1 on 2026-12-21: 5 expansions per fixture, and the candidate fixtures

Two runs were made at 11:20 and 11:34 UTC, at commit 0696a3e. Both used 5 expansions per fixture per model and the atom lists in `fixtures/atoms.json`. This note reads them together. It is a summary by a model, written from the two reports. No person has done the human check for either run, the pass bar is still a proposal, and the atom lists have had a model review only.

| Run (UTC) | Fixtures | Models under test | Judge | Estimated spend |
| --- | --- | --- | --- | --- |
| 11:20 (Actions run 50786342326) | E1 set, 10 pairs | `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5` | `claude-opus-5-5` | $3.20 |
| 11:34 (Actions run 50786359109) | `fixtures/variants.json`, 7 pairs | same | `claude-opus-5-5` | $2.63 |

The reports in this folder were copied from the job logs. The JSON files, which hold the expansions, are in each run's uploaded files on GitHub and are not committed here. The atom lists differ from the earlier runs, so these counts cannot be compared with the 02:04, 03:01 and 03:11 runs.

## E1 set

| Model | Present | Critical failures | Proposed bar | Stricter reading |
| --- | --- | --- | --- | --- |
| `claude-opus-5-5` | 551 of 560 (98.4%) | 1, in M5 (1 of 5 expansions) | not met | not met |
| `claude-sonnet-5-5` | 554 of 560 (98.9%) | 1, in M3 (1 of 5) | not met | not met |
| `claude-haiku-5-5` | 553 of 560 (98.8%) | 0 | met | not met |

- All 3 models lost the M3 actor ("I am currently running the evaluation") in 5 of 5 expansions. `claude-sonnet-5-5` wrote "The team is currently working on evaluation" twice.
- `claude-opus-5-5` left out "I've run into a problem" from M4 in 3 of 5 expansions.
- The `claude-opus-5-5` critical failure in M5 turns "confirm with the editor once scheduled" into "the editor should be asked to confirm it", so the reader no longer does the confirming.
- The `claude-sonnet-5-5` critical failure in M3 turns "has not been started yet" into "has yet to be done". See the M3 fixture section below.
- "Put the results into a table" in M1 came back as "The output should be a table" in 14 of 15 expansions. This is an added strength and is not part of the bar.
- The stricter reading fails all 3 models on stated strength changes that the checks support (2, 8 and 6 of them).

## Candidate fixtures

Each row gives the number of expansions, out of 5, that lost the content.

| Content | Model | Control | Candidate |
| --- | --- | --- | --- |
| M3 actor | `claude-opus-5-5` | 5 | 0 (M3-a) |
| M3 actor | `claude-sonnet-5-5` | 5 | 0 (M3-a) |
| M3 actor | `claude-haiku-5-5` | 5 | 3 (M3-a) |
| M4 "I've run into a problem" | `claude-opus-5-5` | 3 | 1 (M4-a) |
| M4 the reader chooses | all 3 | 0 | 0 (M4-a) |
| M5 handoff | all 3 | 0 | 0 (M5-a), 0 (M5-b) |

- Naming the actor in M3-a stopped the actor loss for `claude-opus-5-5` and `claude-sonnet-5-5` and cut it to 3 of 5 for `claude-haiku-5-5`. Adopting it needs an exception to SPEC.md section 3.1.
- The losses that led to M4-a and M5-a/M5-b did not occur in 5 expansions of the controls, so these runs give no evidence for or against those candidates.
- `claude-haiku-5-5` had 1 critical failure in M4-a: "the writer cannot continue until the reader decides" became "the decision is blocked until one is made".

## The M3 fixture

Most critical failures in M3 and its variants are on 1 atom, "Writing the report has not been started yet". The Laconic text says `todo: write report (final step)`. That line states the report is not done. It does not state that the report has not been started. Expansions such as "still needs to be done" are a faithful reading of the Laconic text, and the judge marks them changed or missing. Either the fixture should say the report is not started, or the atom should be dropped. Until that is settled, a pass or fail on M3 does not say much about the models.

## Decisions for the spec owner

1. Fix the M3 fixture or drop its "not started" atom.
2. Adopt M3-a as a rule, with an exception to SPEC.md section 3.1, or test it further.
3. Keep or drop M4-a, M5-a and M5-b, which showed no effect here.
4. Have a person read `fixtures/atoms.json` and do the human check listed in each report.
