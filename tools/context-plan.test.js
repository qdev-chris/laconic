'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { imageTokens, textTokens, stage1, stage2, stage2Parts, proseSaving, SIZES, ASSUMED, JOBS } = require('../evals/context/cost.js');
const read = require('./eval-read.js');
const harness = require('./eval-jobs.js');
const { makeJobs, EPISODES } = require('./context/jobs.js');
const page = require('./context/page.js');
const { mulberry32 } = require('./e2/stats.js');
const exact = require('./context/exact.js');
const { stage1Verdict, stage1Overall, marksFor, stage2Verdict, stage2Outcome } = require('../evals/context/rules.js');

test('image tokens follow the page limits and beat text at both sizes', () => {
  assert.equal(imageTokens(600, SIZES.small), 64); // 224 x 224 px
  for (const chars of [600, 6000, 24000, 180000]) for (const size of Object.values(SIZES)) assert.ok(imageTokens(chars, size) < 0.6 * textTokens(chars));
});

test('the expected cost of each stage is under its proposed cap', () => {
  const one = ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5'].map((m) => stage1(m));
  // 36 made-up texts and 12 real files, in 6 forms, for 3 models.
  assert.equal(one.reduce((a, r) => a + r.calls, 0), 864);
  assert.ok(one.reduce((a, r) => a + r.usd, 0) < 10);
  // Also when the image forms make the models write 5 times as much.
  assert.ok(['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5'].reduce((a, m) => a + stage1(m, 5).usd, 0) < 18);
  const two = ['claude-opus-5-6', 'claude-sonnet-5-6'].flatMap((m) => Object.values(stage2(m)));
  assert.ok(20 * two.reduce((a, r) => a + r.usd, 0) < 80);
});

test('stage 1 verdicts at the marks', () => {
  const text = { exact: 216, facts: 108, invented: 0 };
  const v = (exact, facts, invented, saved = 0.6) => stage1Verdict(text, { exact, facts, invented }, saved);
  assert.equal(v(212, 104, 4), 'USABLE');
  assert.equal(v(211, 108, 0), 'UNCLEAR');
  assert.equal(v(216, 108, 8), 'UNCLEAR');
  assert.equal(v(207, 108, 0), 'NOT USABLE');
  assert.equal(v(216, 108, 0, 0.39), 'NOT USABLE');
});

test('the saving against ordinary English prose is smaller than the saving measured on the made-up texts', () => {
  const pct = (x) => Math.round(100 * x);
  assert.deepEqual([pct(proseSaving('small').measured), pct(proseSaving('small').prose)], [81, 76]);
  assert.deepEqual([pct(proseSaving('medium').measured), pct(proseSaving('medium').prose)], [69, 61]);
});

test('the marks of a set follow its counts, and the first marks are unchanged', () => {
  assert.deepEqual(marksFor({ exact: 216, facts: 108, worked: 108, invented: 108 }), { exact: 4, facts: 4, worked: 4, invented: 4 });
  assert.deepEqual(marksFor({ exact: 216, facts: 108, worked: 0, invented: 108 }), { exact: 4, facts: 4, invented: 4 });
  // The share of the real set would be 1 for each kind. No mark is under 3.
  assert.deepEqual(marksFor({ exact: 72, facts: 36, worked: 0, invented: 36 }), { exact: 3, facts: 3, invented: 3 });
  assert.deepEqual(marksFor({ exact: 18, facts: 9, worked: 9, invented: 9 }), { exact: 3, facts: 3, worked: 3, invented: 3 });
});

