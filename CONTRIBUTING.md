# Contributing

Laconic changes by evidence. A proposal that cuts tokens without proving it keeps content will not merge.

Everyone who takes part follows the [code of conduct](CODE_OF_CONDUCT.md). To report a security problem, follow [SECURITY.md](SECURITY.md) and do not open a public issue. For a place to start, [GOOD_FIRST_ISSUES.md](GOOD_FIRST_ISSUES.md) lists starter tasks, each drawn from a gap the repo names.

## Proposing a rule change

Open an issue first with the [rule proposal form](https://github.com/qdev-chris/laconic-prompt-study/issues/new?template=rule-proposal.yml), then a pull request that includes:

1. The rule text in `SPEC.md`, with a new ID or an edit to an existing one. IDs are permanent; retire a rule by marking it retired, never by reusing its ID.
2. At least 1 fixture in `fixtures/pairs.json` that shows the rule, with an English side and a Laconic side.
3. Updated token counts and checksums (commands below).
4. A linter rule and tests in `tools/` if a script can check the rule.
5. An evaluation result in `evals/results/` for any change that could affect what agents understand. A pure wording fix to the spec does not need one.
6. A line in `CHANGELOG.md`.

## Changing fixtures

Token counts depend on exact bytes, so every fixture change follows these steps:

```
# edit fixtures/pairs.json
npm run counts:write   # regenerate fixtures/counts.json
npm run sums:write     # regenerate fixtures/SHA256SUMS
npm run verify         # what CI runs
```

Fixtures from real agent traffic are the most useful contribution. Remove names, keys, customer data, and anything else private before you submit one. The [fixture form](https://github.com/qdev-chris/laconic-prompt-study/issues/new?template=fixture.yml) has a redaction checklist.

## Reporting results and bugs

- Report a run of E1, or of E2 to E4, with the [evaluation result form](https://github.com/qdev-chris/laconic-prompt-study/issues/new?template=eval-result.yml). It asks for the model, provider, harness commit, runs, atoms file, judge, cost, run link, and result file.
- Report a bug in a tool with the [bug form](https://github.com/qdev-chris/laconic-prompt-study/issues/new?template=bug.yml).
- The pull request template repeats the checklist on this page.

## Writing in this repo

Documentation in this repo is written in plain English for people. Laconic appears only in fixtures, examples, and the writer card.

## License

By submitting a contribution, you agree that it is licensed under Apache-2.0, as section 5 of the [license](LICENSE) describes.
