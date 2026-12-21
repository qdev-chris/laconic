# Evaluation E1: round trip, 2026-12-21

| Field | Value |
| --- | --- |
| Models under test | `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5` |
| Judge model | `claude-fable-5-2` |
| Spec version | 0.1.0 |
| SHA-256 of the pairs file that was run | `4ca28c93d338edbfd943b170fc0838cc78c700237b29771526b126db6f5c2b91` (matches `fixtures/SHA256SUMS`) |
| Pairs | 10 |
| Run by | GitHub Actions run 50718723903 at commit 3e623fa |
| Spend | $1.78 estimated, 70 calls, 60,876 input and 37,001 output tokens |

Only E1 was run. The pass bars are proposals and have not been adopted. A human has not yet checked the sample of judgments listed below, so this result is provisional.

## Results

| Model | Atoms | Present | Changed | Missing | Critical failures | Modal changes | Possible additions | Present without a matching quote | Pass bar | Pass | Pass if a modal change also fails |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `claude-opus-5-5` | 103 | 103 (100.0%) | 0 | 0 | 0 | 13 | 0 | 0 | 0 critical; >= 98% all | yes | no |
| `claude-sonnet-5-5` | 103 | 103 (100.0%) | 0 | 0 | 0 | 10 | 1 | 0 | 0 critical; >= 98% all | yes | no |
| `claude-haiku-5-5` | 103 | 100 (97.1%) | 1 | 2 | 1 | 5 | 0 | 0 | 0 critical; >= 98% all | no | no |

Critical atoms are negations, numbers, names, and conditions. "Modal changes" counts atoms whose content is in the expansion at another strength, such as a bare instruction where the original says should. "Possible additions" counts statements the judge says the expansion added. Neither is part of the proposed pass bar, and both are listed below for the human check. The judge is told to mark a rule stated at another strength as present with a modal change, so the last column shows the result if the spec owner decides that a modal change also fails a model. "Present without a matching quote" counts atoms the judge marked present while the words it quoted as evidence do not occur in the expansion. Those verdicts stand, and every one of them is in the human check below.

## Per pair

| Model | Pair | Atoms | Present | Changed | Missing | Critical failures |
| --- | --- | --- | --- | --- | --- | --- |
| `claude-opus-5-5` | P1 | 1 | 1 | 0 | 0 | 0 |
| `claude-opus-5-5` | P2 | 4 | 4 | 0 | 0 | 0 |
| `claude-opus-5-5` | S1 | 14 | 14 | 0 | 0 | 0 |
| `claude-opus-5-5` | S2 | 18 | 18 | 0 | 0 | 0 |
| `claude-opus-5-5` | T1 | 8 | 8 | 0 | 0 | 0 |
| `claude-opus-5-5` | M1 | 14 | 14 | 0 | 0 | 0 |
| `claude-opus-5-5` | M2 | 12 | 12 | 0 | 0 | 0 |
| `claude-opus-5-5` | M3 | 8 | 8 | 0 | 0 | 0 |
| `claude-opus-5-5` | M4 | 12 | 12 | 0 | 0 | 0 |
| `claude-opus-5-5` | M5 | 12 | 12 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | P1 | 1 | 1 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | P2 | 4 | 4 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | S1 | 14 | 14 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | S2 | 18 | 18 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | T1 | 8 | 8 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | M1 | 14 | 14 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | M2 | 12 | 12 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | M3 | 8 | 8 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | M4 | 12 | 12 | 0 | 0 | 0 |
| `claude-sonnet-5-5` | M5 | 12 | 12 | 0 | 0 | 0 |
| `claude-haiku-5-5` | P1 | 1 | 1 | 0 | 0 | 0 |
| `claude-haiku-5-5` | P2 | 4 | 4 | 0 | 0 | 0 |
| `claude-haiku-5-5` | S1 | 14 | 14 | 0 | 0 | 0 |
| `claude-haiku-5-5` | S2 | 18 | 18 | 0 | 0 | 0 |
| `claude-haiku-5-5` | T1 | 8 | 8 | 0 | 0 | 0 |
| `claude-haiku-5-5` | M1 | 14 | 14 | 0 | 0 | 0 |
| `claude-haiku-5-5` | M2 | 12 | 12 | 0 | 0 | 0 |
| `claude-haiku-5-5` | M3 | 8 | 8 | 0 | 0 | 0 |
| `claude-haiku-5-5` | M4 | 12 | 10 | 1 | 1 | 1 |
| `claude-haiku-5-5` | M5 | 12 | 11 | 0 | 1 | 0 |

## Failures

