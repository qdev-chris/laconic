# Changelog

## 0.1.0 (unreleased draft)

- Grammar rules G1 to G14, modal ladder, and symbol allowlist
- Agent message types and rules A1 to A6
- System prompt and tool description rules SP1 to SP7
- Evaluation protocol E1 to E4, with proposed pass bars
- 10 English and Laconic fixture pairs: 31.9% fewer tokens on o200k_base
- Token counter, linter (L01 to L11), checksum tool, and CI

Fixes after a review of the first draft:

- Linter: catches `w/`, `w/o`, `b/c` next to brackets and punctuation, `&` and `+` at the start or end of a line, `MAY` and `AVOID`, day-first dates, `a.m`/`p.m` without the final period, number words up to billion, and pronouns after a key. No longer flags hyphenated names such as `hi-res`, `one-off`, and `etc-hosts`, or `IT` and `He` at the start of a line. A 1-line code span no longer hides the rest of the file, and `~~~` fences are skipped. Bad input to `--pairs` exits 2 with a message.
- Token counter: `--check` compares the stored totals, rejects duplicate pair IDs, and reports a broken `counts.json` or `pairs.json` in plain words. The default output adds subtotals by kind, and `--words` adds the writer card count.
- Checksum tool: reads file names with spaces, blank lines, and CRLF; reports duplicate and malformed lines; ignores subdirectories.
- Tests: 200 at that point, up from 48, covering every linter pattern, the linter CLI, the counter, the checksum parser, and the fixture quotes and totals in the docs.
- CI: runs on Node.js 22 and on the current LTS. Node.js 22 is the new floor, because Node.js 20 is past end-of-life.
- Docs: section 6 of the spec says what each linter rule checks and what the linter does not check. `docs/background.md` records the review findings and the decision on each.

Rule and fixture changes decided on 2026-12-21:

- Modal ladder: `do not` is the ordinary negative, and `never` is for hard rules only. S1, M1, and M5 changed to match.
- G3 applies to `if` conditions. G8 allows a shorter form of the same name.
- S2 joins actions with `;`, as G5 says.
- S1 keeps "always", and M2 names the task in its `result` line.
- S2 keeps "describe" as an instruction, and M5 orders only its last step with `->`.
- Writer card: 1 new line names the 5 message types.
- The fixture total moved from 688 to 699 Laconic tokens on o200k_base (33.0% to 31.9%).

Evaluation tooling:

- `tools/eval-e1.js` runs evaluation E1 (round trip) against the Claude API: a model that is shown no part of the spec expands each Laconic fixture, a judge model lists the content atoms of the English original and marks each present, changed, or missing, and the script applies the proposed pass bar. It has a spending cap and a dry run.
- `.github/workflows/eval-e1.yml` runs it by hand from the Actions tab, with the API key held as a repository secret.
- 47 tests for the harness run against a stand-in client.
- The first E1 run, of 2026-12-21, is in `evals/results/` with a second read of its judgments. Both models met the proposed bar by the judge's count. The second read found that the judge had not tested modal strength and had misstated 4 of 102 atoms. The human check is still open.
- Two more E1 runs of 2026-12-21 are in `evals/results/`, the second with `claude-opus-5-5` added, with a review of the second run's flagged rows and a note that reads the 3 runs together. By the proposed bar `claude-opus-5-5` and `claude-sonnet-5-5` met it and `claude-haiku-5-5` missed it in 2 of 3 runs. The human check is still open.
- After that run the harness records each atom's strength and source quote, checks the atoms against the original by code, has the judge say whether each atom's strength was kept, and lists statements the expansion added. Modal changes and possible additions are reported and are not part of the proposed pass bar. The judge now marks a rule stated at another strength as present with a modal change, where the first run counted it as changed, and the report shows the result under both readings.
