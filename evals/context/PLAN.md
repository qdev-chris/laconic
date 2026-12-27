# Plan: the same result with less context

Written on 2026-12-24, before any run. The smoke run of stage 1 followed on the same day. Stage 1 was extended on 2026-12-26, before any full run: see "Changes before the full run" in section 4. The full stage ran on 2026-12-26, and section 10 has its result. The harness of stage 1 is `tools/eval-read.js`. The harness of stage 2 is `tools/eval-jobs.js`. It was built on 2026-12-26 and has not run. The owner approved 6 changes to it on the same day: see section 11. Numbers marked "proposed" are this project's choices, and they can change until the first paid run.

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

### Changes before the full run (2026-12-26)

These changes were made after the smoke run of 2026-12-24 had been seen, and before any full run and any review of the sample. The smoke run gave no verdict and none of its numbers decided a change.

**What did not change.** Every mark of the rule below. The 36 made-up texts, their images and lists. The 12 questions of each made-up text, word for word and in the same order. `tools/eval-read.test.js` compares all of this with checksums recorded before the change. The practice texts and the smoke stage are byte-identical, so the stored smoke result still matches them. One thing in the instructions for a made-up text did change: they now say "15 questions" where they said "12 questions".

**Why.** The 36 texts are template sentences, and each of their questions looks up 1 value. A reader of the result would ask 2 things: does it hold for real files, and does it hold for questions that need more than 1 line of the text?

**1. Worked questions.** Each made-up text gets 3 more questions, asked after its 12, so 108 in all:

- a count: for how many units the text gives a certain state, region, priority or team;
- a highest or lowest: which unit has the highest or lowest row count, timeout or size;
- a value found in 2 steps: an attribute of the unit that has a certain code. The code is written in the question, and it is never one that another question asks for. The 12 texts of 600 characters have no code to spare, so there the first step finds the unit with the highest or lowest number.

Each key is worked out from the facts that the text was built from, and a test works it out again from the sentences of the text.

Some worked questions are easier than the rest, because a short text has few units. In 4 of the 12 texts of 600 characters only 1 unit has the attribute of the highest-or-lowest question, so 1 line answers it, and in 4 of them the 2-step question starts from such a line. The count is 1 in 15 of the 36 texts. The report gives worked answers by length, so the texts of 600 characters can be read apart.

**2. Real files.** 12 texts cut from frozen copies of files of this repo, in [`corpus/`](corpus/README.md): prose, source code, a package lock file and the commit log. Each kind has 2 texts of about 6,000 characters and 1 of about 24,000. A text is 1 run of whole lines of 1 file. The commit log has 66 commits and about 16,800 characters. With its tabs drawn as 4 spaces and 20 planted commits, its long text is the whole log and has about 21,000 characters.

A script plants about 1 fresh value per 1,000 characters in a line that fits the kind: a sentence, a constant with a comment, a JSON field or a commit. A planted constant has a name that says nothing, such as `ADDED_3`. Its unit and its attribute are in the comment only, so the list below cannot link a value to its unit. Half are codes and half are numbers, and no planted value occurs in any other text or in the files. Each real text has 12 questions: 3 planted codes, 3 planted numbers, 3 lookups in the real content, and 3 things that the text never states. A lookup asks for a value that stands beside a label which occurs once in the text: the commit id of a subject, the version of a package, what a constant is set to, the number of a heading or the address of a link. A name that the file declares more than once, in any way, is not asked for. A lookup that the question gives away is not asked either: a link whose text is its address, or a constant set to `[]`.

The forms of a real text are what a user would have:

- **Text:** the text itself.
- **Images:** the pages of `tools/context/page.js`. It keeps 1 line of the file in 1 row where the place of a character carries meaning, as in code and tables, and lets the lines run on elsewhere. A note of 2 or 3 sentences before the images explains its marks, in the same place in every image form.
- **List:** the exact strings that `tools/context/exact.js` finds in the file by patterns, in the order they appear, cut to a token budget (point 8). It is not the answer key. It holds 113 of the 138 planted values of these 12 texts. Of the 72 codes and numbers that the questions ask for, 56 are in the list that is sent and 16 are not (1 in R02, 5 in R10, 6 in R11, 4 in R12). Of the 36 lookup answers, 4 are in the list. So a form with a list reads some values with the list and some without it. Each question records which, and the report counts the 2 cases apart for every form.