test('worked answers count like facts, and each set has its own verdict', () => {
  const marks = marksFor({ exact: 216, facts: 108, worked: 108, invented: 108 });
  const text = { exact: 216, facts: 108, worked: 108, invented: 0 };
  const v = (worked, exact = 216) => stage1Verdict(text, { ...text, worked, exact }, 0.6, marks);
  assert.deepEqual([v(104), v(103), v(100), v(99)], ['USABLE', 'UNCLEAR', 'UNCLEAR', 'NOT USABLE']);
  assert.equal(v(104, 212), 'USABLE');
  assert.equal(v(108, 211), 'UNCLEAR');
  const real = marksFor({ exact: 72, facts: 36, invented: 36 });
  const r = (exact, facts, invented, saved = 0.6) => stage1Verdict({ exact: 72, facts: 36, invented: 0 }, { exact, facts, invented }, saved, real);
  assert.deepEqual([r(69, 33, 3), r(68, 36, 0), r(72, 30, 0), r(72, 36, 6), r(65, 36, 0), r(72, 36, 7), r(72, 36, 0, 0.39)], ['USABLE', 'UNCLEAR', 'UNCLEAR', 'UNCLEAR', 'NOT USABLE', 'NOT USABLE', 'NOT USABLE']);
  assert.equal(stage1Overall(['USABLE', 'USABLE']), 'USABLE');
  assert.equal(stage1Overall(['USABLE', 'UNCLEAR']), 'UNCLEAR');
  assert.equal(stage1Overall(['UNCLEAR', 'UNCLEAR']), 'UNCLEAR');
  assert.equal(stage1Overall(['USABLE', 'NOT USABLE']), 'NOT USABLE');
  assert.equal(stage1Overall(['USABLE']), 'USABLE');
});

test('the simulation gives the pass rates that PLAN.md states', () => {
  const root = path.join(__dirname, '..', 'evals', 'context');
  const out = execFileSync(process.execPath, [path.join(root, 'rules.js')], { encoding: 'utf8' }).replace(/NOT USABLE/g, 'NOT_USABLE');
  const plan = fs.readFileSync(path.join(root, 'PLAN.md'), 'utf8');
  // The share of USABLE in 1 row of 1 block of the output.
  const usable = (block, row) => {
    const lines = out.split('\n');
    const from = lines.indexOf(` ${block}`);
    const line = lines.slice(from + 1).find((l) => l.startsWith(`  ${row}: `));
    return `${(/\bUSABLE (\d+)%/.exec(line) || [0, 0])[1]}%`;
  };
  const rows = ['the rule as first written, 36 made-up texts with 12 questions', 'made-up set, with worked answers', 'real set, each mark 3', 'both sets'];
  const good = rows.map((r) => usable('image as good as text', r));
  const worse = rows.map((r) => usable('image 5 points worse on exact strings', r));
  // The first rule keeps the figures it had before the real files and the worked answers.
  assert.deepEqual([good[0], worse[0]], ['91%', '4%']);
  assert.ok(plan.includes(`| Reads images as well as text | ${good.join(' | ')} |`), good.join(' '));
  assert.ok(plan.includes(`| 5 points worse on codes and numbers | ${worse.join(' | ')} |`), worse.join(' '));
  // The applied marks of the real set: the equal reader passes both sets about 86% of the time, and
  // the reader that is 5 points worse about 2%.
  const near = (pct, want, by) => Math.abs(parseInt(pct, 10) - want) <= by;
  assert.ok(near(good[3], 86, 3), good[3]);
  assert.ok(near(worse[3], 2, 2), worse[3]);
  assert.ok(parseInt(usable('image 10 points worse on exact strings', 'both sets'), 10) <= 1);
  // The share that each mark of 1 would have given, which is why the mark is 3.
  const strict = 'both sets, if each mark of the real set were 1 (not applied)';
  assert.ok(near(usable('image as good as text', strict), 60, 3));
  assert.ok(plan.includes(`With a mark of 1 for each kind, the equally good reader passed both sets ${usable('image as good as text', strict)} of the time`));
  assert.ok(plan.includes(`the equally good reader passes ${good[3]} of the time and the reader that is 5 points worse passes ${worse[3]} of the time`));
  // Stage 2 draws as it did before the floor and the ceiling.
  assert.match(out, /95%, 95%, 75%, 95%: USE WHAT EXISTS 89%, CONTINUE 9%, STOP 2%/);
  // Its table in the plan has a row for each case.
  const cases = [...out.matchAll(/^ {2}((?:\d+%, ){3}\d+%): (.+)\n {4}hangs on 2 answers or fewer: (\d+%)$/gm)].map(([, rates, outcomes, close]) => {
    const share = Object.fromEntries(outcomes.split(', ').map((x) => /^(.+) (\d+%)$/.exec(x).slice(1)));
    return `| ${[rates, ...['NO VERDICT', 'TOO EASY', 'CONTINUE', 'USE WHAT EXISTS', 'STOP'].map((k) => share[k] || '0%'), close].join(' | ')} |`;
  });
  assert.equal(cases.length, 8);
  assert.ok(plan.includes(`${cases.join('\n')}\n\n`), cases.join('\n'));
});