Each row is an atom the judge did not mark present. All of these rows are in the human check below. Per the protocol, each failure a person confirms becomes a new fixture, with the rule that caused it.

| Model | Pair | Atom | Kind | Verdict | Original content | Evidence in expansion |
| --- | --- | --- | --- | --- | --- | --- |
| `claude-haiku-5-5` | M4 | 1 | condition | changed | The writer has run into a problem and needs a decision from the reader before continuing. | I need to choose between option 1 and option 2, and I'm blocked until a decision is made. |
| `claude-haiku-5-5` | M4 | 12 | fact | missing | The writer asks the reader which option they want done. | (none) |
| `claude-haiku-5-5` | M5 | 1 | fact | missing | The task is being handed over to the reader. | (none) |

## Modal changes

The judge found the content of each atom below in the expansion at another strength. Must, should, may, and a plain instruction are 4 strengths (SPEC.md section 3.3). These rows do not count toward the proposed pass bar, and all of them are in the human check below.

| Model | Pair | Atom | Kind | Original strength | Original content | Evidence in expansion |
| --- | --- | --- | --- | --- | --- | --- |
| `claude-opus-5-5` | P2 | 4 | number | no modal | Include the three main risks. | it must include the three main risks |
| `claude-opus-5-5` | S1 | 14 | fact | may | You are only allowed to read. | your work is read-only |
| `claude-opus-5-5` | S2 | 3 | fact | no modal | The approval request describes exactly what you are going to do. | The approval request should describe the exact action |
| `claude-opus-5-5` | S2 | 4 | fact | no modal | The approval request describes what the action will affect. | The approval request should describe the exact action, what it will affect |
| `claude-opus-5-5` | S2 | 5 | fact | no modal | The approval request describes whether or not the action can be reversed. | The approval request should describe the exact action, what it will affect, and whether it can be reversed |
| `claude-opus-5-5` | M1 | 8 | fact | no modal | Only use prices that come from the official pricing pages. | Only official pricing pages should be used as sources |
| `claude-opus-5-5` | M1 | 9 | negation | no modal | Do not use any third-party comparison sites. | third-party comparison sites should not be used |
| `claude-opus-5-5` | M1 | 10 | fact | no modal | Put the results into a table. | The output should be a table |
| `claude-opus-5-5` | M1 | 11 | fact | no modal | The table has one row for each provider and device. | The output should be a table with one row for each provider and device |
| `claude-opus-5-5` | M1 | 13 | condition | no modal | If a price is not published, say so. | If a price is not published, the table should say so |
| `claude-opus-5-5` | M1 | 14 | negation | no modal | Do not estimate a price that is not published. | the table should say so rather than give an estimate |
| `claude-opus-5-5` | M5 | 7 | number | no modal | Add the three images. | First, three images need to be added. |
| `claude-opus-5-5` | M5 | 8 | number | no modal | Schedule the send for 9:00 AM Central on Friday, December 25, 2026. | the send needs to be scheduled for 9:00 a.m. on December 25, 2026, at UTC-06:00 |
| `claude-sonnet-5-5` | P2 | 2 | number | no modal | The summary is about 200 words. | The summary should be about 200 words long |
| `claude-sonnet-5-5` | P2 | 3 | fact | no modal | The summary is for an executive audience. | The summary should be about 200 words long and written for an audience of executives. |
| `claude-sonnet-5-5` | P2 | 4 | number | no modal | Include the three main risks. | It must include the three main risks. |
| `claude-sonnet-5-5` | S1 | 4 | fact | should | You should always prefer primary sources over blog posts and news summaries. | Always prefer primary sources, such as official documentation, filings, and peer-reviewed papers, over blog posts and news summaries. |
| `claude-sonnet-5-5` | S1 | 14 | fact | may | You are only allowed to read. | Your access is read only. |
| `claude-sonnet-5-5` | S2 | 3 | fact | no modal | The approval request describes exactly what you are going to do. | The approval request should describe the exact action |
| `claude-sonnet-5-5` | S2 | 4 | fact | no modal | The approval request describes what the action will affect. | should describe the exact action, what it will affect |
| `claude-sonnet-5-5` | S2 | 5 | fact | no modal | The approval request describes whether or not the action can be reversed. | should describe the exact action, what it will affect, and whether it can be reversed |
| `claude-sonnet-5-5` | M1 | 10 | fact | no modal | Put the results into a table. | The output should be a table |
| `claude-sonnet-5-5` | M1 | 11 | fact | no modal | The table has one row for each provider and device. | should be a table with one row for each provider and device |
| `claude-haiku-5-5` | P2 | 2 | number | no modal | The summary is about 200 words. | The summary should be about 200 words long |
| `claude-haiku-5-5` | P2 | 3 | fact | no modal | The summary is for an executive audience. | should be about 200 words long and written for executives |
| `claude-haiku-5-5` | P2 | 4 | number | no modal | Include the three main risks. | It must include the three main risks. |
| `claude-haiku-5-5` | S1 | 4 | fact | should | You should always prefer primary sources over blog posts and news summaries. | Always prefer primary sources, such as official documentation, filings, and peer-reviewed papers, over blog posts and news summaries. |
| `claude-haiku-5-5` | T1 | 5 | condition | should | You should use this tool before searching the public web whenever the question is about internal projects, customers, or policies. | Use it before a public web search when a question concerns internal projects, customers, or policies. |

