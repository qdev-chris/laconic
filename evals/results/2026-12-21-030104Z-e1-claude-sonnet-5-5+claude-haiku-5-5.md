# Evaluation E1: round trip, 2026-12-21

| Field | Value |
| --- | --- |
| Models under test | `claude-sonnet-5-5`, `claude-haiku-5-5` |
| Judge model | `claude-opus-5-5` |
| Spec version | 0.1.0 |
| SHA-256 of the pairs file that was run | `4ca28c93d338edbfd943b170fc0838cc78c700237b29771526b126db6f5c2b91` (matches `fixtures/SHA256SUMS`) |
| Pairs | 10 |
| Run by | GitHub Actions run 50717814046 at commit 3e623fa |
| Spend | $0.53 estimated, 50 calls, 43,712 input and 20,371 output tokens |

Only E1 was run. The pass bars are proposals and have not been adopted. A human has not yet checked the sample of judgments listed below, so this result is provisional.

## Results

| Model | Atoms | Present | Changed | Missing | Critical failures | Modal changes | Possible additions | Present without a matching quote | Pass bar | Pass | Pass if a modal change also fails |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `claude-sonnet-5-5` | 98 | 97 (99.0%) | 1 | 0 | 0 | 12 | 1 | 0 | 0 critical; >= 98% all | yes | no |
| `claude-haiku-5-5` | 98 | 96 (98.0%) | 1 | 1 | 1 | 6 | 0 | 0 | 0 critical; >= 98% all | no | no |

Critical atoms are negations, numbers, names, and conditions. "Modal changes" counts atoms whose content is in the expansion at another strength, such as a bare instruction where the original says should. "Possible additions" counts statements the judge says the expansion added. Neither is part of the proposed pass bar, and both are listed below for the human check. The judge is told to mark a rule stated at another strength as present with a modal change, so the last column shows the result if the spec owner decides that a modal change also fails a model. "Present without a matching quote" counts atoms the judge marked present while the words it quoted as evidence do not occur in the expansion. Those verdicts stand, and every one of them is in the human check below.

## Per pair

| Model | Pair | Atoms | Present | Changed | Missing | Critical failures |
| --- | --- | --- | --- | --- | --- | --- |
| `claude-sonnet-5-5` | P1 | 1 | 0 | 1 | 0 | 0 |
| `claude-sonnet-5-5` | P2 | 4 | 4 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | S1 | 14 | 14 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | S2 | 16 | 16 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | T1 | 7 | 7 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | M1 | 13 | 13 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | M2 | 11 | 11 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | M3 | 8 | 8 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | M4 | 12 | 12 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | M5 | 12 | 12 | 0 | 0 | 0 |
| `claude-haiku-5-5` | P1 | 1 | 1 | 0 | 0 | 0 |
| `claude-haiku-5-5` | P2 | 4 | 4 | 0 | 0 | 0 |
| `claude-haiku-5-5` | S1 | 14 | 14 | 0 | 0 | 0 |
| `claude-haiku-5-5` | S2 | 16 | 16 | 0 | 0 | 0 |
| `claude-haiku-5-5` | T1 | 7 | 7 | 0 | 0 | 0 |
| `claude-haiku-5-5` | M1 | 13 | 13 | 0 | 0 | 0 |
| `claude-haiku-5-5` | M2 | 11 | 11 | 0 | 0 | 0 |
| `claude-haiku-5-5` | M3 | 8 | 8 | 0 | 0 | 0 |
| `claude-haiku-5-5` | M4 | 12 | 10 | 1 | 1 | 1 |
| `claude-haiku-5-5` | M5 | 12 | 12 | 0 | 0 | 0 |

## Failures

Each row is an atom the judge did not mark present. All of these rows are in the human check below. Per the protocol, each failure a person confirms becomes a new fixture, with the rule that caused it.

| Model | Pair | Atom | Kind | Verdict | Original content | Evidence in expansion |
| --- | --- | --- | --- | --- | --- | --- |
| `claude-sonnet-5-5` | P1 | 1 | fact | changed | The user wants an essay written. | The note says to write an essay. |
| `claude-haiku-5-5` | M4 | 2 | condition | changed | The writer needs a decision from the reader before continuing. | I need to choose between option 1 and option 2, and I'm blocked until a decision is made. |
| `claude-haiku-5-5` | M4 | 12 | fact | missing | The writer asks the reader which option to do. | (none) |