// The 12 real texts as built, in tokens: the text by the estimate of cost.js, the pages and the list as counted.
const REAL = read.loadTexts('full').filter((t) => t.set === 'real');
const total = (f, texts = REAL) => texts.reduce((a, t) => a + f(t), 0);
const built = {
  text: (texts) => total((t) => textTokens(t.text.length), texts),
  small: (texts) => total((t) => t.pages.small.reduce((a, p) => a + p.tokens, 0), texts),
  medium: (texts) => total((t) => t.pages.medium.reduce((a, p) => a + p.tokens, 0), texts),
  list: (texts) => total((t) => t.listTokens, texts),
};
const FORMS = { small: (x) => built.small(x), medium: (x) => built.medium(x), small_list: (x) => built.small(x) + built.list(x), medium_list: (x) => built.medium(x) + built.list(x) };
const fewer = (form, texts) => Math.round(100 * (1 - FORMS[form](texts) / built.text(texts)));
const PLAN = fs.readFileSync(path.join(__dirname, '..', 'evals', 'context', 'PLAN.md'), 'utf8');
// A sentence that PLAN.md must hold word for word. When a figure moves, the message gives the new sentence.
const quoted = (sentence) => assert.ok(PLAN.includes(sentence), `PLAN.md does not say: ${sentence}`);

test('PLAN.md quotes the calls and the cost that the dry run and cost.js print', async () => {
  const lines = [];
  const none = path.join(__dirname, 'no-such-review.json');
  assert.equal(await read.main(['--stage', 'full', '--dry-run'], { print: (x) => lines.push(x), printErr: (x) => lines.push(x), files: { review: none } }), 0);
  const [, calls] = /, (\d+) calls to make\./.exec(lines.join('\n'));
  const [, dry] = /Expected about \$(\d+\.\d\d) /.exec(lines.join('\n'));
  const out = execFileSync(process.execPath, [path.join(__dirname, '..', 'evals', 'context', 'cost.js')], { encoding: 'utf8' });
  const [, usd] = /\n {2}total \$(\d+\.\d\d)\n/.exec(out);
  const [, five] = /total if the image arms write 5 times as much \$(\d+\.\d\d)\n/.exec(out);
  assert.equal(out.match(/: (\d+) calls, /g).reduce((n, m) => n + Number(/\d+/.exec(m)[0]), 0), Number(calls));
  quoted(`The full stage now makes ${calls} calls: 48 texts, 6 forms, 3 models. The dry run expects about $${dry}, and \`cost.js\` about $${usd}, against about $5 before.`);
  quoted(`If the image forms made the models write 5 times as much, \`cost.js\` expects about $${five}.`);
  quoted(`| 4 | Stage 1: ${calls} calls | about $${Math.round(Number(dry))} | $18 |`);
  // No other dollar figure for stage 1 is left over from an earlier count.
  assert.deepEqual(PLAN.match(/(?:dry run expects|`cost\.js`) about \$[\d.]+/g), [`dry run expects about $${dry}`, `\`cost.js\` about $${usd}`]);
  // The 2 estimates are made in different ways and stay close, and both are far under the cap.
  assert.ok(Math.abs(Number(dry) - Number(usd)) < 0.1 * Number(dry), `${dry} against ${usd}`);
  assert.ok(Number(five) < 18);
});