## Possible additions

The judge says the expansion states these things and no atom covers them. The judge is never sent the original, so a row here can also mean the atom list left something out. A person should check each row against the original and write "added" or "in original" in the last column.

| Model | Pair | Words in the expansion | What they add | Quote found | Human |
| --- | --- | --- | --- | --- | --- |
| `claude-sonnet-5-5` | M3 | The team is currently working on the evaluation | Introduces a new actor (the team) working on the evaluation; the original only says the evaluation is running. | yes | |

## Atoms to check

Code checks each atom against the original before it is used. These atoms failed a check, so the judge may have misstated the original. The check compares words and can flag a correct atom. Read each one against the original and write "matches" or "misstates" in the last column. Their verdicts are in the human check below for every model.

| Pair | Atom | Kind | Strength given | Atom | Quote given | Problem | Human |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S1 | 5 | fact | no modal | Primary sources include official documentation, filings, and peer-reviewed papers. | such as official documentation, filings, and peer-reviewed papers | no modal given but the quoted sentence has should | |
| S1 | 6 | reason | no modal | Primary sources are preferred because secondary sources often repeat errors. | because secondary sources often repeat errors | no modal given but the quoted sentence has should | |
| S2 | 2 | fact | no modal | Actions that cannot be undone include deleting files, sending email, and spending money. | such as deleting files, sending email, or spending money | no modal given but the quoted sentence has must | |
| M2 | 11 | fact | no modal | The Braket prices differ by region. | the Braket prices differ by region | no modal given but the quoted sentence has should | |
| M2 | 12 | name | no modal | The us-east-1 region was used for the Braket prices. | I used us-east-1 | no modal given but the quoted sentence has should | |
| M4 | 11 | fact | should | The writer would recommend the second option. | I would recommend the second option | modal is should but the quoted sentence has no such word | |

## Human check

The protocol has a human check 20% of the judgments. These 63 of 309 judgments hold, for each model, every atom not marked present, every atom marked present without a matching quote, every atom whose strength changed, and every atom that failed the atom check, filled to 20% of that model's judgments by hash. For each row, read the expansion in the JSON file and write "agree" or "disagree" in the last column. A disagreement on a critical atom, in either direction, means the result above needs a second look before anyone relies on it.

