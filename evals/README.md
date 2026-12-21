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
2. **List atoms.** A judge model lists the content atoms of the English original, each tagged as a fact, number, name, negation, condition, or reason. For each atom it also gives the exact words of the original and the strength the original gives it: must, should, may, or none. This runs once per distinct English text, so a candidate fixture and its control share 1 list.
3. **Judge.** The judge marks each atom present, changed, or missing in the expansion, and names the strength the expansion gives it. It also lists statements the expansion added. The judge never sees the Laconic text. It is sent each atom with its kind and the words of the original. The strength label of the atom list is left out, so the judge has no label to repeat.

Calls 1 and 3 repeat `--runs` times per fixture, per model, because the same model can read the same fixture differently from one call to the next. The default is 1. The proposed number for a result is 5.

### Reusing atom lists

The judge writes a new atom list in each run, and 2 lists for the same text can split and label it differently. `--atoms <file>` loads atom lists from a file, so that several runs are judged on the same atoms. The file can take 3 shapes:

- a result file written by the harness, whose `atomsByPair` holds the lists;
- a JSON object with `atomsByPair` and `meta.atomsMadeFor`, such as `fixtures/atoms.json`;
- a JSON object of pair id to atom list.

Each atom needs `kind`, `modal`, `text`, and `quote`. Other fields, such as `id` and `flags`, are dropped. A list is matched by pair id, or by the id of the fixture a candidate is a variant of. The judge writes the lists for the pairs the file does not cover, and a file that covers no pair of the run exits 2.

Every result file records in `meta.atomsMadeFor` the checksum of the pairs file its atom lists were made for:

- Lists the judge wrote in the run are made for that run's pairs file.
- When every list came from the file, the result keeps what the file says.
- Lists from a file made for another pairs file are made for none (`null`). A result written from them cannot be given to `--atoms` again to make a full result.

A file of reviewed lists can name both fixture files with a list of checksums, `"meta": {"atomsMadeFor": ["<sha of pairs.json>", "<sha of variants.json>"]}`, next to its `atomsByPair`. Any other value of `atomsMadeFor` exits 2. A result file written before `atomsMadeFor` existed counts as made for the pairs file it ran. A run on `fixtures/pairs.json` with atoms from a file made for another pairs file gets `-partial` in its name and is not an E1 result. A run on `fixtures/variants.json` with such a file gets `-candidates-partial`. The banner of the report names every reason a run is not a full run, and the Atom lists row says when the file does not record that its lists were made for this pairs file.

Before the plan is printed and before any API call, each list the run would use gets the checks that need no model. A malformed list stops the run with exit 2 and a message that names the pair and the problem, such as "atom 1 is malformed: it has no modal". This refuses result files written before atoms had a strength and a quote, such as the first run of 2026-12-21.

### fixtures/atoms.json

`fixtures/atoms.json` holds curated atom lists for the fixtures of `fixtures/pairs.json`. A candidate in `fixtures/variants.json` uses the list of the fixture it is a variant of. A model wrote the lists and a model reviewed them. No person has reviewed them. Its `meta.atomsMadeFor` names the checksums of `pairs.json` and `variants.json`, so a run on either file with these lists can be a full result or a full candidate run. When either file changes, its checksum no longer matches and a run with these lists on it is `-partial` or `-candidates-partial` until the lists are checked and the checksums updated.

The `eval-e1` workflow has an input named `atoms` that defaults to `fixtures/atoms.json`. To have the judge write fresh lists, clear that input on GitHub, or leave out `--atoms` on your machine. The proposed end state is 1 atom list per fixture that a person has reviewed.

### Checks by code

Code checks the judge's atoms before they are used. An atom is flagged when:

- its quote is not in the original;
- it claims a strength and the sentence it quotes has no word of that strength;
- it claims no strength and its own quote holds a must, should, or may word;
- it claims no strength and the sentence it quotes has more words of a strength than the other atoms quoting that sentence claim;
- it claims a strength whose word is in the sentence and outside its own quote, and other atoms of the sentence claim that word ("modal is X but the word is outside the quote and other atoms of the sentence claim it");
- its own text holds a word of another strength than its label.

The checks for a strength claimed with no word read a wide list of words. Must is must, never, shall, required, requires, have to, has to, need to, or a prohibition with may not, cannot, can't, not allowed, not permitted, forbidden, or prohibited. Should is should, avoid, ought to, or recommended. May is may (without "not"), can (without "not" or "'t"), optional, optionally, allowed (without "not" before it), or free to. The checks of an atom with no strength, and of an atom's own text, read only the words that mark a strength without doubt (`STRONG_WORDS` in the script): must, shall, never, required, have to, and has to for must; should, ought to, recommended, and avoid for should; and may (without "not") for may. Flagged atoms stay in the run and are listed in the report with a column for a person to fill in.

