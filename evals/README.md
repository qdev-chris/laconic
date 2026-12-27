# Evaluation protocol

Laconic passes for a model when tests E1 to E4 all pass on that model. E1 has been run 5 times on 2026-12-21, on 3 Claude models. The first 3 runs expanded each fixture once. By the proposed bar `claude-opus-5-5` met it in its 1 run of those, `claude-sonnet-5-5` met it in 3 of 3, and `claude-haiku-5-5` missed it in 2 of 3. The 4th run expanded each fixture 5 times and used new atom lists. In that run `claude-haiku-5-5` met the bar, and `claude-opus-5-5` and `claude-sonnet-5-5` each missed it on 1 critical failure. The `claude-sonnet-5-5` failure came from an M3 fixture line that has since been fixed. The 5th run used the fixed fixtures, and all 3 models met the bar, each with 555 of 560 atoms present and 0 critical failures; every loss was the M3 actor. Under a stricter reading, where a changed must, should, or may also fails, no model passed that run. `claude-opus-5-5` was the judge, so it judged its own expansions. Fixture M3 changed on 2026-12-22 to name the actor, and the full E1 set has not been rerun since. These results are provisional. No person has checked the judgments, and the first run's judge did not test modal strength (see [the note on the first 3 runs](results/2026-12-21-e1-three-runs.md), [the note on the 5-expansion run](results/2026-12-21-e1-five-expansions.md), and [the note on the run on the fixed fixtures](results/2026-12-21-e1-fixed-fixtures.md)). E2 has run on the English texts only, to calibrate its tasks. No paired run of Laconic against English has been made, because the task set awaits a person's review (see [Running E2 and E3](#running-e2-and-e3)). E4 has not been run. The E1 and E4 pass bars are proposals that have not been adopted. The owner fixed the E2 and E3 bars on 2026-12-21, before any paired run ([e2/PLAN.md](e2/PLAN.md), sections 2, 3 and 11).

| ID | Question | Method | Pass bar |
| --- | --- | --- | --- |
| E1 | Round trip: did any content get lost? | A model that has not seen this spec expands each Laconic text into English. A judge lists every content atom in the original English (fact, number, name, negation, condition, reason) and marks it present, changed, or missing in the expansion. A human checks 20% of the judgments. | 0 missing or changed negations, numbers, names, or conditions. At least 98% of all atoms present. |
| E2 | Task parity: do agents perform the same? | Run the agent's existing eval set twice, once with the English prompt and once with the Laconic prompt. Same model and settings, paired by task, at least 100 tasks, 3 runs each. | Lower bound of the 95% confidence interval for the change in task success above -2 points. |
| E3 | Net cost: does the total bill go down? | Record fresh input, cached input, and output tokens for both arms, for sender and receiver. | Dollars per completed task lower with Laconic. Receiver output tokens up no more than 5%. |
| E4 | Register: does the style leak to people? | Sample 50 human-facing outputs from the Laconic arm. | All 50 written in complete English sentences. |

## Running E1

`tools/eval-e1.js` runs E1 against the Claude API. A model under test can also run on Amazon Bedrock (see [Models on Amazon Bedrock](#models-on-amazon-bedrock)). It makes 3 kinds of call:

1. **Expand.** The model under test gets 1 Laconic fixture and a short instruction to rewrite it as plain English. The instruction contains no rule from the spec. An expansion that copies the fixture is an error and is never judged.
2. **List atoms.** A judge model lists the content atoms of the English original, each tagged as a fact, number, name, negation, condition, or reason. For each atom it also gives the exact words of the original and the strength the original gives it: must, should, may, or none. This runs once per distinct English text, so a candidate fixture and its control share 1 list.
3. **Judge.** The judge marks each atom present, changed, or missing in the expansion, and names the strength the expansion gives it. It also lists statements the expansion added. The judge never sees the Laconic text. It is sent each atom with its kind and the words of the original. The strength label of the atom list is left out, so the judge has no label to repeat.

Calls 1 and 3 repeat `--runs` times per fixture, per model, because the same model can read the same fixture differently from one call to the next. The default is 1. The proposed number for a result is 5.

### Reusing atom lists

The judge writes a new atom list in each run, and 2 lists for the same text can split and label it differently. `--atoms <file>` loads atom lists from a file, so that several runs are judged on the same atoms. The file can take 3 shapes:

- a result file written by the harness, whose `atomsByPair` holds the lists;
- a JSON object with `atomsByPair` and `meta.atomsMadeFor`, such as `fixtures/atoms.json`;
- a JSON object of pair id to atom list.

Each atom needs `kind`, `modal`, `text`, and `quote`. Other fields, such as `id` and `flags`, are dropped. A list is matched by pair id, or by the id of the fixture a candidate is a variant of. The judge writes the lists for the pairs the file does not cover, and a file that covers no pair of the run exits 2.

Every result file records in `meta.atomsMadeFor` the checksum of the pairs file its atom lists were made for:

- Lists the judge wrote in the run are made for that run's pairs file.
- When every list came from the file, the result keeps what the file says.
- Lists from a file made for another pairs file are made for none (`null`). A result written from them cannot be given to `--atoms` again to make a full result.

A file of reviewed lists can name both fixture files with a list of checksums, `"meta": {"atomsMadeFor": ["<sha of pairs.json>", "<sha of variants.json>"]}`, next to its `atomsByPair`. Any other value of `atomsMadeFor` exits 2. A result file written before `atomsMadeFor` existed counts as made for the pairs file it ran. A run on `fixtures/pairs.json` with atoms from a file made for another pairs file gets `-partial` in its name and is not an E1 result. A run on `fixtures/variants.json` with such a file gets `-candidates-partial`. The banner of the report names every reason a run is not a full run, and the Atom lists row says when the file does not record that its lists were made for this pairs file.

Before the plan is printed and before any API call, each list the run would use gets the checks that need no model. A malformed list stops the run with exit 2 and a message that names the pair and the problem, such as "atom 1 is malformed: it has no modal". This refuses result files written before atoms had a strength and a quote, such as the first run of 2026-12-21.

### fixtures/atoms.json

`fixtures/atoms.json` holds curated atom lists for the fixtures of `fixtures/pairs.json`. A candidate in `fixtures/variants.json` uses the list of the fixture it is a variant of. A model wrote the lists and a model reviewed them. No person has reviewed them. Its `meta.atomsMadeFor` names the checksums of `pairs.json` and `variants.json`, so a run on either file with these lists can be a full result or a full candidate run. When either file changes, its checksum no longer matches and a run with these lists on it is `-partial` or `-candidates-partial` until the lists are checked and the checksums updated. The lists changed after the runs of 2026-12-21: the S1 atom "You are only allowed to read." went from may to none, and the M3 and P2 fixtures changed (see `meta.note` in the file). Results from before that change are not comparable with later ones.

The `eval-e1` workflow has an input named `atoms` that defaults to `fixtures/atoms.json`. To have the judge write fresh lists, clear that input on GitHub, or leave out `--atoms` on your machine. The proposed end state is 1 atom list per fixture that a person has reviewed.

### Checks by code

Code checks the judge's atoms before they are used. An atom is flagged when:

- its quote is not in the original;
- it claims a strength and the sentence it quotes has no word of that strength;
- it claims no strength and its own quote holds a must, should, or may word;
- it claims no strength and the sentence it quotes has more words of a strength than the other atoms quoting that sentence claim;
- it claims a strength whose word is in the sentence and outside its own quote, and other atoms of the sentence claim that word ("modal is X but the word is outside the quote and other atoms of the sentence claim it");
- its own text holds a word of another strength than its label.

The checks for a strength claimed with no word read a wide list of words. Must is must, never, shall, required, requires, have to, has to, need to, or a prohibition with may not, cannot, can't, not allowed, not permitted, forbidden, or prohibited. Should is should, avoid, ought to, or recommended. May is may (without "not"), can (without "not" or "'t"), optional, optionally, allowed (without "not" before it), or free to. The checks of an atom with no strength, and of an atom's own text, read only the words that mark a strength without doubt (`STRONG_WORDS` in the script): must, shall, never, required, have to, and has to for must; should, ought to, recommended, and avoid for should; and may (without "not") for may. Flagged atoms stay in the run and are listed in the report with a column for a person to fill in.

Code decides whether a strength changed. The judge names the strength it finds in the expansion, and code compares it with the atom's label. Code also checks the words of each sentence that holds the judge's evidence, and marks the row "Words agree: no" when they do not match what the judge reported. Each sentence of the evidence, and each part of it between "...", is looked for on its own, so evidence quoted across a sentence end finds its sentences. The judge and the code use the same list of strength words. When the judge says a must, should, or may was kept and none of those sentences holds a word of that strength, code counts the row as a stated strength change (`label_in_words: false` in the JSON file), and its "Words agree" cell says "no; counted as a change".

### What the report counts

The report counts 4 things that are not part of the proposed pass bar:

- **Stated strength changed:** the original states a must, should, or may, and the expansion gives the same content at another strength or with none. SPEC.md section 3.3 treats strength as content. The proposal is that this becomes a critical failure once the judge is shown to be reliable on it, and the spec owner has not adopted that. The report has a column, "Pass if a stated strength change also fails", for that reading. That column counts only the changes the checks by code support: the atom passed the atom check, the words of the expansion agree with the judge, and the Laconic fixture holds a word of that strength. A strength the judge says was kept, on sentences with no word of it, counts too when the atom passed the atom check and the fixture holds the word. Its row in the report says "kept by the judge; words do not hold the strength". When the fixture holds no such word, the fixture lost the strength before any model read it.
- **Strength added:** the original has no modal and the expansion has one. A model that turns a short line into a sentence often writes "should". The proposal is to report these and keep them out of the bar.
- **Atoms not present in most expansions:** atoms of any kind that were changed or missing in more than half of the expansions of their fixture. The pooled 98% share can hide an atom that is lost every time. Whether such an atom fails a model is a decision the spec owner has not made.
- **Possible additions:** statements the judge says the expansion added. The judge works from the atom list and the words each atom quotes, so a row can also mean the atom list left something out. The Per pair table gives the sum for each pair, or "-" for a result file written before the judge listed additions.

In the first run a weaker or stronger rule counted as changed, so the pass column of a later run is not comparable with that run's. The runs of 2026-12-21 reported "Modal changes" as 1 count; the script splits that count into the 2 kinds above when it renders those files.

Code then applies the pass bar to all expansions together. A critical failure in 1 expansion fails the fixture and the model, and the report shows how many expansions of each fixture had one. A model passes only when every expansion of every one of its pairs was scored. A run that stops early exits 1, and so does a run where any model misses the bar.

### Cost and commands

Every run spends API credits. `--max-usd` (default 20) stops the run before the estimated spend passes the cap, and `--dry-run` prints the plan and an estimated upper cost without calling the API.

```
node tools/eval-e1.js --models claude-sonnet-5-5,claude-haiku-5-5 --dry-run
node tools/eval-e1.js --models claude-sonnet-5-5,claude-haiku-5-5 --runs 5
node tools/eval-e1.js --models claude-sonnet-5-5 --only S2,M3 --max-usd 2
node tools/eval-e1.js --models claude-haiku-5-5 --pairs fixtures/variants.json --runs 5 --atoms fixtures/atoms.json
```

To run it on your machine, set `ANTHROPIC_API_KEY` in your shell first. To run it on GitHub:

1. Add a repository secret named `ANTHROPIC_API_KEY` under Settings, Secrets and variables, Actions.
2. Open the Actions tab, pick the `eval-e1` workflow, and click Run workflow.
3. When the run ends, read the report on the run's summary page. The result files are in the `e1-results` artifact and on the `e1-results` branch (see [Result files](#result-files)).

A fork needs its own secret: GitHub does not share secrets with forks.

### Models on Amazon Bedrock

The harness can run a model hosted on Amazon Bedrock as a model under test. The first such model is Amazon Ergo, an open-weight model. The judge stays a Claude model on the Claude API, and a `bedrock:` id given to `--judge` exits 2.

**Naming.** Write a model on Bedrock as `bedrock:<model-id>`. The owner of the run takes the model ID from the model catalog of the Bedrock console, in the region the run uses. This page does not give the ID of Amazon Ergo. The harness splits the name at the first colon only, so an ID with colons of its own, such as `amazon.example-v1:0`, stays whole. An inference profile ID or ARN works the same way. Every id without the prefix goes to the Claude API. The report and the JSON file keep the full `bedrock:<model-id>`. In file names, each character other than a letter, a digit, `.`, `+`, `-`, or `_` becomes `_`, so `bedrock:amazon.example-v1:0` is written as `bedrock_amazon.example-v1_0`. A models part longer than 120 characters is shortened (see [Result files](#result-files)).

**Price.** The cap needs a price for every model, and the price table in the script holds Claude models only. Pass `--price bedrock:<model-id>=<input>,<output>`, in US dollars per million input and output tokens, from the Amazon Bedrock pricing page. `<input>:<output>` also works. Repeat `--price` for each model. It can also change the price of a Claude model for 1 run. A `bedrock:` model with no price exits 2 before any call, with a message that names the model. The plan and the worst-case estimate use the prices given. The first table of the report lists each one, marked as supplied by the person who ran it. The JSON file holds the price of every model of the run in `meta.prices`, and the models priced with `--price` in `meta.pricesSupplied`.

**Region and credentials.** `--aws-region`, or else the `AWS_REGION` variable, names the region. A run with a `bedrock:` model and no region exits 2, except a dry run. Credentials come from the default AWS SDK chain, which reads environment variables, a shared profile, or a role. The harness loads `@aws-sdk/client-bedrock-runtime` only when a `bedrock:` model is in the run.

**The call.** The harness calls the Converse API. The model gets the same instruction as a Claude model, as the system prompt, and the fixture as the user message, with the same output limit of 16,000 tokens. The expansion is the text of the reply's text blocks, and reasoning blocks are left out. A stop other than `end_turn`, such as `max_tokens`, `guardrail_intervened`, or `content_filtered`, is an error for that pair. Usage counts against the cap the same way as on the Claude API. A failed Bedrock call (missing credentials, no access, throttling that outlasts the SDK's retries, or an outage) ends that model and leaves it incomplete. The other models run on. The cap and a cancel end the whole run, as before.

```
node tools/eval-e1.js --models claude-sonnet-5-5,bedrock:<model-id> \
  --price bedrock:<model-id>=<input>,<output> --aws-region <region> --dry-run
```

**On GitHub.** The workflow trades a GitHub OIDC token for short-term AWS credentials. The owner of the repository sets this up once:

1. In IAM, add an OpenID Connect identity provider with the URL `https://token.actions.githubusercontent.com` and the audience `sts.amazonaws.com`, if the account has none.
2. Create an IAM role whose trust policy lets only workflows of `qdev-chris/laconic-prompt-study` assume it:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Principal": {
           "Federated": "arn:aws:iam::<account-id>:oidc-provider/token.actions.githubusercontent.com"
         },
         "Action": "sts:AssumeRoleWithWebIdentity",
         "Condition": {
           "StringEquals": {
             "token.actions.githubusercontent.com:aud": "sts.amazonaws.com"
           },
           "StringLike": {
             "token.actions.githubusercontent.com:sub": "repo:qdev-chris/laconic-prompt-study:*"
           }
         }
       }
     ]
   }
   ```

   To allow runs from `main` only, use `StringEquals` with `repo:qdev-chris/laconic-prompt-study:ref:refs/heads/main`.
3. Give the role permission to call the model, and nothing else:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Action": "bedrock:InvokeModel",
         "Resource": "arn:aws:bedrock:<region>::foundation-model/<model-id>"
       }
     ]
   }
   ```

   The Converse API is authorized by `bedrock:InvokeModel`. A model reached through an inference profile also needs the profile's ARN, and the foundation model ARN in each region the profile routes to. The account also needs access to the model in the Bedrock console.
4. Save the role's ARN as a repository variable named `AWS_ROLE_ARN` under Settings, Secrets and variables, Actions, Variables. The ARN is not a secret.
5. Run the `eval-e1` workflow with `bedrock:<model-id>` in `models`, the region in `aws_region`, and `bedrock:<model-id>=<input>,<output>` in `prices`. Separate several prices with spaces.

The workflow decides whether a model is on Bedrock by the harness's rule. An id in `models` is on Bedrock when, after the white space before it is dropped, it starts with `bedrock:` in lower case. An id such as `Bedrock:amazon.example-v1:0`, or one with `bedrock:` in the middle, is not on Bedrock, and the harness stops on it because it has no price for a Claude model of that name. When a model is on Bedrock, a step checks that `AWS_ROLE_ARN` and `aws_region` are filled in and stops the run with a message if either is blank. Then `aws-actions/configure-aws-credentials` assumes the role. Its credentials come back as step outputs and are passed to the harness step only. The step that pushes to the `e1-results` branch unsets every `AWS_` variable before it runs. A run with Claude models only skips both steps and needs none of this.

**Reading the results.** A Claude model judges the expansions of a model from another family. A judge can read writing in the style of its own family more kindly, so a gap between a Claude model and a Bedrock model may come partly from the judge. Run the Claude models in the same run, under the same judge and atom lists, and treat the comparison as provisional until a person has done the human check.

### Result files

Each run writes a report and a JSON file with every expansion and judgment. Both are named `YYYY-MM-DD-HHMMSSZ-e1-<models>`, with the model ids joined by `+`, and a suffix. In `<models>`, each character other than a letter, a digit, `.`, `+`, `-`, or `_` becomes `_`. When that part is longer than 120 characters, as it can be with a long Bedrock ARN, the harness keeps its first 107 characters and adds `-` and the first 12 hex characters of the sha256 of the ids joined by `+`. The report and the JSON file keep the full ids. The suffixes:

- No suffix: a run on `fixtures/pairs.json`, or on a byte-identical copy of it, with no `--only`, whose checksum matches its line in `fixtures/SHA256SUMS`, and whose atom lists, if loaded with `--atoms`, were made for that file. Only this counts as an E1 result.
- `-partial`: a run with `--only`, a run on a pairs file that does not match its line in `fixtures/SHA256SUMS`, or a run on `fixtures/pairs.json` with atom lists made for another pairs file. The report has a banner that says it is not an E1 result.
- `-candidates`: a run on `fixtures/variants.json` that matches its checksum. The report has the same kind of banner.
- `-candidates-partial`: the same run with `--only`, or with atom lists made for another pairs file.

When a name is taken, for example by a run that ended in the same second, both files get the next free counter, `-2`, `-3`, and so on, so the report and the JSON file always share a name. On your machine the files go to `evals/results/`, or to the directory given with `--out`. The harness creates the directory when it is missing. The workflow writes each run to `evals/results/run-<run id>/`, and the `e1-results` artifact holds that directory only.

The workflow also commits that directory to the `e1-results` branch, under `runs/<run id>/`, in a step that runs after the harness whether it passed or failed, as long as the directory holds files. The branch shares no history with `main`. The first run creates it, and each later run adds 1 commit. The step pushes with the workflow's GitHub token and retries up to 5 times, with a fetch and a rebase between tries, when another run pushed first. It never gets the API key. To read the results on your machine:

```
git fetch origin e1-results
git show origin/e1-results:runs/<run id>/<file name>
```

`git worktree add ../e1-results origin/e1-results` checks out the whole branch next to your clone.

### Candidate fixtures

`fixtures/variants.json` holds 2 texts that tested a fix before it became a rule. Each one copies the English of fixture M3 in `fixtures/pairs.json`. The control M3-0 holds the M3 Laconic as it stood until 2026-12-22, and M3-a holds the line that replaced it. They are not part of the E1 set, the token counts, or the pass bar.

| Fixture | Changes | Tests |
| --- | --- | --- |
| M3-0 | none, the old M3 | Control for M3-a. |
| M3-a | `doing: evaluation, ...` becomes `doing: I run evaluation, ...` | Whether naming the actor stops a reader from adding one. `claude-sonnet-5-5` wrote "The team" in 3 of 3 runs. 1 change. |

A candidate is compared with its control from the same run, under the same instruction, judge, atom list, and number of expansions.

The candidates were first run on 2026-12-21 with 5 expansions per model (see [the note on that run](results/2026-12-21-e1-five-expansions.md)). M3-a cut the actor losses from 15 of 15 expansions to 3 of 15, and it lost the "not started" atom in 8 of 15 expansions, against 4 of 15 for M3-0. It was held for a retest. Both texts then took the fixed line `todo: write report (final step, not started)`, and the retest at 23:29 UTC (see [its note](results/2026-12-21-e1-m3-retest.md)) found the actor lost in 15 of 15 expansions of M3-0 and 2 of 15 of M3-a, with nothing else lost in either. On 2026-12-22 the owner adopted M3-a as fixture M3, with rule A7 in SPEC.md as the exception to section 3.1. The full E1 set has not been rerun since.

The same run tested candidates for M4 (M4-0 and M4-a, which named who chooses) and M5 (M5-0, M5-a, and M5-b, which stated the handoff in the value). The losses they targeted did not occur in 15 expansions of either control, so they were removed. Git history keeps them. M4 and M5 stay in the E1 set.

### The human check

The report lists the judgments for the human check the protocol requires. For each model that list holds:

- every atom not marked present;
- every atom marked present whose quoted evidence is not in the expansion;
- every atom whose strength changed;
- every atom whose strength the words of the expansion do not support ("Words agree: no"), and every row marked "kept by the judge; words do not hold the strength", whose cell says "no; counted as a change";
- every atom that failed the atom check.

The list is then filled to 20% of the model's judgments by hash. Possible additions and flagged atoms have their own tables, each with a column for the person to fill in. A result is provisional until a person has filled in the Human column of all 3 tables. Commit both files through a pull request.

Limits of this harness:

- Model output varies between calls. With `--runs 1` a pass or a fail rests on 1 expansion per fixture: `claude-haiku-5-5` read fixture M4 correctly in 1 run of 2026-12-21 and wrongly in 2.
- The 3 runs of 2026-12-21 used an earlier instruction to the model under test, which called the fixture a "note". 1 model answered fixture P1 with "The note says ...". The instruction no longer uses that word, so later runs are not strictly comparable with those 3.
- The judge is a model, and a judge can be wrong in either direction. The human check is the control on that. In the run of 2026-12-21 the judge misstated 4 of 102 atoms, and a second read found 3 modal changes it had not tested. The atom check and the strength verdict were added because of that run.
- The word lists can miss a strength written another way. "recommend" is not a should word, because the prompts call "I recommend option 2" the writer's advice and a fact, and fixture M4 holds such a line. So when an expansion writes a should as "We recommend the search tool" and the judge says the should was kept, code counts a stated change that the checks support, and the row goes to the human check. The must list reads "cannot" and "can't" in a fact, as in "this cannot fail", as a must.
- The atom check and the "Words agree" check compare words. They cannot tell that an atom left out a scope word such as "always", or that the original has content no atom covers. They can flag a correct atom, for example when a sentence holds 2 rules of different strength.
- Before the word checks read a sentence, code removes words that look like a strength and are not one. It removes "May" after in, of, on, by, until, since, before, after, early, late, or mid; "May" before a number; and a capital "May" after a lowercase letter, a digit, a comma, or a semicolon and a space. It also removes "should know", "should be aware", and "should note that", and counts "must never" as 1 word. It can miss the month at the start of a sentence with no number after it, as in "May was quiet", and it removes a capital "May" that is a real permission inside a title-cased line, as in "Users May Delete Drafts".
- When the judge model is also a model under test, it judges its own expansions. Pick a different judge where you can.
- The dollar figure is an estimate from token usage and a price table in the script.

## Running E2 and E3

`tools/eval-e2.js` runs E2 (task parity) and E3 (net cost) together against the Claude API. It has run on the English texts only, to calibrate the tasks ([first](results/2026-12-21-e2-calibration.md) and [second](results/2026-12-22-e2-second-calibration.md) calibration). No paired run has been made. Its task set is a draft that awaits a person's review. [e2/PLAN.md](e2/PLAN.md) is the pre-registration. It fixes the test, the bars, the sizing rule and the owner decisions before any paired run, and this section only says how to run the stages.

Each task puts 1 fixture text into a small agent and grades what the agent does with code. Profile R is a research agent with S1 in its system prompt and T1 as the description of its `kb_search` tool. Profile H is the same agent with S2 in its system prompt in place of S1. Profile W is a worker that gets an M1 to M5 message as its user turn. The tool results come from scripted stubs, so nothing outside the harness is touched. The 2 arms of a task differ only in the slot that holds the fixture text. The agent makes at most 1 tool call per model call, so the checks can tell which call came first. A task passes a run when all its checks pass on the tool calls and the final answer.

The files:

- `evals/e2/tasks.json` holds the 155 tasks, each with its checks, its stubs, a pass trace and a fail trace. `meta.status` is `draft` and `meta.review` is null until a person signs off.
- `evals/e2/profiles.json` holds the 3 agent profiles, their tools and their default tool results.
- `evals/e2/author-prompt.md` is the frozen prompt and procedure the drafting model followed. The model saw the English texts only.
- `tools/e2/` holds the checks, the stub simulator, the statistics and the price formulas.
- `tools/count-claude.js` counts each fixture on each model with the free token-counting endpoint and writes `fixtures/counts-claude.json`. E3 uses those counts for the sender side of messages. The repository holds the counts for `claude-haiku-5-5` and `claude-sonnet-5-5` from 2026-12-22, taken on the current fixtures. If a fixture changes, the runner ignores the file and counts afresh, or estimates in a dry run, until `npm run counts:claude` rewrites it. The workflow writes the file again on each run and keeps it with the results.

### Stages

| Stage | What it runs | Task set | Cap per command |
| --- | --- | --- | --- |
| `smoke` | 10 seeded tasks, or at most 10 named with `--only`, 1 run, to see that requests, stubs and grading work | draft allowed | $10 |
| `calibrate` | every task, English arm only, 1 run, to fix checks and difficulty without seeing a Laconic result | draft allowed | $10 |
| `paired-pilot` | 30 seeded tasks, both arms, 3 runs, with the A/A and LOSSY checks; gives σ̂ for the sizing rule. With `lossy`, 14 more tasks run the English and LOSSY arms only | reviewed only | $10 |
| `full` | the other 125 tasks, both arms, 3 runs | reviewed only | $75 |

```
node tools/eval-e2.js --stage smoke --models claude-haiku-5-5 --dry-run
node tools/eval-e2.js --stage smoke --models claude-haiku-5-5
node tools/eval-e2.js --stage calibrate --models claude-haiku-5-5,claude-sonnet-5-5 --max-usd 4
node tools/eval-e2.js --stage paired-pilot --models claude-haiku-5-5 --arms english,laconic,aa,lossy
node tools/eval-e2.js --stage full --models claude-sonnet-5-5 --max-usd 20
node tools/eval-e2.js --stage full --models claude-opus-5-5 --confirm-opus --max-usd 40
```

`npm run eval:e2 --` runs the same script. The other flags are `--runs`, `--arms` (`english`, `laconic`, `aa` for a second English arm, and `lossy`), `--only` for task or fixture ids of the stage, `--seed`, `--resume <result file>` to finish an interrupted run, and `--out`. `node tools/eval-e2.js -h` lists them all.

### Cost and gates

[e2/PLAN.md](e2/PLAN.md), section 10, gives the cost of each command. The whole pilot is about $5.20 against a $10 cap, and the full run on 125 tasks about $21.40 against a $75 cap. `--max-usd` caps 1 command, so before each new command pass the dollars left of the $10 or the $75. On a resume the cap covers the whole result, so pass the dollars left plus the spend recorded in the result it resumes. The runner prints that spend, and its cost gate prices only the trials left to run. The models of 1 command share the cap. The runner prints an expected cost, a high figure for longer thinking, and a worst case before any call. Every paid run needs the owner's go-ahead.

The runner refuses to start, with exit code 3, when:

- `fixtures/pairs.json` differs from the checksum the task set was written for, or from its line in `fixtures/SHA256SUMS`;
- the stage is `paired-pilot` or `full`, and `tasks.json` has no review record, its checksum is not in `fixtures/SHA256SUMS`, or the checksums it records for `profiles.json` and `atoms.json` differ from their lines there;
- `--only` names a task outside the stage, or selects more than 10 tasks for `smoke`, or `smoke` asks for more than 1 run;
- `--max-usd` is above the stage cap, or the expected cost is above `--max-usd`;
- a cached prefix counts under 512 tokens on a model, so it would not be cached;
- `--stage full` includes `claude-opus-5-5` without `--confirm-opus`. The owner decides on Opus after the Haiku and Sonnet results.

`calibrate` runs the English arm only, and `full` runs English and Laconic only.

A transport error that outlasts 4 retries becomes an error trial, which the analysis leaves out. `--resume` with the result file reruns those trials and keeps the rest, as long as the stage, models, seed, runs, arms, `--only`, task set, profiles and fixtures match. A paired-pilot or full run with `--only`, an early stop or errors left is named `-partial` and gives no verdict. It exits 1 after an early stop and 4 otherwise. Smoke and calibrate results keep their `-smoke` and `-calibrate` names. A run stops early at the cap, on a stop signal, or on any other error in the runner, and it writes the trials it has finished in each case. A failed analysis also writes the trials, and exits 1. An empty reply before the last scripted turn of a task is left out of the history, and the trial goes on.

### On GitHub

1. Add a repository secret named `ANTHROPIC_API_KEY`, as for E1.
2. Open the Actions tab, pick the `eval-e2` workflow, and click Run workflow. Choose the stage and fill in `models` and `max_usd`. `confirm_opus` allows Opus in the full stage. `resume_run` takes the id of an earlier eval-e2 run whose result to finish. Give it the same stage, models, runs, arms, only and seed as that run, and a `max_usd` that is the dollars left plus that run's recorded spend.
3. The workflow counts the fixtures on each model first, then runs the stage. The harness gets a stop signal after 330 minutes and writes what it has finished. A paired-pilot or full result is then named `-partial`. A smoke or calibrate result keeps its `-smoke` or `-calibrate` name. A later run can resume either.
4. The report, the JSON file and `counts-claude.json` are in the `e2-results` artifact and on the `e2-results` branch under `runs/<run id>/`. The branch works like `e1-results` (see [Result files](#result-files)).

### What the report holds

For each model, the E2 verdict (PASS, FAIL or INCONCLUSIVE) from the paired t-interval with the margin of 2 points, the BCa bootstrap cross-check, the sensitivity analyses, English success by fixture, and the per-check pass rates. For E3, on standing text and on messages separately, the dollars per completed task and the receiver output ratio, each with its 95% CI and an outcome of pass, fail or not shown in the warm regime, then the cold and measured regimes, a split into a deterministic and a stochastic part, token classes, calls per task and cache hits. A paired pilot adds the A/A and LOSSY checks and the sizing rule: σ̂, the n it gives, whether n is above 125, and the chance of a PASS at 125 tasks. Each model gets an outcome line. The runner exits 0 when every model has a pass, 1 when a model fails a bar or the run stopped early, 2 on a usage error, 3 when a gate refuses the run, and 4 when no model fails a bar but a model has no pass to act on, such as an INCONCLUSIVE verdict, an E3 bar on messages that is not shown, a failed A/A or LOSSY check, or a partial result. Smoke and calibrate exit 0 when they finish.

### Reviewing the task set

A person reviews every task and its checks before any paired run (owner decision 4 in [e2/PLAN.md](e2/PLAN.md)). The procedure is in [e2/author-prompt.md](e2/author-prompt.md). The [review page](https://qdev-chris.github.io/laconic-prompt-study/review.html) shows every task with only the English text, and a reviewer can send answers through the "Task review" issue form without Git or npm. The page shows the tool results of the 2 example runs and not the stubs, so a maintainer reads the stubs and then makes the edits below. For each task:

1. Read the English text of its fixture in `fixtures/pairs.json` and the atoms the task names in `fixtures/atoms.json`. Do not read the Laconic text while you review.
2. Read the scenario, the stubs and the checks. Confirm that the expected behaviour follows from the English text alone, and that the checks grade that behaviour and nothing more.
3. Read the pass trace and the fail trace. The fail trace should fail for the reason the loss of the atom would cause.
4. Fix or remove a task only for those reasons, and record each change in `meta.review_notes`.

`npm test` replays every pass and fail trace through the real checks, so a broken edit shows up at once. When the whole set is done, set `meta.review` to `{"reviewer": "<name or handle>", "date": "YYYY-MM-DD"}` and `meta.status` to `frozen`, run `npm run sums:write`, and open a pull request. A slice of tasks, such as 1 fixture, is a good first contribution ([GOOD_FIRST_ISSUES.md](../GOOD_FIRST_ISSUES.md)). The set counts as reviewed only when every slice is done.

## Laconic against brief English

This is not one of the 4 tests of the spec. It asks whether Laconic is shorter than a model's own brief English at the same meaning. [evals/brief/PLAN.md](brief/PLAN.md) fixes how it is run and read. `node tools/eval-brief.js --dry-run` prints the plan and its cost. On GitHub, run the `eval-e1` workflow with `test` set to `brief`.

**Result, 2026-12-24** ([report](results/2026-12-24-125606Z-brief-english.md), $3.55). Neither form of Laconic was 10 points shorter than brief English.

| Text | Fewer tokens than the original | Content atoms present |
| --- | ---: | ---: |
| Brief English, written by the models | 19.7% | 652 of 672 (97.0%) |
| Laconic, written by the models from the writer card | 16.9% | 636 of 672 (94.6%) |
| Laconic, the hand-made examples | 26.5% | 335 of 336 (99.7%) |

- The verdict under the plan is NOT COMPARABLE, which leaves the decision to the owner. It came up because brief English kept 2.7 points less than the hand-made examples. Brief English kept more than the Laconic the models wrote.
- The approval for this test said to stop at anything less than 10 points. The hand-made examples were 6.8 points shorter than brief English, and the models' own Laconic was 2.8 points longer.
- The hand-made examples were edited after earlier E1 rounds on these same texts and atoms. The brief English was a first attempt.
- One of the 60 Laconic rewrites, of the 8-token example P1, contained the model's own reasoning. Without P1, Laconic by the models saves 18.3% and brief English 19.7%.
- On the 3 standing texts (S1, S2, T1), Laconic by the models saved 19.5% and brief English 17.9%. It kept 96.3% of the atoms there, and brief English kept all of them.

## The same result with less context

Stage 1 of this plan ran in full on 2026-12-26, for $7.66 ([report](results/2026-12-26-125136Z-read-full.md)). Claude Opus 5.6 and Sonnet 5.6 each have 3 usable image settings, and the small image with a list goes to stage 2 for both. With it, each read 287 of 288 codes and numbers, in 78% fewer input tokens than the text on the made-up texts and 75% fewer on the real files. From the small image without a list Opus 5.6 read 272 of 288 and Sonnet 5.6 read 235, so that setting is not usable. Claude Haiku 5.5 has no usable setting. A check of each answer against the exact strings of its text flagged all 71 codes and numbers that the 2 larger models got wrong. Each model saw each text in each form once, and the 12 real files are from this repo alone. Stage 2 is built and has not run. The plan asks whether Claude models read dense text drawn as images reliably, and whether an agent does the same work from short notes when it can open the originals. [evals/context/PLAN.md](context/PLAN.md) has the design, the rules and the cost. Stage 1, the reading test, is `tools/eval-read.js`: 36 made-up texts and 12 texts cut from real files, 6 forms, 3 models, 864 calls, scored by code. `node tools/pack.js FILE` applies the same idea to a document of your own, and [context/USE.md](context/USE.md) says how far the evidence goes. `npm run eval:read -- --stage full --dry-run` prints its size, and `--reanalyze` with a result file rebuilds its report without a model call. A full run is refused until a person has checked a sample of the texts. `node evals/context/cost.js` prints the expected cost, and `node evals/context/rules.js` simulates the rules. Those 2 call no model.

Stage 2 is `tools/eval-jobs.js`. A script builds 20 long jobs of 12 episodes and about 180,000 characters. Claude Opus 5.6 and Sonnet 5.6 answer 6 questions on each job from 5 records of it: the full history, the built-in compaction of the Claude API, notes, the same notes with a tool that opens an episode, and the history as small images with a list. Code scores the answers, and 40 of the 120 answers of an arm need an exact code or number.

The report gives each model 1 of 5 outcomes: NO VERDICT when the full history has fewer than 96 of 120 right, TOO EASY when every arm that ran has at least 114, and then CONTINUE, USE WHAT EXISTS or STOP. A failed cell leaves the run without a verdict until a resume. A summary or a set of notes that fails again on the resume counts as not right. When an outcome hangs on 2 answers or fewer, the report says to run that model a second time before acting on it. That repeat costs about $49 for Opus 5.6 or $24 for Sonnet 5.6 and needs its own budget.

| Command | What it does |
| --- | --- |
| `npm run eval:jobs -- --stage smoke --dry-run` | Prints the size and the expected cost, about $7 for smoke and $73 for full. It makes no call |
| `node tools/context/review-jobs.js FILE.html` | Writes the page on which a person checks 3 of the 20 jobs. The full stage is refused until `evals/context/jobs-review.json` records an approval |
| `npm run eval:jobs -- --stage smoke --max-usd 8` | A paid trial on 2 practice jobs. It gives no verdict and projects the cost of the full stage |
| `npm run eval:jobs -- --stage full --max-usd 80` | The full stage. `--resume FILE` goes on from a partial result, or from the journal of a run that was killed |
| `npm run eval:jobs -- --stage full --model claude-opus-5-6 --max-usd N` | 1 model alone, to repeat a close result. N is the budget approved for the repeat |
| `npm run eval:jobs -- --reanalyze FILE` | Rebuilds the report of a stored result without a model call |

On GitHub, run the `eval-relay` workflow with `test` set to `jobs`. The default of `models` runs both models, and `claude-opus-5-6` or `claude-sonnet-5-6` runs that one alone. Each paid run needs the owner's go-ahead. [Section 11 of the plan](context/PLAN.md#11-stage-2-as-built-2026-12-26) says what the owner approved, what was settled during the build and what is still proposed.

## The relay experiment

This is not one of the 4 tests of the spec. It asks whether a guess stays marked as a guess when agents pass it on, in plain English, tagged English, Laconic and JSON. [evals/relay/PLAN.md](relay/PLAN.md) fixes how it is run and read. The tune stage has run, without Laconic. In 336 chains no tagged guess or gap turned into a fact, and no setting met the rule for the full run, so none has been made. The hedges stage then compared plain hedges with tags. 1 of 336 hedged guesses and gaps turned into a fact and 0 of 336 tagged ones, which is no clear difference. No person has read the 48 reports.

To review the reports, read `evals/relay/reports.json` against the 10 rules in [evals/relay/authoring.md](relay/authoring.md). Fix what is wrong, set `meta.review` to `{"reviewer": "<name or handle>", "date": "YYYY-MM-DD"}`, run `npm run sums:write` and open a pull request. A reviewer should not have written the reports.

```
node tools/eval-relay.js --stage tune --models claude-haiku-5-5 --settings r6c9x1200n --max-usd 5 --dry-run
node tools/eval-relay.js --stage tune --models claude-haiku-5-5 --settings r6c9x1200n --max-usd 5
node tools/eval-relay.js --stage hedges --models claude-haiku-5-5
node tools/eval-relay.js --stage smoke --models claude-haiku-5-5
node tools/eval-relay.js --stage full --models claude-haiku-5-5 --max-usd 10
```

The first command prints the plan and its cost and spends nothing. The tune stage chooses how hard the test is, on 8 practice reports and without Laconic. The hedges stage compares plain hedges with tags on the same practice reports, also without Laconic. The smoke stage runs 2 practice reports in all 4 formats. The full stage is refused until the settings are chosen and the reports have been reviewed. The `eval-relay` GitHub Actions workflow runs the same commands and saves the results to the `relay-results` branch. A run that stops part way can be finished with `--resume <file>`, or with the workflow's `resume_run` input.

## Why E3 exists

A 2026 preprint, [CAVEWOMAN](https://arxiv.org/abs/2606.24083), tested 8 models on 5 datasets. Compressing what models wrote cut cost, but compressing what they read raised net cost, because models wrote longer answers to compensate and accuracy fell. That study compressed question text mechanically. Laconic is written under a lossless rule and aims at light compression, which may avoid the effect. Only E2 and E3 can show whether it does.

## Sample size

E2 needs at least 100 paired tasks. [JetBrains](https://blog.jetbrains.com/ai/2026/07/speak-to-ai-agents-like-cavemen-tosave-tokens/) ran 82 clean paired tasks on a similar terse-output skill and could not tell a 0.015 quality gap from noise.

## Results

The E1 harness writes its own report and JSON file to `evals/results/`. Commit them as written. For a full evaluation of 1 model (E1 to E4), save a summary as `evals/results/YYYY-MM-DD-<model>.md`, starting from [TEMPLATE.md](results/TEMPLATE.md), and copy the E1 numbers from the harness report. Every failure in E1 or E2 becomes a new fixture, with the rule that caused it.
