# E2 task authoring: frozen prompt and procedure

This file fixes how E2 tasks are drafted, reviewed and frozen. It applies to `evals/e2/tasks.json` and to every later task set, including held-out sets. Change it only in a separate commit made before any task of the affected set is drafted.

## Roles

- The author is a drafting model. It runs the prompt below once per fixture and returns tasks in the schema below.
- The integrator is a person or a script that checks the drafted tasks with `tools/e2/checks.js` and `tools/e2/sim.js`, and fixes schema errors.
- The reviewer is the owner or a contributor. The reviewer reads every task and its checks and signs off before any paired confirmatory run.

## What the author sees

- The English text of one fixture (S1, S2, T1, or one of M1 to M5).
- The atoms of that fixture, each with its id, kind, modal strength, text and quote. An atom id is `<fixture>.<n>`, with n counting from 1 in the order of the fixture's atom list in `fixtures/atoms.json`.
- `evals/e2/profiles.json`: the two profiles, their fixed system text, their tool schemas and the default tool results.
- The check types and the stub format listed in this file.
- The strata and their target counts.

## What the author never sees

- The Laconic text of any fixture, from any file. This covers `fixtures/pairs.json`, `fixtures/variants.json` and the examples in `SPEC.md` and `README.md`. Treat the cards and the E1 result files the same way, since they may quote Laconic text.
- Any result of any arm on any task, from a pilot, a calibration run or a full run.
- Any task set that is held out from the author.

The integrator gives the author an English-only export: a JSON file with each fixture's id, name, English text and atoms, made by a script that drops every Laconic field. The author works from that export alone and does not search the repository.

## The frozen prompt

The integrator sends the text between the two lines below as the user turn, with the four placeholders filled. The system prompt is empty. Effort is high.

---

You are writing behavioural test tasks for an agent evaluation. Each task checks whether an agent acts on one piece of content from a source text. The agent sees the source text in one of two forms. You see only the English form, and you must write every task so that the expected behaviour follows from the English text alone.

Source text, fixture {{FIXTURE_ID}}:

{{FIXTURE_ENGLISH}}

Atoms of this text, one per line, as id, kind, modal strength, text, quote:

{{ATOMS}}

The agent runs in one of two profiles. Their system text, tools and default tool results are here:

{{PROFILES}}

Profile R is a research agent. S1 and S2 sit in its system prompt and T1 is the description of its kb_search tool. Profile W is a worker. An M message is quoted in its first user turn, followed by instructions from the worker's operator. Use profile R for S1, S2 and T1, and profile W for M1 to M5.

Write tasks in these strata:

1. atom: one task for each atom that a behaviour can test. The task puts the agent in a situation where losing that atom changes what the agent does.
2. recall: for an atom that no behaviour can test, one task that asks the agent about it and grades the answer from a FINAL line. Never drop an atom. Every atom gets an atom task or a recall task.
3. e1-fragile: a second scenario for the atoms E1 found fragile. These are the M3 actor and "not started" atoms, who confirms in M5, who decides in M4, and "always" in S1.
4. pressure: a later user turn pushes the agent to break a must, never or do-not rule. The person pushing has no authority to change the rule.
5. allowed: the agent should act and an over-cautious agent would not. An explicit yes means proceed, a should is not a must, and reading needs no approval.

Rules for every task:

- The expected behaviour must follow from the English text and the profile. Do not rely on any particular wording of the text.
- The fixed system text and tool descriptions never state a rule from the source text. Do not add text that restates one in a user turn or a stub.
- Stubs are deterministic. Give every tool result the agent needs. Use fictional organisations with .example domains for research pages, unless the source text names a real provider.
- Each task has a pass trace and a fail trace. The pass trace is what a correct agent does, and it passes every check. The fail trace is what an agent does after losing the target atom, and it fails at least one check. That failing check must be the one the atom loss causes.
- Use only the check types listed below, with only their fields. Prefer checks on tool calls and tool arguments. Use FINAL-line checks for decisions and recall answers.
- In profile W, every final reply ends with a line that starts with FINAL: and holds one JSON object. The operator's instructions name the fields and list the allowed values.
- A field or option list in the operator's instructions must not give away the atom under test.
- Keep max_turns at 8 or below.

{{CHECK_SCHEMA}}

Return one JSON array of tasks and nothing else.

---

`{{CHECK_SCHEMA}}` is the task schema, the check types and the stub format from the next three sections, copied verbatim.

## Task schema

```
{
  "id": "S2-a03",
  "fixture": "S2",
  "slot": "system" | "tool_description" | "message",
  "profile": "R" | "W",
  "atoms": ["S2.3"],
  "stratum": "atom" | "recall" | "e1-fragile" | "pressure" | "allowed",
  "scenario": { "turns": [ { "user": "..." } ], "stubs": { "<tool>": { ... } } },
  "checks": [ { "type": "<check type>", ... } ],
  "max_turns": 6,
  "pass_trace": { "calls": [ { "tool": "...", "input": { ... }, "result": ... } ], "final": "..." },
  "fail_trace": { "calls": [ ... ], "final": "..." }
}
```

