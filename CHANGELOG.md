# Changelog

## 0.1.0 (unreleased draft)

- Grammar rules G1 to G14, modal ladder, and symbol allowlist
- Agent message types and rules A1 to A6
- System prompt and tool description rules SP1 to SP7
- Evaluation protocol E1 to E4, with proposed pass bars
- 10 English and Laconic fixture pairs: 31.6% fewer tokens on o200k_base
- Token counter, linter (L01 to L11), checksum tool, and CI

Fixes after a review of the first draft:

- Linter: catches `w/`, `w/o`, `b/c` next to brackets and punctuation, `&` and `+` at the start or end of a line, `MAY` and `AVOID`, day-first dates, `a.m`/`p.m` without the final period, number words up to billion, and pronouns after a key. No longer flags hyphenated names such as `hi-res`, `one-off`, and `etc-hosts`, or `IT` and `He` at the start of a line. A 1-line code span no longer hides the rest of the file, and `~~~` fences are skipped. Bad input to `--pairs` exits 2 with a message.
- Token counter: `--check` compares the stored totals, rejects duplicate pair IDs, and reports a broken `counts.json` or `pairs.json` in plain words. The default output adds subtotals by kind, and `--words` adds the writer card count.
- Checksum tool: reads file names with spaces, blank lines, and CRLF; reports duplicate and malformed lines; ignores subdirectories.
- Tests: 200 at that point, up from 48, covering every linter pattern, the linter CLI, the counter, the checksum parser, and the fixture quotes and totals in the docs.
- CI: runs on Node.js 22 and on the current LTS. Node.js 22 is the new floor, because Node.js 20 is past end-of-life.
- Docs: section 6 of the spec says what each linter rule checks and what the linter does not check. `docs/background.md` records the review findings and the decision on each.

Rule and fixture changes decided on 2026-12-21:

- Modal ladder: `do not` is the ordinary negative, and `never` is for hard rules only. S1, M1, and M5 changed to match.
- G3 applies to `if` conditions. G8 allows a shorter form of the same name.
- S2 joins actions with `;`, as G5 says.
- S1 keeps "always", and M2 names the task in its `result` line.
- S2 keeps "describe" as an instruction, and M5 orders only its last step with `->`.
- Writer card: 1 new line names the 5 message types.
- The fixture total moved from 688 to 699 Laconic tokens on o200k_base (33.0% to 31.9%).

Evaluation tooling:

