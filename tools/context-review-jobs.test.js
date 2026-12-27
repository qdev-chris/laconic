'use strict';

// Tests for the page on which a person checks 3 jobs of stage 2 (tools/context/review-jobs.js), and for
// the part of .github/workflows/eval-relay.yml that starts a run.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const review = require('./context/review-jobs.js');

const ROOT = path.join(__dirname, '..');
const DIGEST = 'abcdef0123456789'.repeat(4);
const count = (s, part) => s.split(part).length - 1;

// 3 small jobs in the shape of tools/context/jobs.js, for the tests of the page's behaviour.
const KEYS = ['most', 'code', 'rule', 'pair', 'open', 'number'];
const STUB = review.SAMPLE.map((id) => ({
  id,
  episodes: [1, 2, 3].map((n) => ({ n, topic: `topic ${n}`, text: `Episode ${n}: topic ${n}\nLead: Hello. The key of ${id} is v${n}. More </script><script>alert(1)</script> $& text.\nThe end.` })),
  questions: KEYS.map((key, i) => ({
    id: i + 1, key, ask: `Question ${key}?`, answer: key === 'open' ? ['north move', 'south audit'] : `v${(i % 3) + 1}`,
    proof: [{ episode: (i % 3) + 1, line: `The key of ${id} is v${(i % 3) + 1}.` }],
  })),
}));

const dataOf = (html) => JSON.parse(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(html)[1]);

test('the page shows the 18 questions of 3 real jobs, and every line stands once in its episode', () => {
  const { makeJobs, digestOf } = require('./context/jobs.js');
  const jobs = makeJobs('full');
  const html = review.build(jobs, digestOf(jobs));
  const data = dataOf(html);
  assert.equal(data.digest, digestOf(makeJobs('full')));
  assert.deepEqual(data.jobs.map((j) => j.id), review.SAMPLE);
  assert.equal(data.jobs.flatMap((j) => j.questions).length, 18);
  for (const j of data.jobs) {
    const job = jobs.find((x) => x.id === j.id);
    assert.equal(j.episodes.map((e) => e.text).join('\n\n'), job.text);
    j.questions.forEach((q, i) => {
      const from = job.questions[i];
      assert.deepEqual([q.id, q.ask, q.answer], [from.id, from.ask, [].concat(from.answer).join(', ')]);
      assert.equal(q.help, review.HELP[from.key]);
      assert.deepEqual(q.proof, from.proof);
      assert.ok(q.proof.length > 0);
      for (const p of q.proof) {
        const { text } = j.episodes.find((e) => e.n === p.episode);
        assert.equal(count(text, p.line), 1, `${j.id}.${q.id}: ${p.line}`);
        // The page marks a line inside 1 paragraph.
        assert.ok(!p.line.includes('\n'));
      }
    });
  }
  // What the sample was chosen for.
  const asked = (key) => review.SAMPLE.map((id) => jobs.find((j) => j.id === id).questions.find((q) => q.key === key));
  assert.deepEqual(asked('rule').map((q) => q.episodes[0]).sort(), [1, 2, 3]);
  assert.equal(new Set(asked('rule').map((q) => q.answer)).size, 3);
  assert.equal(new Set(asked('pair').map((q) => q.answer)).size, 3);
  assert.equal(new Set(review.SAMPLE.map((id) => jobs.find((j) => j.id === id).questions.map((q) => q.key).join())).size, 3);
});

