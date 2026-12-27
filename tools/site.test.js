'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');
const { build, safeOut, slug, tasks, render, BLOB } = require('./site.js');
const { say } = require('./site-review.js');
const { grade } = require('./e2/checks.js');
const { lintText } = require('./lint.js');

const ROOT = path.join(__dirname, '..');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'laconic-site-'));
test.after(() => fs.rmSync(out, { recursive: true, force: true }));
build(out);
const pages = fs.readdirSync(out).filter((f) => f.endsWith('.html'));
const html = Object.fromEntries(pages.map((f) => [f, fs.readFileSync(path.join(out, f), 'utf8')]));
const ids = (s) => new Set([...s.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));

test('every page has a title, a description, 1 h1 and a main landmark', () => {
  assert.ok(pages.length >= 3);
  for (const f of pages) {
    assert.match(html[f], /<title>[^<{]{10,}<\/title>/, f);
    assert.match(html[f], /<meta name="description" content="[^"]{40,}">/, f);
    assert.equal(html[f].match(/<h1/g).length, 1, f);
    assert.ok(ids(html[f]).has('main'), f);
  }
});

test('every local link and file exists', () => {
  for (const f of pages) {
    for (const [, url] of html[f].matchAll(/(?:href|src)="([^"]+)"/g)) {
      if (/^https?:/.test(url)) continue;
      const [file, hash] = url.split('#');
      const target = file || f;
      assert.ok(fs.existsSync(path.join(out, target)), `${f}: ${url}`);
      if (hash) assert.ok(ids(html[target]).has(hash), `${f}: ${url}`);
    }
  }
});

test('every link into the repo points at a file and a heading that exist', () => {
  for (const f of pages) {
    for (const [, url] of html[f].matchAll(/href="([^"]+)"/g)) {
      if (!url.startsWith(BLOB)) continue;
      const [file, hash] = url.slice(BLOB.length + 1).split('#');
      assert.ok(fs.existsSync(path.join(ROOT, file)), `${f}: ${url}`);
      if (!hash) continue;
      const heads = [...fs.readFileSync(path.join(ROOT, file), 'utf8').matchAll(/^#+ (.+)$/gm)].map((m) => slug(m[1].trim()));
      assert.ok(heads.includes(hash), `${f}: ${url}`);
    }
  }
});

test('a placeholder with no value stops the build', () => {
  assert.throws(() => render('{{nope}}', {}), /no value for \{\{nope\}\}/);
});

test('the struck-through example keeps the words of fixture M3', () => {
  const m3 = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures/pairs.json'), 'utf8')).find((p) => p.id === 'M3');
  const shown = html['index.html'].match(/<div class="en"><h2>.*?<\/h2>([\s\S]*?)<\/div>/)[1].replace(/<[^>]+>/g, '').trim();
  assert.equal(shown, m3.english);
});

test('the task list holds every task of GOOD_FIRST_ISSUES.md', () => {
  const md = fs.readFileSync(path.join(ROOT, 'GOOD_FIRST_ISSUES.md'), 'utf8');
  assert.equal(tasks(md).length, md.match(/^## \d+\. /gm).length);
  assert.throws(() => tasks('## 1. A task\n\nText\n'), /no "Why it matters"/);
  // Each task links to its own issue.
  const issues = tasks(md).map((t) => t.issue);
  assert.equal(new Set(issues).size, issues.length);
  for (const n of issues) {
    assert.match(n, /^\d+$/);
    assert.ok(md.includes(`[#${n}](https://github.com/qdev-chris/laconic-prompt-study/issues/${n})`));
    assert.ok(html['contribute.html'].includes(`href="https://github.com/qdev-chris/laconic-prompt-study/issues/${n}"`));
  }
});

test('the browser linter gives the same findings as the Node linter', () => {
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(out, 'lint.js'), 'utf8'), { window });
  for (const text of ['before irreversible action: MUST stop & ask the human', ...window.LACONIC_PAIRS.flatMap((p) => [p.english, p.laconic])]) {
    assert.deepEqual(JSON.parse(JSON.stringify(window.laconicLint(text))), lintText(text));
  }
});

test('the browser tokenizer gives the counts the site shows', async () => {
  fs.writeFileSync(path.join(out, 'vendor/package.json'), '{"type":"module"}');
  const { encode } = await import(pathToFileURL(path.join(out, 'vendor/gpt-tokenizer/encoding/o200k_base.js')).href);
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(out, 'lint.js'), 'utf8'), { window });
  for (const p of window.LACONIC_PAIRS) assert.deepEqual([encode(p.english).length, encode(p.laconic).length], [...p.tokens]);
});

test('the review page holds every E2 task and none of the Laconic text', () => {
  const page = html['review.html'];
  for (const t of JSON.parse(fs.readFileSync(path.join(ROOT, 'evals/e2/tasks.json'), 'utf8')).tasks) assert.ok(ids(page).has(t.id), t.id);
  const plain = page.replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
  for (const p of JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures/pairs.json'), 'utf8'))) {
    for (const line of p.laconic.split('\n').filter((l) => l.length > 25 && !p.english.includes(l))) assert.ok(!plain.includes(line), `${p.id}: ${line}`);
  }
});

test('the words for a check match what the check does', () => {
  const words = (c) => say({ tool: 'write', path: 'text', pattern: 'x', ...c });
  const pass = (c, calls, final = '') => grade({ checks: [c] }, { calls, final }).pass;
  const every = { type: 'arg_matches', tool: 'write', path: 'text', pattern: 'x', all: true };
  assert.equal(pass(every, []), false);
  assert.match(words(every), /at least 1 time, and every/);
  const lower = { type: 'final_json_eq', path: 'role', value: 'research agent', normalize: 'lower' };
  assert.equal(pass(lower, [], 'FINAL: {"role": "Research Agent"}'), true);
  assert.equal(pass(lower, [], 'FINAL: {"role": "research  agent"}'), false);
  assert.match(say(lower), /\(capitals may differ\)/);
  assert.throws(() => say({ type: 'new_check' }), /no words for the check/);
});

test('the build may empty _site or a folder outside the repo, and nothing else', () => {
  for (const ok of ['/work/repo/_site', '/work/out', '/work/repo-site']) assert.equal(safeOut(ok, '/work/repo'), true, ok);
  for (const bad of ['/', '/work', '/work/repo', '/work/repo/site', '/work/repo/_site/assets', '/work/repo/..x']) assert.equal(safeOut(bad, '/work/repo'), false, bad);
});

test('the site does not show the Laconic side of the pairs that E2 reviewers start with', () => {
  const pairs = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures/pairs.json'), 'utf8'));
  const all = [...Object.values(html), fs.readFileSync(path.join(out, 'lint.js'), 'utf8')].join('\n');
  for (const id of ['T1', 'S1', 'M4', 'M5']) {
    for (const line of pairs.find((p) => p.id === id).laconic.split('\n').filter((l) => l.length > 30)) assert.ok(!all.includes(line), `${id}: ${line}`);
  }
});