test('PLAN.md quotes the tokens and savings of the real files as they are built', () => {
  const n = (x) => x.toLocaleString('en-US');
  quoted(`the 12 real texts are about ${n(built.text())} tokens as text, ${n(built.small())} as small images (${fewer('small')}% fewer) and ${n(built.medium())} as medium images (${fewer('medium')}% fewer)`);
  quoted(`Their lists hold ${n(total((t) => t.list.length))} of the ${n(total((t) => t.listFound.length))} exact strings found, about ${n(built.list())} tokens, so the small image with the list saves about ${fewer('small_list')}% and the medium image with the list about ${fewer('medium_list')}%.`);
  // Each form of each text, to see which ones are near the mark of 40%.
  const each = (keep) => REAL.flatMap((t) => Object.keys(FORMS).filter((f) => keep(t, f)).map((f) => fewer(f, [t])));
  const range = (xs) => `${Math.min(...xs)}% to ${Math.max(...xs)}%`;
  const source = (form) => (t, f) => t.kind === 'code' && f === form;
  quoted(`Per text, the medium image saves ${range(each(source('medium')))} of a source file, and the medium image with the list ${range(each(source('medium_list')))}. Every other form of every text saves ${Math.min(...each((t, f) => !(t.kind === 'code' && f.startsWith('medium'))))}% or more.`);
  // What the plan concludes from them: over the 12 files every image form passes the mark of 40%.
  quoted('So over the 12 files every image form should pass the mark of 40%, and a source file on its own may miss it at medium size.');
  for (const f of Object.keys(FORMS)) assert.ok(fewer(f) >= 45, `${f} ${fewer(f)}%`);
  assert.ok(Math.min(...each(source('medium_list'))) < 40);
});

test('cost.js prices the real files as they are built', () => {
  // Its formula is for lines that run on. The real files cost this many times as much.
  const formula = (size) => total((t) => imageTokens(t.chars, SIZES[size]));
  for (const size of ['small', 'medium']) {
    const ratio = built[size]() / formula(size);
    assert.ok(Math.abs(ASSUMED.realImage[size] - ratio) < 0.03, `realImage.${size} is ${ASSUMED.realImage[size]}, and the built pages give ${ratio.toFixed(3)}`);
  }
  const perThousand = built.list() / (total((t) => t.chars) / 1000);
  assert.ok(Math.abs(ASSUMED.realList - perThousand) < 1.5, `realList is ${ASSUMED.realList}, and the built lists give ${perThousand.toFixed(1)}`);
  quoted(`The images cost about ${ASSUMED.realImage.small} times (small) and ${ASSUMED.realImage.medium} times (medium) what the formula of \`cost.js\` gives for lines that run on`);
  // The dry run and cost.js count the same fixed input of a call.
  assert.equal(ASSUMED.fixedInput, 900);
  assert.match(fs.readFileSync(path.join(__dirname, 'eval-read.js'), 'utf8'), /const input = ASSUMED\.fixedInput \+ /);
});