test('the help tells the truth when it says that all lines are shown', () => {
  const { makeJobs, CAUSES } = require('./context/jobs.js');
  assert.match(review.HELP.open, /^These are all 6 lines of the job that speak of work on hold\. The other 8 pieces of work are finished in their own episode\./);
  assert.match(review.HELP.most, /^Each episode has 1 line about what held it up, and all 12 are here\./);
  assert.match(review.build(STUB, DIGEST), /a lead, who gives the work, an agent, who does it, and a tool, which lists values\. A unit is a part of a system/);
  assert.match(review.HELP.pair, /the lead says who depends on that unit\. No other line of the job says who depends on it\.$/);
  for (const id of review.SAMPLE) {
    const job = makeJobs('full').find((j) => j.id === id);
    const proof = (key) => job.questions.find((q) => q.key === key).proof;
    // Every mention of work on hold stands in 1 of the 6 lines, and every other topic ends as finished.
    const lines = proof('open').map((p) => p.line);
    assert.equal(lines.length, 6);
    assert.equal(count(job.text, 'on hold'), 6);
    assert.ok(lines.every((l) => count(l, 'on hold') === 1));
    const rest = job.episodes.filter((e) => !lines.some((l) => l.includes(e.topic)));
    assert.equal(rest.length, 8);
    for (const e of rest) assert.match(e.text.split(/(?<=\.) |\n/).slice(-2).join(' '), new RegExp(`${e.topic}.* finished`), `${id} ${e.topic}`);
    // Each wording of each problem, counted in the text.
    assert.deepEqual(proof('most').map((p) => p.episode), job.episodes.map((e) => e.n));
    assert.equal(Object.values(CAUSES).flat().reduce((n, l) => n + count(job.text, l), 0), 12);
    assert.ok(proof('most').every((p) => Object.values(CAUSES).flat().includes(p.line)));
    // The unit of the first line is the unit of the second, and no other line says who depends on it.
    const [swap, need] = proof('pair').map((p) => p.line);
    const unit = / and (\S+) does its work/.exec(swap)[1];
    assert.ok(need.includes(` depends on ${unit}, `));
    assert.equal(count(job.text, ` depends on ${unit}`), 1);
  }
});

test('the page makes no outside request and escapes the text of the jobs', () => {
  const html = review.build(STUB, DIGEST);
  assert.doesNotMatch(html, /https?:|\bsrc=|<link|@import|url\(|fetch\(/);
  assert.equal(count(html, '</script>'), 2);
  assert.ok(html.includes('\\u003c/script>\\u003cscript>alert(1)'));
  assert.deepEqual(dataOf(html), review.pageData(STUB, DIGEST));
  assert.ok(html.includes('You are checking whether the expected answers are right. Read each question, press “Show the lines”, and see if the lines prove the answer. You need no code. You can decide at any time.'));
  assert.throws(() => review.build(STUB.slice(1), DIGEST), /no job J03/);
});

// The script of the page, run on a stand-in for the browser. Each element is a plain object. The clock
// is held: tick() runs the timers that are due. db is what window.claude.use('db') gives.
function runPage(db) {
  const html = review.build(STUB, DIGEST);
  const script = /<script>([\s\S]*)<\/script>/.exec(html)[1];
  const make = (tag) => {
    const e = {
      tag, children: [], dataset: {}, attrs: {}, hidden: false, textContent: '', value: '', offsetTop: 0, clientHeight: 0,
      append(...c) { e.children.push(...c); },
      replaceChildren(...c) { e.children = c; },
      setAttribute(k, v) { e.attrs[k] = String(v); },
      querySelectorAll() { return all(e).filter((x) => 'v' in x.dataset); },
      scrollIntoView() {}, focus() {},
    };
    return e;
  };
  const all = (e) => e.children.filter((c) => typeof c === 'object').flatMap((c) => [c, ...all(c)]);
  const byId = new Map();
  const $ = (id) => byId.get(id) || byId.set(id, make(id)).get(id);
  $('data').textContent = JSON.stringify(dataOf(html));
  for (const v of ['yes', 'no']) $('decide').append(Object.assign(make('button'), { dataset: { v } }));
  const timers = [];
  require('node:vm').runInNewContext(script, {
    document: { getElementById: $, createElement: make },
    window: { claude: db ? { use: async () => db } : undefined },
    innerWidth: 1200,
    setTimeout: (f, ms) => timers.push({ f, ms }),
    clearTimeout: (n) => { if (timers[n - 1]) timers[n - 1].f = null; },
  });
  const settle = async () => { for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r)); };
  const button = (n, word) => all($('qs').children[n]).find((b) => b.tag === 'button' && b.textContent === word);
  return {
    $, all, settle, button,
    async tick(ms = 500) {
      for (const t of timers.filter((x) => x.f && x.ms <= ms)) { const f = t.f; t.f = null; f(); }
      await settle();
    },
    decide: (v) => $('decide').children.find((b) => b.dataset.v === v).onclick(),
    line: () => $('line').textContent,
  };
}

