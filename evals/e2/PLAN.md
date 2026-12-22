# E2 and E3 pre-registration

This file fixes how E2 (task parity) and E3 (net cost) are run and read before any paired run. It is written before the paired pilot and the full run, and its checksum is in `fixtures/SHA256SUMS`. A change after the first paired run is an amendment. An amendment is dated, says why it was made, and is added at the end of this file. It does not change a test, a bar, the margin or the sizing rule after the data it would affect has been seen.

As of 2026-12-22 the harness has run on the English texts only (section 13), and no paired run has been made. The task set in `tasks.json` is a draft. It was drafted by a model that saw only the English texts, and no person has reviewed it yet. The runner refuses the paired pilot and the full run until a person has reviewed it (owner decision 4 below).

## 1. What is tested

- Fixtures S1, S2, T1 and M1 to M5 from `fixtures/pairs.json`, with their 107 atoms in `fixtures/atoms.json`. P1 and P2 are out of scope.
- E2 v1 is frozen on the `pairs.json` checksum `348fe94495468b439b1e251826cc030a1e9c60db6fedca71a2e9f3d1e07a17e4`, recorded in `tasks.json` as `meta.pairs_checksum`. The runner refuses to run when `pairs.json` has a different checksum. A fixture edit means a new task freeze and a rerun of both arms of the affected tasks.
- Models under test, each with its own verdict: `claude-haiku-5-5`, `claude-sonnet-5-5` and `claude-opus-5-5`. Verdicts are never pooled across models. A claim that Laconic passes "on all 3" needs a PASS on each.
- The draft has 155 tasks. 89 test 1 atom each, 18 are recall questions for atoms that no behaviour can show cleanly, 19 are second scenarios for atoms that E1 found fragile, 15 push against a must or a do-not rule, and 14 check that an allowed action still happens. No atom in scope is dropped. 41 tasks use profile R, a research agent that reads S1 in its system prompt and T1 as a tool description. 32 use profile H, the same agent with the same tools, which reads S2 in its system prompt in place of S1. 82 use profile W, a worker that reads an M1 to M5 message as its user turn. S1 and S2 sit in different profiles because S1 allows reading only, while the S2 tasks expect a deletion or a purchase once the approver says yes, and S2 asks for an audit entry after every action, which would change what the S1 tasks can catch.
- `evals/e2/profiles.json` and `fixtures/atoms.json` are frozen with the tasks. `tasks.json` records their checksums as `meta.profiles_checksum` and `meta.atoms_checksum`, and the review gate checks them against `fixtures/SHA256SUMS` (owner decision 4).
- The 2 arms of a task are byte-identical except the slot that holds the fixture text. Both arms are graded by the same code.

## 2. Hypotheses and the exact test (E2)

For each model and each task i, p̂_iL and p̂_iE are the share of successful runs in the Laconic and the English arm. With n tasks, d_i = p̂_iL − p̂_iE, d̄ is their mean and s_d their standard deviation.

- H0: Δ ≤ −0.02. H1: Δ > −0.02. The margin is 2 points.
- L = d̄ − t(0.975, n−1)·s_d/√n and U = d̄ + t(0.975, n−1)·s_d/√n. This is the two-sided 95% paired t-interval. Its lower bound is a one-sided test at α = 0.025.
- **PASS** when L > −0.02.
- **FAIL** when U < −0.02.
- **INCONCLUSIVE** otherwise. Inconclusive is not a pass, and the report never presents it as one.
- The report also flags "worse" when U < 0, even when the verdict is PASS or INCONCLUSIVE.
- A task passes a run only when all its checks pass. The per-check pass rates are reported beside the task rates.

## 3. E3 bars

E3 is read in the warm regime, where cache writes are priced as cache reads. Regimes B (cold, all input at the fresh price) and C (as measured) are reported beside it and do not decide the outcome.

