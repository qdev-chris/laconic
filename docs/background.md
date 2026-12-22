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

1 million agent turns on Claude Sonnet 5.5. The token mix per turn is an assumption for illustration. The savings rates are measured on the fixtures with Sonnet 5.5's own token counts: 27.3% for standing text (S1, S2, T1) and 25.7% for messages (M1 to M5).

| Token class per turn | Baseline | Saved with Laconic |
| --- | --- | --- |
| Standing prompt, 4,000 tokens, cache read | $400 | $109 |
| Incoming agent message, 300 tokens, fresh input | $600 | $154 |
| Outgoing prose to agents, 150 tokens, output | $1,500 | $386 |
| Tool calls and code, 350 tokens, output | $3,500 | $0 |
| Total | $6,000 | $649 (10.8%) |

With the standing prompt uncached, its row is $8,000 with $2,182 saved, and the total saving is $2,722 of $13,600 (20.0%).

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
| Only E1 has been run on Laconic, 5 times, on 3 Claude models, and no person has checked its judgments. E2 has run on the English texts only. | Model API access and an agent's own eval set. |
| The `count` command does not use a current Claude tokenizer, and the fixtures have been counted on Claude Haiku 5.5 and Sonnet 5.5 only. | The Claude API token-counting endpoint, per model. |
| All 10 fixtures were written by the spec's author, which biases them toward text Laconic handles well. | Real system prompts and message logs. |
| Losslessness of the fixtures has been checked by their author and by models, and by no other person. | E1, run by a model and a human who did not write the pairs. |
| 3 sources are preprints read at abstract level, and Mantel Group published no quality scores. | Reading the full papers before citing them publicly. |
| GitHub's SHA-256 preview is confirmed only through secondary coverage. | Checking the new-repository screen on GitHub. |

## Decisions after the first review

A review of the first draft found places where the fixtures and the rules disagreed, and an informal round-trip read of the fixtures found 5 content changes. The spec owner decided each one on 2026-12-21. A repeat of the round-trip read on the changed fixtures found no missing or changed content. Both reads were informal: 1 model, no human check of the judgments. They do not replace E1.

| Finding | Decision | Change |
| --- | --- | --- |
| The modal ladder had no plain negative, so fixtures wrote an ordinary "do not" as `never`, a hard rule. | Add `do not` as the ordinary negative. | Ladder in section 3.3; S1, M1, and M5. S1's "must never state a number" stays `never`. |
| G5 says `;` joins the parts of 1 instruction, and S2 joined them with commas. | Follow G5. | S2 now reads `must stop; ask human approval` and `stop working; report failure`. |
| G3 said a condition leads its line, and several lines ended with one. | Narrow G3 to `if` conditions. | G3 text. No fixture changed. |
| G8 said to repeat the exact noun, and fixtures shortened names after first use. | Allow a shorter form of the same name. | G8 text. No fixture changed. |
| The writer card did not name the 5 message types. | Add them to the card. | 1 new line in the card. The field order stays in the spec only (see A1). |
| S1 dropped "always" from "should always prefer", and M2 opened with `result: done` without naming the task. | Restore both. | S1 and M2. |
| S2 turned the instruction "describe exactly what you are going to do" into the statement `approval request states:`. | Keep the instruction. | S2 now reads `in approval request, describe:`. |
| M5 chained all 3 remaining steps with `->`, where the English orders only the last one. | Order only the last step. | M5 now reads `add 3 images; schedule send ... -> confirm with editor once scheduled`. |

These edits added 11 tokens to the Laconic side on o200k_base, and the saving moved from 33.0% to 31.9%.

## Name and repo choices

- **Name.** Laconic, from Laconia, the region around ancient Sparta. The bare `laconic` is taken on npm and PyPI; `laconic-spec` and `laconic-lang` were free on both on 2026-12-20. The closest collision is [smhanov/laconic](https://github.com/smhanov/laconic), a Go agent research orchestrator. Domains and trademarks have not been checked.
- **License.** Apache-2.0 for the whole repo, chosen by the owner. A common alternative for specs is Apache-2.0 for code with CC BY 4.0 for text.
- **Git object format.** SHA-1, the GitHub default. GitHub opened SHA-256 repositories as a public preview on 2026-12-03, according to [coverage of its changelog](https://daily.dev/posts/github-adds-sha-256-repositories-in-public-preview-r0z7e910a). This was not confirmed on GitHub itself. The choice cannot change after creation.
- **Fixture checksums.** SHA-256 in `fixtures/SHA256SUMS`, because a token count is valid only for exact bytes.
