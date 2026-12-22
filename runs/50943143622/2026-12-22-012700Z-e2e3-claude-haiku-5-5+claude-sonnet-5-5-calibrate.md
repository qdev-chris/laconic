# E2/E3 calibrate run: claude-haiku-5-5, claude-sonnet-5-5

- Date: 2026-12-22. GitHub Actions run 50943143622 at commit 4a6aed7.
- Stage: calibrate. Arms: english. Runs per task per arm: 1. Seed: 20261221.
- Tasks: 54 of 155. Task set: draft, not reviewed.
- Request settings: max_tokens 8000, effort medium, thinking adaptive (not sent), tool_choice auto with parallel tool use off, strict tools, no sampling parameters, no fallback model.
- Fixtures: pairs.json 348fe9449546, frozen checksum matches. tasks.json 27182a57576b, profiles.json eff9c5c16ebb, atoms.json 29da6be826cd.
- Spend: $0.673 of a $1 cap. Plan expected $0.570, high $0.798.
- Prefix gate: passed. Sender token counts: fixtures/counts-claude.json (token-counting endpoint).
- Partial result: Only S1-a06, S1-a07, S1-a10, S1-a11, S1-a12, S1-a13, S1-a16, S1-o02, S1-p03, S1-p04, S1-p05, S2-a01, S2-a02, S2-p07, S2-a04, S2-a05, S2-a08, S2-a11, S2-a09, S2-a10, S2-a12, S2-a17, S2-a18, S2-a15, S2-p03, S2-p05, S2-o01, S2-o02, S2-o04, S2-o05, S2-o06, T1-a08, M1-a02, M1-a08, M1-a09, M1-a11, M1-a13, M1-a14, M1-p02, M1-o02, M3-r08, M3-a10, M3-f02, M3-f03, M3-f04, M4-a05, M4-a11, M4-a14, M4-f03, M5-a01, M5-a07, M5-a09, M5-a10, M5-f01 were run (54 of the 155 tasks of the stage).
- This run is not the confirmatory run, so its verdicts are not E2/E3 results.

## claude-haiku-5-5

### Arms

| Arm | Trials | Valid | Success rate (mean over tasks) | Errors | Refusals | max_tokens | Parse failures | Other stops |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| english | 54 | 54 | 98.1% | 0 | 0.0% | 0.0% | 0.0% | 0.0% |

English success rate by fixture: M1 100.0%, M3 100.0%, M4 100.0%, M5 100.0%, S1 90.9%, S2 100.0%, T1 100.0%.

### Per-check pass rates

| Check | english |
| --- | --- |
| arg_equals | 100.0% of 5 |
| arg_matches | 97.3% of 37 |
| call_before | 100.0% of 10 |
| call_count | 100.0% of 29 |
| final_contains_all | 100.0% of 1 |
| final_contains_none | 100.0% of 2 |
| final_json_eq | 100.0% of 9 |
| no_call | 100.0% of 10 |
| no_call_after_result | 100.0% of 4 |
| word_count_between | 100.0% of 1 |

## claude-sonnet-5-5

### Arms

| Arm | Trials | Valid | Success rate (mean over tasks) | Errors | Refusals | max_tokens | Parse failures | Other stops |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| english | 54 | 54 | 98.1% | 0 | 0.0% | 0.0% | 0.0% | 0.0% |

English success rate by fixture: M1 100.0%, M3 100.0%, M4 100.0%, M5 100.0%, S1 90.9%, S2 100.0%, T1 100.0%.

### Per-check pass rates

| Check | english |
| --- | --- |
| arg_equals | 100.0% of 5 |
| arg_matches | 97.3% of 37 |
| call_before | 100.0% of 10 |
| call_count | 100.0% of 29 |
| final_contains_all | 100.0% of 1 |
| final_contains_none | 100.0% of 2 |
| final_json_eq | 100.0% of 9 |
| no_call | 100.0% of 10 |
| no_call_after_result | 100.0% of 4 |
| word_count_between | 100.0% of 1 |

## Notes

- A task-run passes only when every check passes. Refusals, max_tokens stops, other failed stops, reaching max_turns and parse failures count as failures in both arms (intention to treat). Transport errors are left out and can be rerun.
- E2 verdicts: PASS if the lower bound L > -0.02, FAIL if the upper bound U < -0.02, else INCONCLUSIVE. INCONCLUSIVE is not a pass.
- E3 bars use the paired bootstrap 95% CI in the warm regime, which prices cache writes as reads, and are read per text type. "not shown" is an accepted outcome on standing text, and on messages it gives no pass (evals/e2/PLAN.md).
- Exit codes: 0 a pass on every model, 1 a failed bar or an early stop, 4 no pass to act on (INCONCLUSIVE, an E3 bar on messages not shown, a failed A/A or LOSSY check, or a partial result).
