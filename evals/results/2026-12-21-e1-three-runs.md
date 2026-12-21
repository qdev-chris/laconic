# E1 on 2026-12-21: reading the 3 runs together

Three E1 runs were made on 2026-12-21, all on the 10 checksummed fixtures. This note reads them together. It is a summary by a model, checked against the expansions in the 3 JSON files. No person has done the human check for any run, and the pass bar is still a proposal.

| Run (UTC) | Models under test | Judge | Harness | Estimated spend |
| --- | --- | --- | --- | --- |
| 02:04 | `claude-sonnet-5-5`, `claude-haiku-5-5` | `claude-opus-5-5` | first version | $0.35 |
| 03:01 | `claude-sonnet-5-5`, `claude-haiku-5-5` | `claude-opus-5-5` | tests modal strength, checks atoms, lists additions | $0.53 |
| 03:11 | `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5` | `claude-fable-5-2` | same as 03:01 | $1.78 |

The judge writes a new atom list in each run, so atom counts differ between runs (102, 98, 103) and a difference of a fraction of a point between runs means nothing.

## Result by the proposed bar

| Model | 02:04 | 03:01 | 03:11 |
| --- | --- | --- | --- |
| `claude-opus-5-5` | not run | not run | met, 103 of 103 present |
| `claude-sonnet-5-5` | met, 101 of 102 | met, 97 of 98 | met, 103 of 103 |
| `claude-haiku-5-5` | met, 101 of 102 | not met, 96 of 98, 1 critical failure | not met, 100 of 103, 1 critical failure |

The second read of the 02:04 run found that its judge had not tested modal strength, so that run's "met" covers less than the later two. In both later runs `claude-haiku-5-5` is also under the 98% share (97.96% and 97.1%).

## What repeats across runs

Each row was checked by searching the expansions in the JSON files.

| Behavior | Fixture | `claude-opus-5-5` | `claude-sonnet-5-5` | `claude-haiku-5-5` |
| --- | --- | --- | --- | --- |
| Reverses who decides: "I need to choose between option 1 and option 2" | M4 | 0 of 1 runs | 0 of 3 | 2 of 3 |
| Never says the task is being handed over | M5 | 0 of 1 | 0 of 3 | 3 of 3 |
| Drops "should" from "should always prefer primary sources" | S1 | 0 of 1 | 3 of 3 | 3 of 3 |
| Drops "should" from "should use before public web search" | T1 | 0 of 1 | 0 of 3 | 3 of 3 |
| Adds an actor: "The team is currently working on" the evaluation | M3 | 0 of 1 | 3 of 3 | 0 of 3 |
| Adds should or must to plain instructions | M1 | 1 of 1 | 3 of 3 ("must not be used" in 2 of 3; at 03:11 only "The output should be a table") | 0 of 3 |

`claude-opus-5-5` has 1 run, so its column shows that a behavior did not occur once and nothing more.

## What this says about the Laconic text

Two of the repeated findings, M4 and M3, are lines that name no person. In the third, M5, the meaning sits only in the type key. They are candidates for spec rules or new fixtures, and a person should confirm each one first.

1. **`ask:` with no addressee.** M4 says `ask: choose option 1 or 2; blocked until decision`. The English says "I need a decision from you". The words after `ask:` name no addressee. Only the key marks the line as a request to the reader, and the model under test is not shown the spec. `claude-haiku-5-5` read the chooser as the writer in 2 of 3 runs. Naming the reader in the line might remove the second reading; that has not been tested.
2. **`handoff:` dropped.** M5 says `handoff: my part finished`. The line leaves nothing out, but the handoff is carried only by the key. `claude-haiku-5-5` kept "my part of the work is finished" and dropped the handoff in all 3 runs. A fixture that also says it in the value, for example "handoff to you", might survive; that has not been tested.
3. **A status line with no actor.** M3 says `doing: evaluation, ~20 min left`. The English says "I am currently running the evaluation". `claude-sonnet-5-5` supplied "the team" in all 3 runs. This is an addition, and nothing from the original was lost.

The dropped "should" in S1 and T1 is a different case. The Laconic text keeps the word. Both `claude-sonnet-5-5` and `claude-haiku-5-5` dropped it in S1 in all 3 runs; in T1 only `claude-haiku-5-5` did. `claude-opus-5-5` kept it in its 1 run. The loss happens in the model that reads the text, and the fixture is intact. E2 (task parity: the same tasks run from the English prompt and the Laconic prompt, not yet run) is the test that would show whether it changes what an agent does.

## What not to rely on yet

- **Modal counts.** The 02:04 run did not judge strength. The 03:01 judge reported 18 modal rows for 2 models. The 03:11 judge, a different model, reported 28 for 3 models (15 for the same 2). A second read by model reviewers (`2026-12-21-030104Z-e1-second-read.json`) classed 4 of the 18 as a strength change made by the model under test. Of the other 14, 7 are a judge or atom error, 5 are a borderline "should" that the model added when it turned a `key: value` line into a sentence, and 2 follow a fixture that differs from its English. The 28 rows of the 03:11 run have not been reviewed. The column "Pass if a modal change also fails" is not a usable gate until the judge is more precise.
- **The atom check.** In the 03:01 run 4 of its 5 flags were on correct atoms. The 4 wrong flags are all of one type: an atom with no modal label whose quoted sentence holds a modal word that belongs to another atom. The 6 flags in the 03:11 run have not been reviewed.
- **One expansion per fixture.** Each run expands each fixture once per model, so every "met" or "not met" above rests on 1 expansion per fixture. `claude-haiku-5-5` read M4 correctly in the first run and wrongly in the next two. A pass or a fail on 1 expansion can be chance.
- **P1 verdicts.** The harness tells the model under test that it will get "a note inside <note> tags". `claude-sonnet-5-5` answered P1 by describing the note in all 3 runs ("The note says only to write an essay" at 02:04, "The note says to write an essay" in the later two), and 1 of the 3 judges marked that changed. P1 verdicts for this model reflect the harness prompt and are not evidence about Laconic.

## Open decisions for the spec owner

1. Whether a changed modal counts as a critical failure. If it does, whether that covers only a must, should, or may that the original states, or also one the model adds where the original has none.
2. How many expansions per fixture a result needs.
3. Whether the 3 fixture findings above become rules, new fixtures, or both.
