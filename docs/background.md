# Background

The research and reasoning behind the 0.1.0 draft. All sources were read on 2026-12-20. Prices and product facts change, so recheck them before you rely on them.

## Where the tokens go

Output tokens carry most of the cost. On the Claude models listed below, 1 output token costs as much as 5 fresh input tokens and 50 to 200 cached input tokens.

| Model | Input | Cache read | Output |
| --- | --- | --- | --- |
| Claude Fable 5.2 | $8 | $0.20 | $40 |
| Claude Opus 5.5 | $4 | $0.20 | $20 |
| Claude Sonnet 5.5 | $2 | $0.10 | $10 |
| Claude Haiku 5.5, prompts up to 100,000 tokens | $0.10 | $0.01 | $0.50 |

USD per million tokens, from the [Claude pricing page](https://platform.claude.com/docs/en/about-claude/pricing).

3 consequences shaped the spec:

1. **A cached system prompt is cheap to re-read.** Compressing it saves little money, though it frees context and can cut latency. An agent that wakes less often than its cache lifetime (5 minutes by default) pays full input price each time, and prompt compression matters far more for that agent.
2. **A message between agents is billed twice:** output price for the sender and input price for the receiver. Messages are where Laconic returns the most per token.
3. **Tool calls and code cannot be compressed.** In coding agents they are most of the output, so savings scale with the share of output that is prose.

### Worked example

1 million agent turns on Claude Sonnet 5.5. The token mix per turn is an assumption for illustration. The savings rates are measured on the fixtures: 32.8% for standing text (S1, S2, T1) and 33.6% for messages (M1 to M5).

| Token class per turn | Baseline | Saved with Laconic |
| --- | --- | --- |
| Standing prompt, 4,000 tokens, cache read | $400 | $131 |
| Incoming agent message, 300 tokens, fresh input | $600 | $202 |
| Outgoing prose to agents, 150 tokens, output | $1,500 | $504 |
| Tool calls and code, 350 tokens, output | $3,500 | $0 |
| Total | $6,000 | $837 (14%) |

With the standing prompt uncached, its row is $8,000 with $2,622 saved, and the total saving is $3,328 of $13,600 (24.5%).

## Prior art

| Work | What it does | Reported result | What Laconic takes from it |
| --- | --- | --- | --- |
| [LLMLingua](https://www.microsoft.com/en-us/research/blog/llmlingua-innovating-llm-efficiency-with-prompt-compression/) (Microsoft, EMNLP 2023) | A small model scores tokens and deletes the unimportant ones. | Up to 20x compression with a 1.5-point loss on its benchmarks. Output is hard for humans to read. | A different trade: Laconic stays readable and compresses far less. |
| [Caveman, tested by JetBrains](https://blog.jetbrains.com/ai/2026/07/speak-to-ai-agents-like-cavemen-tosave-tokens/) | A skill that makes a coding agent answer in terse fragments. | 8.5% output saving on 86 tasks against an advertised 65%. No significant quality change. | Savings in agent loops are bounded by the prose share of output. |
| [Caveman, tested by Nathan Cavaglione](https://ncvgl.com/posts/caveman-prompt-tested/) | The same skill on 92 paired SWE-bench Pro tasks with Haiku 4.5. | 14% fewer output tokens, 12% lower cost, resolve rate 93.5% to 90.2% (not significant). | Baseline output was about 13% prose. |
| [Caveman, tested by Kuba Guzik](https://dev.to/jakguzik/i-benchmarked-the-viral-caveman-prompt-to-save-llm-tokens-then-my-6-line-version-beat-it-2o81) | Compared the 552-token skill with an 85-token version. | The short version saved as many output tokens or more. | Keep the writer card short. |
| [Mantel Group](https://mantelgroup.com.au/reducing-ai-token-consumption-caveman-method/) | Hand-compressed 1 production agent's system prompt and tool descriptions. | About 35% fewer input tokens per turn, about 22% lower latency, quality reported flat with no scores published. | The keep list: rule words, tool names, enum values, examples. |
| [CAVEWOMAN](https://arxiv.org/abs/2606.24083) (preprint) | Measures input and output compression separately on 8 models and 5 datasets. | Output compression cut cost. Input compression raised net cost by about 1.15 times on average and hurt accuracy. | Test E3 and the output-first principle. |
| [Linguistic rules as compressors](https://arxiv.org/abs/2607.25335) (preprint) | Rule-based compression with no model in the loop. | Comparable to advanced methods under light-to-moderate compression; worse as compression gets aggressive. | The 25% to 40% target. |
| [Token-optimized formats in agent loops](https://arxiv.org/abs/2605.29676) (preprint) | Tests TOON and TRON as JSON replacements on 4 agent benchmarks. | Up to 18% and 27% fewer tokens, with accuracy about 9 to 14 points lower. | Rule A5: structured data stays in JSON. |

The 3 preprints were read at abstract level. Their numbers are the authors' own.

[Anthropic's prompting guidance](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices) supports 3 spec rules: shouted emphasis can cause overtriggering (modal ladder), a prompt's style can carry into the response (SP4), and giving the reason behind an instruction helps (SP2).

## Known gaps

| Gap | What closes it |
| --- | --- |
| No evaluation has been run. | Model API access and an agent's own eval set. |
| Token counts do not come from a current Claude tokenizer. | The Claude API token-counting endpoint, per model. |
| All 10 fixtures were written by the spec's author, which biases them toward text Laconic handles well. | Real system prompts and message logs. |
| Losslessness of the fixtures is author-checked only. | E1, run by a model and a human who did not write the pairs. |
| 3 sources are preprints read at abstract level, and Mantel Group published no quality scores. | Reading the full papers before citing them publicly. |

## Name and repo choices

- **Name.** Laconic, from Laconia, the region around ancient Sparta. The bare `laconic` is taken on npm and PyPI; `laconic-spec` and `laconic-lang` were free on both on 2026-12-20. The closest collision is [smhanov/laconic](https://github.com/smhanov/laconic), a Go agent research orchestrator. Domains and trademarks have not been checked.
- **License.** Apache-2.0 for the whole repo, chosen by the owner. A common alternative for specs is Apache-2.0 for code with CC BY 4.0 for text.
- **Git object format.** SHA-1, the GitHub default. SHA-256 repositories on GitHub were in public preview as of December 2026, and the choice cannot change after creation.
- **Fixture checksums.** SHA-256 in `fixtures/SHA256SUMS`, because a token count is valid only for exact bytes.
