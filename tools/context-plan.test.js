'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { imageTokens, textTokens, stage1, stage2, SIZES } = require('../evals/context/cost.js');
const { stage1Verdict, stage2Verdict } = require('../evals/context/rules.js');

test('image tokens follow the page limits and beat text at both sizes', () => {
  assert.equal(imageTokens(600, SIZES.small), 64); // 224 x 224 px
  for (const chars of [600, 6000, 24000, 180000]) for (const size of Object.values(SIZES)) assert.ok(imageTokens(chars, size) < 0.6 * textTokens(chars));
});

test('the expected cost of each stage is under its proposed cap', () => {
  const one = ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5'].map((m) => stage1(m));
  assert.equal(one.reduce((a, r) => a + r.calls, 0), 648);
  assert.ok(one.reduce((a, r) => a + r.usd, 0) < 18);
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