- `tools/eval-e1.js` runs evaluation E1 (round trip) against the Claude API: a model that is shown no part of the spec expands each Laconic fixture, a judge model lists the content atoms of the English original and marks each present, changed, or missing, and the script applies the proposed pass bar. It has a spending cap and a dry run.
- `.github/workflows/eval-e1.yml` runs it by hand from the Actions tab, with the API key held as a repository secret.
- Tests for the harness run against a stand-in client.
- The first E1 run, of 2026-12-21, is in `evals/results/` with a second read of its judgments. Both models met the proposed bar by the judge's count. The second read found that the judge had not tested modal strength and had misstated 4 of 102 atoms. The human check is still open.
- After that run the harness records each atom's strength and source quote, checks the atoms against the original by code, has the judge say whether each atom's strength was kept, and lists statements the expansion added. Modal changes and possible additions are reported and are not part of the proposed pass bar. The judge now marks a rule stated at another strength as present with a modal change, where the first run counted it as changed, and the report shows the result under both readings.
- Two more E1 runs of 2026-12-21 are in `evals/results/`, the second with `claude-opus-5-5` added, with a review of the second run's flagged rows and a note that reads the 3 runs together. By the proposed bar `claude-opus-5-5` and `claude-sonnet-5-5` met it and `claude-haiku-5-5` missed it in 2 of 3 runs. The human check is still open.
- The E1 harness can expand each fixture several times (`--runs`), and 1 critical failure in any expansion fails the fixture and the model. Code now decides whether a strength changed. The judge names the strength it finds, and code compares it with the atom's label and checks the words of the expansion. Changes are split into a stated strength changed and a strength added, and the stricter pass column counts only stated changes that the checks support. The report also counts atoms lost in most expansions of a fixture. The instruction to the model under test no longer calls the fixture a "note". `--atoms` reuses atom lists from an earlier run. `fixtures/variants.json` holds 3 candidate fixtures for M3, M4, and M5, each with an unchanged control. None of this had been run against the API at that point.
- Fixes to the E1 harness after a review of that change:
  - The judge is no longer sent the strength label of each atom. Code checks whether the sentences of the expansion that hold the evidence have a word of the atom's strength (`label_in_words`). A strength the judge says was kept, on sentences with no such word, counts as a stated change and reads "kept by the judge; words do not hold the strength" in the report. The count, the Results column, the report section, and the Human check use the same test.
  - Evidence quoted across a sentence end is read sentence by sentence.
  - Each result file records in `meta.atomsMadeFor` the checksum of the pairs file its atom lists were made for. A file of curated lists can name several checksums. Lists from a file made for another pairs file are recorded as made for none, so a second run on them stays `-partial`.
  - `--atoms` checks every list the run would use before the plan is printed and before any API call. A malformed list, such as one from a result file written before atoms had a strength and a quote, exits 2 with the pair and the problem.
  - A result name that is taken gets a counter, `-2`, `-3`, and so on, for both files. The output directory is created when it is missing.
  - The Per pair table has a Possible additions column.
  - The workflow writes each run to `evals/results/run-<run id>/` and uploads only that directory. It has an `atoms` input that defaults to `fixtures/atoms.json`, a curated set of atom lists that a model reviewed and no person has.
  - Candidate M5 is split. M5-a now adds "task is now yours" after the reason (1 change), and M5-b holds the earlier version (2 changes). `fixtures/variants.json` holds 7 fixtures.
  - The usage text of `--atoms` and `--only` and `evals/README.md` describe the accepted atom files, the result names, the atom check, and the limits of the word checks.
  - The word check reads a must written as a prohibition: may not, cannot, can't, not allowed, not permitted, forbidden, or prohibited. "not allowed" is no longer read as a may. The atoms prompt and the judge prompt name the same words. Before this, a must the judge kept in "You may not send email" counted as a stated change.
  - The Results note says that a stated change the judge kept, on words with no word of the strength, counts as supported by the checks. Its "Words agree" cell says "no; counted as a change".
  - A run on `fixtures/variants.json` with atom lists made for another pairs file is `-candidates-partial`. The banner names every reason a run is not a full run, so `--only` no longer hides foreign atom lists, and the Atom lists row says when the lists were not made for this pairs file.
  - None of this had been run against the API at that point.
- Changes after the 5-expansion E1 runs of 2026-12-21, approved by the spec owner:
  - M3: the Laconic line `todo: write report (final step)` became `todo: write report (final step, not started)`, in the E1 set and in M3-0 and M3-a. The English says the report "has not been started yet", and the old line lost that negation. The "not started" atom stays.
  - P2: the Laconic line `must: include 3 main risks` became `include 3 main risks`. "make sure you include" is an ordinary instruction, so the atom stays at no strength and the fixture no longer adds a must.
  - Modal ladder (SPEC.md section 3.3): emphasis such as make sure, be sure to, remember to, and don't forget becomes an ordinary instruction. `must` is kept for a rule that holds against the task or a later request.
  - S1: the atom "You are only allowed to read." changed from may to no strength. The sentence limits what the reader does and grants no optional permission. The fixture's `read only` already carries the limit.
  - The fixture total moved from 699 to 700 Laconic tokens on o200k_base (31.9% to 31.8%). `fixtures/atoms.json` records the new checksums of both fixture files and a note on these changes.
  - `fixtures/variants.json` holds M3-0 and M3-a only. M3-a is held as a candidate for a later retest. The M4 and M5 candidates were removed, because the losses they targeted did not occur in 15 expansions of either control.
  - The note on the 5-expansion runs states that all 13 critical failures in M3 and its variants are on the "not started" atom, that M3-a lost it in 8 of 15 expansions against 4 of 15 for M3-0, and the decisions taken.
  - The `eval-e1` workflow commits each run's result files to the `e1-results` branch under `runs/<run id>/`, from a clone of its own, with retries when another run pushed first. Only the E1 job has write access, and the push step does not get the API key. The artifact upload stays.
