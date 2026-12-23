# Laconic specification

Version 0.1.0 (draft), last changed 2026-12-22

Laconic is English with the glue words removed, written for AI agents to read. It covers 2 kinds of text: standing instructions (system prompts and tool descriptions) and the messages agents send each other. It is designed so that a model that has never seen this spec can read it without help, so every rule here binds the writer. Whether models do read it correctly is what evaluation E1 tests, and its results so far are provisional.

## Status

The token counts in this repo are measured and reproducible: on 10 test pairs, Laconic cut tokens by 31.6% on o200k_base (1,027 to 702). On Claude Haiku 5.5 and Sonnet 5.5 the cut was 26.5% (1,399 to 1,028). Agent performance on Laconic has not been evaluated. Do not run a production agent on a Laconic prompt until you have tested it on that agent's model and tasks. Of the 4 tests in [evals/README.md](evals/README.md), only E1 can be run in full today.

## 1. Scope

In scope: system prompts, tool descriptions, and agent-to-agent messages.

Out of scope: text a human reads, code, tool-call arguments and other structured data, and quoted material.

## 2. Principles

1. **Lossless.** Every fact, number, name, negation, condition, and reason in the English survives. Only glue goes. A fresh model must be able to expand Laconic back into English with nothing missing or changed.
2. **No legend.** Every token is an ordinary English word or an allowlisted symbol, so a reader needs no decoder block.
3. **Whole words.** Invented abbreviations cost as many tokens as the words they replace or more (see `node tools/count.js --words`).
4. **Output first.** Output tokens cost more than input tokens on current models, so rules for what agents write come first.
5. **Light compression.** The target is a 25% to 40% token cut. Past that point a writer is deleting content.
6. **English is always valid.** A full English sentence is always allowed, and required when a Laconic line could be read 2 ways.
7. **Uncertainty is content.** Laconic drops filler hedges, so a writer who is unsure says so with a tag: `verified`, `assumed`, or `unknown`.

## 3. Grammar

A Laconic text is a set of lines, and each line holds 1 instruction or 1 fact.

### 3.1 What to drop

| Drop | English | Laconic |
| --- | --- | --- |
| Articles | the planner agent | planner agent |
| Wrappers and politeness | I want you to write an essay. | write essay |
| First-person and second-person subjects, except the actor of work in progress (A7) | You should always prefer primary sources | should always prefer primary sources |
| Greetings, thanks, sign-offs | Hi, I need you to look into | task: |
| Filler hedges and intensifiers | just, really, I think, it seems | nothing, or an epistemic tag (G12) |
| Auxiliaries in status lines | The data has been downloaded | done: download data |
| Connectives that structure can carry | and then, in addition, as well as | a new line, `;`, or `->` |

### 3.2 What to keep

These never drop, because each one changes what the reader does:

- Negations: not, never, no, without
- Limits: all, any, only, each, up to
- Conditions and order: if, unless, when, until, before, after, once
- Modal force: must, should, may
- Words that change the strength of a claim: often, sometimes, probably, most
- Reasons
- Numbers with units, names, and identifiers
- Verbatim material: code, commands, file paths, URLs, error strings, quotes, and examples

### 3.3 Modal ladder

| Word | Negative | Meaning |
| --- | --- | --- |
| must | never | Hard rule. It holds even when it conflicts with the task. |
| should | avoid | Default. Deviate only with a stated reason. |
| may | may skip | Allowed and optional. |
| (none) | do not | Ordinary instruction. |

A bare imperative such as `report both` is an ordinary instruction, and `do not` is its negative. Emphasis such as make sure, be sure to, remember to, and don't forget becomes an ordinary instruction. Use `must` only for a rule that holds against the task or a later request. `never` is for hard rules only: an agent told `never` holds to it even when a later message asks otherwise. Modal words are always lowercase. [Anthropic's prompting guidance](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices) notes that recent Claude models respond strongly to system prompts and can overtrigger on shouted wording such as "CRITICAL: You MUST".

### 3.4 Structure rules