**Scoring of the real texts.** A copied value is compared without capitals and spaces, and with or without a `;` at its end. The quote marks of an expression count as the file has them. In every kind of question, a reply that says in words that the material gives no answer, or that it cannot be read, counts as null. The list check of the report runs against every exact string that the script finds in the file, which is what `verifyAnswer` of `tools/context/pack.js` checks against. The report also says how many right answers a check against only the list that is sent would flag.

**3. The rule.** Worked answers get a mark on the same footing as facts: at most 4 fewer right, of 108. The real files are a set of their own, with the same marks scaled to its 72 codes and numbers, 36 lookups and 36 things never stated. That share is 1 for each, and a mark of 1 proved too easy to miss by chance (see point 4). So each mark of the real set is 3: at most 3 fewer right of 72, at most 3 fewer of 36, at most 3 more invented of 36, and at least 40% fewer input tokens over the 12 files. This mark is proposed. It was applied on 2026-12-26, before any full run, and the owner can overturn it before the run. In `rules.js` it is a floor: no mark of any set is under 3. Each set gets its own verdict by the rule below. A setting is USABLE only when it is USABLE on both sets, and UNCLEAR when neither set says NOT USABLE.

**4. What the rule now does.** In the simulation of `rules.js`, with independent answers, a setting comes out USABLE this often:

| Reader | Rule as first written | Made-up set | Real set | Both sets |
| --- | ---: | ---: | ---: | ---: |
| Reads images as well as text | 91% | 89% | 98% | 86% |
| 5 points worse on codes and numbers | 4% | 4% | 49% | 2% |

The mark of 3 for the real set came from this simulation. With a mark of 1 for each kind, the equally good reader passed both sets 60% of the time, against 91% under the rule as first written, because a mark of 1 in 36 answers is easy to miss by chance. The reader that is 5 points worse passed 0% of the time. With a mark of 2 the 2 figures were 80% and 1%. With the applied mark of 3, the equally good reader passes 86% of the time and the reader that is 5 points worse passes 2% of the time. A reader that is 10 points worse passes both sets 0% of the time.

The real set alone is now a weak test: it passes the reader that is 5 points worse 49% of the time, and the reader that is 10 points worse 8% of the time. The made-up set carries most of the weight against a poor reader, and the real set mainly catches a large gap on real files.

**5. Size and cost.** The full stage now makes 864 calls: 48 texts, 6 forms, 3 models. The dry run expects about $7.39, and `cost.js` about $7.48, against about $5 before. The dry run prices the pages and lists as built, and `cost.js` prices them by its formula, so the 2 differ a little. The cap stays $18. If the image forms made the models write 5 times as much, `cost.js` expects about $16.32.

**6. The saving against ordinary English.** The made-up texts are full of codes, which take more tokens than prose. In the smoke run the 3 practice texts had 30,530 characters and took 11,439 tokens as text, which is 2.67 characters a token. The small images took 2,130 tokens: 1 - 2,130 / 11,439 = 81% fewer. Ordinary English prose has about 3.4 characters a token on this repo's 10 examples. The same 30,530 characters as prose would be 30,530 / 3.4 = 8,979 tokens, and 1 - 2,130 / 8,979 = 76% fewer. For the medium images the 2 figures are 69% and 61%. Both figures follow the pricing formula of section 3.

**7. What to expect on the real files.** These counts are from the built texts of 2026-12-26, after the 2 changes of point 8, with no model call. By the estimate of 2.75 characters a token, the 12 real texts are about 50,773 tokens as text, 12,626 as small images (75% fewer) and 20,856 as medium images (59% fewer). Their lists hold 314 of the 1,371 exact strings found, about 2,483 tokens, so the small image with the list saves about 70% and the medium image with the list about 54%. The images cost about 1.13 times (small) and 1.19 times (medium) what the formula of `cost.js` gives for lines that run on, because a source file keeps 1 line a row and such a page is less full. Per text, the medium image saves 34% to 42% of a source file, and the medium image with the list 26% to 34%. Every other form of every text saves 50% or more. The real token counts will differ, and code and JSON take more tokens than this estimate. So over the 12 files every image form should pass the mark of 40%, and a source file on its own may miss it at medium size.

**8. Layout and list of the real files, changed after a first count.** A first count showed that real documents mostly miss the mark of 40%, for 2 reasons. Both were changed on 2026-12-26, before any full run.