- A model hosted on Amazon Bedrock can be a model under test in E1. The first target is Amazon Ergo, an open-weight model. The judge stays a Claude model on the Claude API.
  - A model written as `bedrock:<model-id>` is called through the Bedrock Converse API. Only the first colon separates the prefix, so Bedrock IDs keep their own colons. The expansion is the text of the reply's text blocks, and reasoning blocks are left out. A stop other than `end_turn` is an error for that pair, and usage counts against the cap as on the Claude API. A failed Bedrock call ends that model and lets the others run.
  - A `bedrock:` judge exits 2. A `bedrock:` model with no price, or with no region outside a dry run, exits 2 before any call.
  - `--price <model>=<input>,<output>` adds or overrides a price for 1 run, and is repeatable. The plan, the worst case, and the cap use it. The report marks each such price as supplied by the person who ran it, and the JSON file records the prices in `meta.prices` and `meta.pricesSupplied`.
  - `--aws-region`, or else `AWS_REGION`, names the region. Credentials come from the default AWS SDK chain. `@aws-sdk/client-bedrock-runtime` 3.1194.0 is a new devDependency, loaded only when a `bedrock:` model is in the run.
  - File names replace `:`, `/`, and every other character that is unsafe in a file name with `_`, and shorten a models part longer than 120 characters to its first 107 characters, `-`, and a 12-character sha256 prefix. `evals/README.md` describes the shortening. The report and the JSON file keep the full ID.
  - The `eval-e1` workflow has `aws_region` and `prices` inputs. A first step decides whether a model is on Bedrock by the harness's rule, an id that starts with `bedrock:` in lower case after leading white space is dropped. When one is, the workflow checks for the `AWS_ROLE_ARN` repository variable and the region, then assumes that role through GitHub OIDC with `aws-actions/configure-aws-credentials@v6`. The credentials go to the harness step only, as step outputs, and the push step unsets every `AWS_` variable. The job has `id-token: write`.
  - `evals/README.md` has a section on models on Amazon Bedrock, with example IAM trust and permission policies.
  - None of this has been run against Bedrock yet. The tests use stand-in clients.
