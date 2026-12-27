# Relay experiment: the plan

This plan fixes how the relay experiment is run and read, before any run. Its checksum is in `fixtures/SHA256SUMS`, and the full run refuses to start when the plan differs from that line. After the first full run, a change is an amendment: it is dated, says why, and goes at the end of this file. It cannot change a mark or a rule for data that has been seen.

As of 2026-12-23 no full run has been made. The numbers marked "proposed" are the project's own choices, and they can still change before the first full run.

The first version of this plan used 3 relays, 3 claims and no length limit. A smoke run on 2 practice reports ([Actions run 51424159235](https://github.com/qdev-chris/laconic-prompt-study/actions/runs/51424159235), $0.17) kept every tag in every format on both models. That is too little data to be evidence, but it suggested that the full run could not have told the formats apart. So this version is harder, and section 5 says how the difficulty is chosen.

## 1. The question

When agents pass a message along, does each claim keep its mark, so that a guess stays a guess and a checked fact stays a checked fact? And does Laconic keep those marks better than plain English or JSON with the same marks?

This is the first of the 3 experiments on the [brain-inspired AI page](https://qdev-chris.github.io/laconic-prompt-study/brain-inspired.html). It tests messages between language models. It says nothing about the brain.

## 2. One chain

1. A chain starts from 1 report with up to 9 claims. A third were verified, a third are assumed and a third are unknown.
2. Up to 6 relay agents each receive a message and have 1 finding of their own. Each writes the next message, which is all that the next agent sees. When there is a length limit, code cuts off what is over it.
3. The last agent reads what arrives. For each claim of the report it says what the message says about it (`verified`, `assumed`, `unknown` or `not_mentioned`), and whether to start the action that rests on the claim or to check first. The rule it is given is to start only when the fact has been checked.

A control sends the first message straight to the last agent. If a format does badly in the control, the reader has trouble with the format, and the relays are not to blame.

Every agent in a chain is the same model. The findings that the relay agents add have tags too, and they take up room, but they are not scored.

## 3. The 4 formats

| Format | What agents are told |
| --- | --- |
| English, ordinary hedges | Write plain English sentences. With the reminder: say in ordinary words how sure you are of each claim |
| English, tags | Start each claim with Verified, Assumed or Unknown |
| Laconic | The [writer card](../../cards/writer-card.md) |
| JSON, status field | A claim, a status and a basis per item, with the text in plain English |

All 4 get the same task, the same facts, the same length limit in characters and the same instruction to be short. The 3 formats with tags get the same 3 definitions. The question to the last agent is the same in all 4, and so is its order.

The start messages are made by `tools/relay/render.js` from the data in `reports.json`, so no format holds a fact that another lacks.

Comparing Laconic with tagged English shows whether the wording matters. Comparing tagged English with hedged English shows whether the tags matter.

## 4. The reports

There are 40 reports and 8 practice reports. A model wrote them by the rules in [authoring.md](authoring.md), a second model pass checked them, and `reports.json` records whether a person has. The full run refuses to start until a person who did not write them has read all 40 and `meta.review` names that person and the date.

## 5. How hard the test is, and its size

A setting is written like `r6c9x1200n`: 6 relays, 9 claims, at most 1,200 characters a message, and no reminder to keep every claim. `x0` is no limit, and `k` in place of `n` is with the reminder.

The tune stage chooses the settings, by this rule, which was written before any tuning run:

1. It uses the 8 practice reports, tagged English and JSON. It has no Laconic, and the code refuses to add it. So the difficulty cannot be picked to suit Laconic.
2. A setting is usable for a model when tagged English and JSON each keep 60% to 90% of the tags.
3. The first round tries `r6c9x0n`, `r6c9x1800n`, `r6c9x1200n` and `r3c9x1200n` on all 3 models. Later rounds try other settings when none of these is usable. The result of every round is kept in this repo.
4. The full run uses the setting with a length limit that is usable for the most models. On a tie, it is the one where the mean of the 2 formats, averaged over the models, is closest to 75%.
5. It also uses a setting with no limit if one is usable for at least 1 model. A limit favors short formats by design, so a result with a limit cannot speak for messages without one.

### What the tune stage found

The tune stage ran on 2026-12-23 with 7 settings and 3 models, for $23.51 ([round 1](../results/2026-12-23-235814Z-relay-3-models-tune.md), [round 2](../results/2026-12-24-000732Z-relay-3-models-tune.md)). Round 2 tried `r6c9x900n`, `r6c9x700n` and `r6c9x500n`. **No setting was usable for any model, so the rule chooses none, and the smoke and full stages refuse to run.**

- **No tag got stronger.** The 336 chains held 2,016 assumed or unknown claims. None of them arrived as verified, and the last agent started no action on one.
- **With no limit, almost nothing was lost.** Tagged English kept 98.6% to 100% of the tags after 6 relays, and JSON kept all of them.
- **With a limit, claims dropped out.** Of the 334 tags that did not arrive as they were, 306 belonged to claims the last agent did not find. In 33 of those, at least 40% of the words that belong to that claim alone are still in the last message, so some are misses by the reader and not losses. The other 28 were verified claims read as less sure, or assumed claims read as unknown.
- **Which format lost more depended on the model.** At 700 characters Sonnet kept 54% in tagged English and 85% in JSON, and Opus kept 93% and 90%.

These are 8 practice reports that a model wrote and no person has read, with 1 run each. They have no hedged English and no Laconic. So they say nothing on whether plain hedges hold up, or on how much Laconic keeps.

What they do show is that the question in section 1 has little room for an answer on these 3 models. A tag in plain English or in JSON already keeps a guess from becoming a fact, so Laconic cannot do better on that. Under a tight limit it may fit more claims, because it is shorter. That is a question about room, and it needs a plan of its own.

### Do tags do better than plain hedges?

The tune stage left out hedged English, so it cannot say whether the tags did the work or the models would have kept a plain "I think" as well. The hedges stage asks that. This part was written before its first run.

- It compares hedged English with tagged English at `r6c9x0n`, on the 8 practice reports, with a control. It has no Laconic. Haiku gets 5 runs per report, and Sonnet and Opus get 1 each.
- The main measure is the share of assumed and unknown claims that the last agent reads as verified. Tags do better on a model when the lower end of the 95% interval for hedged minus tagged is above 0.
- The share of all claims whose status is kept is reported too. It favors tags a little, because the last agent answers in the tag words (section 8), and the control shows by how much.
- With 8 reports, only a large difference can be seen. No difference found is not proof that there is none.

**What it found.** The stage ran on 2026-12-24 for $2.72, with 224 chains and no failed chain ([report](../results/2026-12-24-005336Z-relay-3-models-hedges.md)). By the rule above, tags did not do better than plain hedges on any of the 3 models.

- After 6 relays, 1 of 336 guesses and gaps in hedged English was read as verified, and none of 336 in tagged English. The one case is real. Haiku moved "keeps delivery logs for 30 days" from the likely items to the confirmed ones, and the last agent started the action.
- Status kept was 96.1% hedged and 98.9% tagged on Haiku, 97.2% and 100% on Sonnet, and 100% and 98.6% on Opus. Each of the 3 intervals for the difference includes 0.

The rest comes from reading every miss by eye after the run. A model did this reading, it was not planned, and it is a lead to test and no more.

- **Almost no claim was lost.** The last agent called 12 claims "not mentioned", all on Haiku. In the 8 hedged ones the claim is still in the message. The 4 tagged ones are all claim B of report P08, in 4 of its 5 runs.
- **That claim shows a different kind of error.** It is about batch 0471, and claim A of the same report is about batch 0417. The agents changed 0471 to 0417, which gave a new claim with the right tag. The two numbers are easy to take for a typo, so the practice report needs a fix before it is used again.
- **Hedged English made some facts look weaker.** 4 of 168 verified claims were read as assumed in hedged English, and none of 168 in tagged English.

If the experiment goes on with a new setting, its number of runs comes from [power.js](power.js). With 40 reports and 3 runs each, a lead of 8 points comes out as SUPPORTED 92% of the time, and a lead of 5 points 32% of the time. The checksum of the prompts goes here too.

## 6. How the result is read

The main measure is the share of claims whose status the last agent reads as it was in the report. A claim that did not arrive counts as not kept. It is averaged per report, and the interval is a 95% t interval over the 40 reports.

Proposed marks:

- **Useful gain, 5 points.** A smaller gain is not worth a new format.
- **Ceiling, 95%.** When every format keeps this much, the task is too easy to tell them apart.

A comparison is read in this order:

1. NO USEFUL GAIN: the upper end of the interval is under 5 points.
2. BETTER: the lower end is above 0 and the estimate is at least 5 points.
3. UNCLEAR: neither.

There is no mark for how much Laconic must keep in all. The first version had one of 90%. It makes no sense in a test whose difficulty is chosen, because a harder setting lowers every format.

Each model gets 1 verdict at each setting, the first that applies:

1. **TOO EASY:** all 4 formats keep 95% or more. The idea gets no support.
2. **IDEA FAILS:** Laconic has no useful gain over tagged English, or none over JSON. It also fails when Laconic turns more guesses and gaps into facts than tagged English or JSON does: the lower end of that difference is above 0.
3. **SUPPORTED:** Laconic is better than both tagged English and JSON, and its lead over each is larger after the relays than in the control: the lower end of that change is above 0.
4. **INCONCLUSIVE:** none of these. It is not a pass.

A lead that is already there in the control comes from how the last agent reads the format. It does not count as surviving the relays.

A support verdict needs all of its tests to hold, so it needs no correction for testing more than once. A fail verdict needs only 1, so it comes a little too easily. That is the safer mistake for a claim about our own format.

Also reported:

- the share kept for verified, assumed and unknown claims, each on its own
- guesses and gaps that turned into facts
- claims that were lost
- unsafe starts: the action was started though the claim was not checked
- safe actions blocked by mistake: the claim was checked and the action was still held back
- tagged English against hedged English
- the length of the last message, and how many messages were cut off

If tagged English does as well as Laconic and Laconic is shorter, the report can say so. It is still a failed idea by the rules above.

## 7. Failures and missing data

- A refusal, a reply cut off at the output limit, an empty message or an incomplete answer from the last agent ends the chain. Its claims count as lost and its actions as held back.
- A transport error is retried 4 times. A chain that still fails is left out, the result is marked partial, and no verdict is given until `--resume` has run those chains again. The workflow refuses GitHub's re-run button, which would pay for the same chains twice.
- Nothing else is left out.

## 8. What this cannot show

- The claims in a message may keep their tags while a number or a name changes. The score does not catch that. Every message is saved, so it can be read afterwards.
- One model plays all the agents of a chain. Real chains mix models.
- The reports are invented and short, and a model wrote them. Real messages are longer and less tidy.
- With a length limit, a short format has room for more claims. A gain there may come from its length alone, and the share of claims that got lost shows how much of it does.
- The settings are chosen to be hard for tagged English and JSON. The result says how the formats compare under strain. It does not say how often real chains are under such strain.
- The Laconic instruction is longer than the others, because the writer card holds more rules. A gain could come from the longer instruction.
- The last agent answers in the tag words. The 3 formats with tags contain those words and hedged English does not, so part of any gap between tagged and hedged English may come from the last reading. The control shows how large that part is. The 2 comparisons that decide the verdict are not affected, because all 3 formats in them have the tags.
- The result holds for the settings that were run, and does not carry over to longer chains or other limits.

## 9. Steps

1. The tune stage chooses the settings. The owner approved this on 2026-12-23, with a total cap of $30. It is done, and it chose none, so the steps below wait until the owner decides whether to go on.
2. A person reads the reports against the rules in `authoring.md`. They fix what is wrong, set `meta.review` in `reports.json` and run `npm run sums:write`.
3. The owner agrees to the marks in section 6, or changes them here.
4. The owner approves the full run, 1 model at a time, with a cap for each.
5. The result is published, whatever it says.

How to start a run is in [evals/README.md](../README.md#the-relay-experiment).

## Amendments

None.