- **A mixed layout.** A page with 1 source line per row costs 2 to 3 times a page whose lines run on, and 1 table or code fence was enough to draw a whole markdown file that way. Now the prose of a document runs on, and only code blocks, tables and indented code keep 1 source line per row. A whole source file keeps 1 line per row. Structured data and logs run on.
- **A list with a budget.** An unlimited list cost about as much as the images saved. The list sent with a real document is now limited to a token budget of 20% of the document's small-image tokens, and at least 40 tokens. It is filled first with the strings that have no redundancy: codes, hashes and long numbers. A model cannot guess such a string from the words around it, so a misread one is the most costly.

Both were chosen from offline token counts, before any model saw them. No reading result decided them. The test will show whether models read the mixed pages, and whether the shorter list still catches the strings that the images lose. Before these 2 changes the 12 real texts took about 19,200 tokens as small images (62% fewer than text) and 31,700 as medium images (37% fewer), and their lists held 1,325 strings, about 13,900 tokens, with every planted value among them. Points 2 and 7 give the counts after the changes. `tools/context-plan.test.js` compares them, and the cost figures of point 5, with what the code builds and prints, so they cannot go stale unseen.

**9. The check by a person.** The page now shows 4 made-up texts and 2 real files with 5 questions each, 30 checks in about 10 minutes. The person can decide at any time, and the page records how many questions were checked.

**10. Added limits.**

- One font family, Spleen, at 2 sizes.
- English text that is mostly ASCII. A character that the font lacks is drawn as its code point, which costs 6 or more characters.
- 1 trial for each model, text and form. A second trial could differ.
- The price of an image comes from a published formula, which may change.
- The real files are from a public repo, so a model may know them. The text form is the control for that: what a model remembers helps it in every form alike.
- The real set has 12 texts, 3 of a kind, and 2 kinds take their 3 texts from 1 file. It can show a large gap and little more.

The rest of this section is the plan as first written. It describes the made-up set.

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

In a simulation with independent answers, a setting that reads as well as text comes out USABLE 91% of the time by the rule as first written. One that is truly 5 points worse on codes and numbers does so 4% of the time. The table at the top of this section gives the same for the rule with worked answers and real files. Real errors cluster in a text, so real results will vary more. This is a screen and no proof.

## 5. Stage 2: can the agent do the same work?

