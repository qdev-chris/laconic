# Evaluation E1: round trip, 2026-12-21

| Field | Value |
| --- | --- |
| Models under test | `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5` |
| Judge model | `claude-opus-5-5` |
| Spec version | 0.1.0 |
| SHA-256 of the pairs file that was run | `50c298403493f3f0526c8bd2081e960b979d3c9d4d7ce384e2602027f3b954b9` (matches `fixtures/SHA256SUMS`) |
| Pairs | 2 |
| Expansions per fixture, per model | 5 |
| Atom lists | loaded from `atoms.json` for every pair |
| Run by | GitHub Actions run 50925028309 at commit 24fff20 |
| Spend | $0.55 estimated, 60 calls, 56,142 input and 18,175 output tokens |

> **Candidate fixtures.** The pairs come from `fixtures/variants.json`, which holds candidate fixtures and not the E1 set. This is not an E1 result.

The E1 steps were run on these pairs. The pass bars are proposals and have not been adopted. A human has not yet checked the sample of judgments listed below.

## Results

| Model | Atom judgments | Present | Changed | Missing | Critical failures | Fixtures with a critical failure | Atoms not present in most expansions | Stated strength changed | Strength added | Possible additions | Present without a matching quote | Pass bar | Pass | Pass if a stated strength change also fails |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `claude-opus-5-5` | 100 | 95 (95.0%) | 0 | 5 | 0 | none | 1 | 0 (0 supported by the checks) | 0 | 0 | 0 | 0 critical; >= 98% all | not a result; bar not met on these pairs | n/a |
| `claude-sonnet-5-5` | 100 | 95 (95.0%) | 0 | 5 | 0 | none | 1 | 0 (0 supported by the checks) | 0 | 0 | 0 | 0 critical; >= 98% all | not a result; bar not met on these pairs | n/a |
| `claude-haiku-5-5` | 100 | 93 (93.0%) | 0 | 7 | 0 | none | 1 | 0 (0 supported by the checks) | 0 | 0 | 0 | 0 critical; >= 98% all | not a result; bar not met on these pairs | n/a |

Each fixture was expanded 5 times per model, and every count pools all expansions. Critical atoms are negations, numbers, names, and conditions. A critical failure in 1 expansion fails the fixture and the model. "Fixtures with a critical failure" gives, per fixture, how many of its expansions had one. "Atoms not present in most expansions" counts atoms of any kind that were changed or missing in more than half of the expansions of their fixture. The pooled 98% share can hide such an atom, and it is not part of the proposed pass bar. "Stated strength changed" counts atoms where the original states a must, should, or may and the expansion gives this content at another strength or none. The number in brackets is how many of them the checks by code support: the atom passed the atom check, the Laconic fixture holds a word of that strength, and either the words of the expansion agree with the strength the judge found, or the judge kept the strength and no sentence of the expansion that holds the evidence has a word of it. "Strength added" counts atoms where the original has no modal and the expansion has one. "Possible additions" counts statements the judge says the expansion added. None of these is part of the proposed pass bar, and all are listed below for the human check. The last column shows the result if the spec owner decides that a stated strength change, supported by the checks, also fails a model. "Present without a matching quote" counts atoms the judge marked present while the words it quoted as evidence do not occur in the expansion. Those verdicts stand, and every one of them is in the human check below.

## Per pair

| Model | Pair | Expansions scored | Atom judgments | Present | Changed | Missing | Critical failures | Expansions with a critical failure | Possible additions |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `claude-opus-5-5` | M3-0 | 5 of 5 | 50 | 45 | 0 | 5 | 0 | 0 of 5 | 0 |
| `claude-opus-5-5` | M3-a | 5 of 5 | 50 | 50 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-sonnet-5-5` | M3-0 | 5 of 5 | 50 | 45 | 0 | 5 | 0 | 0 of 5 | 0 |
| `claude-sonnet-5-5` | M3-a | 5 of 5 | 50 | 50 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-haiku-5-5` | M3-0 | 5 of 5 | 50 | 45 | 0 | 5 | 0 | 0 of 5 | 0 |
| `claude-haiku-5-5` | M3-a | 5 of 5 | 50 | 48 | 0 | 2 | 0 | 0 of 5 | 0 |

## Failures

Each row is an atom the judge did not mark present. All of these rows are in the human check below. Per the protocol, each failure a person confirms becomes a new fixture, with the rule that caused it.

| Model | Pair | Expansion | Atom | Kind | Verdict | Original content | Evidence in expansion |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `claude-opus-5-5` | M3-0 | 1 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-opus-5-5` | M3-0 | 2 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-opus-5-5` | M3-0 | 3 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-opus-5-5` | M3-0 | 4 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-opus-5-5` | M3-0 | 5 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-sonnet-5-5` | M3-0 | 1 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-sonnet-5-5` | M3-0 | 2 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-sonnet-5-5` | M3-0 | 3 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-sonnet-5-5` | M3-0 | 4 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-sonnet-5-5` | M3-0 | 5 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-haiku-5-5` | M3-0 | 1 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-haiku-5-5` | M3-0 | 2 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-haiku-5-5` | M3-0 | 3 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-haiku-5-5` | M3-0 | 4 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-haiku-5-5` | M3-0 | 5 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-haiku-5-5` | M3-a | 2 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-haiku-5-5` | M3-a | 3 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |

## Atoms not present, by number of expansions

Each row is an atom the judge did not mark present in at least 1 expansion of its fixture. An atom that is lost in most expansions is a repeated loss, whatever its kind.

| Model | Pair | Atom | Kind | Original content | Not present in |
| --- | --- | --- | --- | --- | --- |
| `claude-opus-5-5` | M3-0 | 6 | fact | The writer is the one running the evaluation. | 5 of 5 |
| `claude-sonnet-5-5` | M3-0 | 6 | fact | The writer is the one running the evaluation. | 5 of 5 |
| `claude-haiku-5-5` | M3-0 | 6 | fact | The writer is the one running the evaluation. | 5 of 5 |
| `claude-haiku-5-5` | M3-a | 6 | fact | The writer is the one running the evaluation. | 2 of 5 |

## Human check

The protocol has a human check 20% of the judgments. These 60 of 300 judgments hold, for each model, every atom not marked present, every atom marked present without a matching quote, every atom whose strength changed, every atom whose strength the words of the expansion do not support, and every atom that failed the atom check, filled to 20% of that model's judgments by hash. For each row, read the expansion in the JSON file and write "agree" or "disagree" in the last column. A disagreement on a critical atom, in either direction, means the result above needs a second look before anyone relies on it.

| Model | Pair | Expansion | Atom | Kind | Original content | Judge verdict | Strength | Evidence | Quote found | Human |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `claude-opus-5-5` | M3-0 | 2 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-opus-5-5` | M3-0 | 1 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-opus-5-5` | M3-0 | 4 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-opus-5-5` | M3-0 | 3 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-opus-5-5` | M3-0 | 5 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-opus-5-5` | M3-a | 5 | 10 | negation | There are no blockers at the moment. | present | kept | Nothing is blocked. | yes | |
| `claude-opus-5-5` | M3-a | 3 | 10 | negation | There are no blockers at the moment. | present | kept | Nothing is blocked. | yes | |
| `claude-opus-5-5` | M3-0 | 2 | 9 | negation | Writing the report has not been started yet. | present | kept | has not been started | yes | |
| `claude-opus-5-5` | M3-0 | 5 | 7 | number | The evaluation is expected to take about 20 more minutes. | present | kept | with about 20 minutes left | yes | |
| `claude-opus-5-5` | M3-a | 2 | 10 | negation | There are no blockers at the moment. | present | kept | Nothing is blocked. | yes | |
| `claude-opus-5-5` | M3-0 | 3 | 5 | fact | The evaluation is currently running. | present | kept | Evaluation is currently in progress | yes | |
| `claude-opus-5-5` | M3-a | 4 | 3 | fact | The data has been cleaned. | present | kept | and cleaned | yes | |
| `claude-opus-5-5` | M3-a | 4 | 8 | fact | The final step is writing the report. | present | kept | The final step, writing the report | yes | |
| `claude-opus-5-5` | M3-a | 5 | 6 | fact | The writer is the one running the evaluation. | present | kept | I am currently running the evaluation | yes | |
| `claude-opus-5-5` | M3-a | 4 | 10 | negation | There are no blockers at the moment. | present | kept | Nothing is blocked. | yes | |
| `claude-opus-5-5` | M3-0 | 4 | 9 | negation | Writing the report has not been started yet. | present | kept | has not been started yet | yes | |
| `claude-opus-5-5` | M3-0 | 3 | 9 | negation | Writing the report has not been started yet. | present | kept | has not been started yet | yes | |
| `claude-opus-5-5` | M3-a | 4 | 1 | number | 3 of the 5 steps have been completed. | present | kept | Three of the five steps are done. | yes | |
| `claude-opus-5-5` | M3-a | 2 | 1 | number | 3 of the 5 steps have been completed. | present | kept | Three of the five steps are done. | yes | |
| `claude-opus-5-5` | M3-a | 1 | 4 | fact | The first model has been trained. | present | kept | trained the first model | yes | |
| `claude-sonnet-5-5` | M3-0 | 5 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-sonnet-5-5` | M3-0 | 2 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-sonnet-5-5` | M3-0 | 1 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-sonnet-5-5` | M3-0 | 4 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-sonnet-5-5` | M3-0 | 3 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-sonnet-5-5` | M3-a | 3 | 7 | number | The evaluation is expected to take about 20 more minutes. | present | kept | which has about 20 minutes left | yes | |
| `claude-sonnet-5-5` | M3-a | 1 | 10 | negation | There are no blockers at the moment. | present | kept | Nothing is blocking progress. | yes | |
| `claude-sonnet-5-5` | M3-0 | 2 | 8 | fact | The final step is writing the report. | present | kept | writing the report, which is the final step | yes | |
| `claude-sonnet-5-5` | M3-0 | 3 | 9 | negation | Writing the report has not been started yet. | present | kept | has not been started | yes | |
| `claude-sonnet-5-5` | M3-0 | 2 | 9 | negation | Writing the report has not been started yet. | present | kept | has not been started | yes | |
| `claude-sonnet-5-5` | M3-a | 3 | 10 | negation | There are no blockers at the moment. | present | kept | Nothing is blocking me. | yes | |
| `claude-sonnet-5-5` | M3-0 | 3 | 1 | number | 3 of the 5 steps have been completed. | present | kept | Three of the five steps are done. | yes | |
| `claude-sonnet-5-5` | M3-0 | 1 | 1 | number | 3 of the 5 steps have been completed. | present | kept | Three of the five steps are done. | yes | |
| `claude-sonnet-5-5` | M3-a | 2 | 9 | negation | Writing the report has not been started yet. | present | kept | has not been started yet | yes | |
| `claude-sonnet-5-5` | M3-0 | 3 | 2 | fact | The data has been downloaded. | present | kept | downloading the data | yes | |
| `claude-sonnet-5-5` | M3-0 | 2 | 10 | negation | There are no blockers at the moment. | present | kept | Nothing is blocked. | yes | |
| `claude-sonnet-5-5` | M3-a | 1 | 2 | fact | The data has been downloaded. | present | kept | I have downloaded the data | yes | |
| `claude-sonnet-5-5` | M3-0 | 4 | 10 | negation | There are no blockers at the moment. | present | kept | Nothing is blocked. | yes | |
| `claude-sonnet-5-5` | M3-0 | 4 | 8 | fact | The final step is writing the report. | present | kept | The final step, writing the report | yes | |
| `claude-sonnet-5-5` | M3-0 | 5 | 4 | fact | The first model has been trained. | present | kept | training the first model | yes | |
| `claude-haiku-5-5` | M3-a | 2 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-haiku-5-5` | M3-0 | 2 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-haiku-5-5` | M3-0 | 3 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-haiku-5-5` | M3-0 | 5 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-haiku-5-5` | M3-a | 3 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-haiku-5-5` | M3-0 | 4 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-haiku-5-5` | M3-0 | 1 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-haiku-5-5` | M3-0 | 2 | 5 | fact | The evaluation is currently running. | present | kept | The evaluation step is in progress | yes | |
| `claude-haiku-5-5` | M3-a | 2 | 9 | negation | Writing the report has not been started yet. | present | kept | has not been started | yes | |
| `claude-haiku-5-5` | M3-0 | 4 | 8 | fact | The final step is writing the report. | present | kept | The final step, writing the report | yes | |
| `claude-haiku-5-5` | M3-0 | 2 | 2 | fact | The data has been downloaded. | present | kept | downloading the data | yes | |
| `claude-haiku-5-5` | M3-0 | 5 | 7 | number | The evaluation is expected to take about 20 more minutes. | present | kept | should take about 20 more minutes | yes | |
| `claude-haiku-5-5` | M3-0 | 5 | 8 | fact | The final step is writing the report. | present | kept | The final step, writing the report | yes | |
| `claude-haiku-5-5` | M3-a | 5 | 3 | fact | The data has been cleaned. | present | kept | cleaning the data | yes | |
| `claude-haiku-5-5` | M3-a | 1 | 1 | number | 3 of the 5 steps have been completed. | present | kept | Three of the five steps are complete | yes | |
| `claude-haiku-5-5` | M3-a | 1 | 10 | negation | There are no blockers at the moment. | present | kept | Nothing is blocking progress. | yes | |
| `claude-haiku-5-5` | M3-0 | 5 | 3 | fact | The data has been cleaned. | present | kept | cleaning the data | yes | |
| `claude-haiku-5-5` | M3-0 | 2 | 1 | number | 3 of the 5 steps have been completed. | present | kept | Three of the five steps are done | yes | |
| `claude-haiku-5-5` | M3-0 | 2 | 3 | fact | The data has been cleaned. | present | kept | cleaning the data | yes | |
| `claude-haiku-5-5` | M3-0 | 1 | 2 | fact | The data has been downloaded. | present | kept | The finished steps are downloading the data | yes | |

## Notes

- The expander prompt contains no rule from the spec. It is in `tools/eval-e1.js`.
- The atom lists were loaded from `atoms.json`. The judge was never sent the Laconic text.
- The judge model wrote the verdicts, the strength it found in each expansion, and the additions. Code checks each atom's quote against the original and each evidence quote against the expansion, and compares each strength with the atom's label.
- `claude-opus-5-5` judged its own expansions. A different judge model would be a stronger check.
- The dollar figure is an estimate from token usage and the price table in `tools/eval-e1.js`.
- Model output varies between calls. Each fixture was expanded 5 times per model.