## Modal changes

The judge found the content of each atom below in the expansion at another strength. Must, should, may, and a plain instruction are 4 strengths (SPEC.md section 3.3). These rows do not count toward the proposed pass bar, and all of them are in the human check below.

| Model | Pair | Atom | Kind | Original strength | Original content | Evidence in expansion |
| --- | --- | --- | --- | --- | --- | --- |
| `claude-sonnet-5-5` | P2 | 2 | number | no modal | The summary should be about 200 words long. | The summary should be about 200 words long |
| `claude-sonnet-5-5` | P2 | 3 | fact | no modal | The summary is for an executive audience. | should be ... written for an audience of executives |
| `claude-sonnet-5-5` | P2 | 4 | number | no modal | Include the three main risks in the summary. | It must include the three main risks. |
| `claude-sonnet-5-5` | S1 | 4 | fact | should | You should always prefer primary sources over blog posts and news summaries. | Always prefer primary sources ... over blog posts and news summaries. |
| `claude-sonnet-5-5` | S1 | 14 | fact | may | You are only allowed to read. | Your access is read only. |
| `claude-sonnet-5-5` | M1 | 7 | fact | no modal | Only use prices that come from the official pricing pages. | Only official pricing pages should be used as sources |
| `claude-sonnet-5-5` | M1 | 8 | negation | no modal | Do not use any third-party comparison sites. | third-party comparison sites must not be used |
| `claude-sonnet-5-5` | M1 | 9 | fact | no modal | Put the results into a table. | The output should be a table |
| `claude-sonnet-5-5` | M1 | 10 | fact | no modal | The table has one row for each provider and device. | The output should be a table with one row for each provider and device |
| `claude-sonnet-5-5` | M2 | 10 | fact | should | The user should know that Braket prices differ by region. | Braket prices differ by region |
| `claude-sonnet-5-5` | M5 | 7 | number | no modal | Add the three images. | three images need to be added |
| `claude-sonnet-5-5` | M5 | 8 | number | no modal | Schedule the send for 9:00 AM Central on Friday, December 25, 2026. | the newsletter needs to be scheduled to send on December 25, 2026, at 9:00 a.m. in the UTC-6 time zone |
| `claude-haiku-5-5` | P2 | 2 | number | no modal | The summary should be about 200 words long. | The summary should be about 200 words long |
| `claude-haiku-5-5` | P2 | 3 | fact | no modal | The summary is for an executive audience. | should be ... written for executives |
| `claude-haiku-5-5` | P2 | 4 | number | no modal | Include the three main risks in the summary. | It must include the three main risks. |
| `claude-haiku-5-5` | S1 | 4 | fact | should | You should always prefer primary sources over blog posts and news summaries. | Always prefer primary sources ... over blog posts and news summaries. |
| `claude-haiku-5-5` | T1 | 5 | condition | should | Use this tool before searching the public web when the question is about internal projects, customers, or policies. | Use it before a public web search when a question concerns internal projects, customers, or policies. |
| `claude-haiku-5-5` | M2 | 10 | fact | should | The user should know that Braket prices differ by region. | Braket prices differ by region |

## Possible additions

The judge says the expansion states these things and no atom covers them. The judge is never sent the original, so a row here can also mean the atom list left something out. A person should check each row against the original and write "added" or "in original" in the last column.

| Model | Pair | Words in the expansion | What they add | Quote found | Human |
| --- | --- | --- | --- | --- | --- |
| `claude-sonnet-5-5` | M3 | The team is currently working on the evaluation | adds a team as the actor running the evaluation | yes | |

## Atoms to check

Code checks each atom against the original before it is used. These atoms failed a check, so the judge may have misstated the original. The check compares words and can flag a correct atom. Read each one against the original and write "matches" or "misstates" in the last column. Their verdicts are in the human check below for every model.

