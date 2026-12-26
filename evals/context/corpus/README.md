# Real files for the reading test

These are frozen copies of files from this public repo, taken on 2026-12-26 at commit bc284ff. `tools/context/real.js` cuts the 12 real texts of stage 1 of [the plan](../PLAN.md) from them. They are copies so that a later edit of an original does not change the test. Do not edit them: `tools/context-real.test.js` holds their checksums.

| File | What it is | Copied from | Used for |
| --- | --- | --- | --- |
| `SPEC.md` | Prose with headings and tables | `SPEC.md` | 1 text of about 6,000 characters |
| `repo-README.md` | Prose with links, tables and code blocks | `README.md` | 1 text of about 6,000 characters |
| `evals-README.md` | Prose with links and tables | `evals/README.md` | 1 text of about 24,000 characters |
| `lint.js` | Source code | `tools/lint.js` | 1 text of about 6,000 characters |
| `count.js` | Source code | `tools/count.js` | 1 text of about 6,000 characters |
| `eval-relay.js` | Source code | `tools/eval-relay.js` | 1 text of about 24,000 characters |
| `package-lock.json` | Structured data | `package-lock.json` | 2 texts of about 6,000 characters and 1 of about 24,000 |
| `commits.txt` | The commit log | See below | 2 texts of about 6,000 characters and 1 of about 21,000 |

`commits.txt` was made with:

```
git log --format="%h %ad %s" --date=short --numstat
```

Each commit has its short id, its date and its subject, then the files it changed with the lines added and removed. It holds no author field and no email address. The account name of the repo is in the subjects of the merge commits.

Limits:

- All files are from a public repo, so a model may have seen them. The text form of each file is the control for that: a model that knows a file gains the same in every form.
- The log has 66 commits and about 16,800 characters. With its tabs drawn as 4 spaces and 20 planted commits, its long text is the whole log and has about 21,000 characters, which is shorter than 24,000. The lock file has about 22,900 characters. For these 2 files the long text shares lines with the 2 short ones. The 2 short texts of a kind never share a line.
- `repo-README.md` and `SPEC.md` hold examples of the Laconic style. The page on which a person checks the sample shows only `lint.js` and `commits.txt`.
