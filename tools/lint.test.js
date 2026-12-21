'use strict';
// Run with: node --test tools/lint.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const { lintText, RULES, LONG_LINE_WORDS } = require('./lint.js');

const pairs = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'pairs.json'), 'utf8'));
const rulesIn = (text) => lintText(text).map((f) => f.rule);

for (const p of pairs) {
  test(`${p.id}: Laconic side has no findings`, () => {
    assert.deepEqual(lintText(p.laconic), []);
  });
  test(`${p.id}: English side has at least 1 finding`, () => {
    assert.ok(lintText(p.english).length > 0);
  });
}

// [rule, text that breaks it, rewrite that passes it]
const cases = [
  ['L01', 'You MUST stop', 'must stop'],
  ['L01', 'NEVER retry', 'never retry'],
  ['L01', 'SHOULD log', 'should log'],
  ['L01', 'AVOID retries', 'avoid retries'],
  ['L01', 'MAY skip', 'may skip'],
  ['L01', 'ALWAYS log', 'log every action'],
  ['L01', 'CRITICAL: stop', 'must stop'],
  ['L01', 'IMPORTANT: stop', 'must stop'],
  ['L01', 'REQUIRED: stop', 'must stop'],
  ['L02', 'retry w/ fewer keywords', 'retry with fewer keywords'],
  ['L02', 'retry (w/ fewer keywords)', 'retry (with fewer keywords)'],
  ['L02', 'retry w/o cache', 'retry without cache'],
  ['L02', 'stop b/c log failed', 'stop. why: log failed'],
  ['L02', 'tests & docs', 'tests, docs'],
  ['L02', '& docs', 'docs'],
  ['L02', 'tests &', 'tests'],
  ['L02', 'tests + docs', 'tests, docs'],
  ['L02', 'send @ noon', 'send at noon'],
  ['L03', 'formats, e.g. CSV', 'formats such as CSV'],
  ['L03', 'formats, e.g CSV', 'formats such as CSV'],
  ['L03', 'CSV, i.e. text', 'CSV = text'],
  ['L03', 'csv, json, etc.', 'csv, json'],
  ['L03', 'csv, json, etc', 'etc-hosts file'],
  ['L04', 'report to the planner', 'report to planner'],
  ['L04', 'open a ticket', 'open ticket'],
  ['L04', 'write an essay', 'write essay'],
  ['L05', 'Please summarize report', 'summarize report'],
  ['L05', 'I want you to write essay', 'write essay'],
  ['L05', 'I need you to find prices', 'find prices'],
  ['L05', "I'd like you to find prices", 'find prices'],
  ['L05', 'I\u2019d like you to find prices', 'find prices'],
  ['L05', 'I would like you to find prices', 'find prices'],
  ['L05', 'can you find prices', 'find prices'],
  ['L05', 'could you find prices', 'find prices'],
  ['L05', 'would you find prices', 'find prices'],
  ['L05', 'make sure tests pass', 'must: tests pass'],
  ['L05', 'hi planner', 'hi-res image'],
  ['L05', 'hello planner', 'hello-world example'],
  ['L05', 'thanks planner', 'faster thanks to cache'],
  ['L05', 'thank you planner', 'planner'],
  ['L06', 'I think cache is stale', 'assumed: cache stale'],
  ['L06', 'I believe cache is stale', 'assumed: cache stale'],
  ['L06', 'it seems cache is stale', 'assumed: cache stale'],
  ['L06', 'basically done', 'done'],
  ['L06', 'actually done', 'done'],
  ['L06', 'just retry', 'just-in-time retry'],
  ['L06', 'really slow', 'slow'],
  ['L06', 'kind of slow', 'slow'],
  ['L06', 'sort of slow', 'slow'],
  ['L07', 'retry three times', 'retry 3 times'],
  ['L07', 'retry thirteen times', 'retry 13 times'],
  ['L07', 'fifty items', '50 items'],
  ['L07', 'one item', 'one-off item'],
  ['L07', 'zero errors', 'no one answered'],
  ['L08', 'deadline: December 22', 'deadline: 2026-12-22'],
  ['L08', 'deadline: Dec. 22nd', 'deadline: 2026-12-22'],
  ['L08', 'deadline: 22 December', 'deadline: 2026-12-22'],
  ['L08', 'deadline: 22nd of December', 'deadline: 2026-12-22'],
  ['L08', 'deadline: May 5', 'after 3 may skip'],
  ['L09', 'send at 9:00 AM', 'send at 2026-12-25T09:00-06:00'],
  ['L09', 'send at 5pm', 'send at 2026-12-25T17:00-06:00'],
  ['L09', 'send at 5 p.m.', 'send at 2026-12-25T17:00-06:00'],
  ['L09', 'send at 10 a.m', 'send at 2026-12-25T10:00-06:00'],
  ['L10', 'report done\nit failed twice', 'report done\nreport failed twice'],
  ['L10', 'note: it failed', 'note: report failed'],
  ['L10', 'its value changed', 'IT team owns deploy'],
  ['L10', 'they failed', 'tests failed'],
  ['L10', 'their value changed', 'He levels low'],
  ['L10', 'this failed', 'deploy failed'],
  ['L10', 'These failed', 'tests failed'],
  ['L10', '- she approved', '- editor approved'],
];

