# Plan: the same result with less context

Written on 2026-12-24, before any run. The smoke run of stage 1 followed on the same day. The harness of stage 1 is `tools/eval-read.js`. Stage 2 has none yet. Numbers marked "proposed" are this project's choices, and they can change until the first paid run.

## 1. The question

A model's context window limits how much an agent can work with. Shorter wording gave little: asking for brief English saved 19.7% on this repo's 10 examples, and Laconic as the models write it saved 16.9% ([results](../README.md#laconic-against-brief-english)). This plan tests 2 larger changes.

1. **Images.** Can a Claude model read dense text drawn as an image as reliably as the text, in far fewer tokens?
2. **Notes and lookup.** Can an agent finish the same work from short notes about its history, if it can open the exact original when it needs it?

"Compress" here means tokens held in the context window. Cost is measured too, because the 2 can move in different directions (section 7).

## 2. What the idea takes from people

People do not have a fast channel for language. Speech carries about 39 bits a second across 17 languages, with a standard deviation of about 5 (Coupé and others, 2019). An estimate for human behavior as a whole is about 10 bits a second (Zheng and Meister, a perspective article). The listener's knowledge is a plausible reason that so little is enough. That last step is our inference.

| In people | What it suggests here | Evidence for a model |
| --- | --- | --- |
| Meaning is kept and exact wording is soon lost (Sachs, 1967) | Keep a gist in the window and the exact text in a file | ReadAgent, 2024: gists alone got 77.5% of answers right, against 85.8% with the full text. With 1 to 5 pages looked up it got 86.8%, with 66% fewer words in the prompt. On a weaker model, the full text won |
| Input is packed into chunks as it arrives (Christiansen and Chater, a disputed theory) | Write 1 note per episode of work | ReadAgent: breaks chosen by the model scored about 1 point above breaks at even lengths |
| Partners who share a history use shorter descriptions | Agree on names once and reuse them | Not tested here. The names would have to be loaded for each new agent |

We read ReadAgent in full. The other sources in this section were checked in search extracts only, because their sites are blocked from where this plan was written. Check them before quoting them elsewhere. Brain energy use says nothing about tokens, so this plan makes no claim about it.

A strong language model can store English in under 1 bit a character, and a token could in theory hold several times more than ordinary text puts in it. A user of a hosted model cannot use that room directly, because the model reads tokens and not a compressed bitstream. Images are the one denser input that the Claude API accepts.

## 3. What is known about text as images

- **Price.** An image costs `ceil(width / 28) × ceil(height / 28)` tokens, whatever it shows ([Claude vision docs](https://platform.claude.com/docs/en/build-with-claude/vision)). By that formula, 24,000 characters at 5×10 px each take about 1,900 tokens, against about 8,700 as text.
- **Reading depends on the model.** The [pxpipe](https://github.com/teamchong/pxpipe) project reports that Claude Opus 5.6 read 15 of 15 codes of 12 characters from images alone, Sonnet 5.6 read 9 of 15, and the 5.5 models 0 to 3 of 15. These are the author's own small tests, with no text control. In the same project, Opus 5.6 got 100 of 100 short arithmetic problems right both as text and as images, and its output did not grow.
- **An outside data set** ([TokenSave](https://github.com/johnisking/token-cost-by-language/tree/main/text-as-image)) has Opus 5.5 at 14 of 60 codes from images alone and 60 of 60 from text. It has no Opus 5.6.
- **Output can grow.** In the same data, Opus 5.5 wrote about 7 times more output tokens with images. That cut the saving in cost from 85% of the input to about 35% in total. The data does not say why.
- **Small images.** The Claude docs warn of mistakes below 200 px.

We found no test with a text control and enough items that shows whether a current Claude model reads exact codes in long, dense images reliably.

## 4. Stage 1: can the model read it?

**Texts.** 36 texts: 12 each of 600, 6,000 and 24,000 characters, which stand for a message, a report and a history. A script with a fixed seed builds them from word lists, as status reports, JSON logs and numbered instructions, 4 of each per length. No model writes them, so no model has seen them.

Every text holds 1 code and 1 number per 1,000 characters, and at least 3 of each. A code is 12 hexadecimal characters. A number has 4 to 6 digits.

**Questions.** 12 per text, asked in 1 call: 3 codes, 3 numbers, 3 facts with 4 choices each, and 3 things that the text never states. The model answers in JSON and is told to answer null when the text does not say. A reply that says so in words, such as "not stated", counts as null. Code scores every answer, so there is no judge. The unit in a question about something never stated is in the text, and the text gives that attribute for another unit.

**Arms**

| Arm | What the model gets |
| --- | --- |
| Text | The text |
| Small image | [Spleen](https://github.com/fcambus/spleen) 5×8 letters, with 2 px more between rows |
| Medium image | Spleen 6×12 letters, with 2 px more between rows |
| Small image and list | The small image, and the text's codes and numbers as text, in random order |
| Medium image and list | The same with the medium image |
| List only | The list without the image. It shows what can be guessed |

**Settings.** Claude Opus 5.6, Sonnet 5.6 and Haiku 5.5, all at effort medium. No tools, so the model cannot zoom in or read the source. Images are PNG, at least 224 px on each side and at most 1,568 × 728 px, placed before the questions, with `oversized_image` set to `error` so that nothing is shrunk unseen. The font files and their license are in `evals/context/fonts/`. Lines run on in an image, and `|` marks a line break, because short lines would leave most of the image empty. Every arm gets the same instructions, and the calls of all arms run in 1 random order.

**Failures.** A reply that is cut off, refused or malformed is asked for once more. If that fails too, the 12 answers count as blanks. The report counts such replies per arm, because a refusal is not a reading error. In the smoke run Opus 5.6 and Sonnet 5.6 each refused the longest list on its own, and no form that held the text or the images. An API failure is retried, and then the run is partial and can be resumed.

**The rule.** `rules.js` holds it as code. Each image setting is compared with the text arm of the same model:

1. Codes and numbers: at most 4 fewer right, of 216.
2. Facts: at most 4 fewer right, of 108.
3. Things never stated: at most 4 more answered as if they were stated, of 108.
4. At least 40% fewer input tokens over the 36 texts. This counts the text, images and list, and leaves out the instructions and questions, which are the same in every arm.

- **USABLE:** all 4 hold.
- **UNCLEAR:** 4 holds, and none of 1 to 3 is missed by more than double its mark. The owner decides whether to repeat with 36 new texts. An unclear setting does not stop the image idea.
- **NOT USABLE:** anything else.

If more than 1 setting is usable for a model, the one with the fewest input tokens goes to stage 2. If every setting is NOT USABLE for both Opus 5.6 and Sonnet 5.6, the image idea stops for this plan and the result is published, with Haiku 5.5 if it did better.

Cost does not decide here, because 1 question call per text is the worst case for images. The report gives it, with output tokens per arm, results per length, and wrong answers and blanks apart.

In a simulation with independent answers, a setting that reads as well as text comes out USABLE 91% of the time. One that is truly 5 points worse on codes and numbers does so 4% of the time. Real errors cluster in a text, so real results will vary more. This is a screen and not a proof.

## 5. Stage 2: can the agent do the same work?

**Tasks.** 20 long jobs. Each has a history of 12 episodes and about 180,000 characters, built by the same kind of script, and then 6 follow-up questions in 1 conversation. For each job, 2 questions need only the gist, 2 need an exact value, 1 depends on a rule set in an early episode, and 1 needs 2 episodes together. Code scores every answer. The order of the 6 questions rotates across the jobs, and a job has the same order in every arm.

**Arms**

| Arm | What stays in the window |
| --- | --- |
| Full history | Everything, as text |
| Built-in compaction | What the Claude API's on-demand compaction keeps, with its default instructions |
| Notes | 1 note per episode, written by the same model, at most 3,000 tokens in all |
| Notes and lookup | The very same notes, and a tool that opens the exact text of an episode |
| Image archive | The history in the setting that stage 1 chose, with its text list of exact strings if that setting has one |

The 2 notes arms differ only in the tool, so a gap between them is due to lookup. Built-in compaction and plain notes are the simple things that people already have. The brief English test showed why a new method has to beat those.

**Settings**

- Claude Opus 5.6 and Sonnet 5.6, at effort medium, with prompt caching on in every arm.
- Compaction uses the beta header `compact-2026-09-04` and `max_tokens` 16,000, because the [Claude docs](https://platform.claude.com/docs/en/build-with-claude/compaction-on-demand) say that Opus 5.6 needs at least that. Its usage is read from `usage.iterations`. If no summary comes back it is tried once more, and then the cell has failed.
- An opened episode stays in the conversation. At most 6 can be opened per job.
- The image archive runs only on a model with a usable setting. Before it runs, the token-counting endpoint has to show that it can save 40%.

**Measures.** The share of answers that are right. The tokens held, which is the mean input of the 6 calls that give a final answer, cached tokens included. The largest input of any call. The cost per right answer, where each arm carries the full cost of making its own short form.

**The rule.** `rules.js` holds it as code. It gives a verdict for each model, on 120 answers per arm. An arm is **good enough** when it has at most 4 fewer right answers than the full history and at least 40% fewer tokens held. The first line that fits decides:

1. **CONTINUE:** notes and lookup, or the image archive, is good enough. If compaction or plain notes is good enough too, it also has at least 6 more right answers than the better of those. Build it as a small open tool, and test it on real agent work next.
2. **USE WHAT EXISTS:** compaction or plain notes is good enough. Publish that and build nothing.
3. **STOP:** nothing is good enough. Publish the result.

A run that is cut short or has a failed cell gives no verdict. The report gives a 95% interval for each difference, from resampling whole jobs.

What the rule does in a simulation with independent answers:

| True share right: full, compaction, notes, notes and lookup | CONTINUE | USE WHAT EXISTS | STOP |
| --- | ---: | ---: | ---: |
| 95%, 95%, 75%, 95% | 9% | 89% | 2% |
| 95%, 91%, 75%, 95% | 55% | 38% | 7% |
| 95%, 85%, 75%, 95% | 89% | 2% | 9% |
| 95%, 75%, 70%, 85% | 5% | 0% | 95% |

So it separates clear cases, and a gap of 4 points between lookup and compaction is close to a coin toss.

## 6. Order of work, size and cost

`node evals/context/cost.js` prints the figures for stages 1 and 2 and holds every assumption behind them. `node evals/context/rules.js` runs the simulations.

| Step | Work | Expected | Cap (proposed) |
| --- | --- | ---: | ---: |
| 1 | Build the text generator, the image renderer, the scorer and their tests | $0 | |
| 2 | A person reads 6 of the 36 texts with their questions. `review.json` records it, and the full run is refused without it | $0 | |
| 3 | Smoke run of stage 1 on 3 practice texts, to replace the guesses in `cost.js` | done, $0.39 | $2 |
| 4 | Stage 1: 648 calls | about $5 | $18 |
| 5 | Build stage 2, only after stage 1 is read | $0 | |
| 6 | A person reads 3 of the 20 jobs with their questions | $0 | |
| 7 | Smoke run of stage 2 on 2 practice jobs | about $6 | $8 |
| 8 | Stage 2: 20 jobs | about $62 | $80 |

Each paid step needs the owner's go-ahead. The largest guess is how much the models write when they read images. The [smoke run](../results/2026-12-24-210334Z-read-smoke.md) measured that for stage 1. The 2 larger models wrote 200 to 540 tokens per call, and Haiku 5.5 up to 2,300. It gives no verdict, and none of the marks changed after it.

## 7. Room and cost are different goals

A cached token still fills the window, but on Opus 5.6 and Sonnet 5.6 it costs 5% of the normal input price to read again. By `cost.js`, holding a 60,000-token history for 1 more call on Opus 5.6 costs about 1.2 cents. Making a 3,000-token summary of it costs about 30 cents from a cold start. So short notes free the window at once and may save no money on a short job. That is why the rule in section 5 is about room and right answers, and cost is reported next to it.

## 8. Limits

- The texts and jobs are made by a script. They are cleaner than real agent histories.
- The result holds for the models and the image settings tested. Reading small text changes from one model release to the next.
- The tool that opens an episode knows where each one is. A real agent also has to choose what to store.
- Nothing here changes how a model works inside. Research on that, such as sharing a model's internal state between agents, needs control of the model, and the Claude API does not give it.

## 9. Decisions for the owner

1. **The goal.** Proposed: tokens held in the window first, and cost second.
2. **The marks.** Proposed: the numbers in `rules.js`.
3. **Who reads the samples** in steps 2 and 6. It takes no code. The person should not be the one who wrote the generator.