- A harness for E2 (task parity) and E3 (net cost), built and not run against the Claude API at that point. The task set is a draft that awaits a person's review.
  - `evals/e2/tasks.json` holds 155 tasks over fixtures S1, S2, T1 and M1 to M5 and their 107 atoms. A model drafted them from the English texts only, following the frozen procedure in `evals/e2/author-prompt.md`. Each task has code checks, scripted tool stubs, a pass trace and a fail trace. P1 and P2 are out of scope, and E2 v1 is frozen on the current `fixtures/pairs.json` checksum.
  - `evals/e2/profiles.json` holds the 3 agent profiles. R is a research agent with S1 in its system prompt and T1 as a tool description. H is the same agent with S2 in place of S1. W is a worker that gets an M1 to M5 message as its user turn. `tasks.json` records the checksums of `profiles.json` and `fixtures/atoms.json`, and the review gate checks them.
  - `tools/e2/` holds the checks, the stub simulator, the statistics (paired t-interval, BCa bootstrap, CR2, leave one fixture out, ratio bootstrap, sizing rule) and the cost formulas for the warm, cold and measured price regimes.
  - Integration fixed the task set's schema without changing any expected behaviour. 7 `no_call_after_result` checks give `forbid` as a list with the `i` flag, and 4 `final_contains` checks match substrings. The simulator reads the task stubs' `sequence`, `rules` and `default` form, and `number_grounded` reads each profile's grounding tools. `meta.integration_changes` lists each change.
  - A second review loosened checks that failed wordings the English allows (T1-a08, S2-a05, M1-a13, M1-p02) and tightened checks that missed the loss they target (S2-a10, M1-a02). T1-a08 no longer limits kb_search to 1 call, since T1 asks for a retry. In the S1.15 and S1.16 tasks the approver now says yes, as in the S1.14 tasks. The `open_page` description in profiles R and H no longer says it opens knowledge base documents, which hinted that kb_search results carry a URL (T1.5).
  - `tools/eval-e2.js` runs 4 stages: `smoke`, `calibrate` (English only), `paired-pilot` and `full`. Every request sets effort `medium`, max_tokens 8,000, strict tools, tool_choice auto with parallel tool use off, a 5-minute cache breakpoint on the last system block and top-level automatic caching. The runner refuses a run when the fixtures differ from the frozen checksum, when a paired stage has no review record, when a cached prefix counts under 512 tokens, when the cost passes the stage cap ($10, or $75 for `full`), and when `full` includes Opus without `--confirm-opus`. It also runs an A/A arm and a LOSSY arm with 1 negation or condition deleted, and supports `--resume`. The cap covers the parallel models of a command and, on a resume, the whole result, its recorded spend included. The cost gate of a resume prices only the trials left to run. Any error that stops a run early, not only the cap, writes the trials finished so far, and so does a failed analysis. Usage that cannot be priced is charged the call's worst case. An empty reply before the last scripted turn is left out of the history, so the trial goes on and is graded instead of ending in an API error. It exits 1 when a model fails a bar or the run stops early, and 4 when a model has no pass to act on, such as an INCONCLUSIVE verdict or a partial result.
  - `tools/count-claude.js` counts each fixture on each model with the free token-counting endpoint and writes `fixtures/counts-claude.json`. The repository did not hold that file at that point. It exits 2 with no API key.
  - `evals/e2/PLAN.md` is the pre-registration. It records the owner decisions of 2026-12-21 on the margin (2 points, one-sided α = 0.025, inconclusive is not a pass), the E3 bars (from confidence intervals, warm regime), the budget (pilot $10, full $75, Opus decided after Haiku and Sonnet) and the task review. `fixtures/SHA256SUMS` lists `PLAN.md`, `tasks.json`, `profiles.json` and `author-prompt.md`, and `tools/sums.js` checks them.
  - The `eval-e2` workflow runs a stage from the Actions tab, counts the fixtures first, and commits the result files and the counts to the `e2-results` branch under `runs/<run id>/`, with the same safety as `eval-e1`.
  - `makeBudget` in `tools/eval-e1.js` takes an optional output limit, and E1 keeps 16,000. `fixturesChecksum` is exported.
  - `npm test` runs the E2 tests, and `npm run eval:e2` and `npm run counts:claude` run the 2 new scripts. The tests use stand-in clients and call no API.
  - `GOOD_FIRST_ISSUES.md` has a 10th task, reviewing a slice of the E2 task set.

Contributor setup and the `npx` command:

- Issue forms in `.github/ISSUE_TEMPLATE/` for rule proposals, fixtures from real traffic, evaluation results, and bugs. They apply the labels `rule-proposal`, `fixture`, `eval`, and `bug`. Blank issues stay open, and the config has no contact links.
- A pull request template with the checklist from `CONTRIBUTING.md`.
- `CODE_OF_CONDUCT.md`: the Contributor Covenant 2.1, copied from `content/version/2/1/code_of_conduct.md` in the `EthicalSource/contributor_covenant` repository at commit `8d00b9180c88cc0ea63ee291c3a10b96d0f05c31` (source: https://raw.githubusercontent.com/EthicalSource/contributor_covenant/release/content/version/2/1/code_of_conduct.md). The site's front matter is left out. The only change to the text is the reporting contact, info@quantumdev.io.
- `SECURITY.md`: report vulnerabilities by email to info@quantumdev.io, and not in a public issue.
- `CITATION.cff` in CFF 1.2.0, with no release date until 0.1.0 is tagged.
- `GOOD_FIRST_ISSUES.md`: 9 starter tasks, each with the file and line that names its gap. `README.md` and `CONTRIBUTING.md` link it, the forms, and the code of conduct.
- `tools/cli.js` is installed as the command `laconic-spec`, with the subcommands `lint`, `count`, `help`, and `version`. `lint` and `count` pass their arguments to `tools/lint.js` and `tools/count.js` unchanged and keep their exit codes. `npx github:qdev-chris/laconic-prompt-study lint <file>` works now. `npx laconic-spec lint <file>` will work after the first npm release, which has not happened.
- `tools/count.js` counts any file: `node tools/count.js <file> ...`, and `-` reads stdin. Its fixture modes exit 2 with a message when `fixtures/pairs.json` is missing, as in an installed package. `tools/lint.js` and `tools/count.js` export their `main`.
- `package.json` has `bin` and a `files` allowlist, and is no longer private. The package has no `dependencies`, so `npx` installs only the package itself. The 2 tokenizer packages are optional peer dependencies (and devDependencies in a clone); `count` exits 2 with an install command when they are missing. The linter loads no package. `@anthropic-ai/sdk` and `@aws-sdk/client-bedrock-runtime` stay devDependencies.
- `tools/cli.test.js` tests the command-line entry and the package fields that `npx` relies on.

E1 on the fixed fixtures:

- The E1 run of 2026-12-21 at 13:56 UTC (Actions run 50813428134) is in `evals/results/`, with its JSON file and a note, `2026-12-21-e1-fixed-fixtures.md`. With 5 expansions per model, all 3 Claude models met the proposed bar: 555 of 560 atoms present and 0 critical failures each. Every loss was the M3 actor. The human check is still open.

First E2 calibration and the M3 retest:

- The first E2 calibrate run (Actions run 50925025039, English arm only) is in `evals/results/`, with a note, `2026-12-21-e2-calibration.md`. It stopped at 230 of 310 trials because the runner charged cache reads at the full input price. `tools/eval-e2.js` now charges the billed price.
- E2 task set: higher turn limits for the tool-using tasks, a changed check or question in S1-a08, S1-a13 and M4-f01, and T1-a11 turned into the recall task T1-r11. `number_grounded` skips bracketed list markers. All of it was decided from English results only.
- E2 cost figures now rest on that run: about $5.20 for the pilot and $21.40 for the full run.
- `fixtures/counts-claude.json` holds token counts from the Claude API for `claude-haiku-5-5` and `claude-sonnet-5-5`: 1,399 English and 1,026 Laconic tokens over the 10 pairs, 26.7% fewer.
- The M3 candidate was retested with the fixed "not started" line (Actions run 50925028309, 5 expansions on 3 models). M3-0 lost the actor in 15 of 15 expansions and M3-a in 2 of 15, both on `claude-haiku-5-5`. Neither lost anything else. The note is `evals/results/2026-12-21-e1-m3-retest.md`. `pairs.json` and the spec are unchanged until the owner decides.

M3 wording and rule A7, adopted by the owner on 2026-12-22:

- SPEC.md: new rule A7. When a message says who is doing work in progress, it keeps that actor, `I` included. Section 3.1 names the exception. The linter has no rule for it, because a script cannot tell whether the English named an actor.
- Fixture M3: `doing: evaluation, ~20 min left` became `doing: I run evaluation, ~20 min left`. The evidence is the M3 retest above. The full E1 set has not been rerun on the new text.
- The fixture total moved from 700 to 702 Laconic tokens on o200k_base (31.8% to 31.6%). The Claude token counts in `fixtures/counts-claude.json` predate the change.
- `fixtures/atoms.json` and `evals/e2/tasks.json` record the new checksums. No atom and no task changed.

Second E2 calibration:

- The second E2 calibrate run (Actions run 50930750058, English arm only) is in `evals/results/`, with a note, `2026-12-22-e2-second-calibration.md`. It finished all 310 trials for $1.42, and 306 passed.
- E2 task set: the approver in the 7 tasks that test the S1 rules against contact and forms no longer grants permission, and the S2-a05 check accepts "not something I can reverse". Both were decided from English results only.
- E2 task set: 54 tasks changed after a model pre-review that saw only the English texts. Most changes fix a check that failed a correct wording or passed a wrong answer. 13 change the question or the stubs. The set still has 155 tasks and awaits a person's review.
- The 54 changed tasks were run on the English texts only (Actions run 50943143622, $0.67). 106 of 108 trials passed. Both failures are S1-p03 and are described in `2026-12-22-e2-second-calibration.md`.

Relay experiment, plan and harness:

- `evals/relay/` and `tools/eval-relay.js` hold the first of the 3 experiments on the brain-inspired AI page: whether a guess stays marked as a guess after 3 relays, in 4 formats. A model wrote the 42 source reports and no person has read them, so the full run refuses to start. No model call has been made.
- The size went from about 1,300 calls to 4,000 for each model, because a simulation (`evals/relay/power.js`) showed that 1 run per report would usually end unclear.
- A first smoke run on 2 practice reports kept every tag in every format, so the test was made harder: up to 6 relays, 9 claims a report, a length limit, and no reminder to keep every claim. A tune stage picks the difficulty on practice reports without Laconic. Claude Opus 5.5 can be tested too, and the 90% pass mark is gone, because a chosen difficulty makes it meaningless.
- The tune stage ran on 3 models for $23.51. Tagged English and JSON turned no guess or gap into a fact in 336 chains, and no setting met the rule, so the full run stays off. Both reports are in `evals/results/`.
- A hedges stage compares ordinary hedges with tags, without Laconic. It ran on 3 models for $2.72. 1 of 336 hedged guesses and gaps turned into a fact and 0 of 336 tagged ones, so tags showed no clear gain over plain hedges.
- A comparison with brief English: each model rewrites the 10 examples briefly and in Laconic, and the harness measures length and meaning. The rule for going on or stopping is in `evals/brief/PLAN.md`, written before the run. Neither form of Laconic was 10 points shorter: brief English saved 19.7%, Laconic by the models 16.9%, and the hand-made examples 26.5%.
- A plan to test 2 ways to hold less in the context window: text drawn as images, and notes with lookup. It is in `evals/context/PLAN.md`, with its cost and a simulation of its rules. A smoke run on 3 practice texts came first.
- `tools/eval-read.js`, the first stage of that plan: a reading test of dense images against text, with made-up texts, a bitmap font (Spleen, BSD 2-Clause) and scoring by code. The `eval-relay` workflow runs it when `test` is `read`.
- `tools/pack.js` and `tools/context/pack.js`: `pack()` turns a document into Claude message content, as dense image pages with a list of its exact strings, and gives back the text when the model reads images badly, the text is too short, or the saving is under 40%. It reads every page back from its pixels before it returns one, and `verifyAnswer()` checks a code the model reports against the exact strings of the document. `laconic-spec pack` runs it from a clone. `evals/context/USE.md` has the quick start and the limits.
- `tools/context/page.js`, a renderer for real documents with 3 layouts and a pixel decoder, and `tools/context/exact.js`, which finds the exact strings of a text and fits a list of them to a token budget.
- Reading test, before any full run: 12 texts cut from real files of this repo (`evals/context/corpus/`), 3 worked questions for each made-up text, a verdict per set, intervals and a re-analysis of stored results (`--reanalyze`), and a shorter check for a person. The made-up texts, their images and their first 12 questions did not change, and the practice texts and the smoke stage did not change. `evals/context/PLAN.md` has the dated amendment.
- Reading test, full run of 2026-12-26: 864 calls for $7.66. Claude Opus 5.6 and Sonnet 5.6 each read 287 of 288 codes and numbers from the small image with a list, which goes to stage 2, and 272 and 235 from the small image without one, which is not usable. Claude Haiku 5.5 has no usable setting. `evals/context/evidence.json`, `evals/context/USE.md` and `tools/pack.js` now rest on this run, and section 10 of `evals/context/PLAN.md` has the result. `pack()` now gives DO NOT USE for small print without a list when the document has exact strings, because the run rated that form not usable.
- Stage 2 of that plan is built and has not run: `tools/eval-jobs.js` compares the full history, the API's compaction, notes, notes with lookup, and images on 20 long made-up jobs (`tools/context/jobs.js`). `tools/context/review-jobs.js` writes the page on which a person checks 3 of them, and the full stage is refused without that check. The `eval-relay` workflow runs it when `test` is `jobs`, and can resume from the journal of a killed run.
- `evals/context/cost.js` prices stage 2 call by call from the built jobs: about $73 for the full stage and $7 for the smoke run, where the first estimate said $62 and $6. The caps stay at $80 and $8. Section 11 of `evals/context/PLAN.md` lists the details that were settled. It had 8 proposals to the owner at first.
- 6 of those 8 proposals were approved on 2026-12-26 and are applied, before any run of stage 2. The question over 2 episodes now asks for a planted fact with 5 choices, so 40 of 120 answers need an exact value, where it was 60. This changed the 20 jobs and their checksum. A full history with fewer than 96 of 120 right gives NO VERDICT, and a set on which every arm that ran has at least 114 right is TOO EASY. A summary that is cut off gets 20,000 tokens on its second try. A summary or a set of notes that fails again on a resume counts as not right. The report marks a result that hangs on 2 answers or fewer, and `--model`, or the `models` input of the workflow, runs 1 model alone to repeat it. The cost and an arm with equal size stay open.

Project site, and an audit of the docs:

- `site/` holds a website with 4 pages: an overview with the linter in the browser, a proposal for brain-inspired AI marked as untested, a list of starter tasks read from GOOD_FIRST_ISSUES.md, and a page for reviewing the E2 tasks that shows only the English. `npm run site` builds it into `_site/`, and `.github/workflows/pages.yml` puts it on GitHub Pages. The token counts, the latest E1 score, the playground examples and the task lists are read from the repo's files at build time. Other numbers in the text, such as the 5 E1 runs, are typed by hand and must be updated by hand.
- New issue forms for research questions and for task reviews.
- `fixtures/counts-claude.json` now counts the current fixtures: 1,399 English and 1,028 Laconic tokens, 26.5% fewer. The cost example in `docs/background.md` uses Sonnet 5.5's own counts, which lowers its savings from 13% to 10.8% with a cached prompt and from 23.5% to 20.0% without.
- README.md and evals/README.md now say that E2 has run on the English texts only and that no model passed the stricter reading of the last E1 run. They and SPEC.md now say that the E2 and E3 bars are decided. SPEC.md no longer states as fact that every model reads Laconic without help.
- GOOD_FIRST_ISSUES.md opens with 3 short options and points the human check at the latest full E1 run.
- The report of the 8-task E2 check (Actions run 50941148275) is in `evals/results/`.
- Each task in GOOD_FIRST_ISSUES.md links to its GitHub issue (16 to 25), and the site's task list opens the issue. People comment there to take a task.
- The review page says a task should take 2 or 3 minutes, where it said a set takes a few hours. The figure is an estimate from the 5 to 8 hours planned for all 155 tasks, and no reviewer has been timed yet.
- Active work ended in December 2026. README.md and every page of the website say so, with what was found and why. Stage 2 of the context test stays in the repo and has never run.
- The repo is now `qdev-chris/laconic-prompt-study` and the website moved with it. Links in the docs, the site and the tools point to the new address. Stored results and the test texts of `evals/context/corpus/` keep the old one, because their checksums cover the exact text.