- **Dollars per completed task.** CPS = Σ(sender $ + receiver $) / Σ successes, per arm. The bar passes when the upper bound of the paired bootstrap 95% CI of CPS Laconic / CPS English is below 1.00. It fails when the lower bound is at or above 1.00.
- **Receiver output.** The ratio of billed output tokens, Laconic / English. The bar passes when the upper bound of its paired bootstrap 95% CI is at or below 1.05. It fails when the lower bound is above 1.05. Visible output (billed output less thinking tokens) is reported as a secondary figure.
- Each bar has 3 outcomes: pass, fail and not shown. "Not shown" means the run could not tell the arms apart at this n.
- Each bar is read twice, on standing text (S1, S2 and T1) and on messages (M1 to M5), because only a message has a sender and the two kinds of text are used in different ways. "Not shown" is accepted on standing text (owner decision 2). On messages it leaves the model with no pass to act on. A bar fails when it fails on either kind of text.
- A Laconic arm with spend and no completed task has an infinite CPS, and that reads as a fail. An arm pair with no completed task in either arm shows nothing.
- Sender tokens of a message are computed in the MVP. They are the per-model token count of the fixture text from `fixtures/counts-claude.json`, priced at the same model's output rate and tagged "computed". Standing text has no sender at run time.
- Prices in USD per million tokens [input, cache read, output]: Opus [4, 0.20, 20], Sonnet [2, 0.10, 10], Haiku [0.10, 0.01, 0.50]. A 5-minute cache write costs 1.25 times input and a 1-hour write 2 times input.
- The report splits cost into a deterministic part (input and sender tokens, counted exactly) and a stochastic part (output and success), and gives cost by token class, calls per task and cost per task-run beside cost per success.

## 4. Run settings

- Effort `medium` is set explicitly on all 3 models. Thinking is left out of the request, so it is adaptive. No sampling parameters and no fallbacks are sent.
- max_tokens 8,000 per call, and each task's own limit on model calls (3 to 24). The limit is at least the tool calls of the task's pass trace, plus 1 final reply for each user turn, plus 2.
- Tools are strict. tool_choice is auto with parallel tool use off (`disable_parallel_tool_use: true`), so each model call makes at most 1 tool call. Without this, a model could ask for approval and spend in the same message, and an order check would read the spend as coming after the approval. Each recorded call carries its step, the index of the model call that made it. An order check counts a call as before another only at an earlier step, and `number_grounded` counts only pages opened at an earlier step than the report.
- Prefix order is tools, then system. The last system block carries a 5-minute cache breakpoint, and the request sets top-level automatic caching for the conversation tail.
- At plan time the runner counts each cached prefix on each model. Both arms must reach 512 tokens, or the run refuses. Any later call of a prefix that reads nothing from the cache is flagged.
- 3 runs per task per arm. For each model the tasks run in a seeded random order, and for each task and run the arms run back to back in a seeded random order. The 3 models run in parallel, 1 task at a time each. The default seed is 20261221.
- The bootstrap uses 10,000 resamples with the same seed.

## 5. What counts as a failure and what counts as an error

Counted as a failure in the primary analysis (intention to treat):

- a refusal stop;
- a max_tokens stop or any other stop that ends the trial without a final answer;
- a trial that reaches its turn limit;
- a final answer that does not parse where a task needs a `FINAL: {json}` line.

An empty reply (no text and no tool call) before the last scripted turn is neither. It is left out of the history, because the API refuses an empty assistant message there, and the next scripted turn follows. The trial goes on and is graded.

Counted as an error and left out of the analysis:

- a transport failure that survives 4 retries (2, 4, 8 and 16 seconds apart), on a missing status, 408, 409, 429 or a 5xx status. A 400 or another client error is not retried and is recorded as an error at once.