test('PLAN.md says how much of the asked values the list of the real files holds, and how easy the worked questions are', () => {
  const planted = REAL.flatMap((t) => t.planted.map((f) => t.list.includes(f.value)));
  quoted(`It holds ${planted.filter(Boolean).length} of the ${planted.length} planted values of these 12 texts.`);
  const asked = REAL.flatMap((t) => t.questions.filter((q) => q.kind === 'code' || q.kind === 'number').map((q) => ({ id: t.id, held: t.list.includes(q.answer) })));
  const cut = asked.filter((x) => !x.held);
  const byText = [...new Set(cut.map((x) => x.id))].map((id) => `${cut.filter((x) => x.id === id).length} in ${id}`).join(', ');
  assert.equal(asked.length, 72);
  quoted(`Of the 72 codes and numbers that the questions ask for, ${asked.length - cut.length} are in the list that is sent and ${cut.length} are not (${byText}).`);
  const lookups = REAL.flatMap((t) => t.questions.filter((q) => q.kind === 'lookup').map((q) => t.list.includes(q.answer)));
  quoted(`Of the ${lookups.length} lookup answers, ${lookups.filter(Boolean).length} are in the list.`);
  assert.ok(!PLAN.includes('it holds every planted value of these 12 texts'));
  quoted(read.workedNote(read.loadTexts('full')));
  const long = REAL.find((t) => t.id === 'R12');
  quoted(`With its tabs drawn as 4 spaces and ${long.planted.length} planted commits, its long text is the whole log and has about ${(Math.round(long.text.length / 1000) * 1000).toLocaleString('en-US')} characters.`);
});

test('cost.js prices the jobs of stage 2 as they are built', () => {
  const jobs = makeJobs('full');
  assert.deepEqual([JOBS.jobs, JOBS.questions, JOBS.episodes], [jobs.length, jobs[0].questions.length, EPISODES]);
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const chars = mean(jobs.map((j) => j.text.length));
  assert.ok(Math.abs(JOBS.chars - chars) < 0.005 * chars, `chars is ${JOBS.chars}, and the built jobs have ${chars}`);
  // Drawing all 20 takes long, so 3 stand for them.
  const drawn = jobs.slice(0, 3).map((j) => page.render(j.text, { size: 'small', layout: 'flow' }).tokens);
  const lists = jobs.slice(0, 3).map((j, i) => exact.budgetList(exact.extractExact(j.text, { max: Infinity }), { maxTokens: exact.defaultListBudget(drawn[i]) }));
  assert.ok(Math.abs(JOBS.images - mean(drawn)) < 0.01 * JOBS.images, `images is ${JOBS.images}, and the built pages have ${mean(drawn)}`);
  assert.ok(Math.abs(JOBS.listed - mean(lists.map((l) => l.items.length))) <= 2);
  assert.ok(Math.abs(JOBS.listTokens - mean(lists.map((l) => l.tokens))) < 0.01 * JOBS.listTokens);
});

test('the parts of stage 2 add up to its arms, and counted sizes take the place of the estimates', () => {
  for (const model of harness.MODELS) {
    const { notes, compaction, answers } = stage2Parts(model);
    assert.deepEqual(Object.keys(answers), harness.ARMS);
    const arms = Object.values(stage2(model)).map((r) => r.usd);
    const parts = [answers.full, answers.compaction + compaction, answers.notes + notes, answers.lookup, answers.images];
    parts.forEach((usd, i) => assert.ok(Math.abs(usd - arms[i]) < 1e-12));
    // The same sizes as the estimates change nothing, and a larger one costs more where it is used.
    const full = textTokens(JOBS.chars) + JOBS.shell + JOBS.ask;
    const images = JOBS.images + JOBS.listTokens + JOBS.shell + JOBS.ask;
    assert.deepEqual(stage2Parts(model, { full, images }), stage2Parts(model));
    const more = stage2Parts(model, { full: 1.2 * full, images: 2 * images });
    for (const arm of ['full', 'lookup', 'images']) assert.ok(more.answers[arm] > answers[arm], arm);
    for (const arm of ['compaction', 'notes']) assert.equal(more.answers[arm], answers[arm]);
    assert.ok(more.notes > notes && more.compaction > compaction);
  }
  // 1 call by hand: the first of the 6 questions writes the whole context and reads nothing.
  const window = Object.values(stage2('claude-opus-5-6')).map((r) => r.window);
  const first = [textTokens(JOBS.chars), ASSUMED.compactionTokens, ASSUMED.noteTokens].map((n) => n + JOBS.shell + JOBS.ask);
  // Each later call holds 1 more answer and 1 more question, so the mean is 2.5 of them above the first.
  assert.deepEqual(window.slice(0, 3), first.map((n) => Math.round(n + 2.5 * (ASSUMED.answerOutput + JOBS.ask))));
});