Code decides whether a strength changed. The judge names the strength it finds in the expansion, and code compares it with the atom's label. Code also checks the words of each sentence that holds the judge's evidence, and marks the row "Words agree: no" when they do not match what the judge reported. Each sentence of the evidence, and each part of it between "...", is looked for on its own, so evidence quoted across a sentence end finds its sentences. The judge and the code use the same list of strength words. When the judge says a must, should, or may was kept and none of those sentences holds a word of that strength, code counts the row as a stated strength change (`label_in_words: false` in the JSON file), and its "Words agree" cell says "no; counted as a change".

### What the report counts

The report counts 4 things that are not part of the proposed pass bar:

- **Stated strength changed:** the original states a must, should, or may, and the expansion gives the same content at another strength or with none. SPEC.md section 3.3 treats strength as content. The proposal is that this becomes a critical failure once the judge is shown to be reliable on it, and the spec owner has not adopted that. The report has a column, "Pass if a stated strength change also fails", for that reading. That column counts only the changes the checks by code support: the atom passed the atom check, the words of the expansion agree with the judge, and the Laconic fixture holds a word of that strength. A strength the judge says was kept, on sentences with no word of it, counts too when the atom passed the atom check and the fixture holds the word. Its row in the report says "kept by the judge; words do not hold the strength". When the fixture holds no such word, the fixture lost the strength before any model read it.
- **Strength added:** the original has no modal and the expansion has one. A model that turns a short line into a sentence often writes "should". The proposal is to report these and keep them out of the bar.
- **Atoms not present in most expansions:** atoms of any kind that were changed or missing in more than half of the expansions of their fixture. The pooled 98% share can hide an atom that is lost every time. Whether such an atom fails a model is a decision the spec owner has not made.
- **Possible additions:** statements the judge says the expansion added. The judge works from the atom list and the words each atom quotes, so a row can also mean the atom list left something out. The Per pair table gives the sum for each pair, or "-" for a result file written before the judge listed additions.

In the first run a weaker or stronger rule counted as changed, so the pass column of a later run is not comparable with that run's. The runs of 2026-12-21 reported "Modal changes" as 1 count; the script splits that count into the 2 kinds above when it renders those files.

Code then applies the pass bar to all expansions together. A critical failure in 1 expansion fails the fixture and the model, and the report shows how many expansions of each fixture had one. A model passes only when every expansion of every one of its pairs was scored. A run that stops early exits 1, and so does a run where any model misses the bar.

### Cost and commands

Every run spends API credits. `--max-usd` (default 20) stops the run before the estimated spend passes the cap, and `--dry-run` prints the plan and an estimated upper cost without calling the API.

```
node tools/eval-e1.js --models claude-sonnet-5-5,claude-haiku-5-5 --dry-run
node tools/eval-e1.js --models claude-sonnet-5-5,claude-haiku-5-5 --runs 5
node tools/eval-e1.js --models claude-sonnet-5-5 --only S2,M3 --max-usd 2
node tools/eval-e1.js --models claude-haiku-5-5 --pairs fixtures/variants.json --runs 5 --atoms fixtures/atoms.json
```

To run it on your machine, set `ANTHROPIC_API_KEY` in your shell first. To run it on GitHub:

1. Add a repository secret named `ANTHROPIC_API_KEY` under Settings, Secrets and variables, Actions.
2. Open the Actions tab, pick the `eval-e1` workflow, and click Run workflow.
3. When the run ends, read the report on the run's summary page and download the `e1-results` artifact.

A fork needs its own secret: GitHub does not share secrets with forks.

### Result files

Each run writes a report and a JSON file with every expansion and judgment. Both are named `YYYY-MM-DD-HHMMSSZ-e1-<models>`, with the model ids joined by `+`, and a suffix:

- No suffix: a run on `fixtures/pairs.json`, or on a byte-identical copy of it, with no `--only`, whose checksum matches its line in `fixtures/SHA256SUMS`, and whose atom lists, if loaded with `--atoms`, were made for that file. Only this counts as an E1 result.
- `-partial`: a run with `--only`, a run on a pairs file that does not match its line in `fixtures/SHA256SUMS`, or a run on `fixtures/pairs.json` with atom lists made for another pairs file. The report has a banner that says it is not an E1 result.
- `-candidates`: a run on `fixtures/variants.json` that matches its checksum. The report has the same kind of banner.
- `-candidates-partial`: the same run with `--only`, or with atom lists made for another pairs file.

When a name is taken, for example by a run that ended in the same second, both files get the next free counter, `-2`, `-3`, and so on, so the report and the JSON file always share a name. On your machine the files go to `evals/results/`, or to the directory given with `--out`. The harness creates the directory when it is missing. The workflow writes each run to `evals/results/run-<run id>/`, and the `e1-results` artifact holds that directory only.

### Candidate fixtures

`fixtures/variants.json` holds 7 fixtures that test a possible fix before it becomes a rule. Each one copies the English of a fixture in `fixtures/pairs.json`. A candidate changes its Laconic, and a control leaves it unchanged. They are not part of the E1 set, the token counts, or the pass bar.

