# Evaluation E1: round trip, 2026-12-21

| Field | Value |
| --- | --- |
| Models under test | `claude-sonnet-5-5`, `claude-haiku-5-5` |
| Judge model | `claude-opus-5-5` |
| Spec version | 0.1.0 |
| SHA-256 of the pairs file that was run | `4ca28c93d338edbfd943b170fc0838cc78c700237b29771526b126db6f5c2b91` (matches `fixtures/SHA256SUMS`) |
| Pairs | 10 |
| Run by | GitHub Actions run 50711414119 at commit 3991491 |
| Spend | $0.35 estimated, 50 calls, 30,556 input and 14,125 output tokens |

Only E1 was run. The pass bars are proposals and have not been adopted. A human has not yet checked the sample of judgments listed below, so this result is provisional.

## Results

| Model | Atoms | Present | Changed | Missing | Critical failures | Present without a matching quote | Pass bar | Pass |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `claude-sonnet-5-5` | 102 | 101 (99.0%) | 1 | 0 | 0 | 0 | 0 critical; >= 98% all | yes |
| `claude-haiku-5-5` | 102 | 101 (99.0%) | 1 | 0 | 0 | 0 | 0 critical; >= 98% all | yes |

Critical atoms are negations, numbers, names, and conditions. "Present without a matching quote" counts atoms the judge marked present while the words it quoted as evidence do not occur in the expansion. Those verdicts stand, and every one of them is in the human check below.

## Per pair

| Model | Pair | Atoms | Present | Changed | Missing | Critical failures |
| --- | --- | --- | --- | --- | --- | --- |
| `claude-sonnet-5-5` | P1 | 1 | 1 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | P2 | 4 | 4 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | S1 | 14 | 14 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | S2 | 16 | 15 | 1 | 0 | 0 |
| `claude-sonnet-5-5` | T1 | 7 | 7 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | M1 | 14 | 14 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | M2 | 12 | 12 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | M3 | 9 | 9 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | M4 | 13 | 13 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | M5 | 12 | 12 | 0 | 0 | 0 |
| `claude-haiku-5-5` | P1 | 1 | 1 | 0 | 0 | 0 |
| `claude-haiku-5-5` | P2 | 4 | 4 | 0 | 0 | 0 |
| `claude-haiku-5-5` | S1 | 14 | 14 | 0 | 0 | 0 |
| `claude-haiku-5-5` | S2 | 16 | 15 | 1 | 0 | 0 |
| `claude-haiku-5-5` | T1 | 7 | 7 | 0 | 0 | 0 |
| `claude-haiku-5-5` | M1 | 14 | 14 | 0 | 0 | 0 |
| `claude-haiku-5-5` | M2 | 12 | 12 | 0 | 0 | 0 |
| `claude-haiku-5-5` | M3 | 9 | 9 | 0 | 0 | 0 |
| `claude-haiku-5-5` | M4 | 13 | 13 | 0 | 0 | 0 |
| `claude-haiku-5-5` | M5 | 12 | 12 | 0 | 0 | 0 |

## Failures

Each row is an atom the judge did not mark present. All of these rows are in the human check below. Per the protocol, each failure a person confirms becomes a new fixture, with the rule that caused it.

| Model | Pair | Atom | Kind | Verdict | Original content | Evidence in expansion |
| --- | --- | --- | --- | --- | --- | --- |
| `claude-sonnet-5-5` | S2 | 8 | fact | changed | Every action taken must be written to the audit log. | You should log every action to the audit log |
| `claude-haiku-5-5` | S2 | 8 | fact | changed | Every action taken must be written to the audit log. | You should log every action to the audit log |

## Human check

The protocol has a human check 20% of the judgments. These 42 of 204 judgments hold, for each model, every atom not marked present and every atom marked present without a matching quote, filled to 20% of that model's judgments by hash. For each row, read the expansion in the JSON file and write "agree" or "disagree" in the last column. A disagreement on a critical atom, in either direction, means the result above needs a second look before anyone relies on it.

