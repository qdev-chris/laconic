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
3. **Judge.** The judge marks each atom present, changed, or missing in the expansion, and says whether the expansion kept the atom's strength. It also lists statements the expansion added. The judge never sees the Laconic text.

Code checks the judge's atoms before they are used. An atom is flagged when its quote is not in the original, when it claims a strength and the sentence it quotes has no word of that strength, when it claims no strength and that sentence has a must, should, or may word, or when its own text holds a word of another strength than its label. Flagged atoms stay in the run and are listed in the report with a column for a person to fill in.

The report counts 2 things that are not part of the proposed pass bar:

- **Modal changes:** atoms whose content is in the expansion at another strength, such as a bare instruction where the original says should. SPEC.md section 3.3 treats strength as content, and whether a modal change is a critical failure is a decision the spec owner has not made. The judge is told to mark such an atom present with a modal change. In the first run a weaker or stronger rule counted as changed, so the pass column of a later run is not comparable with that run's. The report has a second column, "Pass if a modal change also fails", for the stricter reading.
- **Possible additions:** statements the judge says the expansion added. The judge works from the atom list, so a row can also mean the atom list left something out.

The script, not a model, then applies the pass bar. A model passes only when every one of its pairs was scored. A run that stops early exits 1, and so does a run where any model misses the bar.

Every run spends API credits. `--max-usd` (default 20) stops the run before the estimated spend passes the cap, and `--dry-run` prints the plan and an estimated upper cost without calling the API.

```
node tools/eval-e1.js --models claude-sonnet-5-5,claude-haiku-5-5 --dry-run
node tools/eval-e1.js --models claude-sonnet-5-5,claude-haiku-5-5
node tools/eval-e1.js --models claude-sonnet-5-5 --only S2,M3 --max-usd 2
```

To run it on your machine, set `ANTHROPIC_API_KEY` in your shell first. To run it on GitHub:

1. Add a repository secret named `ANTHROPIC_API_KEY` under Settings, Secrets and variables, Actions.
2. Open the Actions tab, pick the `eval-e1` workflow, and click Run workflow.
3. When the run ends, read the report on the run's summary page and download the `e1-results` artifact.

A fork needs its own secret: GitHub does not share secrets with forks.

Each run writes a report and a JSON file with every expansion and judgment to `evals/results/`, named `YYYY-MM-DD-HHMMSSZ-e1-<models>`. A run with `--only`, or on a pairs file that does not match `fixtures/SHA256SUMS`, gets `-partial` in its name and a banner that says it is not an E1 result.

The report lists the judgments for the human check the protocol requires. For each model that list holds every atom not marked present, every atom marked present whose quoted evidence is not in the expansion, every atom whose strength changed, and every atom that failed the atom check, filled to 20% of the model's judgments by hash. Possible additions and flagged atoms have their own tables, each with a column for the person to fill in. A result is provisional until a person has filled in the Human column of all 3 tables. Commit both files through a pull request.

Limits of this harness:

- It makes 1 run per pair, and model output varies between runs.
- The judge is a model, and a judge can be wrong in either direction. The human check is the control on that. In the run of 2026-12-21 the judge misstated 4 of 102 atoms, and a second read found 3 modal changes it had not tested. The atom check and the strength verdict were added because of that run.
- The atom check compares words. It cannot tell that an atom left out a scope word such as "always", or that the original has content no atom covers. It can also flag a correct atom, for example when a sentence holds 2 rules of different strength or uses "May" as a month.
- When the judge model is also a model under test, it judges its own expansions. Pick a different judge where you can.
- The dollar figure is an estimate from token usage and a price table in the script.

## Why E3 exists

A 2026 preprint, [CAVEWOMAN](https://arxiv.org/abs/2606.24083), tested 8 models on 5 datasets. Compressing what models wrote cut cost, but compressing what they read raised net cost, because models wrote longer answers to compensate and accuracy fell. That study compressed question text mechanically. Laconic is written under a lossless rule and aims at light compression, which may avoid the effect. Only E2 and E3 can show whether it does.

## Sample size

E2 needs at least 100 paired tasks. [JetBrains](https://blog.jetbrains.com/ai/2026/07/speak-to-ai-agents-like-cavemen-tosave-tokens/) ran 82 clean paired tasks on a similar terse-output skill and could not tell a 0.015 quality gap from noise.

## Results

The E1 harness writes its own report and JSON file to `evals/results/`. Commit them as written. For a full evaluation of 1 model (E1 to E4), save a summary as `evals/results/YYYY-MM-DD-<model>.md`, starting from [TEMPLATE.md](results/TEMPLATE.md), and copy the E1 numbers from the harness report. Every failure in E1 or E2 becomes a new fixture, with the rule that caused it.