for (const [rule, bad, good] of cases) {
  test(`${rule} fires on ${JSON.stringify(bad)}`, () => {
    assert.ok(rulesIn(bad).includes(rule), `expected ${rule} in ${JSON.stringify(rulesIn(bad))}`);
  });
  test(`${rule} is quiet on ${JSON.stringify(good)}`, () => {
    assert.ok(!rulesIn(good).includes(rule), `unexpected ${rule} in ${JSON.stringify(rulesIn(good))}`);
  });
}

test('modal words in lowercase pass L01', () => {
  assert.ok(!rulesIn('must stop; never retry; should log').includes('L01'));
});

test('verbatim material is skipped', () => {
  assert.deepEqual(lintText('error "the file is missing"'), []);
  assert.deepEqual(lintText('run `cat the.log`'), []);
  assert.deepEqual(lintText('file: newsletters/the-draft.md'), []);
  assert.deepEqual(lintText('source: https://example.com/the/page'), []);
  assert.deepEqual(lintText('```\nYou MUST read the file\n```'), []);
});

test('L11 flags a line over the word limit', () => {
  const words = (n) => Array.from({ length: n }, (_, i) => `x${i}`).join(' ');
  assert.ok(rulesIn(words(LONG_LINE_WORDS + 1)).includes('L11'));
  assert.ok(!rulesIn(words(LONG_LINE_WORDS)).includes('L11'));
});

test('findings report line and column', () => {
  const [f] = lintText('done: tests\nreport to the planner');
  assert.equal(f.line, 2);
  assert.equal(f.col, 11);
  assert.equal(f.match, 'the');
});

test('severities match the table in SPEC.md section 6', () => {
  const errors = ['L01', 'L02', 'L03'];
  for (const r of RULES) assert.equal(r.severity, errors.includes(r.id) ? 'error' : 'warning', r.id);
  const [long] = lintText(Array.from({ length: LONG_LINE_WORDS + 1 }, () => 'x').join(' '));
  assert.equal(long.severity, 'warning');
});

test('allowlisted symbols pass', () => {
  assert.deepEqual(lintText('size >= 5; latency <= 2 s; ~20 min; build -> test; ambiguous reply = no approval'), []);
});

test('names that hold & or + pass L02', () => {
  for (const t of ['R&D team', 'C++ code', 'a+b']) assert.ok(!rulesIn(t).includes('L02'), t);
});

test('paths that hold shorthand pass L02', () => {
  assert.deepEqual(lintText('file: src/w/o.txt'), []);
});

test('a.m. is a clock time, not an article', () => {
  assert.deepEqual(rulesIn('send at 5 a.m.'), ['L09']);
});