test('PLAN.md quotes the cost of stage 2 that the dry runs and cost.js print', async () => {
  const dry = {};
  for (const stage of ['smoke', 'full']) {
    const lines = [];
    assert.equal(await harness.main(['--stage', stage, '--dry-run'], { print: (x) => lines.push(x), printErr: (x) => lines.push(x) }), 0);
    [, dry[stage]] = /Expected about \$(\d+\.\d\d) /.exec(lines.join('\n'));
  }
  const out = execFileSync(process.execPath, [path.join(__dirname, '..', 'evals', 'context', 'cost.js')], { encoding: 'utf8' });
  assert.ok(out.includes(`total for 20 jobs $${dry.full}, and for the 2 practice jobs of the smoke run $${dry.smoke}`), out);
  quoted(`expects about $${dry.full} for the full stage and $${dry.smoke} for the smoke run`);
  // A repeat runs 1 model alone.
  const alone = [];
  for (const model of harness.MODELS) await harness.main(['--stage', 'full', '--dry-run', '--model', model], { print: (x) => alone.push(x), printErr: (x) => alone.push(x) });
  const [first, second] = [...alone.join('\n').matchAll(/Expected about \$(\d+\.\d\d) /g)].map((m) => Math.round(Number(m[1])));
  quoted(`It would cost about $${first} for Opus 5.6 or $${second} for Sonnet 5.6, and it needs its own budget.`);
  const names = { 'full history': 'Full history', 'built-in compaction': 'Built-in compaction', notes: 'Notes', 'notes and lookup': 'Notes and lookup', 'image archive': 'Image archive' };
  const [opus, sonnet] = harness.MODELS.map((m) => stage2(m));
  for (const [arm, label] of Object.entries(names)) quoted(`| ${label} | $${opus[arm].usd.toFixed(2)} | $${sonnet[arm].usd.toFixed(2)} | ${(100 * Math.round(opus[arm].window / 100)).toLocaleString('en-US')} |`);
});

test('PLAN.md says how far the guesses of cost.js move the full stage', () => {
  const [opus] = harness.MODELS;
  const full = () => 20 * harness.MODELS.flatMap((m) => Object.values(stage2(m))).reduce((a, r) => a + r.usd, 0);
  const held = () => (100 * Math.round(stage2(opus)['notes and lookup'].window / 100)).toLocaleString('en-US');
  // f() with 1 guess set to another value for that time.
  const at = (table, key, value, f) => {
    const before = table[key];
    table[key] = value;
    try {
      return f();
    } finally {
      table[key] = before;
    }
  };
  assert.deepEqual([JOBS.shortens, ASSUMED.lookups], [1, 4]);
  quoted(`With 2 requests to shorten each note the full stage comes to about $${at(JOBS, 'shortens', 2, full).toFixed(0)}, and with 6 opened episodes a job to about $${at(ASSUMED, 'lookups', 6, full).toFixed(0)}. With no opened episode lookup holds about ${at(ASSUMED, 'lookups', 0, held)} tokens, and with 6 about ${at(ASSUMED, 'lookups', 6, held)}.`);
  quoted(`the notes of a job cost about ${(100 * stage2Parts(opus).notes).toFixed(0)} cents to write on Opus 5.6`);
});

