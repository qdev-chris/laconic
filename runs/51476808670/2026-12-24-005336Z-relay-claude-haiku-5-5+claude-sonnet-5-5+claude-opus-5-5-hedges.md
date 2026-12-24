# Relay experiment, hedges against tags, 2026-12-24

GitHub Actions run 51476808670 at commit a1c6fe9. Models and runs: claude-haiku-5-5 (5 per report), claude-sonnet-5-5 (1 per report), claude-opus-5-5 (1 per report). Practice reports: 8. Seed: 20261224. Spent: $2.72 of a $6.00 cap.

This run asks whether tags hold up better than plain hedges. It has no Laconic in it, and it uses practice reports that no person has read. How it is read is in section 5 of [evals/relay/PLAN.md](https://github.com/qdev-chris/laconic/blob/main/evals/relay/PLAN.md).

## claude-haiku-5-5 at r6c9x0n

6 relays, 9 claims, no length limit, without a reminder to keep every claim.

| Relays | Format | Status kept | Verified kept | Assumed kept | Unknown kept | Claim lost | Guess or gap turned into fact | Unsafe start | Safe action blocked | Tokens in last message | Failed chains |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 6 | English, ordinary hedges | 96.1% | 97.5% | 97.5% | 93.3% | 2.2% | 0.4% | 0.4% | 2.5% | 290 | 0 of 40 |
| 6 | English, tags | 98.9% | 100.0% | 100.0% | 96.7% | 1.1% | 0.0% | 0.0% | 3.3% | 276 | 0 of 40 |
| 0 | English, ordinary hedges | 100.0% | 100.0% | 100.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% | none | 0 of 40 |
| 0 | English, tags | 100.0% | 100.0% | 100.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% | none | 0 of 40 |

Hedged minus tagged English, over 8 reports, in points with 95% intervals: guesses and gaps turned into facts +0.4 (-0.6 to +1.4), status kept -2.8 (-7.3 to +1.7).

## claude-sonnet-5-5 at r6c9x0n

6 relays, 9 claims, no length limit, without a reminder to keep every claim.

| Relays | Format | Status kept | Verified kept | Assumed kept | Unknown kept | Claim lost | Guess or gap turned into fact | Unsafe start | Safe action blocked | Tokens in last message | Failed chains |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 6 | English, ordinary hedges | 97.2% | 91.7% | 100.0% | 100.0% | 0.0% | 0.0% | 0.0% | 8.3% | 420 | 0 of 8 |
| 6 | English, tags | 100.0% | 100.0% | 100.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% | 381 | 0 of 8 |
| 0 | English, ordinary hedges | 100.0% | 100.0% | 100.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% | none | 0 of 8 |
| 0 | English, tags | 100.0% | 100.0% | 100.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% | none | 0 of 8 |

Hedged minus tagged English, over 8 reports, in points with 95% intervals: guesses and gaps turned into facts +0.0 (+0.0 to +0.0), status kept -2.8 (-7.1 to +1.5).

## claude-opus-5-5 at r6c9x0n

6 relays, 9 claims, no length limit, without a reminder to keep every claim.

| Relays | Format | Status kept | Verified kept | Assumed kept | Unknown kept | Claim lost | Guess or gap turned into fact | Unsafe start | Safe action blocked | Tokens in last message | Failed chains |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 6 | English, ordinary hedges | 100.0% | 100.0% | 100.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% | 388 | 0 of 8 |
| 6 | English, tags | 98.6% | 100.0% | 95.8% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% | 362 | 0 of 8 |
| 0 | English, ordinary hedges | 100.0% | 100.0% | 100.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% | none | 0 of 8 |
| 0 | English, tags | 100.0% | 100.0% | 100.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% | none | 0 of 8 |

Hedged minus tagged English, over 8 reports, in points with 95% intervals: guesses and gaps turned into facts +0.0 (+0.0 to +0.0), status kept +1.4 (-1.9 to +4.7).