| ID | Rule | Example |
| --- | --- | --- |
| G1 | 1 instruction or fact per line. | `never state number unless opened its source page` |
| G2 | Use `key: value` where a key fits. Keys are plain English words. | `output: table, 1 row per provider and device` |
| G3 | An `if` condition leads its line, written `if X: Y`. Other condition words (`unless`, `when`, `once`, `until`) may follow the action. | `if no results: retry once with fewer keywords` |
| G4 | A reason follows its rule as `why:`. | `do not change subject line. why: already approved` |
| G5 | `;` joins parts of 1 instruction. A period separates a rule from its reason or note. | `stop; open ticket for platform team` |
| G6 | Up to 5 short items go inline with commas. Longer lists get 1 item per line. | `time, tool used, inputs, result` |
| G7 | An unmarked list is complete. Examples are marked `such as`. | `(such as delete files, send email, spend money)` |
| G8 | Name a thing once, then repeat that noun or a shorter form of the same name (`AWS Braket`, then `Braket`). No pronouns across lines and no synonyms. | `editor reviewed draft; all editor comments addressed` |
| G9 | Write numbers as numerals with their units. | `5 searches`, `~20 min` |
| G10 | Write dates and times in ISO 8601 with a UTC offset. | `2026-12-25T09:00-06:00` |
| G11 | Report progress with status words. | `done`, `doing`, `todo`, `blocked`, `failed`, `skipped` |
| G12 | Report confidence with epistemic tags. | `verified`, `assumed`, `unknown` |
| G13 | Copy verbatim material exactly. | `error "permission denied: /var/app/releases"` |
| G14 | When a line could be read 2 ways, write the English sentence. | |

G9 and G10 do not save tokens: the numeral `3` costs 2 tokens on o200k_base where `three` costs 1 (each counted with a leading space, as inside a sentence), and an ISO timestamp costs about as much as the English phrase it replaces. Both stay because they remove ambiguity for readers and parsers.

### 3.5 Symbols

| Symbol | Meaning | Limit |
| --- | --- | --- |
| `:` | key and value, or condition and action | |
| `;` | joins parts of 1 instruction | |
| `->` | next step in a sequence | ordered steps only |
| `=` | is defined as, or counts as | |
| `>=` and `<=` | at least and at most | numbers only |
| `~` | approximately | numbers only |

Every other shorthand is out, including `&`, `+`, `w/`, `b/c`, `@`, `e.g.`, `i.e.`, and `etc.`

## 4. Agent messages

Every message opens with its type and a 1-line summary.

| Type | Use | Fields, in order |
| --- | --- | --- |
| `task` | Assign work | task, input, sources, output, must, never, deadline, done-when |
| `result` | Return work | result (done, partial, or failed), found, output, verified, assumed, unknown, note, next |
| `status` | Report progress | status, done, doing, todo, blocked |
| `ask` | Request a decision or information | ask, problem, assumed, options, recommend |
| `handoff` | Transfer ownership | handoff, goal, done, todo, never, file |

| ID | Rule |
| --- | --- |
| A1 | Fields appear in the listed order. Empty fields are left out, except `blocked: none` in a status. The writer card names the 5 types but not the field order, so an agent that carries only the card is held to the type line, not the order. |
| A2 | A writer may add a plain-English key when no listed key fits. |
| A3 | A `result` says what was checked, what was assumed, and what is unknown. An untagged line carries no claim of verification. |
| A4 | An `ask` names the options and a recommendation, so the reader can answer in 1 word. |
| A5 | Structured data stays in JSON or the framework's native schema: tool calls, arguments, and tables of records. Laconic governs prose fields only. |
| A6 | A message to a human is written in full English. |
| A7 | When a message says who is doing work in progress, keep that actor, `I` included: `doing: I run evaluation`. Without it, a reader cannot tell who is doing the work. |

A task and its result, from fixtures M1 and M2:

```
task: find current per-shot, per-task prices for managed quantum computing services
providers: AWS Braket, Azure Quantum, IBM Quantum
sources: official pricing pages only; do not use third-party comparison sites
output: table, 1 row per provider and device
deadline: 2026-12-22T17:00-06:00
if price unpublished: say so; do not estimate
```