test('with no database the page gives a line to copy, also with 0 of 18 marked', async () => {
  const page = runPage(null);
  await page.settle();
  assert.equal(page.$('copy').hidden, false);
  assert.match(page.$('saved').textContent, /^0 of 18 answers marked\. Saving is not available in this view/);
  assert.equal(page.line(), 'JOBS CHECK abcdef0123456789 undecided right=- wrong=- unsure=- of 18');
  page.decide('yes');
  assert.equal(page.line(), 'JOBS CHECK abcdef0123456789 approved right=- wrong=- unsure=- of 18');
  page.button(3, 'Right').onclick();
  page.button(0, 'Wrong').onclick();
  page.$('tabs').children[1].onclick();
  page.button(5, 'Right').onclick();
  page.button(1, 'Not sure').onclick();
  page.decide('no');
  assert.equal(page.line(), 'JOBS CHECK abcdef0123456789 not approved right=J03.4,J10.6 wrong=J03.1 unsure=J10.2 of 18');
  assert.equal(page.$('marked').textContent, '4 of 18 answers marked.');
  // The top of the page keeps saying that nothing is saved.
  assert.equal(page.$('saved').textContent, '4 of 18 answers marked. This view cannot save your answers.');
});

test('a line opens its episode with the line highlighted, and no episode is drawn before that', async () => {
  const page = runPage(null);
  await page.settle();
  assert.equal(page.$('text').children.length, 0);
  page.button(1, 'Show the lines').onclick();
  assert.ok(page.button(1, 'Hide the lines'));
  const proof = page.all(page.$('qs').children[1]).find((b) => b.tag === 'button' && b.children.includes('The key of J03 is v2.'));
  proof.onclick();
  assert.equal(page.$('name').textContent, 'Episode 2: topic 2');
  assert.equal(page.$('text').hidden, false);
  const marks = page.all(page.$('text')).filter((e) => e.tag === 'mark');
  assert.deepEqual(marks.map((m) => m.textContent), ['The key of J03 is v2.']);
  const text = page.$('text').children.map((p) => p.textContent || p.children.map((c) => c.textContent ?? c).join('')).join('\n');
  assert.equal(text, STUB[0].episodes[1].text);
  // Another job starts with no episode open.
  page.$('tabs').children[2].onclick();
  assert.equal(page.$('text').children.length, 0);
});

test('answers save to jobs-checks, and answers given before the record arrives are merged into it', async () => {
  const sets = [];
  const paths = [];
  let arrive;
  const stored = { answers: { 'J03-1': 'no', 'J14-6': 'yes' }, decision: null, note: 'kept' };
  const page = runPage({ doc: (p) => { paths.push(p); return { get: () => new Promise((r) => { arrive = () => r({ exists: true, data: () => stored }); }), set: async (v) => { sets.push(v); } }; } });
  await page.settle();
  page.button(0, 'Right').onclick();
  await page.tick();
  assert.equal(sets.length, 0);
  arrive();
  await page.settle();
  assert.equal(sets.length, 1);
  assert.deepEqual([...new Set(paths)], ['jobs-checks/abcdef0123456789']);
  assert.deepEqual(JSON.parse(JSON.stringify(sets[0].answers)), { 'J03-1': 'yes', 'J14-6': 'yes' });
  assert.deepEqual(JSON.parse(JSON.stringify(sets[0].counts)), { right: 2, wrong: 0, unsure: 0, of: 18 });
  assert.deepEqual([sets[0].note, sets[0].digest], ['kept', DIGEST]);
  assert.equal(page.$('saved').textContent, '2 of 18 answers marked. Saved.');
  assert.equal(page.$('copy').hidden, true);
});

test('when saving or loading fails the page says so and shows the line to copy', async () => {
  let broken = true;
  const page = runPage({ doc: () => ({ get: async () => ({ exists: false }), set: async () => { if (broken) throw new Error('quota'); } }) });
  await page.settle();
  assert.equal(page.$('copy').hidden, true);
  page.button(0, 'Right').onclick();
  await page.tick();
  assert.match(page.$('saved').textContent, /Not saved: quota/);
  assert.equal(page.$('copy').hidden, false);
  broken = false;
  page.button(1, 'Right').onclick();
  await page.tick();
  assert.match(page.$('saved').textContent, /^2 of 18 answers marked\. Saved\.$/);
  assert.equal(page.$('copy').hidden, true);

  // A record that could not be read is never written over.
  let written = 0;
  const lost = runPage({ doc: () => ({ get: async () => { throw new Error('offline'); }, set: async () => { written++; } }) });
  await lost.settle();
  lost.button(0, 'Right').onclick();
  await lost.tick();
  assert.equal(written, 0);
  assert.equal(lost.$('copy').hidden, false);
});