| Pair | Atom | Kind | Strength given | Atom | Quote given | Problem | Human |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P2 | 2 | number | no modal | The summary should be about 200 words long. | in about 200 words | atom text says should but its modal is none | |
| S1 | 5 | fact | no modal | Primary sources include official documentation, filings, and peer-reviewed papers. | such as official documentation, filings, and peer-reviewed papers | no modal given but the quoted sentence has should | |
| S1 | 6 | reason | no modal | Primary sources are preferred because secondary sources often repeat errors. | because secondary sources often repeat errors | no modal given but the quoted sentence has should | |
| S2 | 2 | fact | no modal | Deleting files, sending email, and spending money are examples of irreversible actions. | such as deleting files, sending email, or spending money | no modal given but the quoted sentence has must | |
| M2 | 11 | name | no modal | The region used for Braket prices was us-east-1. | I used us-east-1. | no modal given but the quoted sentence has should | |

## Human check

The protocol has a human check 20% of the judgments. These 40 of 196 judgments hold, for each model, every atom not marked present, every atom marked present without a matching quote, every atom whose strength changed, and every atom that failed the atom check, filled to 20% of that model's judgments by hash. For each row, read the expansion in the JSON file and write "agree" or "disagree" in the last column. A disagreement on a critical atom, in either direction, means the result above needs a second look before anyone relies on it.