```
result: done, pricing research
found: official prices for AWS Braket, IBM Quantum
output: pricing_table.md
verified: each Braket price, opened Braket pricing page
assumed: IBM plan = pay-as-you-go (no plan specified)
unknown: Azure Quantum per-shot price. Azure page says pricing depends on hardware provider. rows marked unpublished
note: Braket prices differ by region; used us-east-1
```

The contents of both messages are invented test fixtures, not claims about any provider's pricing.

Agents that write to other agents carry the [writer card](cards/writer-card.md) in their system prompt.

## 5. System prompts and tool descriptions

| ID | Rule |
| --- | --- |
| SP1 | Keep the English original as the source. Store it next to the Laconic version and review them as a pair: a human approves the English, and the Laconic ships. |
| SP2 | Keep every reason, written as `why:`. A reason lets an agent handle a case the rule did not foresee. |
| SP3 | Keep examples verbatim. An example teaches format by imitation. |
| SP4 | State the output register. A prompt's style can carry into the response, so a system prompt for an agent with human-facing output ends with a line such as `writing to humans: complete sentences, plain English`. |
| SP5 | Never compress identifiers. Tool names, parameter names, enum values, and schemas stay exact. |
| SP6 | Put stable text first. Prompt caching works on the prompt prefix, so role, rules, and tool descriptions go at the top. |
| SP7 | Run the evaluation before deploying. A compressed prompt that drops 1 condition is worse than an uncompressed one. |

Suggested section keys, in order: `role`, `goal`, `rules`, `tools`, `output`. Fixture S2 shows a full before and after.

## 6. Conformance

A conforming writer follows G1 to G14, A1 to A7, and SP1 to SP7. `tools/lint.js` checks the subset a script can test:

| Linter ID | Severity | Checks |
| --- | --- | --- |
| L01 | error | Modal or emphasis words in capitals, such as `MUST`, `NEVER`, `MAY`, `CRITICAL` (modal ladder) |
| L02 | error | The shorthand `w/`, `w/o`, `b/c`, and a standalone `&`, `+`, or `@` (3.5) |
| L03 | error | `e.g.`, `i.e.`, `etc.`, with or without the final period (G7) |
| L04 | warning | Articles (3.1) |
| L05 | warning | Wrappers and politeness (3.1) |
| L06 | warning | Filler hedges (G12) |
| L07 | warning | Numbers written as words, from zero to billion (G9) |
| L08, L09 | warning | Dates with a month name, and clock times with AM or PM (G10) |
| L10 | warning | Line starting with a pronoun, with or without a key before it (G8) |
| L11 | warning | Line over 35 words, not counting verbatim material (G1) |

The linter skips verbatim material: backtick spans, double-quoted spans, URLs, paths, and fenced code blocks. A quoted span must open and close on 1 line, and a path is any token that holds `/`.

The linter checks less than the rules say. It does not flag symbols outside the allowlist other than those L02 names, numeric dates such as `12/22/2026`, or 24-hour times without a date and offset. A clean lint result does not show that a text follows every rule, and it does not show that a text is lossless. Evaluation E1 tests that.

## 7. Evaluation

Laconic passes for a model when 4 tests pass on it. The E1 and E4 pass bars are proposals that have not been adopted. The owner fixed the E2 and E3 bars on 2026-12-21, before any paired run ([evals/e2/PLAN.md](evals/e2/PLAN.md), sections 2, 3 and 11).

| ID | Question | Pass bar |
| --- | --- | --- |
| E1 | Round trip: did any content get lost? | 0 missing or changed negations, numbers, names, or conditions; at least 98% of all content atoms present |
| E2 | Task parity: do agents perform the same? | Lower bound of the 95% confidence interval for the change in task success above -2 points |
| E3 | Net cost: does the total bill go down? | Lower dollars per completed task; receiver output tokens up no more than 5% |
| E4 | Register: does the style leak to people? | 50 of 50 sampled human-facing outputs in complete English sentences |

Methods and the results format are in [evals/README.md](evals/README.md).

## 8. Versioning

The spec uses semantic versioning. Rule IDs (G, A, SP, E, and linter L IDs) are permanent, and a retired ID is never reused. A rule change ships with a fixture that shows it, updated token counts, and an evaluation result. See [CONTRIBUTING.md](CONTRIBUTING.md).