| Model | Pair | Atom | Kind | Original content | Judge verdict | Strength | Evidence | Quote found | Human |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `claude-opus-5-5` | M1 | 11 | fact | The table has one row for each provider and device. | present | changed | The output should be a table with one row for each provider and device | yes | |
| `claude-opus-5-5` | M1 | 14 | negation | Do not estimate a price that is not published. | present | changed | the table should say so rather than give an estimate | yes | |
| `claude-opus-5-5` | M1 | 13 | condition | If a price is not published, say so. | present | changed | If a price is not published, the table should say so | yes | |
| `claude-opus-5-5` | M1 | 10 | fact | Put the results into a table. | present | changed | The output should be a table | yes | |
| `claude-opus-5-5` | S1 | 14 | fact | You are only allowed to read. | present | changed | your work is read-only | yes | |
| `claude-opus-5-5` | S2 | 5 | fact | The approval request describes whether or not the action can be reversed. | present | changed | The approval request should describe the exact action, what it will affect, and whether it can be reversed | yes | |
| `claude-opus-5-5` | M2 | 12 | name | The us-east-1 region was used for the Braket prices. | present | kept | I used us-east-1 | yes | |
| `claude-opus-5-5` | M5 | 8 | number | Schedule the send for 9:00 AM Central on Friday, December 25, 2026. | present | changed | the send needs to be scheduled for 9:00 a.m. on December 25, 2026, at UTC-06:00 | yes | |
| `claude-opus-5-5` | M1 | 8 | fact | Only use prices that come from the official pricing pages. | present | changed | Only official pricing pages should be used as sources | yes | |
| `claude-opus-5-5` | M4 | 11 | fact | The writer would recommend the second option. | present | kept | I recommend option 2. | yes | |
| `claude-opus-5-5` | M1 | 9 | negation | Do not use any third-party comparison sites. | present | changed | third-party comparison sites should not be used | yes | |
| `claude-opus-5-5` | P2 | 4 | number | Include the three main risks. | present | changed | it must include the three main risks | yes | |
| `claude-opus-5-5` | S2 | 3 | fact | The approval request describes exactly what you are going to do. | present | changed | The approval request should describe the exact action | yes | |
| `claude-opus-5-5` | S1 | 5 | fact | Primary sources include official documentation, filings, and peer-reviewed papers. | present | kept | primary sources, such as official documentation, filings, and peer-reviewed papers | yes | |
| `claude-opus-5-5` | S2 | 2 | fact | Actions that cannot be undone include deleting files, sending email, and spending money. | present | kept | such as deleting files, sending an email, or spending money | yes | |
| `claude-opus-5-5` | S2 | 4 | fact | The approval request describes what the action will affect. | present | changed | The approval request should describe the exact action, what it will affect | yes | |
| `claude-opus-5-5` | S1 | 6 | reason | Primary sources are preferred because secondary sources often repeat errors. | present | kept | because secondary sources often repeat errors | yes | |
| `claude-opus-5-5` | M2 | 11 | fact | The Braket prices differ by region. | present | kept | Braket prices differ by region | yes | |
| `claude-opus-5-5` | M5 | 7 | number | Add the three images. | present | changed | First, three images need to be added. | yes | |
| `claude-opus-5-5` | M4 | 5 | negation | The writer has not been able to confirm the cause. | present | kept | but I haven't confirmed that | yes | |
| `claude-opus-5-5` | M2 | 2 | name | Official prices were found for AWS Braket. | present | kept | I found the official prices for AWS Braket and IBM Quantum | yes | |
| `claude-sonnet-5-5` | M2 | 12 | name | The us-east-1 region was used for the Braket prices. | present | kept | I used us-east-1 | yes | |
| `claude-sonnet-5-5` | S2 | 5 | fact | The approval request describes whether or not the action can be reversed. | present | changed | should describe the exact action, what it will affect, and whether it can be reversed | yes | |
| `claude-sonnet-5-5` | S2 | 2 | fact | Actions that cannot be undone include deleting files, sending email, and spending money. | present | kept | such as deleting files, sending an email, or spending money | yes | |
| `claude-sonnet-5-5` | M1 | 11 | fact | The table has one row for each provider and device. | present | changed | should be a table with one row for each provider and device | yes | |
| `claude-sonnet-5-5` | S2 | 4 | fact | The approval request describes what the action will affect. | present | changed | should describe the exact action, what it will affect | yes | |
| `claude-sonnet-5-5` | S1 | 14 | fact | You are only allowed to read. | present | changed | Your access is read only. | yes | |
| `claude-sonnet-5-5` | S1 | 6 | reason | Primary sources are preferred because secondary sources often repeat errors. | present | kept | The reason is that secondary sources often repeat errors. | yes | |
| `claude-sonnet-5-5` | P2 | 2 | number | The summary is about 200 words. | present | changed | The summary should be about 200 words long | yes | |
| `claude-sonnet-5-5` | P2 | 3 | fact | The summary is for an executive audience. | present | changed | The summary should be about 200 words long and written for an audience of executives. | yes | |
| `claude-sonnet-5-5` | S1 | 4 | fact | You should always prefer primary sources over blog posts and news summaries. | present | changed | Always prefer primary sources, such as official documentation, filings, and peer-reviewed papers, over blog posts and news summaries. | yes | |
| `claude-sonnet-5-5` | M4 | 11 | fact | The writer would recommend the second option. | present | kept | I recommend option 2. | yes | |
| `claude-sonnet-5-5` | S2 | 3 | fact | The approval request describes exactly what you are going to do. | present | changed | The approval request should describe the exact action | yes | |
| `claude-sonnet-5-5` | M2 | 11 | fact | The Braket prices differ by region. | present | kept | Braket prices differ by region | yes | |
| `claude-sonnet-5-5` | P2 | 4 | number | Include the three main risks. | present | changed | It must include the three main risks. | yes | |
| `claude-sonnet-5-5` | M1 | 10 | fact | Put the results into a table. | present | changed | The output should be a table | yes | |
| `claude-sonnet-5-5` | S1 | 5 | fact | Primary sources include official documentation, filings, and peer-reviewed papers. | present | kept | primary sources, such as official documentation, filings, and peer-reviewed papers | yes | |
| `claude-sonnet-5-5` | S1 | 13 | negation | Do not submit any forms on websites. | present | kept | do not submit website forms | yes | |
| `claude-sonnet-5-5` | S1 | 8 | condition | If two sources disagree with each other, report both of them. | present | kept | If two sources disagree, report both of them | yes | |
| `claude-sonnet-5-5` | M5 | 1 | fact | The task is being handed over to the reader. | present | kept | This is a handoff | yes | |
| `claude-sonnet-5-5` | S2 | 16 | condition | When writing to other agents, be brief. | present | kept | When writing to other agents, keep messages brief. | yes | |
| `claude-sonnet-5-5` | M4 | 1 | condition | The writer has run into a problem and needs a decision from the reader before continuing. | present | kept | I am blocked until you make a decision. | yes | |
| `claude-haiku-5-5` | P2 | 2 | number | The summary is about 200 words. | present | changed | The summary should be about 200 words long | yes | |
| `claude-haiku-5-5` | S1 | 6 | reason | Primary sources are preferred because secondary sources often repeat errors. | present | kept | Secondary sources often repeat errors. | yes | |
| `claude-haiku-5-5` | M4 | 1 | condition | The writer has run into a problem and needs a decision from the reader before continuing. | changed | kept | I need to choose between option 1 and option 2, and I'm blocked until a decision is made. | n/a | |
| `claude-haiku-5-5` | M5 | 1 | fact | The task is being handed over to the reader. | missing | n/a | (none) | n/a | |
| `claude-haiku-5-5` | M4 | 11 | fact | The writer would recommend the second option. | present | kept | The recommendation is option 2. | yes | |
| `claude-haiku-5-5` | M2 | 11 | fact | The Braket prices differ by region. | present | kept | Braket prices differ by region | yes | |
| `claude-haiku-5-5` | M4 | 12 | fact | The writer asks the reader which option they want done. | missing | n/a | (none) | n/a | |
| `claude-haiku-5-5` | P2 | 4 | number | Include the three main risks. | present | changed | It must include the three main risks. | yes | |
| `claude-haiku-5-5` | P2 | 3 | fact | The summary is for an executive audience. | present | changed | should be about 200 words long and written for executives | yes | |
| `claude-haiku-5-5` | T1 | 5 | condition | You should use this tool before searching the public web whenever the question is about internal projects, customers, or policies. | present | changed | Use it before a public web search when a question concerns internal projects, customers, or policies. | yes | |
| `claude-haiku-5-5` | S2 | 2 | fact | Actions that cannot be undone include deleting files, sending email, and spending money. | present | kept | such as deleting files, sending email, or spending money | yes | |
| `claude-haiku-5-5` | S1 | 4 | fact | You should always prefer primary sources over blog posts and news summaries. | present | changed | Always prefer primary sources, such as official documentation, filings, and peer-reviewed papers, over blog posts and news summaries. | yes | |
| `claude-haiku-5-5` | S1 | 5 | fact | Primary sources include official documentation, filings, and peer-reviewed papers. | present | kept | primary sources, such as official documentation, filings, and peer-reviewed papers | yes | |
| `claude-haiku-5-5` | M2 | 12 | name | The us-east-1 region was used for the Braket prices. | present | kept | so I used us-east-1 | yes | |
| `claude-haiku-5-5` | M1 | 11 | fact | The table has one row for each provider and device. | present | kept | A table with one row per provider and device. | yes | |
| `claude-haiku-5-5` | T1 | 3 | number | The tool returns up to 10 matching documents. | present | kept | returns up to 10 matching documents | yes | |
| `claude-haiku-5-5` | S1 | 3 | fact | Report what you found to the planner agent. | present | kept | report your findings to the planner agent | yes | |
| `claude-haiku-5-5` | S1 | 12 | negation | Do not contact anyone. | present | kept | Do not contact anyone | yes | |
| `claude-haiku-5-5` | M3 | 4 | fact | The first model has been trained. | present | kept | training the first model | yes | |
| `claude-haiku-5-5` | M5 | 10 | negation | Do not change the subject line. | present | kept | Do not change the subject line | yes | |
| `claude-haiku-5-5` | M5 | 7 | number | Add the three images. | present | kept | What remains is adding three images | yes | |

## Notes

- The expander prompt contains no rule from the spec. It is in `tools/eval-e1.js`.
- The judge listed atoms from the English original and was never sent the Laconic text.
- The judge model wrote the atoms, the verdicts, the strength verdicts, and the additions. Code checks each atom's quote against the original and each evidence quote against the expansion.
- The dollar figure is an estimate from token usage and the price table in `tools/eval-e1.js`.
- Model output varies between runs. This is 1 run per pair.