test('list markers are skipped and columns stay true', () => {
  for (const marker of ['- ', '* ', '+ ', '1. ']) {
    const [f, ...rest] = lintText(`${marker}the planner`);
    assert.deepEqual(rest, []);
    assert.equal(f.rule, 'L04');
    assert.equal(f.col, marker.length + 1);
  }
});

test('L10 reports the pronoun, not the key before it', () => {
  const [f] = lintText('note: it failed');
  assert.equal(f.col, 7);
  assert.equal(f.match, 'it');
});

test('more verbatim forms are skipped', () => {
  assert.deepEqual(lintText('error \u201cthe file is missing\u201d'), []);
  assert.deepEqual(lintText('run ``cat `the` log``'), []);
  assert.deepEqual(lintText('~~~\nYou MUST read the file\n~~~'), []);
  assert.deepEqual(lintText('```\r\nYou MUST read the file\r\n```\r\ndone'), []);
});

test('a 1-line code span does not open a fenced block', () => {
  assert.deepEqual(rulesIn('```js the```\nYou MUST stop'), ['L01']);
});

test('a longer fence holds a shorter one', () => {
  assert.deepEqual(rulesIn('````\n```\nthe\n```\nMUST\n````\nthe end'), ['L04']);
});

test('findings are sorted by line, then column', () => {
  const found = lintText('report to the planner & the editor\nYou MUST stop');
  assert.deepEqual(found.map((f) => [f.line, f.col]), [[1, 11], [1, 23], [1, 25], [2, 5]]);
});

// CLI
const LINT = path.join(__dirname, 'lint.js');
const PAIRS = path.join(__dirname, '..', 'fixtures', 'pairs.json');
const run = (args, input = '') => spawnSync(process.execPath, [LINT, ...args], { input, encoding: 'utf8' });
const tmp = (name, text) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'laconic-lint-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, text);
  return file;
};

test('CLI exits 0 on clean text and on warnings without --strict', () => {
  assert.equal(run([], 'must stop\n').status, 0);
  assert.equal(run([], 'report to the planner\n').status, 0);
});

test('CLI exits 1 on an error, and on a warning with --strict', () => {
  assert.equal(run([], 'You MUST stop\n').status, 1);
  assert.equal(run(['--strict'], 'report to the planner\n').status, 1);
});

test('CLI --json prints findings per source', () => {
  const out = JSON.parse(run(['--json'], 'You MUST stop\n').stdout);
  assert.equal(out.length, 1);
  assert.equal(out[0].source, '<stdin>');
  assert.deepEqual(Object.keys(out[0].findings[0]), ['line', 'col', 'rule', 'severity', 'spec', 'message', 'match']);
});

test('CLI lints the Laconic fixtures clean and the English ones not', () => {
  assert.equal(run(['--pairs', PAIRS, '--field', 'laconic', '--strict']).status, 0);
  assert.equal(run(['--pairs', PAIRS, '--field', 'english', '--strict']).status, 1);
});

test('CLI exits 2 on usage and input errors', () => {
  assert.equal(run(['--nope']).status, 2);
  assert.equal(run(['--pairs']).status, 2);
  assert.equal(run(['--pairs', PAIRS, '--field']).status, 2);
  assert.equal(run(['--pairs', PAIRS, '--field', 'nope']).status, 2);
  assert.equal(run(['--pairs', PAIRS, 'extra.txt']).status, 2);
  assert.equal(run(['--pairs', '']).status, 2);
  assert.equal(run([path.join(os.tmpdir(), 'laconic-no-such-file.txt')]).status, 2);
  assert.equal(run(['--pairs', tmp('bad.json', '{bad')]).status, 2);
  assert.equal(run(['--pairs', tmp('object.json', '{"a":1}')]).status, 2);
  assert.equal(run(['--pairs', tmp('null.json', '[null]')]).status, 2);
  assert.equal(run(['--pairs', tmp('empty.json', '[]')]).status, 2);
});

test('CLI --help prints usage to stdout and exits 0', () => {
  const r = run(['--help']);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^usage:/);
});
