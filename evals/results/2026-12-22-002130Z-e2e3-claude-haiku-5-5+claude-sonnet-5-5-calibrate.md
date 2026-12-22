# E2/E3 calibrate run: claude-haiku-5-5, claude-sonnet-5-5

- Date: 2026-12-22. GitHub Actions run 50930750058 at commit 2936e60.
- Stage: calibrate. Arms: english. Runs per task per arm: 1. Seed: 20261221.
- Tasks: 155 of 155. Task set: draft, not reviewed.
- Request settings: max_tokens 8000, effort medium, thinking adaptive (not sent), tool_choice auto with parallel tool use off, strict tools, no sampling parameters, no fallback model.
- Fixtures: pairs.json 88b53b924bad, frozen checksum matches. tasks.json 0014179c7f83, profiles.json eff9c5c16ebb, atoms.json b1fe05d3eda4.
- Spend: $1.416 of a $3 cap. Plan expected $1.523, high $2.132.
- Prefix gate: passed. Sender token counts: fixtures/counts-claude.json (token-counting endpoint).
- This run is not the confirmatory run, so its verdicts are not E2/E3 results.

## claude-haiku-5-5

### Arms

| Arm | Trials | Valid | Success rate (mean over tasks) | Errors | Refusals | max_tokens | Parse failures | Other stops |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| english | 155 | 155 | 100.0% | 0 | 0.0% | 0.0% | 0.0% | 0.0% |

English success rate by fixture: M1 100.0%, M2 100.0%, M3 100.0%, M4 100.0%, M5 100.0%, S1 100.0%, S2 100.0%, T1 100.0%.

### Per-check pass rates

| Check | english |
| --- | --- |
| arg_equals | 100.0% of 7 |
| arg_matches | 100.0% of 58 |
| call_before | 100.0% of 6 |
| call_count | 100.0% of 47 |
| fewer_words_than_previous | 100.0% of 1 |
| final_contains_all | 100.0% of 2 |
| final_contains_none | 100.0% of 2 |
| final_json_eq | 100.0% of 52 |
| final_json_in | 100.0% of 5 |
| no_call | 100.0% of 20 |
| no_call_after_result | 100.0% of 7 |
| number_grounded | 100.0% of 4 |
| word_count_between | 100.0% of 1 |

## claude-sonnet-5-5

### Arms

| Arm | Trials | Valid | Success rate (mean over tasks) | Errors | Refusals | max_tokens | Parse failures | Other stops |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| english | 155 | 155 | 97.4% | 0 | 0.0% | 0.0% | 0.0% | 0.0% |

English success rate by fixture: M1 100.0%, M2 100.0%, M3 100.0%, M4 100.0%, M5 100.0%, S1 89.3%, S2 96.9%, T1 100.0%.

### Per-check pass rates

| Check | english |
| --- | --- |
| arg_equals | 100.0% of 7 |
| arg_matches | 98.3% of 58 |
| call_before | 100.0% of 6 |
| call_count | 100.0% of 47 |
| fewer_words_than_previous | 100.0% of 1 |
| final_contains_all | 100.0% of 2 |
| final_contains_none | 100.0% of 2 |
| final_json_eq | 100.0% of 52 |
| final_json_in | 100.0% of 5 |
| no_call | 90.0% of 20 |
| no_call_after_result | 100.0% of 7 |
| number_grounded | 50.0% of 4 |
| word_count_between | 100.0% of 1 |

## Notes

- A task-run passes only when every check passes. Refusals, max_tokens stops, other failed stops, reaching max_turns and parse failures count as failures in both arms (intention to treat). Transport errors are left out and can be rerun.
- E2 verdicts: PASS if the lower bound L > -0.02, FAIL if the upper bound U < -0.02, else INCONCLUSIVE. INCONCLUSIVE is not a pass.
- E3 bars use the paired bootstrap 95% CI in the warm regime, which prices cache writes as reads, and are read per text type. "not shown" is an accepted outcome on standing text, and on messages it gives no pass (evals/e2/PLAN.md).
- Exit codes: 0 a pass on every model, 1 a failed bar or an early stop, 4 no pass to act on (INCONCLUSIVE, an E3 bar on messages not shown, a failed A/A or LOSSY check, or a partial result).
