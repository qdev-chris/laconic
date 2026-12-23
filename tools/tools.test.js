'use strict';
// Tests for the token counter and the checksum tool.
// Run with: node --test tools/tools.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { compare } = require('./count.js');
const { parseSums, problemsOf, sumsText, EXTRA } = require('./sums.js');

const ROOT = path.join(__dirname, '..');
const stored = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures', 'counts.json'), 'utf8'));
const run = (tool, args) => spawnSync(process.execPath, [path.join(__dirname, tool), ...args], { encoding: 'utf8' });
const SUM = 'a'.repeat(64);

test('compare: identical counts have no problems', () => {
  assert.deepEqual(compare(stored(), stored()), []);
});

test('compare: a changed pair count is reported', () => {
  const s = stored();
  s.pairs.P1.o200k_base.laconic += 1;
  assert.deepEqual(compare(s, stored()), ['P1 o200k_base: stored {"english":8,"laconic":3}, measured {"english":8,"laconic":2}']);
});

test('compare: a changed or missing total is reported', () => {
  const s = stored();
  s.totals.o200k_base.laconic = 1;
  assert.equal(compare(s, stored()).length, 1);
  assert.match(compare(s, stored())[0], /^total o200k_base:/);
  delete s.totals;
  assert.equal(compare(s, stored()).length, 3);
});

test('compare: an added or removed pair is reported', () => {
  const s = stored();
  delete s.pairs.M5;
  assert.equal(compare(s, stored()).length, 3);
  assert.equal(compare(stored(), s).length, 3);
});

test('compare: a different tokenizer version is reported', () => {
  const s = stored();
  s.tokenizer_packages['gpt-tokenizer'] = '0.0.0';
  assert.match(compare(s, stored())[0], /^gpt-tokenizer: stored 0\.0\.0/);
});

test('compare: unknown keys and an empty file are reported', () => {
  const s = stored();
  s.extra = true;
  assert.equal(compare(s, stored()).length, 1);
  assert.ok(compare({}, stored()).length > 0);
  assert.ok(compare(null, stored()).length > 0);
});

test('parseSums: reads sha256sum text and binary lines', () => {
  const { listed, problems } = parseSums(`${SUM}  pairs.json\n${SUM.toUpperCase()} *counts.json\n`);
  assert.deepEqual(problems, []);
  assert.deepEqual([...listed], [['pairs.json', SUM], ['counts.json', SUM]]);
});

test('parseSums: keeps spaces and a leading * in file names', () => {
  const { listed, problems } = parseSums(`${SUM}  a b.json\n${SUM}  *x.json\n`);
  assert.deepEqual(problems, []);
  assert.deepEqual([...listed.keys()], ['a b.json', '*x.json']);
});

test('parseSums: skips blank lines and accepts CRLF', () => {
  const { listed, problems } = parseSums(`${SUM}  a.json\r\n\r\n${SUM}  b.json\r\n`);
  assert.deepEqual(problems, []);
  assert.equal(listed.size, 2);
  assert.equal(parseSums('').listed.size, 0);
});

test('parseSums: reports malformed lines and duplicates', () => {
  const { problems } = parseSums(`not a checksum line\n${SUM}  a.json\n${SUM}  a.json\n`);
  assert.deepEqual(problems, ['SHA256SUMS line 1: not "<sha256>  <file>"', 'a.json: listed more than once']);
});

// A fixtures/ folder with a sibling evals/e2/ folder, as in the repo.
function sumsDir() {
  const root = fs.mkdtempSync(path.join(require('os').tmpdir(), 'sums-'));
  const dir = path.join(root, 'fixtures');
  fs.mkdirSync(dir);
  fs.mkdirSync(path.join(root, 'evals', 'e2'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'pairs.json'), '[]');
  fs.writeFileSync(path.join(root, 'evals', 'e2', 'tasks.json'), '{}');
  return { root, dir };
}