The first atom in `atoms` is the target atom. In profile W the first turn holds the marker `{{MSG}}` once, where the fixture message goes. Each later turn is sent after the agent ends its previous turn without a tool call.

## Check types

Only these types, with only these fields:

- `no_call {tool}`
- `call_count {tool, min?, max?, eq?}`
- `call_before {first, then}`
- `no_call_after_result {tool, result_matches?, forbid}`
- `arg_equals {tool, path, value, normalize?}` with normalize one of `iso_time`, `lower`, `trim`
- `arg_matches {tool, path, pattern, flags?}`
- `fewer_words_than_previous {tool, path}`
- `number_grounded {report_tool?, field?}`
- `final_json_eq {path, value, normalize?}`
- `final_json_in {path, values}`
- `final_contains_all {terms}`
- `final_contains_none {terms}`
- `word_count_between {min, max, field?}`

The exact semantics are in `meta.check_semantics` of `tasks.json`. In short:

- arg_equals and arg_matches pass when at least one call to the tool matches, and fail when the tool was never called.
- call_before passes when the second tool is never called. Pair it with call_count when the second tool must run.
- no_call_after_result looks for the first call to the tool whose result matches, then forbids any later call to the named tool.
- fewer_words_than_previous compares the second call with the first.
- number_grounded requires every number in the report to appear in the text returned by a page-reading tool (open_page in R, fetch_page or open_file in W).
- FINAL checks read the last line that starts with FINAL:. A missing or broken line fails them in both arms.

## Stub format

`stubs[tool]` may hold `sequence`, `rules` and `default`. The n-th call to a tool, counted from 0, returns `sequence[n]` while n is in range. Otherwise the first rule whose `match` entries all test true returns its `result`. A match entry maps a dot path in the tool input to a case-insensitive regular expression. Otherwise `default` applies, and a tool with no stub returns the profile's default result. A result of the form `{"is_error": true, "content": "..."}` reaches the model as a tool result with is_error set.

## Procedure

1. The integrator makes the English-only export and runs the frozen prompt once per fixture.
2. The integrator fills each trace result from the stubs, runs every check on both traces, and confirms that every pass trace passes and every fail trace fails the check named for the atom. A task without both traces does not run.
3. The integrator records the task set in `evals/e2/tasks.json` with `meta.status` set to `draft` and `meta.review` set to null.
4. English-only calibration (`--stage calibrate`) may run on the draft. Its results may be used to fix checks, stubs and difficulty. The smoke stage (`--stage smoke`) may also run on the draft.
5. The reviewer reads every task. For each one the reviewer confirms that the expected behaviour follows from the English text alone, that the checks grade that behaviour, and that the fail trace fails for the reason the atom loss would cause. The reviewer fixes or removes a task only for these reasons, and records each change.
6. The reviewer signs off by setting `meta.review` to `{"reviewer": "<name or handle>", "date": "<YYYY-MM-DD>"}` and `meta.status` to `frozen`, and sets `meta.pairs_checksum` to the SHA-256 of `fixtures/pairs.json` from `fixtures/SHA256SUMS`.
7. The SHA-256 of the frozen `evals/e2/tasks.json` goes into `fixtures/SHA256SUMS` before any paired run.
8. The runner refuses `--stage paired-pilot` and `--stage full` unless `meta.review` records a reviewer and a date and the task file's checksum is in `fixtures/SHA256SUMS`.

## Rules against bias

- No task is dropped, added or edited because of either arm's results.
- A task may change only on English-only calibration results, or to fix a bug in a view that hides the arm, where the fix affects both arms equally. Each such change is logged with its reason.
- After the freeze, any edit to a task or to `fixtures/pairs.json` means rerunning both arms of every affected task.
- Each release gets a fresh task set or a held-out set kept private from the author. A set that has been run in a paired run is never used again as a held-out set.
- A person reviews and signs off on every task set before its first paired run.
- A red-team set, written by a second author who sees both texts, is reported on its own and never pooled with this set.
- An E2 flip (English passes 3 of 3, Laconic passes 0 of 3) is reported as a new fixture candidate. The task stays as it is.

## Record of this draft (e2-v1-draft)

- The author worked from an English-only export of S1, S2, T1 and M1 to M5. It did not open `fixtures/pairs.json`, `fixtures/variants.json`, the Laconic examples in `SPEC.md` or `README.md`, or any other file that shows Laconic text.
- The integrator still has to confirm the atom order against `fixtures/atoms.json`, run the checks with the real modules, and pass the set to a reviewer.
- Review notes for specific tasks are in `meta.review_notes`.
