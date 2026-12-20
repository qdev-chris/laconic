'use strict';
// Run with: node --test tools/lint.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { lintText, LONG_LINE_WORDS } = require('./lint.js');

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
  ['L02', 'retry w/ fewer keywords', 'retry with fewer keywords'],
  ['L02', 'tests & docs', 'tests, docs'],
  ['L03', 'formats, e.g. CSV', 'formats such as CSV'],
  ['L03', 'csv, json, etc.', 'csv, json'],
  ['L04', 'report to the planner', 'report to planner'],
  ['L05', 'Please summarize report', 'summarize report'],
  ['L06', 'I think cache is stale', 'assumed: cache stale'],
  ['L07', 'retry three times', 'retry 3 times'],
  ['L08', 'deadline: December 22', 'deadline: 2026-12-22'],
  ['L09', 'send at 9:00 AM', 'send at 2026-12-25T09:00-06:00'],
  ['L10', 'report done\nit failed twice', 'report done\nreport failed twice'],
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
