# Changelog

## 0.1.0 (unreleased draft)

- Grammar rules G1 to G14, modal ladder, and symbol allowlist
- Agent message types and rules A1 to A6
- System prompt and tool description rules SP1 to SP7
- Evaluation protocol E1 to E4, with proposed pass bars
- 10 English and Laconic fixture pairs: 33.0% fewer tokens on o200k_base
- Token counter, linter (L01 to L11), checksum tool, and CI

Fixes after a review of the first draft:

- Linter: catches `w/`, `w/o`, `b/c` next to brackets and punctuation, `&` and `+` at the start or end of a line, `MAY` and `AVOID`, day-first dates, `a.m`/`p.m` without the final period, number words up to billion, and pronouns after a key. No longer flags hyphenated names such as `hi-res`, `one-off`, and `etc-hosts`, or `IT` and `He` at the start of a line. A 1-line code span no longer hides the rest of the file, and `~~~` fences are skipped. Bad input to `--pairs` exits 2 with a message.
- Token counter: `--check` compares the stored totals, rejects duplicate pair IDs, and reports a broken `counts.json` or `pairs.json` in plain words. The default output adds subtotals by kind, and `--words` adds the writer card count.
- Checksum tool: reads file names with spaces, blank lines, and CRLF; reports duplicate and malformed lines; ignores subdirectories.
- Tests: 197, up from 48, covering every linter pattern, the linter CLI, the counter, and the checksum parser.
- CI: runs on Node.js 20 and on the current LTS.
- Docs: section 6 of the spec says what each linter rule checks and what the linter does not check. `docs/background.md` lists 5 open questions where the fixtures and the rules disagree.
