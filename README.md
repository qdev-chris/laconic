# Laconic: a token-efficient prompt compression style for LLM prompts and AI agent messages

[![ci](https://github.com/qdev-chris/laconic-prompt-study/actions/workflows/ci.yml/badge.svg)](https://github.com/qdev-chris/laconic-prompt-study/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

Laconic is English with the glue words removed, written for AI agents to read. It is a rule-based prompt compression style, applied by the writer with no compression model, for LLM system prompts, tool descriptions, and agent-to-agent messages in multi-agent systems. On this repo's 10 test pairs it cuts about 32% of the tokens on 2 OpenAI tokenizers and about 27% on Claude Haiku 5.5 and Sonnet 5.5. The rules require every fact, number, condition, and reason to survive. Tests of that on these pairs were judged by a model and are provisional, and a few small losses in the pairs are known.

This repo holds the specification, a writer card to paste into system prompts, a linter, a token counter, the test pairs, and an evaluation protocol.

> **Status: active work ended in December 2026, at draft 0.1.0.** [Asking a model for brief English](evals/README.md#laconic-against-brief-english) saved 19.7% of the tokens on our examples. Laconic that the models wrote themselves saved 16.9%, and the hand-made Laconic 26.5%. A plain request for brevity needs no spec, so we see no strong reason to adopt this one. A second idea did better: Claude Opus 5.6 and Sonnet 5.6 each read 287 of 288 codes and numbers from small images of text with a list of the exact values, in 75% to 78% fewer input tokens ([report](evals/results/2026-12-26-125136Z-read-full.md)). The gain is mostly room in the context window, because reading cached text again on those models already costs 5% of the normal input price. The next test, on long jobs, is built and has never run. We stopped before paying for it, because Claude already has a built-in way to shorten a long conversation and nobody had asked for another.
>
> The token savings are measured against the original English. Whether agents perform as well on Laconic has not been tested. Only test E1 of the [evaluation](evals/README.md) can be run in full from this repo today, so test a Laconic prompt on your own tasks before you put it in production.

**What you can still use:** the spec, the linter (also [in the browser](https://qdev-chris.github.io/laconic-prompt-study/)), the test data and [`tools/pack.js`](evals/context/USE.md), which turns a long document into images for Claude. The license is Apache-2.0, so you can take any of it further. Nobody is assigned to review new issues or pull requests.

## Before and after: a system prompt and an agent message

### A system prompt

Fixture S2 in English, 161 tokens on o200k_base:

```
Before you take any action that cannot be undone, such as deleting files, sending email, or spending money, you must stop and ask a human for approval. In your approval request, describe exactly what you are going to do, what it will affect, and whether or not it can be reversed. Do not proceed until you have received an explicit yes. A reply that is ambiguous does not count as approval.

Every action that you take should be written to the audit log, including the time, the tool that you used, the inputs, and the result. If writing to the audit log fails, stop working and report the failure, because work that is not logged cannot be reviewed.

When you write to other agents, be brief. When you write to a human, use complete sentences in plain English.
```

The same rules in Laconic, 104 tokens:

```
before irreversible action (such as delete files, send email, spend money): must stop; ask human approval
in approval request, describe: exact action, what affected, reversible or not
proceed only after explicit yes. ambiguous reply = no approval

should log every action to audit log: time, tool used, inputs, result
if audit log write fails: stop working; report failure. why: unlogged work cannot be reviewed

writing to agents: brief
writing to humans: complete sentences, plain English
```

### An agent-to-agent message

Fixture M3, a status update, in English (76 tokens on o200k_base):

```
Just a quick update on where things stand. I have completed 3 of the 5 steps. The data has been downloaded and cleaned, and the first model has been trained. I am currently running the evaluation, which I expect will take about 20 more minutes. The final step, writing the report, has not been started yet. There are no blockers at the moment.
```

In Laconic (47 tokens):

```
status: 3 of 5 steps done
done: download data, clean data, train first model
doing: I run evaluation, ~20 min left
todo: write report (final step, not started)
blocked: none
```

Both versions use only ordinary English words, normal punctuation, numerals, and the allowlisted symbols, so Laconic is designed to be read without a decoder. Five provisional E1 runs on 3 Claude models are the only evidence so far (see [Evaluation](#evaluation)).

## Try it

Lint a text or count its tokens without cloning the repo. These commands fetch the tools from GitHub and need Node.js 22 or later:

```sh
npx github:qdev-chris/laconic-prompt-study lint prompt.txt
```

`lint` checks the rules a script can test, and `count` prints the token count on 3 tokenizers, none of them a current Claude tokenizer. `lint` installs no other package. `count` needs 2 tokenizer packages (about 57 MB), so name them in the `npx` command:

```sh
npx -p github:qdev-chris/laconic-prompt-study -p gpt-tokenizer@4.1.2 -p @anthropic-ai/tokenizer@0.0.4 laconic-spec count prompt.txt
```

After the first npm release, `npx laconic-spec lint prompt.txt` will work, and `count` will take `-p laconic-spec` in place of the GitHub path. The package has not been published yet.

To help build Laconic, read [CONTRIBUTING.md](CONTRIBUTING.md), pick a task from [GOOD_FIRST_ISSUES.md](GOOD_FIRST_ISSUES.md), or open an issue with one of the [issue forms](https://github.com/qdev-chris/laconic-prompt-study/issues/new/choose).

## Measured token savings

10 English and Laconic pairs covering 2 human prompts, 2 system prompts, a tool description, and 5 kinds of agent message:

| Tokenizer | English | Laconic | Saved |
| --- | --- | --- | --- |
| o200k_base | 1,027 | 702 | 31.6% |
| cl100k_base | 1,034 | 702 | 32.1% |
| Anthropic legacy | 1,054 | 714 | 32.3% |
| Claude Haiku 5.5 and Sonnet 5.5 | 1,399 | 1,028 | 26.5% |

o200k_base and cl100k_base are OpenAI encodings, counted here with the `gpt-tokenizer` package. The Anthropic legacy count comes from `@anthropic-ai/tokenizer`. The Claude 5.5 count comes from the Claude API token-counting endpoint on 2026-12-22, stored in `fixtures/counts-claude.json`; both models gave the same count on every pair. On those models the saving is 5 points smaller than on o200k_base.

Per pair on o200k_base:

| ID | Type | Name | English | Laconic | Saved |
| --- | --- | --- | --- | --- | --- |
| P1 | Human prompt | Essay request | 8 | 2 | 75.0% |
| P2 | Human prompt | Summary request | 27 | 22 | 18.5% |
| S1 | System prompt | Research agent rules | 169 | 118 | 30.2% |
| S2 | System prompt | Approval and audit rules | 161 | 104 | 35.4% |
| T1 | Tool description | Knowledge base search | 91 | 66 | 27.5% |
| M1 | Agent message | Task assignment | 111 | 83 | 25.2% |
| M2 | Agent message | Result report | 131 | 88 | 32.8% |
| M3 | Agent message | Status update | 76 | 47 | 38.2% |
| M4 | Agent message | Blocker and decision request | 121 | 78 | 35.5% |
| M5 | Agent message | Handoff | 132 | 94 | 28.8% |

P1 is an outlier at 75.0% because its English is only 8 tokens. Across the other 9 pairs, savings ranged from 18.5% on a 1-sentence summary request to 38.2% on a chatty status update. Standing text (system prompts and the tool description) saved 31.6%, and agent messages saved 31.7%.

Read these numbers with 3 cautions:

- The fixtures were written by the spec's author, so real prompts may save less.
- The sample is small: 10 pairs and 1,027 English tokens on o200k_base. 2 of the pairs are human prompts, which the spec's scope does not cover.
- `tools/count.js` has no current Claude tokenizer. The Claude 5.5 row covers Haiku and Sonnet only. For your own text or another Claude model, use the Claude API's token-counting endpoint.

Every count except the Claude 5.5 row is stored in `fixtures/counts.json` and recounted in CI, so a fixture cannot change without its numbers changing with it.

## Where Laconic should lower LLM API cost

Token price depends on where the token sits. [docs/background.md](docs/background.md) works through the cost reasoning, and 3 points from it predict where Laconic should pay. None has been measured; test E3 measures net cost.

1. **Messages between agents return the most per token.** A message is billed as output for the agent that writes it and as input for the agent that reads it, and output tokens cost several times what input tokens cost.
2. **A cached system prompt is cheap to re-read.** Compressing it saves little money, though it frees context. An agent whose calls are further apart than the prompt cache lifetime (5 minutes by default on the Claude API) pays full input price on every call, so prompt compression matters more for that agent.
3. **Tool calls and code cannot be compressed.** Laconic covers prose only, so the saving scales with the share of an agent's output that is prose.

The worked example in the background doc assumes a token mix for 1 million agent turns at Claude Sonnet 5.5 prices. It also assumes that the fixture rates, counted on Sonnet 5.5 from hand-written pairs, carry over to agent-written text, and that receivers do not write more in response. Under those assumptions the saving is $649 of $6,000 (about 11%) with a cached system prompt and $2,722 of $13,600 (about 20%) with an uncached one. Run the numbers on your own traffic.

## Quick start

### Use Laconic in your agents

1. Paste the [writer card](cards/writer-card.md) into the system prompt of each agent that writes to other agents. Put it in the cached part of the prompt.
2. Write system prompts and tool descriptions by the rules in [SPEC.md](SPEC.md), and keep the English original next to each one. A human approves the English, and the Laconic ships.
3. Lint what you write: `node tools/lint.js prompt.txt`
4. Run E1 and your own task tests on your model before production ([evaluation protocol](evals/README.md)).

The writer card costs 174 tokens on o200k_base:

```
Write to other agents in Laconic:
- open each message with its type: task, result, status, ask, or handoff
- 1 instruction or fact per line, as key: value where a key fits (task, input, output, must, never, deadline, done, doing, todo, blocked, verified, assumed, unknown, why)
- drop articles, greetings, hedges, and wrappers like "I want you to"
- keep every fact, number, name, negation, condition, and reason
- whole words only, no invented abbreviations; repeat the noun instead of using a pronoun
- copy code, paths, error text, and quotes exactly
- mark claims as verified, assumed, or unknown
- if a line would be ambiguous, write a full English sentence
Write to humans in full English.
```

### Run the tools

Requires Node.js 22 or later. The fixture checks and the E1 harness run from a clone of the repo:

```
git clone https://github.com/qdev-chris/laconic-prompt-study.git
cd laconic-prompt-study
npm ci
npm run verify              # checksums, tool tests, token recount, fixture lint
node tools/count.js         # per-pair token table, with subtotals by kind
node tools/count.js --words # whole words vs abbreviations, and the writer card count
```

## The rules in brief

[SPEC.md](SPEC.md) is the full specification, and every rule in it has a permanent ID. This section is a summary.

### Principles

1. **Lossless.** Every fact, number, name, negation, condition, and reason in the English survives. Only glue goes.
2. **No legend.** Every token is an ordinary English word or an allowlisted symbol, so a reader needs no decoder block.
3. **Whole words.** Invented abbreviations cost as many tokens as the words they replace, or more.
4. **Output first.** Output tokens cost more than input tokens on current models, so rules for what agents write come first.
5. **Light compression.** The target is a 25% to 40% token cut. Past that point a writer is deleting content. The target applies across a set of texts, and a single short text can save more (P1 saves 75.0%).
6. **English is always valid.** A full English sentence is always allowed, and required when a Laconic line could be read 2 ways.
7. **Uncertainty is content.** Laconic drops filler hedges, so a writer who is unsure says so with a tag: `verified`, `assumed`, or `unknown`.

### What to drop and what to keep

| Drop | English | Laconic |
| --- | --- | --- |
| Articles | the planner agent | planner agent |
| Wrappers and politeness | I want you to write an essay. | write essay |
| First-person and second-person subjects, except the actor of work in progress (A7) | You should always prefer primary sources | should always prefer primary sources |
| Greetings, thanks, sign-offs | Hi, I need you to look into | task: |
| Filler hedges and intensifiers | just, really, I think, it seems | nothing, or an epistemic tag |
| Auxiliaries in status lines | The data has been downloaded | done: download data |
| Connectives that structure can carry | and then, in addition, as well as | a new line, `;`, or `->` |

These never drop, because each one changes what the reader does: negations, limits (all, any, only, each, up to), conditions and order words, modal force, words that change the strength of a claim, reasons, numbers with units, names, identifiers, and verbatim material such as code, paths, error strings, and quotes.

### Modal ladder

| Word | Negative | Meaning |
| --- | --- | --- |
| must | never | Hard rule. It holds even when it conflicts with the task. |
| should | avoid | Default. Deviate only with a stated reason. |
| may | may skip | Allowed and optional. |
| (none) | do not | Ordinary instruction. |

Modal words are always lowercase.

### Structure rules

| ID | Rule | Example |
| --- | --- | --- |
| G1 | 1 instruction or fact per line. | `never state number unless opened its source page` |
| G2 | Use `key: value` where a key fits. Keys are plain English words. | `output: table, 1 row per provider and device` |
| G3 | An `if` condition leads its line, written `if X: Y`. | `if no results: retry once with fewer keywords` |
| G4 | A reason follows its rule as `why:`. | `do not change subject line. why: already approved` |
| G5 | `;` joins parts of 1 instruction. A period separates a rule from its reason or note. | `stop; open ticket for platform team` |
| G6 | Up to 5 short items go inline with commas. Longer lists get 1 item per line. | `time, tool used, inputs, result` |
| G7 | An unmarked list is complete. Examples are marked `such as`. | `(such as delete files, send email, spend money)` |
| G8 | Name a thing once, then repeat that noun or a shorter form of the same name. No pronouns across lines and no synonyms. | `editor reviewed draft; all editor comments addressed` |
| G9 | Write numbers as numerals with their units. | `5 searches`, `~20 min` |
| G10 | Write dates and times in ISO 8601 with a UTC offset. | `2026-12-25T09:00-06:00` |
| G11 | Report progress with status words. | `done`, `doing`, `todo`, `blocked`, `failed`, `skipped` |
| G12 | Report confidence with epistemic tags. | `verified`, `assumed`, `unknown` |
| G13 | Copy verbatim material exactly. | `error "permission denied: /var/app/releases"` |
| G14 | When a line could be read 2 ways, write the English sentence. | |

### Symbols

The allowlisted symbols are `:` (key and value, or condition and action), `;` (joins parts of 1 instruction), `->` (next step in a sequence), `=` (is defined as, or counts as), `>=` and `<=` (at least and at most, numbers only), and `~` (approximately, numbers only). Every other shorthand is out, including `&`, `+`, `w/`, `b/c`, `@`, `e.g.`, `i.e.`, and `etc.`

### System prompts and tool descriptions

Rules SP1 to SP7 cover standing text: keep the English original as the source, keep every reason as `why:`, keep examples verbatim, state the output register so the terse style does not carry into replies to people, never compress identifiers such as tool names and enum values, put stable text first for prompt caching, and run the evaluation before deploying.

## Agent message format

Every agent-to-agent message opens with its type and a 1-line summary.

| Type | Use | Fields, in order |
| --- | --- | --- |
| `task` | Assign work | task, input, sources, output, must, never, deadline, done-when |
| `result` | Return work | result (done, partial, or failed), found, output, verified, assumed, unknown, note, next |
| `status` | Report progress | status, done, doing, todo, blocked |
| `ask` | Request a decision or information | ask, problem, assumed, options, recommend |
| `handoff` | Transfer ownership | handoff, goal, done, todo, never, file |

Rules A1 to A7 in the spec cover field order, added keys, what a `result` must say about verification, what an `ask` must offer, and naming who is doing work in progress. 2 of them set the boundary of the format: structured data such as tool calls, arguments, and tables of records stays in JSON or the framework's native schema (A5), and a message to a human is written in full English (A6).

## Linter for Laconic prompts

`tools/lint.js` checks the subset of the rules a script can test.

```
node tools/lint.js prompt.txt                # lint 1 or more files
node tools/lint.js --strict prompt.txt       # warnings also fail
node tools/lint.js --json prompt.txt         # machine-readable findings
cat prompt.txt | node tools/lint.js          # reads stdin when no file is given
node tools/lint.js --pairs fixtures/pairs.json --field laconic --strict
```

Linting the line `before irreversible action: MUST stop & ask the human` prints:

```
<stdin>:1:29  error    L01 (Modal ladder)  shouted modal or emphasis word; write it in lowercase  [MUST]
<stdin>:1:39  error    L02 (Symbols)  shorthand outside the symbol allowlist; write the whole word  [&]
<stdin>:1:45  warning  L04 (Drop list: articles)  article; drop it unless meaning depends on it  [the]
2 errors, 1 warnings in 1 input
```

| Linter ID | Severity | Checks |
| --- | --- | --- |
| L01 | error | Modal or emphasis words in capitals, such as `MUST`, `NEVER`, `MAY`, `CRITICAL` |
| L02 | error | The shorthand `w/`, `w/o`, `b/c`, and a standalone `&`, `+`, or `@` |
| L03 | error | `e.g.`, `i.e.`, `etc.`, with or without the final period |
| L04 | warning | Articles |
| L05 | warning | Wrappers and politeness |
| L06 | warning | Filler hedges |
| L07 | warning | Numbers written as words, from zero to billion |
| L08, L09 | warning | Dates with a month name, and clock times with AM or PM |
| L10 | warning | Line starting with a pronoun, with or without a key before it |
| L11 | warning | Line over 35 words, not counting verbatim material |

Exit codes: 0 when no error is found (warnings alone do not fail unless `--strict` is set), 1 when an error is found (or any warning with `--strict`), 2 on a usage or input error, such as an unreadable file or invalid `--pairs` JSON. The linter skips verbatim material: backtick spans, double-quoted spans, URLs, paths, and fenced code blocks.

A clean lint result does not show that a text follows every rule, and it does not show that a text is lossless. Evaluation E1 tests that.

## Token counter

`tools/count.js` counts every fixture, or any file you give it, on 3 tokenizers.

| Command | What it does |
| --- | --- |
| `node tools/count.js` | Prints the per-pair table and subtotals by kind |
| `node tools/count.js --check` | Exits 1 if any count differs from `fixtures/counts.json` |
| `node tools/count.js --write` | Regenerates `fixtures/counts.json` |
| `node tools/count.js --words` | Compares whole words with abbreviations, and counts the writer card |
| `node tools/count.js <file> ...` | Prints the token count of each file on the 3 tokenizers; `-` reads stdin |

The `--words` table illustrates the whole-words principle on 11 word pairs chosen by the spec's author. On o200k_base, 8 of the abbreviations cost more tokens than the whole word and 3 (`msg`, `info`, `config`) tie at 1 token. With a leading space, as inside a sentence, `without` costs 1 token and `w/o` costs 2; `quantum` costs 1 and `qntm` costs 3. Fixture M1 costs 111 tokens in English, 83 in Laconic, and 105 when fully abbreviated.

`tools/sums.js` writes and checks SHA-256 checksums of the fixture files, because a token count is valid only for exact bytes.

## Evaluation

Laconic passes for a model when 4 tests pass on that model. E1 has been run 5 times, on 3 Claude models, and the results are provisional. Some models missed the proposed bar in the first 4 runs. In the 5th, all 3 met it, each with 555 of 560 atoms present and 0 critical failures; every loss was the M3 actor. Under a stricter reading, where a changed must, should, or may also fails, no model passed that run. `claude-opus-5-5` was the judge, so it judged its own expansions. Fixture M3 changed on 2026-12-22 to name the actor, and the full E1 set has not been rerun since. No person has checked the judgments. [evals/README.md](evals/README.md) has the history of the runs.

E2 has run on the English texts only, to calibrate its tasks. No paired run of Laconic against English has been made, and E4 has not been run. The E1 and E4 pass bars are proposals that have not been adopted. The owner fixed the E2 and E3 bars on 2026-12-21, before any paired run ([evals/e2/PLAN.md](evals/e2/PLAN.md), sections 2, 3 and 11).

| ID | Question | Pass bar |
| --- | --- | --- |
| E1 | Round trip: did any content get lost? | 0 missing or changed negations, numbers, names, or conditions; at least 98% of all content atoms present |
| E2 | Task parity: do agents perform the same? | Lower bound of the 95% confidence interval for the change in task success above -2 points |
| E3 | Net cost: does the total bill go down? | Lower dollars per completed task; receiver output tokens up no more than 5% |
| E4 | Register: does the style leak to people? | 50 of 50 sampled human-facing outputs in complete English sentences |

Methods, sample sizes, and the results format are in [evals/README.md](evals/README.md). `tools/eval-e1.js` runs E1 against the Claude API, from your machine or from the `eval-e1` GitHub Actions workflow, and [evals/README.md](evals/README.md#running-e1) has the steps. A model hosted on Amazon Bedrock, such as the open-weight Amazon Ergo, can be a model under test with a Claude judge. Name it `bedrock:<model-id>` with the ID from the Bedrock console, and give its price and region with `--price bedrock:<model-id>=<input>,<output> --aws-region <region>` ([Models on Amazon Bedrock](evals/README.md#models-on-amazon-bedrock)). `tools/eval-e2.js` runs E2 and E3 together on 155 agent tasks built from fixtures S1 to M5, from your machine or from the `eval-e2` GitHub Actions workflow. The E2 and E3 harness has run on the English texts only, to calibrate the tasks. Its task set was drafted by a model that saw only the English texts, and it awaits a person's review before any paired run ([evals/README.md](evals/README.md#running-e2-and-e3), [evals/e2/PLAN.md](evals/e2/PLAN.md)). E4 has no harness here. 2 informal round-trip reads of the fixtures were done by 1 model with no human check. The first found 5 content changes, which were fixed, and the second found none. They do not replace E1.

## How Laconic compares with other prompt compression methods

These summaries come from the prior-art table in [docs/background.md](docs/background.md), which links each source. The reported numbers are the sources' own.

| Work | What it does | How Laconic differs |
| --- | --- | --- |
| LLMLingua (Microsoft) | A small model scores tokens and deletes the unimportant ones, with up to 20x compression reported. The output is hard for humans to read. | Laconic is written by rule with no model in the loop, stays readable, and compresses far less. |
| Caveman | A skill that makes a coding agent answer in terse fragments. Independent tests reported output savings of 8.5% and 14%. | Laconic is a specification with a lossless rule, a keep list, a linter, and an evaluation protocol. It also covers system prompts and tool descriptions. |
| TOON and TRON | Token-optimized replacements for JSON. | Laconic leaves structured data in JSON (rule A5) and covers prose only. |

## FAQ

### What is Laconic?

A writing style for text that AI agents read: system prompts, tool descriptions, and the messages agents send each other. A writer drops articles, greetings, wrappers, and filler hedges, and keeps every negation, number, condition, and reason. The result is still English.

### How many tokens does Laconic save?

31.6% on o200k_base across this repo's 10 test pairs, from 1,027 tokens to 702. On Claude Haiku 5.5 and Sonnet 5.5 it was 26.5%, from 1,399 to 1,028. The design target is a 25% to 40% cut. Your prompts may save less, because the test pairs were written by the spec's author.

### Does Laconic work with Claude, GPT, and other LLMs?

Laconic is plain English with a short list of common symbols, and it is designed so that a model that has never seen the spec can read it. The only evidence for that so far is E1, run 5 times on 3 Claude models, with provisional results that no person has checked (see [Evaluation](#evaluation)). No model from another company has been tested. Run E1 and your own task tests on your model before you rely on it.

### Does a model need training or a decoder prompt to read Laconic?

The design includes no decoder and no training step, and the rules apply only to the writer. Whether every model reads Laconic correctly without help is not established (see E1 and E2). An agent that writes Laconic needs the 174-token writer card in its system prompt.

### Why whole words and not abbreviations?

Tokenizers already encode many common English words as 1 token, and an invented abbreviation often splits into 2 or 3. `node tools/count.js --words` prints the comparison.

### Does prompt compression lower total LLM cost?

It has not been measured for Laconic. A 2026 preprint, CAVEWOMAN, reported that compressing what models read raised net cost, because the models wrote longer answers. Test E3 exists to measure net cost for sender and receiver. [evals/README.md](evals/README.md) has the detail.

### Can I use Laconic for text people read?

No. Human-facing text, code, tool-call arguments, and quoted material are out of scope. Rule SP4 requires the system prompt of an agent with human-facing output to state the output register, so that replies to people stay in complete sentences.

### Is there an npm package?

Not yet. `npx github:qdev-chris/laconic-prompt-study lint <file>` runs the linter from GitHub now. `count` also needs 2 tokenizer packages named in the command (see [Try it](#try-it)). The npm package `laconic-spec` is planned and has not been published. The fixture checks and the E1 harness run from a clone of this repo.

## Limitations

- Only E1 has been run in full, 5 times and provisionally. E2 has run on the English texts only, so the effect on agent task success is unknown.
- The per-pair token counts and the `count` command do not use a current Claude tokenizer. Per-pair counts for Claude Haiku 5.5 and Sonnet 5.5 are in `fixtures/counts-claude.json`.
- All 10 fixtures were written by the spec's author, which biases them toward text Laconic handles well.
- Losslessness of the fixtures has been checked only by their author and by models, and a few small losses are known (task 9 in [GOOD_FIRST_ISSUES.md](GOOD_FIRST_ISSUES.md)).
- The linter checks less than the rules say.

[docs/background.md](docs/background.md) lists each gap with what closes it.

## Repo map

| Path | Contents |
| --- | --- |
| `SPEC.md` | The rules, with stable IDs |
| `docs/background.md` | Cost reasoning, prior art, known gaps |
| `cards/writer-card.md` | The block agents carry in their system prompt |
| `fixtures/pairs.json` | English and Laconic pairs |
| `fixtures/counts.json` | Token counts for every pair, checked in CI |
| `fixtures/variants.json` | The 2 texts of the M3 retest: M3-0, the old M3, and M3-a, now adopted as M3; not part of the E1 set or the counts |
| `fixtures/atoms.json` | Curated atom lists for `tools/eval-e1.js --atoms`, reviewed by a model and by no person |
| `fixtures/abbreviations.json` | Words, abbreviations, and the abbreviated M1 message that `node tools/count.js --words` compares |
| `fixtures/SHA256SUMS` | Checksums of every fixture file |
| `tools/cli.js` | Command-line entry behind `npx`, with the subcommands `lint`, `count`, `help`, and `version` |
| `tools/count.js` | Token counter |
| `tools/lint.js` | Linter for the rules a script can test |
| `tools/sums.js` | Writes and checks fixture checksums |
| `tools/eval-e1.js` | Runs evaluation E1 (round trip) against the Claude API, with models under test on the Claude API or Amazon Bedrock |
| `tools/lint.test.js`, `tools/tools.test.js`, `tools/eval-e1.test.js`, `tools/cli.test.js`, `tools/count-claude.test.js`, `tools/eval-e2.test.js`, `tools/e2/e2.test.js`, `tools/site.test.js` | Tests for the linter, the counters, the checksum tool, the evaluation harnesses, the command-line entry, and the site |
| `tools/eval-e2.js`, `tools/e2/` | Runs evaluations E2 and E3, with their checks, stub simulator, statistics, and prices |
| `tools/count-claude.js` | Counts the fixtures with the Claude API token-counting endpoint |
| `fixtures/counts-claude.json` | Token counts on Claude Haiku 5.5 and Sonnet 5.5 |
| `evals/` | Evaluation protocol and results |
| `evals/e2/` | Pre-registration, task set, and agent profiles for E2 and E3 |
| `tools/eval-brief.js`, `evals/brief/` | Compares Laconic with a model's own brief English |
| `evals/context/` | Plan for a test of images and of notes with lookup as ways to hold less in the context window. Stage 1, the reading test, ran in full on 2026-12-26 ([report](evals/results/2026-12-26-125136Z-read-full.md)). Stage 2, the long jobs, is built and has not run |
| `tools/eval-read.js`, the rest of `tools/context/` | Its first stage: do Claude models read dense text drawn as images as reliably as the text. 36 made-up texts and 12 texts cut from real files |
| `tools/eval-jobs.js`, `tools/context/jobs.js`, `tools/context/review-jobs.js` | Its second stage: can a Claude model finish a long job from a short record of it. 20 made-up jobs of 12 episodes, with the full history, the API's own compaction, notes, notes with lookup, and images compared. `review-jobs.js` writes the page on which a person checks 3 of the jobs, and the full stage is refused without that check. No model has been called for it yet |
| `tools/pack.js`, [`evals/context/USE.md`](evals/context/USE.md) | Draws a document as dense image pages with a list of its exact strings, ready to send to Claude, or gives back the text when images would not save enough. It calls no model. Its defaults rest on 1 run on 36 made-up texts and 12 real files of this repo. Opus 5.6 read 287 of 288 codes and numbers at small print with the list, Sonnet 5.6 read 288 of 288 at medium print, and Haiku 5.5 is refused |
| `tools/eval-relay.js`, `tools/relay/` | Runs the relay experiment, which has had practice runs only |
| `evals/relay/` | Plan, source reports, and size simulation of the relay experiment |
| `site/`, `tools/site.js`, `tools/site-review.js` | The [project site](https://qdev-chris.github.io/laconic-prompt-study/) and its build script |
| `.github/workflows/` | CI, the site deployment, and the workflows that run E1, E2 with E3, the relay experiment and the 2 stages of the context test |
| `CHANGELOG.md` | Changes by version |
| `CONTRIBUTING.md` | How to propose a rule or fixture change |
| `GOOD_FIRST_ISSUES.md` | Starter tasks, each drawn from a gap the repo names |
| `CODE_OF_CONDUCT.md` | Contributor Covenant 2.1 |
| `SECURITY.md` | How to report a security problem |
| `CITATION.cff` | Citation metadata |
| `.github/ISSUE_TEMPLATE/` | Issue forms for rule proposals, fixtures, evaluation results, task reviews, research questions, and bugs |

## Contributing

A rule change ships with a fixture that shows it, updated token counts, and an evaluation result where it could affect what agents understand. Fixtures from real agent traffic, with private data removed, are the most useful contribution. See [CONTRIBUTING.md](CONTRIBUTING.md).

- [GOOD_FIRST_ISSUES.md](GOOD_FIRST_ISSUES.md) lists starter tasks, each with the files to touch and how to test it.
- The [issue forms](https://github.com/qdev-chris/laconic-prompt-study/issues/new/choose) cover rule proposals, fixtures from real traffic, evaluation results, and bugs.
- Everyone who takes part follows the [code of conduct](CODE_OF_CONDUCT.md).

## Name

Laconic comes from Laconia, the region around ancient Sparta, whose people were known for very short replies. By tradition, when Philip II of Macedon warned the Spartans what he would do if he invaded, they answered: "If."

## License

Apache-2.0 for the whole repo, including the spec and fixtures. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