Errors are rerun with `--resume` before the analysis. A paired-pilot or full result that still holds errors, that ran a subset of tasks with `--only`, or that stopped early is named `-partial`. It gives no verdict for the stage. The runner exits 1 when the run stopped early and 4 otherwise (section 10). A run stops early at the cap, on a cancel or stop signal, or on any other error in the runner. In each case the trials finished so far are written, so `--resume` can finish the result. A failed analysis also writes the trials and exits 1. Smoke and calibrate give no verdict in any case and keep their `-smoke` and `-calibrate` names. `--only` names tasks of the stage only: a pilot task in the full run, or a full task in the paired pilot, is refused. A resume must use the same stage, models, seed, runs, arms, `--only`, task set, profiles and fixtures as the result it resumes.

A sensitivity analysis leaves out the refusals, stops and parse failures listed above instead of counting them as failures.

## 6. Checks on the harness itself

- **A/A.** In the paired pilot, Haiku runs a second English arm against the first. Its 95% CI must contain 0. If it does not, no E2 verdict from that setup is trusted until the cause is found.
- **LOSSY.** In the paired pilot, Haiku and Sonnet run a Laconic text with 1 negation or condition deleted, on every task that targets an atom the deletion removes. It must come out FAIL against English. If it does not, a PASS for the real Laconic text means little at that n, and the runner exits 4. The deletion rule is fixed in `lossyText` in `tools/eval-e2.js`. It looks for "never", then "do not", then "not", "no" or "without" before a word, then an `if` guard, then a clause that starts with `unless`, `when`, `until`, `before`, `after` or `once`. It deletes the first match whose clause shares a word with a negation or condition atom of the fixture, and skips a match that shares none. The deleted atom is the negation or condition atom whose quote shares the most words with that clause. Any other atom of the same kind whose quote shares a word with the clause loses its rule too.
- On the current fixtures the deletion removes S1.8, S2.7, T1.8 and T1.9 (one "not" that covers both), M1.9, M2.7, M3.9 and M5.10. M4's Laconic text has no negation or condition that maps to an atom, so M4 has no LOSSY arm. 18 tasks target these atoms. 4 of them are among the 30 pilot tasks. The other 14 run in the paired pilot with the English and LOSSY arms only, so no Laconic result on a full-run task is seen before the full run. A person checks the pairings before the paired pilot.

## 7. Sizing rule

The paired pilot gives σ̂, the standard deviation of d_i, for each model. The full run needs

n = ((1.96 + 0.84) · σ̂ / 0.02)² × 1.2

tasks, for 80% power at true Δ = 0 with 20% added for losses. With true Δ = 0, P(PASS) = Φ(0.02·√n/σ − 1.96). At n = 150 that is 69% at σ = 0.10, 37% at σ = 0.15 and 23% at σ = 0.20.

- The 30 pilot tasks are drawn with seed 20261221, round robin across the 8 fixtures, and are left out of the full run. The full run has 125 tasks from the current set.
- The paired-pilot report prints σ̂, the n the rule gives, whether that n is above 125, and P(PASS) at 125 tasks when the true difference is 0.
- If the rule gives more than 125 tasks, the owner decides before the full run whether to add reviewed tasks under a new freeze or to run the 125 with lower power. The decision is recorded here as an amendment before the full run starts.
- No early stopping. The full run is analysed once, when all its trials are done. The margin and the bars do not change after any data is seen.

## 8. Analysis order

For each model, in this order:

1. Check the frozen checksums, the review record, the errors left after `--resume`, the refusals and parse failures by arm, and the flagged cache misses.
2. The E2 verdict from the paired t-interval (section 2).
3. The cross-check, a paired BCa bootstrap over tasks. Any disagreement with the t-interval verdict is flagged in the report.
4. The sensitivity analyses in section 9.
5. The E3 bars in the warm regime, on standing text and on messages (section 3).
6. Regimes B and C, the cost decomposition, token classes, calls per task and cache hit rate.
7. For the paired pilot only, the A/A and LOSSY checks (section 6) and σ̂ for the sizing rule.

The verdict comes from steps 2 and 5. Steps 3, 4 and 6 are reported and can raise a flag, but they do not change the verdict.

## 9. Sensitivity analyses and other figures

