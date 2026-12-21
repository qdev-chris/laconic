# Evaluation protocol

Laconic passes for a model when tests E1 to E4 all pass on that model. E1 has been run 3 times on 2026-12-21, on 3 Claude models. By the proposed bar `claude-opus-5-5` met it in its 1 run, `claude-sonnet-5-5` met it in 3 of 3 runs, and `claude-haiku-5-5` missed it in 2 of 3. These results are provisional: no person has checked the judgments, each run expands each fixture once, and the first run's judge did not test modal strength (see [the note on the 3 runs](results/2026-12-21-e1-three-runs.md)). E2 to E4 have not been run. The pass bars are proposals and have not been adopted.

| ID | Question | Method | Proposed pass bar |
| --- | --- | --- | --- |
| E1 | Round trip: did any content get lost? | A model that has not seen this spec expands each Laconic text into English. A judge lists every content atom in the original English (fact, number, name, negation, condition, reason) and marks it present, changed, or missing in the expansion. A human checks 20% of the judgments. | 0 missing or changed negations, numbers, names, or conditions. At least 98% of all atoms present. |
| E2 | Task parity: do agents perform the same? | Run the agent's existing eval set twice, once with the English prompt and once with the Laconic prompt. Same model and settings, paired by task, at least 100 tasks, 3 runs each. | Task success with Laconic no more than 2 points below English. |
| E3 | Net cost: does the total bill go down? | Record fresh input, cached input, and output tokens for both arms, for sender and receiver. | Dollars per completed task lower with Laconic. Receiver output tokens up no more than 5%. |
| E4 | Register: does the style leak to people? | Sample 50 human-facing outputs from the Laconic arm. | All 50 written in complete English sentences. |

## Running E1

`tools/eval-e1.js` runs E1 against the Claude API. It makes 3 kinds of call:

1. **Expand.** The model under test gets 1 Laconic fixture and a short instruction to rewrite it as plain English. The instruction contains no rule from the spec. An expansion that copies the fixture is an error and is never judged.
2. **List atoms.** A judge model lists the content atoms of the English original, each tagged as a fact, number, name, negation, condition, or reason. For each atom it also gives the exact words of the original and the strength the original gives it: must, should, may, or none. This runs once per pair.
3. **Judge.** The judge marks each atom present, changed, or missing in the expansion, and names the strength the expansion gives it. It also lists statements the expansion added. The judge never sees the Laconic text.

Calls 1 and 3 repeat `--runs` times per fixture, per model, because the same model can read the same fixture differently from one call to the next. The default is 1. The proposed number for a result is 5.

The judge writes a new atom list in each run, and 2 lists for the same text can split and label it differently. `--atoms <file>` loads the atom lists of an earlier result file, so that several runs are judged on the same atoms. A list is matched by pair id, or by the id of the fixture a candidate is a variant of. A run on the E1 set counts as an E1 result with `--atoms` only when the file is a result file written for the same fixture file; otherwise its name ends in `-partial`. The proposed end state is 1 atom list per fixture that a person has reviewed.

Code checks the judge's atoms before they are used. An atom is flagged when its quote is not in the original, when it claims a strength and the sentence it quotes has no word of that strength, when it claims no strength and its quote has a must, should, or may word, when it claims no strength and the sentence it quotes has more words of a strength than the other atoms quoting that sentence claim, or when its own text holds a word of another strength than its label. Flagged atoms stay in the run and are listed in the report with a column for a person to fill in.

Code, and not the judge, decides whether a strength changed: it compares the strength the judge found in the expansion with the atom's label. It also checks the words of each sentence that holds the judge's evidence, and marks the row "Words agree: no" when they do not match what the judge reported. The judge and the code use the same list of strength words.

The report counts 4 things that are not part of the proposed pass bar:

- **Stated strength changed:** the original states a must, should, or may, and the expansion gives the same content at another strength or with none. SPEC.md section 3.3 treats strength as content. The proposal is that this becomes a critical failure once the judge is shown to be reliable on it, and the spec owner has not adopted that. The report has a column, "Pass if a stated strength change also fails", for that reading. That column counts only the changes the checks by code support: the atom passed the atom check, the words of the expansion agree with the judge, and the Laconic fixture holds a word of that strength. When the fixture holds no such word, the strength was lost by the fixture and not by the model that read it.
- **Strength added:** the original has no modal and the expansion has one. A model that turns a short line into a sentence often writes "should". The proposal is to report these and keep them out of the bar.
- **Atoms not present in most expansions:** atoms of any kind that were changed or missing in more than half of the expansions of their fixture. The pooled 98% share can hide an atom that is lost every time. Whether such an atom fails a model is a decision the spec owner has not made.
- **Possible additions:** statements the judge says the expansion added. The judge works from the atom list and the words each atom quotes, so a row can also mean the atom list left something out.

In the first run a weaker or stronger rule counted as changed, so the pass column of a later run is not comparable with that run's. The runs of 2026-12-21 reported "Modal changes" as 1 count; the script splits that count into the 2 kinds above when it renders those files.

The script, not a model, then applies the pass bar to all expansions together. A critical failure in 1 expansion fails the fixture and the model, and the report shows how many expansions of each fixture had one. A model passes only when every expansion of every one of its pairs was scored. A run that stops early exits 1, and so does a run where any model misses the bar.

Every run spends API credits. `--max-usd` (default 20) stops the run before the estimated spend passes the cap, and `--dry-run` prints the plan and an estimated upper cost without calling the API.