test('PLAN.md and the report say how much of the score is exact values, and what good notes can get', () => {
  const jobs = makeJobs('full');
  const asked = jobs.flatMap((j) => j.questions.filter((q) => [].concat(q.answer).some((a) => j.exact.includes(a))));
  assert.deepEqual([asked.length, new Set(asked.map((q) => q.key))], [40, new Set(['code', 'number'])]);
  quoted(`So ${asked.length} of the 120 answers of an arm need an exact value.`);
  // A writer with 235 tokens a note keeps what the 4 other questions need, then as many of the 30 values as
  // fit. The other questions are all right, and these 2 are right for the values it kept. What it needs is
  // taken in 3 wordings: the whole lines, the lines without the advice to tell somebody first, and a short
  // form of the same facts.
  const wordings = { whole: (l) => l, plain: (l) => l.replace(/, so tell them first .+$/, '') };
  wordings.short = (l) => wordings.plain(l)
    .replace(/^The (.+) depends on (.+)$/, '$1: $2')
    .replace(/ is retired, and (\S+) does its work from now on\.$/, ' -> $1')
    .replace(/^the (.+), which was .*(finished now|on hold now).*$/, '$1 $2')
    .replace(/^when (.+) a unit of the (\w+) team, (.+)\.$/, '$2, $1: $3')
    .replace('When a unit gives trouble and nothing else was agreed', 'else');
  assert.deepEqual(['The railway depends on eager-ribbon, so tell them first if it ever has to go down.', 'bold-beacon is retired, and eager-ribbon does its work from now on.'].map(wordings.short), ['railway: eager-ribbon', 'bold-beacon -> eager-ribbon']);
  const estimate = (wording, each) => {
    const kept = jobs.flatMap((j) => j.episodes.map((e) => {
      const gist = [e.cause, ...e.special.filter((s) => s.kind !== 'incident').map((s) => wordings[wording](s.line.replace(/^A (word on|standing rule for the rest of the job:) /, '')))].join('; ') + (e.end === 'hold' ? ' on hold' : ' finished');
      return Math.max(0, Math.min(30, Math.floor((235 - textTokens(gist.length)) / each))) / 30;
    }));
    return Math.round(80 + (40 * kept.reduce((a, b) => a + b, 0)) / kept.length);
  };
  const [whole, plain, short] = Object.keys(wordings).map((w) => [13, 10, 8].map((each) => estimate(w, each)));
  quoted(`it gets ${plain[0]} of 120 right at 13 tokens for each kept value, ${plain[1]} at 10 tokens and ${plain[2]} at 8. With the whole lines it gets ${whole[0]}, ${whole[1]} and ${whole[2]}. With the same facts in a short form, such as "railway: eager-ribbon", it gets ${short[0]}, ${short[1]} and ${short[2]}.`);
  quoted(`when the full history falls to about ${plain[0] + 4} to ${plain[2] + 4}, or to about ${short[0] + 4} to ${short[2] + 4} with the short form.`);
  assert.ok(harness.LIMITS.some((l) => l.includes(`in nearly the words of the job get about ${plain[0]} to ${plain[2]} of 120 right, and notes with the same facts in a shorter form about ${short[0]} to ${short[2]}.`)));
  // The other 4 questions may be easy for such notes, and both texts say so.
  quoted('**4 of the 6 questions may be easy**');
  assert.ok(harness.LIMITS.some((l) => l.includes('The gist, rule and pair questions, 4 of the 6, may be near the top')));
});

test('the limits of the report quote how often 2 equal arms bring a CONTINUE', () => {
  const rng = mulberry32(3);
  const draw = (p) => {
    let k = 0;
    for (let i = 0; i < 120; i++) if (rng() < p) k++;
    return k;
  };
  const saved = { compaction: 0.75, notes: 0.95, lookup: 0.78, images: 0.75 };
  const SIMS = 40000;
  let alone = 0;
  let both = 0;
  for (let i = 0; i < SIMS; i++) {
    const right = { full: draw(0.95), compaction: draw(0.95), notes: draw(0.75), lookup: draw(0.95) };
    if (stage2Verdict(right, saved) === 'CONTINUE') alone += 1;
    if (stage2Verdict({ ...right, images: draw(0.95) }, saved) === 'CONTINUE') both += 1;
  }
  // The table of the plan has 9% for lookup alone, from rules.js.
  assert.ok(Math.abs(alone / SIMS - 0.09) < 0.01, `${alone / SIMS}`);
  quoted('| 95%, 95%, 75%, 95% | 0% | 0% | 9% | 89% | 2% | 26% |');
  assert.ok(harness.LIMITS.some((l) => l.includes(`it comes up ${((100 * both) / SIMS).toFixed(0)}% of the time with both and 9% with lookup alone`)), `${both / SIMS}`);
});

