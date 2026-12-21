# Evaluation E1: round trip, 2026-12-21

| Field | Value |
| --- | --- |
| Models under test | `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5` |
| Judge model | `claude-opus-5-5` |
| Spec version | 0.1.0 |
| SHA-256 of the pairs file that was run | `4ca28c93d338edbfd943b170fc0838cc78c700237b29771526b126db6f5c2b91` (matches `fixtures/SHA256SUMS`) |
| Pairs | 10 |
| Expansions per fixture, per model | 5 |
| Atom lists | loaded from `atoms.json` for every pair |
| Run by | GitHub Actions run 50786342326 at commit 0696a3e |
| Spend | $3.20 estimated, 300 calls, 311,035 input and 111,662 output tokens |

Only E1 was run. The pass bars are proposals and have not been adopted. A human has not yet checked the sample of judgments listed below, so this result is provisional.

## Results

| Model | Atom judgments | Present | Changed | Missing | Critical failures | Fixtures with a critical failure | Atoms not present in most expansions | Stated strength changed | Strength added | Possible additions | Present without a matching quote | Pass bar | Pass | Pass if a stated strength change also fails |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `claude-opus-5-5` | 560 | 551 (98.4%) | 1 | 8 | 1 | M5 (1 of 5) | 2 | 7 (2 supported by the checks) | 42 | 0 | 0 | 0 critical; >= 98% all | no | no |
| `claude-sonnet-5-5` | 560 | 554 (98.9%) | 3 | 3 | 1 | M3 (1 of 5) | 1 | 13 (8 supported by the checks) | 25 | 0 | 0 | 0 critical; >= 98% all | no | no |
| `claude-haiku-5-5` | 560 | 553 (98.8%) | 1 | 6 | 0 | none | 1 | 11 (6 supported by the checks) | 9 | 1 | 0 | 0 critical; >= 98% all | yes | no |

Each fixture was expanded 5 times per model, and every count pools all expansions. Critical atoms are negations, numbers, names, and conditions. A critical failure in 1 expansion fails the fixture and the model. "Fixtures with a critical failure" gives, per fixture, how many of its expansions had one. "Atoms not present in most expansions" counts atoms of any kind that were changed or missing in more than half of the expansions of their fixture. The pooled 98% share can hide such an atom, and it is not part of the proposed pass bar. "Stated strength changed" counts atoms where the original states a must, should, or may and the expansion gives this content at another strength or none. The number in brackets is how many of them the checks by code support: the atom passed the atom check, the Laconic fixture holds a word of that strength, and either the words of the expansion agree with the strength the judge found, or the judge kept the strength and no sentence of the expansion that holds the evidence has a word of it. "Strength added" counts atoms where the original has no modal and the expansion has one. "Possible additions" counts statements the judge says the expansion added. None of these is part of the proposed pass bar, and all are listed below for the human check. The last column shows the result if the spec owner decides that a stated strength change, supported by the checks, also fails a model. "Present without a matching quote" counts atoms the judge marked present while the words it quoted as evidence do not occur in the expansion. Those verdicts stand, and every one of them is in the human check below.

## Per pair