```
node tools/eval-e1.js --models claude-sonnet-5-5,claude-haiku-5-5 --dry-run
node tools/eval-e1.js --models claude-sonnet-5-5,claude-haiku-5-5 --runs 5
node tools/eval-e1.js --models claude-sonnet-5-5 --only S2,M3 --max-usd 2
node tools/eval-e1.js --models claude-haiku-5-5 --pairs fixtures/variants.json --runs 5
```

To run it on your machine, set `ANTHROPIC_API_KEY` in your shell first. To run it on GitHub:

1. Add a repository secret named `ANTHROPIC_API_KEY` under Settings, Secrets and variables, Actions.
2. Open the Actions tab, pick the `eval-e1` workflow, and click Run workflow.
3. When the run ends, read the report on the run's summary page and download the `e1-results` artifact.

A fork needs its own secret: GitHub does not share secrets with forks.

Each run writes a report and a JSON file with every expansion and judgment to `evals/results/`, named `YYYY-MM-DD-HHMMSSZ-e1-<models>`. A run with `--only`, or on a pairs file that does not match `fixtures/SHA256SUMS`, gets `-partial` in its name and a banner that says it is not an E1 result. A run on `fixtures/variants.json` gets `-candidates` (or `-candidates-partial` with `--only`) and the same kind of banner.

### Candidate fixtures

`fixtures/variants.json` holds fixtures that test a possible fix before it becomes a rule. Each one copies the English of a fixture in `fixtures/pairs.json` and changes 1 line of its Laconic. They are not part of the E1 set, the token counts, or the pass bar.

| Candidate | Changes | Tests |
| --- | --- | --- |
| M3-a | `doing: evaluation, ...` becomes `doing: I run evaluation, ...` | Whether naming the actor stops a reader from adding one. `claude-sonnet-5-5` wrote "The team" in 3 of 3 runs. |
| M4-a | `ask: choose option 1 or 2; ...` becomes `ask: you choose option 1 or 2; ...` | Whether naming who chooses stops a reader from reversing it. `claude-haiku-5-5` wrote "I need to choose" in 2 of 3 runs. |
| M5-a | `handoff: my part finished` becomes `handoff: task is now yours. why: my part finished` | Whether stating the handoff in the value stops a reader from dropping it. `claude-haiku-5-5` dropped it in 3 of 3 runs. |

The file also holds M3-0, M4-0, and M5-0, which are the 3 fixtures unchanged. They are the controls: a candidate is compared with its control from the same run, under the same instruction, judge, atom list, and number of expansions.

None of the 6 has been run. If a candidate removes the failure, the proposal is a spec rule for M4 (an `ask:` line names who must act) and for M5 (when a message depends on its type, the value states it too), and a fixture change only for M3.

### The human check

The report lists the judgments for the human check the protocol requires. For each model that list holds every atom not marked present, every atom marked present whose quoted evidence is not in the expansion, every atom whose strength changed, and every atom that failed the atom check, filled to 20% of the model's judgments by hash. Possible additions and flagged atoms have their own tables, each with a column for the person to fill in. A result is provisional until a person has filled in the Human column of all 3 tables. Commit both files through a pull request.

Limits of this harness:

- Model output varies between calls. With `--runs 1` a pass or a fail rests on 1 expansion per fixture: `claude-haiku-5-5` read fixture M4 correctly in 1 run of 2026-12-21 and wrongly in 2.
- The 3 runs of 2026-12-21 used an earlier instruction to the model under test, which called the fixture a "note". 1 model answered fixture P1 with "The note says ...". The instruction no longer uses that word, so later runs are not strictly comparable with those 3.
- The judge is a model, and a judge can be wrong in either direction. The human check is the control on that. In the run of 2026-12-21 the judge misstated 4 of 102 atoms, and a second read found 3 modal changes it had not tested. The atom check and the strength verdict were added because of that run.
- The atom check and the "Words agree" check compare words. It cannot tell that an atom left out a scope word such as "always", or that the original has content no atom covers. It can also flag a correct atom, for example when a sentence holds 2 rules of different strength, or misread a word: it treats a capital "May" inside a sentence as the month, but not "May" at the start of one.
- When the judge model is also a model under test, it judges its own expansions. Pick a different judge where you can.
- The dollar figure is an estimate from token usage and a price table in the script.

## Why E3 exists

A 2026 preprint, [CAVEWOMAN](https://arxiv.org/abs/2606.24083), tested 8 models on 5 datasets. Compressing what models wrote cut cost, but compressing what they read raised net cost, because models wrote longer answers to compensate and accuracy fell. That study compressed question text mechanically. Laconic is written under a lossless rule and aims at light compression, which may avoid the effect. Only E2 and E3 can show whether it does.

## Sample size

E2 needs at least 100 paired tasks. [JetBrains](https://blog.jetbrains.com/ai/2026/07/speak-to-ai-agents-like-cavemen-tosave-tokens/) ran 82 clean paired tasks on a similar terse-output skill and could not tell a 0.015 quality gap from noise.

## Results

The E1 harness writes its own report and JSON file to `evals/results/`. Commit them as written. For a full evaluation of 1 model (E1 to E4), save a summary as `evals/results/YYYY-MM-DD-<model>.md`, starting from [TEMPLATE.md](results/TEMPLATE.md), and copy the E1 numbers from the harness report. Every failure in E1 or E2 becomes a new fixture, with the rule that caused it.
