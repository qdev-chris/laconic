# Laconic

English with the glue words removed, for AI agents to read. Laconic cuts about 32% of the tokens from system prompts and agent-to-agent messages and keeps every fact, number, condition, and reason.

> **Status: draft 0.1.0.** The token savings are measured. Agent performance on Laconic has not been evaluated yet, so run the [evaluation](evals/README.md) before you put a Laconic prompt in production.

## Example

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

## Measured result

10 English and Laconic pairs covering 2 human prompts, 2 system prompts, a tool description, and 5 kinds of agent message:

| Tokenizer | English | Laconic | Saved |
| --- | --- | --- | --- |
| o200k_base | 1,027 | 699 | 31.9% |
| cl100k_base | 1,034 | 699 | 32.4% |
| Anthropic legacy | 1,054 | 711 | 32.5% |

Leaving out the 2-word essay request (75.0%), savings per pair ranged from 11.1% on a prompt that was already tight to 44.7% on a chatty status update. The fixtures were written by the spec's author, so real prompts may save less. None of these tokenizers matches current Claude models exactly; use the Claude API's token-counting endpoint for those.

## Use it

1. Paste the [writer card](cards/writer-card.md) into the system prompt of each agent that writes to other agents.
2. Write system prompts and tool descriptions by the rules in [SPEC.md](SPEC.md), and keep the English original next to each one.
3. Lint what you write: `node tools/lint.js prompt.txt`
4. Run the [evaluation](evals/README.md) on your model before production.

## Reproduce

Requires Node.js 22 or later.

```
npm ci
npm run verify              # checksums, tool tests, token recount, fixture lint
node tools/count.js         # per-pair token table, with subtotals by kind
node tools/count.js --words # whole words vs abbreviations, and the writer card count
```

## Repo map

| Path | Contents |
| --- | --- |
| `SPEC.md` | The rules, with stable IDs |
| `docs/background.md` | Cost reasoning, prior art, known gaps |
| `cards/writer-card.md` | The block agents carry in their system prompt |
| `fixtures/pairs.json` | English and Laconic pairs |
| `fixtures/counts.json` | Token counts for every pair, checked in CI |
| `fixtures/abbreviations.json` | Words and abbreviations compared in the spec |
| `fixtures/SHA256SUMS` | Checksums of every fixture file |
| `tools/count.js` | Token counter |
| `tools/lint.js` | Linter for the rules a script can test |
| `tools/sums.js` | Writes and checks fixture checksums |
| `tools/lint.test.js`, `tools/tools.test.js` | Tests for the linter, the counter, and the checksum tool |
| `evals/` | Evaluation protocol and results |

## Name

Laconic comes from Laconia, the region around ancient Sparta, whose people were known for very short replies. By tradition, when Philip II of Macedon warned the Spartans what he would do if he invaded, they answered: "If."

## License

Apache-2.0 for the whole repo, including the spec and fixtures. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