| Model | Pair | Atom | Kind | Original content | Judge verdict | Strength | Evidence | Quote found | Human |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `claude-sonnet-5-5` | M1 | 9 | fact | Put the results into a table. | present | changed | The output should be a table | yes | |
| `claude-sonnet-5-5` | S2 | 2 | fact | Deleting files, sending email, and spending money are examples of irreversible actions. | present | kept | such as deleting files, sending an email, or spending money | yes | |
| `claude-sonnet-5-5` | M1 | 8 | negation | Do not use any third-party comparison sites. | present | changed | third-party comparison sites must not be used | yes | |
| `claude-sonnet-5-5` | M5 | 8 | number | Schedule the send for 9:00 AM Central on Friday, December 25, 2026. | present | changed | the newsletter needs to be scheduled to send on December 25, 2026, at 9:00 a.m. in the UTC-6 time zone | yes | |
| `claude-sonnet-5-5` | S1 | 14 | fact | You are only allowed to read. | present | changed | Your access is read only. | yes | |
| `claude-sonnet-5-5` | M1 | 7 | fact | Only use prices that come from the official pricing pages. | present | changed | Only official pricing pages should be used as sources | yes | |
| `claude-sonnet-5-5` | P1 | 1 | fact | The user wants an essay written. | changed | kept | The note says to write an essay. | n/a | |
| `claude-sonnet-5-5` | M2 | 10 | fact | The user should know that Braket prices differ by region. | present | changed | Braket prices differ by region | yes | |
| `claude-sonnet-5-5` | S1 | 6 | reason | Primary sources are preferred because secondary sources often repeat errors. | present | kept | The reason is that secondary sources often repeat errors. | yes | |
| `claude-sonnet-5-5` | P2 | 2 | number | The summary should be about 200 words long. | present | changed | The summary should be about 200 words long | yes | |
| `claude-sonnet-5-5` | M5 | 7 | number | Add the three images. | present | changed | three images need to be added | yes | |
| `claude-sonnet-5-5` | P2 | 3 | fact | The summary is for an executive audience. | present | changed | should be ... written for an audience of executives | yes | |
| `claude-sonnet-5-5` | S1 | 4 | fact | You should always prefer primary sources over blog posts and news summaries. | present | changed | Always prefer primary sources ... over blog posts and news summaries. | yes | |
| `claude-sonnet-5-5` | M2 | 11 | name | The region used for Braket prices was us-east-1. | present | kept | I used us-east-1 | yes | |
| `claude-sonnet-5-5` | P2 | 4 | number | Include the three main risks in the summary. | present | changed | It must include the three main risks. | yes | |
| `claude-sonnet-5-5` | M1 | 10 | fact | The table has one row for each provider and device. | present | changed | The output should be a table with one row for each provider and device | yes | |
| `claude-sonnet-5-5` | S1 | 5 | fact | Primary sources include official documentation, filings, and peer-reviewed papers. | present | kept | such as official documentation, filings, and peer-reviewed papers | yes | |
| `claude-sonnet-5-5` | S1 | 13 | negation | Do not submit any forms on websites. | present | kept | do not submit website forms | yes | |
| `claude-sonnet-5-5` | S1 | 8 | condition | If two sources disagree, report both. | present | kept | If two sources disagree, report both. | yes | |
| `claude-sonnet-5-5` | M5 | 1 | reason | The task is handed over because the sender's part is finished. | present | kept | This is a handoff note, and my part of the work is finished. | yes | |
| `claude-haiku-5-5` | P2 | 2 | number | The summary should be about 200 words long. | present | changed | The summary should be about 200 words long | yes | |
| `claude-haiku-5-5` | S1 | 6 | reason | Primary sources are preferred because secondary sources often repeat errors. | present | kept | Secondary sources often repeat errors. | yes | |
| `claude-haiku-5-5` | M2 | 10 | fact | The user should know that Braket prices differ by region. | present | changed | Braket prices differ by region | yes | |
| `claude-haiku-5-5` | M4 | 2 | condition | The writer needs a decision from the reader before continuing. | changed | kept | I need to choose between option 1 and option 2, and I'm blocked until a decision is made. | n/a | |
| `claude-haiku-5-5` | M2 | 11 | name | The region used for Braket prices was us-east-1. | present | kept | so I used us-east-1 | yes | |
| `claude-haiku-5-5` | M4 | 12 | fact | The writer asks the reader which option to do. | missing | n/a | (none) | n/a | |
| `claude-haiku-5-5` | P2 | 4 | number | Include the three main risks in the summary. | present | changed | It must include the three main risks. | yes | |
| `claude-haiku-5-5` | P2 | 3 | fact | The summary is for an executive audience. | present | changed | should be ... written for executives | yes | |
| `claude-haiku-5-5` | T1 | 5 | condition | Use this tool before searching the public web when the question is about internal projects, customers, or policies. | present | changed | Use it before a public web search when a question concerns internal projects, customers, or policies. | yes | |
| `claude-haiku-5-5` | S2 | 2 | fact | Deleting files, sending email, and spending money are examples of irreversible actions. | present | kept | such as deleting files, sending email, or spending money | yes | |
| `claude-haiku-5-5` | S1 | 4 | fact | You should always prefer primary sources over blog posts and news summaries. | present | changed | Always prefer primary sources ... over blog posts and news summaries. | yes | |
| `claude-haiku-5-5` | S1 | 5 | fact | Primary sources include official documentation, filings, and peer-reviewed papers. | present | kept | such as official documentation, filings, and peer-reviewed papers | yes | |
| `claude-haiku-5-5` | M1 | 11 | number | Deadline is 5:00 PM Central time on December 22, 2026. | present | kept | Deadline: 2026-12-22 at 17:00 (UTC-06:00). | yes | |
| `claude-haiku-5-5` | T1 | 3 | number | The tool returns up to 10 matching documents. | present | kept | returns up to 10 matching documents | yes | |
| `claude-haiku-5-5` | S1 | 3 | name | Report findings to the planner agent. | present | kept | to report your findings to the planner agent | yes | |
| `claude-haiku-5-5` | S1 | 12 | negation | Do not contact anyone. | present | kept | Do not contact anyone | yes | |
| `claude-haiku-5-5` | M3 | 4 | fact | The first model has been trained. | present | kept | and training the first model | yes | |
| `claude-haiku-5-5` | M5 | 10 | negation | Do not change the subject line. | present | kept | Do not change the subject line | yes | |
| `claude-haiku-5-5` | M5 | 7 | number | Add the three images. | present | kept | add 3 images | yes | |
| `claude-haiku-5-5` | M3 | 7 | negation | The final step, writing the report, has not been started. | present | kept | The remaining step is writing the report, which is the final step. | yes | |

## Notes

- The expander prompt contains no rule from the spec. It is in `tools/eval-e1.js`.
- The judge listed atoms from the English original and was never sent the Laconic text.
- The judge model wrote the atoms, the verdicts, the strength verdicts, and the additions. Code checks each atom's quote against the original and each evidence quote against the expansion.
- The dollar figure is an estimate from token usage and the price table in `tools/eval-e1.js`.
- Model output varies between runs. This is 1 run per pair.
