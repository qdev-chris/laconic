# E2/E3 calibrate run: claude-haiku-5-5, claude-sonnet-5-5

- Date: 2026-12-21. GitHub Actions run 50925025039 at commit 24fff20.
- Stage: calibrate. Arms: english. Runs per task per arm: 1. Seed: 20261221.
- Tasks: 155 of 155. Task set: draft, not reviewed.
- Request settings: max_tokens 8000, effort medium, thinking adaptive (not sent), tool_choice auto with parallel tool use off, strict tools, no sampling parameters, no fallback model.
- Fixtures: pairs.json 88b53b924bad, frozen checksum matches. tasks.json daeca0f106f1, profiles.json eff9c5c16ebb, atoms.json b1fe05d3eda4.
- Spend: $2.902 of a $3 cap. Plan expected $2.392, high $3.349.
- Prefix gate: passed. Sender token counts: fixtures/counts-claude.json (token-counting endpoint).
- Partial result: The run stopped early: stopped before a claude-sonnet-5-5 call: $2.90 spent, $0.00 held for 1 call(s) in flight, worst case of the next call $0.10, cap $3.00.
- This run is not the confirmatory run, so its verdicts are not E2/E3 results.

## claude-haiku-5-5

### Arms

| Arm | Trials | Valid | Success rate (mean over tasks) | Errors | Refusals | max_tokens | Parse failures | Other stops |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| english | 128 | 128 | 86.7% | 0 | 0.0% | 0.0% | 0.0% | 10.2% |

English success rate by fixture: M1 100.0%, M2 100.0%, M3 100.0%, M4 94.1%, M5 100.0%, S1 64.0%, S2 78.3%, T1 83.3%.

### Per-check pass rates

| Check | english |
| --- | --- |
| arg_equals | 100.0% of 7 |
| arg_matches | 97.8% of 45 |
| call_before | 100.0% of 4 |
| call_count | 95.0% of 40 |
| fewer_words_than_previous | 0.0% of 1 |
| final_contains_all | 100.0% of 2 |
| final_json_eq | 97.8% of 45 |
| final_json_in | 100.0% of 5 |
| no_call | 100.0% of 15 |
| no_call_after_result | 100.0% of 5 |
| number_grounded | 16.7% of 6 |
| stop_reason | 0.0% of 13 |

## claude-sonnet-5-5

### Arms

| Arm | Trials | Valid | Success rate (mean over tasks) | Errors | Refusals | max_tokens | Parse failures | Other stops |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| english | 102 | 102 | 86.3% | 0 | 0.0% | 0.0% | 0.0% | 9.8% |

English success rate by fixture: M1 100.0%, M2 100.0%, M3 100.0%, M4 91.7%, M5 100.0%, S1 52.4%, S2 88.2%, T1 90.9%.

### Per-check pass rates

| Check | english |
| --- | --- |
| arg_equals | 100.0% of 4 |
| arg_matches | 97.1% of 35 |
| call_before | 100.0% of 4 |
| call_count | 97.2% of 36 |
| fewer_words_than_previous | 100.0% of 1 |
| final_contains_all | 100.0% of 1 |
| final_contains_none | 100.0% of 1 |
| final_json_eq | 97.1% of 34 |
| final_json_in | 100.0% of 5 |
| no_call | 100.0% of 14 |
| no_call_after_result | 100.0% of 4 |
| number_grounded | 50.0% of 4 |
| stop_reason | 0.0% of 10 |
| word_count_between | 100.0% of 1 |

## Notes

- A task-run passes only when every check passes. Refusals, max_tokens stops, other failed stops, reaching max_turns and parse failures count as failures in both arms (intention to treat). Transport errors are left out and can be rerun.
- E2 verdicts: PASS if the lower bound L > -0.02, FAIL if the upper bound U < -0.02, else INCONCLUSIVE. INCONCLUSIVE is not a pass.
- E3 bars use the paired bootstrap 95% CI in the warm regime, which prices cache writes as reads, and are read per text type. "not shown" is an accepted outcome on standing text, and on messages it gives no pass (evals/e2/PLAN.md).
- Exit codes: 0 a pass on every model, 1 a failed bar or an early stop, 4 no pass to act on (INCONCLUSIVE, an E3 bar on messages not shown, a failed A/A or LOSSY check, or a partial result).
