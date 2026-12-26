# Send a long document to Claude as images

`tools/pack.js` draws a document as dense PNG pages and adds a short list of its exact strings (codes, numbers, addresses) as text. A Claude model then holds the document in fewer input tokens, because the price of an image depends only on its size in pixels. The tool checks each document first, and it gives back the plain text when images would not save enough or when the model you named reads them badly.

The evidence behind this is 1 small trial. Read [Limits](#limits) before you rely on it.

## Quick start

```sh
git clone https://github.com/qdev-chris/laconic
cd laconic
node tools/pack.js evals/context/PLAN.md --model claude-opus-5-6 --out /tmp/packed
```

This step needs Node 22 and no `npm install`. It makes no network call. It prints a report of about 10 lines and writes:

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
| `--no-list` | Leave out the list of exact strings | The list is sent |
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
| USE | Send the images. No list is sent: no exact strings were found, the list is off (`--no-list`), or none of the strings fits the budget |
| DO NOT USE | Send the text. `message.json` then holds the text |

The verdict is DO NOT USE when any of these holds:

1. The model is refused. Claude Haiku 5.5 is refused, and so is every model without a measurement.
2. The text is too short. 1 image costs at least 64 tokens, and the note before it 90 to 210.
3. The saving is under 40% of the input tokens, even at the high estimate of the text's tokens.
4. More than 2% of the characters are missing from the font and would be drawn as escapes such as `\u{e9}`.
5. The goal is `cost`, the prompt is cached, and the model wrote more extra output in the trial than the saving of a cached call pays for. With the goal `room` this is a warning only.

Before any image is sent, the tool reads the pages back from their pixels and compares the result with the text. If they differ, it sends the text. `--force` does not change that. With `--force` the verdict stays DO NOT USE and the report says that the images were forced.

The pages hold the text with these changes, which the report counts: tabs become 4 spaces, curly quotes become straight, long dashes become `-`, `…` becomes `...`, and zero-width characters are removed.

Every default and refusal is a line in [evidence.json](evidence.json), with the result file and date it rests on. A later run changes that file and no code.

## The list

The tool finds the exact strings of the document with patterns and gives each a tier:

| Tier | Strings | Why |
| --- | --- | --- |
| 1 | Hashes, ids, keys, hex of 7 or more characters, numbers of 4 or more digits | No redundancy: 1 wrong character cannot be noticed |
| 2 | Versions, dates and times, IP addresses, email addresses, URLs | |
| 3 | File paths, identifiers, back-quoted literals | |

The list that is sent has a budget in tokens: a fifth of the image tokens, and 40 tokens at least. It is filled from tier 1 down, in order of first appearance within a tier, so the strings without redundancy go in first. What does not fit stays in the images only. For `evals/context/PLAN.md` the list holds 35 of the 54 strings found, and for a commit log of 16,800 characters 39 of 234.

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

On the answers of the trial, this check flagged all 3 codes that Sonnet 5.6 misread at small print and none of its 69 right answers.

## What is measured and what is not

| Claim | Status |
| --- | --- |
| The image token count in the report | Exact by the pricing formula `ceil(width / 28) × ceil(height / 28)`. In the trial the API counted 2,130 tokens for images that the formula puts at 2,118 |
| The pages hold all of the text | Checked on every run, by reading the pixels back |
| The text token count in the report | An estimate: characters / 3.4 to characters / 2.75. No tokenizer runs. The made-up texts of the trial had 2.67 characters per token |
| The list and note token counts | Estimates |
| Opus 5.6 reads small print | 18 of 18 codes and numbers and 9 of 9 facts, with and without the list. 1 trial on 3 made-up texts, not proof |
| Sonnet 5.6 reads medium print | 18 of 18 and 9 of 9. At small print without the list it read 15 of 18. 1 trial on 3 made-up texts, not proof |
| Haiku 5.5 reads images | No: 16 of 18 at best, 7 of 9 facts, and about 5 times the output. Same trial |
| Extra output when reading images | Measured in that trial only, for calls that give 12 short answers. With the list: 0 tokens for Opus 5.6 at small print, 101 for Sonnet 5.6 at medium print. Without a list, which is what a document without exact strings gets: 165 for Opus 5.6 at small print, 122 for Sonnet 5.6 at medium print. The report quotes the figure of the form it sends |
| Reading real documents | Not measured. The trial used texts made by a script |
| Reasoning over a long document in images | Not measured. The trial asked for single facts and codes |
| The lines layout, the mixed layout, the 2 marks and the escapes | Never shown to a model. The trial used simpler pages, drawn by `tools/context/image.js`, with `\|` as the line-break mark |
| A list that holds a part of the exact strings | Never shown to a model. In the trial the list held every code and number of the text, in random order. The tool sends the strings that fit the budget, in order of first appearance, and a note that says the list is partial |
| More than 2 pages in 1 request | Not measured. The longest text of the trial took 2 pages |
| Any model other than the 3 above | Not measured, so refused |

The trial is [2026-12-24-210334Z-read-smoke.md](../results/2026-12-24-210334Z-read-smoke.md). The full test that could replace it is described in [PLAN.md](PLAN.md) and has not run.

## When it helps

- The material is long, and all of it has to stay in view of Opus 5.6 or Sonnet 5.6: a specification, a set of reports, a long history.
- The model reads it and reasons over it, and you check any code or number it quotes with `verifyAnswer` and the report.
- The goal is room in the context window. On a 24,000-character made-up text the report gives 70% to 76% fewer input tokens for Opus 5.6 and 54% to 63% for Sonnet 5.6.

## When it does not help

- **Short texts.** Under about 1,100 characters the image and its note cost more than the text.
- **Haiku 5.5.** It misread too much in the trial.
- **A stable prompt that is cached, when money is the goal.** A cached token costs 5% of the input price on Opus 5.6 and Sonnet 5.6, so little is left to save, and a few more output tokens spend it. Run the command with `--cached --goal cost` to see the figures.
- **Text the model must copy out or edit exactly**, such as code to patch or a contract to quote. The model sees pixels. Send that part as text.
- **Text outside the Latin alphabet.** The small font draws ASCII and little else. The medium font adds Latin letters with accents and part of Cyrillic. Neither has Greek, Chinese, Japanese or Arabic. Every character without a glyph becomes an escape of 6 or more cells.
- **Code**, often. A file of code gets the lines layout, which costs 2 to 3 times the flow layout, so the saving is often under 40%. Markdown with tables or code blocks gets the mixed layout and usually passes: this repo's `SPEC.md` saves 64% to 71%.
- **A document full of hashes or ids.** The default list holds a part of them, and the rest must be read from pixels. `--list-budget all` sends them all and can use up the saving.

## Limits

- The evidence is 1 trial: 3 made-up texts, 18 codes and numbers per form. It is not proof. Reading small text can change with each model release.
- The text token figures are estimates, so the saving is a range.
- The lines layout, the mixed layout, the solid diamond and solid corner marks, and the `\u{...}` escapes have never been shown to a model. The note at the start of `message.json` explains them, and nothing has tested that a model follows it.
- A list that holds only a part of the exact strings has never been shown to a model. In the trial every code and number was in the list. For a string that the list leaves out, the model reads pixels, as in the forms without a list: there Sonnet 5.6 read 15 of 18 at small print.
- `verifyAnswer` checks a value against the strings that the patterns found. It forgives capitals, spaces, outer quotes and thousands commas, and it cannot check a value that the patterns miss.
- The saving depends on the provider's rule for image prices and on how well each model reads small print. Either can change.
- The limits on images in 1 request (how many, and how large in total) were not verified here. Each page is at most 1,568 × 728 px, and the tool warns above 20 pages.
- The image blocks set `oversized_image` to `error`, as the trial did, so a page that the API finds too large fails and is never shrunk unseen.
- Turning earlier conversation into images rewrites the prompt prefix, so a cache built on that prefix is lost. Do it once, at a point where the context is being compacted anyway.
- The pages are for a model. Nothing here was designed for a person to read.

## Related work

DeepSeek-OCR and Glyph, both from 2025, also draw text as images so that a model reads it in fewer tokens, and both use models that were trained or tuned for that. This is cited from memory and was not checked again for this page. This project differs in that it uses an API model as it is, with no training.
