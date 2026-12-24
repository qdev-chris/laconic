# Plan: Laconic against brief English

Written on 2026-12-24, before any run. The owner approved the comparison, the 10-point rule and a $5 cap on that day.

## 1. The question

Laconic saves 26.5% of the tokens on Claude Haiku 5.5 and Claude Sonnet 5.5 against the original English of the 10 examples. No test has compared it with the simpler thing to do, which is to ask a model to write briefly. If brief English is about as short and keeps as much, nobody needs to learn a format.

## 2. The texts

The 10 texts are the English originals in `fixtures/pairs.json`. Each one is written 3 ways:

| Arm | How it is made |
| --- | --- |
| Brief English | The model rewrites the original. The style part of its instruction is "Brief, plain English." |
| Laconic, by the model | The same model rewrites the same original. The style part is the [writer card](../../cards/writer-card.md). |
| Laconic, by hand | The Laconic text in `fixtures/pairs.json`. It has been edited after 5 rounds of E1, so it is the best case for Laconic. |

The rest of the instruction is the same in both, word for word. It lists what must be kept, asks for as few words as possible, and says that these rules win over the style where the two disagree. The prompts are in `tools/eval-brief.js`.

## 3. What is measured

The models are Claude Haiku 5.5, Sonnet 5.5 and Opus 5.5. Each model writes each text 2 times in each of the 2 written arms.

- **Length.** Tokens of the text, counted by the token-counting endpoint for the model that wrote it. For each model: the mean over the 2 rewrites, summed over the 10 texts, against the sum of the originals. The headline is the mean of the 3 models.
- **Meaning.** Each rewrite, and the hand-made text once, goes through the E1 check. The same model expands the text into full English. Claude Opus 5.5 then looks for each content atom of `fixtures/atoms.json` in the expansion. The judge sees neither the text nor which arm it came from. The figure is the share of atoms present, pooled over the models.

Reported and not part of the rule: critical losses, changed strength (must, should, may), possible additions, and the output tokens each arm took to write, with thinking.

## 4. The rule

A Laconic arm **reaches the mark** when it is at least 10 points shorter than brief English and its share of atoms present is no more than 2 points below that of brief English. Points are shares of the original's tokens.

The first line that fits decides:

1. **CONTINUE:** Laconic by the model reaches the mark. Go on to the task test (E2).
2. **NOT COMPARABLE:** brief English kept over 2 points less than either Laconic arm. The lengths do not compare like with like, and the owner decides.
3. **SPLIT:** only Laconic by hand reaches the mark. The owner decides.
4. **STOP:** neither reaches the mark. Stop building the format and publish what was learned.

The owner approved "at least 10 points shorter with the same meaning, or stop". The 2-point margin and outcomes 2 and 3 are details added here. The margin is 2 points because 1 point is only 6 of the 672 judgments of an arm. A Laconic arm that is shorter and keeps less does not reach the mark, because a new format has to earn its place. A run that is cut short or has a failed cell gives no verdict.

## 5. Limits

- 10 texts is a small set, and Laconic was developed on them. That favors Laconic.
- The writer card repeats part of the shared list of what to keep, and brief English has no such repeat. It also asks for a message type and for marks such as `verified`, which add tokens.
- The writer card lacks rule A7 of the spec, on naming who does the work in progress. The hand-made M3 has it. The card is tested as it ships today, and the report lists every atom an arm lost.
- The rule is a decision rule on the estimates. It is not a significance test.
- A model wrote the atom lists and a model judges. No person has checked either.
- The check measures whether content survives. It does not measure whether agents work as well from the text.

## 6. Size and cost

120 rewrites, and 150 expansions and judgments. The expected cost is about $3.90, and the cap is $5. The cost of a rewrite is an estimate, because none has been measured.
