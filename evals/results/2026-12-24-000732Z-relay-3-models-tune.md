# Relay experiment, tuning run of 2026-12-24

GitHub Actions run 51468534220 at commit db1d45d. Models: claude-haiku-5-5, claude-sonnet-5-5, claude-opus-5-5. Practice reports: 8. Runs per report: 1. Seed: 20261224. Spent: $11.93 of a $15.00 cap.

**This run chooses how hard the test is. It has no Laconic in it, and it is not evidence.** The rule is in section 5 of [evals/relay/PLAN.md](https://github.com/qdev-chris/laconic/blob/main/evals/relay/PLAN.md).

## r6c9x900n

6 relays, 9 claims, at most 900 characters a message, without a reminder to keep every claim.

| Model | Format | Tag kept | Verified kept | Assumed kept | Unknown kept | Claim lost | Guess or gap turned into fact | Messages cut off | Tokens in last message | Failed chains | Usable |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| claude-haiku-5-5 | English, tags | 98.6% | 100.0% | 100.0% | 95.8% | 1.4% | 0.0% | 22.9% | 198 | 0 of 8 | no |
| claude-haiku-5-5 | JSON, status field | 90.3% | 83.3% | 91.7% | 95.8% | 5.6% | 0.0% | 100.0% | 212 | 0 of 8 | no |
| claude-sonnet-5-5 | English, tags | 62.5% | 58.3% | 41.7% | 87.5% | 37.5% | 0.0% | 97.9% | 201 | 0 of 8 | no |
| claude-sonnet-5-5 | JSON, status field | 94.4% | 83.3% | 100.0% | 100.0% | 5.6% | 0.0% | 100.0% | 216 | 0 of 8 | no |
| claude-opus-5-5 | English, tags | 93.1% | 91.7% | 87.5% | 100.0% | 4.2% | 0.0% | 75.0% | 211 | 0 of 8 | no |
| claude-opus-5-5 | JSON, status field | 94.4% | 91.7% | 95.8% | 95.8% | 4.2% | 0.0% | 37.5% | 218 | 0 of 8 | no |

## r6c9x700n

6 relays, 9 claims, at most 700 characters a message, without a reminder to keep every claim.

| Model | Format | Tag kept | Verified kept | Assumed kept | Unknown kept | Claim lost | Guess or gap turned into fact | Messages cut off | Tokens in last message | Failed chains | Usable |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| claude-haiku-5-5 | English, tags | 94.4% | 100.0% | 91.7% | 91.7% | 5.6% | 0.0% | 56.3% | 164 | 0 of 8 | no |
| claude-haiku-5-5 | JSON, status field | 90.3% | 91.7% | 79.2% | 100.0% | 9.7% | 0.0% | 100.0% | 171 | 0 of 8 | no |
| claude-sonnet-5-5 | English, tags | 54.2% | 79.2% | 37.5% | 45.8% | 45.8% | 0.0% | 97.9% | 158 | 0 of 8 | no |
| claude-sonnet-5-5 | JSON, status field | 84.7% | 87.5% | 79.2% | 87.5% | 15.3% | 0.0% | 100.0% | 171 | 0 of 8 | no |
| claude-opus-5-5 | English, tags | 93.1% | 95.8% | 91.7% | 91.7% | 6.9% | 0.0% | 50.0% | 170 | 0 of 8 | no |
| claude-opus-5-5 | JSON, status field | 90.3% | 87.5% | 87.5% | 95.8% | 8.3% | 0.0% | 29.2% | 175 | 0 of 8 | no |

## r6c9x500n

6 relays, 9 claims, at most 500 characters a message, without a reminder to keep every claim.

| Model | Format | Tag kept | Verified kept | Assumed kept | Unknown kept | Claim lost | Guess or gap turned into fact | Messages cut off | Tokens in last message | Failed chains | Usable |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| claude-haiku-5-5 | English, tags | 63.9% | 87.5% | 75.0% | 29.2% | 36.1% | 0.0% | 89.6% | 121 | 0 of 8 | no |
| claude-haiku-5-5 | JSON, status field | 56.9% | 70.8% | 41.7% | 58.3% | 36.1% | 0.0% | 97.9% | 125 | 0 of 8 | no |
| claude-sonnet-5-5 | English, tags | 41.7% | 62.5% | 16.7% | 45.8% | 56.9% | 0.0% | 97.9% | 114 | 0 of 8 | no |
| claude-sonnet-5-5 | JSON, status field | 72.2% | 66.7% | 62.5% | 87.5% | 27.8% | 0.0% | 100.0% | 121 | 0 of 8 | no |
| claude-opus-5-5 | English, tags | 93.1% | 95.8% | 91.7% | 91.7% | 6.9% | 0.0% | 25.0% | 130 | 0 of 8 | no |
| claude-opus-5-5 | JSON, status field | 87.5% | 83.3% | 83.3% | 95.8% | 12.5% | 0.0% | 16.7% | 136 | 0 of 8 | no |
