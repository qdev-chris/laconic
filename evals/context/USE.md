# Send a long document to Claude as images

`tools/pack.js` draws a document as dense PNG pages and adds a short list of its exact strings (codes, numbers, addresses) as text. A Claude model then holds the document in fewer input tokens, because the price of an image depends only on its size in pixels. The tool checks each document first, and it gives back the plain text when images would not save enough or when the model you named reads them badly.

The evidence behind this is 1 run of a reading test, on 36 made-up texts and 12 texts cut from real files of this repo. Read [Limits](#limits) before you rely on it.

## Quick start

```sh
git clone https://github.com/qdev-chris/laconic-prompt-study
cd laconic
node tools/pack.js evals/context/PLAN.md --model claude-opus-5-6 --out /tmp/packed
```

This step needs Node 22 and no `npm install`. It makes no network call. It prints a report of about 12 lines and writes:

| File | What it holds |
| --- | --- |
| `page-001.png` and so on | The pages |
| `list.txt` | The list as it is sent: the exact strings that fit its budget, 1 per line. For a long document this is a part of the strings found. See [The list](#the-list) |
| `message.json` | An array of content blocks for the Messages API: a note on how to read the pages, the images, then the list |
| `report.json` | The verdict, the token counts, the money figures, and every exact string found (`exactItems`) |

The exit code is 0 when `message.json` holds images, 1 when it holds the text, and 2 for a usage or input error. An input that is empty or holds only spaces and line breaks is an input error, and nothing is written for it.

Page files of an earlier run in the `--out` directory (`page-001.png` and so on) are removed before the new ones are written. The other 3 files are overwritten. No other file in the directory is touched.

To ask a question about the document, install the SDK (`npm install @anthropic-ai/sdk`), set `ANTHROPIC_API_KEY` to your own key, and run this:

```js
const fs = require('node:fs');
const Anthropic = require('@anthropic-ai/sdk');

const document = JSON.parse(fs.readFileSync('/tmp/packed/message.json', 'utf8'));
const question = 'Which steps of this plan cost money, and what is the cap of each?';

async function main() {
  const client = new Anthropic(); // reads ANTHROPIC_API_KEY
  const reply = await client.messages.create({
    model: 'claude-opus-5-6',
    max_tokens: 16000,
    messages: [{ role: 'user', content: [...document, { type: 'text', text: question }] }],
    output_config: { effort: 'medium' },
  });
  console.log(reply.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
  console.log(reply.usage);
}
main();
```

This sample follows the call in `tools/eval-read.js`. The project's tests do not run it, because they never call a model, so treat it as untested. The call costs money on your account.

In code, without files:

```js
const { pack, verifyAnswer } = require('./tools/context/pack.js');
const { content, report } = pack(text, { model: 'claude-opus-5-6' });
// content is the array to send. report.form is "image" or "text".
```

## The command

```
node tools/pack.js FILE [--model M] [--size small|medium] [--no-list] [--list-budget N|all]
                        [--layout auto|flow|lines|mixed] [--goal room|cost] [--cached] [--calls N]
                        [--out DIR] [--json] [--force]
```

| Option | Meaning | Default |
| --- | --- | --- |
| `FILE` | The document. `-` or no file reads stdin | stdin |
| `--model` | The model that will read it | `claude-opus-5-6` |
| `--size` | Print size: 5×8 px or 6×12 px letters | small for Opus 5.6, medium for Sonnet 5.6 |
| `--no-list` | Leave out the list of exact strings. At small print this gives DO NOT USE for a document with exact strings | The list is sent |
| `--list-budget` | The most tokens the list may take, or `all` for every string found | A fifth of the image tokens, and 40 at least |
| `--layout` | `flow` runs the lines on and marks each line break. `mixed` does the same for prose and gives each line of a code block or of a table with lined-up columns a row of its own. `lines` keeps 1 source line per row, for code, and costs 2 to 3 times as much as `flow`. `auto` picks 1 of the 3 | `auto` |
| `--goal` | `room` for space in the context window, `cost` for money | `room` |
| `--cached` | The document will sit in a cached prompt prefix | off |
| `--calls` | How many calls will read the document, for the money line | 1 |
| `--out` | Write the files to this directory, and remove the page files of an earlier run there. Without it nothing is written | |
| `--json` | Print the report as JSON | |
| `--force` | Send images even when the verdict is DO NOT USE | off |

`node tools/cli.js pack ...` runs the same command.

## The verdict

| Verdict | Meaning |
| --- | --- |
| USE WITH LIST | Send the images and the list. `message.json` holds both |
| USE | Send the images. No list is sent: no exact strings were found, or at medium print the list is off (`--no-list`) or none of the strings fits the budget |
| DO NOT USE | Send the text. `message.json` then holds the text |

The verdict is DO NOT USE when any of these holds:

1. The model is refused. Claude Haiku 5.5 is refused, and so is every model without a measurement.
2. The text is too short. 1 image costs at least 64 tokens, and the note before it 90 to 210.
3. The saving is under 40% of the input tokens, even at the high estimate of the text's tokens.
4. More than 2% of the characters are missing from the font and would be drawn as escapes such as `\u{e9}`.
5. The goal is `cost`, the prompt is cached, and the model wrote more extra output in the reading test than the saving of a cached call pays for. With the goal `room` this is a warning only.
6. The rule of the reading test rated the form that would go out NOT USABLE, and the document has exact strings. That is small print without a list, for Opus 5.6 and for Sonnet 5.6. Medium print without a list passed the rule for both, so `--no-list` needs `--size medium`.

Before any image is sent, the tool reads the pages back from their pixels and compares the result with the text. If they differ, it sends the text. `--force` does not change that. With `--force` the verdict stays DO NOT USE and the report says that the images were forced.

The pages hold the text with these changes, which the report counts: tabs become 4 spaces, curly quotes become straight, long dashes become `-`, `…` becomes `...`, and zero-width characters are removed.

Every default and refusal is a line in [evidence.json](evidence.json), with the result file and date it rests on. A later run changes that file and no code. The report calls the run it rests on "the trial".

## The list

The tool finds the exact strings of the document with patterns and gives each a tier:

| Tier | Strings | Why |
| --- | --- | --- |
| 1 | Hashes, ids, keys, hex of 7 or more characters, numbers of 4 or more digits | No redundancy: 1 wrong character cannot be noticed |
| 2 | Versions, dates and times, IP addresses, email addresses, URLs | |
| 3 | File paths, identifiers, back-quoted literals | |

The list that is sent has a budget in tokens: a fifth of the image tokens, and 40 tokens at least. It is filled from tier 1 down, in order of first appearance within a tier, so the strings without redundancy go in first. What does not fit stays in the images only. For `evals/context/PLAN.md` the list holds 47 of the 81 strings found, and for a commit log of 16,800 characters 39 of 234.

- The report says how many strings were found and sent per tier (`listFound`, `listSent`, `listCutByTier`), and `listCut` is the number found and not sent. It warns when a string of tier 1 is cut.
- `--list-budget N` (in code: `listBudget`) sets another budget, and `--list-budget all` sends every string found. A larger list costs input tokens, and the report counts them in the saving.
- When the list holds a part of the strings, the note before the images tells the model to copy a string from the list when it is there and to read it from the images with care when it is not.
- A string that holds a list tag (`<list>` or `</list>`) is never put in the list, at any budget, because it would close the list block early. It counts as cut.
- The patterns miss exact strings that look like plain words (a name such as Harbor) and numbers of 3 digits or fewer.

## Check the codes the model reports

A model that reads small print can get 1 character of a code wrong and still sound sure. The exact strings found in the document are a cheap check on that, after the answer comes back:

```js
const { verifyAnswer } = require('./tools/context/pack.js');
const report = JSON.parse(fs.readFileSync('/tmp/packed/report.json', 'utf8'));

// For a document that holds the code 4f2a91c07b3e:
verifyAnswer('4f2a91c07b3e', report); // { found: true, near: '4f2a91c07b3e' }
verifyAnswer('4f2a91c07b3c', report); // { found: false, near: '4f2a91c07b3e' }
```

Give `verifyAnswer` the report (`report.json`, or `report` from `pack()`). The report holds every exact string found, also those that the list left out. The second argument may also be an array of strings or the text of a list block, and the check then knows those strings only. Never give it `list.txt` when `listCut` is above 0: a string that is in the document and was cut from the list then comes back as `found: false`.

- `found: true` means the value is one of the document's exact strings. Exactly 4 things are set aside: capitals, spaces, quotes or back quotes around the value with a full stop after it, and thousands commas (`12,500` is `12500`).
- Nothing else is set aside. The letters at the end of a value are part of the string: `512GB` is not `512MB`, `48213x` is not `48213z`, and `1500` is not `1500ms`. A unit after a space is not part of the string, because the patterns take `4500` from "4500 ms": the answer `4500 ms` is found for the string `4500`.
- `found: false` means the value is not among the strings found in the document. Treat it as misread or made up. `near` is the closest string within 2 edits, or a string with the same number and another unit, or `null`.
- The check does not tell you that the value answers the question. A model can report the wrong code from the list.
- For a value of 4 or 5 characters, 2 edits is a wide net, so `near` is a weak hint there.
- A value that the patterns do not find (a plain word, a number of 3 digits or fewer) is `found: false` even when it is in the document.

On the answers of the full run, a check against every exact string of the text flagged all 71 codes and numbers that Opus 5.6 and Sonnet 5.6 got wrong from images, which is 18 of 18 for Opus 5.6 and 53 of 53 for Sonnet 5.6. It flagged 155 of the 173 that Haiku 5.5 got wrong. The check cannot catch a wrong answer that is another value of the same text.

The check has to run against the report. On the real files of that run, a check against only the list that was sent would also have flagged 14 to 16 right answers in each image form of those 2 models, because the list is cut to a budget.

## What is measured and what is not

| Claim | Status |
| --- | --- |
| The image token count in the report | Exact by the pricing formula `ceil(width / 28) × ceil(height / 28)`. In the full run the API counted 25,347 tokens for the small images of the 36 made-up texts, which the formula puts at 25,203 |
| The pages hold all of the text | Checked on every run, by reading the pixels back |
| The text token count in the report | An estimate: characters / 3.4 to characters / 2.75. No tokenizer runs. The made-up texts of the full run had 2.68 characters per token, and the real files, which are half code and JSON, about 2.14 |
| The list and note token counts | Estimates |
| Opus 5.6 reads small print with the list | 287 of 288 codes and numbers: 216 of 216 in the made-up texts and 71 of 72 in the real files. All 108 facts, 108 worked answers and 36 lookups were right, and nothing was invented. The rule of the test rates this form USABLE |
| Opus 5.6 reads small print without a list | 272 of 288: 201 of 216 in the made-up texts and 71 of 72 in the real files. The rule rates this form NOT USABLE. At medium print without a list it read 287 of 288 |
| Sonnet 5.6 reads medium print | 288 of 288 with the list and 288 of 288 without it. All facts, worked answers and lookups were right. Both forms are USABLE |
| Sonnet 5.6 reads small print | With the list 287 of 288, and USABLE. Without a list 235 of 288: 174 of 216 in the made-up texts and 61 of 72 in the real files. That form is NOT USABLE |
| Haiku 5.5 reads images | No. Its best form, medium print with the list, gave 281 of 288 codes and numbers, 101 of 108 facts and 103 of 108 worked answers, against 288, 108 and 108 from text, with about 2 times the output. No form passed the rule |
| Extra output when reading images | Measured per call of 15 short answers on a made-up text and of 12 on a real file. Opus 5.6 at small print with the list wrote 133 more tokens a call on the made-up texts and 0 more on the real files, which is 99 more over all 48 calls. Sonnet 5.6 at medium print with the list wrote 144 and 164 more, 149 over all calls. Without a list the figures over all calls are 135 for Opus 5.6 at small print and 159 for Sonnet 5.6 at medium print. The figures over all calls come from the rounded means of the 2 sets, so each can be 1 off. The stored calls give 100, 149, 135 and 158. The report quotes the figure of the form it sends |
| Reading real documents | Measured on 12 texts, 8 of about 6,000 characters and 4 of 21,000 to 24,000, cut from 8 files of this repo: prose, source code, a JSON lock file and a commit log. No document from elsewhere was tested |
| Reasoning over a long document in images | Measured in a small way. Each made-up text had 3 worked questions: a count, a highest or lowest, and a value found in 2 steps. Opus 5.6 got 108 of 108 right in every image form, and Sonnet 5.6 got 108 of 108 at medium print. No text was longer than 24,000 characters, and no open reasoning was tested |
| The flow, mixed and lines layouts and the solid diamond | Shown to the models in the real files: 7 texts in the flow layout, 2 in the mixed layout and 3 in the lines layout. On the 3 source files, which get the lines layout, Opus 5.6 and Sonnet 5.6 read 18 of 18 codes and numbers in every image form |
| The solid corner in a flow or mixed page, and the escapes | Never shown to a model. No word of the 12 real texts was cut in a flow or mixed page, and none of them needed an escape. The lines pages did show the solid corner |
| A list that holds a part of the exact strings | Shown in the real files. Their lists held 314 of the 1,371 strings found, and 56 of the 72 codes and numbers that were asked for. Of the 16 that the list did not hold, Opus 5.6 read 15 at small print and Sonnet 5.6 read 16 at medium print, both with the list |
| Another list budget | Not measured. The run cut every list to a fifth of the small-image tokens. At medium print the tool allows a fifth of the medium-image tokens, which is a longer list, and `--list-budget` sets any other |
| More than 9 pages in 1 request | Not measured. The longest real text took 9 pages at medium print |
| The exact note that the tool writes | Not measured. The run sent the sentences on the layout and the marks as the tool writes them. It gave the number of images and the use of the list in its own instructions, in other words |
| Any model other than the 3 above | Not measured, so refused |

The full run is [2026-12-26-125136Z-read-full.md](../results/2026-12-26-125136Z-read-full.md): 864 calls on 2026-12-26, each model with each text in each form once. The [smoke run](../results/2026-12-24-210334Z-read-smoke.md) on 3 practice texts came before it. The rule that rates a form is in section 4 of [PLAN.md](PLAN.md), and section 10 has the result. Stage 2 of that plan, on an agent's work, has not run.

### The misses

- **Opus 5.6, small print with the list:** 1 of 288 codes and numbers. It was a code in the long commit log, a text of about 21,000 characters, and the cut list did not hold it. The answer was 3 characters off, and the list check caught it.
- **Opus 5.6, small print without a list:** 16 of 288. 15 were in the made-up texts, each 1 or 2 characters off, and 1 was the same code of the commit log. The list check caught all 16.
- **Opus 5.6, medium print without a list:** 1 of 288, in a made-up text of 24,000 characters, 1 character off. The list check caught it.
- **Sonnet 5.6, medium print:** none of 288, with the list or without it.
- **Sonnet 5.6, small print with the list:** 1 of 288, a code in the same commit log that the cut list did not hold, 1 character off. The list check caught it. It also left 1 of 108 facts blank and got 1 of 108 worked answers and 1 of 36 lookups wrong. The lookup was a commit id of 7 characters in the same log, 2 characters off, and the list did not hold it either.
- **Sonnet 5.6, small print without a list:** 53 of 288: 42 of 216 in the made-up texts, of which 1 was left blank, and 11 of 72 in the real files. The list check caught all 52 wrong answers. It also got 6 of 108 worked answers wrong and invented 1 answer.
- **Haiku 5.5, medium print with the list:** 7 of 288: 5 of 216 in the made-up texts and 2 of 72 in the real files. The list check caught the 5 wrong answers, and 2 were blank. In the other 3 image forms it missed 50, 90 and 204 of 288.

## When it helps

- The material is long, and all of it has to stay in view of Opus 5.6 or Sonnet 5.6: a specification, a set of reports, a long history.
- The model reads it and reasons over it, and you check any code or number it quotes with `verifyAnswer` and the report.
- The goal is room in the context window. On a 24,000-character made-up text the report gives 70% to 76% fewer input tokens for Opus 5.6 and 54% to 63% for Sonnet 5.6. In the full run, as the API counted them, small print with the list held 78% fewer tokens than the text on the made-up texts and 75% fewer on the real files. Medium print with the list held 66% and 63% fewer.

## When it does not help

- **Short texts.** Under about 1,100 characters the image and its note cost more than the text.
- **Haiku 5.5.** No image form passed the rule of the full run.
- **A stable prompt that is cached, when money is the goal.** A cached token costs 5% of the input price on Opus 5.6 and Sonnet 5.6, so little is left to save, and a few more output tokens spend it. Both models wrote more from images than from text in the full run. Run the command with `--cached --goal cost` to see the figures.
- **Text the model must copy out or edit exactly**, such as code to patch or a contract to quote. The model sees pixels. Send that part as text.
- **Text outside the Latin alphabet.** The small font draws ASCII and little else. The medium font adds Latin letters with accents and part of Cyrillic. Neither has Greek, Chinese, Japanese or Arabic. Every character without a glyph becomes an escape of 6 or more cells.
- **Code**, often. A file of code gets the lines layout, which costs 2 to 3 times the flow layout, so the saving is often under 40%. Markdown with tables or code blocks gets the mixed layout and usually passes: this repo's `SPEC.md` saves 64% to 71%.
- **A document full of hashes or ids.** The default list holds a part of them, and the rest must be read from pixels. In the full run the 2 codes missed at small print with the list, 1 by each model, were such strings, and so was the lookup that Sonnet 5.6 got wrong. All 3 were in 1 commit log, and the list had cut them. `--list-budget all` sends them all and can use up the saving.

## Limits

- The evidence is 1 run: 36 made-up texts and 12 texts cut from real files of this repo, with 288 codes and numbers per form. Each model saw each text in each form once, and a second run could differ. Reading small text can change with each model release.
- The run cannot rule out a small gap. Its report says that a form with no miss in 216 answers could still miss about 1% of the time, or more, because misses cluster in a text. The 12 real files can only point at a large gap.
- The real files are from a public repo, so a model may know them. The text form is the control for that.
- Small print without a list is NOT USABLE by the rule of the run, for Opus 5.6 and for Sonnet 5.6. The tool refuses that form when it finds exact strings in the document. It still sends the form for Opus 5.6 when its patterns find no exact string, and it warns. The patterns miss plain names and numbers of 3 digits or fewer, so such a document can still hold values that matter. `--size medium` is the safer choice there.
- The text token figures are estimates, so the saving is a range.
- The solid corner in a flow or mixed page and the `\u{...}` escapes have never been shown to a model. The note at the start of `message.json` explains them, and nothing has tested that a model follows it there.
- For a string that the list leaves out, the model reads pixels. In the full run that was 16 of the 72 codes and numbers asked for in the real files. With the list, Opus 5.6 read 15 of them at small print and Sonnet 5.6 read 16 at medium print.
- A list budget other than a fifth of the small-image tokens was not tested.
- `verifyAnswer` checks a value against the strings that the patterns found. It forgives capitals, spaces, outer quotes and thousands commas, and it cannot check a value that the patterns miss. It does not catch a wrong answer that is another value of the same document.
- The saving depends on the provider's rule for image prices and on how well each model reads small print. Either can change.
- The limits on images in 1 request (how many, and how large in total) were not verified here. The run sent up to 9 pages in 1 request. Each page is at most 1,568 × 728 px, and the tool warns above 20 pages.
- The image blocks set `oversized_image` to `error`, as the run did, so a page that the API finds too large fails and is never shrunk unseen.
- Turning earlier conversation into images rewrites the prompt prefix, so a cache built on that prefix is lost. Do it once, at a point where the context is being compacted anyway.
- The pages are for a model. Nothing here was designed for a person to read.

## Related work

DeepSeek-OCR and Glyph, both from 2025, also draw text as images so that a model reads it in fewer tokens, and both use models that were trained or tuned for that. This is cited from memory and was not checked again for this page. This project differs in that it uses an API model as it is, with no training.