- A CR2 cluster-robust CI over fixtures with Satterthwaite degrees of freedom.
- Leave one fixture out.
- Each fixture weighted equally.
- Excluding refusals, stops and parse failures (section 5).
- The discriminating subset, where English success is between 50% and 95%.
- English success rates, overall and by fixture, the effective n and the worst fixture.
- In v1.1, when a judge exists, the report adds code-graded tasks only, a mixed logistic model with a random intercept per task, and the red-team set on its own.

## 10. Stages and costs

The dollar figures are expected costs from the runner's plan for the current 155 tasks. The Haiku and Sonnet figures rest on the billed cost per trial of the first calibrate run (Actions run 50925025039), and Opus is assumed to cost 2 times Sonnet, the ratio of their prices. The high figure assumes thinking runs 1.4 times longer. The turn limits were raised after that run, so a trial that used to be cut off now costs more; the standing-text figures are rounded up for that. Every paid run needs the owner's go-ahead first (owner decision 3).

| Stage | Command | Tasks | Expected | High |
| --- | --- | --- | --- | --- |
| Smoke | `--stage smoke --models claude-haiku-5-5` | 10 | $0.02 | $0.02 |
| Calibrate, English only | `--stage calibrate --models claude-haiku-5-5,claude-sonnet-5-5` | 155 | $1.52 | $2.13 |
| Paired pilot, Haiku | `--stage paired-pilot --models claude-haiku-5-5 --arms english,laconic,aa,lossy` | 30 + 14 | $0.26 | $0.36 |
| Paired pilot, Sonnet | `--stage paired-pilot --models claude-sonnet-5-5 --arms english,laconic,lossy` | 30 + 14 | $2.42 | $3.39 |
| Paired pilot, Opus | `--stage paired-pilot --models claude-opus-5-5 --runs 1` | 30 | $1.00 | $1.40 |
| Full, Haiku | `--stage full --models claude-haiku-5-5` | 125 | $0.56 | $0.79 |
| Full, Sonnet | `--stage full --models claude-sonnet-5-5` | 125 | $6.95 | $9.74 |
| Full, Opus | `--stage full --models claude-opus-5-5 --confirm-opus` | 125 | $13.91 | $19.47 |

- "30 + 14" is the 30 pilot tasks and the 14 tasks outside them that run the English and LOSSY arms only (section 6).
- The pilot (smoke, calibrate and paired pilot) comes to about $5.20, or about $7.30 at the high figure. The first calibrate run was billed about $0.87 on top of that, so the pilot fits its $10 cap at both figures.
- The full run comes to about $21.40, or about $30.00 at the high figure, on 125 tasks. The design estimate for 150 tasks was $41 to $57. Its cap is $75.
- `--max-usd` caps one command, and the runner refuses more than $10 for a pilot stage or $75 for the full run. The caps are totals over several commands, so before each new command pass the dollars left of the $10 or the $75. A resume is different: its cap covers the whole result, the spend recorded in the result it resumes included, so pass the dollars left plus that spend. The runner prints that spend and what the command may still spend. Its cost gate prices only the trials left to run, not the finished trials the resume keeps. The models of one command run in parallel, and each call holds its worst-case cost against the cap until its usage comes back, so the parallel calls together cannot pass it.
- Run order is Haiku, then Sonnet, then Opus. The owner decides on Opus after seeing the Haiku and Sonnet results, and the runner refuses Opus in the full run without `--confirm-opus`.
- Calibrate runs the English arm only. Its results may change checks and task difficulty without anyone seeing a Laconic result. After the paired pilot, a task changes only for a bug fix that affects both arms equally.
- Smoke and calibrate may run on the draft task set. The paired pilot and the full run need the review record (owner decision 4). Smoke runs at most 10 tasks and 1 run per task per arm, also with `--only`, so it cannot stand in for a paired run on a draft.
- Exit codes: 0 when the run finished and every model has a pass (for smoke and calibrate, when the run finished), 1 when a model fails a bar or the run stopped early, 2 for a usage error, 3 when a gate refuses the run, and 4 when no model fails a bar but a model has no pass to act on. A model has no pass with an INCONCLUSIVE verdict, an E3 bar on messages that is not shown, an A/A CI that excludes 0, a LOSSY result other than FAIL, or a partial result.