// ---- The workflow ----

const YML = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'eval-relay.yml'), 'utf8');

// The bash of the step with this name, with the indentation of the YAML block taken off.
function stepScript(name) {
  const step = YML.split(/\n(?= {6}- )/).find((s) => s.startsWith(`      - name: ${name}\n`));
  const lines = step.slice(step.indexOf('        run: |\n') + '        run: |\n'.length).split('\n');
  const end = lines.findIndex((l) => l !== '' && !l.startsWith('          '));
  return (end < 0 ? lines : lines.slice(0, end)).map((l) => l.slice(10)).join('\n');
}

const { parseArgs, MODELS } = require('./eval-jobs.js');
const hasBash = spawnSync('bash', ['-c', 'exit 0']).status === 0;

test('every harness that the workflow starts exists', () => {
  const scripts = [...stepScript('Run the test').matchAll(/script=(\S+)/g)].map((m) => m[1]);
  assert.deepEqual(scripts, ['tools/eval-read.js', 'tools/eval-jobs.js', 'tools/eval-relay.js']);
  for (const s of scripts) assert.ok(fs.existsSync(path.join(ROOT, s)), s);
});

test('the workflow starts the right harness with the right arguments for each test', { skip: !hasBash || process.platform === 'win32' }, () => {
  const options = /\n {6}test:\n[\s\S]*?options:\n((?: {10}- .*\n)+)/.exec(YML)[1].trim().split(/\s*- /).filter(Boolean).map((s) => s.trim());
  assert.deepEqual(options, ['relay', 'read', 'jobs']);
  const DEFAULT_MODELS = /\n {6}models:\n[\s\S]*?default: (\S+)\n/.exec(YML)[1];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'laconic-run-step-'));
  try {
    // A stand-in for timeout prints what it is asked to run, 1 argument a line, and runs nothing.
    fs.writeFileSync(path.join(dir, 'timeout'), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 });
    const run = (env) => {
      const r = spawnSync('bash', ['-e', '-c', stepScript('Run the test')], {
        encoding: 'utf8',
        env: { PATH: `${dir}:${process.env.PATH}`, ANTHROPIC_API_KEY: 'stub', MODELS: 'm1,m2', STAGE: 'smoke', SETTINGS: '', MAX_USD: '8', DRY_RUN: 'false', RESUME: '', OUT: 'out dir', ...(env.TEST === 'jobs' ? { MODELS: DEFAULT_MODELS } : {}), ...env },
      });
      return { code: r.status, args: r.stdout.trim().split('\n') };
    };
    const start = ['--signal=TERM', '--kill-after=120', '330m', 'node'];
    const base = ['--stage', 'smoke', '--max-usd', '8', '--out', 'out dir'];
    for (const [name, script] of [['read', 'tools/eval-read.js'], ['jobs', 'tools/eval-jobs.js']]) {
      assert.deepEqual(run({ TEST: name, SETTINGS: 'ignored' }), { code: 0, args: [...start, script, ...base] });
      assert.deepEqual(run({ TEST: name, RESUME: '/tmp/a b.json', DRY_RUN: 'true', ANTHROPIC_API_KEY: '' }).args, [...start, script, ...base, '--resume', '/tmp/a b.json', '--dry-run']);
      assert.equal(run({ TEST: name, ANTHROPIC_API_KEY: '' }).code, 2);
    }
    // The long jobs run both models by default, and 1 alone when the input names it. The harness gets
    // any other name too and refuses it. The reading test ignores the input.
    for (const m of ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-opus-5.6']) {
      assert.deepEqual(run({ TEST: 'jobs', MODELS: m }).args, [...start, 'tools/eval-jobs.js', ...base, '--model', m]);
      const parse = () => parseArgs(['--stage', 'full', '--max-usd', '50', '--model', m]).models;
      if (MODELS.includes(m)) assert.deepEqual(parse(), [m]);
      else assert.throws(parse, /--model must be/);
    }
    const relay = [...start, 'tools/eval-relay.js', ...base, '--models', 'm1,m2'];
    assert.deepEqual(run({ TEST: 'relay' }).args, relay);
    assert.deepEqual(run({ TEST: 'relay', SETTINGS: 's1,s2', RESUME: 'r.json', DRY_RUN: 'true' }).args, [...relay, '--settings', 's1,s2', '--resume', 'r.json', '--dry-run']);
    assert.equal(run({ TEST: 'relay', ANTHROPIC_API_KEY: '' }).code, 2);

    // The resume step finds the result of this test, whole or partial, and of no other test.
    const pattern = /files=\((.*)\)/.exec(stepScript('Fetch the result to resume'))[1];
    fs.mkdirSync(path.join(dir, 'runs', '7'), { recursive: true });
    const names = ['2026-12-27-101112Z-jobs-smoke.json', '2026-12-27-101112Z-jobs-full-partial.json', '2026-12-27-101112Z-read-full.json'];
    for (const n of [...names, '2026-12-27-101112Z-jobs-smoke.md']) fs.writeFileSync(path.join(dir, 'runs', '7', n), '');
    const found = spawnSync('bash', ['-c', `files=(${pattern}); printf '%s\\n' "\${files[@]}"`], { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH, TEST: 'jobs', RESUME_RUN: '7' } });
    assert.deepEqual(found.stdout.trim().split('\n').map((f) => path.basename(f)).sort(), names.slice(0, 2).sort());
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the resume step copies a result, or the journal of a long jobs run that left no result', { skip: process.platform !== 'linux' || !hasBash || spawnSync('git', ['--version']).status !== 0 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'laconic-resume-step-'));
  try {
    // A stand-in for the repository on GitHub, with 1 commit on the results branch.
    const files = {
      7: ['2026-12-27-101112Z-jobs-full-partial.json', '2026-12-27-101112Z-jobs-full-partial.md'],
      8: ['jobs-full-123.jsonl'],
      9: ['read-full-123.jsonl'],
    };
    const repo = path.join(dir, 'owner', 'repo.git');
    for (const [run, names] of Object.entries(files)) {
      fs.mkdirSync(path.join(repo, 'runs', run), { recursive: true });
      for (const n of names) fs.writeFileSync(path.join(repo, 'runs', run, n), `${run} ${n}`);
    }
    const git = (...args) => assert.equal(spawnSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args]).status, 0, args[0]);
    git('init', '-q', '-b', 'relay-results');
    git('add', '.');
    git('commit', '-q', '-m', 'results');
    const resume = (test_, run) => {
      const temp = fs.mkdtempSync(path.join(dir, 'temp-'));
      const out = path.join(temp, 'output');
      const r = spawnSync('bash', ['-e', '-c', stepScript('Fetch the result to resume')], {
        encoding: 'utf8',
        env: { PATH: process.env.PATH, HOME: temp, GH_TOKEN: 'stub', REPO: 'owner/repo', SERVER: `file://${dir}`, RESUME_RUN: run, TEST: test_, BRANCH: 'relay-results', RUNNER_TEMP: temp, GITHUB_OUTPUT: out },
      });
      const file = fs.existsSync(out) ? /^file=(.*)$/m.exec(fs.readFileSync(out, 'utf8'))[1] : null;
      return { code: r.status, end: file && path.extname(file), text: file && fs.readFileSync(file, 'utf8') };
    };
    assert.deepEqual(resume('jobs', '7'), { code: 0, end: '.json', text: `7 ${files[7][0]}` });
    assert.deepEqual(resume('jobs', '8'), { code: 0, end: '.jsonl', text: `8 ${files[8][0]}` });
    // A journal of another test does not count.
    assert.deepEqual(resume('jobs', '9'), { code: 2, end: null, text: null });
    assert.deepEqual(resume('read', '8'), { code: 2, end: null, text: null });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the page and the harness name the same checksum of the jobs', async () => {
  const { makeJobs, digestOf } = require('./context/jobs.js');
  const said = [];
  assert.equal(await require('./eval-jobs.js').main(['--digest'], { print: (x) => said.push(x) }), 0);
  assert.deepEqual(said, [review.pageData(makeJobs('full'), digestOf(makeJobs('full'))).digest]);
});
