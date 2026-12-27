# Security policy

## Reporting a problem

Email info@quantumdev.io with "Laconic security" in the subject. Do not open a public issue, pull request, or discussion for a security problem.

Include:

- what the problem is and which file or workflow it is in;
- the steps or input that show it;
- the commit you tested (`git rev-parse HEAD`, or the output of `npx github:qdev-chris/laconic-prompt-study version`);
- what an attacker could do with it, as far as you know.

We will reply by email, agree on a fix and a disclosure date with you, and credit you in `CHANGELOG.md` unless you ask us not to.

## Scope

- The tools in `tools/`: the linter, the token counter, the command-line entry, and the evaluation harnesses.
- The GitHub Actions workflows in `.github/workflows/`, including how they handle the repository's API key and cloud credentials.
- The published package, once it exists.

A rule in `SPEC.md` that makes an agent drop a safety instruction is a spec problem. Report it with the rule proposal form, or by email if you think it is unsafe to discuss in public.

## Supported versions

Only the latest commit on `main` gets fixes. There are no releases yet.