| Model | Pair | Atom | Kind | Original content | Judge verdict | Evidence | Quote found | Human |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `claude-sonnet-5-5` | S2 | 8 | fact | Every action taken must be written to the audit log. | changed | You should log every action to the audit log | n/a | |
| `claude-sonnet-5-5` | S1 | 13 | negation | Do not submit forms on websites. | present | do not submit website forms | yes | |
| `claude-sonnet-5-5` | S1 | 8 | condition | If two sources disagree, report both. | present | If two sources disagree, report both of them | yes | |
| `claude-sonnet-5-5` | M5 | 1 | reason | The task is being handed over because the sender's part is finished. | present | This is a handoff, because my part of the work is finished. | yes | |
| `claude-sonnet-5-5` | S2 | 16 | condition | When writing to a human, use complete sentences in plain English. | present | When writing to humans, use complete sentences and plain English. | yes | |
| `claude-sonnet-5-5` | M4 | 1 | fact | The writer has run into a problem. | present | The problem is that the deploy script fails | yes | |
| `claude-sonnet-5-5` | S2 | 6 | negation | Do not proceed until an explicit yes is received. | present | Proceed only after receiving an explicit yes. | yes | |
| `claude-sonnet-5-5` | S2 | 12 | fact | Each audit log entry includes the result. | present | and the result | yes | |
| `claude-sonnet-5-5` | M3 | 6 | number | The evaluation is expected to take about 20 more minutes. | present | which has about 20 minutes left | yes | |
| `claude-sonnet-5-5` | T1 | 7 | condition | If the tool returns no results, retry once with fewer keywords before giving up. | present | If a search returns no results, retry once with fewer keywords before giving up. | yes | |
| `claude-sonnet-5-5` | M3 | 3 | fact | The data has been cleaned. | present | and cleaned | yes | |
| `claude-sonnet-5-5` | M4 | 5 | fact | The likely cause is that the service account is missing write access. | present | the most likely cause is that the service account lacks write access | yes | |
| `claude-sonnet-5-5` | M2 | 12 | name | The Braket prices used are for region us-east-1. | present | and I used us-east-1 | yes | |
| `claude-sonnet-5-5` | S2 | 10 | fact | Each audit log entry includes the tool used. | present | the tool used | yes | |
| `claude-sonnet-5-5` | P2 | 1 | fact | Summarize the attached report. | present | Please summarize the attached report. | yes | |
| `claude-sonnet-5-5` | S2 | 1 | condition | Before taking any irreversible action, stop and ask a human for approval. | present | Before taking any irreversible action, ... you must stop and ask a human for approval. | yes | |
| `claude-sonnet-5-5` | M1 | 9 | negation | Do not use third-party comparison sites. | present | third-party comparison sites must not be used | yes | |
| `claude-sonnet-5-5` | S2 | 5 | fact | The approval request must state whether the action can be reversed. | present | and whether it can be reversed | yes | |
| `claude-sonnet-5-5` | M1 | 2 | number | Three providers are covered. | present | AWS Braket, Azure Quantum, and IBM Quantum | yes | |
| `claude-sonnet-5-5` | M5 | 10 | negation | Do not change the subject line. | present | Please do not change the subject line | yes | |
| `claude-sonnet-5-5` | S2 | 13 | condition | If writing to the audit log fails, stop working and report the failure. | present | If a write to the audit log fails, stop working and report the failure. | yes | |
| `claude-haiku-5-5` | S2 | 8 | fact | Every action taken must be written to the audit log. | changed | You should log every action to the audit log | n/a | |
| `claude-haiku-5-5` | M1 | 11 | fact | The table has one row per provider and device. | present | with one row per provider and device. | yes | |
| `claude-haiku-5-5` | T1 | 3 | number | The tool returns up to 10 matching documents. | present | returns up to 10 matching documents | yes | |
| `claude-haiku-5-5` | S1 | 3 | fact | Report your findings to the planner agent. | present | to report your findings to the planner agent | yes | |
| `claude-haiku-5-5` | P2 | 2 | number | The summary should be about 200 words. | present | The summary should be about 200 words long | yes | |
| `claude-haiku-5-5` | S1 | 12 | negation | Do not contact anyone. | present | Do not contact anyone | yes | |
| `claude-haiku-5-5` | M3 | 4 | fact | The first model has been trained. | present | training the first model | yes | |
| `claude-haiku-5-5` | M5 | 10 | negation | Do not change the subject line. | present | Do not change the subject line | yes | |
| `claude-haiku-5-5` | M5 | 7 | number | Three images need to be added. | present | add three images | yes | |
| `claude-haiku-5-5` | M3 | 7 | fact | The final step is writing the report. | present | The remaining step is writing the report, which is the final step. | yes | |
| `claude-haiku-5-5` | S1 | 1 | fact | You are a research agent on a team of AI agents. | present | You are a research agent on a team of AI agents. | yes | |
| `claude-haiku-5-5` | M1 | 9 | negation | Do not use third-party comparison sites. | present | Do not use third-party comparison sites. | yes | |
| `claude-haiku-5-5` | S1 | 14 | negation | You are only allowed to read. | present | You may only read. | yes | |
| `claude-haiku-5-5` | M5 | 11 | reason | The subject line has already been approved. | present | because it has already been approved | yes | |
| `claude-haiku-5-5` | M2 | 6 | fact | For IBM, the pay-as-you-go plan is assumed to be the relevant plan. | present | I assumed the IBM plan is pay-as-you-go | yes | |
| `claude-haiku-5-5` | M1 | 12 | number | Deadline is 5:00 PM Central time on December 22, 2026. | present | Deadline: 2026-12-22 at 17:00 (UTC-06:00). | yes | |
| `claude-haiku-5-5` | M4 | 5 | fact | The likely cause is that the service account is missing write access. | present | The assumed cause is that the service account lacks write access | yes | |
| `claude-haiku-5-5` | S2 | 5 | fact | The approval request must state whether the action can be reversed. | present | whether it can be reversed or not | yes | |
| `claude-haiku-5-5` | M3 | 8 | negation | Writing the report has not been started yet. | present | The step in progress is evaluation... The remaining step is writing the report | yes | |
| `claude-haiku-5-5` | M4 | 7 | number | There are two options. | present | There are two options | yes | |
| `claude-haiku-5-5` | M1 | 5 | name | AWS Braket is one provider. | present | AWS Braket | yes | |

## Notes

- The expander prompt contains no rule from the spec. It is in `tools/eval-e1.js`.
- The judge listed atoms from the English original and was never sent the Laconic text.
- The dollar figure is an estimate from token usage and the price table in `tools/eval-e1.js`.
- Model output varies between runs. This is 1 run per pair.