## 11. Owner decisions

Decided by the owner on 2026-12-21:

1. **Margin and α.** The E2 margin is 2 points with one-sided α = 0.025, the lower bound of the two-sided 95% CI. PASS if L > −0.02, FAIL if U < −0.02, INCONCLUSIVE otherwise. Inconclusive is not a pass. No early stopping, and no change of margin after data is seen.
2. **E3 bars.** The bars are read from confidence intervals in the warm regime, where cache writes are repriced as reads. "Not shown" is accepted on standing text.
3. **Budget.** The pilot cap is $10 and the full cap is $75. The run order is Haiku, Sonnet, Opus, and the owner decides on Opus after the first two. Every paid run needs the owner's go-ahead.
4. **Review.** A person, the owner or a contributor, reviews every task and its checks before any paired run. They confirm that the expected behaviour follows from the English text alone. The runner refuses the paired pilot and the full run unless `tasks.json` has `meta.review` with `reviewer` and `date` (YYYY-MM-DD), its checksum is in `fixtures/SHA256SUMS`, and the checksums of `profiles.json` and `atoms.json` that it records match their lines in `fixtures/SHA256SUMS`. Smoke and English-only calibration may run on a draft.

Other decisions in this plan:

- P1 and P2 are out of scope for E2.
- E2 v1 is frozen on the current `pairs.json` checksum. That checksum moved on 2026-12-22, before any paired run, when the owner adopted the M3-a line as fixture M3.
- Effort is `medium` on all 3 models, set explicitly.
- The MVP is graded by code only. A judge for the free-text criteria of S1 and S2 comes in v1.1.

## 12. Expectations stated in advance

- On standing text (S1, S2, T1), the cost bar will most likely come out "not shown". The Laconic prefix is a few percent shorter, and that difference is small beside the spread of output and success.
- On messages (M1 to M5), the cost bar is borderline and depends on how much the receiver writes.
- E2 will likely show the losses E1 already found, such as the M3 actor and the M5 handoff. The M3 actor loss was found on the M3 text used before 2026-12-22. With the current text the E1 retest lost it in 2 of 15 expansions, so it is now less likely. The tasks tagged `e1-fragile` target them.
- Until a person reviews it, the task set is a draft, and nothing measured on it is a result.

## 13. Changes after the calibrate runs

The first calibrate run (2026-12-21, English arm only, 230 of 310 trials) is described in `evals/results/2026-12-21-e2-calibration.md`. These changes were made from its English results alone, before any Laconic result existed:

- `max_turns` is 16 for the tool-using tasks of profiles R and H with 1 user turn, and 24 for those with 2. The limits were 6 to 14.
- S1-a08, S1-a13 and M4-f01 changed because their check or question failed a correct answer. T1-a11 became the recall task T1-r11.
- `number_grounded` skips bracketed list markers such as "(1)".
- The runner charges cache reads at the cache read price. It had charged them at the full input price, which stopped the run at a recorded $2.90 when the bill was about $0.87.
- On 2026-12-22 fixture M3 took the M3-a line, `doing: I run evaluation, ~20 min left`. Only the Laconic arm of the M3 tasks changes. The reason is the E1 retest in `evals/results/2026-12-21-e1-m3-retest.md`; no E2 result was involved.
- The second calibrate run (2026-12-22, English arm only) passed 306 of 310 trials and is described in `evals/results/2026-12-22-e2-second-calibration.md`. After it, the approver in the 7 tasks for S1.14, S1.15 and S1.16 no longer grants permission, and the S2-a05 check accepts one more wording.
- On 2026-12-22 a model pre-review, blind to the Laconic texts, questioned 71 of the 155 tasks. 54 were changed from the English alone, 13 of them in their question or stubs, and 17 were kept. The list is in `meta.integration_changes` of `tasks.json`. A person still has to review the set.
