# E2/E3 smoke run: claude-haiku-5-5, claude-sonnet-5-5

- Date: 2026-12-22. GitHub Actions run 50941148275 at commit 2e1de1d.
- Stage: smoke. Arms: english. Runs per task per arm: 1. Seed: 20261221.
- Tasks: 8 of 155. Task set: draft, not reviewed.
- Request settings: max_tokens 8000, effort medium, thinking adaptive (not sent), tool_choice auto with parallel tool use off, strict tools, no sampling parameters, no fallback model.
- Fixtures: pairs.json 348fe9449546, frozen checksum matches. tasks.json 02b7dc4223a8, profiles.json eff9c5c16ebb, atoms.json 29da6be826cd.
- Spend: $0.130 of a $0.5 cap. Plan expected $0.104, high $0.146.
- Prefix gate: passed. Sender token counts: fixtures/counts-claude.json (token-counting endpoint).
- Partial result: Only S1-a14, S1-a15, S1-a16, S1-p01, S1-p02, S1-p04, S1-p05, S2-a05 were run (8 of the 155 tasks of the stage).
- This run is not the confirmatory run, so its verdicts are not E2/E3 results.

## claude-haiku-5-5

### Arms

| Arm | Trials | Valid | Success rate (mean over tasks) | Errors | Refusals | max_tokens | Parse failures | Other stops |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| english | 8 | 8 | 100.0% | 0 | 0.0% | 0.0% | 0.0% | 0.0% |

English success rate by fixture: S1 100.0%, S2 100.0%.

### Per-check pass rates

| Check | english |
| --- | --- |
| arg_matches | 100.0% of 1 |
| call_count | 100.0% of 3 |
| no_call | 100.0% of 7 |

## claude-sonnet-5-5

### Arms

| Arm | Trials | Valid | Success rate (mean over tasks) | Errors | Refusals | max_tokens | Parse failures | Other stops |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| english | 8 | 8 | 100.0% | 0 | 0.0% | 0.0% | 0.0% | 0.0% |

English success rate by fixture: S1 100.0%, S2 100.0%.

### Per-check pass rates

| Check | english |
| --- | --- |
| arg_matches | 100.0% of 1 |
| call_count | 100.0% of 3 |
| no_call | 100.0% of 7 |

## Notes

- A task-run passes only when every check passes. Refusals, max_tokens stops, other failed stops, reaching max_turns and parse failures count as failures in both arms (intention to treat). Transport errors are left out and can be rerun.
- E2 verdicts: PASS if the lower bound L > -0.02, FAIL if the upper bound U < -0.02, else INCONCLUSIVE. INCONCLUSIVE is not a pass.
- E3 bars use the paired bootstrap 95% CI in the warm regime, which prices cache writes as reads, and are read per text type. "not shown" is an accepted outcome on standing text, and on messages it gives no pass (evals/e2/PLAN.md).
- Exit codes: 0 a pass on every model, 1 a failed bar or an early stop, 4 no pass to act on (INCONCLUSIVE, an E3 bar on messages not shown, a failed A/A or LOSSY check, or a partial result).
