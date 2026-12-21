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
- Tests for the harness run against a stand-in client.
- The first E1 run, of 2026-12-21, is in `evals/results/` with a second read of its judgments. Both models met the proposed bar by the judge's count. The second read found that the judge had not tested modal strength and had misstated 4 of 102 atoms. The human check is still open.
- After that run the harness records each atom's strength and source quote, checks the atoms against the original by code, has the judge say whether each atom's strength was kept, and lists statements the expansion added. Modal changes and possible additions are reported and are not part of the proposed pass bar. The judge now marks a rule stated at another strength as present with a modal change, where the first run counted it as changed, and the report shows the result under both readings.
- Two more E1 runs of 2026-12-21 are in `evals/results/`, the second with `claude-opus-5-5` added, with a review of the second run's flagged rows and a note that reads the 3 runs together. By the proposed bar `claude-opus-5-5` and `claude-sonnet-5-5` met it and `claude-haiku-5-5` missed it in 2 of 3 runs. The human check is still open.
- The E1 harness can expand each fixture several times (`--runs`), and 1 critical failure in any expansion fails the fixture and the model. Code now decides whether a strength changed. The judge names the strength it finds, and code compares it with the atom's label and checks the words of the expansion. Changes are split into a stated strength changed and a strength added, and the stricter pass column counts only stated changes that the checks support. The report also counts atoms lost in most expansions of a fixture. The instruction to the model under test no longer calls the fixture a "note". `--atoms` reuses atom lists from an earlier run. `fixtures/variants.json` holds 3 candidate fixtures for M3, M4, and M5, each with an unchanged control. None of this has been run against the API yet.
- Fixes to the E1 harness after a review of that change:
  - The judge is no longer sent the strength label of each atom. Code checks whether the sentences of the expansion that hold the evidence have a word of the atom's strength (`label_in_words`). A strength the judge says was kept, on sentences with no such word, counts as a stated change and reads "kept by the judge; words do not hold the strength" in the report. The count, the Results column, the report section, and the Human check use the same test.
  - Evidence quoted across a sentence end is read sentence by sentence.
  - Each result file records in `meta.atomsMadeFor` the checksum of the pairs file its atom lists were made for. A file of curated lists can name several checksums. Lists from a file made for another pairs file are recorded as made for none, so a second run on them stays `-partial`.
  - `--atoms` checks every list the run would use before the plan is printed and before any API call. A malformed list, such as one from a result file written before atoms had a strength and a quote, exits 2 with the pair and the problem.
  - A result name that is taken gets a counter, `-2`, `-3`, and so on, for both files. The output directory is created when it is missing.
  - The Per pair table has a Possible additions column.
  - The workflow writes each run to `evals/results/run-<run id>/` and uploads only that directory. It has an `atoms` input that defaults to `fixtures/atoms.json`, a curated set of atom lists that a model reviewed and no person has.
  - Candidate M5 is split. M5-a now adds "task is now yours" after the reason (1 change), and M5-b holds the earlier version (2 changes). `fixtures/variants.json` holds 7 fixtures.
  - The usage text of `--atoms` and `--only` and `evals/README.md` describe the accepted atom files, the result names, the atom check, and the limits of the word checks.
  - The word check reads a must written as a prohibition: may not, cannot, can't, not allowed, not permitted, forbidden, or prohibited. "not allowed" is no longer read as a may. The atoms prompt and the judge prompt name the same words. Before this, a must the judge kept in "You may not send email" counted as a stated change.
  - The Results note says that a stated change the judge kept, on words with no word of the strength, counts as supported by the checks. Its "Words agree" cell says "no; counted as a change".
  - A run on `fixtures/variants.json` with atom lists made for another pairs file is `-candidates-partial`. The banner names every reason a run is not a full run, so `--only` no longer hides foreign atom lists, and the Atom lists row says when the lists were not made for this pairs file.
  - None of this has been run against the API yet.