**Tasks.** 20 long jobs. Each has a history of 12 episodes and about 180,000 characters, built by the same kind of script, and then 6 follow-up questions in 1 conversation. For each job, 2 questions need only the gist, 2 need an exact value, 1 depends on a rule set in an early episode, and 1 needs 2 episodes together. So 40 of the 120 answers of an arm need an exact value. Code scores every answer. The order of the 6 questions rotates across the jobs, and a job has the same order in every arm.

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
- Compaction uses the beta header `compact-2026-09-04` and `max_tokens` 16,000, because the [Claude docs](https://platform.claude.com/docs/en/build-with-claude/compaction-on-demand) say that Opus 5.6 needs at least that. Its usage is read from `usage.iterations`. If no summary comes back it is tried once more, with `max_tokens` 20,000 when the first one was cut off at 16,000. If that fails too, the cell has failed.
- An opened episode stays in the conversation. At most 6 can be opened per job.
- The image archive runs only on a model with a usable setting. Before it runs, the token-counting endpoint has to show that it can save 40%.

**Measures.** The share of answers that are right. The tokens held, which is the mean input of the 6 calls that give a final answer, cached tokens included. The largest input of any call. The cost per right answer, where each arm carries the full cost of making its own short form.

**Failures.** An unusable answer is asked for once more, and then it counts as not right. A summary or a set of notes that fails blocks the verdict until a resume. If it fails again on the resume, its questions count as not right, and it blocks no more. This is for a model that gives no usable summary or note, because the reply is refused, cut off or malformed. An outage of the API is no such failure, and it is never scored as a wrong answer.

**The rule.** `rules.js` holds it as code. It gives a verdict for each model, on 120 answers per arm. A run that is cut short or has a failed or missing cell gives no verdict. An arm is **good enough** when it has at most 4 fewer right answers than the full history and at least 40% fewer tokens held. The first line that fits decides:

1. **NO VERDICT:** the full history has fewer than 96 of 120 right. The rule compares each arm with it, so it would say little.
2. **TOO EASY:** every arm that ran has at least 114 of 120 right, so this set does not separate them. Publish the result and build nothing from it.
3. **CONTINUE:** notes and lookup, or the image archive, is good enough. If compaction or plain notes is good enough too, it also has at least 6 more right answers than the better of those. Build it as a small open tool, and test it on real agent work next.
4. **USE WHAT EXISTS:** compaction or plain notes is good enough. Publish that and build nothing.
5. **STOP:** nothing is good enough. Publish the result.

**A close result.** When a verdict hangs on 2 answers or fewer, the report says so and says to run that model a second time before acting on it. The budget of that repeat is asked for separately, and nothing repeats on its own. An outcome is close when some change of at most 2 answers, in total over the arms of that model, gives another outcome. The tokens held are not varied. This looks at the outcome only, and not at which arm brings it. Act on a close result only if the first run and its repeat give the same verdict. Otherwise the result is unclear, and no third run is asked for. This rule is a choice that this project made while it built the test, before any run.

The report gives a 95% interval for each difference, from resampling whole jobs.

What the rule does in a simulation with independent answers:

| True share right: full, compaction, notes, notes and lookup | NO VERDICT | TOO EASY | CONTINUE | USE WHAT EXISTS | STOP | Close |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 95%, 95%, 75%, 95% | 0% | 0% | 9% | 89% | 2% | 26% |
| 95%, 91%, 75%, 95% | 0% | 0% | 55% | 38% | 7% | 51% |
| 95%, 85%, 75%, 95% | 0% | 0% | 89% | 2% | 9% | 26% |
| 95%, 75%, 70%, 85% | 0% | 0% | 5% | 0% | 95% | 10% |
| 80%, 80%, 60%, 80% | 44% | 0% | 13% | 32% | 11% | 50% |
| 70%, 70%, 50%, 70% | 99% | 0% | 0% | 0% | 1% | 2% |
| 97%, 97%, 97%, 97% | 0% | 75% | 0% | 24% | 0% | 70% |
| 99%, 99%, 99%, 99% | 0% | 100% | 0% | 0% | 0% | 3% |

So it separates clear cases, and a gap of 4 points between lookup and compaction is close to a coin toss. The last column is the share of results that hang on 2 answers or fewer. Such results will be common, so a repeat of at least 1 model may well be needed. The floor is a mark on the count and not on the true share: a full history that is truly at 80% falls under it more than 4 times in 10.

## 6. Order of work, size and cost

`node evals/context/cost.js` prints the figures for stages 1 and 2 and holds every assumption behind them. `node evals/context/rules.js` runs the simulations.

| Step | Work | Expected | Cap (proposed) |
| --- | --- | ---: | ---: |
| 1 | Build the text generator, the image renderer, the scorer and their tests | $0 | |
| 2 | A person checks 30 questions of 4 made-up texts and 2 real files. `review.json` records it, and the full run is refused without it | $0 | |
| 3 | Smoke run of stage 1 on 3 practice texts, to replace the guesses in `cost.js` | done, $0.39 | $2 |
| 4 | Stage 1: 864 calls | about $7 | $18 |
| 5 | Build stage 2, only after stage 1 is read | $0 | |
| 6 | A person reads 3 of the 20 jobs with their questions | $0 | |
| 7 | Smoke run of stage 2 on 2 practice jobs | about $6 | $8 |
| 8 | Stage 2: 20 jobs | about $62 | $80 |

Steps 7 and 8 keep their first estimates. `cost.js` now prints about $7 and $73 for them, as in section 11. A repeat of 1 model after a close result is in neither figure and in neither cap. It would cost about $49 for Opus 5.6 or $24 for Sonnet 5.6, and it needs its own budget.

Each paid step needs the owner's go-ahead. The largest guess is how much the models write when they read images. The [smoke run](../results/2026-12-24-210334Z-read-smoke.md) measured that for stage 1. The 2 larger models wrote 200 to 540 tokens per call, and Haiku 5.5 up to 2,300. It gives no verdict, and none of the marks changed after it.

## 7. Room and cost are different goals

A cached token still fills the window, but on Opus 5.6 and Sonnet 5.6 it costs 5% of the normal input price to read again. At the prices in `cost.js`, holding a 60,000-token history for 1 more call on Opus 5.6 costs about 1.2 cents. Making a 3,000-token summary of it in 1 call costs about 30 cents from a cold start. As built, the notes of a job cost about 54 cents to write on Opus 5.6 (section 11). So short notes free the window at once and may save no money on a short job. That is why the rule in section 5 is about room and right answers, and cost is reported next to it.

## 8. Limits

- The made-up texts and the jobs are made by a script. They are cleaner than real agent histories. Stage 1 also has 12 texts from real files, with the limits listed in section 4.
- The result holds for the models and the image settings tested. Reading small text changes from one model release to the next.
- The tool that opens an episode knows where each one is. A real agent also has to choose what to store.
- Nothing here changes how a model works inside. Research on that, such as sharing a model's internal state between agents, needs control of the model, and the Claude API does not give it.

## 9. Decisions for the owner

1. **The goal.** Proposed: tokens held in the window first, and cost second.
2. **The marks.** Proposed: the numbers in `rules.js`. For stage 2 the owner approved the floor of 96, the ceiling of 114 and the 2 answers of a close result on 2026-12-26 (section 11).
3. **Who reads the samples** in steps 2 and 6. It takes no code. The person should not be the one who wrote the generator.
4. **The marks of the real set in stage 1.** Applied as proposed on 2026-12-26: 3 for each kind (section 4, point 3). The owner can overturn it before the full run.

## 10. Stage 1 result, 2026-12-26

The full stage ran on 2026-12-26 at commit 9da7203, as GitHub Actions run 51949126941. It made 864 calls and spent $7.66 of the $18 cap. The report is [2026-12-26-125136Z-read-full.md](../results/2026-12-26-125136Z-read-full.md). `node tools/eval-read.js --reanalyze` on its JSON file rebuilds the same counts, and `rules.js` gives the same verdicts for them.

The verdict of each setting over both sets of texts:

| Model | Small image | Medium image | Small image and list | Medium image and list |
| --- | --- | --- | --- | --- |
| Claude Opus 5.6 | NOT USABLE | USABLE | USABLE | USABLE |
| Claude Sonnet 5.6 | NOT USABLE | USABLE | USABLE | USABLE |
| Claude Haiku 5.5 | NOT USABLE | NOT USABLE | NOT USABLE | UNCLEAR |

Codes and numbers right, of 288: 216 in the made-up texts and 72 in the real files.

| Model | Text | Small image | Medium image | Small image and list | Medium image and list |
| --- | ---: | ---: | ---: | ---: | ---: |
| Claude Opus 5.6 | 288 | 272 | 287 | 287 | 288 |
| Claude Sonnet 5.6 | 288 | 235 | 288 | 287 | 288 |
| Claude Haiku 5.5 | 288 | 84 | 238 | 198 | 281 |

- **Small image without a list.** Opus 5.6 read 201 of 216 in the made-up texts, 15 fewer than from text against a mark of 4, and 71 of 72 in the real files. Sonnet 5.6 read 174 of 216 and 61 of 72.
- **The other 3 settings** passed every mark on both sets for Opus 5.6 and Sonnet 5.6. With the small image and list, each of the 2 models missed 1 of the 72 codes and numbers of the real files. Both misses were in the long commit log, a text of about 21,000 characters, on a value that the cut list did not hold.
- **The list check.** Opus 5.6 and Sonnet 5.6 gave 71 wrong codes and numbers from images, and a check against the exact strings of the text flagged all 71.
- **Haiku 5.5.** With the medium image and list it read 211 of 216 in the made-up texts, got 101 of 108 facts and 103 of 108 worked answers right, and invented 3 of 108. Text gave 216, 108, 108 and 0. The first 3 are 5, 7 and 5 under text, which is past the mark of 4 and within double of it, so the set is UNCLEAR. The real files alone were USABLE, with 70 of 72.

**What this means for stage 2.** The rule of section 4 sends the usable setting with the fewest input tokens to stage 2. Over the 48 texts the small image and list held 46,568 tokens, the medium image 63,781, and the medium image and list 71,517. So the small image and list goes to stage 2 for Opus 5.6 and for Sonnet 5.6. It held 78% fewer tokens than text on the made-up texts and 75% fewer on the real files. The image idea does not stop, because the stop needs every setting to be NOT USABLE for both models. The image archive arm of section 5 can run on both models, with its text list, once the token-counting endpoint shows a saving of 40% there. Haiku 5.5 has no usable setting and was never part of stage 2. The owner decides whether to repeat its unclear setting with 36 new texts.

The default of `tools/pack.js` for Sonnet 5.6 stays the medium image and list. That is a separate choice for the tool, recorded in `evidence.json`.

**Limits of this result.** Each model saw each text in each form once. The 95% intervals of the report cannot rule out a gap of 1 or 2 answers. The 12 real files come from this repo alone, and they can only point at a large gap. Stage 2 has been built since, and section 11 describes it. Steps 6 to 8 of section 6 come next, and each paid step needs the owner's go-ahead.

## 11. Stage 2 as built (2026-12-26)

**Never run.** The owner ended the project in December 2026, before the check by a person and before any paid run of stage 2. The rest of this section is as it stood then.

The owner approved building stage 2 on 2026-12-26, with no paid run. This section was written after the build and before any call to a model. Later on the same day the owner approved 6 of the 8 changes that the first version of this section had proposed, again with no paid run. They are applied and listed below. The arms, the 3 marks of section 5 (4 fewer, 6 more, 40%), the caps, models, effort, job count and question kinds did not change.

### Approved by the owner on 2026-12-26 and applied

1. **The key of `pair`.** It was 1 of the random values, so 60 of 120 answers needed an exact value. Now it is a planted fact with 5 choices: who depends on the unit that took over. The question still needs both episodes. Exact values are back to 40 of 120, as section 5 says.
2. **A floor.** No verdict for a model whose full history has fewer than 96 of 120 right.
3. **A ceiling.** When every arm that ran has at least 114 of 120 right, the result is TOO EASY. It is published, and nothing is built from it.
4. **A longer second try.** When a summary is cut off at 16,000 tokens, the second try gets 20,000. On Opus 5.6 that is at most 8 cents more to write it, and about 2 cents more to carry it through the answers. The first try stays at 16,000. The cap counts the worst case of the larger request before it starts.
5. **A repeated failure.** A summary or a set of notes that failed and fails again on a resume counts its questions as not right. A first failure still blocks the verdict until a resume. An outage of the API never counts.
6. **A close result.** When a verdict hangs on 2 answers or fewer, the report says so and says to run that model a second time before acting. The budget of the repeat is asked for separately. Nothing repeats on its own.

The order is: a failed or missing cell gives no verdict, then the floor, then the ceiling, then the 3 lines that section 5 had before.

### Choices made in the build that the owner did not decide

The owner can overturn each of these before the first paid run.

- **Close** means that some change of 1 or 2 answers, in total over the arms of a model, gives another outcome. The tokens held are not varied. If lookup brings a CONTINUE by 1 answer and the image archive brings it with room to spare, the result is not close.
- **After a repeat**, the project acts only when both runs give the same verdict. Otherwise the result is unclear, and no third run is asked for.
- **The ceiling** also counts an arm that saves less than 40%. An image archive that its gate left out has no part in it.
- **The 20,000 tokens** are for a summary that was cut off at the limit. After a refusal or an empty summary the second try stays at 16,000, and a resume starts at 16,000 again.
- **1 failure** is 1 run in which both tries of a summary, or of 1 note, came back unusable. The second such run counts. A failure of the notes belongs to the whole set, even when another episode fails the next time, and a counted set costs both arms with notes 6 answers each. That is more than the mark of 4, so 1 counted cell can decide a verdict.
- **A good summary in between** starts the count again. If a summary fails, comes back on the resume, and an outage or a stop then cuts its questions short, the next failure is a first failure.
- **A reply without a stop reason** counts as a lost call, for every kind of call. It is charged at its worst case and asked for again.
- **The money and the tokens** of a counted cell: the arm carries what each run paid for the summary or the notes, also when that run ended in an outage. Lost calls, answers paid before an outage, and a summary or notes that a stopped run left unfinished are in the total spent only. Its tokens held are taken over the jobs that have answers, against the full history of those same jobs.
- **A repeat** is a fresh full run with `--model` and the name of 1 model. In the workflow the input `models` names it, and its default runs both. A resume has to use the same models as the run it goes on from. The cap for a repeat is not lowered: up to $80 is allowed, so the approved budget has to be given as `--max-usd`.
- **The planted fact** is said by the lead, in 3 episodes of a job. Each of these names all 5 choices once, for 5 different units.
- **The order of the lines** for `pair` is set by the number of the job, so that the unit asked for is named before the other in half of the jobs, in each of the 2 episodes.

### The build

**The files.** `tools/context/jobs.js` builds the jobs. `tools/eval-jobs.js` runs and scores them. `tools/context/review-jobs.js` makes the page for the check by a person. The `eval-relay` workflow runs the test when `test` is `jobs`.

**The jobs.** The 20 jobs have 179,749 characters each on average. That is 65,364 tokens as text by the estimate of 2.75 characters a token, and about 11,968 tokens as small images on 9 or 10 pages. A job holds 180 codes and 180 numbers, and the text list holds 341 or 342 of the 360. The list drops the end of the last episode, so 4 of the 40 asked codes and numbers are not in it. The checksum of the 20 jobs is `0eeaadf40b5b48dcdce77172badcaec1e32f32b03123155b51d3694f820d6d5e`. The new `pair` question and the order of its lines changed it. Any change to a job changes it and voids an approval.

The 6 questions of a job:

| Question | Kind | What it takes |
| --- | --- | --- |
| `most` | gist | Which of 6 problems held up the most episodes |
| `open` | gist | Which 2 pieces of work are still on hold at the end, after later news changed some of them |
| `code`, `number` | exact | 1 value that a tool gave once, among 360 |
| `rule` | rule | Which step the lead set for this event and this team, in 1 of the first 3 episodes |
| `pair` | 2 episodes | 1 episode names the unit that took over, and in another the lead says who depends on that unit, with 5 choices |

**The `pair` question.** Example, from J03: "During the parcel tracker upgrade, bold-beacon was retired and another unit took over its work. Who depends on that other unit, as the lead said during the recipe finder cleanup?" 1 episode says that eager-ribbon does the work of bold-beacon from now on. Another says: "The railway depends on eager-ribbon, so tell them first if it ever has to go down." Both units that took over in the first episode have such a line in the second, with different choices, so neither episode answers the question alone. Each choice is the key in 4 of the 20 jobs. A guess that uses 1 of the 2 episodes or none, by a constant choice, a place or a count, is right in at most 6 of 20 jobs, where chance gives 4. A reader who knows both units that took over, but not which unit each one replaced, has to guess between 2. Taking the one that comes first, or last, is right in 10 of 20 jobs, in either episode. Tests check this.

**A third of the score is exact values.** 40 of the 120 answers of an arm need 1 of the 360 codes and numbers of a job. Nothing tells the writer of a note which ones will be asked. This is an offline estimate for a writer who keeps the lines that the 4 other questions need, and then as many values as fit. With those lines almost as they stand, without the advice to tell somebody first, it gets 98 of 120 right at 13 tokens for each kept value, 103 at 10 tokens and 109 at 8. With the whole lines it gets 96, 100 and 106. With the same facts in a short form, such as "railway: eager-ribbon", it gets 100, 106 and 113. None of these is an upper bound, because a still shorter wording keeps more. The mark is 116 when the full history has 120. So by this estimate plain notes pass when the full history falls to about 102 to 113, or to about 104 to 117 with the short form. The gap between lookup and notes on these 40 answers is mostly set by this design and shows that opening the text works. Compaction is the simple arm that decides most often between CONTINUE and USE WHAT EXISTS. The report counts the 40 answers in a column of their own.

### Cost as built

`cost.js` now prices each call of a conversation and counts the answers that stay in the window. The first version left those out. It expects about $73.23 for the full stage and $7.32 for the smoke run, against $62 and $6 in section 6. Per job:

| Arm | Opus 5.6 | Sonnet 5.6 | Tokens held |
| --- | ---: | ---: | ---: |
| Full history | $0.50 | $0.25 | 68,000 |
| Built-in compaction | $0.79 | $0.39 | 18,600 |
| Notes | $0.67 | $0.33 | 5,600 |
| Notes and lookup | $0.29 | $0.14 | 23,100 |
| Image archive | $0.20 | $0.10 | 17,000 |

The notes are written once for 2 arms, and their cost stands in the line of the notes. The characters, the pages and the number of listed values are counts. Tokens are estimates, except for the images, which follow the pricing formula. Still guesses: the lengths of summaries, notes and answers, 4 opened episodes a job, 1 request to shorten each note, and the size of the instructions and the tool. The summary is priced at its limit of 16,000 tokens. With 2 requests to shorten each note the full stage comes to about $77, and with 6 opened episodes a job to about $76. With no opened episode lookup holds about 6,100 tokens, and with 6 about 25,900. The smoke run measures them and projects the cost of the full stage. `cost.js` has to be updated from it before the full stage, because the harness refuses a run by the figures in that file.

### Details that the plan left open

1. **A note** may have 235 tokens, so that 12 notes and their headings fit in 3,000. A longer one goes back to the model to be shortened, at most 2 times and without the episode. Then code cuts its end. The writer is told that what matters most goes first.
2. **Caching** is on in every answer call of every arm. A second cache breakpoint stands at the end of the history, the notes and the image list, so that question 2 still reads them from the cache when question 1 is taken back. The compaction block has to go back unchanged, so it has none. The calls that make a summary or a note do not use it, because each of them reads its input once.
3. **The image arm** gets the pages, then the list with the budget and the wording of `tools/context/pack.js`. Its gate of 40% is counted over all jobs of the stage, for each model.
4. **An unusable reply** is one that is refused, cut off or malformed. It is asked for once more. If that fails too, the question counts as not right, the conversation goes back to where it was before the question, and the cell stays valid. The report counts such questions apart.
5. **Lookup** gets 9 replies at most for 1 question. Opening an episode twice costs no second opening.
6. **A failed cell** is one where the API kept failing, or where 2 tries gave no summary or no note. It blocks the verdict until a resume. A summary or a set of notes that fails there again counts as not right, and a resume makes no more paid calls for it. A reply that breaks off without a stop reason is a lost call and no bad summary. An outage neither adds a failure nor clears one. A usable summary clears the failures before it, even when an outage then cuts its questions short. A good set of notes is kept, so a resume does not write it again. The run stops at once when the API refuses a request, for example with HTTP 400, because the same fault would come back in every cell of that arm. 1 lookup cell and 1 compaction cell come first in the random order, so that such a fault shows up early.
7. **The cap** counts the worst case of a call before it starts. A call that breaks off is charged at that worst case, because it may be billed. A call that never got a connection is charged nothing. The run also stops when the API is silent: after 2 rounds of lost calls in a row (6 calls in the smoke stage, 12 in the full stage), or when no call gets through during all 5 tries of 1 call. The partial result can be resumed.
8. **The prompts** name no kind of question to a writer of notes. They stand at the top of `tools/eval-jobs.js`, and their checksum is stored with each result.
9. **The report** adds tables by question, kind and place, the exact values of `code` and `number` together, the values that each short form keeps, and the openings. It names each counted failure with its reasons and cost, and each close result with the fewest answers that change it and the outcomes that such a change can give. For a run of 1 model it says what to do in a first run and in a repeat, because the file does not tell them apart. The column "Good enough" uses the marks alone, so it can name arms next to NO VERDICT or TOO EASY.

A change to this file or to `rules.js` between a run and its resume voids the resume. So both stay as they are from the start of a paid run until its result is written.

### Still proposed to the owner

These 2 of the 8 proposals are open, and neither is applied.

1. **The cost.** Accept about $7 for the smoke run and about $73 for the full stage. The caps stay at $8 and $80. A full run that stops at its cap gives no verdict and cannot go on under the same cap. If the smoke run projects more than about $73, decide on the cap before the full stage starts. A repeat after a close result comes on top (section 6).
2. **An arm with equal size.** Compaction may use 16,000 tokens, or 20,000 on a second try, and the notes 3,000. Proposed for later: a compaction that is told to stay under 3,000 tokens, reported only.

### What is known before the first paid run

The tests run the harness against a fake client and make no network call. After the 6 changes the full stage also ran end to end on the 20 jobs with fake readers that see only what a request holds, through the cap, a cancel, a kill, a resume and a repeated failure. The verdicts were the ones the rule gives. That run came from a script that is not in the repo. In a test with a reader that guesses, the full history had 16 of 120 right and the image archive 17. The marks alone say USE WHAT EXISTS there, and the floor makes it NO VERDICT.

- **The Claude docs we read do not say how a fixed answer format and a tool work in 1 request.** The lookup arm uses both. The smoke run has to show that it works, and it stops at once if the API refuses the request.
- **The jobs are plain.** About 90% of the text is filler from word lists. A summary may find them easier to shorten than real work.
- **4 of the 6 questions may be easy** for any arm that keeps a short record of each episode: the 2 gist questions, the rule and the pair. The 2 exact questions probably carry most of the difference.

**Next steps.** A person reads 3 of the 20 jobs on the page that `node tools/context/review-jobs.js FILE.html` writes. The decision goes into `evals/context/jobs-review.json` as `{ approved, digest, date, by, sample, checks: { of, right, wrong, unsure }, note }`, and the full stage is refused without it. Then come the smoke run and the full stage, each with the owner's go-ahead.