test('a reader that guesses can meet the marks and falls under the floor, as PLAN.md says', () => {
  const [opus] = harness.MODELS;
  const right = Object.fromEntries(harness.ARMS.map((arm) => [arm, makeJobs('full').flatMap((job) => job.questions.map((q) => {
    // The guess is drawn from the model, the arm and the question.
    const hex = createHash('sha256').update(`${opus}|${arm}|${q.ask}`).digest('hex');
    const x = parseInt(hex.slice(0, 8), 16) / 2 ** 32;
    const guess = q.choices ? q.choices[Math.floor(x * q.choices.length)] : q.type === 'topics' ? 'search index and mail queue' : q.type === 'code' ? hex.slice(0, 12) : String(1000 + Math.floor(x * 90000));
    return harness.scoreAnswer(job, q, guess).outcome === 'right';
  })).filter(Boolean).length]));
  const arms = stage2(opus);
  const names = { compaction: 'built-in compaction', notes: 'notes', lookup: 'notes and lookup', images: 'image archive' };
  const saved = Object.fromEntries(Object.entries(names).map(([arm, name]) => [arm, 1 - arms[name].window / arms['full history'].window]));
  assert.notEqual(stage2Verdict(right, saved), 'STOP');
  quoted(`In a test with a reader that guesses, the full history had ${right.full} of 120 right and the image archive ${right.images}. The marks alone say ${stage2Verdict(right, saved)} there, and the floor makes it ${stage2Outcome(right, saved)}.`);
});

test('PLAN.md quotes the checksum and the sizes of the built jobs', async () => {
  const lines = [];
  await harness.main(['--digest'], { print: (x) => lines.push(x) });
  quoted(`\`${lines[0]}\``);
  quoted(`${JOBS.chars.toLocaleString('en-US')} characters`);
  quoted(`about ${JOBS.images.toLocaleString('en-US')} tokens as small images`);
  quoted(`That is ${textTokens(JOBS.chars).toLocaleString('en-US')} tokens as text`);
  // What the text list holds, and which asked values it lacks.
  const jobs = makeJobs('full');
  const lists = jobs.map((j) => harness.buildForms(j).list);
  const sizes = lists.map((l) => l.length);
  quoted(`the text list holds ${Math.min(...sizes)} or ${Math.max(...sizes)} of the 360`);
  const asked = jobs.flatMap((j, i) => j.questions.filter((q) => ['code', 'number'].includes(q.key)).map((q) => lists[i].includes(q.answer)));
  quoted(`so ${asked.filter((x) => !x).length} of the ${asked.length} asked codes and numbers are not in it`);
});

test('stage 2 verdicts, with a method that works never told to stop', () => {
  const saved = { compaction: 0.7, notes: 0.9, lookup: 0.7, images: 0.7 };
  const v = (full, compaction, notes, lookup, s = saved) => stage2Verdict({ full, compaction, notes, lookup }, s);
  assert.equal(v(114, 109, 90, 114), 'CONTINUE');
  assert.equal(v(114, 110, 90, 114), 'USE WHAT EXISTS');
  assert.equal(v(114, 110, 90, 116), 'CONTINUE');
  assert.equal(v(114, 90, 112, 114), 'USE WHAT EXISTS');
  assert.equal(v(114, 90, 90, 100), 'STOP');
  assert.equal(v(114, 90, 90, 114, { ...saved, lookup: 0.3 }), 'STOP');
});