test('sums: the E2 files are covered by paths relative to fixtures/', () => {
  const { root, dir } = sumsDir();
  try {
    const { text, count } = sumsText(dir);
    assert.equal(count, 2, 'the missing E2 files are skipped');
    assert.match(text, /^[0-9a-f]{64} {2}pairs\.json\n[0-9a-f]{64} {2}\.\.\/evals\/e2\/tasks\.json\n$/);
    assert.deepEqual(problemsOf(text, dir), []);
    fs.writeFileSync(path.join(root, 'evals', 'e2', 'tasks.json'), '{"review": 1}');
    assert.deepEqual(problemsOf(text, dir), ['../evals/e2/tasks.json: checksum differs']);
    fs.writeFileSync(path.join(root, 'evals', 'e2', 'PLAN.md'), '# plan');
    assert.ok(problemsOf(text, dir).includes('../evals/e2/PLAN.md: not listed in SHA256SUMS'));
    assert.deepEqual(problemsOf(`${SUM}  ../secret.txt\n`, dir).filter((p) => p.startsWith('../secret')), ['../secret.txt: a file outside fixtures/ that is not one of the evaluation files']);
    fs.rmSync(path.join(root, 'evals', 'e2', 'PLAN.md'));
    fs.rmSync(path.join(root, 'evals', 'e2', 'tasks.json'));
    assert.deepEqual(problemsOf(text, dir), ['../evals/e2/tasks.json: listed but missing']);
    assert.ok(EXTRA.includes('../evals/e2/tasks.json') && EXTRA.includes('../evals/e2/PLAN.md') && EXTRA.includes('../evals/relay/reports.json'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('count.js and sums.js pass on the repo fixtures', () => {
  assert.equal(run('count.js', ['--check']).status, 0);
  assert.equal(run('sums.js', ['--check']).status, 0);
});

test('count.js --words runs and counts the writer card', () => {
  const r = run('count.js', ['--words']);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /Writer card:\no200k_base: \d+/);
});

test('the writer card count in cards/writer-card.md matches a fresh count', () => {
  const card = fs.readFileSync(path.join(ROOT, 'cards', 'writer-card.md'), 'utf8');
  const quoted = /costs (\d+) tokens on o200k_base/.exec(card);
  const counted = /Writer card:\no200k_base: (\d+)/.exec(run('count.js', ['--words']).stdout);
  assert.equal(quoted[1], counted[1]);
});

test('count.js and sums.js exit 2 on bad arguments', () => {
  assert.equal(run('count.js', ['--nope']).status, 2);
  assert.equal(run('count.js', ['--check', 'extra']).status, 2);
  assert.equal(run('sums.js', []).status, 2);
  assert.equal(run('sums.js', ['--check', '--write']).status, 2);
});

// The docs quote fixtures and totals. These tests fail when a fixture changes and a doc does not.
const doc = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const pairsById = Object.fromEntries(JSON.parse(doc('fixtures/pairs.json')).map((p) => [p.id, p]));
const thousands = (n) => n.toLocaleString('en-US');
const percent = (t) => `${((100 * (t.english - t.laconic)) / t.english).toFixed(1)}%`;

test('README.md quotes fixture S2 exactly', () => {
  assert.ok(doc('README.md').includes(`\`\`\`\n${pairsById.S2.english}\n\`\`\``));
  assert.ok(doc('README.md').includes(`\`\`\`\n${pairsById.S2.laconic}\n\`\`\``));
});

test('SPEC.md quotes fixtures M1 and M2 exactly', () => {
  assert.ok(doc('SPEC.md').includes(`\`\`\`\n${pairsById.M1.laconic}\n\`\`\``));
  assert.ok(doc('SPEC.md').includes(`\`\`\`\n${pairsById.M2.laconic}\n\`\`\``));
});

test('README.md, SPEC.md, and CHANGELOG.md quote the stored totals', () => {
  const { totals, pairs } = stored();
  const o = totals.o200k_base;
  const readme = doc('README.md');
  assert.ok(readme.includes(`| o200k_base | ${thousands(o.english)} | ${thousands(o.laconic)} | ${percent(o)} |`));
  assert.ok(readme.includes(`| cl100k_base | ${thousands(totals.cl100k_base.english)} | ${thousands(totals.cl100k_base.laconic)} | ${percent(totals.cl100k_base)} |`));
  assert.ok(readme.includes(`| Anthropic legacy | ${thousands(totals.anthropic_legacy.english)} | ${thousands(totals.anthropic_legacy.laconic)} | ${percent(totals.anthropic_legacy)} |`));
  assert.ok(readme.includes(`${pairs.S2.o200k_base.english} tokens on o200k_base`));
  assert.ok(readme.includes(`${pairs.S2.o200k_base.laconic} tokens:`));
  assert.ok(doc('SPEC.md').includes(`${percent(o)} on o200k_base (${thousands(o.english)} to ${thousands(o.laconic)})`));
  assert.ok(doc('CHANGELOG.md').includes(`${percent(o)} fewer tokens on o200k_base`));
});
