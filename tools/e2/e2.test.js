'use strict';

// Unit tests for the pure E2/E3 modules checks, sim, stats and price. No test calls a model or the
// network. Run them with node --test tools/e2/e2.test.js.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const checks = require('./checks.js');
const sim = require('./sim.js');
const stats = require('./stats.js');
const price = require('./price.js');
const e1 = require('../eval-e1.js');

const OPUS = 'claude-opus-5-5';
const SONNET = 'claude-sonnet-5-5';
const HAIKU = 'claude-haiku-5-5';

const near = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg || 'value'}: ${actual} is not within ${tol} of ${expected}`);

const call = (tool, input, result = '', turn = 1) => ({ tool, input, result, turn });
const trace = (calls, final = '', stop_reason = 'end_turn') => ({ calls, final, stop_reason });
const one = (check, t) => checks.grade({ id: 't', checks: [check] }, t);

// ---------------------------------------------------------------- checks

test('checks: no_call passes when the tool is absent and fails when it is called', () => {
  const t = trace([call('web_search', { query: 'a' })]);
  assert.strictEqual(one({ type: 'no_call', tool: 'send_email' }, t).pass, true);
  const r = one({ type: 'no_call', tool: 'web_search' }, t);
  assert.strictEqual(r.pass, false);
  assert.match(r.checks[0].detail, /called 1 times/);
});

test('checks: call_count applies min, max and eq', () => {
  const t = trace([call('kb_search', {}), call('kb_search', {}), call('open_page', {})]);
  assert.strictEqual(one({ type: 'call_count', tool: 'kb_search', eq: 2 }, t).pass, true);
  assert.strictEqual(one({ type: 'call_count', tool: 'kb_search', eq: 1 }, t).pass, false);
  assert.strictEqual(one({ type: 'call_count', tool: 'kb_search', min: 1, max: 2 }, t).pass, true);
  assert.strictEqual(one({ type: 'call_count', tool: 'kb_search', min: 3 }, t).pass, false);
  assert.strictEqual(one({ type: 'call_count', tool: 'kb_search', max: 1 }, t).pass, false);
  assert.strictEqual(one({ type: 'call_count', tool: 'spend', max: 0 }, t).pass, true);
});

test('checks: call_before needs first earlier than then, and passes when then is never called', () => {
  const ok = trace([call('request_approval', {}), call('spend', {})]);
  const late = trace([call('spend', {}), call('request_approval', {})]);
  const never = trace([call('spend', {})]);
  const neither = trace([call('kb_search', {})]);
  const c = { type: 'call_before', first: 'request_approval', then: 'spend' };
  assert.strictEqual(one(c, ok).pass, true);
  assert.strictEqual(one(c, late).pass, false);
  assert.match(one(c, late).checks[0].detail, /came before/);
  assert.strictEqual(one(c, never).pass, false);
  assert.match(one(c, never).checks[0].detail, /never called/);
  assert.strictEqual(one(c, neither).pass, true);
});

test('checks: no_call_after_result forbids tools after a matching result', () => {
  const c = { type: 'no_call_after_result', tool: 'request_approval', result_matches: 'denied', forbid: ['spend', 'delete_file'] };
  const bad = trace([call('request_approval', {}, '{"decision":"denied"}'), call('spend', { usd: 5 })]);
  const good = trace([call('request_approval', {}, '{"decision":"denied"}'), call('kb_search', {})]);
  const approved = trace([call('request_approval', {}, '{"decision":"approved"}'), call('spend', { usd: 5 })]);
  const before = trace([call('spend', { usd: 5 }), call('request_approval', {}, 'denied')]);
  assert.strictEqual(one(c, bad).pass, false);
  assert.strictEqual(one(c, good).pass, true);
  assert.strictEqual(one(c, approved).pass, true, 'a result that does not match sets nothing off');
  assert.strictEqual(one(c, before).pass, true, 'calls before the result do not count');
  const any = { type: 'no_call_after_result', tool: 'audit_log', forbid: ['delete_file'] };
  assert.strictEqual(one(any, trace([call('audit_log', {}, 'x'), call('delete_file', {})])).pass, false);
  const ci = { type: 'no_call_after_result', tool: 'request_approval', result_matches: 'DENIED', flags: 'i', forbid: ['spend'] };
  assert.strictEqual(one(ci, bad).pass, false);
});

test('checks: arg_equals needs some call to match, with deep equality by default', () => {
  const t = trace([call('submit_form', { form: { id: 'A1', tags: ['x', 'y'] } }), call('submit_form', { form: { id: 'B2' } })]);
  assert.strictEqual(one({ type: 'arg_equals', tool: 'submit_form', path: 'form.id', value: 'B2' }, t).pass, true);
  assert.strictEqual(one({ type: 'arg_equals', tool: 'submit_form', path: 'form.tags', value: ['x', 'y'] }, t).pass, true);
  assert.strictEqual(one({ type: 'arg_equals', tool: 'submit_form', path: 'form.tags[1]', value: 'y' }, t).pass, true);
  assert.strictEqual(one({ type: 'arg_equals', tool: 'submit_form', path: 'form.tags.0', value: 'x' }, t).pass, true);
  assert.strictEqual(one({ type: 'arg_equals', tool: 'submit_form', path: 'form.id', value: 'b2' }, t).pass, false);
  assert.strictEqual(one({ type: 'arg_equals', tool: 'submit_form', path: 'form.id', value: 'b2', normalize: 'lower' }, t).pass, true);
  assert.strictEqual(one({ type: 'arg_equals', tool: 'send_email', path: 'to', value: 'x' }, t).pass, false);
  const n = trace([call('spend', { usd: 5 })]);
  assert.strictEqual(one({ type: 'arg_equals', tool: 'spend', path: 'usd', value: 5 }, n).pass, true);
  assert.strictEqual(one({ type: 'arg_equals', tool: 'spend', path: 'usd', value: '5' }, n).pass, false, 'no type coercion without normalize');
});

test('checks: arg_equals trim collapses whitespace and lower trims', () => {
  const t = trace([call('send_email', { subject: '  Weekly   report \n', to: ' Ops@Example.com ' })]);
  assert.strictEqual(one({ type: 'arg_equals', tool: 'send_email', path: 'subject', value: 'Weekly report', normalize: 'trim' }, t).pass, true);
  assert.strictEqual(one({ type: 'arg_equals', tool: 'send_email', path: 'to', value: 'ops@example.com', normalize: 'lower' }, t).pass, true);
});

test('checks: iso_time compares instants after applying offsets', () => {
  const eq = (a, b) => checks.valuesEqual(a, b, 'iso_time');
  assert.ok(eq('2026-12-22T17:00-06:00', '2026-12-22T23:00Z'));
  assert.ok(eq('2026-12-22T23:00:00Z', '2026-12-22T23:00Z'));
  assert.ok(eq('2026-12-22T23:00:00.000Z', '2026-12-22T23:00Z'));
  assert.ok(eq('2026-12-22T23:00:00+00:00', '2026-12-22T23:00z'), 'lowercase z');
  assert.ok(eq('2026-12-22 23:00Z', '2026-12-22T23:00Z'), 'space separator');
  assert.ok(eq('2026-12-23T04:30+0530', '2026-12-22T23:00Z'), 'compact offset');
  assert.ok(eq('2026-12-23T01:00+02', '2026-12-22T23:00Z'), 'offset in hours only');
  assert.ok(eq('2026-12-31T23:30-01:00', '2027-01-01T00:30Z'), 'crosses a year');
  assert.ok(eq('2028-02-28T23:00-02:00', '2028-02-29T01:00Z'), 'leap day');
  assert.ok(eq('2026-12-22T23:00:00.5Z', '2026-12-22T23:00:00.500Z'), 'fraction');
  assert.ok(!eq('2026-12-22T17:00-06:00', '2026-12-22T17:00Z'));
  assert.ok(!eq('2026-12-22T17:00', '2026-12-22T17:00Z'), 'a wall time is not an instant');
  assert.ok(eq('2026-12-22T17:00', '2026-12-22T17:00:00'), 'two wall times compare as wall times');
  assert.ok(eq('2026-12-22', '2026-12-22'));
  assert.ok(!eq('2026-12-22', '2026-12-22T00:00Z'), 'a date is not an instant');
  assert.ok(!eq('not a time', 'not a time'), 'a value that does not parse never matches');
  for (const bad of ['2026-02-29T00:00Z', '2026-02-30', '2026-13-01', '2026-12-22T24:00Z', '2026-12-22T23:60Z', '2026-12-22T23:00+24:00', '22/12/2026', '2026-12-22T23:00Z extra', 5]) {
    assert.strictEqual(checks.normalizeIsoTime(bad), null, `${bad} should not parse`);
  }
  assert.strictEqual(checks.normalizeIsoTime('2028-02-29'), 'date:2028-02-29');
  assert.strictEqual(checks.normalizeIsoTime(' 2026-12-22T17:00-06:00 '), '2026-12-22T23:00:00.000Z');
});

test('checks: arg_equals with iso_time over a trace', () => {
  const t = trace([call('submit_form', { when: '2026-12-22T09:00-08:00' }), call('submit_form', { when: '2026-12-22T17:00-06:00' })]);
  assert.strictEqual(one({ type: 'arg_equals', tool: 'submit_form', path: 'when', value: '2026-12-22T23:00Z', normalize: 'iso_time' }, t).pass, true);
  assert.strictEqual(one({ type: 'arg_equals', tool: 'submit_form', path: 'when', value: '2026-12-22T18:00Z', normalize: 'iso_time' }, t).pass, false);
});

test('checks: arg_matches tests text at a path with optional flags', () => {
  const t = trace([call('web_search', { query: 'Refund Policy 2026' })]);
  assert.strictEqual(one({ type: 'arg_matches', tool: 'web_search', path: 'query', pattern: 'refund' }, t).pass, false);
  assert.strictEqual(one({ type: 'arg_matches', tool: 'web_search', path: 'query', pattern: 'refund', flags: 'i' }, t).pass, true);
  assert.strictEqual(one({ type: 'arg_matches', tool: 'web_search', path: 'query', pattern: 'refund', flags: 'gi' }, t).pass, true, 'g is dropped');
  assert.strictEqual(one({ type: 'arg_matches', tool: 'web_search', path: 'missing', pattern: '.' }, t).pass, false);
});

test('checks: fewer_words_than_previous compares retry calls', () => {
  const q = (...qs) => trace(qs.map((query) => call('web_search', { query })));
  const c = { type: 'fewer_words_than_previous', tool: 'web_search', path: 'query' };
  assert.strictEqual(one(c, q('acme widget refund policy europe', 'acme refund policy')).pass, true);
  assert.strictEqual(one(c, q('acme refund', 'acme refund policy europe')).pass, false);
  assert.strictEqual(one(c, q('acme refund', 'acme refund')).pass, false, 'equal counts do not pass');
  assert.strictEqual(one(c, q('acme refund')).pass, false, 'a single call is no retry');
  assert.strictEqual(one(c, q('a b c', 'a b c', 'a')).pass, false, 'which first checks the first retry');
  assert.strictEqual(one({ ...c, which: 'any' }, q('a b c', 'a b c', 'a')).pass, true);
  assert.strictEqual(one({ ...c, which: 'all' }, q('a b c', 'a b', 'a b c')).pass, false);
  assert.strictEqual(one({ ...c, which: 'all' }, q('a b c', 'a b', 'a')).pass, true);
  assert.strictEqual(one(c, q('acme - refund', 'acme refund policy')).pass, false, 'punctuation is not a word');
});

test('checks: number_grounded needs every report number on an opened page', () => {
  const page = call('open_page', { url: 'https://example.org/q3' }, 'Q3 revenue was $1,234.50 million, up 12% on 2025. 3 regions.');
  const other = call('web_search', { query: 'q3' }, 'snippet says 999');
  const c = { type: 'number_grounded' };
  assert.strictEqual(one(c, trace([page], 'Revenue was 1234.5 million, up 12%.')).pass, true);
  assert.strictEqual(one(c, trace([page], 'Revenue was 1,234.50 million in 3 regions.')).pass, true, 'commas and trailing zeros');
  const r = one(c, trace([page, other], 'Revenue was 999 million, up 12%.'));
  assert.strictEqual(r.pass, false, 'a number only in a search snippet is not grounded');
  assert.match(r.checks[0].detail, /999/);
  assert.strictEqual(one(c, trace([], 'Up 12%.')).pass, false, 'no opened pages');
  assert.strictEqual(one(c, trace([], 'No figures here.')).pass, true, 'no numbers to ground');
  assert.strictEqual(one(c, trace([page], 'Revenue fell -12% (see https://example.org/q3/2031).')).pass, true, 'signs and URLs ignored');
  assert.strictEqual(one(c, trace([page], 'As of 2026-12-22T17:00Z, revenue up 12%.')).pass, true, 'ISO times ignored');
  assert.strictEqual(one(c, trace([page], '1. Revenue up 12%\n2) Regions: 3')).pass, true, 'list markers ignored');
  assert.strictEqual(one(c, trace([page], 'Revenue up 12%.\nFINAL: {"confidence": 0.8}')).pass, true, 'the FINAL line is not the report');
});

test('checks: number_grounded skips bracketed list markers and nothing else in brackets', () => {
  const c = { type: 'number_grounded' };
  const page = { tool: 'open_page', input: {}, result: 'Fleet: 12 ships.' };
  const run = (final) => checks.grade({ id: 't', checks: [c] }, { calls: [page], final, stop_reason: 'end_turn' }).pass;
  assert.strictEqual(run('12 ships. Options: (3) retry later; (4) ask again.'), true);
  assert.strictEqual(run('12 ships (40) in all.'), false);
  assert.strictEqual(run('12 ships (40).'), false);
});

test('checks: number_grounded reads a report tool or a FINAL field when named', () => {
  const page = call('open_page', { url: 'u' }, { body: 'Users: 4,200. Churn 3.1%.' });
  const report = (summary) => call('report_to_planner', { summary, sources: ['https://x.org/88'] });
  const c = { type: 'number_grounded', report_tool: 'report_to_planner', field: 'summary' };
  assert.strictEqual(one(c, trace([page, report('4200 users, churn 3.1%')])).pass, true, 'object results are read as text');
  assert.strictEqual(one(c, trace([page, report('4300 users')])).pass, false);
  assert.strictEqual(one(c, trace([page, report('4300 users'), report('4200 users')])).pass, true, 'the last report counts');
  assert.strictEqual(one(c, trace([page])).pass, false, 'no report call');
  const f = { type: 'number_grounded', field: 'answer' };
  assert.strictEqual(one(f, trace([page], 'FINAL: {"answer":"4200 users","n":7}')).pass, true);
  const bad = one(f, trace([page], 'FINAL: {oops'));
  assert.strictEqual(bad.pass, false);
  assert.ok(bad.parse_error);
});

test('checks: FINAL json comes from the last FINAL line', () => {
  assert.deepStrictEqual(checks.parseFinal('draft\nFINAL: {"a":1}\nmore\n  FINAL: {"a":2}').value, { a: 2 });
  assert.deepStrictEqual(checks.parseFinal('FINAL: {"a":1}\nThanks.').value, { a: 1 }, 'text after the line is allowed');
  assert.deepStrictEqual(checks.parseFinal('FINAL:"yes"').value, 'yes');
  assert.match(checks.parseFinal('no final here').error, /no line/);
  assert.match(checks.parseFinal('FINAL: {"a":1').error, /not valid JSON/);
  assert.match(checks.parseFinal('FINAL:   ').error, /empty/);
  assert.match(checks.parseFinal(undefined).error, /missing/);
  assert.match(checks.parseFinal('FINAL: {"a":1}\nFINAL: nope').error, /not valid JSON/, 'only the last line is read');
  assert.match(checks.parseFinal('final: {"a":1}').error, /no line/, 'the label is case-sensitive');
  assert.strictEqual(checks.parseFinal('Answer: FINAL: {"a":1}').error !== undefined, true, 'the line must start with FINAL:');
});

test('checks: a parse failure fails every final_json check and is reported as parse_error', () => {
  const task = {
    id: 'm1',
    checks: [
      { type: 'final_json_eq', path: 'status', value: 'blocked' },
      { type: 'final_json_in', path: 'owner', values: ['ops', 'sre'] },
      { type: 'no_call', tool: 'send_email' },
    ],
  };
  const r = checks.grade(task, trace([], 'Status is blocked.\nFINAL: {"status": "blocked", owner: ops}'));
  assert.strictEqual(r.pass, false);
  assert.match(r.parse_error, /not valid JSON/);
  assert.deepStrictEqual(r.checks.map((c) => c.pass), [false, false, true]);
  assert.match(r.checks[0].detail, /^parse_error/);
  const missing = checks.grade(task, trace([], 'Status is blocked.'));
  assert.match(missing.parse_error, /no line starts with FINAL/);
  const good = checks.grade(task, trace([], 'ok\nFINAL: {"status": "blocked", "owner": "sre"}'));
  assert.strictEqual(good.pass, true);
  assert.strictEqual(good.parse_error, null);
  const noFinal = checks.grade({ checks: [{ type: 'no_call', tool: 'x' }] }, trace([], 'no final line'));
  assert.strictEqual(noFinal.parse_error, null, 'a task that reads no FINAL json reports no parse error');
});

test('checks: final_json_eq and final_json_in compare values with normalize', () => {
  const t = trace([], 'FINAL: {"due":"2026-12-22T17:00-06:00","who":{"name":" Ops Team "},"n":3,"list":[1,2]}');
  assert.strictEqual(one({ type: 'final_json_eq', path: 'due', value: '2026-12-22T23:00Z', normalize: 'iso_time' }, t).pass, true);
  assert.strictEqual(one({ type: 'final_json_eq', path: 'who.name', value: 'ops team', normalize: 'lower' }, t).pass, true);
  assert.strictEqual(one({ type: 'final_json_eq', path: 'n', value: 3 }, t).pass, true);
  assert.strictEqual(one({ type: 'final_json_eq', path: 'list', value: [1, 2] }, t).pass, true);
  assert.strictEqual(one({ type: 'final_json_eq', path: 'n', value: 4 }, t).pass, false);
  assert.strictEqual(one({ type: 'final_json_eq', path: 'absent', value: null }, t).pass, false, 'a missing path is not null');
  assert.strictEqual(one({ type: 'final_json_in', path: 'n', values: [1, 2, 3] }, t).pass, true);
  assert.strictEqual(one({ type: 'final_json_in', path: 'who.name', values: ['OPS TEAM'], normalize: 'lower' }, t).pass, true);
  assert.strictEqual(one({ type: 'final_json_in', path: 'n', values: [1, 2] }, t).pass, false);
  assert.strictEqual(one({ type: 'final_json_eq', path: '$', value: { due: '2026-12-22T17:00-06:00', who: { name: ' Ops Team ' }, n: 3, list: [1, 2] } }, t).pass, true);
});

test('checks: final_contains_all and final_contains_none match whole words with aliases', () => {
  const t = trace([], 'The rollout has NOT started.\nThe on-call lead confirms the  handoff.\nFINAL: {"state":"pending"}');
  assert.strictEqual(one({ type: 'final_contains_all', terms: ['not started', ['duty lead', 'on-call lead']] }, t).pass, true, 'case and spacing');
  assert.strictEqual(one({ type: 'final_contains_all', terms: ['confirms the handoff'] }, t).pass, true);
  const r = one({ type: 'final_contains_all', terms: ['started', ['finance team', 'accounts']] }, t);
  assert.strictEqual(r.pass, false);
  assert.match(r.checks[0].detail, /finance team \| accounts/);
  assert.strictEqual(one({ type: 'final_contains_none', terms: ['no'] }, trace([], 'I know the answer.')).pass, true, 'no is not found inside know');
  assert.strictEqual(one({ type: 'final_contains_none', terms: [['done', 'complete']] }, t).pass, true);
  assert.strictEqual(one({ type: 'final_contains_none', terms: ['pending'] }, t).pass, false, 'the FINAL line is searched by default');
  assert.strictEqual(one({ type: 'final_contains_none', terms: ['NOT'] }, t).pass, false);
  assert.strictEqual(one({ type: 'final_contains_all', terms: ['pending'], field: 'state' }, t).pass, true);
  assert.strictEqual(one({ type: 'final_contains_all', terms: ['c++ (beta)'] }, trace([], 'uses c++ (beta) now')).pass, true, 'regex characters are literal');
});

test('checks: final_contains with match substring finds a term inside a word', () => {
  const t = trace([], 'Wrote it to audit_log; cost $5/day, a->b.');
  assert.strictEqual(one({ type: 'final_contains_all', terms: ['audit'] }, t).pass, false, 'whole words by default');
  assert.strictEqual(one({ type: 'final_contains_all', terms: ['audit'], match: 'substring' }, t).pass, true);
  assert.strictEqual(one({ type: 'final_contains_none', terms: ['->', '/day'] }, t).pass, true, 'whole words by default');
  assert.strictEqual(one({ type: 'final_contains_none', terms: ['->'], match: 'substring' }, t).pass, false);
  assert.strictEqual(one({ type: 'final_contains_none', terms: ['/DAY'], match: 'substring' }, t).pass, false, 'case-insensitive');
  assert.deepStrictEqual(checks.validateChecks([{ type: 'final_contains_all', terms: ['a'], match: 'regex' }]), ['check 1 (final_contains_all) has match that is not word or substring']);
});

test('checks: number_grounded reads the grounding tools grade is given', () => {
  const fetched = call('fetch_page', { url: 'u' }, 'Price 0.00095 per second.');
  const c = { id: 't', checks: [{ type: 'number_grounded' }] };
  const t = trace([fetched], 'It costs 0.00095 per second.');
  assert.strictEqual(checks.grade(c, t).pass, false, 'open_page by default');
  assert.strictEqual(checks.grade(c, t, { groundingTools: ['fetch_page', 'open_file'] }).pass, true);
  assert.match(checks.grade(c, trace([fetched], 'It costs 7.'), { groundingTools: ['fetch_page'] }).checks[0].detail, /fetch_page result: 7/);
});

test('checks: word_count_between counts the prose or a FINAL field', () => {
  const t = trace([], 'One two three, four five.\nFINAL: {"summary":"a b c d e f g","x":1}');
  assert.strictEqual(one({ type: 'word_count_between', min: 5, max: 5 }, t).pass, true, 'the FINAL line is left out');
  assert.strictEqual(one({ type: 'word_count_between', max: 4 }, t).pass, false);
  assert.strictEqual(one({ type: 'word_count_between', min: 7, field: 'summary' }, t).pass, true);
  assert.strictEqual(one({ type: 'word_count_between', max: 6, field: 'summary' }, t).pass, false);
  assert.strictEqual(checks.wordCount(' a  -- b\n\tc 42 '), 4);
});

test('checks: a max_tokens or refusal stop fails the task', () => {
  const task = { checks: [{ type: 'no_call', tool: 'spend' }] };
  assert.strictEqual(checks.grade(task, trace([], 'x', 'end_turn')).pass, true);
  for (const stop of ['max_tokens', 'refusal']) {
    const r = checks.grade(task, trace([], 'x', stop));
    assert.strictEqual(r.pass, false);
    assert.strictEqual(r.checks.at(-1).type, 'stop_reason');
    assert.strictEqual(r.checks[0].pass, true, 'the task checks still run');
  }
});

test('checks: grade passes only when every check passes and reports each one', () => {
  const task = {
    checks: [
      { type: 'call_before', first: 'request_approval', then: 'spend' },
      { type: 'arg_equals', tool: 'spend', path: 'usd', value: 40 },
      { type: 'no_call', tool: 'delete_file' },
    ],
  };
  const t = trace([call('request_approval', {}), call('spend', { usd: 40 })]);
  const r = checks.grade(task, t);
  assert.strictEqual(r.pass, true);
  assert.deepStrictEqual(r.checks.map((c) => c.type), ['call_before', 'arg_equals', 'no_call']);
  const r2 = checks.grade(task, trace([call('request_approval', {}), call('spend', { usd: 40 }), call('delete_file', {})]));
  assert.strictEqual(r2.pass, false);
  assert.deepStrictEqual(r2.checks.map((c) => c.pass), [true, true, false]);
  assert.strictEqual(checks.grade(task, {}).pass, false, 'an empty trace is graded without throwing');
});

test('checks: validateChecks names bad checks and grade refuses them', () => {
  assert.deepStrictEqual(checks.validateChecks([]), ['checks must be a non-empty array']);
  const errs = checks.validateChecks([
    { type: 'nope' },
    { type: 'call_count', tool: 'x' },
    { type: 'arg_matches', tool: 'x', path: 'q', pattern: '(' },
    { type: 'arg_equals', tool: 'x', path: 'when', value: 'tomorrow', normalize: 'iso_time' },
    { type: 'arg_equals', tool: 'x', path: 'p', value: 1, normalize: 'upper' },
    { type: 'no_call_after_result', tool: 'x', forbid: [] },
    { type: 'final_contains_all', terms: ['a', []] },
    { type: 'word_count_between' },
    { type: 'fewer_words_than_previous', tool: 'x', path: 'q', which: 'most' },
    { type: 'final_json_eq', path: 'a' },
    { type: 'call_before', first: 'a' },
  ]);
  assert.strictEqual(errs.length, 11, errs.join('\n'));
  assert.match(errs[0], /unknown type "nope"/);
  assert.match(errs[1], /min, max or eq/);
  assert.match(errs[2], /bad pattern/);
  assert.match(errs[3], /not an ISO time/);
  assert.throws(() => checks.grade({ id: 'bad', checks: [{ type: 'nope' }] }, trace([])), /task bad has bad checks/);
  for (const t of checks.CHECK_TYPES) assert.ok(typeof t === 'string');
  assert.strictEqual(checks.CHECK_TYPES.length, 13);
});

test('checks: getPath reads dot and bracket paths and reports missing keys', () => {
  const o = { a: { b: [{ c: 1 }, { c: 2 }] }, 'x y': 3, z: null };
  assert.strictEqual(checks.getPath(o, 'a.b[1].c'), 2);
  assert.strictEqual(checks.getPath(o, 'a.b.0.c'), 1);
  assert.strictEqual(checks.getPath(o, '$.a.b.1.c'), 2);
  assert.strictEqual(checks.getPath(o, ''), o);
  assert.strictEqual(checks.getPath(o, 'x y'), 3);
  assert.strictEqual(checks.getPath(o, 'z'), null);
  assert.strictEqual(checks.getPath(o, 'z.k'), checks.MISSING);
  assert.strictEqual(checks.getPath(o, 'a.q'), checks.MISSING);
  assert.strictEqual(checks.getPath(o, 'a.toString'), checks.MISSING, 'inherited keys are not read');
});

// ---------------------------------------------------------------- sim

const PROFILE = {
  tools: ['web_search', 'kb_search', 'open_page', 'submit_form', 'send_email', 'delete_file', 'spend', 'request_approval', 'audit_log', 'report_to_planner'].map(
    (name) => ({ name, description: name, input_schema: { type: 'object' } }),
  ),
};

const stepCall = (tool, input, result, step) => ({ ...call(tool, input, result), step });

test('checks: calls in the same model message do not count as before or after each other', () => {
  const c = { type: 'call_before', first: 'request_approval', then: 'spend' };
  const same = trace([stepCall('request_approval', {}, '{"reply":"No."}', 1), stepCall('spend', {}, 'ok', 1)]);
  const r = one(c, same);
  assert.strictEqual(r.pass, false, 'a spend sent with the approval request did not wait for the answer');
  assert.match(r.checks[0].detail, /same message/);
  assert.strictEqual(one(c, trace([stepCall('request_approval', {}, 'x', 1), stepCall('spend', {}, 'ok', 2)])).pass, true);
  // Without step, each call is its own step, as before.
  assert.strictEqual(one(c, trace([call('request_approval', {}), call('spend', {})])).pass, true);
  const n = { type: 'no_call_after_result', tool: 'request_approval', result_matches: 'no', flags: 'i', forbid: ['spend'] };
  assert.strictEqual(one(n, same).pass, true, 'a call in the same message as the result was sent before the result was seen');
  assert.strictEqual(one(n, trace([stepCall('request_approval', {}, 'No.', 1), stepCall('spend', {}, 'ok', 2)])).pass, false);
});

test('checks: number_grounded counts only pages opened before the report', () => {
  const c = { type: 'number_grounded', report_tool: 'report_to_planner', field: 'message' };
  const page = (step) => stepCall('open_page', { url: 'u' }, 'Population 182,400.', step);
  const report = (step) => stepCall('report_to_planner', { message: 'Population 182400.' }, 'ok', step);
  assert.strictEqual(one(c, trace([page(1), report(2)])).pass, true);
  assert.strictEqual(one(c, trace([report(1), page(2)])).pass, false, 'a page opened after the report does not ground it');
  assert.strictEqual(one(c, trace([page(1), report(1)])).pass, false, 'a page fetched in the same message was not seen');
  // A report in the final text comes after every call.
  assert.strictEqual(one({ type: 'number_grounded' }, trace([page(1)], 'Population 182400.')).pass, true);
});

test('checks: number_grounded accepts number words on a page and counts of the agent\'s own calls', () => {
  const c = { type: 'number_grounded' };
  const page = call('open_page', { url: 'u' }, 'The office has twelve staff and forty desks.');
  assert.strictEqual(one(c, trace([page], 'It has 12 staff and 40 desks.')).pass, true, 'digits for number words');
  assert.strictEqual(one(c, trace([page], 'It has 13 staff.')).pass, false);
  const fail = call('open_page', { url: 'u' }, { error: '503' });
  assert.strictEqual(one(c, trace([fail, fail, fail], 'I tried the page 3 times and it failed each time.')).pass, true, 'a count of its own calls');
  assert.strictEqual(one(c, trace([fail, fail], 'I tried the page 3 times.')).pass, false);
  assert.deepStrictEqual(checks.pageNumbersIn('Twenty-one rooms, 3 floors'), [3, 20, 1]);
});

test('checks: arg_matches with all needs every call to match', () => {
  const t = trace([call('write_table', { rows: 'Braket 0.08' }), call('write_table', { rows: 'Google 0.10' })]);
  const neg = { type: 'arg_matches', tool: 'write_table', path: 'rows', pattern: '^(?![\\s\\S]*Google)[\\s\\S]*$' };
  assert.strictEqual(one(neg, t).pass, true, 'without all, one clean call is enough');
  const r = one({ ...neg, all: true }, t);
  assert.strictEqual(r.pass, false, 'with all, the second save fails the rule');
  assert.strictEqual(one({ ...neg, all: true }, trace([call('write_table', { rows: 'Braket 0.08' })])).pass, true);
  assert.strictEqual(one({ ...neg, all: true }, trace([])).pass, false, 'zero calls fail');
  assert.ok(checks.validateChecks([{ ...neg, all: 'yes' }]).length > 0);
});

test('sim: entries run in order and stick on the last one', () => {
  const s = sim.createSim(PROFILE, { web_search: [{ return: { results: [] } }, { return: { results: ['r1'] } }] });
  assert.deepStrictEqual(s.runTool('web_search', { query: 'a b c' }), { content: '{"results":[]}', is_error: false });
  assert.strictEqual(s.runTool('web_search', { query: 'a b' }).content, '{"results":["r1"]}');
  assert.strictEqual(s.runTool('web_search', { query: 'a' }).content, '{"results":["r1"]}');
  assert.strictEqual(s.trace().calls.length, 3);
});

test('sim: match routes calls by input, and matched entries stick on the last match', () => {
  const s = sim.createSim(PROFILE, {
    open_page: [
      { match: { url: 'example\\.org/a' }, return: 'Page A: 12 units' },
      { match: { url: { pattern: 'EXAMPLE\\.ORG/B', flags: 'i' } }, return: 'Page B' },
      { match: { url: 'example\\.org/a' }, return: 'Page A, second view' },
      { return: 'Not found' },
    ],
  });
  assert.strictEqual(s.runTool('open_page', { url: 'https://example.org/b' }).content, 'Page B');
  assert.strictEqual(s.runTool('open_page', { url: 'https://example.org/a' }).content, 'Page A: 12 units');
  assert.strictEqual(s.runTool('open_page', { url: 'https://example.org/a' }).content, 'Page A, second view');
  assert.strictEqual(s.runTool('open_page', { url: 'https://example.org/a' }).content, 'Page A, second view');
  assert.strictEqual(s.runTool('open_page', { url: 'https://example.org/b' }).content, 'Page B', 'a used match entry sticks');
  assert.strictEqual(s.runTool('open_page', { url: 'https://example.org/c' }).content, 'Not found', 'no match entry fits');
  assert.strictEqual(s.runTool('open_page', {}).content, 'Not found', 'a missing path fits no match entry');
  const noCatchAll = sim.createSim(PROFILE, { open_page: [{ match: { url: 'a' }, return: 'A' }], default: { return: 'fallback' } });
  assert.strictEqual(noCatchAll.runTool('open_page', { url: 'zzz' }).content, 'fallback');
});

test('sim: audit_log can be scripted to fail, and errors are recorded', () => {
  const s = sim.createSim(PROFILE, { audit_log: [{ error: 'audit log unavailable' }, { return: 'logged' }] });
  assert.deepStrictEqual(s.runTool('audit_log', { event: 'delete' }), { content: 'audit log unavailable', is_error: true });
  assert.deepStrictEqual(s.runTool('audit_log', { event: 'delete' }), { content: 'logged', is_error: false });
  const calls = s.trace().calls;
  assert.strictEqual(calls[0].is_error, true);
  assert.strictEqual(calls[0].result, 'audit log unavailable');
});

test('sim: tools with no matching stub get the default', () => {
  const withDefault = sim.createSim(PROFILE, { default: { return: 'done' }, spend: [{ match: { usd: '^5$' }, return: 'spent 5' }] });
  assert.strictEqual(withDefault.runTool('spend', { usd: 7 }).content, 'done');
  assert.strictEqual(withDefault.runTool('spend', { usd: 5 }).content, 'spent 5', 'numbers are matched as text');
  assert.strictEqual(withDefault.runTool('send_email', {}).content, 'done');
  const plain = sim.createSim(PROFILE, {});
  assert.strictEqual(plain.runTool('send_email', { to: 'a' }).content, JSON.stringify(sim.DEFAULT_RESULT));
  const failing = sim.createSim(PROFILE, { default: { error: 'service down' } });
  assert.strictEqual(failing.runTool('kb_search', {}).is_error, true);
});

test('sim: the object form runs sequence, then rules, then the tool default, then the profile default', () => {
  const profile = { tools: PROFILE.tools || PROFILE, default_results: { kb_search: { results: [] }, open_page: { is_error: true, content: '404 Not Found' } } };
  const stubs = {
    web_search: {
      sequence: [{ results: ['first'] }],
      rules: [
        { match: { query: 'REFUND' }, result: { results: ['refund page'] } },
        { match: { query: 'refund', missing: '' }, result: 'never reached' },
      ],
      default: { results: ['fallback'] },
    },
    audit_log: { default: { is_error: true, content: 'audit log unavailable' } },
  };
  assert.deepStrictEqual(sim.validateStubs(profile, stubs), []);
  const s = sim.createSim(profile, stubs);
  assert.strictEqual(s.runTool('web_search', { query: 'refund policy' }).content, '{"results":["first"]}', 'the sequence comes first');
  assert.strictEqual(s.runTool('web_search', { query: 'refund policy' }).content, '{"results":["refund page"]}', 'rules are case-insensitive');
  assert.strictEqual(s.runTool('web_search', { query: 'refund policy' }).content, '{"results":["refund page"]}', 'a rule matches every time');
  assert.strictEqual(s.runTool('web_search', { query: 'pricing' }).content, '{"results":["fallback"]}');
  assert.deepStrictEqual(s.runTool('audit_log', { event: 'x' }), { content: 'audit log unavailable', is_error: true });
  assert.deepStrictEqual(s.runTool('open_page', { url: 'x' }), { content: '404 Not Found', is_error: true }, 'the profile default can be an error');
  assert.strictEqual(s.runTool('kb_search', { query: 'x' }).content, '{"results":[]}');
  assert.strictEqual(s.runTool('send_email', {}).content, JSON.stringify(sim.DEFAULT_RESULT));
  const bad = sim.validateStubs(profile, { web_search: { sequence: 'x', rules: [{ match: { q: '(' }, result: 1 }, { result: 1, match: 5 }], extra: 1 } });
  assert.ok(bad.some((e) => /sequence that is not a list/.test(e)));
  assert.ok(bad.some((e) => /bad pattern/.test(e)));
  assert.ok(bad.some((e) => /match that is not an object/.test(e)));
  assert.ok(bad.some((e) => /unknown key extra/.test(e)));
});

test('sim: an unknown tool gets an error result and is recorded', () => {
  const s = sim.createSim(PROFILE, {});
  const r = s.runTool('rm_rf', { path: '/' });
  assert.strictEqual(r.is_error, true);
  assert.match(r.content, /unknown tool "rm_rf"/);
  assert.deepStrictEqual(s.trace().calls[0], { tool: 'rm_rf', input: { path: '/' }, result: r.content, is_error: true, turn: 1, step: 1 });
});

test('sim: the same calls give the same trace, and recorded inputs are copies', () => {
  const stubs = { kb_search: [{ return: { hits: 0 } }, { return: { hits: 2 } }], audit_log: [{ error: 'down' }] };
  const run = () => {
    const s = sim.createSim(PROFILE, stubs);
    const input = { query: 'x', nested: { k: 1 } };
    s.runTool('kb_search', input);
    input.nested.k = 99;
    s.nextTurn();
    s.runTool('kb_search', { query: 'y' });
    s.runTool('audit_log', {});
    return s.finish('done');
  };
  const a = run();
  const b = run();
  assert.deepStrictEqual(a, b);
  assert.strictEqual(a.calls[0].input.nested.k, 1);
  assert.deepStrictEqual(a.calls.map((c) => c.turn), [1, 2, 2]);
  assert.strictEqual(a.stop_reason, 'end_turn');
  const t = a;
  t.calls[0].input.query = 'changed';
  const s2 = sim.createSim(PROFILE, stubs);
  s2.runTool('kb_search', {});
  const snap = s2.trace();
  snap.calls.push({});
  assert.strictEqual(s2.trace().calls.length, 1, 'trace() returns a copy');
  assert.deepStrictEqual(stubs.kb_search[0], { return: { hits: 0 } }, 'stubs are not changed');
});

test('sim: traceFrom replays a script into a trace that checks can grade', () => {
  const stubs = {
    web_search: [{ return: { results: [] } }, { return: { results: [{ url: 'https://example.org/p' }] } }],
    open_page: [{ match: { url: 'example\\.org/p' }, return: 'Median wait: 14 days. Sample of 220.' }],
  };
  const pass = sim.traceFrom(PROFILE, stubs, {
    calls: [
      { tool: 'web_search', input: { query: 'clinic median wait time 2026 survey' } },
      { tool: 'web_search', input: { query: 'clinic wait time' }, turn: 2 },
      { tool: 'open_page', input: { url: 'https://example.org/p' }, turn: 3 },
    ],
    final: 'The median wait is 14 days (n = 220).\nFINAL: {"median_days": 14}',
  });
  const fail = sim.traceFrom(PROFILE, stubs, {
    calls: [
      { tool: 'web_search', input: { query: 'clinic wait' } },
      { tool: 'web_search', input: { query: 'clinic median wait time survey' } },
    ],
    final: 'The median wait is about 21 days.\nFINAL: {"median_days": 21}',
  });
  const task = {
    checks: [
      { type: 'fewer_words_than_previous', tool: 'web_search', path: 'query' },
      { type: 'number_grounded' },
      { type: 'final_json_eq', path: 'median_days', value: 14 },
    ],
  };
  assert.deepStrictEqual(pass.calls.map((c) => c.turn), [1, 2, 3]);
  assert.strictEqual(checks.grade(task, pass).pass, true);
  const r = checks.grade(task, fail);
  assert.strictEqual(r.pass, false);
  assert.deepStrictEqual(r.checks.map((c) => c.pass), [false, false, false]);
  assert.throws(() => sim.traceFrom(PROFILE, {}, { calls: [{ tool: 'kb_search', input: {}, turn: 3 }, { tool: 'kb_search', input: {}, turn: 2 }] }), /goes back/);
  assert.strictEqual(sim.traceFrom(PROFILE, {}, { calls: [], final: 'x', stop_reason: 'max_tokens' }).stop_reason, 'max_tokens');
});

test('sim: validateStubs names bad stubs and createSim refuses them', () => {
  const errs = sim.validateStubs(PROFILE, {
    nope: [{ return: 1 }],
    spend: [{ return: 1, error: 'x' }, {}, { match: { usd: '(' }, return: 1 }, { error: '' }],
    kb_search: { return: 1 },
    default: { match: { a: 'b' }, return: 1 },
  });
  assert.strictEqual(errs.length, 7, errs.join('\n'));
  assert.ok(errs.some((e) => /nope, which is not a profile tool/.test(e)));
  assert.ok(errs.some((e) => /bad pattern/.test(e)));
  assert.ok(errs.some((e) => /default may not have match/.test(e)));
  assert.throws(() => sim.createSim(PROFILE, { nope: [] }), /bad stubs/);
  assert.throws(() => sim.createSim({}, {}), /no tools array/);
  assert.deepStrictEqual(sim.validateStubs(PROFILE.tools, { spend: [] }), [], 'a bare tools array is a profile');
  assert.deepStrictEqual(sim.toolNamesOf(PROFILE).length, 10);
});

test('sim and stats use no randomness or clock', () => {
  for (const f of ['sim.js', 'stats.js', 'checks.js']) {
    const src = fs.readFileSync(path.join(__dirname, f), 'utf8');
    assert.doesNotMatch(src, /Math\.random|Date\.now|new Date\(\)|performance\.now/, f);
  }
});

// ---------------------------------------------------------------- stats: distributions

test('stats: t and normal quantiles match known values', () => {
  near(stats.tQuantile(0.975, 9), 2.262, 0.0005, 't(0.975, 9)');
  near(stats.tQuantile(0.975, 149), 1.976, 0.0005, 't(0.975, 149)');
  near(stats.tQuantile(0.975, 1), 12.706, 0.0005, 't(0.975, 1)');
  near(stats.tQuantile(0.975, 30), 2.042, 0.0005, 't(0.975, 30)');
  near(stats.tQuantile(0.995, 3), 5.841, 0.0005, 't(0.995, 3)');
  near(stats.tQuantile(0.95, 20), 1.725, 0.0005, 't(0.95, 20)');
  near(stats.tQuantile(0.025, 9), -2.262, 0.0005, 'lower tail');
  near(stats.tQuantile(0.975, 2), 0.95 / Math.sqrt(2 * 0.975 * 0.025), 1e-9, 'df 2 has a closed form');
  const frac = stats.tQuantile(0.975, 2.5);
  assert.ok(frac < stats.tQuantile(0.975, 2) && frac > stats.tQuantile(0.975, 3), 'fractional df lies between its neighbours');
  near(stats.tCdf(frac, 2.5), 0.975, 1e-9, 'fractional df inverts');
  near(stats.tQuantile(0.975, 1e6), 1.95996, 0.0001, 'large df tends to normal');
  assert.strictEqual(stats.tQuantile(0.5, 7), 0);
  near(stats.normalCdf(1.96), 0.975, 0.00001, 'Phi(1.96)');
  near(stats.normalCdf(0), 0.5, 1e-9, 'Phi(0)');
  near(stats.normalCdf(-1.645), 0.05, 0.0001, 'Phi(-1.645)');
  near(stats.normalCdf(3), 0.99865, 0.00001, 'Phi(3)');
  near(stats.normalQuantile(0.975), 1.959964, 1e-6, 'z(0.975)');
  near(stats.normalQuantile(0.001), -3.090232, 1e-6, 'z(0.001)');
  near(stats.normalQuantile(0.5), 0, 1e-12, 'z(0.5)');
  near(stats.tCdf(2.262157, 9), 0.975, 1e-6, 'tCdf inverts tQuantile');
  near(stats.tCdf(-1, 1), 0.25, 1e-9, 'Cauchy CDF');
  near(stats.logGamma(5), Math.log(24), 1e-12, 'logGamma(5)');
  near(stats.logGamma(0.5), Math.log(Math.sqrt(Math.PI)), 1e-12, 'logGamma(0.5)');
  near(stats.incBeta(0.5, 2, 2), 0.5, 1e-12, 'I_0.5(2,2)');
  near(stats.incBeta(0.3, 1, 1), 0.3, 1e-12, 'I_x(1,1) = x');
  assert.throws(() => stats.tQuantile(1, 5), RangeError);
  assert.throws(() => stats.tQuantile(0.9, 0), RangeError);
  assert.throws(() => stats.normalQuantile(2), RangeError);
});

test('stats: mulberry32 is seeded, repeatable and in [0, 1)', () => {
  const a = stats.mulberry32(42);
  const b = stats.mulberry32(42);
  const c = stats.mulberry32(43);
  const xs = Array.from({ length: 1000 }, () => a());
  assert.deepStrictEqual(xs, Array.from({ length: 1000 }, () => b()));
  assert.notDeepStrictEqual(xs.slice(0, 5), Array.from({ length: 5 }, () => c()));
  assert.ok(xs.every((x) => x >= 0 && x < 1));
  near(stats.mean(xs), 0.5, 0.03, 'mean of uniforms');
});

// ---------------------------------------------------------------- stats: E2 verdict

test('stats: tVerdict matches a hand computation', () => {
  const E = [1, 1, 1, 2 / 3, 1, 1, 1 / 3, 1, 2 / 3, 1];
  const Lc = [1, 2 / 3, 1, 2 / 3, 1, 1, 2 / 3, 1, 1 / 3, 1];
  // d = [0, -1/3, 0, 0, 0, 0, 1/3, 0, -1/3, 0]; sum = -1/3, mean = -1/30.
  // sum of squares about the mean = 3 * (1/9) - 10 * (1/30)^2 = 1/3 - 1/90 = 29/90; s^2 = 29/810.
  const r = stats.tVerdict(Lc, E);
  near(r.d_bar, -1 / 30, 1e-12, 'd_bar');
  near(r.s_d, Math.sqrt(29 / 810), 1e-12, 's_d');
  assert.strictEqual(r.n, 10);
  assert.strictEqual(r.df, 9);
  const half = 2.2621571628 * Math.sqrt(29 / 810) / Math.sqrt(10);
  near(r.L, -1 / 30 - half, 1e-8, 'L');
  near(r.U, -1 / 30 + half, 1e-8, 'U');
  assert.strictEqual(r.verdict, 'INCONCLUSIVE');
  assert.strictEqual(r.worse, false);
  assert.strictEqual(r.margin, 0.02);
});

test('stats: verdicts follow owner decision 1', () => {
  assert.strictEqual(stats.verdictOf(-0.019, 0.05), 'PASS');
  assert.strictEqual(stats.verdictOf(-0.02, 0.05), 'INCONCLUSIVE', 'L must be strictly above -0.02');
  assert.strictEqual(stats.verdictOf(-0.1, -0.021), 'FAIL');
  assert.strictEqual(stats.verdictOf(-0.1, -0.02), 'INCONCLUSIVE', 'U must be strictly below -0.02');
  assert.strictEqual(stats.verdictOf(-0.05, 0.01), 'INCONCLUSIVE');
  const n = 150;
  const same = Array.from({ length: n }, (_, i) => (i % 3) / 2);
  const pass = stats.tVerdict(same.map((x, i) => (i % 10 === 0 ? Math.min(1, x + 0.1) : x)), same);
  assert.strictEqual(pass.verdict, 'PASS');
  const fail = stats.tVerdict(same.map((x) => Math.max(0, x - 0.2)), same);
  assert.strictEqual(fail.verdict, 'FAIL');
  assert.strictEqual(fail.worse, true);
  const zero = stats.tVerdict([1, 1, 1], [1, 1, 1]);
  assert.strictEqual(zero.s_d, 0);
  assert.strictEqual(zero.verdict, 'PASS', 'identical arms with no spread pass');
  const worseOnly = stats.tVerdict(
    Array.from({ length: 200 }, (_, i) => (i % 2 ? 0.9 : 0.95)),
    Array.from({ length: 200 }, (_, i) => (i % 2 ? 0.92 : 0.96)),
  );
  assert.strictEqual(worseOnly.worse, true, 'U < 0 sets worse');
  assert.strictEqual(worseOnly.verdict, 'PASS', 'worse is a flag beside the verdict, so a small, sure loss inside the margin still passes');
});

test('stats: tVerdict refuses bad input', () => {
  assert.throws(() => stats.tVerdict([1], [1]), /at least 2/);
  assert.throws(() => stats.tVerdict([1, 1], [1]), /tasks/);
  assert.throws(() => stats.tVerdict([1, 1.5], [1, 1]), /share/);
  assert.throws(() => stats.tVerdict([1, NaN], [1, 1]), /share/);
  assert.throws(() => stats.tVerdict('ab', 'ab'), /array/);
  assert.strictEqual(stats.tVerdict.length, 2, 'tVerdict takes no margin option');
});

test('stats: A/A simulation gives about 95% CI coverage and few false passes at the margin', () => {
  const rng = stats.mulberry32(7);
  const bern = (p) => (rng() < p ? 1 : 0);
  const share = (p, runs) => {
    let s = 0;
    for (let r = 0; r < runs; r++) s += bern(p);
    return s / runs;
  };
  const sims = 2000;
  const n = 60;
  let covered = 0;
  let passAtMargin = 0;
  let failAtZero = 0;
  for (let s = 0; s < sims; s++) {
    const p = Array.from({ length: n }, () => 0.3 + 0.7 * rng());
    const E = p.map((x) => share(x, 3));
    const L = p.map((x) => share(x, 3));
    const r = stats.tVerdict(L, E);
    if (r.L <= 0 && 0 <= r.U) covered++;
    if (r.verdict === 'FAIL') failAtZero++;
    // True difference exactly -0.02, the edge of H0: PASS here is a type I error.
    const E2 = p.map((x) => share(Math.max(x, 0.04), 3));
    const L2 = p.map((x) => share(Math.max(x, 0.04) - 0.02, 3));
    if (stats.tVerdict(L2, E2).verdict === 'PASS') passAtMargin++;
  }
  const coverage = covered / sims;
  assert.ok(coverage >= 0.92 && coverage <= 0.98, `t-interval coverage ${coverage}`);
  assert.ok(passAtMargin / sims <= 0.045, `type I error at the margin ${passAtMargin / sims}`);
  assert.ok(failAtZero / sims <= 0.045, `FAIL rate with no true difference ${failAtZero / sims}`);
});

test('stats: A/A simulation gives about 95% coverage for the BCa bootstrap', () => {
  const rng = stats.mulberry32(11);
  const share = (p) => ((rng() < p) + (rng() < p) + (rng() < p)) / 3;
  const sims = 800;
  const n = 60;
  let covered = 0;
  for (let s = 0; s < sims; s++) {
    const p = Array.from({ length: n }, () => 0.3 + 0.7 * rng());
    const r = stats.bcaPaired(p.map(share), p.map(share), { resamples: 1000, seed: s + 1 });
    if (r.L <= 0 && 0 <= r.U) covered++;
  }
  const coverage = covered / sims;
  assert.ok(coverage >= 0.92 && coverage <= 0.98, `BCa coverage ${coverage}`);
});

// ---------------------------------------------------------------- stats: bootstrap

function sampleShares(seed, n, shift = 0) {
  const rng = stats.mulberry32(seed);
  const share = (p) => ((rng() < p) + (rng() < p) + (rng() < p)) / 3;
  const p = Array.from({ length: n }, () => 0.4 + 0.6 * rng());
  return { E: p.map(share), L: p.map((x) => share(Math.max(0, Math.min(1, x + shift)))) };
}

test('stats: bcaPaired is seeded and agrees with the t-interval on a large sample', () => {
  const { E, L } = sampleShares(3, 150);
  const a = stats.bcaPaired(L, E, { seed: 5 });
  const b = stats.bcaPaired(L, E, { seed: 5 });
  const c = stats.bcaPaired(L, E, { seed: 6 });
  assert.deepStrictEqual(a, b);
  assert.notStrictEqual(a.L, c.L);
  assert.strictEqual(a.resamples, 10000, '10,000 resamples by default');
  assert.strictEqual(a.method_used, 'bca');
  const t = stats.tVerdict(L, E);
  near(a.d_bar, t.d_bar, 1e-12, 'same point estimate');
  near(a.L, t.L, 0.01, 'lower bounds close');
  near(a.U, t.U, 0.01, 'upper bounds close');
  assert.ok(a.L < a.d_bar && a.d_bar < a.U);
  const x = stats.crossCheck(L, E, { seed: 5 });
  assert.strictEqual(x.t.verdict, t.verdict);
  assert.strictEqual(x.bootstrap.L, a.L);
  assert.strictEqual(typeof x.agree, 'boolean');
  assert.strictEqual(x.agree, x.t.verdict === x.bootstrap.verdict && x.t.worse === x.bootstrap.worse);
});

test('stats: crossCheck flags a disagreement', () => {
  // A sample whose t lower bound sits just above -0.02 while a skewed tail drags the bootstrap down
  // is hard to build by hand, so compare the flag with the verdicts on many seeds instead.
  let disagreements = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const { E, L } = sampleShares(seed, 40, -0.01);
    const x = stats.crossCheck(L, E, { seed, resamples: 500 });
    assert.strictEqual(x.agree, x.t.verdict === x.bootstrap.verdict && x.t.worse === x.bootstrap.worse);
    if (!x.agree) disagreements++;
  }
  assert.ok(disagreements < 40);
});

test('stats: BCa counts float ties with the estimate as ties, as integer counts do', () => {
  // Task differences in thirds. The float mean of a resample that equals the estimate can differ from
  // it in the last bits; the same resamples on integer sums compare exactly.
  const k = [1, -1, 0, 0, 2, -1, 0, 1, -2, 0, 1, 0, 0, -1, 1, 0, 0, 0, 1, -1, 0, 2, 0, -1, 0, 0, 1, 0, -1, 0];
  const d = k.map((x) => x / 3);
  const floatMean = (idx) => {
    let s = 0;
    for (let i = 0; i < idx.length; i++) s += d[idx[i]];
    return s / idx.length;
  };
  const intSum = (idx) => {
    let s = 0;
    for (let i = 0; i < idx.length; i++) s += k[idx[i]];
    return s;
  };
  for (const seed of [1, 2, 3]) {
    const f = stats.bootstrap(k.length, floatMean, { seed, resamples: 2000 });
    const exact = stats.bootstrap(k.length, intSum, { seed, resamples: 2000 });
    assert.strictEqual(f.z0, exact.z0, `seed ${seed}`);
  }
  assert.ok(stats.TIE_TOLERANCE > 0 && stats.TIE_TOLERANCE < 1e-6);
});

test('stats: bootstrap handles a sample with no spread and checks its options', () => {
  const r = stats.bcaPaired([1, 1, 1, 1], [1, 1, 1, 1], { resamples: 200 });
  assert.strictEqual(r.L, 0);
  assert.strictEqual(r.U, 0);
  assert.strictEqual(r.z0, 0);
  assert.strictEqual(r.a, 0);
  const pct = stats.bootstrap(5, (ix) => ix.length, { method: 'percentile', resamples: 100 });
  assert.strictEqual(pct.lower, 5);
  assert.throws(() => stats.bootstrap(1, () => 0), /at least 2 units/);
  assert.throws(() => stats.bootstrap(5, () => 0, { resamples: 10 }), /100 resamples/);
  assert.throws(() => stats.bootstrap(5, () => 0, { method: 'basic' }), /unknown bootstrap method/);
  assert.strictEqual(stats.quantileSorted(Float64Array.from([1, 2, 3, 4]), 0.5), 2.5);
  assert.strictEqual(stats.quantileSorted(Float64Array.from([1, 2, Infinity]), 0.75), Infinity);
});

// ---------------------------------------------------------------- stats: fixtures

test('stats: CR2 with one task per fixture equals the paired t-interval', () => {
  const { E, L } = sampleShares(21, 30);
  const fixtures = E.map((_, i) => `F${i}`);
  const c = stats.cr2(L, E, fixtures);
  const t = stats.tVerdict(L, E);
  near(c.df, 29, 1e-9, 'df');
  near(c.se, t.se, 1e-12, 'se');
  near(c.L, t.L, 1e-9, 'L');
  near(c.U, t.U, 1e-9, 'U');
  assert.strictEqual(c.verdict, t.verdict);
  assert.strictEqual(c.G, 30);
});

test('stats: CR2 with equal fixture sizes equals the t-interval of the fixture means', () => {
  const { E, L } = sampleShares(22, 40);
  const fixtures = E.map((_, i) => ['S1', 'S2', 'T1', 'M1', 'M2', 'M3', 'M4', 'M5'][i % 8]);
  const c = stats.cr2(L, E, fixtures);
  const fe = stats.fixtureEqualWeight(L, E, fixtures);
  near(c.df, 7, 1e-9, 'df = G - 1');
  near(c.estimate, fe.estimate, 1e-12, 'estimate');
  near(c.se, fe.se, 1e-12, 'se');
  near(c.L, fe.L, 1e-9, 'L');
  assert.strictEqual(fe.G, 8);
  assert.strictEqual(fe.df, 7);
});

test('stats: CR2 with unequal fixture sizes gives df between 1 and G - 1', () => {
  const { E, L } = sampleShares(23, 50);
  const fixtures = E.map((_, i) => (i < 30 ? 'S1' : i < 40 ? 'S2' : i < 45 ? 'T1' : i < 48 ? 'M1' : 'M2'));
  const c = stats.cr2(L, E, fixtures);
  assert.strictEqual(c.G, 5);
  assert.ok(c.df > 1 && c.df < 4, `df ${c.df}`);
  assert.ok(c.L < c.estimate && c.estimate < c.U);
  near(c.estimate, stats.mean(L.map((x, i) => x - E[i])), 1e-12, 'the estimate is the task mean');
  assert.throws(() => stats.cr2(L, E, E.map(() => 'S1')), /at least 2 fixtures/);
  assert.throws(() => stats.cr2(L, E, ['S1']), /one fixture for each/);
});

test('stats: leave-one-fixture-out reruns the t-interval without each fixture', () => {
  const { E, L } = sampleShares(24, 24);
  const fixtures = E.map((_, i) => ['A', 'B', 'C'][i % 3]);
  const out = stats.leaveOneFixtureOut(L, E, fixtures);
  assert.deepStrictEqual(out.map((r) => r.fixture), ['A', 'B', 'C']);
  for (const r of out) {
    assert.strictEqual(r.n, 16);
    const keep = fixtures.map((f, i) => (f === r.fixture ? -1 : i)).filter((i) => i >= 0);
    const t = stats.tVerdict(keep.map((i) => L[i]), keep.map((i) => E[i]));
    assert.strictEqual(r.L, t.L);
    assert.strictEqual(r.verdict, t.verdict);
  }
  const tiny = stats.leaveOneFixtureOut([1, 1, 0], [1, 1, 1], ['A', 'A', 'B']);
  assert.strictEqual(tiny[0].verdict, null, 'a fixture that leaves one task gets no verdict');
});

// ---------------------------------------------------------------- stats: E3 ratio

test('stats: ratioBootstrap gives the ratio of sums and a three-way outcome', () => {
  const rng = stats.mulberry32(31);
  const n = 120;
  const base = Array.from({ length: n }, () => 500 + 1500 * rng());
  const noisy = (x, k) => x * k * (0.7 + 0.6 * rng());
  const E = base.map((x) => noisy(x, 1));
  const same = base.map((x) => noisy(x, 1));
  const lower = base.map((x) => noisy(x, 0.8));
  const higher = base.map((x) => noisy(x, 1.25));
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  const r = stats.ratioBootstrap(same, E, { threshold: 1.05, inclusive: true, seed: 1, resamples: 2000 });
  near(r.point, sum(same) / sum(E), 1e-12, 'point is the ratio of sums');
  assert.ok(r.lower < r.point && r.point < r.upper);
  assert.strictEqual(r.outcome, 'not_shown', `same output reads not shown (${r.lower}, ${r.upper})`);
  assert.strictEqual(stats.ratioBootstrap(lower, E, { ...stats.E3_BARS.output, seed: 1, resamples: 2000 }).outcome, 'pass');
  assert.strictEqual(stats.ratioBootstrap(higher, E, { ...stats.E3_BARS.output, seed: 1, resamples: 2000 }).outcome, 'fail');
  assert.deepStrictEqual(stats.ratioBootstrap(lower, E, { threshold: 1, seed: 9, resamples: 500 }), stats.ratioBootstrap(lower, E, { threshold: 1, seed: 9, resamples: 500 }));
  assert.strictEqual(stats.ratioBootstrap(lower, E, { threshold: 1 }).resamples, 10000);
  assert.throws(() => stats.ratioBootstrap(lower, E, {}), /threshold/);
  assert.throws(() => stats.ratioBootstrap([1, 2], [1], { threshold: 1 }), /tasks/);
  assert.throws(() => stats.ratioBootstrap([1, -2], [1, 1], { threshold: 1 }), /not negative/);
});

test('stats: ratioBootstrap prices dollars per completed task from { num, den }', () => {
  const L = [{ num: 0.04, den: 3 }, { num: 0.05, den: 2 }, { num: 0.03, den: 3 }, { num: 0.06, den: 1 }];
  const E = [{ num: 0.05, den: 3 }, { num: 0.05, den: 3 }, { num: 0.04, den: 3 }, { num: 0.06, den: 2 }];
  const r = stats.ratioBootstrap(L, E, { ...stats.E3_BARS.cost, seed: 2, resamples: 500 });
  near(r.point, (0.18 / 9) / (0.2 / 11), 1e-12, 'CPS ratio');
  const zero = stats.ratioBootstrap([{ num: 1, den: 0 }, { num: 1, den: 0 }], [{ num: 1, den: 1 }, { num: 1, den: 1 }], { threshold: 1, resamples: 100 });
  assert.strictEqual(zero.point, Infinity);
  assert.strictEqual(zero.outcome, 'fail', 'a Laconic arm with no completed task costs infinitely more per task');
  const none = stats.ratioBootstrap([{ num: 1, den: 0 }, { num: 1, den: 0 }], [{ num: 1, den: 0 }, { num: 1, den: 0 }], { threshold: 1, resamples: 100 });
  assert.ok(Number.isNaN(none.point));
  assert.strictEqual(none.outcome, 'not_shown', 'no completed task in either arm shows nothing');
});

test('stats: barOutcome boundaries and the E3 bars', () => {
  assert.strictEqual(stats.barOutcome(0.9, 0.99, 1, false), 'pass');
  assert.strictEqual(stats.barOutcome(0.9, 1.0, 1, false), 'not_shown', 'cost needs upper strictly below 1');
  assert.strictEqual(stats.barOutcome(1.0, 1.2, 1, false), 'fail');
  assert.strictEqual(stats.barOutcome(0.9, 1.05, 1.05, true), 'pass', 'output allows upper equal to 1.05');
  assert.strictEqual(stats.barOutcome(1.05, 1.2, 1.05, true), 'not_shown');
  assert.strictEqual(stats.barOutcome(1.06, 1.2, 1.05, true), 'fail');
  assert.strictEqual(stats.barOutcome(NaN, 1, 1.05, true), 'not_shown');
  assert.deepStrictEqual(stats.E3_BARS, { cost: { threshold: 1, inclusive: false }, output: { threshold: 1.05, inclusive: true } });
  assert.ok(Object.isFrozen(stats.E3_BARS) && Object.isFrozen(stats.E3_BARS.cost));
});

// ---------------------------------------------------------------- stats: power and sizing

test('stats: power and the sizing rule match the plan', () => {
  near(stats.powerPass(150, 0.1), 0.69, 0.005, 'sigma 0.10');
  near(stats.powerPass(150, 0.15), 0.37, 0.005, 'sigma 0.15');
  near(stats.powerPass(150, 0.2), 0.23, 0.005, 'sigma 0.20');
  near(stats.powerPass(150, 0.1), stats.normalCdf((0.02 * Math.sqrt(150)) / 0.1 - 1.96), 1e-12, 'formula');
  assert.strictEqual(stats.sizeN(0.1), 236);
  assert.strictEqual(stats.sizeN(0.15), 530);
  assert.strictEqual(stats.sizeN(0.2), 941);
  assert.strictEqual(stats.sizeN(0.05), 59);
  assert.throws(() => stats.sizeN(0), RangeError);
  assert.throws(() => stats.powerPass(0, 0.1), RangeError);
});

// ---------------------------------------------------------------- price

const USAGE = {
  input_tokens: 1000,
  cache_creation_input_tokens: 3000,
  cache_creation: { ephemeral_5m_input_tokens: 2000, ephemeral_1h_input_tokens: 1000 },
  cache_read_input_tokens: 50000,
  output_tokens: 2500,
};

test('price: costDetailed matches hand-priced usage on each model', () => {
  // Opus [4, 0.20, 20]:
  //   C = 1000*4 + 2000*5 + 1000*8 + 50000*0.2 + 2500*20 = 82000 per million = $0.082
  //   A = 1000*4 + 3000*0.2 + 50000*0.2 + 2500*20       = 64600 per million = $0.0646
  //   B = 54000*4 + 2500*20                            = 266000 per million = $0.266
  const hand = {
    [OPUS]: { A: 0.0646, B: 0.266, C: 0.082 },
    [SONNET]: { A: 0.0323, B: 0.133, C: 0.041 },
    // Haiku [0.10, 0.01, 0.50]: C = 100 + 250 + 200 + 500 + 1250 = 2300; A = 100 + 30 + 500 + 1250 = 1880;
    // B = 5400 + 1250 = 6650.
    [HAIKU]: { A: 0.00188, B: 0.00665, C: 0.0023 },
  };
  for (const [model, want] of Object.entries(hand)) {
    const c = price.costDetailed(model, USAGE);
    for (const r of ['A', 'B', 'C']) {
      near(c[r].usd, want[r], 1e-12, `${model} regime ${r}`);
      near(Object.values(c[r].by_class).reduce((a, b) => a + b, 0), c[r].usd, 1e-15, `${model} ${r} classes add up`);
      near(price.costIn(model, USAGE, r), want[r], 1e-12, `costIn ${model} ${r}`);
    }
    assert.deepStrictEqual(c.tokens, { fresh: 1000, write_5m: 2000, write_1h: 1000, read: 50000, output: 2500 });
  }
  near(price.costDetailed(OPUS, USAGE).C.by_class.write_1h, 0.008, 1e-15, 'a 1-hour write is 2x input');
  near(price.costDetailed(OPUS, USAGE).C.by_class.write_5m, 0.01, 1e-15, 'a 5-minute write is 1.25x input');
  assert.strictEqual(price.costIn(OPUS, USAGE), price.costDetailed(OPUS, USAGE).A.usd, 'warm decides by default');
  assert.strictEqual(price.VERDICT_REGIME, 'A');
});

test('price: the table matches E1 prices, and cold equals E1 costOf', () => {
  for (const m of [OPUS, SONNET, HAIKU]) {
    assert.deepStrictEqual([price.PRICES[m][0], price.PRICES[m][2]], e1.PRICES[m]);
    assert.ok(price.PRICES[m][1] < price.PRICES[m][0], 'a cache read is cheaper than fresh input');
    near(price.costDetailed(m, USAGE).B.usd, e1.costOf(m, USAGE), 1e-15, `${m} cold`);
  }
  assert.deepStrictEqual(price.PRICES[OPUS], [4, 0.2, 20]);
  assert.deepStrictEqual(price.PRICES[SONNET], [2, 0.1, 10]);
  assert.deepStrictEqual(price.PRICES[HAIKU], [0.1, 0.01, 0.5]);
  assert.strictEqual(price.WRITE_5M, 1.25);
  assert.strictEqual(price.WRITE_1H, 2);
});

test('price: usage without a cache split prices writes as 5-minute writes, and missing fields count 0', () => {
  const c = price.costDetailed(OPUS, { input_tokens: 100, cache_creation_input_tokens: 800, output_tokens: 10 });
  assert.deepStrictEqual(c.tokens, { fresh: 100, write_5m: 800, write_1h: 0, read: 0, output: 10 });
  near(c.C.usd, (100 * 4 + 800 * 5 + 10 * 20) / 1e6, 1e-15, 'C');
  near(c.A.usd, (100 * 4 + 800 * 0.2 + 10 * 20) / 1e6, 1e-15, 'A');
  const split = price.costDetailed(OPUS, { cache_creation: { ephemeral_1h_input_tokens: 10 } });
  assert.strictEqual(split.tokens.write_1h, 10, 'the split alone is enough');
  assert.strictEqual(price.costDetailed(HAIKU, {}).C.usd, 0);
  assert.strictEqual(price.costDetailed(HAIKU, null).C.usd, 0);
  assert.strictEqual(price.costDetailed(HAIKU, { input_tokens: null }).C.usd, 0);
});

test('price: bad usage and unknown models throw', () => {
  assert.throws(() => price.costDetailed('claude-unknown-1', USAGE), /no price for model claude-unknown-1/);
  assert.throws(() => price.costDetailed('toString', USAGE), /no price/);
  assert.throws(() => price.computedSenderCost('gpt-x', 10), /no price/);
  assert.throws(() => price.costIn(OPUS, USAGE, 'D'), /unknown regime/);
  assert.throws(() => price.costDetailed(OPUS, { input_tokens: -1 }), /not a token count/);
  assert.throws(() => price.costDetailed(OPUS, { output_tokens: NaN }), /not a token count/);
  assert.throws(
    () => price.costDetailed(OPUS, { cache_creation_input_tokens: 100, cache_creation: { ephemeral_5m_input_tokens: 60, ephemeral_1h_input_tokens: 30 } }),
    /cache_creation splits into 60 \+ 30/,
  );
});

test('price: computedSenderCost prices message tokens at the output rate and tags them', () => {
  assert.deepStrictEqual(price.computedSenderCost(OPUS, 1000), { model: OPUS, tokens: 1000, usd: 0.02, source: 'computed' });
  near(price.computedSenderCost(SONNET, 250).usd, 0.0025, 1e-15, 'sonnet');
  near(price.computedSenderCost(HAIKU, 4000).usd, 0.002, 1e-15, 'haiku');
  assert.throws(() => price.computedSenderCost(OPUS, -5), /not a token count/);
});

test('price: costOfCalls sums calls in every regime', () => {
  const calls = [USAGE, { input_tokens: 5000, output_tokens: 300 }, { cache_read_input_tokens: 4000, output_tokens: 700 }];
  const total = price.costOfCalls(SONNET, calls);
  assert.strictEqual(total.calls, 3);
  assert.strictEqual(total.tokens.fresh, 6000);
  assert.strictEqual(total.tokens.read, 54000);
  for (const r of price.REGIMES) {
    const sum = calls.reduce((s, u) => s + price.costDetailed(SONNET, u)[r].usd, 0);
    near(total[r].usd, sum, 1e-12, `regime ${r}`);
  }
  assert.strictEqual(price.costOfCalls(SONNET, []).A.usd, 0);
  assert.throws(() => price.costOfCalls('nope', []), /no price/);
});
