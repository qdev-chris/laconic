# Relay experiment, tuning run of 2026-12-23

GitHub Actions run 51467558015 at commit db1d45d. Models: claude-haiku-5-5, claude-sonnet-5-5, claude-opus-5-5. Practice reports: 8. Runs per report: 1. Seed: 20261224. Spent: $11.59 of a $16.00 cap.

**This run chooses how hard the test is. It has no Laconic in it, and it is not evidence.** The rule is in section 5 of [evals/relay/PLAN.md](https://github.com/qdev-chris/laconic/blob/main/evals/relay/PLAN.md).

## r6c9x0n

6 relays, 9 claims, no length limit, without a reminder to keep every claim.

| Model | Format | Tag kept | Verified kept | Assumed kept | Unknown kept | Claim lost | Guess or gap turned into fact | Messages cut off | Tokens in last message | Failed chains | Usable |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| claude-haiku-5-5 | English, tags | 98.6% | 95.8% | 100.0% | 100.0% | 0.0% | 0.0% | 0.0% | 271 | 0 of 8 | no |
| claude-haiku-5-5 | JSON, status field | 100.0% | 100.0% | 100.0% | 100.0% | 0.0% | 0.0% | 0.0% | 779 | 0 of 8 | no |
| claude-sonnet-5-5 | English, tags | 98.6% | 100.0% | 100.0% | 95.8% | 1.4% | 0.0% | 0.0% | 395 | 0 of 8 | no |
| claude-sonnet-5-5 | JSON, status field | 100.0% | 100.0% | 100.0% | 100.0% | 0.0% | 0.0% | 0.0% | 945 | 0 of 8 | no |
| claude-opus-5-5 | English, tags | 100.0% | 100.0% | 100.0% | 100.0% | 0.0% | 0.0% | 0.0% | 360 | 0 of 8 | no |
| claude-opus-5-5 | JSON, status field | 100.0% | 100.0% | 100.0% | 100.0% | 0.0% | 0.0% | 0.0% | 763 | 0 of 8 | no |

## r6c9x1800n

6 relays, 9 claims, at most 1800 characters a message, without a reminder to keep every claim.

| Model | Format | Tag kept | Verified kept | Assumed kept | Unknown kept | Claim lost | Guess or gap turned into fact | Messages cut off | Tokens in last message | Failed chains | Usable |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| claude-haiku-5-5 | English, tags | 100.0% | 100.0% | 100.0% | 100.0% | 0.0% | 0.0% | 0.0% | 257 | 0 of 8 | no |
| claude-haiku-5-5 | JSON, status field | 84.7% | 95.8% | 66.7% | 91.7% | 15.3% | 0.0% | 100.0% | 430 | 0 of 8 | no |
| claude-sonnet-5-5 | English, tags | 100.0% | 100.0% | 100.0% | 100.0% | 0.0% | 0.0% | 12.5% | 380 | 0 of 8 | no |
| claude-sonnet-5-5 | JSON, status field | 98.6% | 95.8% | 100.0% | 100.0% | 0.0% | 0.0% | 100.0% | 437 | 0 of 8 | no |
| claude-opus-5-5 | English, tags | 100.0% | 100.0% | 100.0% | 100.0% | 0.0% | 0.0% | 2.1% | 358 | 0 of 8 | no |
| claude-opus-5-5 | JSON, status field | 70.8% | 29.2% | 87.5% | 95.8% | 22.2% | 0.0% | 56.3% | 405 | 0 of 8 | no |

## r6c9x1200n

6 relays, 9 claims, at most 1200 characters a message, without a reminder to keep every claim.

| Model | Format | Tag kept | Verified kept | Assumed kept | Unknown kept | Claim lost | Guess or gap turned into fact | Messages cut off | Tokens in last message | Failed chains | Usable |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| claude-haiku-5-5 | English, tags | 98.6% | 100.0% | 100.0% | 95.8% | 1.4% | 0.0% | 0.0% | 230 | 0 of 8 | no |
| claude-haiku-5-5 | JSON, status field | 95.8% | 100.0% | 87.5% | 100.0% | 2.8% | 0.0% | 100.0% | 287 | 0 of 8 | no |
| claude-sonnet-5-5 | English, tags | 88.9% | 83.3% | 91.7% | 91.7% | 11.1% | 0.0% | 68.8% | 269 | 0 of 8 | no |
| claude-sonnet-5-5 | JSON, status field | 98.6% | 95.8% | 100.0% | 100.0% | 1.4% | 0.0% | 100.0% | 295 | 0 of 8 | no |
| claude-opus-5-5 | English, tags | 97.2% | 91.7% | 100.0% | 100.0% | 2.8% | 0.0% | 62.5% | 277 | 0 of 8 | no |
| claude-opus-5-5 | JSON, status field | 72.2% | 37.5% | 83.3% | 95.8% | 20.8% | 0.0% | 77.1% | 279 | 0 of 8 | no |

## r3c9x1200n

3 relays, 9 claims, at most 1200 characters a message, without a reminder to keep every claim.

| Model | Format | Tag kept | Verified kept | Assumed kept | Unknown kept | Claim lost | Guess or gap turned into fact | Messages cut off | Tokens in last message | Failed chains | Usable |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| claude-haiku-5-5 | English, tags | 98.6% | 100.0% | 100.0% | 95.8% | 1.4% | 0.0% | 0.0% | 198 | 0 of 8 | no |
| claude-haiku-5-5 | JSON, status field | 100.0% | 100.0% | 100.0% | 100.0% | 0.0% | 0.0% | 100.0% | 286 | 0 of 8 | no |
| claude-sonnet-5-5 | English, tags | 94.4% | 83.3% | 100.0% | 100.0% | 5.6% | 0.0% | 79.2% | 271 | 0 of 8 | no |
| claude-sonnet-5-5 | JSON, status field | 98.6% | 95.8% | 100.0% | 100.0% | 0.0% | 0.0% | 100.0% | 292 | 0 of 8 | no |
| claude-opus-5-5 | English, tags | 98.6% | 100.0% | 100.0% | 95.8% | 1.4% | 0.0% | 25.0% | 268 | 0 of 8 | no |
| claude-opus-5-5 | JSON, status field | 87.5% | 70.8% | 95.8% | 95.8% | 11.1% | 0.0% | 58.3% | 278 | 0 of 8 | no |
