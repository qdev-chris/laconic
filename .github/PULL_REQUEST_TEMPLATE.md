## Summary

<!-- What this pull request changes and why. Link the issue it closes, such as "Closes #12". -->

## Type of change

- [ ] Rule (a new rule or an edit to SPEC.md)
- [ ] Fixture (fixtures/pairs.json or fixtures/variants.json)
- [ ] Tool (tools/)
- [ ] Eval (a result in evals/results/ or a change to the protocol)
- [ ] Docs

## Checklist

See [CONTRIBUTING.md](https://github.com/qdev-chris/laconic-prompt-study/blob/main/CONTRIBUTING.md).

- [ ] `npm run verify` passes.
- [ ] If a fixture changed: I ran `npm run counts:write` and `npm run sums:write`.
- [ ] `CHANGELOG.md` has a line for this change.
- [ ] For a rule change: the pull request has the rule text in `SPEC.md`, at least 1 fixture that shows the rule, a linter rule and tests if a script can check the rule, and an evaluation result in `evals/results/` if the change could affect what agents understand.
- [ ] Nothing private is in the diff, such as keys, names, or customer data.

## Evidence

<!-- For a rule or fixture change: the token counts before and after, and the evaluation result or the reason none is needed. For a tool change: the tests you added. -->
