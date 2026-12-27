# Good first issues

Have a few hours? Pick one:

- **No code:** review the 13 E2 tasks of fixture T1 (task 10). Laconic cannot be compared with English until a person has reviewed all 155 tasks. The [review page](https://qdev-chris.github.io/laconic-prompt-study/review.html) shows only the English, and you can send your answers in an issue.
- **Code:** teach the linter to flag dates such as `12/22/2026` (task 1).
- **You run agents:** offer 1 message with private details removed (task 7). You can leave the Laconic side blank.

Each task below comes from a gap that the repo already names, and each one cites the file and line that names it. Line numbers were last checked on 2026-12-22. If a line has moved, search for the quoted words.

Before you start, read [CONTRIBUTING.md](CONTRIBUTING.md). Run `npm ci` once, and run `npm run verify` before you open a pull request. Each task has an issue. Leave a comment there before you start, so 2 people do not take the same one.

Sizes: **small** is a few hours for someone new to the repo, **medium** is a day or two, and **large** is more than that.

## 1. Flag numeric dates such as 12/22/2026

- **Issue:** [#16](https://github.com/qdev-chris/laconic-prompt-study/issues/16)
- **Named in:** [SPEC.md, line 181](SPEC.md?plain=1#L181): "It does not flag ... numeric dates such as `12/22/2026`".
- **Why it matters:** rule G10 asks for ISO 8601 dates ([SPEC.md, line 80](SPEC.md?plain=1#L80)). `12/22/2026` and `22/12/2026` read differently by region, and `03/04/2026` is ambiguous even to a careful reader. The linter catches month names (L08) and misses this form.
- **Files to touch:** `tools/lint.js` (extend the L08 pattern or add a rule under a new L ID), `tools/lint.test.js`, the linter tables in `SPEC.md` section 6 and in `README.md`, and `CHANGELOG.md`.
- **Watch for:** paths are already skipped as verbatim, and a date such as `12/22/2026` holds `/`, so check how `stripVerbatim` treats it before you write the pattern. Versions such as `1.2.3` and fractions such as `3/4` should not match.
- **How to test:** add cases to `tools/lint.test.js` for `12/22/2026`, `22-12-2026`, and `12.22.2026`, and cases that must stay clean, such as `2026-12-22`, `3/4 done`, and `v1.2.3`. Run `npm test` and `npm run lint:fixtures`.
- **Size:** small.

## 2. Flag 24-hour times without a date and a UTC offset

- **Issue:** [#17](https://github.com/qdev-chris/laconic-prompt-study/issues/17)
- **Named in:** [SPEC.md, line 181](SPEC.md?plain=1#L181): "It does not flag ... 24-hour times without a date and offset".
- **Why it matters:** G10 asks for `YYYY-MM-DDTHH:MM` with an offset. A bare `17:00` gives an agent no day and no time zone. L09 catches only times with AM or PM.
- **Files to touch:** `tools/lint.js` (L09 or a new L ID), `tools/lint.test.js`, the linter tables in `SPEC.md` section 6 and `README.md`, and `CHANGELOG.md`.
- **Watch for:** `2026-12-22T17:00-06:00` must stay clean. Ratios such as `3:1`, key and value lines such as `step 2: deploy`, and durations need a decision. Say in the issue which of them you treat as a time.
- **How to test:** add flagged and clean cases to `tools/lint.test.js`, then run `npm test` and `npm run lint:fixtures`. Every Laconic fixture must stay clean under `--strict`.
- **Size:** small.

## 3. Check symbols outside the allowlist beyond the ones L02 names

- **Issue:** [#18](https://github.com/qdev-chris/laconic-prompt-study/issues/18)
- **Named in:** [SPEC.md, line 181](SPEC.md?plain=1#L181): "It does not flag symbols outside the allowlist other than those L02 names". The allowlist is in [SPEC.md section 3.5, lines 88 to 99](SPEC.md?plain=1#L88).
- **Why it matters:** section 3.5 allows 7 symbols and rules out every other shorthand. L02 checks only `w/`, `w/o`, `b/c`, and a standalone `&`, `+`, or `@`. Shorthand such as `=>`, `<-`, `w.r.t.`, `b4`, or `|` used as "or" passes today.
- **Files to touch:** `tools/lint.js`, `tools/lint.test.js`, `SPEC.md` section 6, `README.md`, and `CHANGELOG.md`.
- **Watch for:** start with a short list of common shorthand and keep it an error only where a script can be sure. Markdown tables, code, and paths must not trigger it. Comment on the issue with your list so the spec owner can agree to it first.
- **How to test:** cases in `tools/lint.test.js` for each new symbol, flagged and in verbatim spans, then `npm run verify`.
- **Size:** medium.

## 4. Add a Claude token count to the token counter

- **Issue:** [#19](https://github.com/qdev-chris/laconic-prompt-study/issues/19)
- **Named in:** [docs/background.md, line 60](docs/background.md?plain=1#L60): "The `count` command does not use a current Claude tokenizer", closed by "The Claude API token-counting endpoint, per model". Also in the header of [tools/count.js, lines 15 and 16](tools/count.js?plain=1#L15) and the [README limitations](README.md#limitations).
- **Why it matters:** the 31.6% figure comes from an OpenAI tokenizer. On Claude Haiku 5.5 and Sonnet 5.5 the fixtures save 26.5%, and the `count` command cannot show that figure.
- **Files to touch:** `tools/count.js` (an opt-in flag, such as `--claude <model>`, that calls the endpoint for each fixture and prints a column), `tools/tools.test.js`, and the token counter section of `README.md`.
- **Watch for:** `npm run verify` and CI must keep working offline with no API key, so the new column stays out of `fixtures/counts.json` and out of `--check`, or goes in a separate file. Load `@anthropic-ai/sdk` only when the flag is given, as `tools/eval-e1.js` does, because `count.js` ships in the npm package and the SDK is a devDependency. Test against a stand-in client, as `tools/eval-e1.test.js` does. Tests must not call the API.
- **How to test:** unit tests with a stand-in client, then 1 run by hand with your own key, with its output pasted in the pull request.
- **Started:** `tools/count-claude.js` now calls the endpoint for each fixture and model and writes `fixtures/counts-claude.json`, and the `eval-e2` workflow runs it. The repository holds that file for `claude-haiku-5-5` and `claude-sonnet-5-5`, and the README gives its totals. What remains is the column in `tools/count.js`, which can read that file.
- **Size:** medium.

## 5. Review the curated atom lists by hand

- **Issue:** [#20](https://github.com/qdev-chris/laconic-prompt-study/issues/20)
- **Named in:** [evals/README.md, line 44](evals/README.md?plain=1#L44): "A model wrote the lists and a model reviewed them. No person has reviewed them." The [README repo map](README.md#repo-map) says the same of `fixtures/atoms.json`.
- **Why it matters:** E1 scores every expansion against these lists. An atom that misstates its English original makes a correct expansion look wrong, or hides a real loss. The first E1 run found 4 of 102 atoms that misstated the original.
- **Files to touch:** read `fixtures/atoms.json` against the English side of `fixtures/pairs.json`. Report each atom you would change in a comment on the issue, with the English sentence it comes from. If the owner agrees, change `fixtures/atoms.json` and its `meta.note`, and add a line to `CHANGELOG.md`.
- **Watch for:** each atom has a `kind`, a `modal`, a `text`, and a `quote`. The `quote` must appear word for word in the English. SPEC.md section 3.3 says which words carry which strength.
- **How to test:** `npm test` runs the atom checks in `tools/eval-e1.test.js`. `node tools/eval-e1.js --models <model> --atoms fixtures/atoms.json --dry-run` checks every list and calls no API.
- **Size:** medium. No code is needed, and the task needs careful reading.

## 6. Do the human check on the E1 reports

- **Issue:** [#21](https://github.com/qdev-chris/laconic-prompt-study/issues/21)
- **Named in:** [evals/README.md, line 209](evals/README.md?plain=1#L209): "A result is provisional until a person has filled in the Human column of all 3 tables." [docs/background.md, line 59](docs/background.md?plain=1#L59) lists it as a known gap, and the [second read, line 5](evals/results/2026-12-21-020436Z-e1-second-read.md?plain=1#L5) says the Human column is still blank.
- **Why it matters:** every E1 result in this repo is provisional until a person checks the judge. The protocol asks a person to check 20% of the judgments, chosen by the harness.
- **Files to touch:** the run reports in `evals/results/`. Start with `2026-12-21-135636Z-e1-*.md`, the latest full run, whose JSON file is in the repo. Fill in the Human column of the Human check table, the only table in that report that has one. It has 336 rows, so you can take 1 model or 1 fixture and say which in the issue. The run used the M3 line that was replaced on 2026-12-22. The run `2026-12-21-112027Z-e1-*.md` has no JSON file in the repo, so leave it. The [second read, lines 29 to 37](evals/results/2026-12-21-020436Z-e1-second-read.md?plain=1#L29) lists open questions about the expansions of the `2026-12-21-020436Z` run. Check them when you do the human check of that run.
- **Watch for:** you need no API key, only the report, its JSON file, and `fixtures/pairs.json`. Write what you found in each row, and do not change the judge's verdicts. Say in the pull request that you did not write the fixtures.
- **How to test:** a reviewer reads a sample of your rows against the JSON file. `npm run verify` must pass.
- **Size:** medium. No code is needed, and the task needs careful reading.

## 7. Contribute a fixture from real agent traffic

- **Issue:** [#22](https://github.com/qdev-chris/laconic-prompt-study/issues/22)
- **Named in:** [docs/background.md, line 61](docs/background.md?plain=1#L61): "All 10 fixtures were written by the spec's author, which biases them toward text Laconic handles well", closed by "Real system prompts and message logs". [CONTRIBUTING.md, line 29](CONTRIBUTING.md?plain=1#L29) calls these fixtures the most useful contribution.
- **Why it matters:** the 31.6% saving and the E1 results rest on hand-written text. Real prompts and messages test whether the rules and the saving hold on text Laconic was not written for.
- **Files to touch:** open an issue with the [fixture form](https://github.com/qdev-chris/laconic-prompt-study/issues/new?template=fixture.yml) first. If the pair is accepted, add it to `fixtures/pairs.json`, then run `npm run counts:write` and `npm run sums:write`.
- **Watch for:** remove secrets, names, and customer data before you paste anything. A new pair changes the totals that `README.md`, `SPEC.md`, and `CHANGELOG.md` quote, and `tools/tools.test.js` fails until those quotes match. It also changes the checksum that `fixtures/atoms.json` records in `meta.atomsMadeFor`. Ask in the issue how the maintainers want those handled.
- **How to test:** `npx github:qdev-chris/laconic-prompt-study lint` on the Laconic side, then `npm run verify`.
- **Size:** small for the issue, medium for the pull request.

## 8. Read the 3 preprints in full

- **Issue:** [#23](https://github.com/qdev-chris/laconic-prompt-study/issues/23)
- **Named in:** [docs/background.md, line 51](docs/background.md?plain=1#L51): "The 3 preprints were read at abstract level." [Line 63](docs/background.md?plain=1#L63) lists it as a known gap, closed by "Reading the full papers before citing them publicly".
- **Why it matters:** the README and the background doc quote numbers from these papers, and the CAVEWOMAN result on net cost is the reason test E3 exists. A full reading checks that each quoted number and each "What Laconic takes from it" cell holds.
- **Files to touch:** the prior-art table in `docs/background.md` (lines 47 to 49) and, if a summary changes, the comparison table and FAQ in `README.md`.
- **Watch for:** quote page or section numbers for each claim, and say in the pull request which version of each paper you read.
- **How to test:** a reviewer follows your page references. `npm run verify` must pass.
- **Size:** medium. No code is needed.

## 9. Propose fixes for the losses in the Laconic fixtures

- **Issue:** [#24](https://github.com/qdev-chris/laconic-prompt-study/issues/24)
- **Named in:** [the second read of the first E1 run, line 27](evals/results/2026-12-21-020436Z-e1-second-read.md?plain=1#L27): "small losses in the Laconic text itself, before any model reads it". [Line 37](evals/results/2026-12-21-020436Z-e1-second-read.md?plain=1#L37) adds that "directly" is missing from M2.
- **Why it matters:** the rules say every fact survives. These losses are in the fixtures themselves. M1 and M5 replace "Central" with a fixed offset, so the zone name is gone. M2 turns "could not find any published per-shot price" into `unknown`, drops "the table" and who left the plan unspecified, and drops "directly". M4 turns "have not been able to confirm" into `unconfirmed`. M5 adds the date to the goal line. As of this file, the Laconic sides in `fixtures/pairs.json` still read that way.
- **Files to touch:** comment on the issue first with a new Laconic line for each loss, with its token cost. Some of these may call for a rule change, such as how G10 keeps a named zone. If the owner agrees, edit `fixtures/pairs.json`, run `npm run counts:write` and `npm run sums:write`, update the totals the docs quote, and add a line to `CHANGELOG.md`.
- **Watch for:** each fixture change moves the checksum recorded in `fixtures/atoms.json` and makes later E1 runs `-partial` until the atom lists are checked again ([evals/README.md, line 44](evals/README.md?plain=1#L44)). A rule change follows the 6 steps in [CONTRIBUTING.md](CONTRIBUTING.md#proposing-a-rule-change). A fixture change also moves the `fixtures/pairs.json` checksum that E2 v1 is frozen on ([evals/e2/PLAN.md](evals/e2/PLAN.md)), so the E2 tasks of that fixture need a new freeze.
- **How to test:** `npm run verify`, and `npx github:qdev-chris/laconic-prompt-study lint` on each changed Laconic side.
- **Size:** small for the issue, medium for the pull request.

## 10. Review a slice of the E2 task set

- **Issue:** [#25](https://github.com/qdev-chris/laconic-prompt-study/issues/25)
- **Named in:** [evals/e2/PLAN.md, line 5](evals/e2/PLAN.md?plain=1#L5): "The task set in `tasks.json` is a draft. It was drafted by a model that saw only the English texts, and no person has reviewed it yet."
- **Why it matters:** Laconic cannot be compared with English until a person has reviewed every task. The runner refuses the E2 paired pilot and the full run before that (owner decision 4 in `evals/e2/PLAN.md`). A task whose checks do not follow from the English text would make one arm look worse for the wrong reason.
- **Files to touch:** none, if you use the [review page](https://qdev-chris.github.io/laconic-prompt-study/review.html). It shows only the English, and its form sends your answers as an issue. Take 1 fixture, such as T1 (13 tasks), and say which in the issue. To edit `evals/e2/tasks.json` yourself, follow the steps in [evals/README.md, Reviewing the task set](evals/README.md#reviewing-the-task-set). Record each change and each task you checked in `meta.review_notes`.
- **Watch for:** read the English side of `fixtures/pairs.json` and the atoms in `fixtures/atoms.json`, and do not read the Laconic side while you review. Change a task only when its expected behaviour does not follow from the English, its checks grade something else, or its fail trace fails for another reason. Leave `meta.review` null. It is set once, when every slice is done. Run `npm run sums:write` after you edit the file.
- **How to test:** `npm test` replays every pass trace and fail trace through the real checks. `node tools/eval-e2.js --stage smoke --models claude-haiku-5-5 --dry-run` validates the whole task set and calls no API.
- **Size:** small for 1 fixture. No code is needed, and the task needs careful reading.

## Gaps that need more than a first issue

These are named in the repo and are larger than a starter task:

- E4 has no harness here. The E2 and E3 harness has run on the English texts only, to calibrate its tasks. Its first paired run waits on the task review above and on the owner's go-ahead ([evals/e2/PLAN.md](evals/e2/PLAN.md), section 10).
- E1 has not been run on a model outside the Claude family. The harness can run models on Amazon Bedrock, and that path has been tested only with stand-in clients ([CHANGELOG.md, line 71](CHANGELOG.md?plain=1#L71)).