| Fixture | Changes | Tests |
| --- | --- | --- |
| M3-0 | none | Control for M3-a. |
| M3-a | `doing: evaluation, ...` becomes `doing: I run evaluation, ...` | Whether naming the actor stops a reader from adding one. `claude-sonnet-5-5` wrote "The team" in 3 of 3 runs. 1 change. |
| M4-0 | none | Control for M4-a. |
| M4-a | `ask: choose option 1 or 2; ...` becomes `ask: you choose option 1 or 2; ...` | Whether naming who chooses stops a reader from reversing it. `claude-haiku-5-5` wrote "I need to choose" in 2 of 3 runs. 1 change. |
| M5-0 | none | Control for M5-a and M5-b. |
| M5-a | `handoff: my part finished` becomes `handoff: my part finished. task is now yours` | Whether stating the handoff in the value, after the reason, stops a reader from dropping it. `claude-haiku-5-5` dropped it in 3 of 3 runs. 1 change. |
| M5-b | `handoff: my part finished` becomes `handoff: task is now yours. why: my part finished` | The same question with 2 changes: the handoff is stated, and the reason moves to a why clause. Compared with M5-a, it shows whether the order matters. |

A candidate is compared with its control from the same run, under the same instruction, judge, atom list, and number of expansions.

None of the 7 has been run. If a candidate removes the failure, the proposal for M5 is a spec rule that a message whose meaning depends on its type states the type in the value too. M3-a adds "I" and M4-a adds "you", and SPEC.md section 3.1 drops first-person and second-person subjects. Adopting either one needs an exception to section 3.1, written as a rule that says when a status line keeps its actor (M3) and when an `ask:` line names who must act (M4).

### The human check

The report lists the judgments for the human check the protocol requires. For each model that list holds:

- every atom not marked present;
- every atom marked present whose quoted evidence is not in the expansion;
- every atom whose strength changed;
- every atom whose strength the words of the expansion do not support ("Words agree: no"), and every row marked "kept by the judge; words do not hold the strength", whose cell says "no; counted as a change";
- every atom that failed the atom check.

The list is then filled to 20% of the model's judgments by hash. Possible additions and flagged atoms have their own tables, each with a column for the person to fill in. A result is provisional until a person has filled in the Human column of all 3 tables. Commit both files through a pull request.

Limits of this harness:

- Model output varies between calls. With `--runs 1` a pass or a fail rests on 1 expansion per fixture: `claude-haiku-5-5` read fixture M4 correctly in 1 run of 2026-12-21 and wrongly in 2.
- The 3 runs of 2026-12-21 used an earlier instruction to the model under test, which called the fixture a "note". 1 model answered fixture P1 with "The note says ...". The instruction no longer uses that word, so later runs are not strictly comparable with those 3.
- The judge is a model, and a judge can be wrong in either direction. The human check is the control on that. In the run of 2026-12-21 the judge misstated 4 of 102 atoms, and a second read found 3 modal changes it had not tested. The atom check and the strength verdict were added because of that run.
- The word lists can miss a strength written another way. "recommend" is not a should word, because the prompts call "I recommend option 2" the writer's advice and a fact, and fixture M4 holds such a line. So when an expansion writes a should as "We recommend the search tool" and the judge says the should was kept, code counts a stated change that the checks support, and the row goes to the human check. The must list reads "cannot" and "can't" in a fact, as in "this cannot fail", as a must.
- The atom check and the "Words agree" check compare words. They cannot tell that an atom left out a scope word such as "always", or that the original has content no atom covers. They can flag a correct atom, for example when a sentence holds 2 rules of different strength.
- Before the word checks read a sentence, code removes words that look like a strength and are not one. It removes "May" after in, of, on, by, until, since, before, after, early, late, or mid; "May" before a number; and a capital "May" after a lowercase letter, a digit, a comma, or a semicolon and a space. It also removes "should know", "should be aware", and "should note that", and counts "must never" as 1 word. It can miss the month at the start of a sentence with no number after it, as in "May was quiet", and it removes a capital "May" that is a real permission inside a title-cased line, as in "Users May Delete Drafts".
- When the judge model is also a model under test, it judges its own expansions. Pick a different judge where you can.
- The dollar figure is an estimate from token usage and a price table in the script.

## Why E3 exists

A 2026 preprint, [CAVEWOMAN](https://arxiv.org/abs/2606.24083), tested 8 models on 5 datasets. Compressing what models wrote cut cost, but compressing what they read raised net cost, because models wrote longer answers to compensate and accuracy fell. That study compressed question text mechanically. Laconic is written under a lossless rule and aims at light compression, which may avoid the effect. Only E2 and E3 can show whether it does.

## Sample size

E2 needs at least 100 paired tasks. [JetBrains](https://blog.jetbrains.com/ai/2026/07/speak-to-ai-agents-like-cavemen-tosave-tokens/) ran 82 clean paired tasks on a similar terse-output skill and could not tell a 0.015 quality gap from noise.

## Results

The E1 harness writes its own report and JSON file to `evals/results/`. Commit them as written. For a full evaluation of 1 model (E1 to E4), save a summary as `evals/results/YYYY-MM-DD-<model>.md`, starting from [TEMPLATE.md](results/TEMPLATE.md), and copy the E1 numbers from the harness report. Every failure in E1 or E2 becomes a new fixture, with the rule that caused it.