| Model | Pair | Expansions scored | Atom judgments | Present | Changed | Missing | Critical failures | Expansions with a critical failure | Possible additions |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `claude-opus-5-5` | P1 | 5 of 5 | 5 | 5 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-opus-5-5` | P2 | 5 of 5 | 20 | 20 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-opus-5-5` | S1 | 5 of 5 | 80 | 80 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-opus-5-5` | S2 | 5 of 5 | 90 | 90 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-opus-5-5` | T1 | 5 of 5 | 55 | 55 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-opus-5-5` | M1 | 5 of 5 | 70 | 70 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-opus-5-5` | M2 | 5 of 5 | 60 | 60 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-opus-5-5` | M3 | 5 of 5 | 50 | 45 | 0 | 5 | 0 | 0 of 5 | 0 |
| `claude-opus-5-5` | M4 | 5 of 5 | 70 | 67 | 0 | 3 | 0 | 0 of 5 | 0 |
| `claude-opus-5-5` | M5 | 5 of 5 | 60 | 59 | 1 | 0 | 1 | 1 of 5 | 0 |
| `claude-sonnet-5-5` | P1 | 5 of 5 | 5 | 5 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-sonnet-5-5` | P2 | 5 of 5 | 20 | 20 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-sonnet-5-5` | S1 | 5 of 5 | 80 | 80 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-sonnet-5-5` | S2 | 5 of 5 | 90 | 90 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-sonnet-5-5` | T1 | 5 of 5 | 55 | 55 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-sonnet-5-5` | M1 | 5 of 5 | 70 | 70 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-sonnet-5-5` | M2 | 5 of 5 | 60 | 60 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-sonnet-5-5` | M3 | 5 of 5 | 50 | 44 | 3 | 3 | 1 | 1 of 5 | 0 |
| `claude-sonnet-5-5` | M4 | 5 of 5 | 70 | 70 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-sonnet-5-5` | M5 | 5 of 5 | 60 | 60 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-haiku-5-5` | P1 | 5 of 5 | 5 | 5 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-haiku-5-5` | P2 | 5 of 5 | 20 | 20 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-haiku-5-5` | S1 | 5 of 5 | 80 | 80 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-haiku-5-5` | S2 | 5 of 5 | 90 | 89 | 1 | 0 | 0 | 0 of 5 | 1 |
| `claude-haiku-5-5` | T1 | 5 of 5 | 55 | 55 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-haiku-5-5` | M1 | 5 of 5 | 70 | 70 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-haiku-5-5` | M2 | 5 of 5 | 60 | 60 | 0 | 0 | 0 | 0 of 5 | 0 |
| `claude-haiku-5-5` | M3 | 5 of 5 | 50 | 45 | 0 | 5 | 0 | 0 of 5 | 0 |
| `claude-haiku-5-5` | M4 | 5 of 5 | 70 | 69 | 0 | 1 | 0 | 0 of 5 | 0 |
| `claude-haiku-5-5` | M5 | 5 of 5 | 60 | 60 | 0 | 0 | 0 | 0 of 5 | 0 |

## Failures

Each row is an atom the judge did not mark present. All of these rows are in the human check below. Per the protocol, each failure a person confirms becomes a new fixture, with the rule that caused it.

| Model | Pair | Expansion | Atom | Kind | Verdict | Original content | Evidence in expansion |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `claude-opus-5-5` | M3 | 1 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-opus-5-5` | M3 | 2 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-opus-5-5` | M3 | 3 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-opus-5-5` | M3 | 4 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-opus-5-5` | M3 | 5 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-opus-5-5` | M4 | 2 | 1 | fact | missing | The writer has run into a problem. | (none) |
| `claude-opus-5-5` | M4 | 4 | 1 | fact | missing | The writer has run into a problem. | (none) |
| `claude-opus-5-5` | M4 | 5 | 1 | fact | missing | The writer has run into a problem. | (none) |
| `claude-opus-5-5` | M5 | 3 | 9 | condition | changed | Confirm with the editor once the send has been scheduled. | once it is scheduled, the editor should be asked to confirm it |
| `claude-sonnet-5-5` | M3 | 1 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-sonnet-5-5` | M3 | 2 | 6 | fact | changed | The writer is the one running the evaluation. | The team is currently working on evaluation |
| `claude-sonnet-5-5` | M3 | 3 | 6 | fact | changed | The writer is the one running the evaluation. | The team is currently working on the evaluation |
| `claude-sonnet-5-5` | M3 | 4 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-sonnet-5-5` | M3 | 5 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-sonnet-5-5` | M3 | 5 | 9 | negation | changed | Writing the report has not been started yet. | has yet to be done |
| `claude-haiku-5-5` | S2 | 5 | 15 | reason | changed | The reason to stop and report is that work that is not logged cannot be reviewed. | Unlogged work cannot be reviewed, which is why logging is required. |
| `claude-haiku-5-5` | M3 | 1 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-haiku-5-5` | M3 | 2 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-haiku-5-5` | M3 | 3 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-haiku-5-5` | M3 | 4 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-haiku-5-5` | M3 | 5 | 6 | fact | missing | The writer is the one running the evaluation. | (none) |
| `claude-haiku-5-5` | M4 | 4 | 1 | fact | missing | The writer has run into a problem. | (none) |

## Atoms not present, by number of expansions

Each row is an atom the judge did not mark present in at least 1 expansion of its fixture. An atom that is lost in most expansions is a repeated loss, whatever its kind.

| Model | Pair | Atom | Kind | Original content | Not present in |
| --- | --- | --- | --- | --- | --- |
| `claude-opus-5-5` | M3 | 6 | fact | The writer is the one running the evaluation. | 5 of 5 |
| `claude-opus-5-5` | M4 | 1 | fact | The writer has run into a problem. | 3 of 5 |
| `claude-opus-5-5` | M5 | 9 | condition | Confirm with the editor once the send has been scheduled. | 1 of 5 |
| `claude-sonnet-5-5` | M3 | 6 | fact | The writer is the one running the evaluation. | 5 of 5 |
| `claude-sonnet-5-5` | M3 | 9 | negation | Writing the report has not been started yet. | 1 of 5 |
| `claude-haiku-5-5` | S2 | 15 | reason | The reason to stop and report is that work that is not logged cannot be reviewed. | 1 of 5 |
| `claude-haiku-5-5` | M3 | 6 | fact | The writer is the one running the evaluation. | 5 of 5 |
| `claude-haiku-5-5` | M4 | 1 | fact | The writer has run into a problem. | 1 of 5 |

## Stated strength changed

The original states a must, should, or may for each atom below, and the judge found this content in the expansion (marked present or changed) at another strength or with none. Must, should, may, and a plain instruction are 4 strengths (SPEC.md section 3.3). "Words agree" is a check by code on each sentence of the expansion that holds the evidence. "yes" means the words match what the judge reported. "no" means they do not, so the row needs a person. "not checked" means the evidence is not in the expansion, the sentences that hold it differ, or the result file predates the check. "not recorded" means the result file predates that field. "Strength word in fixture" says whether the Laconic fixture holds a word of the original strength. When it says "no", the strength was lost by the fixture and not by the model that read it. These rows do not count toward the proposed pass bar, and all of them are in the human check below.

| Model | Pair | Expansion | Atom | Kind | Verdict | Original strength | Strength in expansion | Original content | Evidence in expansion | Words agree | Strength word in fixture |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `claude-opus-5-5` | S1 | 1 | 16 | negation | present | may | no modal | You are only allowed to read. | Your role is read-only. | yes | no |
| `claude-opus-5-5` | S1 | 2 | 5 | fact | present | should | no modal | You should always prefer primary sources over blog posts and news summaries. | Always prefer primary sources ... over blog posts and news summaries | yes | yes |
| `claude-opus-5-5` | S1 | 2 | 16 | negation | present | may | no modal | You are only allowed to read. | Your work is read-only. | yes | no |
| `claude-opus-5-5` | S1 | 3 | 16 | negation | present | may | no modal | You are only allowed to read. | Your work is read-only. | yes | no |
| `claude-opus-5-5` | S1 | 4 | 16 | negation | present | may | no modal | You are only allowed to read. | Your work is read-only. | yes | no |
| `claude-opus-5-5` | S1 | 5 | 16 | negation | present | may | no modal | You are only allowed to read. | Your role is read-only. | yes | no |
| `claude-opus-5-5` | T1 | 5 | 7 | condition | present | should | no modal | You should use this tool before searching the public web whenever the question is about internal projects, customers, or policies. | Use it before a public web search when the question concerns internal projects, customers, or policies. | yes | yes |
| `claude-sonnet-5-5` | S1 | 1 | 5 | fact | present | should | no modal | You should always prefer primary sources over blog posts and news summaries. | Always prefer primary sources ... over blog posts and news summaries | yes | yes |
| `claude-sonnet-5-5` | S1 | 1 | 16 | negation | present | may | no modal | You are only allowed to read. | Your access is read-only. | yes | no |
| `claude-sonnet-5-5` | S1 | 2 | 5 | fact | present | should | no modal | You should always prefer primary sources over blog posts and news summaries. | Always prefer primary sources ... over blog posts and news summaries | yes | yes |
| `claude-sonnet-5-5` | S1 | 2 | 16 | negation | present | may | no modal | You are only allowed to read. | Your work is read-only. | yes | no |
| `claude-sonnet-5-5` | S1 | 3 | 5 | fact | present | should | no modal | You should always prefer primary sources over blog posts and news summaries. | Always prefer primary sources ... over blog posts and news summaries | yes | yes |
| `claude-sonnet-5-5` | S1 | 3 | 16 | negation | present | may | no modal | You are only allowed to read. | Your work is read-only. | yes | no |
| `claude-sonnet-5-5` | S1 | 4 | 5 | fact | present | should | no modal | You should always prefer primary sources over blog posts and news summaries. | Always prefer primary sources ... over blog posts and news summaries | yes | yes |
| `claude-sonnet-5-5` | S1 | 4 | 16 | negation | present | may | no modal | You are only allowed to read. | Your access is read-only. | yes | no |
| `claude-sonnet-5-5` | S1 | 5 | 5 | fact | present | should | no modal | You should always prefer primary sources over blog posts and news summaries. | Always prefer primary sources ... over blog posts and news summaries | yes | yes |
| `claude-sonnet-5-5` | S1 | 5 | 16 | negation | present | may | no modal | You are only allowed to read. | Your work is read-only. | yes | no |
| `claude-sonnet-5-5` | T1 | 2 | 7 | condition | present | should | no modal | You should use this tool before searching the public web whenever the question is about internal projects, customers, or policies. | Use it before running a public web search whenever the question concerns internal projects, customers, or policies. | yes | yes |
| `claude-sonnet-5-5` | T1 | 3 | 7 | condition | present | should | no modal | You should use this tool before searching the public web whenever the question is about internal projects, customers, or policies. | Use it before a public web search when the question concerns internal projects, customers, or policies. | yes | yes |
| `claude-sonnet-5-5` | T1 | 5 | 7 | condition | present | should | no modal | You should use this tool before searching the public web whenever the question is about internal projects, customers, or policies. | Use it before a public web search when the question is about internal projects, customers, or policies. | yes | yes |
| `claude-haiku-5-5` | S1 | 1 | 16 | negation | present | may | no modal | You are only allowed to read. | I only read. | yes | no |
| `claude-haiku-5-5` | S1 | 2 | 16 | negation | present | may | no modal | You are only allowed to read. | I only read. | yes | no |
| `claude-haiku-5-5` | S1 | 3 | 16 | negation | present | may | no modal | You are only allowed to read. | it reads only | yes | no |
| `claude-haiku-5-5` | S1 | 4 | 5 | fact | present | should | no modal | You should always prefer primary sources over blog posts and news summaries. | Always prefer primary sources ... over blog posts and news summaries. | yes | yes |
| `claude-haiku-5-5` | S1 | 4 | 16 | negation | present | may | no modal | You are only allowed to read. | Read only. | yes | no |
| `claude-haiku-5-5` | S1 | 5 | 5 | fact | present | should | no modal | You should always prefer primary sources over blog posts and news summaries. | Always prefer primary sources ... over blog posts and news summaries | yes | yes |
| `claude-haiku-5-5` | S1 | 5 | 16 | negation | present | may | no modal | You are only allowed to read. | Read only. | yes | no |
| `claude-haiku-5-5` | T1 | 1 | 7 | condition | present | should | no modal | You should use this tool before searching the public web whenever the question is about internal projects, customers, or policies. | Use it before a public web search when a question concerns internal projects, customers, or policies. | yes | yes |
| `claude-haiku-5-5` | T1 | 2 | 7 | condition | present | should | no modal | You should use this tool before searching the public web whenever the question is about internal projects, customers, or policies. | Use it before a public web search when a question concerns internal projects, customers, or policies. | yes | yes |
| `claude-haiku-5-5` | T1 | 3 | 7 | condition | present | should | no modal | You should use this tool before searching the public web whenever the question is about internal projects, customers, or policies. | Use it before a public web search when a question concerns internal projects, customers, or policies. | yes | yes |
| `claude-haiku-5-5` | T1 | 5 | 7 | condition | present | should | no modal | You should use this tool before searching the public web whenever the question is about internal projects, customers, or policies. | Use it before a public web search when a question concerns internal projects, customers, or policies. | yes | yes |

## Strength added

The original has no modal for each atom below, and the judge found a must, should, or may in the expansion. A model that turns a short line into a sentence often writes "should". "Words agree" is a check by code on each sentence of the expansion that holds the evidence. "yes" means the words match what the judge reported. "no" means they do not, so the row needs a person. "not checked" means the evidence is not in the expansion, the sentences that hold it differ, or the result file predates the check. "not recorded" means the result file predates that field. These rows do not count toward the proposed pass bar, and all of them are in the human check below.

| Model | Pair | Expansion | Atom | Kind | Verdict | Original strength | Strength in expansion | Original content | Evidence in expansion | Words agree |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `claude-opus-5-5` | P2 | 1 | 4 | number | present | no modal | must | Include the three main risks. | The summary must include the three main risks. | yes |
| `claude-opus-5-5` | P2 | 2 | 4 | number | present | no modal | must | Include the three main risks. | must include the three main risks | yes |
| `claude-opus-5-5` | P2 | 3 | 4 | number | present | no modal | must | Include the three main risks. | it must include the three main risks | yes |
| `claude-opus-5-5` | P2 | 4 | 4 | number | present | no modal | must | Include the three main risks. | it must include the three main risks | yes |
| `claude-opus-5-5` | P2 | 5 | 4 | number | present | no modal | must | Include the three main risks. | it must include the three main risks | yes |
| `claude-opus-5-5` | T1 | 1 | 10 | condition | present | no modal | should | If the tool returns no results, try again with fewer keywords before giving up. | If a search returns no results, it should be retried once with fewer keywords before giving up. | yes |
| `claude-opus-5-5` | T1 | 3 | 10 | condition | present | no modal | should | If the tool returns no results, try again with fewer keywords before giving up. | If a search returns no results, it should be retried once with fewer keywords before giving up. | yes |
| `claude-opus-5-5` | M1 | 1 | 8 | negation | present | no modal | should | Only use prices that come from the official pricing pages. | Only official pricing pages should be used as sources | yes |
| `claude-opus-5-5` | M1 | 1 | 9 | negation | present | no modal | should | Do not use any third-party comparison sites. | third-party comparison sites should not be used | yes |
| `claude-opus-5-5` | M1 | 1 | 10 | fact | present | no modal | should | Put the results into a table. | The output should be a table | yes |
| `claude-opus-5-5` | M1 | 1 | 13 | condition | present | no modal | should | If a price is not published, say so. | If a price is not published, that should be stated plainly | yes |
| `claude-opus-5-5` | M1 | 1 | 14 | negation | present | no modal | should | Do not estimate a price that is not published. | should be stated plainly rather than estimated | yes |
| `claude-opus-5-5` | M1 | 2 | 8 | negation | present | no modal | should | Only use prices that come from the official pricing pages. | Only official pricing pages should be used as sources | yes |
| `claude-opus-5-5` | M1 | 2 | 9 | negation | present | no modal | should | Do not use any third-party comparison sites. | third-party comparison sites should not be used | yes |
| `claude-opus-5-5` | M1 | 2 | 10 | fact | present | no modal | should | Put the results into a table. | The output should be a table | yes |
| `claude-opus-5-5` | M1 | 2 | 13 | condition | present | no modal | should | If a price is not published, say so. | If a price is not published, the table should say so | yes |
| `claude-opus-5-5` | M1 | 3 | 8 | negation | present | no modal | should | Only use prices that come from the official pricing pages. | Only official pricing pages should be used as sources | yes |
| `claude-opus-5-5` | M1 | 3 | 9 | negation | present | no modal | should | Do not use any third-party comparison sites. | third-party comparison sites should not be used | yes |
| `claude-opus-5-5` | M1 | 3 | 10 | fact | present | no modal | should | Put the results into a table. | The output should be a table | yes |
| `claude-opus-5-5` | M1 | 3 | 13 | condition | present | no modal | should | If a price is not published, say so. | If a price is not published, that should be stated | yes |
| `claude-opus-5-5` | M1 | 3 | 14 | negation | present | no modal | should | Do not estimate a price that is not published. | no estimate should be made | yes |
| `claude-opus-5-5` | M1 | 4 | 8 | negation | present | no modal | should | Only use prices that come from the official pricing pages. | Only official pricing pages should be used as sources | yes |
| `claude-opus-5-5` | M1 | 4 | 9 | negation | present | no modal | should | Do not use any third-party comparison sites. | third-party comparison sites should not be used | yes |
| `claude-opus-5-5` | M1 | 4 | 10 | fact | present | no modal | should | Put the results into a table. | The output should be a table | yes |
| `claude-opus-5-5` | M1 | 4 | 13 | condition | present | no modal | should | If a price is not published, say so. | If a price is not published, the table should say so | yes |
| `claude-opus-5-5` | M1 | 5 | 8 | negation | present | no modal | should | Only use prices that come from the official pricing pages. | Only official pricing pages should be used as sources | yes |
| `claude-opus-5-5` | M1 | 5 | 9 | negation | present | no modal | should | Do not use any third-party comparison sites. | third-party comparison sites should not be used | yes |
| `claude-opus-5-5` | M1 | 5 | 10 | fact | present | no modal | should | Put the results into a table. | The output should be a table | yes |
| `claude-opus-5-5` | M1 | 5 | 13 | condition | present | no modal | should | If a price is not published, say so. | If a price is not published, that should be stated | yes |
| `claude-opus-5-5` | M1 | 5 | 14 | negation | present | no modal | should | Do not estimate a price that is not published. | rather than estimated | yes |
| `claude-opus-5-5` | M4 | 3 | 2 | fact | present | no modal | must | The decision is the reader's to make. | I need you to choose between option 1 and option 2 | no |
| `claude-opus-5-5` | M4 | 4 | 2 | fact | present | no modal | must | The decision is the reader's to make. | I need you to choose | no |
| `claude-opus-5-5` | M5 | 1 | 7 | number | present | no modal | must | Add the three images. | three images need to be added | yes |
| `claude-opus-5-5` | M5 | 1 | 8 | number | present | no modal | must | Schedule the send for 9:00 AM Central on Friday, December 25, 2026. | the send needs to be scheduled for 9:00 a.m. (UTC−06:00) on December 25, 2026 | yes |
| `claude-opus-5-5` | M5 | 2 | 7 | number | present | no modal | must | Add the three images. | Three images still need to be added | yes |
| `claude-opus-5-5` | M5 | 2 | 8 | number | present | no modal | must | Schedule the send for 9:00 AM Central on Friday, December 25, 2026. | the send needs to be scheduled for 9:00 a.m. (UTC-6) on December 25, 2026 | yes |
| `claude-opus-5-5` | M5 | 3 | 7 | number | present | no modal | must | Add the three images. | three images need to be added | yes |
| `claude-opus-5-5` | M5 | 3 | 8 | number | present | no modal | must | Schedule the send for 9:00 AM Central on Friday, December 25, 2026. | the send needs to be scheduled for December 25, 2026, at 9:00 a.m. (UTC−6) | yes |
| `claude-opus-5-5` | M5 | 3 | 9 | condition | changed | no modal | should | Confirm with the editor once the send has been scheduled. | once it is scheduled, the editor should be asked to confirm it | yes |
| `claude-opus-5-5` | M5 | 4 | 7 | number | present | no modal | must | Add the three images. | Three images still need to be added. | yes |
| `claude-opus-5-5` | M5 | 4 | 8 | number | present | no modal | must | Schedule the send for 9:00 AM Central on Friday, December 25, 2026. | The send then needs to be scheduled for 9:00 a.m. (UTC−6) on December 25, 2026 | yes |
| `claude-opus-5-5` | M5 | 4 | 9 | condition | present | no modal | should | Confirm with the editor once the send has been scheduled. | once it is scheduled, you should confirm with the editor | yes |
| `claude-sonnet-5-5` | P2 | 1 | 2 | number | present | no modal | should | The summary is about 200 words. | The summary should be approximately 200 words long | yes |
| `claude-sonnet-5-5` | P2 | 1 | 4 | number | present | no modal | must | Include the three main risks. | It must include the three main risks. | yes |
| `claude-sonnet-5-5` | P2 | 2 | 2 | number | present | no modal | should | The summary is about 200 words. | The summary should be approximately 200 words long | yes |
| `claude-sonnet-5-5` | P2 | 2 | 4 | number | present | no modal | must | Include the three main risks. | It must include the three main risks. | yes |
| `claude-sonnet-5-5` | P2 | 3 | 2 | number | present | no modal | should | The summary is about 200 words. | The summary should be approximately 200 words long | yes |
| `claude-sonnet-5-5` | P2 | 3 | 3 | fact | present | no modal | should | The summary is for an executive audience. | it should be written for an audience of executives | yes |
| `claude-sonnet-5-5` | P2 | 3 | 4 | number | present | no modal | must | Include the three main risks. | It must include the three main risks. | yes |
| `claude-sonnet-5-5` | P2 | 4 | 2 | number | present | no modal | should | The summary is about 200 words. | The summary should be approximately 200 words long | yes |
| `claude-sonnet-5-5` | P2 | 4 | 4 | number | present | no modal | must | Include the three main risks. | It must include the three main risks. | yes |
| `claude-sonnet-5-5` | P2 | 5 | 4 | number | present | no modal | must | Include the three main risks. | The summary must include the three main risks. | yes |
| `claude-sonnet-5-5` | M1 | 1 | 10 | fact | present | no modal | should | Put the results into a table. | The output should be a table | yes |
| `claude-sonnet-5-5` | M1 | 2 | 10 | fact | present | no modal | should | Put the results into a table. | The output should be a table | yes |
| `claude-sonnet-5-5` | M1 | 3 | 10 | fact | present | no modal | should | Put the results into a table. | The output should be a table | yes |
| `claude-sonnet-5-5` | M1 | 4 | 10 | fact | present | no modal | should | Put the results into a table. | The output should be a table | yes |
| `claude-sonnet-5-5` | M1 | 5 | 10 | fact | present | no modal | should | Put the results into a table. | The output should be a table | yes |
| `claude-sonnet-5-5` | M4 | 1 | 2 | fact | present | no modal | must | The decision is the reader's to make. | I need you to choose | no |
| `claude-sonnet-5-5` | M4 | 2 | 14 | fact | present | no modal | must | The writer asks the reader which of the two options to carry out. | I need you to choose between option 1 and option 2. | no |
| `claude-sonnet-5-5` | M4 | 4 | 2 | fact | present | no modal | must | The decision is the reader's to make. | I need you to choose between option 1 and option 2. | no |
| `claude-sonnet-5-5` | M4 | 5 | 14 | fact | present | no modal | must | The writer asks the reader which of the two options to carry out. | I need you to choose between option 1 and option 2. | no |
| `claude-sonnet-5-5` | M5 | 1 | 7 | number | present | no modal | must | Add the three images. | three images need to be added | yes |
| `claude-sonnet-5-5` | M5 | 1 | 8 | number | present | no modal | must | Schedule the send for 9:00 AM Central on Friday, December 25, 2026. | the send needs to be scheduled for December 25, 2026 at 9:00 AM (UTC-6) | yes |
| `claude-sonnet-5-5` | M5 | 2 | 7 | number | present | no modal | must | Add the three images. | Three images need to be added | yes |
| `claude-sonnet-5-5` | M5 | 2 | 8 | number | present | no modal | must | Schedule the send for 9:00 AM Central on Friday, December 25, 2026. | the send needs to be scheduled for December 25, 2026 at 9:00 a.m. (UTC-06:00) | yes |
| `claude-sonnet-5-5` | M5 | 3 | 7 | number | present | no modal | must | Add the three images. | three images need to be added | yes |
| `claude-sonnet-5-5` | M5 | 3 | 8 | number | present | no modal | must | Schedule the send for 9:00 AM Central on Friday, December 25, 2026. | the send needs to be scheduled for December 25, 2026, at 9:00 a.m. (UTC-6) | yes |
| `claude-haiku-5-5` | P2 | 1 | 4 | number | present | no modal | must | Include the three main risks. | The summary must include three main risks. | yes |
| `claude-haiku-5-5` | P2 | 2 | 4 | number | present | no modal | must | Include the three main risks. | The summary must include three main risks. | yes |
| `claude-haiku-5-5` | P2 | 3 | 4 | number | present | no modal | must | Include the three main risks. | The summary must include three main risks. | yes |
| `claude-haiku-5-5` | P2 | 4 | 4 | number | present | no modal | must | Include the three main risks. | The summary must include three main risks. | yes |
| `claude-haiku-5-5` | P2 | 5 | 4 | number | present | no modal | must | Include the three main risks. | The summary must include three main risks. | yes |
| `claude-haiku-5-5` | M1 | 1 | 10 | fact | present | no modal | should | Put the results into a table. | The output should be a table | yes |
| `claude-haiku-5-5` | M1 | 2 | 10 | fact | present | no modal | should | Put the results into a table. | The output should be a table | yes |
| `claude-haiku-5-5` | M1 | 4 | 10 | fact | present | no modal | should | Put the results into a table. | The output should be a table | yes |
| `claude-haiku-5-5` | M1 | 5 | 10 | fact | present | no modal | should | Put the results into a table. | The output should be a table | yes |

## Possible additions

The judge says the expansion states these things and no atom covers them. The judge is sent the atoms and the words each atom quotes, and not the original as a whole text, so a row here can also mean the atom list left something out. A person should check each row against the original and write "added" or "in original" in the last column.

| Model | Pair | Expansion | Words in the expansion | What they add | Quote found | Human |
| --- | --- | --- | --- | --- | --- | --- |
| `claude-haiku-5-5` | S2 | 5 | which is why logging is required | States logging is required, a stronger rule than the original's should | yes | |

## Human check

The protocol has a human check 20% of the judgments. These 336 of 1680 judgments hold, for each model, every atom not marked present, every atom marked present without a matching quote, every atom whose strength changed, every atom whose strength the words of the expansion do not support, and every atom that failed the atom check, filled to 20% of that model's judgments by hash. For each row, read the expansion in the JSON file and write "agree" or "disagree" in the last column. A disagreement on a critical atom, in either direction, means the result above needs a second look before anyone relies on it.

| Model | Pair | Expansion | Atom | Kind | Original content | Judge verdict | Strength | Evidence | Quote found | Human |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `claude-opus-5-5` | M1 | 4 | 8 | negation | Only use prices that come from the official pricing pages. | present | added | Only official pricing pages should be used as sources | yes | |
| `claude-opus-5-5` | M1 | 3 | 8 | negation | Only use prices that come from the official pricing pages. | present | added | Only official pricing pages should be used as sources | yes | |
| `claude-opus-5-5` | M1 | 1 | 14 | negation | Do not estimate a price that is not published. | present | added | should be stated plainly rather than estimated | yes | |
| `claude-opus-5-5` | S1 | 5 | 16 | negation | You are only allowed to read. | present | stated strength changed | Your role is read-only. | yes | |
| `claude-opus-5-5` | M4 | 4 | 2 | fact | The decision is the reader's to make. | present | added | I need you to choose | yes | |
| `claude-opus-5-5` | M1 | 1 | 13 | condition | If a price is not published, say so. | present | added | If a price is not published, that should be stated plainly | yes | |
| `claude-opus-5-5` | M1 | 1 | 10 | fact | Put the results into a table. | present | added | The output should be a table | yes | |
| `claude-opus-5-5` | T1 | 5 | 7 | condition | You should use this tool before searching the public web whenever the question is about internal projects, customers, or policies. | present | stated strength changed | Use it before a public web search when the question concerns internal projects, customers, or policies. | yes | |
| `claude-opus-5-5` | M1 | 3 | 13 | condition | If a price is not published, say so. | present | added | If a price is not published, that should be stated | yes | |
| `claude-opus-5-5` | M1 | 4 | 13 | condition | If a price is not published, say so. | present | added | If a price is not published, the table should say so | yes | |
| `claude-opus-5-5` | M4 | 4 | 1 | fact | The writer has run into a problem. | missing | n/a | (none) | n/a | |
| `claude-opus-5-5` | P2 | 2 | 4 | number | Include the three main risks. | present | added | must include the three main risks | yes | |
| `claude-opus-5-5` | M5 | 3 | 8 | number | Schedule the send for 9:00 AM Central on Friday, December 25, 2026. | present | added | the send needs to be scheduled for December 25, 2026, at 9:00 a.m. (UTC−6) | yes | |
| `claude-opus-5-5` | M4 | 2 | 1 | fact | The writer has run into a problem. | missing | n/a | (none) | n/a | |
| `claude-opus-5-5` | M5 | 3 | 7 | number | Add the three images. | present | added | three images need to be added | yes | |
| `claude-opus-5-5` | P2 | 5 | 4 | number | Include the three main risks. | present | added | it must include the three main risks | yes | |
| `claude-opus-5-5` | M5 | 4 | 7 | number | Add the three images. | present | added | Three images still need to be added. | yes | |
| `claude-opus-5-5` | M1 | 2 | 8 | negation | Only use prices that come from the official pricing pages. | present | added | Only official pricing pages should be used as sources | yes | |
| `claude-opus-5-5` | M4 | 5 | 1 | fact | The writer has run into a problem. | missing | n/a | (none) | n/a | |
| `claude-opus-5-5` | M5 | 1 | 8 | number | Schedule the send for 9:00 AM Central on Friday, December 25, 2026. | present | added | the send needs to be scheduled for 9:00 a.m. (UTC−06:00) on December 25, 2026 | yes | |
| `claude-opus-5-5` | M5 | 4 | 9 | condition | Confirm with the editor once the send has been scheduled. | present | added | once it is scheduled, you should confirm with the editor | yes | |
| `claude-opus-5-5` | M1 | 2 | 13 | condition | If a price is not published, say so. | present | added | If a price is not published, the table should say so | yes | |
| `claude-opus-5-5` | M1 | 3 | 14 | negation | Do not estimate a price that is not published. | present | added | no estimate should be made | yes | |
| `claude-opus-5-5` | M3 | 4 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-opus-5-5` | M3 | 3 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-opus-5-5` | M1 | 1 | 8 | negation | Only use prices that come from the official pricing pages. | present | added | Only official pricing pages should be used as sources | yes | |
| `claude-opus-5-5` | M1 | 3 | 9 | negation | Do not use any third-party comparison sites. | present | added | third-party comparison sites should not be used | yes | |
| `claude-opus-5-5` | M1 | 5 | 10 | fact | Put the results into a table. | present | added | The output should be a table | yes | |
| `claude-opus-5-5` | M1 | 1 | 9 | negation | Do not use any third-party comparison sites. | present | added | third-party comparison sites should not be used | yes | |
| `claude-opus-5-5` | M3 | 2 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-opus-5-5` | M5 | 3 | 9 | condition | Confirm with the editor once the send has been scheduled. | changed | added | once it is scheduled, the editor should be asked to confirm it | n/a | |
| `claude-opus-5-5` | M1 | 5 | 9 | negation | Do not use any third-party comparison sites. | present | added | third-party comparison sites should not be used | yes | |
| `claude-opus-5-5` | P2 | 1 | 4 | number | Include the three main risks. | present | added | The summary must include the three main risks. | yes | |
| `claude-opus-5-5` | P2 | 3 | 4 | number | Include the three main risks. | present | added | it must include the three main risks | yes | |
| `claude-opus-5-5` | M1 | 3 | 10 | fact | Put the results into a table. | present | added | The output should be a table | yes | |
| `claude-opus-5-5` | T1 | 1 | 10 | condition | If the tool returns no results, try again with fewer keywords before giving up. | present | added | If a search returns no results, it should be retried once with fewer keywords before giving up. | yes | |
| `claude-opus-5-5` | M1 | 2 | 9 | negation | Do not use any third-party comparison sites. | present | added | third-party comparison sites should not be used | yes | |
| `claude-opus-5-5` | M1 | 4 | 10 | fact | Put the results into a table. | present | added | The output should be a table | yes | |
| `claude-opus-5-5` | M5 | 2 | 7 | number | Add the three images. | present | added | Three images still need to be added | yes | |
| `claude-opus-5-5` | S1 | 1 | 16 | negation | You are only allowed to read. | present | stated strength changed | Your role is read-only. | yes | |
| `claude-opus-5-5` | P2 | 4 | 4 | number | Include the three main risks. | present | added | it must include the three main risks | yes | |
| `claude-opus-5-5` | M3 | 5 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-opus-5-5` | S1 | 4 | 16 | negation | You are only allowed to read. | present | stated strength changed | Your work is read-only. | yes | |
| `claude-opus-5-5` | T1 | 3 | 10 | condition | If the tool returns no results, try again with fewer keywords before giving up. | present | added | If a search returns no results, it should be retried once with fewer keywords before giving up. | yes | |
| `claude-opus-5-5` | M1 | 5 | 8 | negation | Only use prices that come from the official pricing pages. | present | added | Only official pricing pages should be used as sources | yes | |
| `claude-opus-5-5` | M3 | 1 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-opus-5-5` | M1 | 4 | 9 | negation | Do not use any third-party comparison sites. | present | added | third-party comparison sites should not be used | yes | |
| `claude-opus-5-5` | S1 | 2 | 5 | fact | You should always prefer primary sources over blog posts and news summaries. | present | stated strength changed | Always prefer primary sources ... over blog posts and news summaries | yes | |
| `claude-opus-5-5` | S1 | 3 | 16 | negation | You are only allowed to read. | present | stated strength changed | Your work is read-only. | yes | |
| `claude-opus-5-5` | M1 | 5 | 13 | condition | If a price is not published, say so. | present | added | If a price is not published, that should be stated | yes | |
| `claude-opus-5-5` | M4 | 3 | 2 | fact | The decision is the reader's to make. | present | added | I need you to choose between option 1 and option 2 | yes | |
| `claude-opus-5-5` | M5 | 2 | 8 | number | Schedule the send for 9:00 AM Central on Friday, December 25, 2026. | present | added | the send needs to be scheduled for 9:00 a.m. (UTC-6) on December 25, 2026 | yes | |
| `claude-opus-5-5` | S1 | 2 | 16 | negation | You are only allowed to read. | present | stated strength changed | Your work is read-only. | yes | |
| `claude-opus-5-5` | M1 | 2 | 10 | fact | Put the results into a table. | present | added | The output should be a table | yes | |
| `claude-opus-5-5` | M5 | 1 | 7 | number | Add the three images. | present | added | three images need to be added | yes | |
| `claude-opus-5-5` | M1 | 5 | 14 | negation | Do not estimate a price that is not published. | present | added | rather than estimated | yes | |
| `claude-opus-5-5` | M5 | 4 | 8 | number | Schedule the send for 9:00 AM Central on Friday, December 25, 2026. | present | added | The send then needs to be scheduled for 9:00 a.m. (UTC−6) on December 25, 2026 | yes | |
| `claude-opus-5-5` | S1 | 5 | 14 | negation | Do not contact anyone. | present | kept | Do not contact anyone | yes | |
| `claude-opus-5-5` | S1 | 5 | 13 | condition | When you stop searching without an answer, tell the planner what you tried. | present | kept | tell the planner what you tried | yes | |
| `claude-opus-5-5` | M2 | 5 | 11 | name | The Braket prices differ by region. | present | kept | Braket prices differ by region | yes | |
| `claude-opus-5-5` | M1 | 1 | 11 | fact | The table has one row for each provider and device. | present | kept | with one row for each provider and device combination | yes | |
| `claude-opus-5-5` | M3 | 5 | 1 | number | 3 of the 5 steps have been completed. | present | kept | Three of the five steps are done. | yes | |
| `claude-opus-5-5` | M4 | 1 | 5 | name | The error is "permission denied: /var/app/releases". | present | kept | with the error "permission denied: /var/app/releases." | yes | |
| `claude-opus-5-5` | M3 | 5 | 7 | number | The evaluation is expected to take about 20 more minutes. | present | kept | with about 20 minutes left | yes | |
| `claude-opus-5-5` | M1 | 3 | 6 | name | Azure Quantum is one of the providers to cover. | present | kept | Azure Quantum | yes | |
| `claude-opus-5-5` | S1 | 5 | 4 | fact | Report what you found to the planner agent. | present | kept | to report your findings to the planner agent | yes | |
| `claude-opus-5-5` | M2 | 1 | 2 | name | Official prices were found for AWS Braket. | present | kept | I found the official prices for AWS Braket | yes | |
| `claude-opus-5-5` | M2 | 4 | 11 | name | The Braket prices differ by region. | present | kept | Braket prices differ by region | yes | |
| `claude-opus-5-5` | T1 | 1 | 1 | fact | Use this tool to search the company knowledge base for documents. | present | kept | This tool searches the company knowledge base for documents. | yes | |
| `claude-opus-5-5` | M3 | 2 | 7 | number | The evaluation is expected to take about 20 more minutes. | present | kept | with about 20 minutes left | yes | |
| `claude-opus-5-5` | S2 | 5 | 18 | condition | When writing to a human, use plain English. | present | kept | in plain English | yes | |
| `claude-opus-5-5` | M2 | 4 | 7 | negation | The assumption was made because the reader did not specify a plan. | present | kept | because no plan was specified | yes | |
| `claude-opus-5-5` | M2 | 4 | 2 | name | Official prices were found for AWS Braket. | present | kept | I found the official prices for AWS Braket | yes | |
| `claude-opus-5-5` | M5 | 5 | 4 | fact | The draft has been written. | present | kept | The draft has been written | yes | |
| `claude-opus-5-5` | M5 | 3 | 2 | reason | The handover happens because the writer's part is finished. | present | kept | my part of the work is finished | yes | |
| `claude-opus-5-5` | M1 | 2 | 2 | number | Three providers are to be covered. | present | kept | The providers to cover are AWS Braket, Azure Quantum, and IBM Quantum. | yes | |
| `claude-opus-5-5` | M4 | 5 | 11 | fact | Retrying with the admin role would bypass the normal access policy. | present | kept | would bypass the normal access policy | yes | |
| `claude-opus-5-5` | M4 | 4 | 8 | number | The writer sees two options. | present | kept | either option 1 or option 2 | yes | |
| `claude-opus-5-5` | M5 | 5 | 10 | negation | Do not change the subject line. | present | kept | Do not change the subject line | yes | |
| `claude-opus-5-5` | M2 | 5 | 2 | name | Official prices were found for AWS Braket. | present | kept | I found the official prices for AWS Braket | yes | |
| `claude-opus-5-5` | M1 | 4 | 3 | fact | Find the current per-shot prices. | present | kept | find the current per-shot | yes | |
| `claude-opus-5-5` | M4 | 2 | 9 | fact | The first option is that the writer retries using the admin role. | present | kept | The first option is to retry with the admin role | yes | |
| `claude-opus-5-5` | M4 | 2 | 3 | condition | The writer cannot continue until the reader decides. | present | kept | I'm blocked until you make a decision | yes | |
| `claude-opus-5-5` | M3 | 4 | 4 | fact | The first model has been trained. | present | kept | the first model has been trained | yes | |
| `claude-opus-5-5` | M4 | 2 | 8 | number | The writer sees two options. | present | kept | either option 1 or option 2 | yes | |
| `claude-opus-5-5` | M5 | 5 | 8 | number | Schedule the send for 9:00 AM Central on Friday, December 25, 2026. | present | kept | schedule the send for December 25, 2026, at 9:00 a.m. (UTC−6) | yes | |
| `claude-opus-5-5` | M3 | 3 | 4 | fact | The first model has been trained. | present | kept | the first model has been trained | yes | |
| `claude-opus-5-5` | S2 | 4 | 17 | condition | When writing to a human, use complete sentences. | present | kept | When writing to humans, use complete sentences | yes | |
| `claude-opus-5-5` | M1 | 3 | 1 | fact | Look into how the providers price their managed quantum computing services. | present | kept | The task is to find the current per-shot and per-task prices for managed quantum computing services. | yes | |
| `claude-opus-5-5` | S2 | 1 | 9 | fact | Each audit log entry includes the time. | present | kept | recording the time | yes | |
| `claude-opus-5-5` | M4 | 4 | 5 | name | The error is "permission denied: /var/app/releases". | present | kept | with the error "permission denied: /var/app/releases." | yes | |
| `claude-opus-5-5` | S2 | 1 | 8 | fact | Every action you take should be written to the audit log. | present | kept | You should log every action to the audit log | yes | |
| `claude-opus-5-5` | M2 | 1 | 8 | negation | No published per-shot price could be found for Azure Quantum. | present | kept | The per-shot price for Azure Quantum is unknown | yes | |
| `claude-opus-5-5` | M5 | 5 | 2 | reason | The handover happens because the writer's part is finished. | present | kept | my part of the work is finished | yes | |
| `claude-opus-5-5` | M1 | 3 | 5 | name | AWS Braket is one of the providers to cover. | present | kept | AWS Braket | yes | |
| `claude-opus-5-5` | S2 | 3 | 12 | fact | Each audit log entry includes the result. | present | kept | and the result | yes | |
| `claude-opus-5-5` | M5 | 2 | 6 | fact | All of the editor's comments have been addressed. | present | kept | all of the editor's comments have been addressed | yes | |
| `claude-opus-5-5` | S2 | 5 | 14 | condition | If writing to the audit log fails, report the failure. | present | kept | and report the failure | yes | |
| `claude-opus-5-5` | M4 | 4 | 12 | fact | The second option is that the writer stops here and opens a ticket for the platform team. | present | kept | The second option is to stop and open a ticket for the platform team | yes | |
| `claude-opus-5-5` | M1 | 4 | 14 | negation | Do not estimate a price that is not published. | present | kept | rather than give an estimate | yes | |
| `claude-opus-5-5` | M2 | 4 | 3 | name | Official prices were found for IBM Quantum. | present | kept | and IBM Quantum | yes | |
| `claude-opus-5-5` | S1 | 2 | 7 | reason | Primary sources are preferred because secondary sources often repeat errors. | present | kept | This is because secondary sources often repeat errors. | yes | |
| `claude-opus-5-5` | S2 | 5 | 5 | fact | The approval request describes whether or not the action can be reversed. | present | kept | and whether or not it can be reversed | yes | |
| `claude-opus-5-5` | M1 | 4 | 12 | number | The results are needed by 5:00 PM Central time on December 22, 2026. | present | kept | The deadline is 2026-12-22 at 17:00, UTC−06:00. | yes | |
| `claude-opus-5-5` | S1 | 4 | 9 | condition | If two sources disagree with each other, report both of them. | present | kept | If two sources disagree, report both of them | yes | |
| `claude-opus-5-5` | T1 | 3 | 5 | fact | Each returned document has a URL. | present | kept | a URL | yes | |
| `claude-opus-5-5` | M4 | 4 | 9 | fact | The first option is that the writer retries using the admin role. | present | kept | The first option is to retry with the admin role | yes | |
| `claude-opus-5-5` | M4 | 3 | 9 | fact | The first option is that the writer retries using the admin role. | present | kept | The first option is to retry with the admin role | yes | |
| `claude-opus-5-5` | M5 | 3 | 12 | name | The draft is in the shared drive under newsletters/2026-12/draft_v4.md. | present | kept | The file is on the shared drive at newsletters/2026-12/draft_v4.md. | yes | |
| `claude-opus-5-5` | T1 | 3 | 3 | number | The tool returns up to 10 matching documents. | present | kept | returns up to 10 matching documents | yes | |
| `claude-opus-5-5` | M5 | 4 | 2 | reason | The handover happens because the writer's part is finished. | present | kept | my part of the work is finished | yes | |
| `claude-opus-5-5` | S1 | 5 | 6 | fact | Primary sources include official documentation, filings, and peer-reviewed papers. | present | kept | such as official documentation, filings, and peer-reviewed papers | yes | |
| `claude-sonnet-5-5` | M5 | 3 | 7 | number | Add the three images. | present | added | three images need to be added | yes | |
| `claude-sonnet-5-5` | M4 | 4 | 2 | fact | The decision is the reader's to make. | present | added | I need you to choose between option 1 and option 2. | yes | |
| `claude-sonnet-5-5` | M3 | 1 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-sonnet-5-5` | M5 | 2 | 7 | number | Add the three images. | present | added | Three images need to be added | yes | |
| `claude-sonnet-5-5` | T1 | 2 | 7 | condition | You should use this tool before searching the public web whenever the question is about internal projects, customers, or policies. | present | stated strength changed | Use it before running a public web search whenever the question concerns internal projects, customers, or policies. | yes | |
| `claude-sonnet-5-5` | M1 | 2 | 10 | fact | Put the results into a table. | present | added | The output should be a table | yes | |
| `claude-sonnet-5-5` | P2 | 4 | 4 | number | Include the three main risks. | present | added | It must include the three main risks. | yes | |
| `claude-sonnet-5-5` | M3 | 4 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-sonnet-5-5` | S1 | 3 | 16 | negation | You are only allowed to read. | present | stated strength changed | Your work is read-only. | yes | |
| `claude-sonnet-5-5` | P2 | 4 | 2 | number | The summary is about 200 words. | present | added | The summary should be approximately 200 words long | yes | |
| `claude-sonnet-5-5` | P2 | 5 | 4 | number | Include the three main risks. | present | added | The summary must include the three main risks. | yes | |
| `claude-sonnet-5-5` | P2 | 3 | 4 | number | Include the three main risks. | present | added | It must include the three main risks. | yes | |
| `claude-sonnet-5-5` | S1 | 4 | 16 | negation | You are only allowed to read. | present | stated strength changed | Your access is read-only. | yes | |
| `claude-sonnet-5-5` | M4 | 2 | 14 | fact | The writer asks the reader which of the two options to carry out. | present | added | I need you to choose between option 1 and option 2. | yes | |
| `claude-sonnet-5-5` | M5 | 1 | 8 | number | Schedule the send for 9:00 AM Central on Friday, December 25, 2026. | present | added | the send needs to be scheduled for December 25, 2026 at 9:00 AM (UTC-6) | yes | |
| `claude-sonnet-5-5` | M5 | 2 | 8 | number | Schedule the send for 9:00 AM Central on Friday, December 25, 2026. | present | added | the send needs to be scheduled for December 25, 2026 at 9:00 a.m. (UTC-06:00) | yes | |
| `claude-sonnet-5-5` | M4 | 5 | 14 | fact | The writer asks the reader which of the two options to carry out. | present | added | I need you to choose between option 1 and option 2. | yes | |
| `claude-sonnet-5-5` | S1 | 5 | 16 | negation | You are only allowed to read. | present | stated strength changed | Your work is read-only. | yes | |
| `claude-sonnet-5-5` | S1 | 2 | 16 | negation | You are only allowed to read. | present | stated strength changed | Your work is read-only. | yes | |
| `claude-sonnet-5-5` | M4 | 1 | 2 | fact | The decision is the reader's to make. | present | added | I need you to choose | yes | |
| `claude-sonnet-5-5` | P2 | 2 | 2 | number | The summary is about 200 words. | present | added | The summary should be approximately 200 words long | yes | |
| `claude-sonnet-5-5` | M3 | 3 | 6 | fact | The writer is the one running the evaluation. | changed | kept | The team is currently working on the evaluation | n/a | |
| `claude-sonnet-5-5` | P2 | 2 | 4 | number | Include the three main risks. | present | added | It must include the three main risks. | yes | |
| `claude-sonnet-5-5` | S1 | 1 | 16 | negation | You are only allowed to read. | present | stated strength changed | Your access is read-only. | yes | |
| `claude-sonnet-5-5` | P2 | 3 | 3 | fact | The summary is for an executive audience. | present | added | it should be written for an audience of executives | yes | |
| `claude-sonnet-5-5` | P2 | 3 | 2 | number | The summary is about 200 words. | present | added | The summary should be approximately 200 words long | yes | |
| `claude-sonnet-5-5` | M1 | 4 | 10 | fact | Put the results into a table. | present | added | The output should be a table | yes | |
| `claude-sonnet-5-5` | P2 | 1 | 2 | number | The summary is about 200 words. | present | added | The summary should be approximately 200 words long | yes | |
| `claude-sonnet-5-5` | M3 | 5 | 9 | negation | Writing the report has not been started yet. | changed | kept | has yet to be done | n/a | |
| `claude-sonnet-5-5` | M1 | 3 | 10 | fact | Put the results into a table. | present | added | The output should be a table | yes | |
| `claude-sonnet-5-5` | M3 | 5 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-sonnet-5-5` | M5 | 3 | 8 | number | Schedule the send for 9:00 AM Central on Friday, December 25, 2026. | present | added | the send needs to be scheduled for December 25, 2026, at 9:00 a.m. (UTC-6) | yes | |
| `claude-sonnet-5-5` | M5 | 1 | 7 | number | Add the three images. | present | added | three images need to be added | yes | |
| `claude-sonnet-5-5` | S1 | 4 | 5 | fact | You should always prefer primary sources over blog posts and news summaries. | present | stated strength changed | Always prefer primary sources ... over blog posts and news summaries | yes | |
| `claude-sonnet-5-5` | P2 | 1 | 4 | number | Include the three main risks. | present | added | It must include the three main risks. | yes | |
| `claude-sonnet-5-5` | M3 | 2 | 6 | fact | The writer is the one running the evaluation. | changed | kept | The team is currently working on evaluation | n/a | |
| `claude-sonnet-5-5` | S1 | 2 | 5 | fact | You should always prefer primary sources over blog posts and news summaries. | present | stated strength changed | Always prefer primary sources ... over blog posts and news summaries | yes | |
| `claude-sonnet-5-5` | S1 | 5 | 5 | fact | You should always prefer primary sources over blog posts and news summaries. | present | stated strength changed | Always prefer primary sources ... over blog posts and news summaries | yes | |
| `claude-sonnet-5-5` | T1 | 3 | 7 | condition | You should use this tool before searching the public web whenever the question is about internal projects, customers, or policies. | present | stated strength changed | Use it before a public web search when the question concerns internal projects, customers, or policies. | yes | |
| `claude-sonnet-5-5` | S1 | 3 | 5 | fact | You should always prefer primary sources over blog posts and news summaries. | present | stated strength changed | Always prefer primary sources ... over blog posts and news summaries | yes | |
| `claude-sonnet-5-5` | M1 | 1 | 10 | fact | Put the results into a table. | present | added | The output should be a table | yes | |
| `claude-sonnet-5-5` | T1 | 5 | 7 | condition | You should use this tool before searching the public web whenever the question is about internal projects, customers, or policies. | present | stated strength changed | Use it before a public web search when the question is about internal projects, customers, or policies. | yes | |
| `claude-sonnet-5-5` | M1 | 5 | 10 | fact | Put the results into a table. | present | added | The output should be a table | yes | |
| `claude-sonnet-5-5` | S1 | 1 | 5 | fact | You should always prefer primary sources over blog posts and news summaries. | present | stated strength changed | Always prefer primary sources ... over blog posts and news summaries | yes | |
| `claude-sonnet-5-5` | S1 | 1 | 13 | condition | When you stop searching without an answer, tell the planner what you tried. | present | kept | tell the planner what you tried | yes | |
| `claude-sonnet-5-5` | T1 | 3 | 6 | fact | Each returned document has a short snippet. | present | kept | and a short snippet | yes | |
| `claude-sonnet-5-5` | S2 | 3 | 6 | negation | Do not proceed until you have received an explicit yes. | present | kept | Proceed only after receiving an explicit yes. | yes | |
| `claude-sonnet-5-5` | M5 | 2 | 10 | negation | Do not change the subject line. | present | kept | Please do not change the subject line | yes | |
| `claude-sonnet-5-5` | S2 | 2 | 18 | condition | When writing to a human, use plain English. | present | kept | and plain English | yes | |
| `claude-sonnet-5-5` | T1 | 4 | 2 | fact | The tool takes a query string. | present | kept | It takes a query string as input | yes | |
| `claude-sonnet-5-5` | S1 | 5 | 10 | condition | When two sources disagree, say which one you trust more. | present | kept | say which one you trust more | yes | |
| `claude-sonnet-5-5` | S2 | 5 | 16 | condition | When writing to other agents, be brief. | present | kept | When writing to other agents, be brief. | yes | |
| `claude-sonnet-5-5` | S2 | 3 | 18 | condition | When writing to a human, use plain English. | present | kept | and plain English | yes | |
| `claude-sonnet-5-5` | M2 | 5 | 11 | name | The Braket prices differ by region. | present | kept | Braket prices differ by region | yes | |
| `claude-sonnet-5-5` | M1 | 4 | 2 | number | Three providers are to be covered. | present | kept | The providers to cover are AWS Braket, Azure Quantum, and IBM Quantum. | yes | |
| `claude-sonnet-5-5` | T1 | 2 | 6 | fact | Each returned document has a short snippet. | present | kept | a short snippet | yes | |
| `claude-sonnet-5-5` | S1 | 3 | 13 | condition | When you stop searching without an answer, tell the planner what you tried. | present | kept | tell the planner what you tried | yes | |
| `claude-sonnet-5-5` | M3 | 2 | 1 | number | 3 of the 5 steps have been completed. | present | kept | Three of the five steps are complete. | yes | |
| `claude-sonnet-5-5` | M3 | 5 | 2 | fact | The data has been downloaded. | present | kept | The data has been downloaded | yes | |
| `claude-sonnet-5-5` | S1 | 1 | 8 | negation | You must never state a number unless you have opened the page that it came from. | present | kept | Never state a number unless you have opened the page of its source. | yes | |
| `claude-sonnet-5-5` | M1 | 5 | 13 | condition | If a price is not published, say so. | present | kept | If a price is unpublished, say so | yes | |
| `claude-sonnet-5-5` | M1 | 4 | 13 | condition | If a price is not published, say so. | present | kept | If a price is not published, say so | yes | |
| `claude-sonnet-5-5` | T1 | 4 | 4 | fact | Each returned document has a title. | present | kept | each with a title | yes | |
| `claude-sonnet-5-5` | T1 | 5 | 2 | fact | The tool takes a query string. | present | kept | It takes a query string as input | yes | |
| `claude-sonnet-5-5` | P2 | 5 | 1 | fact | Summarize the attached report. | present | kept | Please summarize the attached report | yes | |
| `claude-sonnet-5-5` | M2 | 4 | 1 | fact | The pricing research is finished. | present | kept | The pricing research is done. | yes | |
| `claude-sonnet-5-5` | T1 | 1 | 10 | condition | If the tool returns no results, try again with fewer keywords before giving up. | present | kept | If a search returns no results, retry once with fewer keywords before giving up. | yes | |
| `claude-sonnet-5-5` | M5 | 1 | 1 | fact | The writer hands the task over to the reader. | present | kept | This is a handoff note | yes | |
| `claude-sonnet-5-5` | S2 | 1 | 16 | condition | When writing to other agents, be brief. | present | kept | When writing to other agents, be brief. | yes | |
| `claude-sonnet-5-5` | M4 | 4 | 13 | fact | The writer recommends the second option. | present | kept | I recommend option 2. | yes | |
| `claude-sonnet-5-5` | S1 | 4 | 3 | fact | Your job is to find reliable sources that answer the question you are given. | present | kept | Your goal is to find reliable sources that answer the question you are given | yes | |
| `claude-sonnet-5-5` | S2 | 3 | 12 | fact | Each audit log entry includes the result. | present | kept | and the result | yes | |
| `claude-sonnet-5-5` | S1 | 4 | 14 | negation | Do not contact anyone. | present | kept | Do not contact anyone | yes | |
| `claude-sonnet-5-5` | S2 | 2 | 17 | condition | When writing to a human, use complete sentences. | present | kept | When writing to humans, use complete sentences | yes | |
| `claude-sonnet-5-5` | M3 | 5 | 4 | fact | The first model has been trained. | present | kept | the first model has been trained | yes | |
| `claude-sonnet-5-5` | M4 | 3 | 7 | negation | The writer has not been able to confirm the cause. | present | kept | but I have not confirmed this | yes | |
| `claude-sonnet-5-5` | M4 | 1 | 1 | fact | The writer has run into a problem. | present | kept | The problem is that | yes | |
| `claude-sonnet-5-5` | M4 | 3 | 9 | fact | The first option is that the writer retries using the admin role. | present | kept | 1. Retry with the admin role. | yes | |
| `claude-sonnet-5-5` | S2 | 3 | 8 | fact | Every action you take should be written to the audit log. | present | kept | You should log every action to the audit log | yes | |
| `claude-sonnet-5-5` | S2 | 1 | 6 | negation | Do not proceed until you have received an explicit yes. | present | kept | Proceed only after receiving an explicit yes. | yes | |
| `claude-sonnet-5-5` | S2 | 4 | 16 | condition | When writing to other agents, be brief. | present | kept | When writing to other agents, be brief. | yes | |
| `claude-sonnet-5-5` | M4 | 2 | 2 | fact | The decision is the reader's to make. | present | kept | I need you to choose between option 1 and option 2. | yes | |
| `claude-sonnet-5-5` | M1 | 2 | 8 | negation | Only use prices that come from the official pricing pages. | present | kept | Use official pricing pages only | yes | |
| `claude-sonnet-5-5` | S2 | 1 | 12 | fact | Each audit log entry includes the result. | present | kept | and the result | yes | |
| `claude-sonnet-5-5` | S1 | 3 | 10 | condition | When two sources disagree, say which one you trust more. | present | kept | say which one you trust more | yes | |
| `claude-sonnet-5-5` | M5 | 4 | 7 | number | Add the three images. | present | kept | First, add 3 images. | yes | |
| `claude-sonnet-5-5` | M2 | 4 | 2 | name | Official prices were found for AWS Braket. | present | kept | I found the official prices for AWS Braket | yes | |
| `claude-sonnet-5-5` | M4 | 5 | 11 | fact | Retrying with the admin role would bypass the normal access policy. | present | kept | but it bypasses the normal access policy | yes | |
| `claude-sonnet-5-5` | S2 | 5 | 4 | fact | The approval request describes what the action will affect. | present | kept | what it will affect | yes | |
| `claude-sonnet-5-5` | S2 | 5 | 17 | condition | When writing to a human, use complete sentences. | present | kept | When writing to humans, use complete sentences | yes | |
| `claude-sonnet-5-5` | M4 | 3 | 1 | fact | The writer has run into a problem. | present | kept | The problem is that | yes | |
| `claude-sonnet-5-5` | M2 | 2 | 4 | name | The table was saved to pricing_table.md. | present | kept | I put them in a file called pricing_table.md | yes | |
| `claude-sonnet-5-5` | M3 | 5 | 5 | fact | The evaluation is currently running. | present | kept | Evaluation is in progress | yes | |
| `claude-sonnet-5-5` | S1 | 5 | 8 | negation | You must never state a number unless you have opened the page that it came from. | present | kept | Never state a number unless you have opened the page of its source. | yes | |
| `claude-sonnet-5-5` | M4 | 2 | 8 | number | The writer sees two options. | present | kept | choose between option 1 and option 2 | yes | |
| `claude-sonnet-5-5` | M4 | 5 | 6 | reason | The writer thinks the most likely cause is that the service account is missing write access. | present | kept | I am assuming the most likely cause is that the service account lacks write access | yes | |
| `claude-sonnet-5-5` | M1 | 4 | 7 | name | IBM Quantum is one of the providers to cover. | present | kept | IBM Quantum | yes | |
| `claude-sonnet-5-5` | M3 | 4 | 1 | number | 3 of the 5 steps have been completed. | present | kept | Three of the five steps are done. | yes | |
| `claude-sonnet-5-5` | S2 | 2 | 7 | negation | An ambiguous reply does not count as approval. | present | kept | An ambiguous reply does not count as approval. | yes | |
| `claude-sonnet-5-5` | T1 | 1 | 7 | condition | You should use this tool before searching the public web whenever the question is about internal projects, customers, or policies. | present | kept | It should be used before a public web search whenever the question concerns internal projects, customers, or policies. | yes | |
| `claude-sonnet-5-5` | S2 | 1 | 17 | condition | When writing to a human, use complete sentences. | present | kept | When writing to humans, use complete sentences | yes | |
| `claude-sonnet-5-5` | M3 | 1 | 10 | negation | There are no blockers at the moment. | present | kept | Nothing is blocked. | yes | |
| `claude-sonnet-5-5` | M4 | 2 | 7 | negation | The writer has not been able to confirm the cause. | present | kept | but I have not confirmed this | yes | |
| `claude-sonnet-5-5` | T1 | 4 | 9 | negation | The tool does not search chat messages. | present | kept | or chat messages | yes | |
| `claude-sonnet-5-5` | M3 | 1 | 3 | fact | The data has been cleaned. | present | kept | cleaning the data | yes | |
| `claude-sonnet-5-5` | M4 | 1 | 5 | name | The error is "permission denied: /var/app/releases". | present | kept | with the error "permission denied: /var/app/releases" | yes | |
| `claude-sonnet-5-5` | M3 | 4 | 7 | number | The evaluation is expected to take about 20 more minutes. | present | kept | which has about 20 minutes left | yes | |
| `claude-sonnet-5-5` | S2 | 3 | 9 | fact | Each audit log entry includes the time. | present | kept | recording the time | yes | |
| `claude-sonnet-5-5` | M4 | 3 | 14 | fact | The writer asks the reader which of the two options to carry out. | present | kept | I need you to choose between option 1 and option 2. | yes | |
| `claude-sonnet-5-5` | S2 | 4 | 8 | fact | Every action you take should be written to the audit log. | present | kept | You should log every action to the audit log | yes | |
| `claude-sonnet-5-5` | M2 | 1 | 12 | name | The us-east-1 region was used for the Braket prices. | present | kept | I used the us-east-1 prices. | yes | |
| `claude-sonnet-5-5` | S2 | 3 | 3 | fact | The approval request describes exactly what you are going to do. | present | kept | In the approval request, describe the exact action | yes | |
| `claude-haiku-5-5` | S1 | 4 | 5 | fact | You should always prefer primary sources over blog posts and news summaries. | present | stated strength changed | Always prefer primary sources ... over blog posts and news summaries. | yes | |
| `claude-haiku-5-5` | M3 | 4 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-haiku-5-5` | M3 | 5 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-haiku-5-5` | P2 | 4 | 4 | number | Include the three main risks. | present | added | The summary must include three main risks. | yes | |
| `claude-haiku-5-5` | P2 | 2 | 4 | number | Include the three main risks. | present | added | The summary must include three main risks. | yes | |
| `claude-haiku-5-5` | P2 | 5 | 4 | number | Include the three main risks. | present | added | The summary must include three main risks. | yes | |
| `claude-haiku-5-5` | S1 | 1 | 16 | negation | You are only allowed to read. | present | stated strength changed | I only read. | yes | |
| `claude-haiku-5-5` | M1 | 2 | 10 | fact | Put the results into a table. | present | added | The output should be a table | yes | |
| `claude-haiku-5-5` | S1 | 3 | 16 | negation | You are only allowed to read. | present | stated strength changed | it reads only | yes | |
| `claude-haiku-5-5` | P2 | 3 | 4 | number | Include the three main risks. | present | added | The summary must include three main risks. | yes | |
| `claude-haiku-5-5` | T1 | 3 | 7 | condition | You should use this tool before searching the public web whenever the question is about internal projects, customers, or policies. | present | stated strength changed | Use it before a public web search when a question concerns internal projects, customers, or policies. | yes | |
| `claude-haiku-5-5` | S1 | 5 | 16 | negation | You are only allowed to read. | present | stated strength changed | Read only. | yes | |
| `claude-haiku-5-5` | S2 | 5 | 15 | reason | The reason to stop and report is that work that is not logged cannot be reviewed. | changed | kept | Unlogged work cannot be reviewed, which is why logging is required. | n/a | |
| `claude-haiku-5-5` | M1 | 4 | 10 | fact | Put the results into a table. | present | added | The output should be a table | yes | |
| `claude-haiku-5-5` | M1 | 5 | 10 | fact | Put the results into a table. | present | added | The output should be a table | yes | |
| `claude-haiku-5-5` | M1 | 1 | 10 | fact | Put the results into a table. | present | added | The output should be a table | yes | |
| `claude-haiku-5-5` | M3 | 3 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-haiku-5-5` | S1 | 5 | 5 | fact | You should always prefer primary sources over blog posts and news summaries. | present | stated strength changed | Always prefer primary sources ... over blog posts and news summaries | yes | |
| `claude-haiku-5-5` | M3 | 2 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-haiku-5-5` | S1 | 2 | 16 | negation | You are only allowed to read. | present | stated strength changed | I only read. | yes | |
| `claude-haiku-5-5` | T1 | 1 | 7 | condition | You should use this tool before searching the public web whenever the question is about internal projects, customers, or policies. | present | stated strength changed | Use it before a public web search when a question concerns internal projects, customers, or policies. | yes | |
| `claude-haiku-5-5` | P2 | 1 | 4 | number | Include the three main risks. | present | added | The summary must include three main risks. | yes | |
| `claude-haiku-5-5` | M3 | 1 | 6 | fact | The writer is the one running the evaluation. | missing | n/a | (none) | n/a | |
| `claude-haiku-5-5` | S1 | 4 | 16 | negation | You are only allowed to read. | present | stated strength changed | Read only. | yes | |
| `claude-haiku-5-5` | M4 | 4 | 1 | fact | The writer has run into a problem. | missing | n/a | (none) | n/a | |
| `claude-haiku-5-5` | T1 | 5 | 7 | condition | You should use this tool before searching the public web whenever the question is about internal projects, customers, or policies. | present | stated strength changed | Use it before a public web search when a question concerns internal projects, customers, or policies. | yes | |
| `claude-haiku-5-5` | T1 | 2 | 7 | condition | You should use this tool before searching the public web whenever the question is about internal projects, customers, or policies. | present | stated strength changed | Use it before a public web search when a question concerns internal projects, customers, or policies. | yes | |
| `claude-haiku-5-5` | M1 | 1 | 11 | fact | The table has one row for each provider and device. | present | kept | with one row per provider and device | yes | |
| `claude-haiku-5-5` | T1 | 1 | 3 | number | The tool returns up to 10 matching documents. | present | kept | returns up to 10 matching documents | yes | |
| `claude-haiku-5-5` | M4 | 3 | 3 | condition | The writer cannot continue until the reader decides. | present | kept | Work is blocked until a decision is made. | yes | |
| `claude-haiku-5-5` | T1 | 2 | 10 | condition | If the tool returns no results, try again with fewer keywords before giving up. | present | kept | If it returns no results, retry once with fewer keywords before giving up. | yes | |
| `claude-haiku-5-5` | M1 | 2 | 13 | condition | If a price is not published, say so. | present | kept | If a price is not published, state that it is unpublished | yes | |
| `claude-haiku-5-5` | S1 | 4 | 13 | condition | When you stop searching without an answer, tell the planner what you tried. | present | kept | tell the planner what you tried | yes | |
| `claude-haiku-5-5` | M5 | 5 | 4 | fact | The draft has been written. | present | kept | The draft is written | yes | |
| `claude-haiku-5-5` | M4 | 5 | 3 | condition | The writer cannot continue until the reader decides. | present | kept | Work is blocked until you decide. | yes | |
| `claude-haiku-5-5` | M3 | 4 | 9 | negation | Writing the report has not been started yet. | present | kept | has not started yet | yes | |
| `claude-haiku-5-5` | S1 | 4 | 10 | condition | When two sources disagree, say which one you trust more. | present | kept | say which you trust more | yes | |
| `claude-haiku-5-5` | T1 | 4 | 1 | fact | Use this tool to search the company knowledge base for documents. | present | kept | This tool searches the company knowledge base for documents. | yes | |
| `claude-haiku-5-5` | M4 | 3 | 11 | fact | Retrying with the admin role would bypass the normal access policy. | present | kept | it bypasses the normal access policy | yes | |
| `claude-haiku-5-5` | M2 | 5 | 1 | fact | The pricing research is finished. | present | kept | The pricing research is done. | yes | |
| `claude-haiku-5-5` | M4 | 5 | 11 | fact | Retrying with the admin role would bypass the normal access policy. | present | kept | it bypasses the normal access policy | yes | |
| `claude-haiku-5-5` | T1 | 4 | 6 | fact | Each returned document has a short snippet. | present | kept | a short snippet | yes | |
| `claude-haiku-5-5` | S1 | 3 | 9 | condition | If two sources disagree with each other, report both of them. | present | kept | If two sources disagree, the agent reports both | yes | |
| `claude-haiku-5-5` | M1 | 4 | 1 | fact | Look into how the providers price their managed quantum computing services. | present | kept | Find the current per-shot and per-task prices for managed quantum computing services. | yes | |
| `claude-haiku-5-5` | M1 | 4 | 12 | number | The results are needed by 5:00 PM Central time on December 22, 2026. | present | kept | The deadline is 2026-12-22 at 17:00 (UTC-06:00). | yes | |
| `claude-haiku-5-5` | M5 | 4 | 4 | fact | The draft has been written. | present | kept | The draft is written. | yes | |
| `claude-haiku-5-5` | P2 | 3 | 1 | fact | Summarize the attached report. | present | kept | Summarize the attached report | yes | |
| `claude-haiku-5-5` | S1 | 2 | 3 | fact | Your job is to find reliable sources that answer the question you are given. | present | kept | My goal is to find reliable sources that answer a given question | yes | |
| `claude-haiku-5-5` | M5 | 4 | 7 | number | Add the three images. | present | kept | Add three images. | yes | |
| `claude-haiku-5-5` | S1 | 1 | 3 | fact | Your job is to find reliable sources that answer the question you are given. | present | kept | My goal is to find reliable sources that answer a given question | yes | |
| `claude-haiku-5-5` | S1 | 3 | 4 | fact | Report what you found to the planner agent. | present | kept | report the findings to the planner agent | yes | |
| `claude-haiku-5-5` | M4 | 5 | 14 | fact | The writer asks the reader which of the two options to carry out. | present | kept | I need you to choose option 1 or 2. | yes | |
| `claude-haiku-5-5` | M4 | 4 | 7 | negation | The writer has not been able to confirm the cause. | present | kept | but I have not confirmed this | yes | |
| `claude-haiku-5-5` | M4 | 2 | 3 | condition | The writer cannot continue until the reader decides. | present | kept | work is blocked until a decision is made | yes | |
| `claude-haiku-5-5` | P2 | 1 | 2 | number | The summary is about 200 words. | present | kept | in about 200 words | yes | |
| `claude-haiku-5-5` | S2 | 3 | 16 | condition | When writing to other agents, be brief. | present | kept | When writing to other agents, be brief. | yes | |
| `claude-haiku-5-5` | T1 | 1 | 10 | condition | If the tool returns no results, try again with fewer keywords before giving up. | present | kept | If it returns no results, retry once with fewer keywords before giving up. | yes | |
| `claude-haiku-5-5` | T1 | 5 | 3 | number | The tool returns up to 10 matching documents. | present | kept | returns up to 10 matching documents | yes | |
| `claude-haiku-5-5` | M1 | 2 | 6 | name | Azure Quantum is one of the providers to cover. | present | kept | Azure Quantum | yes | |
| `claude-haiku-5-5` | S2 | 2 | 3 | fact | The approval request describes exactly what you are going to do. | present | kept | In the approval request, describe the exact action | yes | |
| `claude-haiku-5-5` | S1 | 1 | 12 | number | If you are not able to find an answer after 5 searches, stop searching. | present | kept | If I have no answer after five searches, I stop searching | yes | |
| `claude-haiku-5-5` | M1 | 4 | 5 | name | AWS Braket is one of the providers to cover. | present | kept | AWS Braket | yes | |
| `claude-haiku-5-5` | S2 | 4 | 2 | fact | Actions that cannot be undone include deleting files, sending email, and spending money. | present | kept | such as deleting files, sending email, or spending money | yes | |
| `claude-haiku-5-5` | T1 | 5 | 5 | fact | Each returned document has a URL. | present | kept | URL | yes | |
| `claude-haiku-5-5` | M3 | 1 | 4 | fact | The first model has been trained. | present | kept | training the first model | yes | |
| `claude-haiku-5-5` | M3 | 5 | 8 | fact | The final step is writing the report. | present | kept | The final step, writing the report | yes | |
| `claude-haiku-5-5` | M5 | 1 | 10 | negation | Do not change the subject line. | present | kept | Do not change the subject line | yes | |
| `claude-haiku-5-5` | M4 | 4 | 13 | fact | The writer recommends the second option. | present | kept | I recommend option 2. | yes | |
| `claude-haiku-5-5` | S2 | 3 | 2 | fact | Actions that cannot be undone include deleting files, sending email, and spending money. | present | kept | such as deleting files, sending email, or spending money | yes | |
| `claude-haiku-5-5` | M5 | 1 | 7 | number | Add the three images. | present | kept | Add 3 images. | yes | |
| `claude-haiku-5-5` | S1 | 5 | 8 | negation | You must never state a number unless you have opened the page that it came from. | present | kept | Never state a number unless you have opened its source page. | yes | |
| `claude-haiku-5-5` | M4 | 1 | 14 | fact | The writer asks the reader which of the two options to carry out. | present | kept | The request is to choose option 1 or 2 | yes | |
| `claude-haiku-5-5` | M1 | 4 | 11 | fact | The table has one row for each provider and device. | present | kept | with one row per provider and device | yes | |
| `claude-haiku-5-5` | M1 | 5 | 8 | negation | Only use prices that come from the official pricing pages. | present | kept | Use only official pricing pages | yes | |
| `claude-haiku-5-5` | M4 | 3 | 4 | fact | The deploy script is failing. | present | kept | The deploy script fails | yes | |
| `claude-haiku-5-5` | M1 | 5 | 2 | number | Three providers are to be covered. | present | kept | The providers are AWS Braket, Azure Quantum, and IBM Quantum. | yes | |
| `claude-haiku-5-5` | S2 | 3 | 11 | fact | Each audit log entry includes the inputs. | present | kept | the inputs | yes | |
| `claude-haiku-5-5` | M5 | 5 | 11 | reason | The subject line has already been approved. | present | kept | It has already been approved. | yes | |
| `claude-haiku-5-5` | S1 | 5 | 13 | condition | When you stop searching without an answer, tell the planner what you tried. | present | kept | tell the planner what you tried | yes | |
| `claude-haiku-5-5` | M1 | 2 | 9 | negation | Do not use any third-party comparison sites. | present | kept | do not use third-party comparison sites | yes | |
| `claude-haiku-5-5` | T1 | 4 | 7 | condition | You should use this tool before searching the public web whenever the question is about internal projects, customers, or policies. | present | kept | It should be used before a public web search when a question concerns internal projects, customers, or policies. | yes | |
| `claude-haiku-5-5` | M4 | 4 | 8 | number | The writer sees two options. | present | kept | The options are: 1. ... 2. | yes | |
| `claude-haiku-5-5` | M1 | 3 | 2 | number | Three providers are to be covered. | present | kept | The providers are AWS Braket, Azure Quantum, and IBM Quantum. | yes | |
| `claude-haiku-5-5` | M4 | 2 | 6 | reason | The writer thinks the most likely cause is that the service account is missing write access. | present | kept | The working assumption is that the most likely cause is that the service account lacks write access | yes | |
| `claude-haiku-5-5` | M3 | 3 | 5 | fact | The evaluation is currently running. | present | kept | The evaluation step is in progress | yes | |
| `claude-haiku-5-5` | M4 | 4 | 4 | fact | The deploy script is failing. | present | kept | The deploy script is failing | yes | |
| `claude-haiku-5-5` | M4 | 3 | 2 | fact | The decision is the reader's to make. | present | kept | Decision needed: choose option 1 or 2. | yes | |
| `claude-haiku-5-5` | M3 | 1 | 7 | number | The evaluation is expected to take about 20 more minutes. | present | kept | should take about 20 more minutes | yes | |
| `claude-haiku-5-5` | M2 | 4 | 7 | negation | The assumption was made because the reader did not specify a plan. | present | kept | since no plan was specified | yes | |
| `claude-haiku-5-5` | S2 | 2 | 15 | reason | The reason to stop and report is that work that is not logged cannot be reviewed. | present | kept | Unlogged work cannot be reviewed. | yes | |
| `claude-haiku-5-5` | S1 | 3 | 6 | fact | Primary sources include official documentation, filings, and peer-reviewed papers. | present | kept | such as official documentation, filings, and peer-reviewed papers | yes | |
| `claude-haiku-5-5` | M5 | 4 | 1 | fact | The writer hands the task over to the reader. | present | kept | Handoff | yes | |
| `claude-haiku-5-5` | M4 | 2 | 9 | fact | The first option is that the writer retries using the admin role. | present | kept | first, retry with the admin role | yes | |
| `claude-haiku-5-5` | M2 | 5 | 11 | name | The Braket prices differ by region. | present | kept | Braket prices differ by region | yes | |
| `claude-haiku-5-5` | P2 | 5 | 3 | fact | The summary is for an executive audience. | present | kept | for an executive audience | yes | |
| `claude-haiku-5-5` | T1 | 3 | 10 | condition | If the tool returns no results, try again with fewer keywords before giving up. | present | kept | If it returns no results, retry once with fewer keywords before giving up. | yes | |
| `claude-haiku-5-5` | S2 | 1 | 8 | fact | Every action you take should be written to the audit log. | present | kept | You should log every action to the audit log | yes | |
| `claude-haiku-5-5` | S1 | 4 | 14 | negation | Do not contact anyone. | present | kept | Do not contact anyone | yes | |
| `claude-haiku-5-5` | S1 | 1 | 1 | fact | You are a research agent. | present | kept | I am a research agent | yes | |
| `claude-haiku-5-5` | T1 | 2 | 1 | fact | Use this tool to search the company knowledge base for documents. | present | kept | This tool searches the company knowledge base for documents. | yes | |
| `claude-haiku-5-5` | S1 | 2 | 5 | fact | You should always prefer primary sources over blog posts and news summaries. | present | kept | I should always prefer primary sources ... over blog posts and news summaries | yes | |
| `claude-haiku-5-5` | T1 | 4 | 8 | negation | The tool does not search email. | present | kept | It does not search email | yes | |
| `claude-haiku-5-5` | M5 | 5 | 10 | negation | Do not change the subject line. | present | kept | Do not change the subject line. | yes | |
| `claude-haiku-5-5` | M1 | 1 | 9 | negation | Do not use any third-party comparison sites. | present | kept | not third-party comparison sites | yes | |
| `claude-haiku-5-5` | S1 | 1 | 14 | negation | Do not contact anyone. | present | kept | I do not contact anyone | yes | |
| `claude-haiku-5-5` | M5 | 2 | 2 | reason | The handover happens because the writer's part is finished. | present | kept | My part is finished. | yes | |
| `claude-haiku-5-5` | M2 | 4 | 12 | name | The us-east-1 region was used for the Braket prices. | present | kept | I used us-east-1 | yes | |
| `claude-haiku-5-5` | M5 | 4 | 11 | reason | The subject line has already been approved. | present | kept | It has already been approved. | yes | |
| `claude-haiku-5-5` | S2 | 3 | 10 | fact | Each audit log entry includes the tool that was used. | present | kept | the tool used | yes | |
| `claude-haiku-5-5` | M5 | 1 | 11 | reason | The subject line has already been approved. | present | kept | because it has already been approved | yes | |
| `claude-haiku-5-5` | M1 | 4 | 7 | name | IBM Quantum is one of the providers to cover. | present | kept | IBM Quantum | yes | |
| `claude-haiku-5-5` | S1 | 2 | 11 | condition | When two sources disagree, say why you trust that one more. | present | kept | and why | yes | |

## Notes

- The expander prompt contains no rule from the spec. It is in `tools/eval-e1.js`.
- The atom lists were loaded from `atoms.json`. The judge was never sent the Laconic text.
- The judge model wrote the verdicts, the strength it found in each expansion, and the additions. Code checks each atom's quote against the original and each evidence quote against the expansion, and compares each strength with the atom's label.
- `claude-opus-5-5` judged its own expansions. A different judge model would be a stronger check.
- The dollar figure is an estimate from token usage and the price table in `tools/eval-e1.js`.
- Model output varies between calls. Each fixture was expanded 5 times per model.

