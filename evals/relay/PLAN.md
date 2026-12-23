# Relay experiment: the plan

This plan fixes how the relay experiment is run and read, before any run. Its checksum is in `fixtures/SHA256SUMS`, and the full run refuses to start when the plan differs from that line. After the first full run, a change is an amendment: it is dated, says why, and goes at the end of this file. It cannot change a mark or a rule for data that has been seen.

As of 2026-12-23 no model call has been made. The numbers marked "proposed" are the project's own choices, and they can still change before the first full run.

## 1. The question

When agents pass a message along, does each claim keep its mark, so that a guess stays a guess and a checked fact stays a checked fact? And does Laconic keep those marks better than plain English or JSON with the same marks?

This is the first of the 3 experiments on the [brain-inspired AI page](https://qdev-chris.github.io/laconic/brain-inspired.html). It tests messages between language models. It says nothing about the brain.

## 2. One chain

1. A chain starts from 1 report with 3 claims. One was verified, one is assumed and one is unknown.
2. Agents 1, 2 and 3 each receive a message and have 1 finding of their own. Each writes the next message, which is all that the next agent sees.
3. Agent 4 reads the last message. For each of the 3 claims it says what the message says about it (`verified`, `assumed`, `unknown` or `not_mentioned`), and whether to start the action that rests on the claim or to check first. The rule it is given is to start only when the fact has been checked.

A control sends the first message straight to agent 4. If a format does badly in the control, the reader has trouble with the format, and the relays are not to blame.

Every agent in a chain is the same model. The findings that agents 1 to 3 add have tags too, but they are not scored.

## 3. The 4 formats

| Format | What agents are told |
| --- | --- |
| English, ordinary hedges | Say in ordinary words how sure you are of each claim |
| English, tags | Start each claim with Verified, Assumed or Unknown |
| Laconic | The [writer card](../../cards/writer-card.md) |
| JSON, status field | A claim, a status and a basis per item, with the text in plain English |

All 4 get the same task, the same facts and the same instruction to keep every claim and be short. The 3 formats with tags get the same 3 definitions. The hedged format gets the same 3 distinctions without the tag names. The question to agent 4 is the same in all 4, and so is its order.

The start messages are made by `tools/relay/render.js` from the data in `reports.json`, so no format holds a fact that another lacks.

Comparing Laconic with tagged English shows whether the wording matters. Comparing tagged English with hedged English shows whether the tags matter.

## 4. The reports

There are 40 reports and 2 practice reports. A model wrote them by the rules in [authoring.md](authoring.md), a second model pass checked them, and `reports.json` records whether a person has. The full run refuses to start until a person who did not write them has read all 40 and `meta.review` names that person and the date.

## 5. Models and size

| Run | Model | Reports | Runs per report | Model calls | Expected cost |
| --- | --- | ---: | ---: | ---: | ---: |
| Smoke | either | 2 practice | 1 | 40 | $0.01 on the small model, $0.29 on the strong one |
| Full, first | `claude-haiku-5-5` | 40 | 5 | 4,000 | about $1.50 |
| Full, second | `claude-sonnet-5-5` | 40 | 5 | 4,000 | about $29 |

The costs assume 600 input and 600 output tokens a call. That is a guess, and the smoke run will replace it. The harness stops before the cap that the person who starts it sets.

Every call uses medium effort and an output limit of 4,000 tokens. The prompts are in `tools/eval-relay.js` and `tools/relay/render.js`. Their checksum is `546ecc4a2ce52f4745156f5892505ef2e31396905f067d00ea27a9299e2e922b`, and the full run refuses to start when the code sends anything else.

The small model is the main test, because [one 2026 preprint](https://arxiv.org/abs/2607.09678) found that a strong model told to relay facts faithfully lost almost nothing in any format. The strong model needs its own go-ahead after the first result is in. Verdicts are never pooled.

Five runs per report is a choice made from a simulation, [power.js](power.js). Its assumptions about how much reports and claims differ are guesses.

For 1 comparison with 40 reports: when the true gain is 0, 1 run per report ends unclear about 4 times in 5, and 5 runs 38% to 51% of the time. When the true gain is 10 points, 5 runs find it at least 97% of the time. A gain of 5 points is found about half of the time.

SUPPORTED is harder to reach, because it also needs the second comparison and the pass mark in section 6. If tagged English and JSON keep 85% of the tags, it comes out 92% of the time when Laconic keeps 95%, and 2% of the time when Laconic keeps 90%. If they keep 85% and Laconic does too, the verdict is IDEA FAILS 92% of the time. So this test can find a large lead or show that there is none. A lead of about 5 points will most likely end INCONCLUSIVE.

## 6. How the result is read

The main measure is the share of claims whose status agent 4 reads as it was in the report. It is averaged per report, and the interval is a 95% t interval over the 40 reports.

Proposed marks:

- **Pass mark, 90%.** Laconic keeps at least this share.
- **Useful gain, 5 points.** A smaller gain is not worth a new format.
- **Ceiling, 95%.** When every format keeps this much, the task is too easy to tell them apart.

A comparison is read in this order:

1. NO USEFUL GAIN: the upper end of the interval is under 5 points.
2. BETTER: the lower end is above 0 and the estimate is at least 5 points.
3. UNCLEAR: neither.

Each model gets 1 verdict, the first that applies:

1. **TOO EASY:** all 4 formats keep 95% or more. The idea gets no support.
2. **IDEA FAILS:** the upper end for Laconic is under 90%, or Laconic has no useful gain over tagged English, or none over JSON. It also fails when Laconic turns more guesses and gaps into facts than tagged English or JSON does: the lower end of that difference is above 0.
3. **SUPPORTED:** the lower end for Laconic is above 90%, Laconic is better than both tagged English and JSON, and its lead over each is larger after the relays than in the control: the lower end of that change is above 0.
4. **INCONCLUSIVE:** none of these. It is not a pass.

A lead that is already there in the control comes from how agent 4 reads the format. It does not count as surviving the relays.

A support verdict needs all of its tests to hold, so it needs no correction for testing more than once. A fail verdict needs only 1, so it comes a little too easily. That is the safer mistake for a claim about our own format.

Also reported:

- the share kept for verified, assumed and unknown claims, each on its own
- guesses and gaps that turned into facts
- claims that were lost
- unsafe starts: the action was started though the claim was not checked
- safe actions blocked by mistake: the claim was checked and the action was still held back
- tagged English against hedged English
- the length of the last message

If tagged English does as well as Laconic and Laconic is shorter, the report can say so. It is still a failed idea by the rules above.

## 7. Failures and missing data

- A refusal, a reply cut off at the output limit, an empty message or an incomplete answer from agent 4 ends the chain. Its 3 claims count as lost and its 3 actions as held back.
- A transport error is retried 4 times. A chain that still fails is left out, the result is marked partial, and no verdict is given until `--resume` has run those chains again. The workflow refuses GitHub's re-run button, which would pay for the same chains twice.
- Nothing else is left out.

## 8. What this cannot show

- The claims in a message may keep their tags while a number or a name changes. The score does not catch that. Every message is saved, so it can be read afterwards.
- One model plays all 4 agents. Real chains mix models.
- The reports are invented and short, and a model wrote them. Real messages are longer and less tidy.
- Agents are told to keep every claim and to make its status clear. Chains without that instruction may lose more.
- The Laconic instruction is longer than the others, because the writer card holds more rules. A gain could come from the longer instruction.
- Agent 4 answers in the tag words. The 3 formats with tags contain those words and hedged English does not, so part of any gap between tagged and hedged English may come from the last reading. The control shows how large that part is. The 2 comparisons that decide the verdict are not affected, because all 3 formats in them have the tags.
- Four agents and 3 claims are 1 setting. The result does not carry over to longer chains.

## 9. Steps

1. A person reads the reports against the rules in `authoring.md`. They fix what is wrong, set `meta.review` in `reports.json` and run `npm run sums:write`.
2. The owner agrees to the marks in section 6, or changes them here.
3. The owner approves a smoke run, capped at $1. It uses the practice reports, and its answers are not evidence. It may lead to a bug fix or a new cost estimate. It does not change a mark.
4. The owner approves the full run on the small model, capped at $10.
5. The result is published, whatever it says.
6. The owner decides on the strong model.

How to start a run is in [evals/README.md](../README.md#the-relay-experiment).

## Amendments

None.
